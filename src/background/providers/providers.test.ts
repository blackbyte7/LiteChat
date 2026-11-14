import { describe, expect, it } from 'vitest';
import { resolveModel } from '../../lib/models';
import type { ProviderRequest, HistoryMessage } from './types';
import { normalizeTurns, parseDataUrl } from './types';
import { buildAnthropicParams, toAnthropicMessages } from './anthropic';
import { buildOpenAIParams, toOpenAIInput } from './openai';
import { buildGeminiParams, toGeminiContents } from './gemini';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const img = parseDataUrl(PNG)!;

const history: HistoryMessage[] = [
  { role: 'assistant', text: 'stray leading reply', images: [] },
  { role: 'user', text: 'What is in this picture?', images: [img] },
  { role: 'assistant', text: 'A cat.', images: [] },
  { role: 'user', text: 'Are you sure?', images: [] },
  { role: 'user', text: 'Look again.', images: [] },
];

function request(provider: 'anthropic' | 'openai' | 'gemini', model: string, extra: Partial<ProviderRequest> = {}): ProviderRequest {
  return {
    apiKey: 'test',
    model: resolveModel({ provider, model }),
    systemPrompt: 'Be brief.',
    messages: history,
    showReasoning: true,
    ...extra,
  };
}

describe('normalizeTurns', () => {
  it('drops leading assistant turns and merges consecutive roles', () => {
    const turns = normalizeTurns(history);
    expect(turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);
    expect(turns[2]!.text).toBe('Are you sure?\n\nLook again.');
  });

  it('skips empty messages', () => {
    expect(normalizeTurns([{ role: 'user', text: '  ', images: [] }])).toEqual([]);
  });
});

describe('parseDataUrl', () => {
  it('splits media type and data', () => {
    expect(img).toMatchObject({ mediaType: 'image/png', data: 'iVBORw0KGgo=' });
    expect(parseDataUrl('not a data url')).toBeNull();
  });
});

describe('anthropic', () => {
  it('puts images before text and never sends sampling parameters', () => {
    const params = buildAnthropicParams(request('anthropic', 'claude-opus-5-5', { effort: 'high' }));
    expect(params).not.toHaveProperty('temperature');
    expect(params).not.toHaveProperty('top_p');
    expect(params).not.toHaveProperty('top_k');
    expect(params.system).toBe('Be brief.');
    expect(params.thinking).toEqual({ type: 'adaptive', display: 'summarized' });
    expect(params.output_config).toEqual({ effort: 'high' });
    expect(params.max_tokens).toBe(64_000);
    const first = params.messages[0]!;
    expect(Array.isArray(first.content) && first.content.map((b) => b.type)).toEqual(['image', 'text']);
  });

  it('enables server-side fallbacks only on models that support them', () => {
    expect(buildAnthropicParams(request('anthropic', 'claude-opus-5-5'))).toMatchObject({
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
    });
    expect(buildAnthropicParams(request('anthropic', 'claude-haiku-5-5'))).not.toHaveProperty('fallbacks');
  });

  it('sends a minimal request for custom models', () => {
    const params = buildAnthropicParams(request('anthropic', 'claude-some-future-model', { effort: 'high' }));
    expect(params).not.toHaveProperty('thinking');
    expect(params).not.toHaveProperty('output_config');
  });

  it('omits empty text blocks', () => {
    const msgs = toAnthropicMessages([{ role: 'user', text: '', images: [img] }]);
    expect(msgs[0]!.content).toHaveLength(1);
  });
});

describe('openai', () => {
  it('uses the Responses API shape with store disabled', () => {
    const params = buildOpenAIParams(request('openai', 'gpt-6.1-sol', { effort: 'medium', maxOutputTokens: 4000 }));
    expect(params).toMatchObject({
      model: 'gpt-6.1-sol',
      stream: true,
      store: false,
      instructions: 'Be brief.',
      max_output_tokens: 4000,
      reasoning: { effort: 'medium', summary: 'auto' },
    });
    expect(params).not.toHaveProperty('temperature');
  });

  it('does not ask for a reasoning summary when reasoning is off', () => {
    const params = buildOpenAIParams(request('openai', 'gpt-6-luna', { effort: 'none' }));
    expect(params.reasoning).toEqual({ effort: 'none' });
  });

  it('maps images to input_image parts', () => {
    const input = toOpenAIInput(history);
    expect(input[0]).toMatchObject({
      role: 'user',
      content: [
        { type: 'input_text', text: 'What is in this picture?' },
        { type: 'input_image', image_url: PNG },
      ],
    });
  });
});

describe('gemini', () => {
  it('uses model/user roles and inline image data', () => {
    const contents = toGeminiContents(history);
    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[0]!.parts![0]).toEqual({ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } });
  });

  it('sends the system instruction and thinking level', () => {
    const params = buildGeminiParams(request('gemini', 'gemini-4-hydrogen', { effort: 'xhigh' }));
    expect(params.config?.systemInstruction).toBe('Be brief.');
    expect(params.config?.thinkingConfig).toEqual({ includeThoughts: true, thinkingLevel: 'XHIGH' });
  });
});
