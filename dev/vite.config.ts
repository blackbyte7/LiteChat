import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';

// `npm run harness` — the UI and worker in one normal tab, with chrome.* faked.
export default defineConfig({
  root: 'dev',
  publicDir: '../public',
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  server: { port: 5174, strictPort: true, open: false },
});
