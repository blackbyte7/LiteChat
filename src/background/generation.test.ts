import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chat } from '../lib/types';
import { providers } from './providers';
import type { StreamEvent } from './providers/types';
import { runGeneration, stopGeneration } from './generation';

const data: Record<string, unknown> = {};
const getPlatformInfo = vi.fn(async () => ({}));

const chat: Chat = {
  id: 'c',
  title: 'T',
  model: { provider: 'openai', model: 'gpt-6.2-sol' },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  messages: [
    { id: 'u', role: 'user', content: 'Hi', createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 'a', role: 'assistant', content: '', createdAt: '2026-12-01T00:00:00.000Z', status: 'streaming' },
  ],
};
const reply = () => (data['chat:c'] as Chat).messages[1]!;

/** Like the OpenAI SDK's streams: after an abort it just ends, without an error. */
function fakeStream(events: StreamEvent[], waitForAbort: boolean) {
  vi.spyOn(providers.openai, 'stream').mockImplementation(async function* (_req, signal) {
    yield* events;
    if (waitForAbort) await new Promise((resolve) => signal.addEventListener('abort', resolve));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const k of Object.keys(data)) delete data[k];
  Object.assign(data, { apiKeys: { openai: 'k' }, 'chat:c': structuredClone(chat) });
  getPlatformInfo.mockClear();
  vi.stubGlobal('chrome', {
    runtime: { getPlatformInfo },
    storage: {
      local: {
        get: async (keys: string | string[]) =>
          Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
        set: async (items: Record<string, unknown>) => void Object.assign(data, structuredClone(items)),
      },
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('runGeneration', () => {
  it('marks a reply as stopped even when the stream ends silently', async () => {
    fakeStream([{ type: 'text', text: 'Partial' }], true);
    const run = runGeneration(chat, 'a');
    await vi.advanceTimersByTimeAsync(200);
    stopGeneration('c');
    await run;
    expect(reply()).toMatchObject({ status: 'stopped', content: 'Partial' });
  });

  it('keeps the worker alive while a model thinks, and only then', async () => {
    fakeStream([], true);
    const run = runGeneration(chat, 'a');
    await vi.advanceTimersByTimeAsync(65_000);
    expect(getPlatformInfo).toHaveBeenCalledTimes(3);
    stopGeneration('c');
    await run;
    await vi.advanceTimersByTimeAsync(65_000);
    expect(getPlatformInfo).toHaveBeenCalledTimes(3);
  });

  it('stores the finished reply', async () => {
    fakeStream([{ type: 'reasoning', text: 'Hm.' }, { type: 'text', text: 'Hello' }, { type: 'finish' }], false);
    await runGeneration(chat, 'a');
    expect(reply()).toMatchObject({ status: 'done', content: 'Hello', reasoning: 'Hm.' });
  });
});
