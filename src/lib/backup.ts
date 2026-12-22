import type { Chat, ChatMessage, FileAttachment, MessageStatus, ModelRef, ProviderId } from './types';
import { PROVIDERS } from './types';
import { canonicalRef } from './models';

/** Format of "Export all chats (JSON)", and what "Import chats" accepts. */
export interface Backup {
  app: 'LiteChat';
  version: string;
  exportedAt: string;
  chats: Chat[];
  images: Record<string, string>;
  files: Record<string, string>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isDate = (v: unknown): v is string => isString(v) && !Number.isNaN(Date.parse(v));
const STATUSES: MessageStatus[] = ['done', 'stopped', 'error', 'interrupted', 'streaming'];

function sanitizeRef(v: unknown): ModelRef | null {
  if (!isObject(v) || !isString(v.model) || !PROVIDERS.includes(v.provider as ProviderId)) return null;
  return canonicalRef({ provider: v.provider as ProviderId, model: v.model });
}

function sanitizeFile(v: unknown): FileAttachment | null {
  if (!isObject(v) || !isString(v.id) || !isString(v.name) || !isString(v.mediaType)) return null;
  return { id: v.id, name: v.name, mediaType: v.mediaType, size: typeof v.size === 'number' ? v.size : 0 };
}

function sanitizeMessage(v: unknown): ChatMessage | null {
  if (!isObject(v) || !isString(v.id) || (v.role !== 'user' && v.role !== 'assistant')) return null;
  const m: ChatMessage = {
    id: v.id,
    role: v.role,
    content: isString(v.content) ? v.content : '',
    createdAt: isDate(v.createdAt) ? v.createdAt : new Date(0).toISOString(),
  };
  if (Array.isArray(v.images)) m.images = v.images.filter(isString);
  if (Array.isArray(v.files)) m.files = v.files.map(sanitizeFile).filter((f): f is FileAttachment => !!f);
  if (isDate(v.editedAt)) m.editedAt = v.editedAt;
  if (m.role === 'assistant') {
    const model = sanitizeRef(v.model);
    if (model) m.model = model;
    const status = STATUSES.includes(v.status as MessageStatus) ? (v.status as MessageStatus) : 'done';
    // An imported reply can never still be streaming.
    m.status = status === 'streaming' ? 'interrupted' : status;
    for (const key of ['error', 'reasoning', 'finishNote', 'servedBy'] as const) {
      if (isString(v[key])) m[key] = v[key];
    }
    if (typeof v.thinkingMs === 'number') m.thinkingMs = v.thinkingMs;
    const u = v.usage;
    if (isObject(u) && typeof u.input === 'number' && typeof u.output === 'number') m.usage = { input: u.input, output: u.output };
  }
  return m;
}

/** Validate one chat from an untrusted backup file. */
export function sanitizeChat(v: unknown): Chat | null {
  if (!isObject(v) || !isString(v.id) || !Array.isArray(v.messages)) return null;
  const model = sanitizeRef(v.model);
  if (!model) return null;
  const createdAt = isDate(v.createdAt) ? v.createdAt : new Date().toISOString();
  const chat: Chat = {
    id: v.id,
    title: isString(v.title) && v.title.trim() ? v.title.trim().slice(0, 120) : 'Imported chat',
    model,
    createdAt,
    updatedAt: isDate(v.updatedAt) ? v.updatedAt : createdAt,
    messages: v.messages.map(sanitizeMessage).filter((m): m is ChatMessage => !!m),
  };
  if (isString(v.systemPrompt)) chat.systemPrompt = v.systemPrompt;
  return chat;
}

function dataUrlMap(v: unknown, prefix: string): Record<string, string> {
  if (!isObject(v)) return {};
  const out: Record<string, string> = {};
  for (const [id, data] of Object.entries(v)) {
    if (isString(data) && data.startsWith(prefix)) out[id] = data;
  }
  return out;
}

/** Parse a backup file; throws a readable error for anything that isn't one. */
export function parseBackup(text: string): Omit<Backup, 'app' | 'version' | 'exportedAt'> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!isObject(raw) || raw.app !== 'LiteChat' || !Array.isArray(raw.chats)) {
    throw new Error('This is not a LiteChat backup file.');
  }
  const chats = raw.chats.map(sanitizeChat).filter((c): c is Chat => !!c);
  return { chats, images: dataUrlMap(raw.images, 'data:image/'), files: dataUrlMap(raw.files, 'data:') };
}
