import type { SqlDriver, SqlExecutor } from '@/db/driver';
import { NotFoundError } from '@/db/errors';
import { listRunsForRecipe, recordExtractionRun, type ExtractionRunInput } from '@/db/extractionRunsRepo';
import { createRecipe, getRecipe, listRecipes, updateRecipe } from '@/db/recipesRepo';
import { searchRecipes } from '@/db/search';
import { listTags } from '@/db/tagsRepo';
import type { ImageInput } from '@/schemas/recipe';
import { openTestDb, sampleRecipe } from '../support/testDb';

/**
 * The full Save Recipe path, as the review screen runs it: recipe, child lists, tags, page
 * images and the capture's extraction runs in one transaction on the single serialized
 * connection. Every call is raced against a deadline, so a deadlock fails the test instead of
 * hanging it.
 */

const DEADLINE_MS = 2000;

async function settlesWithin<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not settle in ${DEADLINE_MS} ms (deadlock?)`)), DEADLINE_MS);
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

class ReentrantCallError extends Error {}

/**
 * Fails fast on re-entrancy: while a transaction is open, any call on the OUTER driver would
 * queue behind that transaction and never run. With no other caller in these tests, any such
 * call comes from inside the transaction, so it throws instead of hanging.
 */
function reentrancyChecked(db: SqlDriver): SqlDriver & { outerCallsDuringTx: string[] } {
  let open = 0;
  const outerCallsDuringTx: string[] = [];
  const check = (op: string, sql: string) => {
    if (open > 0) {
      outerCallsDuringTx.push(`${op}: ${sql}`);
      throw new ReentrantCallError(`outer ${op} called inside a transaction: ${sql}`);
    }
  };
  return {
    outerCallsDuringTx,
    exec: (sql) => (check('exec', sql), db.exec(sql)),
    run: (sql, params) => (check('run', sql), db.run(sql, params)),
    all: (sql, params) => (check('all', sql), db.all(sql, params)),
    get: (sql, params) => (check('get', sql), db.get(sql, params)),
    close: () => db.close(),
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      if (open > 0) throw new ReentrantCallError('nested transaction on the outer driver');
      open += 1;
      try {
        return await db.transaction(fn);
      } finally {
        open -= 1;
      }
    },
  };
}

const pages: [ImageInput, ImageInput] = [
  {
    originalPath: 'scans/draft-1/page-1-original.jpg',
    processedPath: 'scans/draft-1/page-1.jpg',
    width: 2400,
    height: 3200,
    rotation: 90,
    crop: { x: 0.05, y: 0.1, width: 0.9, height: 0.8 },
  },
  {
    originalPath: 'scans/draft-1/page-2-original.jpg',
    processedPath: 'scans/draft-1/page-2.jpg',
    width: 3024,
    height: 4032,
    rotation: 0,
    crop: null,
  },
];

const run = (overrides: Partial<ExtractionRunInput> = {}): ExtractionRunInput => ({
  recipeId: null,
  providerKind: 'anthropic',
  model: 'claude-opus-5-5',
  startedAt: '2026-12-13T10:00:00.000Z',
  durationMs: 4200,
  outcome: 'success',
  errorKind: null,
  rawResponse: '{"title":"Apple Cake"}',
  validationIssues: null,
  ...overrides,
});

const count = async (db: SqlDriver, table: string) =>
  (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

describe('save recipe: full transaction path', () => {
  let base: SqlDriver;
  let db: ReturnType<typeof reentrancyChecked>;

  beforeEach(async () => {
    base = await openTestDb();
    db = reentrancyChecked(base);
  });
  afterEach(async () => {
    await base.close();
  });

  it('saves recipe, ingredients, steps, notes, spans, tags, images and runs without deadlocking', async () => {
    const failed = await recordExtractionRun(
      base,
      run({ outcome: 'error', errorKind: 'schema_mismatch', validationIssues: [{ path: ['steps'] }] }),
    );
    const succeeded = await recordExtractionRun(base, run());
    const input = sampleRecipe();

    const saved = await settlesWithin(
      createRecipe(db, input, pages, { extractionRunIds: [failed, succeeded] }),
      'createRecipe',
    );

    expect(db.outerCallsDuringTx).toEqual([]);
    expect(saved.title).toBe(input.title);
    expect(saved.ingredients.map((i) => [i.position, i.quantity, i.item, i.confidence])).toEqual([
      [0, '2', 'flour', 'high'],
      [1, '1 1/2', 'sugar', 'medium'],
      [2, '3', 'tart apples', 'low'],
    ]);
    expect(saved.steps.map((s) => [s.order, s.instruction])).toEqual([
      [1, 'Cream butter and sugar.'],
      [2, 'Fold in apples and bake at 350°F.'],
    ]);
    expect(saved.marginNotes).toEqual(['Better with Granny Smiths']);
    expect(saved.uncertainSpans).toHaveLength(1);
    expect([...saved.tags].sort()).toEqual(['Baking', 'Dessert']);
    expect(saved.images.map((i) => [i.pageIndex, i.originalPath, i.processedPath, i.rotation, i.crop])).toEqual([
      [0, pages[0].originalPath, pages[0].processedPath, 90, pages[0].crop],
      [1, pages[1].originalPath, pages[1].processedPath, 0, null],
    ]);

    // What the recipe screen loads right after navigating there.
    const reloaded = await settlesWithin(getRecipe(db, saved.id), 'getRecipe after save');
    expect(reloaded).toEqual(saved);
    const runs = await listRunsForRecipe(db, saved.id);
    // Newest first; same start time, so by id.
    expect(runs.map((r) => [r.id, r.outcome])).toEqual([
      [succeeded, 'success'],
      [failed, 'error'],
    ]);
  });

  it('serves reads queued behind the save, in order, without hanging', async () => {
    // Concurrent callers are legitimate here, so this uses the real driver, not the re-entrancy check.
    const db = base;
    const order: string[] = [];
    const track = <T>(name: string, p: Promise<T>) => p.then((v) => (order.push(name), v));

    // The cookbook list, tag list and search can all be in flight when Save is pressed.
    const before = track('list-before', listRecipes(db));
    const save = track('save', createRecipe(db, sampleRecipe(), pages));
    const tags = track('tags-after', listTags(db));
    const search = track('search-after', searchRecipes(db, 'apple'));
    const list = track('list-after', listRecipes(db));

    const [listedBefore, saved, tagRows, found, listedAfter] = await settlesWithin(
      Promise.all([before, save, tags, search, list]),
      'queued reads around a save',
    );

    expect(order).toEqual(['list-before', 'save', 'tags-after', 'search-after', 'list-after']);
    expect(listedBefore).toEqual([]);
    expect(tagRows.map((t) => [t.name, t.recipeCount])).toEqual([
      ['Baking', 1],
      ['Dessert', 1],
    ]);
    expect(found.map((r) => r.id)).toEqual([saved.id]);
    expect(listedAfter.map((r) => r.id)).toEqual([saved.id]);
  });

  it('fails a bad save explicitly, rolls everything back, and keeps the queue usable', async () => {
    const runId = await recordExtractionRun(base, run());

    await expect(
      settlesWithin(createRecipe(db, sampleRecipe(), pages, { extractionRunIds: [runId, 9999] }), 'failing save'),
    ).rejects.toBeInstanceOf(NotFoundError);

    for (const table of ['recipes', 'ingredients', 'steps', 'margin_notes', 'uncertain_spans', 'recipe_tags', 'recipe_images']) {
      expect([table, await count(base, table)]).toEqual([table, 0]);
    }
    const stored = await base.get<{ recipe_id: number | null }>('SELECT recipe_id FROM extraction_runs WHERE id = ?', [runId]);
    expect(stored).toEqual({ recipe_id: null });

    // The connection is not left inside a transaction: the retry goes through.
    const retried = await settlesWithin(
      createRecipe(db, sampleRecipe(), pages, { extractionRunIds: [runId] }),
      'retried save',
    );
    expect((await listRunsForRecipe(db, retried.id)).map((r) => r.id)).toEqual([runId]);
  });

  it('saves edits to an existing recipe (Save changes) without deadlocking', async () => {
    const saved = await createRecipe(db, sampleRecipe(), pages);
    const edited = await settlesWithin(
      updateRecipe(db, saved.id, sampleRecipe({ title: 'Apple Cake (fixed)', tags: ['Dessert', 'Family'] })),
      'updateRecipe',
    );
    expect(db.outerCallsDuringTx).toEqual([]);
    expect(edited.title).toBe('Apple Cake (fixed)');
    expect([...edited.tags].sort()).toEqual(['Dessert', 'Family']);
    expect(edited.images).toEqual(saved.images);
  });

  it('the re-entrancy check itself catches an outer call made inside a transaction', async () => {
    await expect(
      settlesWithin(
        db.transaction(async () => {
          await db.get('SELECT 1');
        }),
        'deliberately re-entrant transaction',
      ),
    ).rejects.toBeInstanceOf(ReentrantCallError);
    expect(db.outerCallsDuringTx).toEqual(['get: SELECT 1']);
    // Rolled back and released: the queue still works.
    await expect(settlesWithin(db.get<{ v: number }>('SELECT 1 AS v'), 'query after rollback')).resolves.toEqual({ v: 1 });
  });
});
