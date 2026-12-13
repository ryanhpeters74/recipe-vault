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
 * Client side of the RecipeVault proxy protocol (the server is not part of this repo).
 * The proxy holds the real provider key, so a store build ships no keys at all.
 *
 *   POST {baseUrl}/v1/extract
 *     Authorization: Bearer <proxy token>   (only if a token is saved)
 *     { "protocol": 1, "model": string|null, "language_hint": string|null,
 *       "pages": [{ "page_index", "mime_type", "data" (base64), "width", "height" }],
 *       "schema": <JSON schema the result must match> }
 *
 *   200 → { "result": "<the model's JSON text, unmodified>",
 *           "model"?: string, "request_id"?: string,
 *           "usage"?: { "input_tokens"?: number, "output_tokens"?: number } }
 *   200 → { "error": { "type": "refusal" | "truncated", "message": string } }
 *   4xx/5xx → { "error": { "message": string } }
 *
 *   GET {baseUrl}/v1/health → 2xx when the token is accepted.
 *
 * The app validates `result` with the same strict Zod schema as every direct provider.
 */

export const PROXY_PROTOCOL_VERSION = 1;

export interface ProxyConfig {
  baseUrl: string;
  model: string | null;
}

function authHeaders(token: string | null): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

export function buildProxyExtract(cfg: ProxyConfig, req: ExtractionRequest, token: string | null): HttpCall {
  return {
    url: `${cfg.baseUrl}/v1/extract`,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({
      protocol: PROXY_PROTOCOL_VERSION,
      model: cfg.model,
      language_hint: req.languageHint ?? null,
      pages: req.pages.map((p) => ({
        page_index: p.pageIndex,
        mime_type: p.mimeType,
        data: p.base64,
        width: p.width,
        height: p.height,
      })),
      schema: PROVIDER_EXTRACTION_SCHEMA,
    }),
  };
}

interface ProxyBody {
  result?: unknown;
  request_id?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { type?: string; message?: string };
}

export function interpretProxyResponse(res: HttpResponseLike): Interpreted {
  if (res.status < 200 || res.status >= 300) return { ok: false, error: httpError(res) };
  const parsed = parseJsonBody<ProxyBody>(res);
  if (!parsed.ok) return parsed;
  const b = parsed.body;
  const requestId = b.request_id;
  if (b.error) {
    const message = b.error.message ?? 'The proxy reported an error.';
    if (b.error.type === 'refusal') return { ok: false, error: { kind: 'refusal', message }, requestId };
    if (b.error.type === 'truncated') return { ok: false, error: { kind: 'truncated', message }, requestId };
    return { ok: false, error: { kind: 'http', status: res.status, message, retryable: false }, requestId };
  }
  if (typeof b.result !== 'string') {
    return {
      ok: false,
      error: { kind: 'invalid_json', message: 'The proxy response has no "result" string.' },
      requestId,
    };
  }
  return {
    ok: true,
    text: b.result,
    requestId,
    usage: { inputTokens: b.usage?.input_tokens, outputTokens: b.usage?.output_tokens },
  };
}

export function buildProxyValidate(cfg: ProxyConfig, token: string | null): HttpCall {
  return { url: `${cfg.baseUrl}/v1/health`, method: 'GET', headers: authHeaders(token) };
}

export function createProxyProvider(cfg: ProxyConfig, deps: ProviderDeps) {
  const spec: AdapterSpec = {
    kind: 'proxy',
    model: cfg.model ?? 'proxy-default',
    secretRequired: false,
    maxImageBytes: 10_000_000,
    maxTotalImageBytes: 30_000_000,
    buildExtract: (req, token) => buildProxyExtract(cfg, req, token),
    interpretExtract: interpretProxyResponse,
    buildValidate: (token) => buildProxyValidate(cfg, token),
  };
  return createHttpProvider(spec, deps);
}
