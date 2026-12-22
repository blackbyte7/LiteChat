import type { Effort, ModelInfo, ModelRef, ProviderId, RemoteModel, RemoteModels, Settings } from './types';

const ALL_EFFORTS_FROM_LOW: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

const ALL_EFFORTS_FROM_NONE: Effort[] = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

type BuiltinModel = Omit<ModelInfo, 'documents'> & { documents?: boolean };

/**
 * Built-in models, current as of December 2026. Order within a provider is the
 * order shown in the picker; the first entry is the provider default.
 * `previous` models are superseded but still served, so chats that use them
 * keep working unchanged. Users can add any other model id in Settings.
 */
const BUILTIN: BuiltinModel[] = [
  // ── Anthropic ────────────────────────────────────────────────────────────
  {
    provider: 'anthropic',
    model: 'claude-opus-5-6',
    name: 'Claude Opus 5.6',
    description: 'Most capable Opus. Best default for hard tasks.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'medium',
    fallbacks: true,
    reasoning: true,
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    description: 'Fast and capable for everyday work.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'medium',
    fallbacks: true,
    reasoning: true,
  },
  {
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    description: 'Fastest and lowest cost.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'anthropic',
    model: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    description: 'Anthropic’s most capable model. Premium pricing, long turns.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'high',
    fallbacks: true,
    reasoning: true,
  },
  {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    description: 'Previous Opus. Works without data retention.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'medium',
    fallbacks: true,
    reasoning: true,
    previous: true,
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    description: 'Previous Sonnet.',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'high',
    fallbacks: true,
    reasoning: true,
    previous: true,
  },

  // ── OpenAI ───────────────────────────────────────────────────────────────
  {
    provider: 'openai',
    model: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    description: 'Balance of intelligence and cost.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    reasoning: true,
  },
  {
    provider: 'openai',
    model: 'gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    description: 'OpenAI’s flagship for complex reasoning and coding.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'openai',
    model: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    description: 'Fast and efficient.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_NONE,
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'openai',
    model: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    description: 'High volume, lowest cost.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_NONE,
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'openai',
    model: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    description: 'Previous flagship.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    reasoning: true,
    previous: true,
  },

  // ── Google ───────────────────────────────────────────────────────────────
  {
    provider: 'gemini',
    model: 'gemini-helium',
    name: 'Gemini Helium',
    description: 'Newest Gemini. Fast, dependable default.',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    vision: true,
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    description: 'Frontier reasoning with faster responses than Carbon.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    description: 'Strongest Gemini reasoning model.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: 'Fast, low-cost Flash model.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    description: 'Highest volume, lowest cost.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['minimal', 'low', 'medium', 'high'],
    defaultEffort: 'minimal',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    description: 'Predecessor of Gemini Helium.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    reasoning: true,
    previous: true,
  },
];

export const BUILTIN_MODELS: readonly ModelInfo[] = BUILTIN.map((m) => ({ ...m, documents: m.documents ?? true }));

/**
 * Retired or renamed model ids and their replacements. Stored chats are
 * rewritten on startup, and requests always use the replacement.
 */
export const MODEL_ALIASES: Partial<Record<ProviderId, Record<string, string>>> = {
  openai: {
    'gpt-6-astra': 'gpt-6.2-astra',
    'gpt-6.1-sol': 'gpt-6.2-sol',
  },
  gemini: {
    // Shut down 2026-12-15; Google routes it to Carbon.
    'gemini-4-argon': 'gemini-4-carbon',
  },
};

export function canonicalRef(ref: ModelRef): ModelRef {
  const next = MODEL_ALIASES[ref.provider]?.[ref.model];
  return next ? { provider: ref.provider, model: next } : ref;
}

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  ollama: 'Ollama (local)',
};

export const PROVIDER_TAGLINES: Record<ProviderId, string> = {
  anthropic: 'Claude models',
  openai: 'GPT-6 family',
  gemini: 'Has a free tier',
  openrouter: 'Many vendors, one key',
  ollama: 'Your own models, no key',
};

export const PROVIDER_KEY_URLS: Partial<Record<ProviderId, string>> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  gemini: 'https://aistudio.google.com/apikey',
  openrouter: 'https://openrouter.ai/settings/keys',
};

export const PROVIDER_KEY_HINTS: Record<ProviderId, string> = {
  anthropic: 'sk-ant-…',
  openai: 'sk-…',
  gemini: 'AIza…',
  openrouter: 'sk-or-…',
  ollama: '',
};

