import { DEFAULT_PROVIDER_CONFIG } from '@/schemas/providerConfig';
import {
  configFromForm,
  formFromConfig,
  secretKindForForm,
  switchMode,
  switchProvider,
  type ProviderForm,
} from '@/vision/providerForm';

const anthropicForm = formFromConfig(DEFAULT_PROVIDER_CONFIG);

it('round-trips the default config', () => {
  expect(configFromForm(anthropicForm)).toEqual({ ok: true, config: DEFAULT_PROVIDER_CONFIG });
});

it('trims whitespace and trailing slashes', () => {
  const r = configFromForm({ ...anthropicForm, baseUrl: ' https://api.anthropic.com/ ', model: ' claude-opus-5-5 ' });
  expect(r).toEqual({ ok: true, config: DEFAULT_PROVIDER_CONFIG });
});

it('reports field errors', () => {
  expect(configFromForm({ ...anthropicForm, baseUrl: 'http://insecure.example.com', model: '' })).toEqual({
    ok: false,
    errors: { baseUrl: 'Use a full https:// address.', model: 'Enter a model name.' },
  });
  expect(configFromForm({ ...anthropicForm, baseUrl: '' })).toMatchObject({ ok: false, errors: { baseUrl: 'Enter the server address.' } });
});

it('proxy mode makes the model optional', () => {
  const form: ProviderForm = { mode: 'proxy', provider: 'anthropic', baseUrl: 'https://proxy.example.com', model: '' };
  expect(configFromForm(form)).toEqual({ ok: true, config: { mode: 'proxy', baseUrl: 'https://proxy.example.com', model: null } });
  expect(formFromConfig({ mode: 'proxy', baseUrl: 'https://proxy.example.com', model: null })).toEqual(form);
});

it('switching provider swaps defaults but keeps custom values', () => {
  const gem = switchProvider(anthropicForm, 'gemini');
  expect(gem).toEqual({ mode: 'direct', provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: '' });
  const custom = switchProvider({ ...anthropicForm, baseUrl: 'https://llm.example.com/v1', model: 'my-model' }, 'openai-compatible');
  expect(custom).toMatchObject({ provider: 'openai-compatible', baseUrl: 'https://llm.example.com/v1', model: 'my-model' });
});

it('switching mode resets the address', () => {
  const proxy = switchMode(anthropicForm, 'proxy');
  expect(proxy).toMatchObject({ mode: 'proxy', baseUrl: '', model: '' });
  expect(switchMode(proxy, 'direct')).toEqual(anthropicForm);
  expect(switchMode(anthropicForm, 'direct')).toBe(anthropicForm);
});

it('picks the secure-store slot for the form', () => {
  expect(secretKindForForm(anthropicForm)).toBe('anthropic');
  expect(secretKindForForm({ mode: 'proxy', provider: 'gemini' })).toBe('proxy');
});
