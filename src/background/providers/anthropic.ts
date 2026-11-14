import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessageParam, BetaContentBlockParam, BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { normalizeTurns, type HistoryMessage, type Provider, type ProviderRequest, type StreamEvent } from './types';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const DEFAULT_MAX_TOKENS = 64_000;

type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
const SUPPORTED_IMAGES = new Set<string>(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

function client(apiKey: string): Anthropic {
  // The key belongs to the user and never leaves their browser except to api.anthropic.com.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

export function toAnthropicMessages(history: HistoryMessage[]): BetaMessageParam[] {
  return normalizeTurns(history).map((m): BetaMessageParam => {
    if (m.role === 'assistant') return { role: 'assistant', content: m.text };
    const blocks: BetaContentBlockParam[] = [];
    for (const img of m.images) {
      if (!SUPPORTED_IMAGES.has(img.mediaType)) continue;
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: img.mediaType as ImageMediaType, data: img.data },
      });
    }
    // Images first, then text (recommended order); empty text blocks are rejected.
    if (m.text.trim()) blocks.push({ type: 'text', text: m.text });
    return { role: 'user', content: blocks };
  });
}

export function buildAnthropicParams(req: ProviderRequest): BetaMessageStreamParams {
  const { model } = req;
  const maxTokens = Math.min(req.maxOutputTokens ?? DEFAULT_MAX_TOKENS, model.maxOutput || DEFAULT_MAX_TOKENS);
  const params: BetaMessageStreamParams = {
    model: model.model,
    max_tokens: maxTokens,
    messages: toAnthropicMessages(req.messages),
  };
  if (req.systemPrompt.trim()) params.system = req.systemPrompt;
  // Sampling parameters (temperature/top_p/top_k) are rejected on API version
  // 2026-10-21, so none are sent. Depth is controlled with effort instead.
  if (!model.custom) {
    params.thinking = { type: 'adaptive', display: req.showReasoning ? 'summarized' : 'omitted' };
    if (req.effort) params.output_config = { effort: req.effort as 'low' | 'medium' | 'high' | 'xhigh' | 'max' };
  }
  if (model.fallbacks) {
    // On a policy decline the API retries on its default fallback model in the same call.
    params.betas = [FALLBACK_BETA];
    params.fallbacks = 'default';
  }
  return params;
}

export const anthropicProvider: Provider = {
  async *stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const stream = client(req.apiKey).beta.messages.stream(buildAnthropicParams(req), { signal });
    let fallbackTo: string | undefined;

    for await (const event of stream) {
      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
        else if (event.delta.type === 'thinking_delta' && event.delta.thinking) {
          yield { type: 'reasoning', text: event.delta.thinking };
        }
      } else if (event.type === 'content_block_start') {
        const block = event.content_block;
        if (block.type === 'fallback') fallbackTo = block.to.model;
        else if (block.type === 'thinking') yield { type: 'reasoning', text: '\n\n' };
      }
    }

    const final = await stream.finalMessage();
    const u = final.usage;
    yield {
      type: 'usage',
      input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
      output: u.output_tokens ?? 0,
    };

    let note: string | undefined;
    if (final.stop_reason === 'max_tokens') note = 'The reply hit the max output token limit.';
    else if (final.stop_reason === 'model_context_window_exceeded') note = 'The conversation is longer than the model’s context window.';
    else if (final.stop_reason === 'refusal') {
      const category = final.stop_details?.category;
      note = `Claude declined to answer this request${category ? ` (${category})` : ''}.`;
    }
    const servedBy = fallbackTo ?? (final.model && final.model !== req.model.model ? final.model : undefined);
    yield { type: 'finish', note, servedBy };
  },

  async testKey(apiKey: string, signal: AbortSignal): Promise<void> {
    await client(apiKey).models.list({ limit: 1 }, { signal });
  },
};
