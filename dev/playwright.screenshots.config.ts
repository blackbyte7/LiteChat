import { defineConfig } from '@playwright/test';

/**
 * Renders Chrome Web Store screenshots (1280×800) from the dev harness into
 * docs/store/. Run `npm run screenshots`.
 */
export default defineConfig({
  testDir: '../tests/screenshots',
  timeout: 40_000,
  workers: 1,
  reporter: 'list',
  // The same browser the end-to-end tests install.
  use: { channel: 'chromium', actionTimeout: 10_000, baseURL: 'http://localhost:5174', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  webServer: {
    command: 'npm run harness',
    url: 'http://localhost:5174/harness.html',
    reuseExistingServer: true,
    cwd: '..',
  },
});
