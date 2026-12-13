import type { SqlDriver } from '@/db/driver';
import { InvalidInputError, NotFoundError } from '@/db/errors';
import { replaceImages } from '@/db/imagesRepo';
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  getRecipeByUuid,
  listRecipes,
  updateRecipe,
} from '@/db/recipesRepo';
import type { ImageInput, RecipeInput } from '@/schemas/recipe';
import { openTestDb, sampleRecipe } from '../support/testDb';

const page = (n: number, overrides: Partial<ImageInput> = {}): ImageInput => ({
  originalPath: `scans/r1/page-${n}-original.jpg`,
  processedPath: `scans/r1/page-${n}.jpg`,
  width: 3024,
  height: 4032,
  rotation: 0,
  crop: null,
  ...overrides,
});

const count = async (db: SqlDriver, table: string) =>
  (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

describe('recipes repository', () => {
  let db: SqlDriver;
  beforeEach(async () => {
    db = await openTestDb();
  });

  describe('create + read', () => {
    it('round-trips every field, preserving list order', async () => {
      const input = sampleRecipe();
      const created = await createRecipe(db, input, [page(1), page(2, { rotation: 90, crop: { originX: 10, originY: 20, width: 300, height: 400 } })]);

      expect(created.id).toBeGreaterThan(0);
      expect(created.uuid).toMatch(/^[0-9a-f-]{36}$/);
      expect(created.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(created).toMatchObject({
        title: input.title,
        sourceAttribution: input.sourceAttribution,
        servings: '8',
        prepTimeMinutes: 20,
        cookTimeMinutes: 45,
        status: 'needs_review',
        marginNotes: input.marginNotes,
      });
      expect(created.ingredients.map(({ id: _id, ...rest }) => rest)).toEqual(
        input.ingredients.map((ing, position) => ({ position, ...ing })),
      );
      expect(created.steps.map((s) => [s.order, s.instruction, s.confidence])).toEqual([
        [1, 'Cream butter and sugar.', 'high'],
        [2, 'Fold in apples and bake at 350°F.', 'medium'],
      ]);
      expect(created.uncertainSpans).toEqual([
        expect.objectContaining({ position: 0, field: 'ingredients[2].quantity', rawGuess: '3', resolved: false }),
      ]);
      expect(created.tags).toEqual(['Baking', 'Dessert']);
      expect(created.images.map((i) => [i.pageIndex, i.processedPath, i.rotation, i.crop])).toEqual([
        [0, 'scans/r1/page-1.jpg', 0, null],
        [1, 'scans/r1/page-2.jpg', 90, { originX: 10, originY: 20, width: 300, height: 400 }],
      ]);

      expect(await getRecipe(db, created.id)).toEqual(created);
      expect(await getRecipeByUuid(db, created.uuid)).toEqual(created);
    });

    it('returns null for a missing recipe', async () => {
      expect(await getRecipe(db, 999)).toBeNull();
      expect(await getRecipeByUuid(db, 'nope')).toBeNull();
    });

    it('assigns distinct uuids', async () => {
      const a = await createRecipe(db, sampleRecipe());
      const b = await createRecipe(db, sampleRecipe());
      expect(a.uuid).not.toBe(b.uuid);
    });
  });

  describe('validation (fails before any SQL, persists nothing)', () => {
    it.each<[string, Partial<RecipeInput>]>([
      ['blank title', { title: '   ' }],
      ['negative minutes', { cookTimeMinutes: -1 }],
      ['blank ingredient item', { ingredients: [{ quantity: null, unit: null, item: ' ', notes: null, confidence: 'high', verified: false }] }],
      ['bad confidence', { steps: [{ instruction: 'Stir', confidence: 'sure' as never, verified: false }] }],
      ['blank tag', { tags: [''] }],
    ])('rejects %s', async (_label, patch) => {
      await expect(createRecipe(db, sampleRecipe(patch))).rejects.toBeInstanceOf(InvalidInputError);
      expect(await count(db, 'recipes')).toBe(0);
    });

    it('rejects unknown keys in input', async () => {
      const bad = { ...sampleRecipe(), extra: true } as RecipeInput;
      await expect(createRecipe(db, bad)).rejects.toBeInstanceOf(InvalidInputError);
    });

    it('rejects absolute image paths', async () => {
      await expect(
        createRecipe(db, sampleRecipe(), [page(1, { originalPath: 'file:///var/mobile/x.jpg' })]),
      ).rejects.toBeInstanceOf(InvalidInputError);
      await expect(
        createRecipe(db, sampleRecipe(), [page(1, { processedPath: 'C:\\x.jpg' })]),
      ).rejects.toBeInstanceOf(InvalidInputError);
      expect(await count(db, 'recipes')).toBe(0);
    });
  });

  describe('database constraints (defence in depth)', () => {
    it('rejects a bad confidence written directly', async () => {
      const r = await createRecipe(db, sampleRecipe());
      await expect(
        db.run("INSERT INTO ingredients (recipe_id, position, item, confidence) VALUES (?, 9, 'x', 'sure')", [r.id]),
      ).rejects.toThrow(/CHECK constraint/);
    });

    it('rejects a child row for a non-existent recipe', async () => {
      await expect(
        db.run("INSERT INTO steps (recipe_id, step_order, instruction, confidence) VALUES (999, 1, 'x', 'high')"),
      ).rejects.toThrow(/FOREIGN KEY/);
    });
  });

  describe('update', () => {
    it('replaces fields and child lists, keeping id/uuid/createdAt and images', async () => {
      const created = await createRecipe(db, sampleRecipe(), [page(1)]);
      const updated = await updateRecipe(
        db,
        created.id,
        sampleRecipe({
          title: 'Apple Cake (verified)',
          status: 'verified',
          ingredients: [{ quantity: '4', unit: null, item: 'apples', notes: null, confidence: 'high', verified: true }],
          steps: [],
          marginNotes: [],
          uncertainSpans: [],
          tags: ['dessert', 'Fall'],
        }),
      );
      expect(updated).toMatchObject({ id: created.id, uuid: created.uuid, createdAt: created.createdAt });
      expect(updated.title).toBe('Apple Cake (verified)');
      expect(updated.status).toBe('verified');
      expect(updated.ingredients).toHaveLength(1);
      expect(updated.ingredients[0]).toMatchObject({ position: 0, item: 'apples', verified: true });
      expect(updated.steps).toEqual([]);
      expect(updated.uncertainSpans).toEqual([]);
      expect(updated.tags).toEqual(['Dessert', 'Fall']); // existing tag keeps its original spelling
      expect(updated.images).toHaveLength(1);
      expect(updated.updatedAt >= created.updatedAt).toBe(true);
      expect(await count(db, 'ingredients')).toBe(1);
    });

    it('reorders steps without tripping the UNIQUE(step_order) constraint', async () => {
      const created = await createRecipe(db, sampleRecipe());
      const reversed = sampleRecipe({ steps: [...sampleRecipe().steps].reverse() });
      const updated = await updateRecipe(db, created.id, reversed);
      expect(updated.steps.map((s) => s.instruction)).toEqual([
        'Fold in apples and bake at 350°F.',
        'Cream butter and sugar.',
      ]);
    });

    it('throws NotFoundError for a missing recipe and writes nothing', async () => {
      await expect(updateRecipe(db, 42, sampleRecipe())).rejects.toBeInstanceOf(NotFoundError);
      expect(await count(db, 'ingredients')).toBe(0);
    });

    it('rolls back the whole update if a child write fails', async () => {
      const created = await createRecipe(db, sampleRecipe());
      await db.exec(`
        CREATE TRIGGER fail_on_poison BEFORE INSERT ON steps
        WHEN NEW.instruction = 'POISON' BEGIN SELECT RAISE(ABORT, 'poisoned'); END;`);
      await expect(
        updateRecipe(
          db,
          created.id,
          sampleRecipe({
            title: 'Should not persist',
            steps: [{ instruction: 'POISON', confidence: 'high', verified: false }],
          }),
        ),
      ).rejects.toThrow(/poisoned/);
      expect(await getRecipe(db, created.id)).toEqual(created);
    });
  });

  describe('child changes touch updated_at', () => {
    it('bumps updated_at when an ingredient is changed directly', async () => {
      const created = await createRecipe(db, sampleRecipe());
      await db.run("UPDATE recipes SET updated_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", [created.id]);
      await db.run('UPDATE ingredients SET verified = 1 WHERE recipe_id = ? AND position = 0', [created.id]);
      const after = await getRecipe(db, created.id);
      expect(after!.updatedAt > '2000-01-01T00:00:00.000Z').toBe(true);
    });
  });

  describe('delete', () => {
    it('cascades to every child table and returns image paths for file cleanup', async () => {
      const created = await createRecipe(db, sampleRecipe(), [page(1), page(2)]);
      const { imagePaths } = await deleteRecipe(db, created.id);
      expect(imagePaths).toEqual([
        'scans/r1/page-1-original.jpg',
        'scans/r1/page-1.jpg',
        'scans/r1/page-2-original.jpg',
        'scans/r1/page-2.jpg',
      ]);
      for (const t of ['recipes', 'ingredients', 'steps', 'margin_notes', 'uncertain_spans', 'recipe_tags', 'recipe_images', 'recipes_fts']) {
        expect(await count(db, t)).toBe(0);
      }
      expect(await count(db, 'tags')).toBe(2); // tags themselves survive
    });

    it('throws NotFoundError for a missing recipe', async () => {
      await expect(deleteRecipe(db, 7)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('list', () => {
    it('orders by updated_at desc then id desc, with paging and tag filter', async () => {
      const a = await createRecipe(db, sampleRecipe({ title: 'A', tags: ['Soup'] }));
      const b = await createRecipe(db, sampleRecipe({ title: 'B', tags: [] }));
      const c = await createRecipe(db, sampleRecipe({ title: 'C', tags: ['soup'] }));
      await db.run("UPDATE recipes SET updated_at = '2001-01-01T00:00:00.000Z'");
      await db.run("UPDATE recipes SET updated_at = '2002-01-01T00:00:00.000Z' WHERE id = ?", [a.id]);

      expect((await listRecipes(db)).map((r) => r.title)).toEqual(['A', 'C', 'B']);
      expect((await listRecipes(db, { limit: 1, offset: 1 })).map((r) => r.title)).toEqual(['C']);

      const soup = await db.get<{ id: number }>("SELECT id FROM tags WHERE name = 'soup'");
      expect((await listRecipes(db, { tagId: soup!.id })).map((r) => r.id)).toEqual([a.id, c.id]);
      expect(b.tags).toEqual([]);
    });
  });

  describe('images', () => {
    it('replaceImages renumbers pages in array order', async () => {
      const created = await createRecipe(db, sampleRecipe(), [page(1), page(2)]);
      await db.transaction((tx) => replaceImages(tx, created.id, [page(2), page(1), page(3)]));
      const after = await getRecipe(db, created.id);
      expect(after!.images.map((i) => [i.pageIndex, i.processedPath])).toEqual([
        [0, 'scans/r1/page-2.jpg'],
        [1, 'scans/r1/page-1.jpg'],
        [2, 'scans/r1/page-3.jpg'],
      ]);
    });
  });
});
