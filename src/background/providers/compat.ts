import OpenAI from 'openai';
import type {
  ChatCompletionContentPart,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
} from 'openai/resources/chat/completions/completions';
import type { RemoteModel } from '../../lib/types';
import { DEFAULT_OLLAMA_URL } from '../../lib/models';
import { normalizeTurns, type HistoryMessage, type Provider, type ProviderAuth, type ProviderRequest, type StreamEvent } from './types';

/**
 * OpenRouter and Ollama both speak the OpenAI Chat Completions protocol, so
 * one adapter (on the official openai SDK) serves both.
 */
interface CompatOptions {
  baseURL: (auth: ProviderAuth) => string;
  /** Ollama needs no key, but the SDK requires a non-empty one. */
  apiKey: (auth: ProviderAuth) => string;
  headers?: Record<string, string>;
  /** Accepts PDFs as `file` content parts. */
  documents: boolean;
  mapModel: (raw: Record<string, unknown>) => RemoteModel | null;
}

export function toCompatMessages(systemPrompt: string, history: HistoryMessage[], documents: boolean): ChatCompletionMessageParam[] {
  const out: ChatCompletionMessageParam[] = [];
  if (systemPrompt.trim()) out.push({ role: 'system', content: systemPrompt });
  for (const m of normalizeTurns(history)) {
    if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: m.text });
      continue;
    }
    const parts: ChatCompletionContentPart[] = [];
    let text = m.text;
    for (const doc of m.documents) {
      if (documents) parts.push({ type: 'file', file: { filename: doc.name, file_data: doc.dataUrl } });
      else text += `\n\n[The PDF “${doc.name}” was left out: this model does not accept PDFs.]`;
    }
    if (text.trim()) parts.push({ type: 'text', text });
    for (const img of m.images) parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
    out.push({ role: 'user', content: parts });
  }
  return out;
}

export function buildCompatParams(req: ProviderRequest, documents: boolean): ChatCompletionCreateParamsStreaming {
  const params: ChatCompletionCreateParamsStreaming = {
    model: req.model.model,
    messages: toCompatMessages(req.systemPrompt, req.messages, documents),
    stream: true,
    stream_options: { include_usage: true },
  };
  if (req.maxOutputTokens) params.max_tokens = req.maxOutputTokens;
  return params;
}

function createCompatProvider(opts: CompatOptions): Provider {
  const client = (auth: ProviderAuth) =>
    new OpenAI({
      apiKey: opts.apiKey(auth),
      baseURL: opts.baseURL(auth),
      defaultHeaders: opts.headers,
      dangerouslyAllowBrowser: true,
      maxRetries: 1,
    });

  return {
    async *stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
      const stream = await client(req).chat.completions.create(buildCompatParams(req, opts.documents), { signal });
      let note: string | undefined;
      let servedBy: string | undefined;
      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        // OpenRouter and Ollama add the reasoning text as an extra delta field.
        const delta = choice?.delta as
          | { content?: string | null; reasoning?: string | null; reasoning_content?: string | null }
          | undefined;
        const reasoning = delta?.reasoning ?? delta?.reasoning_content;
        if (reasoning && req.showReasoning) yield { type: 'reasoning', text: reasoning };
        if (delta?.content) yield { type: 'text', text: delta.content };
        if (choice?.finish_reason === 'length') note = 'The reply hit the max output token limit.';
        else if (choice?.finish_reason === 'content_filter') note = 'The reply was stopped by a content filter.';
        if (chunk.model && chunk.model !== req.model.model) servedBy = chunk.model;
        if (chunk.usage) {
          yield { type: 'usage', input: chunk.usage.prompt_tokens ?? 0, output: chunk.usage.completion_tokens ?? 0 };
        }
      }
      yield { type: 'finish', note, servedBy };
    },

    async testKey(auth, signal) {
      await this.listModels(auth, signal);
    },

    async listModels(auth, signal): Promise<RemoteModel[]> {
      const out: RemoteModel[] = [];
      for await (const m of client(auth).models.list({ signal })) {
        const mapped = opts.mapModel(m as unknown as Record<string, unknown>);
        if (mapped) out.push(mapped);
      }
      return out;
    },
  };
}

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

export const openrouterProvider = createCompatProvider({
  baseURL: () => OPENROUTER_URL,
  apiKey: (auth) => auth.apiKey,
  // Optional attribution header recognised by OpenRouter.
  headers: { 'X-Title': 'LiteChat' },
  documents: true,
  mapModel: (raw) => {
    const arch = (raw.architecture ?? {}) as { input_modalities?: string[]; output_modalities?: string[] };
    if (arch.output_modalities && !arch.output_modalities.includes('text')) return null;
    return {
      id: String(raw.id),
      name: typeof raw.name === 'string' ? raw.name : undefined,
      contextWindow: typeof raw.context_length === 'number' ? raw.context_length : undefined,
      vision: arch.input_modalities ? arch.input_modalities.includes('image') : undefined,
    };
  },
});

export const ollamaProvider = createCompatProvider({
  baseURL: (auth) => `${auth.baseUrl ?? DEFAULT_OLLAMA_URL}/v1`,
  apiKey: (auth) => auth.apiKey || 'ollama',
  documents: false,
  mapModel: (raw) => (/embed/i.test(String(raw.id)) ? null : { id: String(raw.id) }),
});
