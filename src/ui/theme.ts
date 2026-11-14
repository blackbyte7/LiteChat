import type { ThemePreference } from '../lib/types';

const CACHE_KEY = 'litechat.theme';

/** `system` removes the attribute and lets prefers-color-scheme decide. */
export function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(CACHE_KEY, theme);
  } catch {
    // Storage can be unavailable; the theme still applies for this page.
  }
}

/** Apply the last known theme synchronously so pages don't flash on open. */
export function applyCachedTheme() {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached === 'light' || cached === 'dark' || cached === 'system') applyTheme(cached);
  } catch {
    // ignore
  }
}
