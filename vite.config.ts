import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config.ts';

export default defineConfig({
  plugins: [react(), crx({ manifest })],
  build: {
    target: 'chrome116',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    // The service worker bundles three provider SDKs; that is expected.
    // (popup.html, panel.html and options.html are picked up from the manifest.)
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: { port: 5173 },
    // Vite 6+ blocks cross-origin dev requests; allow the extension origin.
    cors: { origin: [/chrome-extension:\/\//] },
  },
});
