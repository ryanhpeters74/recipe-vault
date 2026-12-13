import { extractionToRecipeInput } from '@/lib/extractionToRecipe';
import type { RecipeExtraction } from '@/schemas/extraction';
import { RecipeInputSchema } from '@/schemas/recipe';
import {
  computeStatus,
  draftFromInput,
  draftReducer,
  emptyDraft,
  errorKey,
  openSpansForRow,
  openSpansForTop,
  reviewSummary,
  rowFlag,
  toRecipeInput,
  type DraftAction,
  type RecipeDraft,
} from '@/verify/draft';

const extraction: RecipeExtraction = {
  title: 'Nonna’s Biscotti',
  source_attribution: null,
  servings: '24',
  prep_time_minutes: 20,
  cook_time_minutes: null,
  ingredients: [
    { quantity: '3', unit: 'cups', item: 'flour', notes: null, confidence: 'high' },
    { quantity: '1 ½', unit: 'c', item: 'sugar', notes: null, confidence: 'medium' },
    { quantity: '2', unit: 'tsp', item: 'anise', notes: 'or vanilla', confidence: 'low' },
  ],
  steps: [
    { order: 1, instruction: 'Beat eggs and sugar.', confidence: 'high' },
    { order: 2, instruction: 'Bake twice.', confidence: 'medium' },
  ],
  margin_notes: ['Zia uses almonds'],
  uncertain_spans: [
    { field: 'ingredients[2].quantity', raw_guess: '2', reason: 'could be 3' },
    { field: 'title', raw_guess: 'Biscotti', reason: 'smudged' },
    { field: 'ingredient two', raw_guess: '?', reason: 'unclear path' },
    { field: 'steps[9]', raw_guess: 'x', reason: 'index past the end' },
  ],
};

const fromExtraction = (): RecipeDraft => draftFromInput(extractionToRecipeInput(extraction));
const run = (d: RecipeDraft, ...actions: DraftAction[]) => actions.reduce(draftReducer, d);

describe('draftFromInput', () => {
  it('converts nulls to empty strings and minutes to text', () => {
    const d = fromExtraction();
    expect(d.sourceAttribution).toBe('');
    expect(d.prepTime).toBe('20');
    expect(d.cookTime).toBe('');
    expect(d.ingredients[0]).toMatchObject({ quantity: '3', notes: '', confidence: 'high', verified: false });
  });

  it('attaches spans to rows and fields; keeps unmatched spans as unmapped', () => {
    const d = fromExtraction();
    expect(d.spans.map((s) => s.target)).toEqual([
      { kind: 'row', list: 'ingredients', rowKey: d.ingredients[2]!.key, prop: 'quantity' },
      { kind: 'top', field: 'title' },
      { kind: 'unmapped' },
      { kind: 'unmapped' },
    ]);
  });
});

describe('highlighting', () => {
  it('flags medium and low rows until verified; never high ones', () => {
    expect(rowFlag({ confidence: 'high', verified: false })).toBeNull();
    expect(rowFlag({ confidence: 'medium', verified: false })).toBe('medium');
    expect(rowFlag({ confidence: 'low', verified: false })).toBe('low');
    expect(rowFlag({ confidence: 'low', verified: true })).toBeNull();
  });

  it('finds open spans for a row and a top field', () => {
    const d = fromExtraction();
    expect(openSpansForRow(d, 'ingredients', d.ingredients[2]!.key).map((s) => s.reason)).toEqual(['could be 3']);
    expect(openSpansForRow(d, 'ingredients', d.ingredients[0]!.key)).toEqual([]);
    expect(openSpansForTop(d, 'title').map((s) => s.reason)).toEqual(['smudged']);
  });

  it('summarises what is left to check and drives the saved status', () => {
    let d = fromExtraction();
    expect(reviewSummary(d)).toEqual({ flaggedRows: 3, openSpans: 4 });
    expect(computeStatus(d)).toBe('needs_review');

    d = run(
      d,
      { type: 'setVerified', list: 'ingredients', key: d.ingredients[1]!.key, verified: true },
      { type: 'setVerified', list: 'ingredients', key: d.ingredients[2]!.key, verified: true },
      { type: 'setVerified', list: 'steps', key: d.steps[1]!.key, verified: true },
      ...d.spans.map((s): DraftAction => ({ type: 'setSpanResolved', key: s.key, resolved: true })),
    );
    expect(reviewSummary(d)).toEqual({ flaggedRows: 0, openSpans: 0 });
    expect(computeStatus(d)).toBe('verified');
  });
});

