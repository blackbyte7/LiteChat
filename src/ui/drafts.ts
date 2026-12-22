/**
 * Unsent text, kept per chat. Chrome closes the popup on any click outside it,
 * so without this a half-written message would be lost. Kept in localStorage
 * (this extension's own origin) because it has to be readable synchronously.
 */
const KEY = 'litechat.drafts';
const MAX_DRAFTS = 30;

function read(): [string, string][] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as [string, string][]) : [];
  } catch {
    return [];
  }
}

export function getDraft(chatId: string): string {
  return read().find(([id]) => id === chatId)?.[1] ?? '';
}

export function saveDraft(chatId: string, text: string): void {
  const rest = read().filter(([id]) => id !== chatId);
  const next = text.trim() ? [...rest, [chatId, text]].slice(-MAX_DRAFTS) : rest;
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage can be full or unavailable; the text is still in the composer.
  }
}

export function clearDrafts(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
