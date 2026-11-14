import { defineConfig } from 'vitest/config';

// Kept separate from vite.config.ts so the CRX plugin does not run in tests.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