describe('draftReducer', () => {
  it('edits fields without touching anything else', () => {
    const d = fromExtraction();
    const e = run(d, { type: 'updateIngredient', key: d.ingredients[1]!.key, patch: { quantity: '1 ¾' } });
    expect(e.ingredients[1]!.quantity).toBe('1 ¾');
    expect(e.ingredients[1]!.verified).toBe(false); // editing is not verifying
    expect(e.ingredients[0]).toBe(d.ingredients[0]);
  });

  it('adds user rows as high-confidence and verified, with unique keys', () => {
    const d = run(emptyDraft(), { type: 'addRow', list: 'ingredients' }, { type: 'addRow', list: 'ingredients' });
    expect(d.ingredients.map((r) => r.key)).toEqual(['new0', 'new1']);
    expect(d.ingredients[0]).toMatchObject({ confidence: 'high', verified: true });
  });

  it('keeps a span attached to its row when rows move', () => {
    const d = fromExtraction();
    const target = d.ingredients[2]!.key;
    const moved = run(d, { type: 'moveRow', list: 'ingredients', key: target, delta: -1 });
    expect(moved.ingredients[1]!.key).toBe(target);
    expect(openSpansForRow(moved, 'ingredients', target)).toHaveLength(1);
  });

  it('detaches (does not drop) a span when its row is removed', () => {
    const d = fromExtraction();
    const removed = run(d, { type: 'removeRow', list: 'ingredients', key: d.ingredients[2]!.key });
    expect(removed.ingredients).toHaveLength(2);
    expect(removed.spans).toHaveLength(4);
    expect(removed.spans[0]!.target).toEqual({ kind: 'detached' });
  });

  it('does not mutate the previous draft', () => {
    const d = fromExtraction();
    const before = JSON.stringify(d);
    run(
      d,
      { type: 'setTop', field: 'title', value: 'x' },
      { type: 'removeRow', list: 'steps', key: d.steps[0]!.key },
      { type: 'setSpanResolved', key: d.spans[0]!.key, resolved: true },
    );
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('toRecipeInput', () => {
  it('produces schema-valid input carrying every field', () => {
    const result = toRecipeInput(fromExtraction());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(RecipeInputSchema.safeParse(result.input).success).toBe(true);
    expect(result.input).toMatchObject({
      title: 'Nonna’s Biscotti',
      sourceAttribution: null,
      servings: '24',
      prepTimeMinutes: 20,
      cookTimeMinutes: null,
      status: 'needs_review',
      marginNotes: ['Zia uses almonds'],
    });
    expect(result.input.ingredients[2]).toEqual({
      quantity: '2',
      unit: 'tsp',
      item: 'anise',
      notes: 'or vanilla',
      confidence: 'low',
      verified: false,
    });
    expect(result.input.uncertainSpans.map((s) => s.field)).toEqual([
      'ingredients[2].quantity',
      'title',
      'ingredient two',
      'steps[9]',
    ]);
  });

  it('round-trips: input → draft → input is identity', () => {
    const input = extractionToRecipeInput(extraction);
    const result = toRecipeInput(draftFromInput(input));
    expect(result.ok && result.input).toEqual(input);
  });

  it('rewrites span paths to the row’s new position after reordering', () => {
    const d = fromExtraction();
    const moved = run(d, { type: 'moveRow', list: 'ingredients', key: d.ingredients[2]!.key, delta: -1 });
    const result = toRecipeInput(moved);
    expect(result.ok && result.input.uncertainSpans[0]!.field).toBe('ingredients[1].quantity');
  });

  it('keeps the original path of a span whose row was removed', () => {
    const d = fromExtraction();
    const removed = run(d, { type: 'removeRow', list: 'ingredients', key: d.ingredients[2]!.key });
    const result = toRecipeInput(removed);
    expect(result.ok && result.input.uncertainSpans[0]!.field).toBe('ingredients[2].quantity');
  });

  it('turns only exactly-empty optional fields into null, keeping other text as typed', () => {
    const d = run(
      fromExtraction(),
      { type: 'setTop', field: 'servings', value: '' },
      { type: 'setTop', field: 'sourceAttribution', value: ' Rose ' },
    );
    const result = toRecipeInput(d);
    expect(result.ok && result.input.servings).toBeNull();
    expect(result.ok && result.input.sourceAttribution).toBe(' Rose ');
  });

  it('reports field-level errors instead of saving bad data', () => {
    let d = fromExtraction();
    d = run(
      d,
      { type: 'setTop', field: 'title', value: '  ' },
      { type: 'setTop', field: 'prepTime', value: 'about 20' },
      { type: 'setTop', field: 'cookTime', value: '-5' },
      { type: 'updateIngredient', key: d.ingredients[0]!.key, patch: { item: '' } },
      { type: 'updateStep', key: d.steps[1]!.key, instruction: ' ' },
      { type: 'addRow', list: 'marginNotes' },
    );
    const result = toRecipeInput(d);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({
      [errorKey.top('title')]: 'Required',
      [errorKey.top('prepTime')]: expect.stringMatching(/whole minutes/),
      [errorKey.top('cookTime')]: expect.stringMatching(/whole minutes/),
      [errorKey.ingredient(d.ingredients[0]!.key, 'item')]: 'Required',
      [errorKey.step(d.steps[1]!.key)]: 'Required',
      [errorKey.note('new0')]: expect.stringMatching(/Empty note/),
    });
  });

  it('accepts minutes with surrounding spaces', () => {
    const d = run(fromExtraction(), { type: 'setTop', field: 'cookTime', value: ' 45 ' });
    const result = toRecipeInput(d);
    expect(result.ok && result.input.cookTimeMinutes).toBe(45);
  });

  it('a manual recipe with only user-typed rows saves as verified', () => {
    let d = run(emptyDraft(), { type: 'setTop', field: 'title', value: 'Toast' }, { type: 'addRow', list: 'steps' });
    d = run(d, { type: 'updateStep', key: d.steps[0]!.key, instruction: 'Toast the bread.' });
    const result = toRecipeInput(d);
    expect(result.ok && result.input.status).toBe('verified');
  });
});
