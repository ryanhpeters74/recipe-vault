import Database from 'better-sqlite3';
import { createSerializedDriver, type SqlDriver, type SqlParams } from '@/db/driver';
import { migrate } from '@/db/migrate';
import type { RecipeInput } from '@/schemas/recipe';

/**
 * better-sqlite3 behind the same SqlDriver/createSerializedDriver the app uses, so tests cover
 * the real migration SQL, triggers, FTS5 and transaction logic. Test-only: devDependency.
 */
export function openRawTestDriver(): { driver: SqlDriver; raw: Database.Database } {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const bind = (p?: SqlParams) => (p ? [...p] : []);
  const driver = createSerializedDriver({
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, params) => {
      const r = raw.prepare(sql).run(...bind(params));
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
    },
    all: async <T>(sql: string, params?: SqlParams) => raw.prepare(sql).all(...bind(params)) as T[],
    get: async <T>(sql: string, params?: SqlParams) =>
      (raw.prepare(sql).get(...bind(params)) as T | undefined) ?? null,
    close: async () => {
      raw.close();
    },
  });
  return { driver, raw };
}

export async function openTestDb(): Promise<SqlDriver> {
  const { driver } = openRawTestDriver();
  await migrate(driver);
  return driver;
}

export function sampleRecipe(overrides: Partial<RecipeInput> = {}): RecipeInput {
  return {
    title: "Grandma Rose's Apple Cake",
    sourceAttribution: 'Rose M., 1962',
    servings: '8',
    prepTimeMinutes: 20,
    cookTimeMinutes: 45,
    status: 'needs_review',
    ingredients: [
      { quantity: '2', unit: 'cups', item: 'flour', notes: 'sifted', confidence: 'high', verified: false },
      { quantity: '1 1/2', unit: 'cups', item: 'sugar', notes: null, confidence: 'medium', verified: false },
      { quantity: '3', unit: null, item: 'tart apples', notes: 'peeled', confidence: 'low', verified: false },
    ],
    steps: [
      { instruction: 'Cream butter and sugar.', confidence: 'high', verified: false },
      { instruction: 'Fold in apples and bake at 350°F.', confidence: 'medium', verified: false },
    ],
    marginNotes: ['Better with Granny Smiths'],
    uncertainSpans: [
      { field: 'ingredients[2].quantity', rawGuess: '3', reason: 'ink smudge', resolved: false },
    ],
    tags: ['Dessert', 'Baking'],
    ...overrides,
  };
}
