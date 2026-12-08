import type { ProviderId } from '../../lib/types';
import { PROVIDER_LABELS } from '../../lib/models';
import { anthropicProvider } from './anthropic';
import { openaiProvider } from './openai';
import { geminiProvider } from './gemini';
import { ollamaProvider, openrouterProvider } from './compat';
import type { Provider } from './types';

export const providers: Record<ProviderId, Provider> = {
  anthropic: anthropicProvider,
  openai: openaiProvider,
  gemini: geminiProvider,
  openrouter: openrouterProvider,
  ollama: ollamaProvider,
};

function statusOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as { status?: unknown; code?: unknown };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.code === 'number') return e.code;
  return undefined;
}

function rawMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Unknown error';
}

export function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || name === 'APIUserAbortError';
}

/** Turn SDK errors into short messages a user can act on. */
export function friendlyError(provider: ProviderId, err: unknown): string {
  const label = PROVIDER_LABELS[provider];
  const status = statusOf(err);
  const detail = rawMessage(err).replace(/\s+/g, ' ').trim();
  if (provider === 'ollama') {
    if (status === 403) {
      return 'Ollama refused the request from the extension. Start Ollama with OLLAMA_ORIGINS=chrome-extension://* and try again.';
    }
    if (/connection error|failed to fetch|networkerror|ECONNREFUSED/i.test(detail)) {
      return 'Could not reach Ollama. Check that it is running and that the URL in Settings is correct.';
    }
  }
  switch (status) {
    case 400:
      return `${label} rejected the request: ${detail}`;
    case 401:
    case 403:
      return `${label} rejected the API key. Check it in Settings → API keys. (${status})`;
    case 402:
      return `${label} reports insufficient credits for this request.`;
    case 404:
      return `${label} doesn’t know this model, or your key has no access to it. (${detail})`;
    case 413:
      return `The request is too large for ${label} (attachments or conversation length).`;
    case 429:
      return `${label} rate limit or quota reached. Wait a moment, or check your plan and billing.`;
    case 500:
    case 502:
    case 503:
    case 504:
    case 529:
      return `${label} is temporarily unavailable or overloaded (${status}). Try again shortly.`;
    default:
      if (/failed to fetch|networkerror|network error|connection error/i.test(detail)) {
        return `Could not reach ${label}. Check your internet connection.`;
      }
      return detail || `${label} request failed.`;
  }
}
