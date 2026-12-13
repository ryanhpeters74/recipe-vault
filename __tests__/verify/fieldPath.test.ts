import { formatRowPath, parseFieldPath } from '@/verify/fieldPath';

describe('parseFieldPath', () => {
  it.each([
    ['title', { kind: 'top', field: 'title' }],
    ['cook_time_minutes', { kind: 'top', field: 'cook_time_minutes' }],
    [' servings ', { kind: 'top', field: 'servings' }],
    ['ingredients[2].quantity', { kind: 'row', list: 'ingredients', index: 2, prop: 'quantity' }],
    ['ingredients.0.item', { kind: 'row', list: 'ingredients', index: 0, prop: 'item' }],
    ['steps[3]', { kind: 'row', list: 'steps', index: 3, prop: null }],
    ['steps[1].instruction', { kind: 'row', list: 'steps', index: 1, prop: 'instruction' }],
    ['margin_notes[0]', { kind: 'row', list: 'margin_notes', index: 0, prop: null }],
  ])('parses %j', (raw, expected) => {
    expect(parseFieldPath(raw)).toEqual(expected);
  });

  it.each([
    'ingredient 3',
    'ingredients[x].item',
    'ingredients[1].colour',
    'steps[0].order',
    'margin_notes[0].text',
    'notes',
    '',
    'ingredients[1].quantity.extra',
  ])('returns unknown for %j (shown to the user, never dropped)', (raw) => {
    expect(parseFieldPath(raw)).toEqual({ kind: 'unknown' });
  });

  it('formats a row path back in bracket form', () => {
    expect(formatRowPath('ingredients', 4, 'unit')).toBe('ingredients[4].unit');
    expect(formatRowPath('margin_notes', 0, null)).toBe('margin_notes[0]');
  });
});
