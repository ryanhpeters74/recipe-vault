import { z } from 'zod';
import type { SqlDriver, SqlExecutor } from './driver';
import { NotFoundError, parseOrThrow } from './errors';

const TagNameSchema = z.string().regex(/\S/, 'must not be blank');

export interface TagWithCount {
  id: number;
  name: string;
  recipeCount: number;
}

/** Trims names and drops case-insensitive duplicates, keeping the first spelling. */
export function normalizeTagNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = parseOrThrow('tag', TagNameSchema, raw).trim();
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

/** Replaces a recipe's tags, creating tags as needed. Call inside a transaction. */
export async function setRecipeTags(
  tx: SqlExecutor,
  recipeId: number,
  names: readonly string[],
): Promise<void> {
  const normalized = normalizeTagNames(names);
  await tx.run('DELETE FROM recipe_tags WHERE recipe_id = ?', [recipeId]);
  for (const name of normalized) {
    await tx.run('INSERT OR IGNORE INTO tags (name) VALUES (?)', [name]);
    const tag = await tx.get<{ id: number }>('SELECT id FROM tags WHERE name = ?', [name]);
    if (!tag) throw new NotFoundError('tag', name);
    await tx.run('INSERT INTO recipe_tags (recipe_id, tag_id) VALUES (?, ?)', [recipeId, tag.id]);
  }
}

export async function listRecipeTags(ex: SqlExecutor, recipeId: number): Promise<string[]> {
  const rows = await ex.all<{ name: string }>(
    `SELECT t.name FROM recipe_tags rt JOIN tags t ON t.id = rt.tag_id
     WHERE rt.recipe_id = ? ORDER BY t.name COLLATE NOCASE, t.id`,
    [recipeId],
  );
  return rows.map((r) => r.name);
}

export async function listTags(ex: SqlExecutor): Promise<TagWithCount[]> {
  return ex.all<TagWithCount>(
    `SELECT t.id, t.name, COUNT(rt.recipe_id) AS recipeCount
     FROM tags t LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
     GROUP BY t.id ORDER BY t.name COLLATE NOCASE, t.id`,
  );
}

export async function renameTag(db: SqlDriver, tagId: number, newName: string): Promise<void> {
  const name = parseOrThrow('tag', TagNameSchema, newName).trim();
  const r = await db.run('UPDATE tags SET name = ? WHERE id = ?', [name, tagId]);
  if (r.changes === 0) throw new NotFoundError('tag', tagId);
}

export async function deleteTag(db: SqlDriver, tagId: number): Promise<void> {
  const r = await db.run('DELETE FROM tags WHERE id = ?', [tagId]);
  if (r.changes === 0) throw new NotFoundError('tag', tagId);
}
