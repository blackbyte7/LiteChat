import type { Chat, ChatMessage, ChatSummary, ModelRef, ProviderId, Settings } from './types';
import { BUILTIN_MODELS, canonicalRef, findBuiltinModel } from './models';
import { DEFAULT_SETTINGS, EMPTY_KEYS } from './settings';
import {
  KEY_API_KEYS,
  KEY_INDEX,
  KEY_SCHEMA,
  KEY_SETTINGS,
  SCHEMA_VERSION,
  chatKey,
  imageKey,
  summarize,
  type KV,
} from './storage';
import { newId } from './id';

/** Storage keys used by LiteChat ≤ 0.3. */
const LEGACY_CHAT_HISTORY = 'chatHistory';
const LEGACY_API_KEYS = 'apiKeys';
const LEGACY_PARAMS = 'modelParameters';
const LEGACY_DARK_MODE = 'darkMode';

interface LegacyMessage {
  role?: string;
  content?: unknown;
  timestamp?: string;
  image?: string | null;
  model?: string;
  provider?: string;
  streaming?: boolean;
  edited?: boolean;
  tokenUsage?: { prompt?: number; completion?: number };
}

interface LegacyChat {
  id?: string;
  title?: string;
  messages?: LegacyMessage[];
  model?: string;
  provider?: string;
  createdAt?: string;
  updatedAt?: string;
}

function mapProvider(p: string | undefined): ProviderId {
  if (p === 'claude' || p === 'anthropic') return 'anthropic';
  if (p === 'gemini') return 'gemini';
  return 'openai';
}

/** Retired model ids are moved to the provider's current default. */
function mapModel(provider: ProviderId, model: string | undefined): ModelRef {
  const ref = { provider, model: model ?? '' };
  if (findBuiltinModel(ref)) return canonicalRef(ref);
  const d = BUILTIN_MODELS.find((m) => m.provider === provider) ?? BUILTIN_MODELS[0]!;
  return { provider: d.provider, model: d.model };
}

export interface ConvertedChat {
  chat: Chat;
  images: Record<string, string>;
}

export function convertLegacyChat(legacy: LegacyChat, now = new Date().toISOString()): ConvertedChat {
  const provider = mapProvider(legacy.provider);
  const model = mapModel(provider, legacy.model);
  const images: Record<string, string> = {};
  const messages: ChatMessage[] = [];

  for (const m of legacy.messages ?? []) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const content = typeof m.content === 'string' ? m.content : '';
    const msg: ChatMessage = {
      id: newId(),
      role: m.role,
      content,
      createdAt: m.timestamp ?? legacy.createdAt ?? now,
    };
    if (m.image && m.image.startsWith('data:image/')) {
      const imgId = newId();
      images[imgId] = m.image;
      msg.images = [imgId];
    }
    if (m.edited) msg.editedAt = msg.createdAt;
    if (m.role === 'assistant') {
      msg.model = mapModel(mapProvider(m.provider ?? legacy.provider), m.model);
      msg.status = 'done';
      // v0.3 stored API errors as the reply text.
      if (content.startsWith('Error: ')) {
        msg.status = 'error';
        msg.error = content.slice('Error: '.length);
        msg.content = '';
      } else if (m.streaming) {
        msg.status = 'interrupted';
      }
      const u = m.tokenUsage;
      if (u && (u.prompt || u.completion)) msg.usage = { input: u.prompt ?? 0, output: u.completion ?? 0 };
    }
    messages.push(msg);
  }

  const createdAt = legacy.createdAt ?? now;
  return {
    chat: {
      id: newId(),
      title: legacy.title?.trim() || 'New chat',
      model,
      createdAt,
      updatedAt: legacy.updatedAt ?? createdAt,
      messages,
    },
    images,
  };
}

interface LegacyParams {
  claude?: { system_prompt?: string };
  gemini?: { system_prompt?: string };
}

export function convertLegacySettings(params: unknown, darkMode: unknown): Settings {
  const p = (params ?? {}) as LegacyParams;
  const systemPrompt = (p.claude?.system_prompt || p.gemini?.system_prompt || '').trim();
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    // v0.3 wrote darkMode=false on install, so only an explicit `true` is meaningful.
    theme: darkMode === true ? 'dark' : 'system',
    systemPrompt,
  };
}

/** Rewrite retired model ids (see MODEL_ALIASES) in one chat. Returns null when nothing changed. */
export function canonicalizeChat(chat: Chat): Chat | null {
  let changed = false;
  const fix = (ref: ModelRef): ModelRef => {
    const next = canonicalRef(ref);
    if (next !== ref) changed = true;
    return next;
  };
  const next: Chat = {
    ...chat,
    model: fix(chat.model),
    messages: chat.messages.map((m) => (m.model ? { ...m, model: fix(m.model) } : m)),
  };
  return changed ? next : null;
}

