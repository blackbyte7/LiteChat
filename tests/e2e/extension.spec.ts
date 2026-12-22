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

test('popup asks for a provider on first run and leads to its settings', async ({ openPage }) => {
  const page = await openPage('popup.html');
  await expect(page.getByRole('heading', { name: 'Connect a provider to start' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Model:/ })).toContainText('Claude Opus 5.6');
  await page.getByRole('main').getByRole('button', { name: /^OpenAI/ }).click();
  await expect(page.getByRole('button', { name: /^OpenAI/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('API key')).toBeVisible();
});

test('popup shows the welcome screen once a key is set', async ({ openPage, worker }) => {
  await seedStorage(worker, { apiKeys: { ...KEYS, anthropic: '', gemini: 'AIza-e2e' } });
  const page = await openPage('popup.html');
  await expect(page.getByRole('heading', { name: 'How can I help?' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Model:/ })).toContainText('Gemini Helium');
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

  expect(body).toMatchObject({ model: 'claude-opus-5-6', stream: true, cache_control: { type: 'ephemeral' } });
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
  await page.getByRole('button', { name: 'Data' }).click();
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

test('a draft survives closing the popup', async ({ openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  const first = await openPage('popup.html');
  await first.getByLabel('Message', { exact: true }).fill('Half a thought');
  await first.close();
  const second = await openPage('popup.html');
  await expect(second.getByLabel('Message', { exact: true })).toHaveValue('Half a thought');
});

test('images in a reply are links and are never requested', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  const leaked: string[] = [];
  await context.route('https://evil.example/**', async (route) => {
    leaked.push(route.request().url());
    await route.abort();
  });
  await context.route('https://api.anthropic.com/v1/messages*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('Look: ![chart](https://evil.example/p.png?q=secret) done.') }),
  );
  const page = await openPage('panel.html?view=tab');
  await page.getByLabel('Message', { exact: true }).fill('Show me');
  await page.getByLabel('Message', { exact: true }).press('Enter');
  await expect(page.getByRole('link', { name: 'Image: chart' })).toBeVisible();
  // The content security policy blocks images from elsewhere as a second barrier.
  const blocked = await page.evaluate(
    () =>
      new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), { once: true });
        new Image().src = 'https://evil.example/direct.png';
      }),
  );
  expect(blocked).toBe('img-src');
  expect(leaked).toEqual([]);
});

test('an attached image opens in the viewer and search finds message text', async ({ context, openPage, worker }) => {
  await seedStorage(worker, { apiKeys: KEYS });
  await context.route('https://api.anthropic.com/v1/messages*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: anthropicStream('It shows a tiny platypus.') }),
  );
  const page = await openPage('panel.html?view=tab');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await page.locator('input[type="file"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByLabel('Message', { exact: true }).fill('What is this?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('It shows a tiny platypus.')).toBeVisible();

  await page.getByRole('button', { name: 'View attached image' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.keyboard.press('Control+k');
  await expect(page.getByLabel('Search chats')).toBeFocused();
  await page.keyboard.type('platypus');
  await expect(page.getByRole('navigation', { name: 'Chats' }).getByText('It shows a tiny platypus.')).toBeVisible();
});

test('settings keep every change and reject a bad OpenRouter key', async ({ context, openPage, worker }) => {
  // OpenRouter is an optional permission here, so the replies need CORS headers.
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await context.route('https://openrouter.ai/api/v1/models', (route) => route.fulfill({ headers, json: { data: [{ id: 'a/b' }] } }));
  await context.route('https://openrouter.ai/api/v1/key', (route) =>
    route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 401, headers, json: { error: { message: 'User not found.', code: 401 } } }),
  );
  const page = await openPage('options.html');
  const max = page.getByLabel('Max output tokens');
  await max.fill('');
  await max.pressSequentially('12000');
  // Clicking away blurs the field, so two changes are saved back to back.
  await page.getByRole('button', { name: 'General' }).click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect
    .poll(async () => (await worker.evaluate(() => chrome.storage.local.get('settings'))).settings)
    .toMatchObject({ theme: 'dark', providers: { anthropic: { maxOutputTokens: 12000 } } });

  const error = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'testKey', provider: 'openrouter', apiKey: 'sk-or-bad' }));
  expect(error).toMatchObject({ ok: false, error: expect.stringContaining('rejected the API key') });
});
