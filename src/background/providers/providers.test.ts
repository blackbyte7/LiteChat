import { describe, expect, it } from 'vitest';
import { resolveModel } from '../../lib/models';
import type { ProviderRequest, HistoryMessage } from './types';
import { normalizeTurns, parseDataUrl } from './types';
import { buildAnthropicParams, toAnthropicMessages } from './anthropic';
import { buildOpenAIParams, toOpenAIInput } from './openai';
import { buildGeminiParams, isGeminiChatModel, toGeminiContents } from './gemini';
import OpenAI from 'openai';
import { addOpenRouterReasoning, buildCompatParams, mapOpenRouterModel } from './compat';
import { isOpenAIChatModel, isSummaryRejection } from './openai';
import { errorDetail, friendlyError, isAbortError } from './errors';
import { decodeTextDataUrl, inlineTextFile } from './types';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const img = parseDataUrl(PNG)!;

const history: HistoryMessage[] = [
  { role: 'assistant', text: 'stray leading reply', images: [], documents: [] },
  { role: 'user', text: 'What is in this picture?', images: [img], documents: [] },
  { role: 'assistant', text: 'A cat.', images: [], documents: [] },
  { role: 'user', text: 'Are you sure?', images: [], documents: [] },
  { role: 'user', text: 'Look again.', images: [], documents: [] },
];

const PDF = 'data:application/pdf;base64,JVBERi0xLjQ=';
const pdfDoc = { ...parseDataUrl(PDF)!, name: 'report.pdf' };
const withPdf: HistoryMessage[] = [{ role: 'user', text: 'Summarize this.', images: [img], documents: [pdfDoc] }];

function request(provider: 'anthropic' | 'openai' | 'gemini' | 'openrouter' | 'ollama', model: string, extra: Partial<ProviderRequest> = {}): ProviderRequest {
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
    expect(normalizeTurns([{ role: 'user', text: '  ', images: [], documents: [] }])).toEqual([]);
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
    const params = buildAnthropicParams(request('anthropic', 'claude-opus-5-6', { effort: 'high' }));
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
    expect(buildAnthropicParams(request('anthropic', 'claude-opus-5-6'))).toMatchObject({
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
    });
    expect(buildAnthropicParams(request('anthropic', 'claude-haiku-5-5'))).not.toHaveProperty('fallbacks');
  });

  it('sends a minimal request for custom models', () => {
    const params = buildAnthropicParams(request('anthropic', 'claude-some-future-model'));
    expect(params).not.toHaveProperty('thinking');
    expect(params).not.toHaveProperty('output_config');
  });

  it('omits empty text blocks', () => {
    const msgs = toAnthropicMessages([{ role: 'user', text: '', images: [img], documents: [] }]);
    expect(msgs[0]!.content).toHaveLength(1);
  });
});

