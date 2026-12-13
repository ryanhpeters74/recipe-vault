import { PROVIDER_EXTRACTION_SCHEMA } from '@/vision/providerSchema';
import {
  ANTHROPIC_VERSION,
  buildAnthropicExtract,
  buildAnthropicValidate,
  createAnthropicProvider,
  interpretAnthropicResponse,
  supportsEffort,
  usesServerFallback,
} from '@/vision/providers/anthropic';
import { buildGeminiExtract, interpretGeminiResponse } from '@/vision/providers/gemini';
import { buildOpenAIExtract, interpretOpenAIResponse } from '@/vision/providers/openaiCompatible';
import { buildProxyExtract, createProxyProvider, interpretProxyResponse } from '@/vision/providers/proxy';
import { createProvider, secretKindFor } from '@/vision/registry';
import { response, sampleExtraction, samplePages, stubFetch } from '../support/fixtures';

const KEY = 'sk-test-SECRET-123';
const req = { pages: samplePages(2) };
const json = JSON.stringify(sampleExtraction());

describe('anthropic adapter', () => {
  const cfg = { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' };

  it('builds a structured-output Messages request with labelled pages before the instruction', () => {
    const call = buildAnthropicExtract(cfg, req, KEY);
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call.headers['x-api-key']).toBe(KEY);
    expect(call.headers['anthropic-version']).toBe(ANTHROPIC_VERSION);
    const body = JSON.parse(call.body!);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.output_config.format).toEqual({ type: 'json_schema', schema: PROVIDER_EXTRACTION_SCHEMA });
    expect(body.output_config.effort).toBe('high');
    expect(body).not.toHaveProperty('thinking');
    expect(body).not.toHaveProperty('temperature');
    const content = body.messages[0].content;
    expect(content.map((c: { type: string }) => c.type)).toEqual(['text', 'image', 'text', 'image', 'text']);
    expect(content[0].text).toBe('Page 1:');
    expect(content[1].source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: 'QUJD' });
  });

  it('opts into server-side refusal fallback only on the first-party API for supported models', () => {
    expect(usesServerFallback('https://api.anthropic.com', 'claude-opus-5-5')).toBe(true);
    expect(usesServerFallback('https://gateway.example.com', 'claude-opus-5-5')).toBe(false);
    expect(usesServerFallback('https://api.anthropic.com', 'claude-haiku-4-5')).toBe(false);
    const call = buildAnthropicExtract(cfg, req, KEY);
    expect(call.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
    expect(JSON.parse(call.body!).fallbacks).toBe('default');
    const plain = buildAnthropicExtract({ ...cfg, model: 'claude-haiku-4-5' }, req, KEY);
    expect(plain.headers).not.toHaveProperty('anthropic-beta');
    expect(JSON.parse(plain.body!)).not.toHaveProperty('fallbacks');
  });

  it('sends effort only to models that accept it', () => {
    expect(supportsEffort('claude-opus-5-5')).toBe(true);
    expect(supportsEffort('claude-sonnet-5-5')).toBe(true);
    expect(supportsEffort('claude-haiku-4-5')).toBe(false);
    expect(JSON.parse(buildAnthropicExtract({ ...cfg, model: 'claude-haiku-4-5' }, req, KEY).body!).output_config).not.toHaveProperty(
      'effort',
    );
  });

  it('reads the text block and ignores thinking blocks', () => {
    const r = interpretAnthropicResponse(
      response(
        200,
        {
          content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: json }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 5000, output_tokens: 400 },
        },
        { 'request-id': 'req_1' },
      ),
    );
    expect(r).toEqual({ ok: true, text: json, requestId: 'req_1', usage: { inputTokens: 5000, outputTokens: 400 } });
  });

  it('maps refusal and max_tokens stop reasons', () => {
    const refused = interpretAnthropicResponse(
      response(200, { content: [], stop_reason: 'refusal', stop_details: { category: 'cyber', explanation: 'Not this.' } }),
    );
    expect(!refused.ok && refused.error).toEqual({ kind: 'refusal', message: 'Not this.' });
    const cut = interpretAnthropicResponse(response(200, { content: [{ type: 'text', text: '{"ti' }], stop_reason: 'max_tokens' }));
    expect(!cut.ok && cut.error.kind).toBe('truncated');
  });

  it('maps HTTP errors with retryability', () => {
    const r401 = interpretAnthropicResponse(response(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
    expect(!r401.ok && r401.error).toEqual({ kind: 'http', status: 401, message: 'invalid x-api-key', retryable: false });
    const r529 = interpretAnthropicResponse(response(529, { type: 'error', error: { message: 'Overloaded' } }));
    expect(!r529.ok && r529.error.kind === 'http' && r529.error.retryable).toBe(true);
  });

  it('validates the key against the model endpoint', () => {
    const call = buildAnthropicValidate(cfg, KEY);
    expect(call).toMatchObject({ method: 'GET', url: 'https://api.anthropic.com/v1/models/claude-opus-5-5' });
  });
});

