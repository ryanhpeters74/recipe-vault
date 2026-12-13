import {
  DEFAULT_BASE_URLS,
  ProviderConfigSchema,
  type DirectProvider,
  type ProviderConfig,
} from '@/schemas/providerConfig';
import type { ProviderKind } from './RecipeVisionProvider';

/** Settings form state: plain strings, as typed. Pure helpers, tested. */
export interface ProviderForm {
  mode: 'direct' | 'proxy';
  provider: DirectProvider;
  baseUrl: string;
  model: string;
}

export type FormField = 'baseUrl' | 'model';

export const SUGGESTED_MODELS: Readonly<Record<DirectProvider, string>> = {
  anthropic: 'claude-opus-5-5',
  'openai-compatible': '',
  gemini: '',
};

export function formFromConfig(c: ProviderConfig): ProviderForm {
  return c.mode === 'direct'
    ? { mode: 'direct', provider: c.provider, baseUrl: c.baseUrl, model: c.model }
    : { mode: 'proxy', provider: 'anthropic', baseUrl: c.baseUrl, model: c.model ?? '' };
}

const DEFAULT_URLS = new Set(Object.values(DEFAULT_BASE_URLS));

/** Switching provider swaps in its default URL and model, unless the user typed their own. */
export function switchProvider(form: ProviderForm, provider: DirectProvider): ProviderForm {
  const keepUrl = form.baseUrl.trim() !== '' && !DEFAULT_URLS.has(form.baseUrl.trim());
  const keepModel = form.model.trim() !== '' && !Object.values(SUGGESTED_MODELS).includes(form.model.trim());
  return {
    ...form,
    provider,
    baseUrl: keepUrl ? form.baseUrl : DEFAULT_BASE_URLS[provider],
    model: keepModel ? form.model : SUGGESTED_MODELS[provider],
  };
}

export function switchMode(form: ProviderForm, mode: 'direct' | 'proxy'): ProviderForm {
  if (mode === form.mode) return form;
  if (mode === 'proxy') return { ...form, mode, baseUrl: '', model: '' };
  return { ...form, mode, baseUrl: DEFAULT_BASE_URLS[form.provider], model: SUGGESTED_MODELS[form.provider] };
}

export function secretKindForForm(form: Pick<ProviderForm, 'mode' | 'provider'>): ProviderKind {
  return form.mode === 'proxy' ? 'proxy' : form.provider;
}

export type FormResult = { ok: true; config: ProviderConfig } | { ok: false; errors: Partial<Record<FormField, string>> };

/** Trims what was typed (whitespace around a URL or model id is never meaningful) and validates. */
export function configFromForm(form: ProviderForm): FormResult {
  const baseUrl = form.baseUrl.trim().replace(/\/+$/, '');
  const model = form.model.trim();
  const candidate =
    form.mode === 'direct'
      ? { mode: 'direct' as const, provider: form.provider, baseUrl, model }
      : { mode: 'proxy' as const, baseUrl, model: model === '' ? null : model };
  const r = ProviderConfigSchema.safeParse(candidate);
  if (r.success) return { ok: true, config: r.data };
  const errors: Partial<Record<FormField, string>> = {};
  for (const issue of r.error.issues) {
    const f = issue.path[0];
    if (f === 'baseUrl' && !errors.baseUrl) errors.baseUrl = baseUrl === '' ? 'Enter the server address.' : 'Use a full https:// address.';
    if (f === 'model' && !errors.model) errors.model = 'Enter a model name.';
  }
  if (!errors.baseUrl && !errors.model) errors.model = r.error.issues[0]?.message ?? 'Invalid settings.';
  return { ok: false, errors };
}