describe('openai', () => {
  it('uses the Responses API shape with store disabled', () => {
    const params = buildOpenAIParams(request('openai', 'gpt-6.2-sol', { effort: 'medium', maxOutputTokens: 4000 }));
    expect(params).toMatchObject({
      model: 'gpt-6.2-sol',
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
    const params = buildGeminiParams(request('gemini', 'gemini-helium', { effort: 'xhigh' }));
    expect(params.config?.systemInstruction).toBe('Be brief.');
    expect(params.config?.thinkingConfig).toEqual({ includeThoughts: true, thinkingLevel: 'XHIGH' });
  });

  it('opts out of request logging', () => {
    expect(buildGeminiParams(request('gemini', 'gemini-helium')).config?.store).toBe(false);
  });
});

describe('attachments', () => {
  it('sends PDFs as native document parts to each provider', () => {
    const claude = buildAnthropicParams(request('anthropic', 'claude-opus-5-6', { messages: withPdf }));
    const blocks = claude.messages[0]!.content as { type: string; title?: string }[];
    expect(blocks.map((b) => b.type)).toEqual(['document', 'image', 'text']);
    expect(blocks[0]!.title).toBe('report.pdf');

    const openai = toOpenAIInput(withPdf)[0] as { content: { type: string; filename?: string }[] };
    expect(openai.content[0]).toMatchObject({ type: 'input_file', filename: 'report.pdf', file_data: PDF });

    const gemini = toGeminiContents(withPdf)[0]!;
    expect(gemini.parts![0]).toEqual({ inlineData: { mimeType: 'application/pdf', data: 'JVBERi0xLjQ=' } });
  });

  it('decodes UTF-8 text files and wraps them for inlining', () => {
    const url = 'data:text/plain;charset=utf-8;base64,' + btoa(String.fromCharCode(...new TextEncoder().encode('héllo')));
    expect(decodeTextDataUrl(url)).toBe('héllo');
    expect(inlineTextFile('a "b".md', 'x')).toBe('<attachment name="a \'b\'.md">\nx\n</attachment>');
  });
});

describe('prompt caching', () => {
  it('turns on automatic caching for Claude', () => {
    expect(buildAnthropicParams(request('anthropic', 'claude-sonnet-5-6')).cache_control).toEqual({ type: 'ephemeral' });
  });
});

describe('openrouter / ollama', () => {
  it('builds Chat Completions requests with usage reporting', () => {
    const params = buildCompatParams(request('openrouter', 'some/model', { maxOutputTokens: 1000, messages: withPdf }), true);
    expect(params).toMatchObject({ model: 'some/model', stream: true, stream_options: { include_usage: true }, max_tokens: 1000 });
    expect(params.messages[0]).toEqual({ role: 'system', content: 'Be brief.' });
    const user = params.messages[1] as { content: { type: string }[] };
    expect(user.content.map((p) => p.type)).toEqual(['file', 'text', 'image_url']);
  });

  it('leaves PDFs out (with a note) for models that cannot read them', () => {
    const params = buildCompatParams(request('ollama', 'llama4', { messages: withPdf }), false);
    const user = params.messages[1] as { content: { type: string; text?: string }[] };
    expect(user.content.map((p) => p.type)).toEqual(['text', 'image_url']);
    expect(user.content[0]!.text).toContain('report.pdf');
  });
});

describe('model list filters', () => {
  it('keeps chat models only', () => {
    expect(isOpenAIChatModel('gpt-6.2-sol')).toBe(true);
    expect(isOpenAIChatModel('text-embedding-3-large')).toBe(false);
    expect(isOpenAIChatModel('gpt-realtime-2.1')).toBe(false);
    expect(isOpenAIChatModel('chat-latest')).toBe(true);
    expect(isGeminiChatModel('gemini-helium', ['generateContent'])).toBe(true);
    expect(isGeminiChatModel('gemini-nano-banana-3', ['generateContent'])).toBe(false);
    expect(isGeminiChatModel('gemini-omni-1.2-flash', ['generateContent'])).toBe(false);
    expect(isGeminiChatModel('gemini-decision-1', ['generateContent'])).toBe(false);
    expect(isGeminiChatModel('gemini-4-live', ['generateContent'])).toBe(false);
    expect(isGeminiChatModel('gemini-embedding-2', ['embedContent'])).toBe(false);
  });
});

describe('openrouter models', () => {
  it('reads reasoning support from the listing', () => {
    expect(mapOpenRouterModel({ id: 'a/b', reasoning: { mandatory: true, supported_efforts: null } })).toMatchObject({
      reasoning: true,
      efforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    });
    expect(mapOpenRouterModel({ id: 'a/b', reasoning: { supported_efforts: ['high', 'low'] } })!.efforts).toEqual(['low', 'high']);
    expect(mapOpenRouterModel({ id: 'a/b', reasoning: { mandatory: false } })).toMatchObject({ reasoning: true, efforts: [] });
    expect(mapOpenRouterModel({ id: 'a/b' })!.reasoning).toBeUndefined();
    expect(mapOpenRouterModel({ id: 'a/b:batch' })).toBeNull();
  });

  it('sends effort and hides reasoning only for reasoning models', () => {
    const base = request('openrouter', 'a/b', { effort: 'high', showReasoning: false });
    const plain = buildCompatParams(base, true);
    addOpenRouterReasoning(plain, base);
    expect(plain).not.toHaveProperty('reasoning');
    const reasoning = { ...base, model: { ...base.model, reasoning: true } };
    const params = buildCompatParams(reasoning, true);
    addOpenRouterReasoning(params, reasoning);
    expect(params).toHaveProperty('reasoning', { effort: 'high', exclude: true });
  });
});

describe('errors', () => {
  const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });

  it('extracts the message from JSON bodies', () => {
    const google = '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}';
    expect(errorDetail(httpError(400, google))).toBe('API key not valid. Please pass a valid API key.');
    expect(errorDetail(httpError(400, '400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long"}}'))).toBe(
      'prompt is too long',
    );
    expect(errorDetail(httpError(400, '400 Unsupported value {x}'))).toBe('Unsupported value {x}');
    expect(friendlyError('gemini', httpError(400, google))).toContain('rejected the API key');
  });

  it('tells keys, billing, permissions and rate limits apart', () => {
    expect(friendlyError('anthropic', httpError(400, 'Your credit balance is too low to access the Anthropic API.'))).toContain('billing');
    expect(friendlyError('openai', httpError(429, '429 You exceeded your current quota, please check your plan'))).toContain('billing');
    expect(friendlyError('openai', httpError(429, '429 Rate limit reached'))).toContain('rate limit');
    expect(friendlyError('openai', httpError(403, '403 Country not supported'))).toBe('OpenAI refused the request: Country not supported');
    expect(friendlyError('anthropic', new Error('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'))).toContain('overloaded');
  });

  it('recognizes aborts and rejected reasoning summaries', () => {
    expect(isAbortError(new OpenAI.APIUserAbortError())).toBe(true);
    expect(isAbortError(new Error('boom'))).toBe(false);
    const rejected = OpenAI.APIError.generate(
      400,
      { error: { message: 'Your organization must be verified to generate reasoning summaries.', param: 'reasoning.summary' } },
      undefined,
      new Headers(),
    );
    expect(isSummaryRejection(rejected)).toBe(true);
    expect(isSummaryRejection(httpError(400, 'nope'))).toBe(false);
  });
});
