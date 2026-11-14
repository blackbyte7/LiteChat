import type { Effort, ModelInfo, ModelRef, ProviderId, Settings } from './types';

const ALL_EFFORTS_FROM_LOW: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const ALL_EFFORTS_FROM_NONE: Effort[] = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Built-in models, current as of November 2026. Order within a provider is the
 * order shown in the picker; the first entry is the provider default.
 * Users can add any other model id in Settings → Models.
 */
export const BUILTIN_MODELS: readonly ModelInfo[] = [
  // ── Anthropic ────────────────────────────────────────────────────────────
  {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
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
    model: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    description: 'Fast and capable for everyday work.',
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

  // ── OpenAI ───────────────────────────────────────────────────────────────
  {
    provider: 'openai',
    model: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    description: 'Balanced flagship-class model.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
    reasoning: true,
  },
  {
    provider: 'openai',
    model: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    description: 'OpenAI’s flagship reasoning model.',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    vision: true,
    efforts: ALL_EFFORTS_FROM_LOW,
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
    reasoning: true,
  },

  // ── Google ───────────────────────────────────────────────────────────────
  {
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    description: 'Google’s recommended default. Fast and dependable.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    reasoning: true,
  },
  {
    provider: 'gemini',
    model: 'gemini-4-argon',
    name: 'Gemini 4 Argon',
    description: 'Frontier reasoning, faster than Carbon.',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    vision: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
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
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
};

export const PROVIDER_KEY_URLS: Record<ProviderId, string> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  gemini: 'https://aistudio.google.com/apikey',
};

export const PROVIDER_KEY_HINTS: Record<ProviderId, string> = {
  anthropic: 'sk-ant-…',
  openai: 'sk-…',
  gemini: 'AIza…',
};

export function sameModel(a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean {
  return !!a && !!b && a.provider === b.provider && a.model === b.model;
}

export function defaultModelFor(provider: ProviderId): ModelInfo {
  const model = BUILTIN_MODELS.find((m) => m.provider === provider);
  if (!model) throw new Error(`No built-in model for provider ${provider}`);
  return model;
}

export function findBuiltinModel(ref: ModelRef): ModelInfo | undefined {
  return BUILTIN_MODELS.find((m) => sameModel(m, ref));
}

/** Info for a user-supplied model id: conservative capabilities. */
export function customModelInfo(ref: ModelRef): ModelInfo {
  return {
    ...ref,
    name: ref.model,
    description: 'Custom model',
    contextWindow: 0,
    maxOutput: 0,
    vision: true,
    efforts: [],
    reasoning: false,
    custom: true,
  };
}

export function resolveModel(ref: ModelRef): ModelInfo {
  return findBuiltinModel(ref) ?? customModelInfo(ref);
}

/** Built-in models plus the user's custom ids, grouped per provider. */
export function listModels(settings: Settings): ModelInfo[] {
  const custom = (Object.keys(settings.providers) as ProviderId[]).flatMap((provider) =>
    settings.providers[provider].customModels
      .filter((id) => !findBuiltinModel({ provider, model: id }))
      .map((model) => customModelInfo({ provider, model })),
  );
  return [...BUILTIN_MODELS, ...custom];
}

const EFFORT_ORDER: Effort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Map the user's effort preference to a level the model accepts.
 * Returns undefined when no effort parameter should be sent.
 */
export function resolveEffort(model: ModelInfo, preference: Effort | 'default'): Effort | undefined {
  if (preference === 'default') return undefined;
  if (model.custom) return undefined;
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
  const set = new Set(BUILTIN_MODELS.filter((m) => m.provider === provider).flatMap((m) => m.efforts));
  return EFFORT_ORDER.filter((e) => set.has(e));
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}
