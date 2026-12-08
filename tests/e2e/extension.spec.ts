import { anthropicStream, expect, seedStorage, test } from './fixtures';

const KEYS = { anthropic: 'sk-ant-e2e', openai: '', gemini: '', openrouter: '', ollama: '' };

test('loads with the manifest permissions and icons', async ({ worker }) => {
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(manifest.host_permissions).toEqual([
    'https://api.openai.com/*',
    'https://api.anthropic.com/*',
    'https://generativelanguage.googleapis.com/*',
  ]);
  expect(manifest.optional_host_permissions).toContain('https://openrouter.ai/*');
  expect(manifest.icons?.['128']).toBe('icons/icon-128.png');
});

test('popup shows the welcome screen and asks for a key', async ({ openPage }) => {
  const page = await openPage('popup.html');
  await expect(page.getByRole('heading', { name: 'How can I help?' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Model:/ })).toContainText('Claude Opus 5.5');
  await expect(page.getByText('No Anthropic API key yet.')).toBeVisible();
});

test('saving a key in settings marks it as saved', async ({ openPage, worker }) => {
  const page = await openPage('options.html');
  await page.getByLabel('API key').first().fill('sk-ant-test-key');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('Anthropic key saved.')).toBeVisible();
  const stored = await worker.evaluate(() => chrome.storage.local.get('apiKeys'));
  expect((stored.apiKeys as { anthropic: string }).anthropic).toBe('sk-ant-test-key');
  // Keys must never be written to sync storage.
  expect(await worker.evaluate(() => chrome.storage.sync.get(null))).toEqual({});
});

test('streams a reply from the background worker', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  let body: Record<string, unknown> | undefined;
  await context.route('https://api.anthropic.com/v1/messages*', async (route) => {
    body = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('Hello from **the test** reply.') });
  });

  const page = await openPage('panel.html?view=tab');
  await page.getByLabel('Message', { exact: true }).fill('Hi there');
  await page.getByLabel('Message', { exact: true }).press('Enter');

  await expect(page.locator('.md strong', { hasText: 'the test' })).toBeVisible();
  await expect(page.getByText('12 in · 34 out')).toBeVisible();
  // The chat is titled from the first message and listed in the sidebar.
  await expect(page.getByRole('navigation', { name: 'Chats' }).getByRole('button', { name: /Hi there/ })).toBeVisible();

  expect(body).toMatchObject({ model: 'claude-opus-5-5', stream: true, cache_control: { type: 'ephemeral' } });
  expect(body).not.toHaveProperty('temperature');
});

test('a reply keeps streaming after the page is closed', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  await context.route('https://api.anthropic.com/v1/messages*', async (route) => {
    await new Promise((r) => setTimeout(r, 1_500));
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('Finished while closed.') });
  });

  const first = await openPage('popup.html');
  await first.getByLabel('Message', { exact: true }).fill('Long question');
  await first.getByLabel('Message', { exact: true }).press('Enter');
  await expect(first.getByRole('button', { name: 'Stop generating' })).toBeVisible();
  await first.close();

  await expect
    .poll(async () => {
      const all = await worker.evaluate(() => chrome.storage.local.get(null));
      return Object.entries(all)
        .filter(([k]) => k.startsWith('chat:'))
        .flatMap(([, c]) => (c as { messages: { content: string; status?: string }[] }).messages)
        .find((m) => m.status === 'done')?.content;
    }, { timeout: 10_000 })
    .toBe('Finished while closed.');

  const second = await openPage('popup.html');
  await expect(second.getByText('Finished while closed.')).toBeVisible();
});

test('shows a readable error and lets the user retry', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  let calls = 0;
  await context.route('https://api.anthropic.com/v1/messages*', async (route) => {
    calls++;
    if (calls === 1) {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }),
      });
    } else {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('Second time lucky.') });
    }
  });

  const page = await openPage('panel.html?view=tab');
  await page.getByLabel('Message', { exact: true }).fill('Hello');
  await page.getByLabel('Message', { exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Anthropic rejected the API key');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Second time lucky.')).toBeVisible();
});

test('imports a backup file', async ({ openPage }) => {
  const page = await openPage('options.html');
  const backup = {
    app: 'LiteChat',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    chats: [
      {
        id: 'imported-1',
        title: 'Imported conversation',
        model: { provider: 'openai', model: 'gpt-6-astra' },
        createdAt: '2026-11-01T10:00:00.000Z',
        updatedAt: '2026-11-01T10:00:00.000Z',
        messages: [
          { id: 'a', role: 'user', content: 'Old question', createdAt: '2026-11-01T10:00:00.000Z' },
          { id: 'b', role: 'assistant', content: 'Old answer', createdAt: '2026-11-01T10:00:01.000Z', status: 'done' },
        ],
      },
    ],
    images: {},
    files: {},
  };
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByText('Imported 1 chat.')).toBeVisible();

  const app = await openPage('panel.html?view=tab');
  await app.getByRole('button', { name: /Imported conversation/ }).click();
  await expect(app.getByText('Old answer')).toBeVisible();
  // The retired model id was mapped to its replacement on import.
  await expect(app.getByRole('button', { name: /^Model:/ })).toContainText('GPT-6.2 Astra');
});

test('per-chat instructions are sent as the system prompt', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  let body: { system?: string } | undefined;
  await context.route('https://api.anthropic.com/v1/messages*', async (route) => {
    body = route.request().postDataJSON() as { system?: string };
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('Ok.') });
  });

  const page = await openPage('panel.html?view=tab');
  await page.getByRole('button', { name: 'Instructions for this chat' }).click();
  await page.locator('#chat-instructions').fill('Answer like a pirate.');
  await page.getByRole('button', { name: 'Save for this chat' }).click();
  await page.getByLabel('Message', { exact: true }).fill('Hello');
  await page.getByLabel('Message', { exact: true }).press('Enter');
  await expect(page.getByText('Ok.')).toBeVisible();
  expect(body?.system).toBe('Answer like a pirate.');
});
