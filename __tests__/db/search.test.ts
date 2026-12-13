import type { SqlDriver } from '@/db/driver';
import { createRecipe, deleteRecipe, updateRecipe } from '@/db/recipesRepo';
import { buildFtsQuery, searchRecipes } from '@/db/search';
import { deleteTag, renameTag } from '@/db/tagsRepo';
import { openTestDb, sampleRecipe } from '../support/testDb';

const titles = async (db: SqlDriver, q: string) => (await searchRecipes(db, q)).map((r) => r.title);

describe('buildFtsQuery', () => {
  it('quotes each token and makes it a prefix match', () => {
    expect(buildFtsQuery('apple cake')).toBe('"apple"* "cake"*');
  });

  it('neutralises FTS5 syntax in user input', () => {
    expect(buildFtsQuery('title:"apple" OR (cake) NOT -x*')).toBe(
      '"title"* "apple"* "OR"* "cake"* "NOT"* "x"*',
    );
  });

  it('keeps accented letters and digits', () => {
    expect(buildFtsQuery('jalapeño 350')).toBe('"jalapeño"* "350"*');
  });

  it('returns null when nothing searchable remains', () => {
    expect(buildFtsQuery('')).toBeNull();
    expect(buildFtsQuery(' "*()" ')).toBeNull();
  });
});

describe('searchRecipes (FTS5)', () => {
  let db: SqlDriver;
  beforeEach(async () => {
    db = await openTestDb();
    await createRecipe(db, sampleRecipe()); // Grandma Rose's Apple Cake
    await createRecipe(
      db,
      sampleRecipe({
        title: 'Tomato Soup',
        sourceAttribution: null,
        ingredients: [
          { quantity: '6', unit: null, item: 'ripe tomatoes', notes: null, confidence: 'high', verified: false },
          { quantity: '1', unit: null, item: 'jalapeño', notes: 'seeded', confidence: 'high', verified: false },
        ],
        steps: [{ instruction: 'Simmer gently for an hour.', confidence: 'high', verified: false }],
        marginNotes: ['Uncle Sal swears by basil'],
        uncertainSpans: [],
        tags: ['Soup'],
      }),
    );
  });

  it.each([
    ['title', 'soup', ['Tomato Soup']],
    ['ingredient', 'flour', ["Grandma Rose's Apple Cake"]],
    ['ingredient notes', 'seeded', ['Tomato Soup']],
    ['step', 'simmer', ['Tomato Soup']],
    ['margin note', 'basil', ['Tomato Soup']],
    ['source attribution', 'rose 1962', ["Grandma Rose's Apple Cake"]],
    ['tag', 'baking', ["Grandma Rose's Apple Cake"]],
    ['prefix', 'tom', ['Tomato Soup']],
    ['stemming (plural → singular)', 'tomato', ['Tomato Soup']],
    ['diacritic-insensitive', 'jalapeno', ['Tomato Soup']],
    ['case-insensitive', 'GRANDMA', ["Grandma Rose's Apple Cake"]],
    ['AND of terms across columns', 'apple granny', ["Grandma Rose's Apple Cake"]],
    ['no match', 'lasagna', []],
  ])('matches by %s', async (_label, q, expected) => {
    expect(await titles(db, q)).toEqual(expected);
  });

  it('does not throw on FTS syntax in user input', async () => {
    for (const q of ['"', 'AND', 'NEAR(', '*', 'title:', '(((']) {
      await expect(searchRecipes(db, q)).resolves.toBeDefined();
    }
  });

  it('ranks title matches above body matches', async () => {
    await createRecipe(
      db,
      sampleRecipe({ title: 'Plain Bread', marginNotes: ['goes with soup'], tags: [], uncertainSpans: [] }),
    );
    expect(await titles(db, 'soup')).toEqual(['Tomato Soup', 'Plain Bread']);
  });

  it('reflects updates: old terms disappear, new terms appear', async () => {
    const [cake] = await searchRecipes(db, 'apple');
    await updateRecipe(
      db,
      cake!.id,
      sampleRecipe({
        title: 'Pear Tart',
        sourceAttribution: null,
        ingredients: [{ quantity: '3', unit: null, item: 'pears', notes: null, confidence: 'high', verified: false }],
        steps: [],
        marginNotes: [],
        uncertainSpans: [],
        tags: [],
      }),
    );
    expect(await titles(db, 'apple')).toEqual([]);
    expect(await titles(db, 'flour')).toEqual([]);
    expect(await titles(db, 'pears')).toEqual(['Pear Tart']);
  });

  it('reflects direct child-row edits via the touch triggers', async () => {
    const [soup] = await searchRecipes(db, 'soup');
    await db.run("UPDATE margin_notes SET text = 'add oregano' WHERE recipe_id = ?", [soup!.id]);
    expect(await titles(db, 'basil')).toEqual([]);
    expect(await titles(db, 'oregano')).toEqual(['Tomato Soup']);
  });

  it('reflects tag rename and tag delete', async () => {
    const tag = await db.get<{ id: number }>("SELECT id FROM tags WHERE name = 'Soup'");
    await renameTag(db, tag!.id, 'Stew');
    expect(await titles(db, 'stew')).toEqual(['Tomato Soup']);
    await deleteTag(db, tag!.id);
    expect(await titles(db, 'stew')).toEqual([]);
  });

  it('removes deleted recipes from the index', async () => {
    const [soup] = await searchRecipes(db, 'soup');
    await deleteRecipe(db, soup!.id);
    expect(await titles(db, 'tomato')).toEqual([]);
    const fts = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM recipes_fts');
    expect(fts?.n).toBe(1);
  });

  it('keeps exactly one FTS row per recipe', async () => {
    const rows = await db.all<{ rowid: number }>('SELECT rowid FROM recipes_fts ORDER BY rowid');
    const ids = await db.all<{ id: number }>('SELECT id FROM recipes ORDER BY id');
    expect(rows.map((r) => r.rowid)).toEqual(ids.map((r) => r.id));
  });

  it('honours the limit', async () => {
    for (let i = 0; i < 5; i++) await createRecipe(db, sampleRecipe({ title: `Soup ${i}`, tags: [] }));
    expect(await searchRecipes(db, 'soup', { limit: 3 })).toHaveLength(3);
  });

  it('filters by tag when one is given', async () => {
    await createRecipe(db, sampleRecipe({ title: 'Apple Soup', tags: ['Soup'] }));
    const all = await searchRecipes(db, 'apple');
    expect(all.length).toBeGreaterThanOrEqual(2);
    const tag = await db.get<{ id: number }>("SELECT id FROM tags WHERE name = 'Soup'");
    const filtered = await searchRecipes(db, 'apple', { tagId: tag!.id });
    expect(filtered.map((r) => r.title)).toEqual(['Apple Soup']);
  });
});
