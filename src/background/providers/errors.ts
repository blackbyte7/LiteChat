import type { ProviderId } from '../../lib/types';
import { PROVIDER_LABELS } from '../../lib/models';

function statusOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as { status?: unknown; code?: unknown };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.code === 'number') return e.code;
  return undefined;
}

/** Find the human-readable message inside a provider's JSON error body. */
function messageIn(value: unknown): string | undefined {
  if (typeof value === 'string') return fromJson(value) ?? value;
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as { error?: unknown; message?: unknown };
  return messageIn(v.error) ?? messageIn(v.message);
}

function fromJson(text: string): string | undefined {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  try {
    return messageIn(JSON.parse(text.slice(start)));
  } catch {
    return undefined;
  }
}

/**
 * The provider's own explanation. The Anthropic and Google SDKs put the raw
 * response body (JSON) in `message`, and most SDKs prefix the status code.
 */
export function errorDetail(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return (fromJson(raw) ?? raw).replace(/^\d{3}\s+/, '').replace(/\s+/g, ' ').trim();
}

export function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  // The SDKs' APIUserAbortError is named "Error", so its message is checked too.
  const e = err as { name?: string; message?: string };
  return e.name === 'AbortError' || e.message === 'Request was aborted.';
}

const BAD_KEY = /api key not valid|api_key_invalid|invalid x-api-key|incorrect api key/i;
const NO_CREDIT = /credit balance is too low|insufficient[_ ]quota|exceeded your current quota/i;
const NO_NETWORK = /failed to fetch|networkerror|network error|connection error|ECONNREFUSED/i;

/** Turn SDK errors into short messages a user can act on. */
export function friendlyError(provider: ProviderId, err: unknown): string {
  const label = PROVIDER_LABELS[provider];
  const status = statusOf(err);
  const detail = errorDetail(err);

  if (provider === 'ollama') {
    if (status === 403) {
      return 'Ollama refused the request from the extension. Start Ollama with OLLAMA_ORIGINS=chrome-extension://* and try again.';
    }
    if (NO_NETWORK.test(detail)) {
      return 'Could not reach Ollama. Check that it is running and that the URL in Settings is correct.';
    }
  }
  // Google reports a bad key as 400, and Anthropic an empty balance as 400.
  if (status === 401 || BAD_KEY.test(detail)) return `${label} rejected the API key. Check it in Settings → Providers.`;
  if (status === 402 || NO_CREDIT.test(detail)) return `${label} reports no remaining credit or quota. Check your plan and billing there.`;

  switch (status) {
    case 400:
      return `${label} rejected the request: ${detail}`;
    case 403:
      return `${label} refused the request: ${detail || 'your key has no permission for it.'}`;
    case 404:
      return `${label} doesn’t know this model, or your key has no access to it. (${detail})`;
    case 413:
      return `The request is too large for ${label} (attachments or conversation length).`;
    case 429:
      return `${label} rate limit reached. Wait a moment and try again.`;
    case 500:
    case 502:
    case 503:
    case 504:
    case 529:
      return `${label} is temporarily unavailable or overloaded (${status}). Try again shortly.`;
    default:
      if (NO_NETWORK.test(detail)) return `Could not reach ${label}. Check your internet connection.`;
      // An overload reported in the middle of a stream has no status code.
      if (/^overloaded$/i.test(detail)) return `${label} is overloaded right now. Try again shortly.`;
      return detail || `The ${label} request failed.`;
  }
}
