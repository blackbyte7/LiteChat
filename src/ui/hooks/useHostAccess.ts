import { useEffect, useState } from 'react';
import type { ProviderId, Settings } from '../../lib/types';
import { hasHostAccess, originPatternFor } from '../../lib/permissions';

/** Whether the extension may reach `provider` (always true for the built-in API hosts). */
export function useHostAccess(provider: ProviderId, settings: Settings): boolean {
  const pattern = originPatternFor(provider, settings);
  const [state, setState] = useState<{ pattern: string | null; granted: boolean }>({ pattern, granted: true });

  useEffect(() => {
    if (!pattern) return;
    let cancelled = false;
    const check = () =>
      hasHostAccess(provider, settings).then((granted) => {
        if (!cancelled) setState({ pattern, granted });
      });
    void check();
    chrome.permissions.onAdded.addListener(check);
    chrome.permissions.onRemoved.addListener(check);
    return () => {
      cancelled = true;
      chrome.permissions.onAdded.removeListener(check);
      chrome.permissions.onRemoved.removeListener(check);
    };
    // `settings` only matters through `pattern`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, pattern]);

  if (!pattern) return true;
  return state.pattern === pattern ? state.granted : true;
}
