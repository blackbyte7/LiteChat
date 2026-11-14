import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run harness` — the UI and worker in one normal tab, with chrome.* faked.
export default defineConfig({
  root: 'dev',
  publicDir: '../public',
  plugins: [react()],
  server: { port: 5174, strictPort: true, open: false },
});
