import { describe, expect, it } from 'vitest';
import { migrateStorage, convertLegacyChat } from './migration';
import { canonicalRef, defaultModelFor, resolveEffort, resolveModel, listModels } from './models';
import { parseBackup } from './backup';
import { DEFAULT_SETTINGS, normalizeSettings, pickNewChatModel } from './settings';
import { chatToMarkdown } from './format';
import type { KV } from './storage';
import type { Chat, ChatSummary } from './types';

function fakeArea(initial: Record<string, unknown> = {}): KV & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = structuredClone(initial);
  return {
    data,
    async get(keys) {
      if (keys === null) return structuredClone(data);
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
  };
}

const legacyChat = {
  id: '1713000000000',
  title: 'Old chat',
  provider: 'claude',
  model: 'claude-3-5-sonnet-20240620',
  createdAt: '2025-04-01T10:00:00.000Z',
  updatedAt: '2025-04-01T10:05:00.000Z',
  messages: [
    { role: 'user', content: 'Hi', timestamp: '2025-04-01T10:00:00.000Z', image: 'data:image/png;base64,AAAA' },
    { role: 'assistant', content: 'Hello!', provider: 'claude', model: 'claude-3-5-sonnet-20240620', tokenUsage: { prompt: 5, completion: 2 } },
    { role: 'user', content: 'Again' },
    { role: 'assistant', content: 'Error: Invalid API key', provider: 'claude' },
    { role: 'assistant', content: 'partial', streaming: true },
  ],
};

describe('migrateStorage', () => {
  it('moves keys out of sync storage and splits chat history', async () => {
    const local = fakeArea({ chatHistory: [legacyChat] });
    const sync = fakeArea({
      apiKeys: { openai: 'sk-o', claude: 'sk-ant', gemini: '' },
      modelParameters: { claude: { system_prompt: 'Be nice.' } },
      darkMode: false,
    });

    const result = await migrateStorage(local, sync);
    expect(result.migratedChats).toBe(1);

    expect(local.data.apiKeys).toMatchObject({ anthropic: 'sk-ant', openai: 'sk-o', gemini: '' });
    expect(sync.data).toEqual({});
    expect(local.data.chatHistory).toBeUndefined();
    expect(local.data.schemaVersion).toBe(2);

    const settings = normalizeSettings(local.data.settings);
    expect(settings.systemPrompt).toBe('Be nice.');
    expect(settings.theme).toBe('system');

    const index = local.data.chatIndex as ChatSummary[];
    expect(index).toHaveLength(1);
    const chat = local.data[`chat:${index[0]!.id}`] as Chat;
    expect(chat.model).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5' });
    const [user, reply, , failed, partial] = chat.messages;
    expect(local.data[`img:${user!.images![0]}`]).toBe('data:image/png;base64,AAAA');
    expect(reply).toMatchObject({ status: 'done', usage: { input: 5, output: 2 } });
    expect(failed).toMatchObject({ status: 'error', error: 'Invalid API key', content: '' });
    expect(partial!.status).toBe('interrupted');
  });

  it('is a no-op once migrated', async () => {
    const local = fakeArea({ schemaVersion: 2, chatHistory: [legacyChat] });
    expect((await migrateStorage(local, null)).migratedChats).toBe(0);
    expect(local.data.chatHistory).toBeDefined();
  });

  it('writes nothing but the schema version on a fresh install', async () => {
    const local = fakeArea();
    await migrateStorage(local, fakeArea());
    expect(local.data).toEqual({ schemaVersion: 2 });
  });

  it('never overwrites a key saved while it runs', async () => {
    const local = fakeArea({ apiKeys: { anthropic: 'new-key' } });
    await migrateStorage(local, fakeArea({ apiKeys: { claude: 'old-key' } }));
    expect((local.data.apiKeys as { anthropic: string }).anthropic).toBe('new-key');
  });
});

describe('convertLegacyChat', () => {
  it('maps unknown providers to OpenAI and retired models to the default', () => {
    const { chat } = convertLegacyChat({ provider: 'openai', model: 'gpt-4o', messages: [] });
    expect(chat.model).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' });
  });
});

describe('resolveEffort', () => {
  it('passes supported levels through', () => {
    expect(resolveEffort(resolveModel({ provider: 'anthropic', model: 'claude-opus-5-5' }), 'xhigh')).toBe('xhigh');
  });
  it('clamps unsupported levels to the nearest one', () => {
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'gpt-6.2-astra' }), 'none')).toBe('low');
    expect(resolveEffort(resolveModel({ provider: 'gemini', model: 'gemini-4-carbon' }), 'max')).toBe('high');
  });
  it('sends nothing for "default" and for custom models', () => {
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'gpt-6.2-astra' }), 'default')).toBeUndefined();
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'my-finetune' }), 'high')).toBeUndefined();
  });
});

describe('settings', () => {
  it('normalizes garbage to defaults', () => {
    expect(normalizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ theme: 'neon', providers: { openai: { maxOutputTokens: -5 } } })).toEqual(DEFAULT_SETTINGS);
  });

  it('picks the first provider with a key for new chats', () => {
    expect(pickNewChatModel(DEFAULT_SETTINGS, { anthropic: '', openai: '', gemini: 'k', openrouter: '', ollama: '' })).toEqual({
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
    });
  });

  it('lists custom models after built-ins', () => {
    const settings = normalizeSettings({ providers: { openai: { customModels: ['gpt-7-preview', 'gpt-6-luna'] } } });
    const custom = listModels(settings).filter((m) => m.custom);
    expect(custom.map((m) => m.model)).toEqual(['gpt-7-preview']);
  });
});

