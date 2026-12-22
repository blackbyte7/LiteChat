import { useEffect, useRef, useState } from 'react';
import type { Chat, ChatSummary } from '../../lib/types';
import { snippetAround } from '../../lib/format';
import { chatKey, local } from '../../lib/storage';

const MIN_QUERY = 2;
const NO_HITS: ReadonlyMap<string, string> = new Map();

/** Chats whose messages contain `query`, each with the text around the first match. */
export function useMessageSearch(chats: ChatSummary[], query: string): ReadonlyMap<string, string> {
  const [result, setResult] = useState({ query: '', hits: NO_HITS });
  const texts = useRef(new Map<string, { updatedAt: string; text: string }>());

  useEffect(() => {
    if (query.length < MIN_QUERY) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const cache = texts.current;
      const stale = chats.filter((c) => cache.get(c.id)?.updatedAt !== c.updatedAt);
      const loaded = stale.length ? await local().get(stale.map((c) => chatKey(c.id))) : {};
      for (const c of stale) {
        const chat = loaded[chatKey(c.id)] as Chat | undefined;
        cache.set(c.id, { updatedAt: c.updatedAt, text: chat?.messages.map((m) => m.content).join('\n') ?? '' });
      }
      const hits = new Map<string, string>();
      for (const c of chats) {
        const snippet = snippetAround(cache.get(c.id)?.text ?? '', query);
        if (snippet) hits.set(c.id, snippet);
      }
      if (!cancelled) setResult({ query, hits });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chats, query]);

  return result.query === query ? result.hits : NO_HITS;
}