/**
 * Storage migrations, run by the worker on startup.
 *  v0 → v1 (from LiteChat 0.3): API keys move from storage.sync (uploaded to the
 *    Google account) to storage.local; the single `chatHistory` array is split
 *    into per-chat and per-image keys; old model ids map to current models.
 *  v1 → v2: retired model ids (gpt-6-astra, gpt-6.1-sol, gemini-4-argon) are
 *    rewritten to their replacements.
 */
export async function migrateStorage(local: KV, sync: KV | null): Promise<{ migratedChats: number }> {
  const meta = await local.get([KEY_SCHEMA, KEY_SETTINGS, KEY_API_KEYS, KEY_INDEX, LEGACY_CHAT_HISTORY]);
  const version = typeof meta[KEY_SCHEMA] === 'number' ? (meta[KEY_SCHEMA] as number) : 0;
  if (version >= SCHEMA_VERSION) return { migratedChats: 0 };

  let migratedChats = 0;
  if (version < 1) migratedChats = await migrateFromLegacy(local, sync, meta);
  if (version < 2) await canonicalizeAll(local);
  await local.set({ [KEY_SCHEMA]: SCHEMA_VERSION });
  return { migratedChats };
}

async function canonicalizeAll(local: KV): Promise<void> {
  const r = await local.get([KEY_INDEX, KEY_SETTINGS]);
  const index = Array.isArray(r[KEY_INDEX]) ? (r[KEY_INDEX] as ChatSummary[]) : [];
  const items: Record<string, unknown> = {};
  const chats = await local.get(index.map((s) => chatKey(s.id)));
  for (const value of Object.values(chats)) {
    const fixed = canonicalizeChat(value as Chat);
    if (fixed) items[chatKey(fixed.id)] = fixed;
  }
  if (index.length) items[KEY_INDEX] = index.map((s) => ({ ...s, model: canonicalRef(s.model) }));
  const settings = r[KEY_SETTINGS] as { defaultModel?: ModelRef | null } | undefined;
  if (settings?.defaultModel) items[KEY_SETTINGS] = { ...settings, defaultModel: canonicalRef(settings.defaultModel) };
  if (Object.keys(items).length) await local.set(items);
}

async function migrateFromLegacy(local: KV, sync: KV | null, meta: Record<string, unknown>): Promise<number> {
  const legacySync = sync ? await sync.get([LEGACY_API_KEYS, LEGACY_PARAMS, LEGACY_DARK_MODE]) : {};
  const items: Record<string, unknown> = {};

  // Only write what v0.3 actually left behind: on a fresh install nothing is
  // written, so a key the user saves in the first moments can't be overwritten.
  const hasLegacySettings = legacySync[LEGACY_PARAMS] !== undefined || legacySync[LEGACY_DARK_MODE] !== undefined;
  if (meta[KEY_SETTINGS] === undefined && hasLegacySettings) {
    items[KEY_SETTINGS] = convertLegacySettings(legacySync[LEGACY_PARAMS], legacySync[LEGACY_DARK_MODE]);
  }

  // API keys: keep anything already in local, else take the old synced keys.
  if (meta[KEY_API_KEYS] === undefined && legacySync[LEGACY_API_KEYS] !== undefined) {
    const old = (legacySync[LEGACY_API_KEYS] ?? {}) as Record<string, string | undefined>;
    items[KEY_API_KEYS] = {
      ...EMPTY_KEYS,
      openai: old.openai?.trim() ?? '',
      anthropic: (old.claude ?? old.anthropic)?.trim() ?? '',
      gemini: old.gemini?.trim() ?? '',
    };
  }

  // Chats
  const history = meta[LEGACY_CHAT_HISTORY];
  let migratedChats = 0;
  if (Array.isArray(history)) {
    const converted = (history as LegacyChat[]).map((c) => convertLegacyChat(c));
    for (const { chat, images } of converted) {
      items[chatKey(chat.id)] = chat;
      for (const [id, data] of Object.entries(images)) items[imageKey(id)] = data;
    }
    items[KEY_INDEX] = converted
      .map(({ chat }) => summarize(chat))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    migratedChats = converted.length;
  }

  if (Object.keys(items).length) await local.set(items);
  if (Array.isArray(history)) await local.remove(LEGACY_CHAT_HISTORY);
  if (sync) await sync.remove([LEGACY_API_KEYS, LEGACY_PARAMS, LEGACY_DARK_MODE]);
  return migratedChats;
}
