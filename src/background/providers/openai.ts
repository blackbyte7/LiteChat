import OpenAI from 'openai';
import type {
  ResponseCreateParamsStreaming,
  ResponseInputItem,
  ResponseInputContent,
} from 'openai/resources/responses/responses';
import { normalizeTurns, type HistoryMessage, type Provider, type ProviderRequest, type StreamEvent } from './types';

function client(apiKey: string): OpenAI {
  return new OpenAI({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

export function toOpenAIInput(history: HistoryMessage[]): ResponseInputItem[] {
  return normalizeTurns(history).map((m): ResponseInputItem => {
    if (m.role === 'assistant') return { type: 'message', role: 'assistant', content: m.text };
    const content: ResponseInputContent[] = [];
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
  if (!req.model.custom) {
    const reasoning: NonNullable<ResponseCreateParamsStreaming['reasoning']> = {};
    if (req.effort) reasoning.effort = req.effort;
    if (req.showReasoning && req.effort !== 'none') reasoning.summary = 'auto';
    if (Object.keys(reasoning).length) params.reasoning = reasoning;
  }
  return params;
}

export const openaiProvider: Provider = {
  async *stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const stream = await client(req.apiKey).responses.create(buildOpenAIParams(req), { signal });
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

  async testKey(apiKey: string, signal: AbortSignal): Promise<void> {
    await client(apiKey).models.list({ signal });
  },
};
