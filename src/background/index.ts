import type { Chat, ChatMessage, ProviderId } from '../lib/types';
import { PROVIDERS } from '../lib/types';
import type { Command, Response } from '../lib/protocol';
import { migrateStorage } from '../lib/migration';
import { sanitizeChat } from '../lib/backup';
import { KEYLESS_PROVIDERS } from '../lib/models';
import { hasHostAccess } from '../lib/permissions';
import {
  KEY_INDEX,
  attachmentKeysOf,
  chatKey,
  collectOrphans,
  getApiKeys,
  getChat,
  getChatIndex,
  getRemoteModels,
  getSettings,
  local,
  putChat,
  removeAllChats,
  removeChat,
  saveRemoteModels,
  summarize,
  upsertSummary,
  type KV,
} from '../lib/storage';
import { newId, nowIso } from '../lib/id';
import { providers } from './providers';
import { friendlyError } from './providers/errors';
import { isGenerating, markInterrupted, runGeneration, stopGeneration } from './generation';
import { enqueue } from './queue';

const TITLE_LENGTH = 48;
const MODEL_LIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function titleFrom(text: string, fallback: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return fallback;
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : line;
}

function placeholder(chat: Chat): ChatMessage {
  return { id: newId(), role: 'assistant', content: '', createdAt: nowIso(), model: chat.model, status: 'streaming' };
}

async function requireChat(chatId: string): Promise<Chat> {
  const chat = await getChat(chatId);
  if (!chat) throw new Error('This chat no longer exists.');
  return chat;
}

function assertIdle(chatId: string) {
  if (isGenerating(chatId)) throw new Error('Wait for the current reply to finish, or stop it first.');
}

async function dropOrphanAttachments(before: Chat, after: Chat) {
  const keep = new Set(attachmentKeysOf(after));
  const orphaned = attachmentKeysOf(before).filter((key) => !keep.has(key));
  if (orphaned.length) await local().remove(orphaned);
}

/** Persist `chat` with a fresh streaming placeholder and start generating in the background. */
async function startReply(chat: Chat): Promise<void> {
  const assistant = placeholder(chat);
  const next: Chat = { ...chat, messages: [...chat.messages, assistant], updatedAt: nowIso() };
  await putChat(next);
  void runGeneration(next, assistant.id);
}

function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fn(controller.signal).finally(() => clearTimeout(timer));
}

/** Fetch and store the models a provider offers this account. */
async function refreshModels(provider: ProviderId): Promise<number> {
  const [keys, settings] = await Promise.all([getApiKeys(), getSettings()]);
  const apiKey = keys[provider];
  if (!apiKey && !KEYLESS_PROVIDERS.includes(provider)) throw new Error('Add an API key first.');
  if (!(await hasHostAccess(provider, settings))) throw new Error('Grant access to this provider first.');
  try {
    const models = await withTimeout(20_000, (signal) =>
      providers[provider].listModels({ apiKey, baseUrl: settings.ollamaUrl }, signal),
    );
    await enqueue(() => saveRemoteModels(provider, { fetchedAt: nowIso(), models }));
    return models.length;
  } catch (err) {
    throw new Error(friendlyError(provider, err), { cause: err });
  }
}

/** Keep model lists fresh in the background; failures are silent (the cached list stays). */
async function refreshStaleModelLists() {
  const [keys, remote] = await Promise.all([getApiKeys(), getRemoteModels()]);
  for (const provider of PROVIDERS) {
    if (!keys[provider] && !remote[provider]) continue;
    const fetchedAt = Date.parse(remote[provider]?.fetchedAt ?? '');
    if (Date.now() - fetchedAt < MODEL_LIST_MAX_AGE_MS) continue;
    await refreshModels(provider).catch(() => undefined);
  }
}