/** Providers that only offer the models their endpoint lists (no built-in registry). */
export const LIST_ONLY_PROVIDERS: readonly ProviderId[] = ['openrouter', 'ollama'];

/** Providers that need no API key. */
export const KEYLESS_PROVIDERS: readonly ProviderId[] = ['ollama'];

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';

export function sameModel(a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean {
  return !!a && !!b && a.provider === b.provider && a.model === b.model;
}

export function findBuiltinModel(ref: ModelRef): ModelInfo | undefined {
  const c = canonicalRef(ref);
  return BUILTIN_MODELS.find((m) => sameModel(m, c));
}

/**
 * Info for a model outside the registry. Capabilities the provider's list does
 * not report stay conservative, so no parameter is sent that it might reject.
 */
export function customModelInfo(ref: ModelRef, remote?: RemoteModel): ModelInfo {
  return {
    ...ref,
    name: remote?.name || ref.model,
    description: remote ? ref.model : 'Custom model',
    contextWindow: remote?.contextWindow ?? 0,
    maxOutput: remote?.maxOutput ?? 0,
    vision: remote?.vision ?? true,
    documents: remote?.documents ?? ref.provider !== 'ollama',
    efforts: remote?.efforts ?? [],
    reasoning: remote?.reasoning ?? false,
    custom: true,
    remote: !!remote,
  };
}

export function resolveModel(ref: ModelRef, remote?: RemoteModels): ModelInfo {
  const builtin = findBuiltinModel(ref);
  if (builtin) return builtin;
  const listed = remote?.[ref.provider]?.models.find((m) => m.id === ref.model);
  return customModelInfo(ref, listed);
}

/** The model a provider starts with: first built-in, else first listed by the provider. */
export function defaultModelFor(provider: ProviderId, remote?: RemoteModels): ModelInfo | undefined {
  const builtin = BUILTIN_MODELS.find((m) => m.provider === provider);
  if (builtin) return builtin;
  const first = remote?.[provider]?.models[0];
  return first ? customModelInfo({ provider, model: first.id }, first) : undefined;
}

/** Built-in models, then the user's custom ids, then models the providers listed. */
export function listModels(settings: Settings, remote: RemoteModels = {}): ModelInfo[] {
  const seen = new Set(BUILTIN_MODELS.map((m) => `${m.provider}:${m.model}`));
  const out: ModelInfo[] = [...BUILTIN_MODELS];
  const add = (info: ModelInfo) => {
    const key = `${info.provider}:${info.model}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(info);
  };
  for (const provider of Object.keys(settings.providers) as ProviderId[]) {
    for (const model of settings.providers[provider].customModels) {
      if (!findBuiltinModel({ provider, model })) add({ ...customModelInfo({ provider, model }), remote: false });
    }
  }
  for (const provider of Object.keys(remote) as ProviderId[]) {
    for (const m of remote[provider]?.models ?? []) {
      if (!findBuiltinModel({ provider, model: m.id })) add(customModelInfo({ provider, model: m.id }, m));
    }
  }
  return out;
}

export const EFFORT_ORDER: readonly Effort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Map the user's effort preference to a level the model accepts.
 * Returns undefined when no effort parameter should be sent.
 */
export function resolveEffort(model: ModelInfo, preference: Effort | 'default'): Effort | undefined {
  if (preference === 'default') return undefined;
  if (model.efforts.length === 0) return undefined;
  if (model.efforts.includes(preference)) return preference;
  // Clamp to the closest supported level.
  const wanted = EFFORT_ORDER.indexOf(preference);
  let best: Effort | undefined;
  let bestDistance = Infinity;
  for (const level of model.efforts) {
    const distance = Math.abs(EFFORT_ORDER.indexOf(level) - wanted);
    if (distance < bestDistance) {
      best = level;
      bestDistance = distance;
    }
  }
  return best;
}

export const EFFORT_LABELS: Record<Effort | 'default', string> = {
  default: 'Model default',
  none: 'None (no reasoning)',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

/** Effort levels offered in Settings for a provider (union over its built-in models). */
export function effortsForProvider(provider: ProviderId): Effort[] {
  // OpenRouter serves every vendor; each model's own levels come from its list.
  if (provider === 'openrouter') return [...EFFORT_ORDER];
  const set = new Set(BUILTIN_MODELS.filter((m) => m.provider === provider).flatMap((m) => m.efforts));
  return EFFORT_ORDER.filter((e) => set.has(e));
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}
