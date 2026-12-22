import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/** Chrome Web Store screenshots (1280×800, gitignored) and the ones the README shows. */
const STORE = 'docs/store';
const README = '.github/screenshots';
for (const dir of [STORE, README]) mkdirSync(dir, { recursive: true });

const POPUP = { width: 780, height: 580 };

/** Sample history for the sidebar: title, provider, model, age in days. */
const HISTORY = [
  ['Regex for ISO dates', 'openai', 'gpt-6.2-sol', 0],
  ['Weekend in Lisbon', 'gemini', 'gemini-helium', 1],
  ['Review my SQL migration', 'anthropic', 'claude-sonnet-5-6', 1],
  ['Explain CRDTs simply', 'anthropic', 'claude-opus-5-6', 3],
  ['Cover letter feedback', 'openai', 'gpt-6.3-astra', 5],
] as const;

async function open(page: Page, scheme: 'light' | 'dark', query = '') {
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto(`/harness.html${query}`);
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
  await page.evaluate(async (history) => {
    const stored = (await chrome.storage.local.get('chatIndex')) as { chatIndex: unknown[] };
    const samples = history.map(([title, provider, model, days], i) => {
      const at = new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
      return { id: `sample-${i}`, title, model: { provider, model }, createdAt: at, updatedAt: at, messageCount: 2, streaming: false };
    });
    return chrome.storage.local.set({ chatIndex: [...stored.chatIndex, ...samples] });
  }, HISTORY);
  await expect(page.getByText('Explain CRDTs simply')).toBeVisible();
}

async function sendMessage(page: Page, text: string) {
  await page.getByLabel('Message', { exact: true }).fill(text);
  await page.getByLabel('Message', { exact: true }).press('Enter');
  await expect(page.getByText('Inline')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Regenerate reply' })).toBeVisible();
}

async function openPicker(page: Page) {
  await page.getByRole('button', { name: /^Model:/ }).click();
  await page.getByRole('listbox').evaluate((el) => Promise.all(el.parentElement!.getAnimations().map((a) => a.finished)));
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.mouse.move(0, 0);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`chat (${scheme})`, async ({ page }) => {
    await open(page, scheme);
    await sendMessage(page, 'What changed in LiteChat 1.2?');
    await page.getByRole('button', { name: /^(Thinking|Thought for)/ }).click();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `${STORE}/chat-${scheme}.png` });
    await page.screenshot({ path: `${README}/chat-${scheme}.png` });
  });
}

test('model picker', async ({ page }) => {
  await open(page, 'light');
  await openPicker(page);
  await page.screenshot({ path: `${STORE}/model-picker.png` });
});

test('settings', async ({ page }) => {
  await open(page, 'dark');
  await openSettings(page);
  await page.screenshot({ path: `${STORE}/settings.png` });
});

test('popup (README)', async ({ page }) => {
  await page.setViewportSize(POPUP);
  await open(page, 'light', '?view=popup');
  await openPicker(page);
  await page.screenshot({ path: `${README}/model-picker.png` });
  await page.keyboard.press('Escape');
  await openSettings(page);
  await page.screenshot({ path: `${README}/settings.png` });
});
