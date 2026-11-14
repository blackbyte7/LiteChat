import type { Chat, ChatMessage } from '../lib/types';
import type { Command, Response } from '../lib/protocol';
import { migrateStorage } from '../lib/migration';
import {
  getChat,
  getChatIndex,
  imageIdsOf,
  imageKey,
  local,
  putChat,
  removeAllChats,
  removeChat,
  type KV,
} from '../lib/storage';
import { newId, nowIso } from '../lib/id';
import { friendlyError, providers } from './providers';
import { isGenerating, markInterrupted, runGeneration, stopGeneration } from './generation';
import { enqueue } from './queue';

const TITLE_LENGTH = 48;

function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return 'Image';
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

async function dropOrphanImages(before: Chat, after: Chat) {
  const keep = new Set(imageIdsOf(after));
  const orphaned = imageIdsOf(before).filter((id) => !keep.has(id));
  if (orphaned.length) await local().remove(orphaned.map(imageKey));
}

/** Persist `chat` with a fresh streaming placeholder and start generating in the background. */
async function startReply(chat: Chat): Promise<void> {
  const assistant = placeholder(chat);
  const next: Chat = { ...chat, messages: [...chat.messages, assistant], updatedAt: nowIso() };
  await putChat(next);
  void runGeneration(next, assistant.id);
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
        if (!content && command.images.length === 0) throw new Error('Type a message or attach an image.');
        const user: ChatMessage = { id: newId(), role: 'user', content, createdAt: nowIso() };
        if (command.images.length) user.images = command.images;
        const firstMessage = chat.messages.length === 0;
        await startReply({
          ...chat,
          title: firstMessage && chat.title === 'New chat' ? titleFrom(content) : chat.title,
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
        if (!edited.content && !edited.images?.length) throw new Error('The message cannot be empty.');
        const next: Chat = { ...chat, messages: [...chat.messages.slice(0, index), edited] };
        await dropOrphanImages(chat, next);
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

    case 'testKey': {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        await providers[command.provider].testKey(command.apiKey.trim(), controller.signal);
        return undefined;
      } catch (err) {
        throw new Error(friendlyError(command.provider, err), { cause: err });
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

async function initialize(): Promise<void> {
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
