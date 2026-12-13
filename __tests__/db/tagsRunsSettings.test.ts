import type { SqlDriver } from '@/db/driver';
import { CorruptDataError, InvalidInputError, NotFoundError } from '@/db/errors';
import {
  attachRunToRecipe,
  listRunsForRecipe,
  recordExtractionRun,
  type ExtractionRunInput,
} from '@/db/extractionRunsRepo';
import { createRecipe, deleteRecipe } from '@/db/recipesRepo';
import { getProviderConfig, getSetting, setProviderConfig, setSetting } from '@/db/settingsRepo';
import { deleteTag, listTags, normalizeTagNames, renameTag } from '@/db/tagsRepo';
import { DEFAULT_PROVIDER_CONFIG, type ProviderConfig } from '@/schemas/providerConfig';
import { z } from 'zod';
import { openTestDb, sampleRecipe } from '../support/testDb';

let db: SqlDriver;
beforeEach(async () => {
  db = await openTestDb();
});

describe('tags', () => {
  it('normalizes names: trims and drops case-insensitive duplicates, keeping the first', () => {
    expect(normalizeTagNames([' Dessert ', 'dessert', 'Fall', 'FALL'])).toEqual(['Dessert', 'Fall']);
  });

  it('lists tags with recipe counts, alphabetically', async () => {
    await createRecipe(db, sampleRecipe({ tags: ['Dessert', 'Baking'] }));
    await createRecipe(db, sampleRecipe({ tags: ['dessert'] }));
    expect((await listTags(db)).map((t) => [t.name, t.recipeCount])).toEqual([
      ['Baking', 1],
      ['Dessert', 2],
    ]);
  });

  it('renames a tag and rejects a rename that collides with another tag', async () => {
    await createRecipe(db, sampleRecipe({ tags: ['Dessert', 'Baking'] }));
    const [baking, dessert] = await listTags(db);
    await renameTag(db, baking!.id, 'Oven');
    expect((await listTags(db)).map((t) => t.name)).toEqual(['Dessert', 'Oven']);
    await expect(renameTag(db, dessert!.id, 'OVEN')).rejects.toThrow(/UNIQUE/);
  });

  it('errors explicitly on missing tags and blank names', async () => {
    await expect(renameTag(db, 99, 'x')).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteTag(db, 99)).rejects.toBeInstanceOf(NotFoundError);
    await expect(renameTag(db, 1, '  ')).rejects.toBeInstanceOf(InvalidInputError);
  });
});

describe('extraction runs', () => {
  const run = (overrides: Partial<ExtractionRunInput> = {}): ExtractionRunInput => ({
    recipeId: null,
    providerKind: 'anthropic',
    model: 'claude-opus-5-5',
    startedAt: '2026-12-13T12:00:00.000Z',
    durationMs: 4200,
    outcome: 'error',
    errorKind: 'schema_mismatch',
    rawResponse: '{"title":"x","extra":1}',
    validationIssues: [{ code: 'unrecognized_keys', keys: ['extra'], path: [] }],
    ...overrides,
  });

  it('records a failed run with its raw response and issues, then attaches it to a recipe', async () => {
    const id = await recordExtractionRun(db, run());
    const recipe = await createRecipe(db, sampleRecipe());
    await attachRunToRecipe(db, id, recipe.id);
    const [stored] = await listRunsForRecipe(db, recipe.id);
    expect(stored).toEqual({ id, ...run(), recipeId: recipe.id });
  });

  it('keeps the run (recipe_id → NULL) when its recipe is deleted', async () => {
    const recipe = await createRecipe(db, sampleRecipe());
    await recordExtractionRun(db, run({ recipeId: recipe.id, outcome: 'success', errorKind: null }));
    await deleteRecipe(db, recipe.id);
    const row = await db.get<{ recipe_id: number | null }>('SELECT recipe_id FROM extraction_runs');
    expect(row).toEqual({ recipe_id: null });
  });

  it('rejects inconsistent outcome/errorKind', async () => {
    await expect(recordExtractionRun(db, run({ outcome: 'success' }))).rejects.toBeInstanceOf(
      InvalidInputError,
    );
    await expect(recordExtractionRun(db, run({ errorKind: null }))).rejects.toBeInstanceOf(InvalidInputError);
  });

  it('throws NotFoundError when attaching a missing run', async () => {
    const recipe = await createRecipe(db, sampleRecipe());
    await expect(attachRunToRecipe(db, 123, recipe.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('settings', () => {
  const Schema = z.strictObject({ n: z.number() });

  it('round-trips a value and upserts', async () => {
    expect(await getSetting(db, 'k', Schema)).toBeNull();
    await setSetting(db, 'k', Schema, { n: 1 });
    await setSetting(db, 'k', Schema, { n: 2 });
    expect(await getSetting(db, 'k', Schema)).toEqual({ n: 2 });
  });

  it('refuses to store an invalid value', async () => {
    await expect(setSetting(db, 'k', Schema, { n: 'x' } as never)).rejects.toBeInstanceOf(InvalidInputError);
  });

  it('raises CorruptDataError instead of silently defaulting on bad stored data', async () => {
    await db.run("INSERT INTO app_settings (key, value) VALUES ('k', 'not json')");
    await expect(getSetting(db, 'k', Schema)).rejects.toBeInstanceOf(CorruptDataError);
    await db.run(`UPDATE app_settings SET value = '{"n":"x"}' WHERE key = 'k'`);
    await expect(getSetting(db, 'k', Schema)).rejects.toBeInstanceOf(CorruptDataError);
  });

  describe('provider config', () => {
    it('defaults to direct on-device key mode', async () => {
      expect(await getProviderConfig(db)).toEqual(DEFAULT_PROVIDER_CONFIG);
      expect(DEFAULT_PROVIDER_CONFIG.mode).toBe('direct');
    });

    it('stores proxy mode', async () => {
      const proxy: ProviderConfig = { mode: 'proxy', baseUrl: 'https://vision.example.com', model: null };
      await setProviderConfig(db, proxy);
      expect(await getProviderConfig(db)).toEqual(proxy);
    });

    it.each([
      ['http URL', { ...DEFAULT_PROVIDER_CONFIG, baseUrl: 'http://api.anthropic.com' }],
      ['trailing slash', { ...DEFAULT_PROVIDER_CONFIG, baseUrl: 'https://api.anthropic.com/' }],
      ['blank model', { ...DEFAULT_PROVIDER_CONFIG, model: ' ' }],
      ['a smuggled api key', { ...DEFAULT_PROVIDER_CONFIG, apiKey: 'sk-secret' }],
      ['unknown provider', { ...DEFAULT_PROVIDER_CONFIG, provider: 'mystery' }],
    ])('rejects %s', async (_label, cfg) => {
      await expect(setProviderConfig(db, cfg as ProviderConfig)).rejects.toBeInstanceOf(InvalidInputError);
    });
  });
});
