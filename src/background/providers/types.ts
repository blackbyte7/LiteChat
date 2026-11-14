import type { Effort, ModelInfo } from '../../lib/types';

export interface HistoryImage {
  mediaType: string;
  /** base64 without the data: prefix */
  data: string;
  dataUrl: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  text: string;
  images: HistoryImage[];
}

export interface ProviderRequest {
  apiKey: string;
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

export interface Provider {
  stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent>;
  /** Cheap authenticated call; throws when the key is rejected. */
  testKey(apiKey: string, signal: AbortSignal): Promise<void>;
}

export function parseDataUrl(dataUrl: string): HistoryImage | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  return { mediaType: match[1]!.toLowerCase(), data: match[2]!, dataUrl };
}

/** Merge consecutive messages with the same role; drop empty ones; start with a user turn. */
export function normalizeTurns(messages: HistoryMessage[]): HistoryMessage[] {
  const out: HistoryMessage[] = [];
  for (const m of messages) {
    if (!m.text.trim() && m.images.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.text = [last.text, m.text].filter((t) => t.trim()).join('\n\n');
      last.images = [...last.images, ...m.images];
    } else {
      out.push({ role: m.role, text: m.text, images: [...m.images] });
    }
  }
  while (out.length && out[0]!.role !== 'user') out.shift();
  return out;
}
