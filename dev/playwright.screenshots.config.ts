import { defineConfig } from '@playwright/test';

/**
 * Renders Chrome Web Store screenshots (1280×800) from the dev harness into
 * docs/store/. Run `npm run screenshots`.
 */
export default defineConfig({
  testDir: '../tests/screenshots',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:5174', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  webServer: {
    command: 'npm run harness',
    url: 'http://localhost:5174/harness.html',
    reuseExistingServer: true,
    cwd: '..',
  },
});
