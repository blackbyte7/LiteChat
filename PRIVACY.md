# LiteChat Privacy Policy

_Last updated: December 7, 2026_

LiteChat is a browser extension that lets you chat with AI models using your own API keys. It has no server, no account system, no analytics and no tracking.

## What LiteChat stores

Everything is stored locally in your browser profile using `chrome.storage.local`:

- **API keys** you enter for Anthropic, OpenAI, Google Gemini and OpenRouter. They are not synced to your Google account or to other devices.
- **Your chats**, including messages, attached images, PDFs and text files.
- **Settings** such as theme, system prompts and model preferences.
- **Model lists** returned by the providers you have configured.

This data stays on your device until you delete it (Settings → Data → Delete all chats), clear the extension's storage, or uninstall LiteChat.

## What LiteChat sends, and to whom

LiteChat sends data only when you use it, and only to the AI provider you chose for that chat:

| Provider | Address | What is sent |
| --- | --- | --- |
| Anthropic | `api.anthropic.com` | Your Anthropic API key, the conversation, attachments and your system prompt |
| OpenAI | `api.openai.com` | Your OpenAI API key, the conversation, attachments and your system prompt |
| Google Gemini | `generativelanguage.googleapis.com` | Your Gemini API key, the conversation, attachments and your system prompt |
| OpenRouter (optional) | `openrouter.ai` | Your OpenRouter API key, the conversation, attachments and your system prompt |
| Ollama (optional) | Your own Ollama server (default `localhost`) | The conversation, attachments and your system prompt |

Each API key is sent only to its own provider. When you save or test a key, LiteChat also asks that provider for its list of available models.

How a provider handles your data is governed by that provider's own terms and privacy policy. LiteChat asks OpenAI not to store conversations (`store: false`).

LiteChat does not send your data anywhere else. It does not sell, share or transfer user data to third parties, and it does not use data for advertising, credit-worthiness or any purpose unrelated to the chat feature.

## Permissions

- `storage`, `unlimitedStorage`: keep your chats, attachments and settings on your device.
- `sidePanel`: open LiteChat in Chrome's side panel.
- Host access to the Anthropic, OpenAI and Gemini API addresses: send your requests to the provider you chose.
- Optional host access to `openrouter.ai` and `localhost` / `127.0.0.1`: requested only when you set up OpenRouter or Ollama.

## Contact

Questions or requests: open an issue at <https://github.com/blackbyte7/LiteChat/issues>.
