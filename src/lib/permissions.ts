import type { ProviderId, Settings } from './types';

/** The manifest only lets the extension ask for plain-HTTP access to this computer. */
export function isLocalUrl(url: string): boolean {
  const u = URL.parse(url);
  return u?.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/**
 * OpenRouter and Ollama are optional host permissions, requested from a click
 * in Settings, so users of the other providers never grant them.
 */
export function originPatternFor(provider: ProviderId, settings: Settings): string | null {
  if (provider === 'openrouter') return 'https://openrouter.ai/*';
  if (provider === 'ollama') {
    try {
      const url = new URL(settings.ollamaUrl);
      // Match patterns ignore the port, so this covers e.g. localhost:11434.
      return `${url.protocol}//${url.hostname}/*`;
    } catch {
      return null;
    }
  }
  return null;
}

export async function hasHostAccess(provider: ProviderId, settings: Settings): Promise<boolean> {
  const pattern = originPatternFor(provider, settings);
  if (!pattern) return true;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

/** Must be called synchronously from a user gesture (a click handler). */
export function requestHostAccess(provider: ProviderId, settings: Settings): Promise<boolean> {
  const pattern = originPatternFor(provider, settings);
  if (!pattern) return Promise.resolve(true);
  return chrome.permissions.request({ origins: [pattern] }).catch(() => false);
}
