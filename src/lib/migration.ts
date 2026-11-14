import type { Chat, ChatMessage, ModelRef, ProviderId, Settings } from './types';
import { defaultModelFor, findBuiltinModel } from './models';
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
  if (findBuiltinModel(ref)) return ref;
  const d = defaultModelFor(provider);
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

/**
 * One-time migration from the v0.3 layout:
 *  - API keys move from storage.sync (uploaded to the Google account) to storage.local
 *  - the single `chatHistory` array is split into per-chat and per-image keys
 *  - old model ids are mapped to current models
 */
export async function migrateStorage(local: KV, sync: KV | null): Promise<{ migratedChats: number }> {
  const meta = await local.get([KEY_SCHEMA, KEY_SETTINGS, KEY_API_KEYS, LEGACY_CHAT_HISTORY]);
  if (meta[KEY_SCHEMA] === SCHEMA_VERSION) return { migratedChats: 0 };

  const legacySync = sync ? await sync.get([LEGACY_API_KEYS, LEGACY_PARAMS, LEGACY_DARK_MODE]) : {};
  const items: Record<string, unknown> = {};

  // Settings
  if (meta[KEY_SETTINGS] === undefined) {
    items[KEY_SETTINGS] = convertLegacySettings(legacySync[LEGACY_PARAMS], legacySync[LEGACY_DARK_MODE]);
  }

  // API keys: keep anything already in local, else take the old synced keys.
  if (meta[KEY_API_KEYS] === undefined) {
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

  items[KEY_SCHEMA] = SCHEMA_VERSION;
  await local.set(items);

  if (Array.isArray(history)) await local.remove(LEGACY_CHAT_HISTORY);
  if (sync) await sync.remove([LEGACY_API_KEYS, LEGACY_PARAMS, LEGACY_DARK_MODE]);
  return { migratedChats };
}
