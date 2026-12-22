import type { Chat, ChatMessage } from '../lib/types';
import { KEYLESS_PROVIDERS, PROVIDER_LABELS, canonicalRef, resolveEffort, resolveModel } from '../lib/models';
import { getApiKeys, getChat, getFiles, getImages, getRemoteModels, getSettings, putChat } from '../lib/storage';
import { hasHostAccess } from '../lib/permissions';
import { nowIso } from '../lib/id';
import { providers } from './providers';
import { friendlyError, isAbortError } from './providers/errors';
import {
  decodeTextDataUrl,
  inlineTextFile,
  parseDataUrl,
  type HistoryDocument,
  type HistoryImage,
  type HistoryMessage,
} from './providers/types';
import { keepAliveWhile } from './keepalive';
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

export async function buildHistory(messages: ChatMessage[]): Promise<HistoryMessage[]> {
  const included = historyMessages(messages);
  const users = included.filter((m) => m.role === 'user');
  const images = await getImages(users.flatMap((m) => m.images ?? []));
  const files = await getFiles(users.flatMap((m) => (m.files ?? []).map((f) => f.id)));

  return included.map((m): HistoryMessage => {
    if (m.role === 'assistant') return { role: 'assistant', text: m.content, images: [], documents: [] };
    const documents: HistoryDocument[] = [];
    const inlined: string[] = [];
    for (const f of m.files ?? []) {
      const dataUrl = files[f.id];
      if (!dataUrl) continue;
      if (f.mediaType === 'application/pdf') {
        const parsed = parseDataUrl(dataUrl);
        if (parsed) documents.push({ ...parsed, mediaType: 'application/pdf', name: f.name });
      } else {
        inlined.push(inlineTextFile(f.name, decodeTextDataUrl(dataUrl)));
      }
    }
    return {
      role: 'user',
      text: [...inlined, m.content].filter((t) => t.trim()).join('\n\n'),
      images: (m.images ?? []).map((id) => (images[id] ? parseDataUrl(images[id]) : null)).filter((i): i is HistoryImage => !!i),
      documents,
    };
  });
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
export function runGeneration(chat: Chat, assistantId: string): Promise<void> {
  const controller = new AbortController();
  active.set(chat.id, controller);
  return keepAliveWhile(() => generate(chat, assistantId, controller)).finally(() => active.delete(chat.id));
}

async function generate(chat: Chat, assistantId: string, controller: AbortController): Promise<void> {
  const startedAt = Date.now();

  const assistantIndex = chat.messages.findIndex((m) => m.id === assistantId);
  const prior = chat.messages.slice(0, assistantIndex);
  const ref = canonicalRef(chat.model);
  const provider = ref.provider;

  let content = '';
  let reasoning = '';
  let thinkingMs: number | undefined;
  let dirty = false;
  let lastFlush = 0;
  let pending: Promise<void> = Promise.resolve();

  const flush = () => {
    dirty = false;
    lastFlush = Date.now();
    const snapshot = { content, reasoning, thinkingMs };
    pending = patchMessage(chat.id, assistantId, (m) => ({ ...m, ...snapshot }));
    return pending;
  };

  const finish = async (patch: Partial<ChatMessage>) => {
    await pending;
    await patchMessage(
      chat.id,
      assistantId,
      (m) => {
        const next: ChatMessage = { ...m, content, thinkingMs, ...patch };
        if (reasoning.trim()) next.reasoning = reasoning.trim();
        else delete next.reasoning;
        return next;
      },
      true,
    );
  };

  try {
    const [settings, keys, remote] = await Promise.all([getSettings(), getApiKeys(), getRemoteModels()]);
    const model = resolveModel(ref, remote);
    const apiKey = keys[provider];
    if (!apiKey && !KEYLESS_PROVIDERS.includes(provider)) {
      throw new Error(`Add your ${PROVIDER_LABELS[provider]} API key in Settings to use ${model.name}.`);
    }
    if (!(await hasHostAccess(provider, settings))) {
      throw new Error(`LiteChat needs permission to reach ${PROVIDER_LABELS[provider]}. Grant it in Settings → Providers.`);
    }
    const providerSettings = settings.providers[provider];
    const history = await buildHistory(prior);
    if (history.length === 0) throw new Error('There is nothing to send.');

    const events = providers[provider].stream(
      {
        apiKey,
        baseUrl: provider === 'ollama' ? settings.ollamaUrl : undefined,
        model,
        systemPrompt: chat.systemPrompt ?? settings.systemPrompt,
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
          thinkingMs ??= Date.now() - startedAt;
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

    // Most SDK streams end without an error when they are aborted.
    if (controller.signal.aborted) await finish({ status: 'stopped', usage });
    else await finish({ status: 'done', usage, finishNote: note, servedBy, error: undefined });
  } catch (err) {
    if (controller.signal.aborted || isAbortError(err)) {
      await finish({ status: 'stopped' });
    } else {
      console.error('[LiteChat] generation failed', err);
      await finish({ status: 'error', error: friendlyError(provider, err) });
    }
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