describe('chatToMarkdown', () => {
  it('renders a readable transcript', () => {
    const md = chatToMarkdown({
      id: 'c',
      title: 'Test',
      model: { provider: 'openai', model: 'gpt-6.2-sol' },
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      messages: [
        { id: '1', role: 'user', content: 'Hi', createdAt: '2026-11-01T00:00:00.000Z' },
        { id: '2', role: 'assistant', content: 'Hello', createdAt: '2026-11-01T00:00:00.000Z', model: { provider: 'openai', model: 'gpt-6.2-sol' } },
      ],
    });
    expect(md).toContain('# Test');
    expect(md).toContain('## You\n\nHi');
    expect(md).toContain('## GPT-6.2 Sol\n\nHello');
  });
});

describe('model aliases (schema v2)', () => {
  it('maps retired ids to their replacements', () => {
    expect(canonicalRef({ provider: 'openai', model: 'gpt-6-astra' })).toEqual({ provider: 'openai', model: 'gpt-6.2-astra' });
    expect(canonicalRef({ provider: 'gemini', model: 'gemini-4-argon' })).toEqual({ provider: 'gemini', model: 'gemini-4-carbon' });
    expect(resolveModel({ provider: 'openai', model: 'gpt-6.1-sol' }).name).toBe('GPT-6.2 Sol');
  });

  it('rewrites stored chats and settings when upgrading from v1', async () => {
    const chat = {
      id: 'c1',
      title: 'T',
      model: { provider: 'gemini', model: 'gemini-4-argon' },
      createdAt: 'x',
      updatedAt: 'x',
      messages: [{ id: 'm', role: 'assistant', content: 'hi', createdAt: 'x', model: { provider: 'openai', model: 'gpt-6-astra' } }],
    };
    const local = fakeArea({
      schemaVersion: 1,
      'chat:c1': chat,
      chatIndex: [{ id: 'c1', title: 'T', model: chat.model, createdAt: 'x', updatedAt: 'x', messageCount: 1, streaming: false }],
      settings: { defaultModel: { provider: 'openai', model: 'gpt-6.1-sol' } },
    });
    await migrateStorage(local, null);
    const stored = local.data['chat:c1'] as Chat;
    expect(stored.model.model).toBe('gemini-4-carbon');
    expect(stored.messages[0]!.model!.model).toBe('gpt-6.2-astra');
    expect((local.data.chatIndex as ChatSummary[])[0]!.model.model).toBe('gemini-4-carbon');
    expect(normalizeSettings(local.data.settings).defaultModel).toEqual({ provider: 'openai', model: 'gpt-6.2-sol' });
  });
});

describe('list-only providers', () => {
  it('use the first listed model as their default', () => {
    expect(defaultModelFor('openrouter')).toBeUndefined();
    const remote = { openrouter: { fetchedAt: 'x', models: [{ id: 'a/b', name: 'A B', contextWindow: 1000 }] } };
    expect(defaultModelFor('openrouter', remote)).toMatchObject({ model: 'a/b', name: 'A B', remote: true });
    expect(listModels(DEFAULT_SETTINGS, remote).some((m) => m.model === 'a/b')).toBe(true);
  });
});

describe('parseBackup', () => {
  const backup = {
    app: 'LiteChat',
    chats: [
      {
        id: 'c',
        title: 'Chat',
        model: { provider: 'openai', model: 'gpt-6-astra' },
        messages: [
          { id: '1', role: 'user', content: 'hi', createdAt: 'x', files: [{ id: 'f', name: 'a.pdf', mediaType: 'application/pdf', size: 3 }] },
          { id: '2', role: 'assistant', content: 'yo', createdAt: 'x', status: 'streaming' },
          { id: '3', role: 'system', content: 'dropped' },
        ],
      },
      { id: 'bad', model: { provider: 'nope', model: 'x' }, messages: [] },
    ],
    images: { i: 'data:image/png;base64,AA', evil: 'javascript:alert(1)' },
    files: { f: 'data:application/pdf;base64,AA' },
  };

  it('keeps valid chats, sanitizes messages and drops non-data URLs', () => {
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.chats).toHaveLength(1);
    const chat = parsed.chats[0]!;
    expect(chat.model.model).toBe('gpt-6.2-astra');
    expect(chat.messages.map((m) => m.id)).toEqual(['1', '2']);
    expect(chat.messages[1]!.status).toBe('interrupted');
    expect(chat.messages[0]!.files![0]!.name).toBe('a.pdf');
    expect(Object.keys(parsed.images)).toEqual(['i']);
    expect(Object.keys(parsed.files)).toEqual(['f']);
  });

  it('rejects files that are not LiteChat backups', () => {
    expect(() => parseBackup('{oops')).toThrow('not valid JSON');
    expect(() => parseBackup('{"chats": []}')).toThrow('not a LiteChat backup');
  });
});
