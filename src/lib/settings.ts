import {
  PROVIDERS,
  type ApiKeys,
  type EffortPreference,
  type ModelRef,
  type ProviderId,
  type ProviderSettings,
  type RemoteModels,
  type Settings,
} from './types';
import { BUILTIN_MODELS, DEFAULT_OLLAMA_URL, EFFORT_ORDER, KEYLESS_PROVIDERS, canonicalRef, defaultModelFor } from './models';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  defaultModel: null,
  systemPrompt: '',
  sendOnEnter: true,
  showReasoning: true,
  ollamaUrl: DEFAULT_OLLAMA_URL,
  providers: {
    anthropic: { effort: 'default', maxOutputTokens: 64_000, customModels: [] },
    openai: { effort: 'default', maxOutputTokens: null, customModels: [] },
    gemini: { effort: 'default', maxOutputTokens: null, customModels: [] },
    openrouter: { effort: 'default', maxOutputTokens: null, customModels: [] },
    ollama: { effort: 'default', maxOutputTokens: null, customModels: [] },
  },
};

export const EMPTY_KEYS: ApiKeys = { anthropic: '', openai: '', gemini: '', openrouter: '', ollama: '' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isEffort = (v: unknown): v is EffortPreference => v === 'default' || (EFFORT_ORDER as readonly unknown[]).includes(v);

function normalizeProvider(raw: unknown, fallback: ProviderSettings): ProviderSettings {
  if (!isObject(raw)) return { ...fallback, customModels: [...fallback.customModels] };
  const max = raw.maxOutputTokens;
  return {
    effort: isEffort(raw.effort) ? raw.effort : fallback.effort,
    maxOutputTokens: typeof max === 'number' && max > 0 ? Math.floor(max) : max === null ? null : fallback.maxOutputTokens,
    customModels: Array.isArray(raw.customModels)
      ? raw.customModels.filter((m): m is string => typeof m === 'string' && m.trim() !== '').map((m) => m.trim())
      : [...fallback.customModels],
  };
}

function isModelRef(value: unknown): value is ModelRef {
  return isObject(value) && typeof value.model === 'string' && PROVIDERS.includes(value.provider as ProviderId);
}

/** Normalize a base URL: trim, drop trailing slashes, require http(s). */
export function normalizeUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const value = raw.trim().replace(/\/+$/, '');
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Merge stored (possibly partial or outdated) settings over the defaults. */
export function normalizeSettings(raw: unknown): Settings {
  const s = isObject(raw) ? raw : {};
  const providers = isObject(s.providers) ? s.providers : {};
  return {
    theme: s.theme === 'light' || s.theme === 'dark' || s.theme === 'system' ? s.theme : DEFAULT_SETTINGS.theme,
    defaultModel: isModelRef(s.defaultModel) ? canonicalRef(s.defaultModel) : null,
    systemPrompt: typeof s.systemPrompt === 'string' ? s.systemPrompt : DEFAULT_SETTINGS.systemPrompt,
    sendOnEnter: typeof s.sendOnEnter === 'boolean' ? s.sendOnEnter : DEFAULT_SETTINGS.sendOnEnter,
    showReasoning: typeof s.showReasoning === 'boolean' ? s.showReasoning : DEFAULT_SETTINGS.showReasoning,
    ollamaUrl: normalizeUrl(s.ollamaUrl, DEFAULT_SETTINGS.ollamaUrl),
    providers: Object.fromEntries(
      PROVIDERS.map((p) => [p, normalizeProvider(providers[p], DEFAULT_SETTINGS.providers[p])]),
    ) as Record<ProviderId, ProviderSettings>,
  };
}

export function normalizeKeys(raw: unknown): ApiKeys {
  const k = isObject(raw) ? raw : {};
  const pick = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return Object.fromEntries(PROVIDERS.map((p) => [p, pick(k[p])])) as ApiKeys;
}

/** A provider is usable when it has a key (or needs none). */
export function isConfigured(provider: ProviderId, keys: ApiKeys): boolean {
  return KEYLESS_PROVIDERS.includes(provider) || !!keys[provider];
}

/**
 * The model new chats start with: the user's choice if set, otherwise the
 * default model of the first provider that has a key (and a model to offer).
 */
export function pickNewChatModel(settings: Settings, keys: ApiKeys, remote: RemoteModels = {}): ModelRef {
  if (settings.defaultModel) return settings.defaultModel;
  for (const provider of PROVIDERS) {
    if (!keys[provider]) continue;
    const m = defaultModelFor(provider, remote);
    if (m) return { provider: m.provider, model: m.model };
  }
  const first = BUILTIN_MODELS[0]!;
  return { provider: first.provider, model: first.model };
}
