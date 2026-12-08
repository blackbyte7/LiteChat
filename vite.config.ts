import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config.ts';

export default defineConfig({
  // React Compiler (stable Babel build) memoizes components automatically.
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), crx({ manifest })],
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
