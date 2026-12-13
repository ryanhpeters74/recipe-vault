import { RecipeInputSchema, type ImageInput, type RecipeInput } from '@/schemas/recipe';
import { newUuid } from '@/lib/ids';
import type { SqlDriver, SqlExecutor } from './driver';
import { NotFoundError, parseOrThrow } from './errors';
import { listImages, replaceImages } from './imagesRepo';
import { readConfidence as confidence, toRecipeSummary as toSummary, type RecipeRow } from './rows';
import { listRecipeTags, setRecipeTags } from './tagsRepo';
import type { Ingredient, Recipe, RecipeSummary, Step, UncertainSpan } from './types';

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

/** Writes every child list of a recipe, replacing what was there. Call inside a transaction. */
async function writeChildren(tx: SqlExecutor, recipeId: number, input: RecipeInput): Promise<void> {
  await tx.run('DELETE FROM ingredients WHERE recipe_id = ?', [recipeId]);
  await tx.run('DELETE FROM steps WHERE recipe_id = ?', [recipeId]);
  await tx.run('DELETE FROM margin_notes WHERE recipe_id = ?', [recipeId]);
  await tx.run('DELETE FROM uncertain_spans WHERE recipe_id = ?', [recipeId]);

  for (const [i, ing] of input.ingredients.entries()) {
    await tx.run(
      `INSERT INTO ingredients (recipe_id, position, quantity, unit, item, notes, confidence, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [recipeId, i, ing.quantity, ing.unit, ing.item, ing.notes, ing.confidence, ing.verified ? 1 : 0],
    );
  }
  for (const [i, step] of input.steps.entries()) {
    await tx.run(
      `INSERT INTO steps (recipe_id, step_order, instruction, confidence, verified)
       VALUES (?, ?, ?, ?, ?)`,
      [recipeId, i + 1, step.instruction, step.confidence, step.verified ? 1 : 0],
    );
  }
  for (const [i, text] of input.marginNotes.entries()) {
    await tx.run('INSERT INTO margin_notes (recipe_id, position, text) VALUES (?, ?, ?)', [
      recipeId,
      i,
      text,
    ]);
  }
  for (const [i, span] of input.uncertainSpans.entries()) {
    await tx.run(
      `INSERT INTO uncertain_spans (recipe_id, position, field, raw_guess, reason, resolved)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [recipeId, i, span.field, span.rawGuess, span.reason, span.resolved ? 1 : 0],
    );
  }
  await setRecipeTags(tx, recipeId, input.tags);
}

async function loadRecipe(ex: SqlExecutor, id: number): Promise<Recipe | null> {
  const row = await ex.get<RecipeRow>('SELECT * FROM recipes WHERE id = ?', [id]);
  if (!row) return null;

  const ingredientRows = await ex.all<{
    id: number;
    position: number;
    quantity: string | null;
    unit: string | null;
    item: string;
    notes: string | null;
    confidence: string;
    verified: number;
  }>('SELECT * FROM ingredients WHERE recipe_id = ? ORDER BY position', [id]);

  const stepRows = await ex.all<{
    id: number;
    step_order: number;
    instruction: string;
    confidence: string;
    verified: number;
  }>('SELECT * FROM steps WHERE recipe_id = ? ORDER BY step_order', [id]);

  const noteRows = await ex.all<{ text: string }>(
    'SELECT text FROM margin_notes WHERE recipe_id = ? ORDER BY position',
    [id],
  );

  const spanRows = await ex.all<{
    id: number;
    position: number;
    field: string;
    raw_guess: string;
    reason: string;
    resolved: number;
  }>('SELECT * FROM uncertain_spans WHERE recipe_id = ? ORDER BY position', [id]);

  const ingredients: Ingredient[] = ingredientRows.map((r) => ({
    id: r.id,
    position: r.position,
    quantity: r.quantity,
    unit: r.unit,
    item: r.item,
    notes: r.notes,
    confidence: confidence('ingredients', r),
    verified: r.verified === 1,
  }));
  const steps: Step[] = stepRows.map((r) => ({
    id: r.id,
    order: r.step_order,
    instruction: r.instruction,
    confidence: confidence('steps', r),
    verified: r.verified === 1,
  }));
  const uncertainSpans: UncertainSpan[] = spanRows.map((r) => ({
    id: r.id,
    position: r.position,
    field: r.field,
    rawGuess: r.raw_guess,
    reason: r.reason,
    resolved: r.resolved === 1,
  }));

  return {
    ...toSummary(row),
    servings: row.servings,
    prepTimeMinutes: row.prep_time_minutes,
    cookTimeMinutes: row.cook_time_minutes,
    ingredients,
    steps,
    marginNotes: noteRows.map((r) => r.text),
    uncertainSpans,
    tags: await listRecipeTags(ex, id),
    images: await listImages(ex, id),
  };
}

