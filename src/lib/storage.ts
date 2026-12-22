import type { ApiKeys, Chat, ChatSummary, ProviderId, RemoteModelList, RemoteModels, Settings } from './types';
import { normalizeKeys, normalizeSettings } from './settings';

/**
 * Storage layout (all in chrome.storage.local):
 *   settings        Settings
 *   apiKeys         ApiKeys          (never synced)
 *   chatIndex       ChatSummary[]    newest first
 *   chat:<id>       Chat
 *   img:<id>        image data URL   (immutable once written)
 *   file:<id>       PDF/text data URL (immutable once written)
 *   remoteModels    RemoteModels     models listed by each provider's API
 *   orphans         OrphanScan       attachments no chat referenced at the last scan
 *   schemaVersion   number
 *
 * Chats are written only by the service worker, so streaming updates and UI
 * actions never race. The UI writes settings, keys and images directly.
 */
export const KEY_SETTINGS = 'settings';
export const KEY_API_KEYS = 'apiKeys';
export const KEY_INDEX = 'chatIndex';
export const KEY_SCHEMA = 'schemaVersion';
export const KEY_REMOTE_MODELS = 'remoteModels';
export const KEY_ORPHANS = 'orphans';
export const SCHEMA_VERSION = 2;

export const chatKey = (id: string) => `chat:${id}`;
export const imageKey = (id: string) => `img:${id}`;
export const fileKey = (id: string) => `file:${id}`;
export const isChatKey = (key: string) => key.startsWith('chat:');
const isBlobKey = (key: string) => key.startsWith('img:') || key.startsWith('file:');

/** The subset of chrome.storage.StorageArea used here (lets tests pass a fake). */
export interface KV {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getKeys(): Promise<string[]>;
}

export const local = (): KV => chrome.storage.local as unknown as KV;

export async function getSettings(area: KV = local()): Promise<Settings> {
  const r = await area.get(KEY_SETTINGS);
  return normalizeSettings(r[KEY_SETTINGS]);
}

export async function saveSettings(settings: Settings, area: KV = local()): Promise<void> {
  await area.set({ [KEY_SETTINGS]: settings });
}

let settingsTail: Promise<unknown> = Promise.resolve();

/**
 * Apply one change to the stored settings. Changes are applied one at a time to
 * the latest stored value, so two quick edits never overwrite each other.
 */
export function updateSettings(change: (s: Settings) => Settings, area: KV = local()): Promise<void> {
  const run = settingsTail.then(async () => saveSettings(change(await getSettings(area)), area));
  settingsTail = run.catch(() => undefined);
  return run;
}

export async function getApiKeys(area: KV = local()): Promise<ApiKeys> {
  const r = await area.get(KEY_API_KEYS);
  return normalizeKeys(r[KEY_API_KEYS]);
}

export async function saveApiKeys(keys: ApiKeys, area: KV = local()): Promise<void> {
  await area.set({ [KEY_API_KEYS]: normalizeKeys(keys) });
}

export async function getChatIndex(area: KV = local()): Promise<ChatSummary[]> {
  const r = await area.get(KEY_INDEX);
  const index = r[KEY_INDEX];
  return Array.isArray(index) ? (index as ChatSummary[]) : [];
}

export async function getChat(id: string, area: KV = local()): Promise<Chat | null> {
  const key = chatKey(id);
  const r = await area.get(key);
  return (r[key] as Chat | undefined) ?? null;
}

export async function getImage(id: string, area: KV = local()): Promise<string | null> {
  const key = imageKey(id);
  const r = await area.get(key);
  const value = r[key];
  return typeof value === 'string' ? value : null;
}

export async function getImages(ids: string[], area: KV = local()): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const r = await area.get(ids.map(imageKey));
  const out: Record<string, string> = {};
  for (const id of ids) {
    const v = r[imageKey(id)];
    if (typeof v === 'string') out[id] = v;
  }
  return out;
}

export async function saveImages(images: Record<string, string>, area: KV = local()): Promise<void> {
  const items: Record<string, unknown> = {};
  for (const [id, dataUrl] of Object.entries(images)) items[imageKey(id)] = dataUrl;
  if (Object.keys(items).length) await area.set(items);
}

export async function getFiles(ids: string[], area: KV = local()): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const r = await area.get(ids.map(fileKey));
  const out: Record<string, string> = {};
  for (const id of ids) {
    const v = r[fileKey(id)];
    if (typeof v === 'string') out[id] = v;
  }
  return out;
}

