import type { ProviderConfig } from '@/schemas/providerConfig';
import { createAnthropicProvider } from './providers/anthropic';
import { createGeminiProvider } from './providers/gemini';
import { createOpenAICompatibleProvider } from './providers/openaiCompatible';
import { createProxyProvider } from './providers/proxy';
import type { ProviderKind, RecipeVisionProvider } from './RecipeVisionProvider';

export interface RegistryDeps {
  /** Reads the secret for a provider kind (src/vision/credentials.ts in the app). */
  getSecret(kind: ProviderKind): Promise<string | null>;
  fetch?: typeof fetch;
}

/** The secure-store slot a config's key or token lives in. */
export function secretKindFor(config: ProviderConfig): ProviderKind {
  return config.mode === 'proxy' ? 'proxy' : config.provider;
}

export function createProvider(config: ProviderConfig, deps: RegistryDeps): RecipeVisionProvider {
  const kind = secretKindFor(config);
  const providerDeps = { getSecret: () => deps.getSecret(kind), fetch: deps.fetch };
  if (config.mode === 'proxy') {
    return createProxyProvider({ baseUrl: config.baseUrl, model: config.model }, providerDeps);
  }
  switch (config.provider) {
    case 'anthropic':
      return createAnthropicProvider(config, providerDeps);
    case 'openai-compatible':
      return createOpenAICompatibleProvider(config, providerDeps);
    case 'gemini':
      return createGeminiProvider(config, providerDeps);
  }
}
