import { z } from 'zod';
import type { SqlDriver, SqlExecutor } from './driver';
import { NotFoundError, parseOrThrow } from './errors';

/**
 * Every extraction attempt, successful or not, is recorded with the model's raw response,
 * so a failure can always be inspected rather than lost.
 */

export const ExtractionRunInputSchema = z
  .strictObject({
    recipeId: z.number().int().positive().nullable(),
    providerKind: z.string().regex(/\S/),
    model: z.string().regex(/\S/),
    startedAt: z.iso.datetime(),
    durationMs: z.number().int().nonnegative().nullable(),
    outcome: z.enum(['success', 'error']),
    errorKind: z.string().regex(/\S/).nullable(),
    rawResponse: z.string().nullable(),
    validationIssues: z.array(z.unknown()).nullable(),
  })
  .refine((r) => (r.outcome === 'success') === (r.errorKind === null), {
    message: 'errorKind must be null exactly when outcome is success',
    path: ['errorKind'],
  });

export type ExtractionRunInput = z.infer<typeof ExtractionRunInputSchema>;

export interface ExtractionRun extends ExtractionRunInput {
  id: number;
}

interface RunRow {
  id: number;
  recipe_id: number | null;
  provider_kind: string;
  model: string;
  started_at: string;
  duration_ms: number | null;
  outcome: 'success' | 'error';
  error_kind: string | null;
  raw_response: string | null;
  validation_issues_json: string | null;
}

export async function recordExtractionRun(ex: SqlExecutor, input: ExtractionRunInput): Promise<number> {
  const run = parseOrThrow('extraction run', ExtractionRunInputSchema, input);
  const r = await ex.run(
    `INSERT INTO extraction_runs
       (recipe_id, provider_kind, model, started_at, duration_ms, outcome, error_kind,
        raw_response, validation_issues_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      run.recipeId,
      run.providerKind,
      run.model,
      run.startedAt,
      run.durationMs,
      run.outcome,
      run.errorKind,
      run.rawResponse,
      run.validationIssues === null ? null : JSON.stringify(run.validationIssues),
    ],
  );
  return r.lastInsertRowId;
}

export async function attachRunToRecipe(db: SqlDriver, runId: number, recipeId: number): Promise<void> {
  const r = await db.run('UPDATE extraction_runs SET recipe_id = ? WHERE id = ?', [recipeId, runId]);
  if (r.changes === 0) throw new NotFoundError('extraction run', runId);
}

export async function listRunsForRecipe(ex: SqlExecutor, recipeId: number): Promise<ExtractionRun[]> {
  const rows = await ex.all<RunRow>(
    'SELECT * FROM extraction_runs WHERE recipe_id = ? ORDER BY started_at DESC, id DESC',
    [recipeId],
  );
  return rows.map((row) => ({
    id: row.id,
    recipeId: row.recipe_id,
    providerKind: row.provider_kind,
    model: row.model,
    startedAt: row.started_at,
    durationMs: row.duration_ms,
    outcome: row.outcome,
    errorKind: row.error_kind,
    rawResponse: row.raw_response,
    validationIssues:
      row.validation_issues_json === null ? null : (JSON.parse(row.validation_issues_json) as unknown[]),
  }));
}
