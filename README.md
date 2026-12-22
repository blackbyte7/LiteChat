<p align="center">
  <img src="./public/icons/icon-128.png" alt="" width="96" height="96" />
</p>

<h1 align="center">LiteChat</h1>

<p align="center">Chat with Claude, GPT, Gemini, OpenRouter and local Ollama models from one Chrome extension, using your own API keys.</p>

<p align="center">
  <a href="https://github.com/blackbyte7/LiteChat/actions/workflows/ci.yml"><img src="https://github.com/blackbyte7/LiteChat/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#privacy-and-security">Privacy</a> · <a href="#development">Development</a> · <a href="./CHANGELOG.md">Changelog</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/screenshots/chat-dark.png" />
  <img src="./.github/screenshots/chat-light.png" alt="A LiteChat conversation with a thinking summary, a table and a highlighted code block, next to the chat history" />
</picture>

| Pick any model, even mid-chat | Connect only the providers you use |
| --- | --- |
| ![Model picker in the popup with Claude and GPT models](./.github/screenshots/model-picker.png) | ![Provider settings in the popup](./.github/screenshots/settings.png) |

## Features

**Chat**

- Use it as a **popup, side panel or full tab**. Replies keep generating when you close the popup, and unsent text is kept.
- **Attach** images, PDFs, and text or code files (up to 6 per message) with the file picker, paste or drag-and-drop.
- **Edit** a message and regenerate, **retry** a failed reply, or **stop** one while it generates.
- Replies render as **Markdown**, with tables and highlighted code blocks you can copy.

**Models and prompts**

- **Switch models** in the middle of a conversation.
- Set the **reasoning effort** and output limit per provider, and show summaries of the model's thinking. Ollama has no effort setting.
- Set a default **system prompt**, or separate instructions for a single chat.
- Long Claude chats cost less through automatic **prompt caching**.

**History**

- **Search** titles and message text, rename and delete chats.
- **Export** a chat to Markdown, or back up everything to JSON and import it again.

### Built-in models

| Provider | Built in (December 2026) |
| --- | --- |
| Anthropic | Claude Opus 5.6, Sonnet 5.6, Haiku 5.5, Fable 5.2 |
| OpenAI | GPT-6.2 Sol, GPT-6.3 Astra, GPT-6.1 Terra, GPT-6 Luna |
| Google | Gemini Helium, Gemini 4 Neon, Gemini 4 Carbon, Gemini 3.8 Flash, Gemini 3.5 Flash-Lite |
| OpenRouter | Hundreds of models with one key |
| Ollama | Your own local models |

Each provider's model list is refreshed daily, so new models appear without an update. Older ones, such as Claude Opus 5.5, are under "More", and you can add any other model ID by hand.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Y</kbd> | Open LiteChat (change it at `chrome://extensions/shortcuts`) |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> | Search chats |
| <kbd>Alt</kbd> + <kbd>N</kbd> | New chat |

## Install

You need Chrome 130 or newer, and Node.js 22.12 or newer to build the extension.

```bash
git clone https://github.com/blackbyte7/LiteChat.git
cd LiteChat
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `dist` folder.
3. Pin LiteChat, open it, and connect a provider:

| Provider | What you need |
| --- | --- |
| Anthropic | [API key](https://platform.claude.com/settings/keys) |
| OpenAI | [API key](https://platform.openai.com/api-keys) |
| Google Gemini | [API key](https://aistudio.google.com/apikey) |
| OpenRouter | [API key](https://openrouter.ai/settings/keys) |
| Ollama | No key. Run Ollama on this computer, then click **Grant access** in Settings → Providers. If it refuses requests, start it with `OLLAMA_ORIGINS=chrome-extension://*`. |

Updating from v0.3 moves your chats and keys over automatically.

## Privacy and security

- **There is no LiteChat server.** Requests go straight from your browser to the provider you chose. Access to OpenRouter and Ollama is only requested when you set them up.
- **API keys stay in this browser profile** (`chrome.storage.local`). They are not synced, and each key is sent only to its own provider.
- **OpenAI and Gemini are asked not to store requests** (`store: false`). Claude Opus 5.6 needs 30-day data retention at Anthropic; Opus 5.5 and Sonnet 5.6 don't.
- **Replies can't load remote content.** Raw HTML is disabled, and images in replies are shown as links.

Full details are in [PRIVACY.md](./PRIVACY.md).

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with extension hot reload (load `dist` as unpacked once) |
| `npm run harness` | The UI and worker in a normal browser tab at <http://localhost:5174/harness.html>, with `chrome.*` and the Anthropic API faked. Good for UI work without a key. |
| `npm run build` | Type-check and production build into `dist/` |
| `npm run zip` | Build and pack `litechat-<version>.zip` for the Chrome Web Store |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Build, then end-to-end tests: the real extension in Chromium with the provider APIs faked (Playwright; run `npx playwright install chromium` once) |
| `npm run screenshots` | README and Chrome Web Store screenshots, taken from the harness |
| `npm run lint` | ESLint (typescript-eslint, React Hooks / Compiler rules) |
| `npm run icons` | Regenerate `public/icons/*.png` |

### Architecture

```
src/
  background/            service worker: the only writer of chat data
    index.ts             command handling (create/send/edit/regenerate/stop…), startup migration
    generation.ts        streams a reply, writes progress to storage ~10×/s
    keepalive.ts         keeps the worker running while a reply is generated
    providers/           one adapter per provider (official SDKs; OpenRouter/Ollama share an
                         OpenAI-compatible one), normalized stream events
  lib/                   shared types, model registry, settings, storage layout, migration
  ui/                    React 19 UI; every page renders from chrome.storage and updates live
  entries/               popup / side panel + tab / options entry points
dev/                     browser harness (not shipped)
tests/e2e/               Playwright tests against the built extension
```

Pages send commands to the worker with `chrome.runtime.sendMessage`. The worker writes to `chrome.storage.local` (`chatIndex`, `chat:<id>`, `img:<id>`, `file:<id>`, `remoteModels`), and every open page re-renders from `storage.onChanged`.

CI (GitHub Actions) runs `npm audit`, lint, type-check, unit tests, the build and the end-to-end tests on every push and pull request, and uploads the store zip as an artifact.

### Tech

React 19.3 with the React Compiler · TypeScript 6 (strict) · Vite 8 · CRXJS 3 · `@anthropic-ai/sdk` · `openai` (Responses API) · `@google/genai` · react-markdown + remark-gfm + rehype-highlight · Vitest 5 · Playwright · ESLint 10.

## License

[MIT](./LICENSE)
