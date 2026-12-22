import type { ProviderId } from '../../lib/types';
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
