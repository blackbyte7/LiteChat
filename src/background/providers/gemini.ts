import { GoogleGenAI, ThinkingLevel, FinishReason, type Content, type GenerateContentParameters, type Part } from '@google/genai';
import type { Effort, RemoteModel } from '../../lib/types';
import { normalizeTurns, type HistoryMessage, type Provider, type ProviderAuth, type ProviderRequest, type StreamEvent } from './types';

function client({ apiKey }: ProviderAuth): GoogleGenAI {
  // The SDK sends the key in the x-goog-api-key header (v0.3 put it in the URL).
  return new GoogleGenAI({ apiKey });
}

const THINKING_LEVELS: Partial<Record<Effort, ThinkingLevel>> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
  xhigh: ThinkingLevel.XHIGH,
  max: ThinkingLevel.XHIGH,
};

export function toGeminiContents(history: HistoryMessage[]): Content[] {
  return normalizeTurns(history).map((m): Content => {
    const parts: Part[] = [];
    if (m.role === 'user') {
      for (const doc of m.documents) parts.push({ inlineData: { mimeType: doc.mediaType, data: doc.data } });
      for (const img of m.images) parts.push({ inlineData: { mimeType: img.mediaType, data: img.data } });
    }
    if (m.text.trim()) parts.push({ text: m.text });
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
}

export function buildGeminiParams(req: ProviderRequest, signal?: AbortSignal): GenerateContentParameters {
  const config: NonNullable<GenerateContentParameters['config']> = {
    abortSignal: signal,
    // Projects created since 2026-10-26 log requests on Google's side unless told otherwise.
    store: false,
  };
  if (req.systemPrompt.trim()) config.systemInstruction = req.systemPrompt;
  if (req.maxOutputTokens) config.maxOutputTokens = req.maxOutputTokens;
  if (req.model.reasoning) {
    const level = req.effort ? THINKING_LEVELS[req.effort] : undefined;
    config.thinkingConfig = {
      includeThoughts: req.showReasoning,
      ...(level && { thinkingLevel: level }),
    };
  }
  return { model: req.model.model, contents: toGeminiContents(req.messages), config };
}

const FINISH_NOTES: Partial<Record<FinishReason, string>> = {
  [FinishReason.MAX_TOKENS]: 'The reply hit the max output token limit.',
  [FinishReason.SAFETY]: 'Gemini stopped the reply for safety reasons.',
  [FinishReason.RECITATION]: 'Gemini stopped the reply because it resembled copyrighted material.',
  [FinishReason.BLOCKLIST]: 'Gemini stopped the reply (blocked terms).',
  [FinishReason.PROHIBITED_CONTENT]: 'Gemini stopped the reply (prohibited content).',
};

/** Text-generation models only (not embeddings, TTS, image, video, live or audio models). */
export function isGeminiChatModel(id: string, actions: string[] | undefined): boolean {
  if (!id.startsWith('gemini-')) return false;
  if (actions && !actions.includes('generateContent')) return false;
  return !/(embedding|tts|image|nano-banana|omni|decision|live|audio|transcribe|translate|robotics|computer-use)/.test(id);
}

export const geminiProvider: Provider = {
  async *stream(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const stream = await client(req).models.generateContentStream(buildGeminiParams(req, signal));
    let note: string | undefined;
    let usage: { input: number; output: number } | undefined;
    let lastWasThought = false;

    for await (const chunk of stream) {
      if (signal.aborted) break;
      const blocked = chunk.promptFeedback?.blockReason;
      if (blocked) throw new Error(`Gemini blocked the prompt (${blocked}).`);
      const candidate = chunk.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) {
        if (!part.text) continue;
        if (part.thought) {
          if (!lastWasThought) yield { type: 'reasoning', text: '\n\n' };
          yield { type: 'reasoning', text: part.text };
          lastWasThought = true;
        } else {
          yield { type: 'text', text: part.text };
          lastWasThought = false;
        }
      }
      if (candidate?.finishReason) note = FINISH_NOTES[candidate.finishReason] ?? note;
      const meta = chunk.usageMetadata;
      if (meta) {
        usage = {
          input: meta.promptTokenCount ?? 0,
          output: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0),
        };
      }
    }
    if (usage) yield { type: 'usage', ...usage };
    yield { type: 'finish', note };
  },

  async testKey(auth, signal) {
    await client(auth).models.list({ config: { pageSize: 1, abortSignal: signal } });
  },

  async listModels(auth, signal): Promise<RemoteModel[]> {
    const out: RemoteModel[] = [];
    const pager = await client(auth).models.list({ config: { pageSize: 100, abortSignal: signal } });
    for await (const m of pager) {
      const id = (m.name ?? '').replace(/^models\//, '');
      if (!isGeminiChatModel(id, m.supportedActions)) continue;
      out.push({
        id,
        name: m.displayName,
        contextWindow: m.inputTokenLimit,
        maxOutput: m.outputTokenLimit,
        vision: true,
        reasoning: m.thinking ?? false,
      });
    }
    return out;
  },
};
