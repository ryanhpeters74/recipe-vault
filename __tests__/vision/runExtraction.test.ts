import type { SqlDriver } from '@/db/driver';
import { listRunsForRecipe } from '@/db/extractionRunsRepo';
import { createRecipe } from '@/db/recipesRepo';
import { createAnthropicProvider } from '@/vision/providers/anthropic';
import { extractAndRecord } from '@/vision/runExtraction';
import { sampleExtraction, samplePages, stubFetch } from '../support/fixtures';
import { openTestDb, sampleRecipe } from '../support/testDb';

const cfg = { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' };
const KEY = 'sk-test-SECRET-456';

let db: SqlDriver;
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  await db.close();
});

async function allRuns() {
  return db.all<{ id: number; outcome: string; error_kind: string | null; raw_response: string | null; validation_issues_json: string | null; recipe_id: number | null }>(
    'SELECT * FROM extraction_runs ORDER BY id',
  );
}

it('records a successful run with its raw response', async () => {
  const text = JSON.stringify(sampleExtraction());
  const provider = createAnthropicProvider(cfg, {
    getSecret: async () => KEY,
    fetch: stubFetch(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn' }).fetch,
  });
  const { result, runId } = await extractAndRecord(db, provider, async () => samplePages(1));
  expect(result.ok).toBe(true);
  const [run] = await allRuns();
  expect(run).toMatchObject({ id: runId, outcome: 'success', error_kind: null, raw_response: text, recipe_id: null });
});

it('records a schema mismatch with its issues and raw text', async () => {
  const text = JSON.stringify({ ...sampleExtraction(), title: '' });
  const provider = createAnthropicProvider(cfg, {
    getSecret: async () => KEY,
    fetch: stubFetch(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn' }).fetch,
  });
  const { result } = await extractAndRecord(db, provider, async () => samplePages(1));
  expect(!result.ok && result.error.kind).toBe('schema_mismatch');
  const [run] = await allRuns();
  expect(run).toMatchObject({ outcome: 'error', error_kind: 'schema_mismatch', raw_response: text });
  expect(JSON.parse(run!.validation_issues_json!)[0].path).toEqual(['title']);
});

it('records an image preparation failure without calling the provider', async () => {
  const f = stubFetch(200, {});
  const provider = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
  const { result } = await extractAndRecord(db, provider, async () => {
    throw new Error('Could not read page 2');
  });
  expect(!result.ok && result.error).toEqual({ kind: 'image_prep', message: 'Could not read page 2' });
  expect(f.calls).toHaveLength(0);
  expect((await allRuns())[0]).toMatchObject({ outcome: 'error', error_kind: 'image_prep', raw_response: null });
});

it('never stores the API key', async () => {
  const provider = createAnthropicProvider(cfg, {
    getSecret: async () => KEY,
    fetch: stubFetch(401, { error: { message: 'invalid x-api-key' } }).fetch,
  });
  await extractAndRecord(db, provider, async () => samplePages(1));
  expect(JSON.stringify(await allRuns())).not.toContain(KEY);
});

it('createRecipe links every run of the capture in the same transaction', async () => {
  const provider = createAnthropicProvider(cfg, {
    getSecret: async () => KEY,
    fetch: stubFetch(500, { error: { message: 'boom' } }).fetch,
  });
  const a = await extractAndRecord(db, provider, async () => samplePages(1));
  const b = await extractAndRecord(db, provider, async () => samplePages(1));
  const recipe = await createRecipe(db, sampleRecipe(), [], { extractionRunIds: [a.runId, b.runId] });
  const runs = await listRunsForRecipe(db, recipe.id);
  expect(runs.map((r) => r.id).sort()).toEqual([a.runId, b.runId].sort());
});

it('createRecipe rolls back if a run is unknown or already attached', async () => {
  const provider = createAnthropicProvider(cfg, {
    getSecret: async () => KEY,
    fetch: stubFetch(500, {}).fetch,
  });
  const a = await extractAndRecord(db, provider, async () => samplePages(1));
  await createRecipe(db, sampleRecipe(), [], { extractionRunIds: [a.runId] });
  const before = await db.all('SELECT id FROM recipes');
  await expect(createRecipe(db, sampleRecipe(), [], { extractionRunIds: [a.runId] })).rejects.toThrow();
  await expect(createRecipe(db, sampleRecipe(), [], { extractionRunIds: [9999] })).rejects.toThrow();
  expect(await db.all('SELECT id FROM recipes')).toEqual(before);
});
