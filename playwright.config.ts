import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests load the built extension (dist/) into Chromium. Provider
 * APIs are faked with network routing, so no API keys are needed.
 * Run `npm run test:e2e` (it builds first).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    trace: 'retain-on-failure',
  },
});
