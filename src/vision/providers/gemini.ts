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
 * Gemini generateContent (`{baseUrl}/v1beta/models/{model}:generateContent`), with inline
 * image data and a JSON response schema (generationConfig.responseFormat).
 */

export interface GeminiConfig {
  baseUrl: string;
  model: string;
}

function modelPath(cfg: GeminiConfig): string {
  return `${cfg.baseUrl}/v1beta/models/${encodeURIComponent(cfg.model)}`;
}

export function buildGeminiExtract(cfg: GeminiConfig, req: ExtractionRequest, apiKey: string | null): HttpCall {
  const parts: unknown[] = [];
  for (const p of req.pages) {
    parts.push({ text: pageLabel(p.pageIndex) });
    parts.push({ inline_data: { mime_type: p.mimeType, data: p.base64 } });
  }
  parts.push({ text: userPrompt(req.pages.length, req.languageHint) });
  return {
    url: `${modelPath(cfg)}:generateContent`,
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey ?? '' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: PROVIDER_EXTRACTION_SCHEMA } },
      },
    }),
  };
}

interface GenerateBody {
  promptFeedback?: { blockReason?: string; blockReasonMessage?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

const BLOCKED_FINISH = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY']);

export function interpretGeminiResponse(res: HttpResponseLike): Interpreted {
  if (res.status < 200 || res.status >= 300) return { ok: false, error: httpError(res) };
  const parsed = parseJsonBody<GenerateBody>(res);
  if (!parsed.ok) return parsed;
  const b = parsed.body;

  if (b.promptFeedback?.blockReason) {
    return {
      ok: false,
      error: {
        kind: 'refusal',
        message: b.promptFeedback.blockReasonMessage ?? `The request was blocked (${b.promptFeedback.blockReason}).`,
      },
    };
  }
  const cand = b.candidates?.[0];
  if (!cand) return { ok: false, error: { kind: 'invalid_json', message: 'The response had no candidates.' } };
  if (cand.finishReason && BLOCKED_FINISH.has(cand.finishReason)) {
    return { ok: false, error: { kind: 'refusal', message: `The response was blocked (${cand.finishReason}).` } };
  }
  if (cand.finishReason === 'MAX_TOKENS') {
    return { ok: false, error: { kind: 'truncated', message: 'The model reached its output limit.' } };
  }
  const texts = (cand.content?.parts ?? [])
    .filter((p) => p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text!);
  if (texts.length === 0) return { ok: false, error: { kind: 'invalid_json', message: 'The response contained no text.' } };
  const u = b.usageMetadata;
  return { ok: true, text: texts.join(''), usage: { inputTokens: u?.promptTokenCount, outputTokens: u?.candidatesTokenCount } };
}

export function buildGeminiValidate(cfg: GeminiConfig, apiKey: string | null): HttpCall {
  return { url: modelPath(cfg), method: 'GET', headers: { 'x-goog-api-key': apiKey ?? '' } };
}

export function createGeminiProvider(cfg: GeminiConfig, deps: ProviderDeps) {
  const spec: AdapterSpec = {
    kind: 'gemini',
    model: cfg.model,
    secretRequired: true,
    maxImageBytes: 15_000_000,
    // Inline data counts toward a ~20 MB request limit.
    maxTotalImageBytes: 18_000_000,
    buildExtract: (req, key) => buildGeminiExtract(cfg, req, key),
    interpretExtract: interpretGeminiResponse,
    buildValidate: (key) => buildGeminiValidate(cfg, key),
  };
  return createHttpProvider(spec, deps);
}
