import { z } from 'zod';

/**
 * Non-secret vision provider configuration, stored in app_settings.
 * API keys and proxy tokens are NEVER part of this object: they live only in expo-secure-store
 * (see src/vision/credentials.ts).
 */

export const DirectProviderSchema = z.enum(['anthropic', 'openai-compatible', 'gemini']);
export type DirectProvider = z.infer<typeof DirectProviderSchema>;

const httpsUrl = z
  .url({ protocol: /^https$/ })
  .refine((u) => !u.endsWith('/'), 'must not end with a slash');

export const DirectProviderConfigSchema = z.strictObject({
  mode: z.literal('direct'),
  provider: DirectProviderSchema,
  baseUrl: httpsUrl,
  model: z.string().regex(/\S/, 'model is required'),
});

export const ProxyProviderConfigSchema = z.strictObject({
  mode: z.literal('proxy'),
  baseUrl: httpsUrl,
  /** Optional model hint forwarded to the proxy; the proxy may ignore it. */
  model: z.string().regex(/\S/).nullable(),
});

export const ProviderConfigSchema = z.discriminatedUnion('mode', [
  DirectProviderConfigSchema,
  ProxyProviderConfigSchema,
]);

export type DirectProviderConfig = z.infer<typeof DirectProviderConfigSchema>;
export type ProxyProviderConfig = z.infer<typeof ProxyProviderConfigSchema>;
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;

export const DEFAULT_BASE_URLS: Readonly<Record<DirectProvider, string>> = {
  anthropic: 'https://api.anthropic.com',
  'openai-compatible': 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com',
};

/** First-run default: direct on-device API key mode, so the app is testable without a backend. */
export const DEFAULT_PROVIDER_CONFIG: DirectProviderConfig = {
  mode: 'direct',
  provider: 'anthropic',
  baseUrl: DEFAULT_BASE_URLS.anthropic,
  model: 'claude-opus-5-5',
};
