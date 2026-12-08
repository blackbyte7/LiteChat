import type { FileAttachment, ModelRef, ProviderId } from './types';

/** Commands the UI sends to the service worker. The worker is the only writer of chats. */
export type Command =
  | { type: 'createChat'; model: ModelRef }
  | { type: 'deleteChat'; chatId: string }
  | { type: 'deleteAllChats' }
  | { type: 'renameChat'; chatId: string; title: string }
  | { type: 'setChatModel'; chatId: string; model: ModelRef }
  | { type: 'setChatSystemPrompt'; chatId: string; systemPrompt: string | null }
  | { type: 'sendMessage'; chatId: string; content: string; images: string[]; files: FileAttachment[] }
  | { type: 'editAndResend'; chatId: string; messageId: string; content: string }
  | { type: 'regenerate'; chatId: string }
  | { type: 'stop'; chatId: string }
  | { type: 'importChats'; chats: unknown[] }
  | { type: 'refreshModels'; provider: ProviderId }
  | { type: 'testKey'; provider: ProviderId; apiKey: string };

export type CommandResult<C extends Command> = C extends { type: 'createChat' }
  ? { chatId: string }
  : C extends { type: 'importChats' }
    ? { imported: number; skipped: number }
    : C extends { type: 'refreshModels' }
      ? { count: number }
      : undefined;

export type Response<T> = { ok: true; data: T } | { ok: false; error: string };

export async function send<C extends Command>(command: C): Promise<CommandResult<C>> {
  const res = (await chrome.runtime.sendMessage(command)) as Response<CommandResult<C>> | undefined;
  if (!res) throw new Error('The background worker did not respond. Try reloading the extension.');
  if (!res.ok) throw new Error(res.error);
  return res.data;
}
