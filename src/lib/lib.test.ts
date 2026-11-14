import { describe, expect, it } from 'vitest';
import { migrateStorage, convertLegacyChat } from './migration';
import { resolveEffort, resolveModel, listModels } from './models';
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

    expect(local.data.apiKeys).toEqual({ anthropic: 'sk-ant', openai: 'sk-o', gemini: '' });
    expect(sync.data).toEqual({});
    expect(local.data.chatHistory).toBeUndefined();
    expect(local.data.schemaVersion).toBe(1);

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
    const local = fakeArea({ schemaVersion: 1, chatHistory: [legacyChat] });
    expect((await migrateStorage(local, null)).migratedChats).toBe(0);
    expect(local.data.chatHistory).toBeDefined();
  });

  it('initializes a fresh install', async () => {
    const local = fakeArea();
    await migrateStorage(local, fakeArea());
    expect(local.data.settings).toEqual(DEFAULT_SETTINGS);
    expect(local.data.chatIndex).toBeUndefined();
  });
});

describe('convertLegacyChat', () => {
  it('maps unknown providers to OpenAI and retired models to the default', () => {
    const { chat } = convertLegacyChat({ provider: 'openai', model: 'gpt-4o', messages: [] });
    expect(chat.model).toEqual({ provider: 'openai', model: 'gpt-6.1-sol' });
  });
});

describe('resolveEffort', () => {
  it('passes supported levels through', () => {
    expect(resolveEffort(resolveModel({ provider: 'anthropic', model: 'claude-opus-5-5' }), 'xhigh')).toBe('xhigh');
  });
  it('clamps unsupported levels to the nearest one', () => {
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'gpt-6-astra' }), 'none')).toBe('low');
    expect(resolveEffort(resolveModel({ provider: 'gemini', model: 'gemini-4-argon' }), 'max')).toBe('high');
  });
  it('sends nothing for "default" and for custom models', () => {
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'gpt-6-astra' }), 'default')).toBeUndefined();
    expect(resolveEffort(resolveModel({ provider: 'openai', model: 'my-finetune' }), 'high')).toBeUndefined();
  });
});

describe('settings', () => {
  it('normalizes garbage to defaults', () => {
    expect(normalizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ theme: 'neon', providers: { openai: { maxOutputTokens: -5 } } })).toEqual(DEFAULT_SETTINGS);
  });

  it('picks the first provider with a key for new chats', () => {
    expect(pickNewChatModel(DEFAULT_SETTINGS, { anthropic: '', openai: '', gemini: 'k' })).toEqual({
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
      model: { provider: 'openai', model: 'gpt-6.1-sol' },
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      messages: [
        { id: '1', role: 'user', content: 'Hi', createdAt: '2026-11-01T00:00:00.000Z' },
        { id: '2', role: 'assistant', content: 'Hello', createdAt: '2026-11-01T00:00:00.000Z', model: { provider: 'openai', model: 'gpt-6.1-sol' } },
      ],
    });
    expect(md).toContain('# Test');
    expect(md).toContain('## You\n\nHi');
    expect(md).toContain('## GPT-6.1 Sol\n\nHello');
  });
});
