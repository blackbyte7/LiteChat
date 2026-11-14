import type { Chat, ChatMessage } from '../lib/types';
import { resolveEffort, resolveModel } from '../lib/models';
import { getApiKeys, getChat, getImages, getSettings, putChat } from '../lib/storage';
import { nowIso } from '../lib/id';
import { PROVIDER_LABELS } from '../lib/models';
import { friendlyError, isAbortError, providers } from './providers';
import { parseDataUrl, type HistoryMessage, type HistoryImage } from './providers/types';
import { enqueue } from './queue';

/** Streaming writes are batched to about ten per second. */
const FLUSH_INTERVAL_MS = 100;

const active = new Map<string, AbortController>();

export const isGenerating = (chatId: string) => active.has(chatId);

export function stopGeneration(chatId: string): void {
  active.get(chatId)?.abort();
}

/** Messages that are sent to the model as history. Failed or empty replies are left out. */
function historyMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => {
    if (m.role === 'user') return true;
    if (m.status === 'error') return false;
    return m.content.trim() !== '';
  });
}

async function buildHistory(messages: ChatMessage[]): Promise<HistoryMessage[]> {
  const included = historyMessages(messages);
  const ids = included.flatMap((m) => (m.role === 'user' ? (m.images ?? []) : []));
  const data = await getImages(ids);
  return included.map((m) => ({
    role: m.role,
    text: m.content,
    images:
      m.role === 'user'
        ? (m.images ?? []).map((id) => (data[id] ? parseDataUrl(data[id]) : null)).filter((i): i is HistoryImage => !!i)
        : [],
  }));
}

/** Apply a change to one message of a stored chat, inside the write queue. */
function patchMessage(chatId: string, messageId: string, patch: (m: ChatMessage) => ChatMessage, touch = false) {
  return enqueue(async () => {
    const chat = await getChat(chatId);
    if (!chat) return;
    const index = chat.messages.findIndex((m) => m.id === messageId);
    if (index < 0) return;
    const messages = [...chat.messages];
    messages[index] = patch(messages[index]!);
    await putChat({ ...chat, messages, updatedAt: touch ? nowIso() : chat.updatedAt });
  });
}

/**
 * Stream a reply into the assistant message `assistantId` (already stored with
 * status "streaming"). Runs to completion even if every UI page is closed.
 */
export async function runGeneration(chat: Chat, assistantId: string): Promise<void> {
  const controller = new AbortController();
  active.set(chat.id, controller);

  const assistantIndex = chat.messages.findIndex((m) => m.id === assistantId);
  const prior = chat.messages.slice(0, assistantIndex);
  const model = resolveModel(chat.model);
  const provider = chat.model.provider;

  let content = '';
  let reasoning = '';
  let dirty = false;
  let lastFlush = 0;
  let pending: Promise<void> = Promise.resolve();

  const flush = () => {
    dirty = false;
    lastFlush = Date.now();
    const snapshot = { content, reasoning };
    pending = patchMessage(chat.id, assistantId, (m) => ({ ...m, ...snapshot }));
    return pending;
  };

  const finish = async (patch: Partial<ChatMessage>) => {
    await pending;
    await patchMessage(
      chat.id,
      assistantId,
      (m) => {
        const next: ChatMessage = { ...m, content, ...patch };
        if (reasoning.trim()) next.reasoning = reasoning.trim();
        else delete next.reasoning;
        return next;
      },
      true,
    );
  };

  try {
    const [settings, keys] = await Promise.all([getSettings(), getApiKeys()]);
    const apiKey = keys[provider];
    if (!apiKey) {
      throw new Error(`Add your ${PROVIDER_LABELS[provider]} API key in Settings to use ${model.name}.`);
    }
    const providerSettings = settings.providers[provider];
    const history = await buildHistory(prior);
    if (history.length === 0) throw new Error('There is nothing to send.');

    const events = providers[provider].stream(
      {
        apiKey,
        model,
        systemPrompt: settings.systemPrompt,
        messages: history,
        effort: resolveEffort(model, providerSettings.effort),
        maxOutputTokens: providerSettings.maxOutputTokens ?? undefined,
        showReasoning: settings.showReasoning,
      },
      controller.signal,
    );

    let usage: ChatMessage['usage'];
    let note: string | undefined;
    let servedBy: string | undefined;

    for await (const event of events) {
      switch (event.type) {
        case 'text':
          content += event.text;
          dirty = true;
          break;
        case 'reasoning':
          if (event.text.trim() || reasoning.trim()) reasoning += event.text;
          dirty = true;
          break;
        case 'usage':
          usage = { input: event.input, output: event.output };
          break;
        case 'finish':
          note = event.note;
          servedBy = event.servedBy;
          break;
      }
      if (dirty && Date.now() - lastFlush >= FLUSH_INTERVAL_MS) void flush();
    }

    await finish({ status: 'done', usage, finishNote: note, servedBy, error: undefined });
  } catch (err) {
    if (controller.signal.aborted || isAbortError(err)) {
      await finish({ status: 'stopped' });
    } else {
      console.error('[LiteChat] generation failed', err);
      await finish({ status: 'error', error: friendlyError(provider, err) });
    }
  } finally {
    active.delete(chat.id);
  }
}

/** After a browser crash or extension reload, no stream can still be running. */
export async function markInterrupted(chat: Chat): Promise<Chat | null> {
  if (!chat.messages.some((m) => m.status === 'streaming')) return null;
  return {
    ...chat,
    messages: chat.messages.map((m) => (m.status === 'streaming' ? { ...m, status: 'interrupted' as const } : m)),
  };
}
