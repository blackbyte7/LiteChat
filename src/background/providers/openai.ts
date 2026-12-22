import OpenAI from 'openai';
import type {
  ResponseCreateParamsStreaming,
  ResponseInputItem,
  ResponseInputContent,
} from 'openai/resources/responses/responses';
import type { RemoteModel } from '../../lib/types';
import { normalizeTurns, type HistoryMessage, type Provider, type ProviderAuth, type ProviderRequest, type StreamEvent } from './types';

function client({ apiKey }: ProviderAuth): OpenAI {
  return new OpenAI({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

export function toOpenAIInput(history: HistoryMessage[]): ResponseInputItem[] {
  return normalizeTurns(history).map((m): ResponseInputItem => {
    if (m.role === 'assistant') return { type: 'message', role: 'assistant', content: m.text };
    const content: ResponseInputContent[] = [];
    for (const doc of m.documents) content.push({ type: 'input_file', filename: doc.name, file_data: doc.dataUrl });
    if (m.text.trim()) content.push({ type: 'input_text', text: m.text });
    for (const img of m.images) content.push({ type: 'input_image', image_url: img.dataUrl, detail: 'auto' });
    return { type: 'message', role: 'user', content };
  });
}

export function buildOpenAIParams(req: ProviderRequest): ResponseCreateParamsStreaming {
  const params: ResponseCreateParamsStreaming = {
    model: req.model.model,
    input: toOpenAIInput(req.messages),
    stream: true,
    // Do not keep conversations on OpenAI's servers; the full history is sent each turn.
    store: false,
  };
  if (req.systemPrompt.trim()) params.instructions = req.systemPrompt;
  if (req.maxOutputTokens) params.max_output_tokens = req.maxOutputTokens;
  // GPT-6 models reject temperature/top_p while reasoning; none are sent.
  if (req.model.reasoning) {
    const reasoning: NonNullable<ResponseCreateParamsStreaming['reasoning']> = {};
    if (req.effort) reasoning.effort = req.effort;
    if (req.showReasoning && req.effort !== 'none') reasoning.summary = 'auto';
    if (Object.keys(reasoning).length) params.reasoning = reasoning;
  }
  return params;
}

/** Ids from /v1/models that are chat models (not embeddings, audio, image, moderation…). */
export function isOpenAIChatModel(id: string): boolean {
  if (!/^(gpt-|o\d|chatgpt-|chat-latest)/.test(id)) return false;
  return !/(embedding|audio|realtime|transcribe|tts|whisper|image|search|moderation|instruct|codex|live|translate)/.test(id);
}

/** Reasoning summaries can require a verified organization; the request is rejected otherwise. */
export function isSummaryRejection(err: unknown): boolean {
  return err instanceof OpenAI.BadRequestError && (err.param === 'reasoning.summary' || /reasoning summar/i.test(err.message));
}

async function openStream(req: ProviderRequest, signal: AbortSignal) {
  const create = (r: ProviderRequest) => client(r).responses.create(buildOpenAIParams(r), { signal });
  try {
    return await create(req);
  } catch (err) {
    if (!req.showReasoning || !isSummaryRejection(err)) throw err;
    return create({ ...req, showReasoning: false });
  }
}

export const openaiProvider: Provider = {
  async *stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const stream = await openStream(req, signal);
    let note: string | undefined;

    for await (const event of stream) {
      switch (event.type) {
        case 'response.output_text.delta':
          yield { type: 'text', text: event.delta };
          break;
        case 'response.refusal.delta':
          yield { type: 'text', text: event.delta };
          break;
        case 'response.reasoning_summary_text.delta':
          yield { type: 'reasoning', text: event.delta };
          break;
        case 'response.reasoning_summary_part.added':
          yield { type: 'reasoning', text: '\n\n' };
          break;
        case 'response.completed':
        case 'response.incomplete': {
          const usage = event.response.usage;
          if (usage) yield { type: 'usage', input: usage.input_tokens, output: usage.output_tokens };
          if (event.type === 'response.incomplete') {
            const reason = event.response.incomplete_details?.reason;
            note =
              reason === 'max_output_tokens'
                ? 'The reply hit the max output token limit.'
                : reason === 'content_filter'
                  ? 'The reply was stopped by OpenAI’s content filter.'
                  : 'The reply is incomplete.';
          }
          break;
        }
        case 'response.failed':
          throw new Error(event.response.error?.message ?? 'OpenAI could not complete the response.');
        case 'error':
          throw new Error(event.message || 'OpenAI stream error.');
        default:
          break;
      }
    }
    yield { type: 'finish', note };
  },

  async testKey(auth, signal) {
    await client(auth).models.list({ signal });
  },

  async listModels(auth, signal): Promise<RemoteModel[]> {
    const out: RemoteModel[] = [];
    for await (const m of client(auth).models.list({ signal })) {
      if (isOpenAIChatModel(m.id)) out.push({ id: m.id });
    }
    return out.sort((a, b) => b.id.localeCompare(a.id));
  },
};
