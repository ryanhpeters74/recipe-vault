import {
  RecipeExtractionJsonSchema,
  RecipeExtractionSchema,
  type RecipeExtraction,
} from '@/schemas/extraction';
import { extractionToRecipeInput } from '@/lib/extractionToRecipe';
import { RecipeInputSchema } from '@/schemas/recipe';

function valid(): RecipeExtraction {
  return {
    title: 'Aunt June’s Biscuits',
    source_attribution: 'June, 1958',
    servings: '12 biscuits',
    prep_time_minutes: 15,
    cook_time_minutes: 12,
    ingredients: [
      { quantity: '2', unit: 'c', item: 'flour', notes: null, confidence: 'high' },
      { quantity: '½', unit: 'tsp', item: 'salt', notes: 'scant', confidence: 'medium' },
    ],
    steps: [
      { order: 1, instruction: 'Cut in the lard.', confidence: 'high' },
      { order: 2, instruction: 'Bake in a hot oven.', confidence: 'low' },
    ],
    margin_notes: ['doubled for Easter'],
    uncertain_spans: [{ field: 'steps[1].instruction', raw_guess: 'hot oven', reason: 'faded ink' }],
  };
}

const parse = (v: unknown) => RecipeExtractionSchema.safeParse(v);
const paths = (v: unknown) => {
  const r = parse(v);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('RecipeExtractionSchema', () => {
  it('accepts a complete, valid extraction unchanged', () => {
    const input = valid();
    const r = parse(input);
    expect(r.success).toBe(true);
    expect(r.data).toEqual(input);
  });

  it('accepts all nullable fields as null', () => {
    const input = {
      ...valid(),
      source_attribution: null,
      servings: null,
      prep_time_minutes: null,
      cook_time_minutes: null,
      ingredients: [{ quantity: null, unit: null, item: 'eggs', notes: null, confidence: 'low' }],
    };
    expect(parse(input).success).toBe(true);
  });

  it('does not trim or otherwise transform strings', () => {
    const input = { ...valid(), title: '  Biscuits  ' };
    expect(parse(input).data?.title).toBe('  Biscuits  ');
  });

  describe('never silently drops data', () => {
    it('rejects an unknown top-level key', () => {
      const r = parse({ ...valid(), yield_notes: 'x' });
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.code).toBe('unrecognized_keys');
    });

    it('rejects an unknown key inside an ingredient', () => {
      const v = valid();
      const bad = { ...v, ingredients: [{ ...v.ingredients[0], temperature: 'warm' }] };
      expect(paths(bad)).toContain('ingredients.0');
    });

    it('rejects an unknown key inside a step and an uncertain span', () => {
      const v = valid();
      expect(paths({ ...v, steps: [{ ...v.steps[0], extra: 1 }, v.steps[1]] })).toContain('steps.0');
      expect(
        paths({ ...v, uncertain_spans: [{ ...v.uncertain_spans[0], page: 2 }] }),
      ).toContain('uncertain_spans.0');
    });
  });

  describe('requires every key (nullable, not optional)', () => {
    const keys = [
      'title',
      'source_attribution',
      'servings',
      'prep_time_minutes',
      'cook_time_minutes',
      'ingredients',
      'steps',
      'margin_notes',
      'uncertain_spans',
    ] as const;
    it.each(keys)('rejects a missing %s', (key) => {
      const v: Record<string, unknown> = { ...valid() };
      delete v[key];
      expect(paths(v)).toContain(key);
    });

    it('rejects a missing ingredient.notes', () => {
      const v = valid();
      const { notes: _omit, ...ing } = v.ingredients[0]!;
      expect(paths({ ...v, ingredients: [ing] })).toContain('ingredients.0.notes');
    });
  });

  it.each(['', '   ', '\n\t'])('rejects a blank title (%j)', (title) => {
    expect(paths({ ...valid(), title })).toContain('title');
  });

  it('rejects a blank ingredient item and a blank step instruction', () => {
    const v = valid();
    expect(paths({ ...v, ingredients: [{ ...v.ingredients[0], item: ' ' }] })).toContain('ingredients.0.item');
    expect(
      paths({ ...v, steps: [{ ...v.steps[0], instruction: '' }, v.steps[1]] }),
    ).toContain('steps.0.instruction');
  });

  it.each(['High', 'certain', null, 0.9])('rejects confidence %j', (confidence) => {
    const v = valid();
    expect(paths({ ...v, ingredients: [{ ...v.ingredients[0], confidence }] })).toContain(
      'ingredients.0.confidence',
    );
  });

  it.each([-5, 7.5, '30', Number.NaN, Number.POSITIVE_INFINITY])('rejects prep_time_minutes %j', (m) => {
    expect(paths({ ...valid(), prep_time_minutes: m })).toContain('prep_time_minutes');
  });

  it('rejects a numeric quantity (must be a string, e.g. "1 1/2")', () => {
    const v = valid();
    expect(paths({ ...v, ingredients: [{ ...v.ingredients[0], quantity: 2 }] })).toContain(
      'ingredients.0.quantity',
    );
  });

  describe('step order', () => {
    it('rejects orders that do not run 1..n in array order', () => {
      const v = valid();
      expect(paths({ ...v, steps: [{ ...v.steps[0], order: 2 }, { ...v.steps[1], order: 1 }] })).toEqual([
        'steps.0.order',
        'steps.1.order',
      ]);
    });

    it('rejects a gap in step order', () => {
      const v = valid();
      expect(paths({ ...v, steps: [v.steps[0], { ...v.steps[1], order: 3 }] })).toEqual(['steps.1.order']);
    });

    it('rejects order 0 and non-integers', () => {
      const v = valid();
      expect(paths({ ...v, steps: [{ ...v.steps[0], order: 0 }] })).toContain('steps.0.order');
      expect(paths({ ...v, steps: [{ ...v.steps[0], order: 1.5 }] })).toContain('steps.0.order');
    });
  });

  describe('empty-result guard', () => {
    const empty = { ...valid(), ingredients: [], steps: [], margin_notes: [] };

    it('rejects when ingredients, steps and margin_notes are all empty', () => {
      const r = parse(empty);
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.message).toMatch(/no ingredients, no steps and no margin notes/);
    });

    it.each([
      ['ingredients only', { ingredients: valid().ingredients }],
      ['steps only', { steps: valid().steps }],
      ['margin notes only', { margin_notes: ['Mom’s note: never halve this'] }],
    ])('accepts %s', (_label, patch) => {
      expect(parse({ ...empty, ...patch }).success).toBe(true);
    });
  });

  it('rejects non-objects', () => {
    for (const v of [null, undefined, 'json', 42, []]) expect(parse(v).success).toBe(false);
  });

  it('exports a JSON Schema that forbids additional properties and requires every key', () => {
    const js = RecipeExtractionJsonSchema as {
      additionalProperties?: boolean;
      required?: string[];
      properties?: Record<string, unknown>;
    };
    expect(js.additionalProperties).toBe(false);
    expect([...(js.required ?? [])].sort()).toEqual(Object.keys(js.properties ?? {}).sort());
    expect(js.required).toHaveLength(9);
  });
});

describe('extractionToRecipeInput', () => {
  it('carries every field across and produces valid DB input', () => {
    const x = valid();
    const input = extractionToRecipeInput(x);
    expect(RecipeInputSchema.safeParse(input).success).toBe(true);
    expect(input).toMatchObject({
      title: x.title,
      sourceAttribution: x.source_attribution,
      servings: x.servings,
      prepTimeMinutes: 15,
      cookTimeMinutes: 12,
      status: 'needs_review',
      marginNotes: x.margin_notes,
      tags: [],
    });
    expect(input.ingredients).toHaveLength(x.ingredients.length);
    expect(input.ingredients[1]).toEqual({ ...x.ingredients[1], verified: false });
    expect(input.steps.map((s) => s.instruction)).toEqual(x.steps.map((s) => s.instruction));
    expect(input.uncertainSpans).toEqual([
      { field: 'steps[1].instruction', rawGuess: 'hot oven', reason: 'faded ink', resolved: false },
    ]);
  });
});
