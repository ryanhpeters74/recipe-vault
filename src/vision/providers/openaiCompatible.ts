import { pageLabel, SYSTEM_PROMPT, userPrompt } from '../prompt';
import { PROVIDER_EXTRACTION_SCHEMA } from '../providerSchema';
import type { ExtractionRequest } from '../RecipeVisionProvider';
import {
  createHttpProvider,
  httpError,
  parseJsonBody,
  type AdapterSpec,
  type HttpCall,
  type HttpResponseLike,
  type Interpreted,
  type ProviderDeps,
} from '../httpProvider';

/**
 * OpenAI-compatible Chat Completions (`{baseUrl}/chat/completions`), with images as data URLs
 * and response_format json_schema in strict mode. Servers that only claim compatibility may
 * ignore the schema; whatever they return is still validated by Zod.
 */

export interface OpenAICompatibleConfig {
  baseUrl: string;
  model: string;
}

export function buildOpenAIExtract(cfg: OpenAICompatibleConfig, req: ExtractionRequest, apiKey: string | null): HttpCall {
  const content: unknown[] = [];
  for (const p of req.pages) {
    content.push({ type: 'text', text: pageLabel(p.pageIndex) });
    content.push({ type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.base64}`, detail: 'high' } });
  }
  content.push({ type: 'text', text: userPrompt(req.pages.length, req.languageHint) });
  return {
    url: `${cfg.baseUrl}/chat/completions`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'recipe_extraction', strict: true, schema: PROVIDER_EXTRACTION_SCHEMA },
      },
    }),
  };
}

interface ChatBody {
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export function interpretOpenAIResponse(res: HttpResponseLike): Interpreted {
  const requestId = res.header('x-request-id') ?? undefined;
  if (res.status < 200 || res.status >= 300) return { ok: false, error: httpError(res), requestId };
  const parsed = parseJsonBody<ChatBody>(res);
  if (!parsed.ok) return { ...parsed, requestId };
  const choice = parsed.body.choices?.[0];
  if (!choice) return { ok: false, error: { kind: 'invalid_json', message: 'The response had no choices.' }, requestId };

  const refusal = choice.message?.refusal;
  if (typeof refusal === 'string' && refusal.trim() !== '') {
    return { ok: false, error: { kind: 'refusal', message: refusal }, requestId };
  }
  if (choice.finish_reason === 'content_filter') {
    return { ok: false, error: { kind: 'refusal', message: 'The response was blocked by a content filter.' }, requestId };
  }
  if (choice.finish_reason === 'length') {
    return { ok: false, error: { kind: 'truncated', message: 'The model reached its output limit.' }, requestId };
  }
  const text = choice.message?.content;
  if (typeof text !== 'string') {
    return { ok: false, error: { kind: 'invalid_json', message: 'The response contained no text.' }, requestId };
  }
  const u = parsed.body.usage;
  return { ok: true, text, requestId, usage: { inputTokens: u?.prompt_tokens, outputTokens: u?.completion_tokens } };
}

export function buildOpenAIValidate(cfg: OpenAICompatibleConfig, apiKey: string | null): HttpCall {
  return {
    url: `${cfg.baseUrl}/models`,
    method: 'GET',
    headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
  };
}

export function createOpenAICompatibleProvider(cfg: OpenAICompatibleConfig, deps: ProviderDeps) {
  const spec: AdapterSpec = {
    kind: 'openai-compatible',
    model: cfg.model,
    secretRequired: true,
    maxImageBytes: 20_000_000,
    maxTotalImageBytes: 45_000_000,
    buildExtract: (req, key) => buildOpenAIExtract(cfg, req, key),
    interpretExtract: interpretOpenAIResponse,
    buildValidate: (key) => buildOpenAIValidate(cfg, key),
  };
  return createHttpProvider(spec, deps);
}
