import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

const icons = {
  16: 'icons/icon-16.png',
  32: 'icons/icon-32.png',
  48: 'icons/icon-48.png',
  128: 'icons/icon-128.png',
};

// Model output is untrusted, so pages and the worker may only talk to the providers.
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com https://openrouter.ai http://localhost:* http://127.0.0.1:*",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineManifest(({ command }) => ({
  manifest_version: 3,
  name: 'LiteChat — Universal AI Chat',
  short_name: 'LiteChat',
  version: pkg.version,
  description: 'A lightweight chat UI for Claude, GPT, Gemini, OpenRouter and local Ollama models, using your own API keys.',
  homepage_url: 'https://github.com/blackbyte7/LiteChat',
  // storage.getKeys() needs Chrome 130; light-dark() and field-sizing are older.
  minimum_chrome_version: '130',
  icons,
  action: {
    default_popup: 'popup.html',
    default_title: 'LiteChat',
    default_icon: icons,
  },
  side_panel: {
    default_path: 'panel.html',
  },
  options_ui: {
    page: 'options.html',
    open_in_tab: true,
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  permissions: ['storage', 'unlimitedStorage', 'sidePanel'],
  // Requests run in the service worker; these grants exempt them from CORS.
  host_permissions: [
    'https://api.openai.com/*',
    'https://api.anthropic.com/*',
    'https://generativelanguage.googleapis.com/*',
  ],
  // Requested at runtime from Settings, only by people who use these providers.
  optional_host_permissions: ['https://openrouter.ai/*', 'http://localhost/*', 'http://127.0.0.1/*'],
  commands: {
    _execute_action: {
      suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
      description: 'Open LiteChat',
    },
  },
  // The dev server needs its own script and WebSocket sources, so it keeps Chrome's default policy.
  ...(command === 'build' && { content_security_policy: { extension_pages: csp } }),
}));