async function loadOrThrow(ex: SqlExecutor, id: number): Promise<Recipe> {
  const recipe = await loadRecipe(ex, id);
  if (!recipe) throw new NotFoundError('recipe', id);
  return recipe;
}

export async function createRecipe(
  db: SqlDriver,
  input: RecipeInput,
  images: readonly ImageInput[] = [],
  { extractionRunIds = [] }: { extractionRunIds?: readonly number[] } = {},
): Promise<Recipe> {
  const valid = parseOrThrow('recipe', RecipeInputSchema, input);
  return db.transaction(async (tx) => {
    const { lastInsertRowId: id } = await tx.run(
      `INSERT INTO recipes
         (uuid, title, source_attribution, servings, prep_time_minutes, cook_time_minutes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        newUuid(),
        valid.title,
        valid.sourceAttribution,
        valid.servings,
        valid.prepTimeMinutes,
        valid.cookTimeMinutes,
        valid.status,
      ],
    );
    await writeChildren(tx, id, valid);
    await replaceImages(tx, id, images);
    for (const runId of extractionRunIds) {
      // Same transaction: the recipe and the record of how it was extracted land together.
      const r = await tx.run('UPDATE extraction_runs SET recipe_id = ? WHERE id = ? AND recipe_id IS NULL', [id, runId]);
      if (r.changes === 0) throw new NotFoundError('unattached extraction run', runId);
    }
    return loadOrThrow(tx, id);
  });
}

/** Replaces the recipe's fields, child lists and tags. Images are untouched (see replaceImages). */
export async function updateRecipe(db: SqlDriver, id: number, input: RecipeInput): Promise<Recipe> {
  const valid = parseOrThrow('recipe', RecipeInputSchema, input);
  return db.transaction(async (tx) => {
    const r = await tx.run(
      `UPDATE recipes SET
         title = ?, source_attribution = ?, servings = ?, prep_time_minutes = ?,
         cook_time_minutes = ?, status = ?, updated_at = ${NOW}
       WHERE id = ?`,
      [
        valid.title,
        valid.sourceAttribution,
        valid.servings,
        valid.prepTimeMinutes,
        valid.cookTimeMinutes,
        valid.status,
        id,
      ],
    );
    if (r.changes === 0) throw new NotFoundError('recipe', id);
    await writeChildren(tx, id, valid);
    return loadOrThrow(tx, id);
  });
}

/** Reads the recipe and all its children in one consistent snapshot. */
export async function getRecipe(db: SqlDriver, id: number): Promise<Recipe | null> {
  return db.transaction((tx) => loadRecipe(tx, id));
}

export async function getRecipeByUuid(db: SqlDriver, uuid: string): Promise<Recipe | null> {
  return db.transaction(async (tx) => {
    const row = await tx.get<{ id: number }>('SELECT id FROM recipes WHERE uuid = ?', [uuid]);
    return row ? loadRecipe(tx, row.id) : null;
  });
}

/**
 * Deletes the recipe (children cascade) and returns the image paths it referenced,
 * so the caller can remove the files from disk after the DB commit.
 */
export async function deleteRecipe(
  db: SqlDriver,
  id: number,
): Promise<{ imagePaths: string[] }> {
  return db.transaction(async (tx) => {
    const images = await listImages(tx, id);
    const r = await tx.run('DELETE FROM recipes WHERE id = ?', [id]);
    if (r.changes === 0) throw new NotFoundError('recipe', id);
    return { imagePaths: images.flatMap((i) => [i.originalPath, i.processedPath]) };
  });
}

export interface ListRecipesOptions {
  tagId?: number;
  limit?: number;
  offset?: number;
}

/** Most recently updated first; ties broken by id so the order is deterministic. */
export async function listRecipes(
  ex: SqlExecutor,
  { tagId, limit = 100, offset = 0 }: ListRecipesOptions = {},
): Promise<RecipeSummary[]> {
  const rows =
    tagId === undefined
      ? await ex.all<RecipeRow>(
          'SELECT * FROM recipes ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?',
          [limit, offset],
        )
      : await ex.all<RecipeRow>(
          `SELECT r.* FROM recipes r JOIN recipe_tags rt ON rt.recipe_id = r.id
           WHERE rt.tag_id = ? ORDER BY r.updated_at DESC, r.id DESC LIMIT ? OFFSET ?`,
          [tagId, limit, offset],
        );
  return rows.map(toSummary);
}
