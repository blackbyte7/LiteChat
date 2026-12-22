# Changelog

## 1.2.0 (2026-12-22)

### Added

- Claude Opus 5.6 and Sonnet 5.6, GPT-6.3 Astra and Gemini Helium. The models they replace are still available under "More".
- First-run screen that helps you connect a provider.
- Unsent text is kept per chat when the popup closes.
- Search also finds text inside messages.
- Shortcuts: Ctrl/⌘+K searches chats, Alt+N starts a new one.
- Attached images open in a viewer, and files can be dropped anywhere in the chat.
- "Jump to latest" button, and the elapsed time while a model is thinking.
- Reasoning effort for OpenRouter models that support it.

### Changed

- Settings has four sections, with one card per provider.
- Better contrast, focus handling and screen reader announcements.
- Requires Chrome 130 or newer.

### Fixed

- Long replies could be cut off when Chrome stopped the background worker.
- Stopped replies are marked as stopped with every provider.
- The key test accepted invalid OpenRouter keys.
- OpenAI requests failed for organizations that are not verified for reasoning summaries.
- Provider errors showed raw JSON.
- Quick changes in Settings could overwrite each other.
- Attachments that no chat uses are removed from storage.

### Security and privacy

- Images in replies are shown as links and never loaded automatically, so a manipulated reply cannot leak data through an image address.
- Gemini requests are sent with `store: false`.
- Stricter content security policy; extension storage is closed to content scripts.

## 1.1.0 (2026-12-08)

- OpenRouter and Ollama, live model lists, PDF and text attachments, per-chat system prompts, backup import and Claude prompt caching.
- End-to-end tests, CI and a privacy policy.

## 1.0.0 (2026-11-14)

- Rewritten in TypeScript with the official provider SDKs, background generation, side panel and a new UI.
