/**
 * Development harness only (never bundled into the extension): an in-page
 * stand-in for the chrome.* APIs LiteChat uses, plus a fake Anthropic
 * streaming endpoint, so the UI and the real worker code can be exercised in
 * a normal browser tab with `npm run harness`.
 */
import pkg from '../package.json' with { type: 'json' };

type Listener = (...args: unknown[]) => unknown;

const store = new Map<string, unknown>();
const changeListeners = new Set<Listener>();
const messageListeners = new Set<Listener>();
const clone = <T,>(v: T): T => (v === undefined ? v : structuredClone(v));

function emit(changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) {
  for (const l of changeListeners) l(changes, 'local');
}

const local = {
  async get(keys: string | string[] | null) {
    if (keys === null) return Object.fromEntries([...store].map(([k, v]) => [k, clone(v)]));
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => store.has(k)).map((k) => [k, clone(store.get(k))]));
  },
  async set(items: Record<string, unknown>) {
    const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
    for (const [k, v] of Object.entries(items)) {
      changes[k] = { oldValue: store.get(k), newValue: clone(v) };
      store.set(k, clone(v));
    }
    queueMicrotask(() => emit(changes));
  },
  async remove(keys: string | string[]) {
    const changes: Record<string, { oldValue?: unknown }> = {};
    for (const k of Array.isArray(keys) ? keys : [keys]) {
      changes[k] = { oldValue: store.get(k) };
      store.delete(k);
    }
    queueMicrotask(() => emit(changes));
  },
  async getBytesInUse() {
    return JSON.stringify([...store]).length;
  },
  async getKeys() {
    return [...store.keys()];
  },
  async setAccessLevel() {},
};

const emptyArea = { get: async () => ({}), set: async () => {}, remove: async () => {} };

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local,
    sync: emptyArea,
    onChanged: { addListener: (l: Listener) => changeListeners.add(l), removeListener: (l: Listener) => changeListeners.delete(l) },
  },
  runtime: {
    id: 'harness',
    getURL: (p: string) => `/${p}`,
    getManifest: () => ({ version: pkg.version }),
    getPlatformInfo: async () => ({}),
    onMessage: { addListener: (l: Listener) => messageListeners.add(l) },
    sendMessage: (message: unknown) =>
      new Promise((resolve) => {
        for (const l of messageListeners) {
          if (l(clone(message), { id: 'harness' }, resolve) === true) return;
        }
        resolve(undefined);
      }),
  },
  permissions: {
    contains: async () => true,
    request: async () => true,
    onAdded: { addListener: () => {}, removeListener: () => {} },
    onRemoved: { addListener: () => {}, removeListener: () => {} },
  },
  windows: { getCurrent: async () => ({ id: 1 }) },
  sidePanel: { open: async () => {} },
  tabs: { create: async () => ({}) },
};

// ── Fake Anthropic streaming endpoint ───────────────────────────────────────
const REPLY = `Here's what's new in **LiteChat 1.2**:

1. **New models:** Claude Opus 5.6 and Sonnet 5.6, GPT-6.3 Astra and Gemini Helium.
2. **Search** finds text inside your messages, not just titles.
3. **Drafts** are kept when the popup closes.

| Provider | Default model |
| --- | --- |
| Anthropic | Claude Opus 5.6 |
| OpenAI | GPT-6.2 Sol |
| Google | Gemini Helium |

\`\`\`ts
await send({ type: 'sendMessage', chatId, content, images, files });
\`\`\`

Inline \`code\` works too.`;

function sse(events: object[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      for (const e of events) {
        controller.enqueue(enc.encode(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`));
        await new Promise((r) => setTimeout(r, 25));
      }
      controller.close();
    },
  });
}

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('api.anthropic.com')) return realFetch(input, init);
  if (url.includes('/v1/models')) {
    const data = [
      ['claude-opus-5-6', 'Claude Opus 5.6'],
      ['claude-sonnet-5-6', 'Claude Sonnet 5.6'],
      ['claude-opus-5-5', 'Claude Opus 5.5'],
      ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
      ['claude-haiku-5-5', 'Claude Haiku 5.5'],
      ['claude-fable-5-2', 'Claude Fable 5.2'],
      ['claude-opus-5', 'Claude Opus 5'],
      ['claude-sonnet-5', 'Claude Sonnet 5'],
    ].map(([id, display_name]) => ({ type: 'model', id, display_name, created_at: '2026-11-01T00:00:00Z', max_input_tokens: 1_000_000 }));
    return new Response(JSON.stringify({ data, has_more: false, first_id: data[0]!.id, last_id: data[data.length - 1]!.id }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  const body = JSON.parse(String(init?.body ?? '{}')) as { model: string };
  if (body.model === 'claude-haiku-5-5') {
    return new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }
  const words = REPLY.split(/(?<=\s)/);
  const events = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 42, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    ...['The user wants an overview. ', 'I will list the main changes ', 'and show a table and a code block.'].map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: t } })),
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...words.map((w) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: w } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 187 } },
    { type: 'message_stop' },
  ];
  return new Response(sse(events), { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

// Seed a key so the composer is usable (?fresh shows the first-run screen instead).
if (!new URLSearchParams(location.search).has('fresh')) void local.set({ apiKeys: { anthropic: 'sk-ant-harness', openai: '', gemini: '', openrouter: '', ollama: '' } });