describe('openai-compatible adapter', () => {
  const cfg = { baseUrl: 'https://api.openai.com/v1', model: 'vision-model' };

  it('sends images as data URLs with a strict json_schema response format', () => {
    const call = buildOpenAIExtract(cfg, req, KEY);
    expect(call.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(call.body!);
    expect(body.response_format.json_schema).toEqual({ name: 'recipe_extraction', strict: true, schema: PROVIDER_EXTRACTION_SCHEMA });
    expect(body.messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,QUJD');
  });

  it('maps content, refusals, filters and truncation', () => {
    const ok = interpretOpenAIResponse(response(200, { choices: [{ finish_reason: 'stop', message: { content: json } }] }));
    expect(ok.ok && ok.text).toBe(json);
    const ref = interpretOpenAIResponse(response(200, { choices: [{ message: { content: null, refusal: 'No.' } }] }));
    expect(!ref.ok && ref.error).toEqual({ kind: 'refusal', message: 'No.' });
    const filt = interpretOpenAIResponse(response(200, { choices: [{ finish_reason: 'content_filter', message: { content: '' } }] }));
    expect(!filt.ok && filt.error.kind).toBe('refusal');
    const len = interpretOpenAIResponse(response(200, { choices: [{ finish_reason: 'length', message: { content: '{' } }] }));
    expect(!len.ok && len.error.kind).toBe('truncated');
    const none = interpretOpenAIResponse(response(200, { choices: [] }));
    expect(!none.ok && none.error.kind).toBe('invalid_json');
  });
});

describe('gemini adapter', () => {
  const cfg = { baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-x' };

  it('sends inline image parts, a system instruction and a JSON response schema', () => {
    const call = buildGeminiExtract(cfg, req, KEY);
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
    expect(call.headers['x-goog-api-key']).toBe(KEY);
    expect(call.url).not.toContain(KEY);
    const body = JSON.parse(call.body!);
    expect(body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: 'image/jpeg', data: 'QUJD' } });
    expect(body.generationConfig.responseFormat.text.schema).toEqual(PROVIDER_EXTRACTION_SCHEMA);
  });

  it('skips thought parts and maps block and finish reasons', () => {
    const ok = interpretGeminiResponse(
      response(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hmm', thought: true }, { text: json }] } }] }),
    );
    expect(ok.ok && ok.text).toBe(json);
    const blocked = interpretGeminiResponse(response(200, { promptFeedback: { blockReason: 'SAFETY' } }));
    expect(!blocked.ok && blocked.error.kind).toBe('refusal');
    const safety = interpretGeminiResponse(response(200, { candidates: [{ finishReason: 'SAFETY' }] }));
    expect(!safety.ok && safety.error.kind).toBe('refusal');
    const max = interpretGeminiResponse(response(200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{' }] } }] }));
    expect(!max.ok && max.error.kind).toBe('truncated');
  });
});

describe('proxy adapter', () => {
  const cfg = { baseUrl: 'https://proxy.example.com', model: null };

  it('speaks the documented protocol and sends the token only when present', () => {
    const call = buildProxyExtract(cfg, { ...req, languageHint: 'it' }, 'tok');
    expect(call.url).toBe('https://proxy.example.com/v1/extract');
    expect(call.headers.authorization).toBe('Bearer tok');
    const body = JSON.parse(call.body!);
    expect(body).toMatchObject({ protocol: 1, model: null, language_hint: 'it' });
    expect(body.pages[0]).toEqual({ page_index: 0, mime_type: 'image/jpeg', data: 'QUJD', width: 1200, height: 1600 });
    expect(buildProxyExtract(cfg, req, null).headers).not.toHaveProperty('authorization');
  });

  it('maps result, typed errors and malformed envelopes', () => {
    const ok = interpretProxyResponse(response(200, { result: json, request_id: 'p1' }));
    expect(ok).toMatchObject({ ok: true, text: json, requestId: 'p1' });
    const ref = interpretProxyResponse(response(200, { error: { type: 'refusal', message: 'no' } }));
    expect(!ref.ok && ref.error.kind).toBe('refusal');
    const bad = interpretProxyResponse(response(200, { result: { title: 'x' } }));
    expect(!bad.ok && bad.error.kind).toBe('invalid_json');
  });

  it('works without a token (tokens are optional for proxies)', async () => {
    const f = stubFetch(200, { result: json });
    const p = createProxyProvider(cfg, { getSecret: async () => null, fetch: f.fetch });
    const r = await p.extract(req);
    expect(r.ok).toBe(true);
  });
});

describe('createHttpProvider (via the anthropic adapter)', () => {
  const cfg = { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' };
  const ok = { content: [{ type: 'text', text: json }], stop_reason: 'end_turn' };

  it('returns validated data, the raw text and timing metadata', async () => {
    const f = stubFetch(200, ok, { 'request-id': 'req_9' });
    let t = 1_000_000;
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch, now: () => (t += 250) });
    const r = await p.extract(req);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toEqual(sampleExtraction());
    expect(r.raw).toBe(json);
    expect(r.meta).toMatchObject({ providerKind: 'anthropic', model: 'claude-opus-5-5', requestId: 'req_9', durationMs: 250 });
    expect(f.calls).toHaveLength(1);
  });

  it('fails as not_configured without calling the network when no key is saved', async () => {
    const f = stubFetch(200, ok);
    const p = createAnthropicProvider(cfg, { getSecret: async () => null, fetch: f.fetch });
    const r = await p.extract(req);
    expect(!r.ok && r.error.kind).toBe('not_configured');
    expect(f.calls).toHaveLength(0);
    expect((await p.validateConfig()).ok).toBe(false);
  });

  it('refuses oversized payloads before sending', async () => {
    const f = stubFetch(200, ok);
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
    const r = await p.extract({ pages: samplePages(1, 'A'.repeat(10_000_001)) });
    expect(!r.ok && r.error).toEqual({ kind: 'payload_too_large', bytes: 10_000_001, limitBytes: 10_000_000 });
    expect(f.calls).toHaveLength(0);
  });

  it('keeps the raw text when the JSON fails validation', async () => {
    const badText = JSON.stringify({ ...sampleExtraction(), extra: 1 });
    const f = stubFetch(200, { content: [{ type: 'text', text: badText }], stop_reason: 'end_turn' });
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
    const r = await p.extract(req);
    expect(!r.ok && r.error.kind).toBe('schema_mismatch');
    expect(r.raw).toBe(badText);
  });

  it('keeps the error body on HTTP failures, and never leaks the key into results', async () => {
    const body = { type: 'error', error: { message: 'invalid x-api-key' } };
    const f = stubFetch(401, body);
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
    const r = await p.extract(req);
    expect(!r.ok && r.error.kind).toBe('http');
    expect(r.raw).toBe(JSON.stringify(body));
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('maps network failures, cancellation and timeouts', async () => {
    const failing = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const net = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: failing }).extract(req);
    expect(!net.ok && net.error).toEqual({ kind: 'network', message: 'Network request failed' });

    const hanging = ((_u: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    const controller = new AbortController();
    const pending = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: hanging }).extract(req, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 5);
    const aborted = await pending;
    expect(!aborted.ok && aborted.error).toEqual({ kind: 'aborted' });

    const timedOut = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: hanging }).extract(req, {
      timeoutMs: 10,
    });
    expect(!timedOut.ok && timedOut.error).toEqual({ kind: 'timeout', timeoutMs: 10 });
  });

  it('validateConfig reports success and HTTP failures', async () => {
    const good = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: stubFetch(200, { id: 'claude-opus-5-5' }).fetch });
    expect(await good.validateConfig()).toEqual({ ok: true });
    const bad = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: stubFetch(404, { error: { message: 'model not found' } }).fetch });
    expect(await bad.validateConfig()).toEqual({
      ok: false,
      error: { kind: 'http', status: 404, message: 'model not found', retryable: false },
    });
  });
});

describe('registry', () => {
  it('builds the adapter for each config and reads the right secret slot', async () => {
    const asked: string[] = [];
    const deps = {
      getSecret: async (k: string) => {
        asked.push(k);
        return 'k';
      },
      fetch: stubFetch(500, {}).fetch,
    };
    const direct = { mode: 'direct', baseUrl: 'https://x.example.com', model: 'm' } as const;
    expect(createProvider({ ...direct, provider: 'anthropic' }, deps).kind).toBe('anthropic');
    expect(createProvider({ ...direct, provider: 'openai-compatible' }, deps).kind).toBe('openai-compatible');
    expect(createProvider({ ...direct, provider: 'gemini' }, deps).kind).toBe('gemini');
    const proxy = createProvider({ mode: 'proxy', baseUrl: 'https://p.example.com', model: null }, deps);
    expect(proxy.kind).toBe('proxy');
    await proxy.validateConfig();
    expect(asked).toEqual(['proxy']);
    expect(secretKindFor({ ...direct, provider: 'gemini' })).toBe('gemini');
  });
});
