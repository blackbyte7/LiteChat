import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = 'docs/store';
mkdirSync(OUT, { recursive: true });

async function sendMessage(page: Page, text: string) {
  await page.getByLabel('Message', { exact: true }).fill(text);
  await page.getByLabel('Message', { exact: true }).press('Enter');
  await expect(page.getByText('Inline')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Regenerate reply' })).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
  test(`chat (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/harness.html');
    await sendMessage(page, 'What changed in LiteChat 1.1?');
    await page.getByRole('button', { name: 'Thinking' }).click();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `${OUT}/chat-${scheme}.png` });
  });
}

test('model picker', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/harness.html');
  await page.getByRole('button', { name: /^Model:/ }).click();
  await page.getByRole('button', { name: /More Anthropic models/ }).click();
  await page.getByRole('listbox').evaluate((el) => Promise.all(el.parentElement!.getAnimations().map((a) => a.finished)));
  await page.screenshot({ path: `${OUT}/model-picker.png` });
});

test('settings', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/harness.html');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/settings.png` });
});
