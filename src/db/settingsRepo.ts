import type { z } from 'zod';
import {
  DEFAULT_PROVIDER_CONFIG,
  ProviderConfigSchema,
  type ProviderConfig,
} from '@/schemas/providerConfig';
import type { SqlExecutor } from './driver';
import { CorruptDataError, parseOrThrow } from './errors';

/** Non-secret settings only. Secrets belong in expo-secure-store. */

export async function getSetting<S extends z.ZodType>(
  ex: SqlExecutor,
  key: string,
  schema: S,
): Promise<z.infer<S> | null> {
  const row = await ex.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key]);
  if (!row) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(row.value);
  } catch (cause) {
    throw new CorruptDataError(`Setting "${key}" is not valid JSON`, { cause });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new CorruptDataError(`Setting "${key}" does not match its schema`, { cause: parsed.error });
  }
  return parsed.data;
}

export async function setSetting<S extends z.ZodType>(
  ex: SqlExecutor,
  key: string,
  schema: S,
  value: z.infer<S>,
): Promise<void> {
  const valid = parseOrThrow(`setting "${key}"`, schema, value);
  await ex.run(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, JSON.stringify(valid)],
  );
}

const PROVIDER_CONFIG_KEY = 'vision.providerConfig';

/** Stored provider config, or the first-run default (direct mode, on-device API key). */
export async function getProviderConfig(ex: SqlExecutor): Promise<ProviderConfig> {
  return (await getSetting(ex, PROVIDER_CONFIG_KEY, ProviderConfigSchema)) ?? DEFAULT_PROVIDER_CONFIG;
}

export async function setProviderConfig(ex: SqlExecutor, config: ProviderConfig): Promise<void> {
  await setSetting(ex, PROVIDER_CONFIG_KEY, ProviderConfigSchema, config);
}
