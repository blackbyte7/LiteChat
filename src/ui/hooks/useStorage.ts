import { useEffect, useState } from 'react';
import type { ApiKeys, Chat, ChatSummary, RemoteModels, Settings } from '../../lib/types';
import { DEFAULT_SETTINGS, EMPTY_KEYS, normalizeKeys, normalizeSettings } from '../../lib/settings';
import { KEY_API_KEYS, KEY_INDEX, KEY_REMOTE_MODELS, KEY_SETTINGS, chatKey, getImage } from '../../lib/storage';

/**
 * Subscribe to one chrome.storage.local key. Every page (popup, side panel,
 * tab, options) renders from storage, so they stay in sync with each other
 * and with replies the background worker is streaming.
 */
function useStorageKey<T>(key: string | null, parse: (raw: unknown) => T, initial: T): { value: T; loaded: boolean } {
  const [state, setState] = useState<{ key: string | null; value: T; loaded: boolean }>({
    key,
    value: initial,
    loaded: false,
  });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let changed = false;
    chrome.storage.local.get(key).then((r) => {
      // A change that arrived first is newer than this read.
      if (!cancelled && !changed) setState({ key, value: parse(r[key]), loaded: true });
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || !(key in changes)) return;
      changed = true;
      setState({ key, value: parse(changes[key]!.newValue), loaded: true });
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChange);
    };
    // `parse` is a module-level function for every caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Ignore state that belongs to a previous key.
  if (state.key !== key) return { value: initial, loaded: false };
  return { value: state.value, loaded: state.loaded };
}

const parseIndex = (raw: unknown): ChatSummary[] => (Array.isArray(raw) ? (raw as ChatSummary[]) : []);
const parseChat = (raw: unknown): Chat | null => (raw && typeof raw === 'object' ? (raw as Chat) : null);
const NO_CHATS: ChatSummary[] = [];
const NO_REMOTE: RemoteModels = {};
const parseRemote = (raw: unknown): RemoteModels => (raw && typeof raw === 'object' ? (raw as RemoteModels) : NO_REMOTE);

export const useChatIndex = () => useStorageKey(KEY_INDEX, parseIndex, NO_CHATS);
export const useChat = (id: string | null) => useStorageKey(id ? chatKey(id) : null, parseChat, null);
export const useSettings = () => useStorageKey<Settings>(KEY_SETTINGS, normalizeSettings, DEFAULT_SETTINGS);
export const useApiKeys = () => useStorageKey<ApiKeys>(KEY_API_KEYS, normalizeKeys, EMPTY_KEYS);
export const useRemoteModels = () => useStorageKey<RemoteModels>(KEY_REMOTE_MODELS, parseRemote, NO_REMOTE);

// Images are immutable once written, so a page-lifetime cache is safe.
const imageCache = new Map<string, Promise<string | null>>();

export function useImage(id: string): string | null {
  const [src, setSrc] = useState<{ id: string; src: string | null }>({ id, src: null });
  useEffect(() => {
    let cancelled = false;
    let promise = imageCache.get(id);
    if (!promise) {
      promise = getImage(id);
      imageCache.set(id, promise);
    }
    promise.then((value) => {
      if (!cancelled) setSrc({ id, src: value });
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  return src.id === id ? src.src : null;
}

export function primeImageCache(id: string, dataUrl: string) {
  imageCache.set(id, Promise.resolve(dataUrl));
}