export async function saveFiles(files: Record<string, string>, area: KV = local()): Promise<void> {
  const items: Record<string, unknown> = {};
  for (const [id, dataUrl] of Object.entries(files)) items[fileKey(id)] = dataUrl;
  if (Object.keys(items).length) await area.set(items);
}

export async function getRemoteModels(area: KV = local()): Promise<RemoteModels> {
  const r = await area.get(KEY_REMOTE_MODELS);
  const v = r[KEY_REMOTE_MODELS];
  return v && typeof v === 'object' ? (v as RemoteModels) : {};
}

export async function saveRemoteModels(provider: ProviderId, list: RemoteModelList | null, area: KV = local()) {
  const all = await getRemoteModels(area);
  if (list) all[provider] = list;
  else delete all[provider];
  await area.set({ [KEY_REMOTE_MODELS]: all });
}

export function summarize(chat: Chat): ChatSummary {
  return {
    id: chat.id,
    title: chat.title,
    model: chat.model,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    messageCount: chat.messages.length,
    streaming: chat.messages.some((m) => m.status === 'streaming'),
  };
}

export function upsertSummary(index: ChatSummary[], summary: ChatSummary): ChatSummary[] {
  const rest = index.filter((s) => s.id !== summary.id);
  return [summary, ...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Write a chat and keep the index in sync (one atomic `set`). */
export async function putChat(chat: Chat, area: KV = local()): Promise<void> {
  const index = await getChatIndex(area);
  const prev = index.find((s) => s.id === chat.id);
  const next = summarize(chat);
  const indexChanged =
    !prev ||
    prev.title !== next.title ||
    prev.updatedAt !== next.updatedAt ||
    prev.messageCount !== next.messageCount ||
    prev.streaming !== next.streaming ||
    prev.model.model !== next.model.model ||
    prev.model.provider !== next.model.provider;
  const items: Record<string, unknown> = { [chatKey(chat.id)]: chat };
  if (indexChanged) items[KEY_INDEX] = upsertSummary(index, next);
  await area.set(items);
}

export function imageIdsOf(chat: Chat): string[] {
  return chat.messages.flatMap((m) => m.images ?? []);
}

export function fileIdsOf(chat: Chat): string[] {
  return chat.messages.flatMap((m) => (m.files ?? []).map((f) => f.id));
}

/** Storage keys of every image and file a chat references. */
export function attachmentKeysOf(chat: Chat): string[] {
  return [...imageIdsOf(chat).map(imageKey), ...fileIdsOf(chat).map(fileKey)];
}

export async function removeChat(id: string, area: KV = local()): Promise<void> {
  const chat = await getChat(id, area);
  const index = await getChatIndex(area);
  await area.set({ [KEY_INDEX]: index.filter((s) => s.id !== id) });
  await area.remove([chatKey(id), ...(chat ? attachmentKeysOf(chat) : [])]);
}

export async function removeAllChats(area: KV = local()): Promise<void> {
  const keys = (await area.getKeys()).filter((k) => isChatKey(k) || isBlobKey(k));
  await area.set({ [KEY_INDEX]: [] });
  if (keys.length) await area.remove(keys);
}

interface OrphanScan {
  at: string;
  keys: string[];
}

const ORPHAN_SCAN_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Remove attachments no chat refers to (for example, of a message that was never
 * sent). A page stores attachments just before it sends their message, so an
 * orphan is only removed when the previous scan, a day or more ago, saw it too.
 */
export async function collectOrphans(area: KV = local(), now = Date.now()): Promise<number> {
  const previous = (await area.get(KEY_ORPHANS))[KEY_ORPHANS] as OrphanScan | undefined;
  if (previous && now - Date.parse(previous.at) < ORPHAN_SCAN_INTERVAL_MS) return 0;

  const keys = await area.getKeys();
  const chats = await area.get(keys.filter(isChatKey));
  const used = new Set(Object.values(chats).flatMap((c) => attachmentKeysOf(c as Chat)));
  const orphans = keys.filter((k) => isBlobKey(k) && !used.has(k));
  const seenBefore = new Set(previous?.keys);
  const expired = orphans.filter((k) => seenBefore.has(k));
  if (expired.length) await area.remove(expired);
  const scan: OrphanScan = { at: new Date(now).toISOString(), keys: orphans.filter((k) => !seenBefore.has(k)) };
  await area.set({ [KEY_ORPHANS]: scan });
  return expired.length;
}

/** Bytes used by chrome.storage.local, when the API is available. */
export async function bytesInUse(): Promise<number | null> {
  try {
    return await chrome.storage.local.getBytesInUse(null);
  } catch {
    return null;
  }
}
