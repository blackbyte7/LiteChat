import { PROVIDERS, type ApiKeys, type ModelRef, type ProviderId, type ProviderSettings, type Settings } from './types';
import { defaultModelFor, findBuiltinModel } from './models';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  defaultModel: null,
  systemPrompt: '',
  sendOnEnter: true,
  showReasoning: true,
  providers: {
    anthropic: { effort: 'default', maxOutputTokens: 64_000, customModels: [] },
    openai: { effort: 'default', maxOutputTokens: null, customModels: [] },
    gemini: { effort: 'default', maxOutputTokens: null, customModels: [] },
  },
};

export const EMPTY_KEYS: ApiKeys = { anthropic: '', openai: '', gemini: '' };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeProvider(raw: unknown, fallback: ProviderSettings): ProviderSettings {
  if (!isObject(raw)) return { ...fallback, customModels: [...fallback.customModels] };
  const max = raw.maxOutputTokens;
  return {
    effort: typeof raw.effort === 'string' ? (raw.effort as ProviderSettings['effort']) : fallback.effort,
    maxOutputTokens: typeof max === 'number' && max > 0 ? Math.floor(max) : max === null ? null : fallback.maxOutputTokens,
    customModels: Array.isArray(raw.customModels)
      ? raw.customModels.filter((m): m is string => typeof m === 'string' && m.trim() !== '').map((m) => m.trim())
      : [...fallback.customModels],
  };
}

function isModelRef(value: unknown): value is ModelRef {
  return isObject(value) && typeof value.model === 'string' && PROVIDERS.includes(value.provider as ProviderId);
}

/** Merge stored (possibly partial or outdated) settings over the defaults. */
export function normalizeSettings(raw: unknown): Settings {
  const s = isObject(raw) ? raw : {};
  const providers = isObject(s.providers) ? s.providers : {};
  return {
    theme: s.theme === 'light' || s.theme === 'dark' || s.theme === 'system' ? s.theme : DEFAULT_SETTINGS.theme,
    defaultModel: isModelRef(s.defaultModel) ? s.defaultModel : null,
    systemPrompt: typeof s.systemPrompt === 'string' ? s.systemPrompt : DEFAULT_SETTINGS.systemPrompt,
    sendOnEnter: typeof s.sendOnEnter === 'boolean' ? s.sendOnEnter : DEFAULT_SETTINGS.sendOnEnter,
    showReasoning: typeof s.showReasoning === 'boolean' ? s.showReasoning : DEFAULT_SETTINGS.showReasoning,
    providers: {
      anthropic: normalizeProvider(providers.anthropic, DEFAULT_SETTINGS.providers.anthropic),
      openai: normalizeProvider(providers.openai, DEFAULT_SETTINGS.providers.openai),
      gemini: normalizeProvider(providers.gemini, DEFAULT_SETTINGS.providers.gemini),
    },
  };
}

export function normalizeKeys(raw: unknown): ApiKeys {
  const k = isObject(raw) ? raw : {};
  const pick = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return { anthropic: pick(k.anthropic), openai: pick(k.openai), gemini: pick(k.gemini) };
}

/**
 * The model new chats start with: the user's choice if set, otherwise the
 * default model of the first provider that has a key.
 */
export function pickNewChatModel(settings: Settings, keys: ApiKeys): ModelRef {
  if (settings.defaultModel) return settings.defaultModel;
  const provider = PROVIDERS.find((p) => keys[p]) ?? PROVIDERS[0]!;
  const m = defaultModelFor(provider);
  return { provider: m.provider, model: m.model };
}

export function isKnownOrCustom(ref: ModelRef, settings: Settings): boolean {
  return !!findBuiltinModel(ref) || settings.providers[ref.provider].customModels.includes(ref.model);
}
