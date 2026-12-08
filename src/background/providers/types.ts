import type { Effort, ModelInfo, RemoteModel } from '../../lib/types';

export interface HistoryImage {
  mediaType: string;
  /** base64 without the data: prefix */
  data: string;
  dataUrl: string;
}

export interface HistoryDocument extends HistoryImage {
  name: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  /** Message text, with any attached text files already inlined. */
  text: string;
  images: HistoryImage[];
  /** PDF documents. */
  documents: HistoryDocument[];
}

export interface ProviderRequest {
  apiKey: string;
  /** Base URL for self-hosted providers (Ollama). */
  baseUrl?: string;
  model: ModelInfo;
  systemPrompt: string;
  messages: HistoryMessage[];
  effort?: Effort;
  maxOutputTokens?: number;
  showReasoning: boolean;
}

export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'usage'; input: number; output: number }
  | { type: 'finish'; note?: string; servedBy?: string };

export interface ProviderAuth {
  apiKey: string;
  baseUrl?: string;
}

export interface Provider {
  stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent>;
  /** Cheap authenticated call; throws when the key is rejected. */
  testKey(auth: ProviderAuth, signal: AbortSignal): Promise<void>;
  /** Chat-capable models the account can use, as reported by the provider. */
  listModels(auth: ProviderAuth, signal: AbortSignal): Promise<RemoteModel[]>;
}

export function parseDataUrl(dataUrl: string): HistoryImage | null {
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,;]+)*;base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  return { mediaType: match[1]!.toLowerCase(), data: match[2]!, dataUrl };
}

/** Decode a base64 data URL as UTF-8 text. */
export function decodeTextDataUrl(dataUrl: string): string {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return '';
  const bytes = Uint8Array.from(atob(parsed.data), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Text files are sent inline, wrapped so the model can tell them apart from the message. */
export function inlineTextFile(name: string, content: string): string {
  const safeName = name.replace(/"/g, "'");
  return `<attachment name="${safeName}">\n${content}\n</attachment>`;
}

/** Merge consecutive messages with the same role; drop empty ones; start with a user turn. */
export function normalizeTurns(messages: HistoryMessage[]): HistoryMessage[] {
  const out: HistoryMessage[] = [];
  for (const m of messages) {
    if (!m.text.trim() && m.images.length === 0 && m.documents.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.text = [last.text, m.text].filter((t) => t.trim()).join('\n\n');
      last.images = [...last.images, ...m.images];
      last.documents = [...last.documents, ...m.documents];
    } else {
      out.push({ role: m.role, text: m.text, images: [...m.images], documents: [...m.documents] });
    }
  }
  while (out.length && out[0]!.role !== 'user') out.shift();
  return out;
}