async function handle(command: Command): Promise<unknown> {
  await ready;
  switch (command.type) {
    case 'createChat':
      return enqueue(async () => {
        // Reuse an untouched empty chat instead of piling up "New chat" entries.
        const index = await getChatIndex();
        const empty = index.find((s) => s.messageCount === 0);
        const now = nowIso();
        const existing = empty ? await getChat(empty.id) : null;
        const chat: Chat = existing
          ? { ...existing, model: command.model, updatedAt: now }
          : { id: newId(), title: 'New chat', model: command.model, createdAt: now, updatedAt: now, messages: [] };
        delete chat.systemPrompt;
        await putChat(chat);
        return { chatId: chat.id };
      });

    case 'renameChat':
      return enqueue(async () => {
        const chat = await requireChat(command.chatId);
        const title = command.title.trim().slice(0, 120) || chat.title;
        await putChat({ ...chat, title });
      });

    case 'setChatModel':
      return enqueue(async () => {
        const chat = await requireChat(command.chatId);
        await putChat({ ...chat, model: command.model });
      });

    case 'setChatSystemPrompt':
      return enqueue(async () => {
        const chat = await requireChat(command.chatId);
        const next: Chat = { ...chat };
        if (command.systemPrompt === null) delete next.systemPrompt;
        else next.systemPrompt = command.systemPrompt;
        await putChat(next);
      });

    case 'deleteChat':
      stopGeneration(command.chatId);
      return enqueue(() => removeChat(command.chatId));

    case 'deleteAllChats':
      for (const s of await getChatIndex()) stopGeneration(s.id);
      return enqueue(() => removeAllChats());

    case 'sendMessage':
      return enqueue(async () => {
        assertIdle(command.chatId);
        const chat = await requireChat(command.chatId);
        const content = command.content.trim();
        if (!content && command.images.length === 0 && command.files.length === 0) {
          throw new Error('Type a message or attach a file.');
        }
        const user: ChatMessage = { id: newId(), role: 'user', content, createdAt: nowIso() };
        if (command.images.length) user.images = command.images;
        if (command.files.length) user.files = command.files;
        const firstMessage = chat.messages.length === 0;
        const fallbackTitle = command.files[0]?.name ?? 'Image';
        await startReply({
          ...chat,
          title: firstMessage && chat.title === 'New chat' ? titleFrom(content, fallbackTitle) : chat.title,
          messages: [...chat.messages, user],
        });
      });

    case 'editAndResend':
      return enqueue(async () => {
        assertIdle(command.chatId);
        const chat = await requireChat(command.chatId);
        const index = chat.messages.findIndex((m) => m.id === command.messageId && m.role === 'user');
        if (index < 0) throw new Error('That message can no longer be edited.');
        const original = chat.messages[index]!;
        const edited: ChatMessage = { ...original, content: command.content.trim(), editedAt: nowIso() };
        if (!edited.content && !edited.images?.length && !edited.files?.length) throw new Error('The message cannot be empty.');
        const next: Chat = { ...chat, messages: [...chat.messages.slice(0, index), edited] };
        await dropOrphanAttachments(chat, next);
        await startReply(next);
      });

    case 'regenerate':
      return enqueue(async () => {
        assertIdle(command.chatId);
        const chat = await requireChat(command.chatId);
        const messages = [...chat.messages];
        while (messages.length && messages[messages.length - 1]!.role === 'assistant') messages.pop();
        if (!messages.length) throw new Error('There is nothing to regenerate.');
        await startReply({ ...chat, messages });
      });

    case 'stop':
      stopGeneration(command.chatId);
      return undefined;

    case 'importChats':
      return enqueue(async () => {
        // Attachments were written by the importing page; chats are validated again here.
        let index = await getChatIndex();
        const existing = new Set(index.map((s) => s.id));
        const items: Record<string, unknown> = {};
        let imported = 0;
        let skipped = 0;
        for (const raw of command.chats) {
          const chat = sanitizeChat(raw);
          if (!chat || existing.has(chat.id)) {
            skipped++;
            continue;
          }
          existing.add(chat.id);
          items[chatKey(chat.id)] = chat;
          index = upsertSummary(index, summarize(chat));
          imported++;
        }
        if (imported) await local().set({ ...items, [KEY_INDEX]: index });
        return { imported, skipped };
      });

    case 'refreshModels':
      return { count: await refreshModels(command.provider) };

    case 'testKey': {
      const settings = await getSettings();
      try {
        await withTimeout(15_000, (signal) =>
          providers[command.provider].testKey({ apiKey: command.apiKey.trim(), baseUrl: settings.ollamaUrl }, signal),
        );
        return undefined;
      } catch (err) {
        throw new Error(friendlyError(command.provider, err), { cause: err });
      }
    }
  }
}

async function initialize(): Promise<void> {
  // Keys live in storage.local: keep it out of reach of content scripts.
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => undefined);
  try {
    const { migratedChats } = await migrateStorage(local(), chrome.storage.sync as unknown as KV);
    if (migratedChats) console.info(`[LiteChat] migrated ${migratedChats} chats from v0.3`);
  } catch (err) {
    console.error('[LiteChat] storage migration failed', err);
  }
  // A worker that is just starting cannot have a stream in flight.
  await enqueue(async () => {
    for (const summary of await getChatIndex()) {
      if (!summary.streaming) continue;
      const chat = await getChat(summary.id);
      const fixed = chat && (await markInterrupted(chat));
      if (fixed) await putChat(fixed);
    }
  });
  void refreshStaleModelLists();
  enqueue(() => collectOrphans()).catch((err: unknown) => console.error('[LiteChat] cleanup failed', err));
}

const ready = initialize();

chrome.runtime.onMessage.addListener((message: Command, sender, sendResponse: (r: Response<unknown>) => void) => {
  // Only this extension's own pages may drive the worker.
  if (sender.id !== chrome.runtime.id) return false;
  handle(message).then(
    (data) => sendResponse({ ok: true, data }),
    (err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
  );
  return true;
});
