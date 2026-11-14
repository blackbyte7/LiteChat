export type ProviderId = 'openai' | 'anthropic' | 'gemini';

export const PROVIDERS: readonly ProviderId[] = ['anthropic', 'openai', 'gemini'];

/** Union of the reasoning-effort levels used by the three providers. */
export type Effort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** "default" means: do not send an effort parameter, use the model's own default. */
export type EffortPreference = Effort | 'default';

export interface ModelRef {
  provider: ProviderId;
  model: string;
}

export interface ModelInfo extends ModelRef {
  name: string;
  description: string;
  contextWindow: number;
  maxOutput: number;
  vision: boolean;
  /** Effort levels the model accepts. Empty = do not send effort (unknown model). */
  efforts: Effort[];
  /** The level the API uses when effort is omitted. */
  defaultEffort?: Effort;
  /** Anthropic: model supports server-side refusal fallbacks (`fallbacks: "default"`). */
  fallbacks?: boolean;
  /** Model emits reasoning that can be summarized. */
  reasoning: boolean;
  /** Added by the user, not part of the built-in registry. */
  custom?: boolean;
}

export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error' | 'interrupted';

export interface TokenUsage {
  input: number;
  output: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  /** Image ids; the data lives under `img:<id>` in storage. */
  images?: string[];
  editedAt?: string;
  // Assistant-only fields
  model?: ModelRef;
  status?: MessageStatus;
  error?: string;
  reasoning?: string;
  usage?: TokenUsage;
  /** Why generation stopped when it is worth telling the user (max_tokens, refusal, …). */
  finishNote?: string;
  /** Model that actually produced the answer, when it differs from the requested one. */
  servedBy?: string;
}

export interface Chat {
  id: string;
  title: string;
  model: ModelRef;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ChatSummary {
  id: string;
  title: string;
  model: ModelRef;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  streaming: boolean;
}

export type ApiKeys = Record<ProviderId, string>;

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ProviderSettings {
  effort: EffortPreference;
  /** null = provider default. */
  maxOutputTokens: number | null;
  customModels: string[];
}

export interface Settings {
  theme: ThemePreference;
  defaultModel: ModelRef | null;
  systemPrompt: string;
  sendOnEnter: boolean;
  showReasoning: boolean;
  providers: Record<ProviderId, ProviderSettings>;
}
