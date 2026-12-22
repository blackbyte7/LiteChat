export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'ollama';

export const PROVIDERS: readonly ProviderId[] = ['anthropic', 'openai', 'gemini', 'openrouter', 'ollama'];

/** Union of the reasoning-effort levels used by the providers. */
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
  /** Accepts PDF documents. */
  documents: boolean;
  /** Effort levels the model accepts. Empty = do not send effort (unknown model). */
  efforts: Effort[];
  /** The level the API uses when effort is omitted. */
  defaultEffort?: Effort;
  /** Anthropic: model supports server-side refusal fallbacks (`fallbacks: "default"`). */
  fallbacks?: boolean;
  /** Model emits reasoning that can be summarized. */
  reasoning: boolean;
  /** Not in the built-in registry: added by the user or listed by the provider. */
  custom?: boolean;
  /** Listed by the provider's models endpoint (as opposed to typed in by the user). */
  remote?: boolean;
  /** Superseded but still served: listed under "More models" instead of up front. */
  previous?: boolean;
}

export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error' | 'interrupted';

export interface TokenUsage {
  input: number;
  output: number;
}

/** A non-image attachment (PDF or text file). The data lives under `file:<id>` as a data URL. */
export interface FileAttachment {
  id: string;
  name: string;
  mediaType: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  /** Image ids; the data lives under `img:<id>` in storage. */
  images?: string[];
  files?: FileAttachment[];
  editedAt?: string;
  // Assistant-only fields
  model?: ModelRef;
  status?: MessageStatus;
  error?: string;
  reasoning?: string;
  /** Time from sending the request to the first word of the reply. */
  thinkingMs?: number;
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
  /** Overrides the global system prompt for this chat when set. */
  systemPrompt?: string;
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
  /** Base URL of the local Ollama server. */
  ollamaUrl: string;
  providers: Record<ProviderId, ProviderSettings>;
}

/** A model reported by a provider's models endpoint. */
export interface RemoteModel {
  id: string;
  name?: string;
  contextWindow?: number;
  maxOutput?: number;
  vision?: boolean;
  documents?: boolean;
  /** Set only when the provider reports it. */
  reasoning?: boolean;
  efforts?: Effort[];
}

export interface RemoteModelList {
  fetchedAt: string;
  models: RemoteModel[];
}

export type RemoteModels = Partial<Record<ProviderId, RemoteModelList>>;
