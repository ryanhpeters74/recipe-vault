import { ConfidenceSchema, type Confidence } from '@/schemas/extraction';
import { RecipeStatusSchema, type RecipeStatus } from '@/schemas/recipe';
import { CorruptDataError } from './errors';
import type { RecipeSummary } from './types';

/** Row shape of the recipes table. */
export interface RecipeRow {
  id: number;
  uuid: string;
  title: string;
  source_attribution: string | null;
  servings: string | null;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export function readStatus(row: { id: number; status: string }): RecipeStatus {
  const s = RecipeStatusSchema.safeParse(row.status);
  if (!s.success) throw new CorruptDataError(`recipes ${row.id}: bad status ${row.status}`);
  return s.data;
}

export function readConfidence(table: string, row: { id: number; confidence: string }): Confidence {
  const c = ConfidenceSchema.safeParse(row.confidence);
  if (!c.success) throw new CorruptDataError(`${table} ${row.id}: bad confidence ${row.confidence}`);
  return c.data;
}

export function toRecipeSummary(row: RecipeRow): RecipeSummary {
  return {
    id: row.id,
    uuid: row.uuid,
    title: row.title,
    sourceAttribution: row.source_attribution,
    status: readStatus(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
