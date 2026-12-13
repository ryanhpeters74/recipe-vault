import type { SqlExecutor } from './driver';
import { toRecipeSummary, type RecipeRow } from './rows';
import type { RecipeSummary } from './types';

/**
 * Turns free text typed by the user into a safe FTS5 MATCH expression.
 * Only letter/digit runs survive, each quoted and prefix-matched, joined by implicit AND.
 * So FTS5 operators (AND, OR, NOT, NEAR, quotes, parentheses, column filters) in the input
 * are always treated as plain words, never as query syntax.
 * Returns null if nothing searchable remains.
 */
export function buildFtsQuery(text: string): string | null {
  const tokens = text.normalize('NFC').match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

/** Column weights for bm25: title, ingredients, steps, notes, tags. */
const BM25 = 'bm25(recipes_fts, 10.0, 4.0, 1.0, 2.0, 3.0)';

export async function searchRecipes(
  ex: SqlExecutor,
  text: string,
  { limit = 50 }: { limit?: number } = {},
): Promise<RecipeSummary[]> {
  const query = buildFtsQuery(text);
  if (query === null) return [];
  const rows = await ex.all<RecipeRow>(
    `SELECT r.* FROM recipes_fts
     JOIN recipes r ON r.id = recipes_fts.rowid
     WHERE recipes_fts MATCH ?
     ORDER BY ${BM25}, r.id
     LIMIT ?`,
    [query, limit],
  );
  return rows.map(toRecipeSummary);
}
