import type { z } from 'zod';
import type { RecipeExtraction } from '@/schemas/extraction';

/** The contract every vision adapter (src/vision/providers/*) implements. */

export type ProviderKind = 'proxy' | 'openai-compatible' | 'anthropic' | 'gemini';

export interface PageImage {
  /** 0-based; defines reading order. */
  pageIndex: number;
  mimeType: 'image/jpeg' | 'image/png';
  /** Base64 image data, no data: prefix and no line breaks. */
  base64: string;
  width: number;
  height: number;
}

export interface ExtractionRequest {
  /** At least one page. */
  pages: readonly PageImage[];
  /** e.g. "en", "it". */
  languageHint?: string;
}

export interface ExtractOptions {
  signal?: AbortSignal;
  /** Default DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 180_000;

export type VisionError =
  | { kind: 'not_configured'; message: string }
  | { kind: 'image_prep'; message: string }
  | { kind: 'payload_too_large'; bytes: number; limitBytes: number }
  | { kind: 'network'; message: string }
  | { kind: 'timeout'; timeoutMs: number }
  | { kind: 'aborted' }
  | { kind: 'http'; status: number; message: string; retryable: boolean }
  | { kind: 'refusal'; message: string }
  | { kind: 'truncated'; message: string }
  | { kind: 'invalid_json'; message: string }
  | { kind: 'schema_mismatch'; issues: z.core.$ZodIssue[] };

export type VisionErrorKind = VisionError['kind'];

export interface ExtractionMeta {
  providerKind: ProviderKind;
  model: string;
  /** ISO-8601. */
  startedAt: string;
  durationMs: number;
  requestId?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
}

export type ExtractionResult =
  | { ok: true; data: RecipeExtraction; raw: string; meta: ExtractionMeta }
  | { ok: false; error: VisionError; raw: string | null; meta: ExtractionMeta };

export type ValidateResult = { ok: true } | { ok: false; error: VisionError };

export interface RecipeVisionProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  /** Never throws: every failure is a typed ExtractionResult. No hidden retries. */
  extract(req: ExtractionRequest, opts?: ExtractOptions): Promise<ExtractionResult>;
  /** Cheap credential/endpoint check for the Settings screen. Never throws. */
  validateConfig(opts?: { signal?: AbortSignal }): Promise<ValidateResult>;
}
