import type { SqlExecutor } from '@/db/driver';
import { recordExtractionRun } from '@/db/extractionRunsRepo';
import type {
  ExtractionResult,
  ExtractOptions,
  PageImage,
  RecipeVisionProvider,
} from './RecipeVisionProvider';

export interface RecordedExtraction {
  result: ExtractionResult;
  /** Row in extraction_runs; attach it to the recipe once saved. */
  runId: number;
}

/**
 * Prepares the pages, calls the provider once, and records the attempt with its raw response,
 * whatever the outcome. If the record cannot be written the call throws: a run is never lost
 * silently. Retrying is the user's decision, never automatic.
 */
export async function extractAndRecord(
  db: SqlExecutor,
  provider: RecipeVisionProvider,
  getPages: () => Promise<PageImage[]>,
  opts: ExtractOptions & { languageHint?: string; now?: () => number } = {},
): Promise<RecordedExtraction> {
  const now = opts.now ?? Date.now;
  const startMs = now();
  let result: ExtractionResult;
  try {
    const pages = await getPages();
    result = await provider.extract({ pages, languageHint: opts.languageHint }, opts);
  } catch (e) {
    result = {
      ok: false,
      error: { kind: 'image_prep', message: e instanceof Error ? e.message : String(e) },
      raw: null,
      meta: {
        providerKind: provider.kind,
        model: provider.model,
        startedAt: new Date(startMs).toISOString(),
        durationMs: Math.max(0, Math.round(now() - startMs)),
      },
    };
  }

  const runId = await recordExtractionRun(db, {
    recipeId: null,
    providerKind: result.meta.providerKind,
    model: result.meta.model,
    startedAt: result.meta.startedAt,
    durationMs: result.meta.durationMs,
    outcome: result.ok ? 'success' : 'error',
    errorKind: result.ok ? null : result.error.kind,
    rawResponse: result.raw,
    validationIssues: !result.ok && result.error.kind === 'schema_mismatch' ? result.error.issues : null,
  });
  return { result, runId };
}
