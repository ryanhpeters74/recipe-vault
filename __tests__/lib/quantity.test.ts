import {
  formatAmount,
  multiplierLabel,
  parseAmount,
  scaleIngredientQuantity,
  scaleLeadingAmount,
  scaleServings,
} from '@/lib/quantity';

describe('parseAmount', () => {
  it.each([
    ['2', 2, 'integer'],
    ['1.5', 1.5, 'decimal'],
    ['1,5', 1.5, 'decimal'],
    ['1/2', 0.5, 'fraction'],
    ['1 1/2', 1.5, 'fraction'],
    ['1-1/2', 1.5, 'fraction'],
    ['3 / 4', 0.75, 'fraction'],
    ['½', 0.5, 'unicode'],
    ['1½', 1.5, 'unicode'],
    ['2 ¾', 2.75, 'unicode'],
  ])('parses %s', (text, value, style) => {
    const a = parseAmount(text);
    expect(a?.value).toBeCloseTo(value);
    expect(a?.style).toBe(style);
  });

  it.each(['', 'a pinch', '1/0', 'two', '1 1/0'])('rejects %p', (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe('formatAmount', () => {
  it('snaps to common kitchen fractions', () => {
    expect(formatAmount(0.5, 'fraction')).toBe('1/2');
    expect(formatAmount(1.5, 'fraction')).toBe('1 1/2');
    expect(formatAmount(1 / 3, 'fraction')).toBe('1/3');
    expect(formatAmount(2 / 3 * 2, 'fraction')).toBe('1 1/3');
    expect(formatAmount(0.375, 'fraction')).toBe('3/8');
    expect(formatAmount(3, 'fraction')).toBe('3');
  });

  it('keeps unicode style when the source used it', () => {
    expect(formatAmount(0.25, 'unicode')).toBe('¼');
    expect(formatAmount(2.5, 'unicode')).toBe('2½');
  });

  it('keeps decimal style and separator', () => {
    expect(formatAmount(3, 'decimal')).toBe('3');
    expect(formatAmount(0.75, 'decimal', ',')).toBe('0,75');
    expect(formatAmount(1 / 3, 'decimal')).toBe('0.33');
  });

  it('falls back to a decimal when no fraction is close', () => {
    expect(formatAmount(0.2, 'fraction')).toBe('0.2');
  });
});

describe('scaleLeadingAmount', () => {
  it.each([
    ['2', 2, '4'],
    ['3', 0.5, '1 1/2'],
    ['1 1/2', 2, '3'],
    ['1 1/2', 0.5, '3/4'],
    ['1-1/2', 3, '4 1/2'],
    ['½', 3, '1½'],
    ['1½', 0.5, '¾'],
    ['1.5', 2, '3'],
    ['0,5', 3, '1,5'],
    ['2-3', 2, '4-6'],
    ['2 – 3', 0.5, '1 – 1 1/2'],
    ['1/2 to 1', 2, '1 to 2'],
    ['2 (8 oz)', 2, '4 (8 oz)'],
    ['1 heaping', 3, '3 heaping'],
  ])('%p × %p = %p', (text, factor, expected) => {
    expect(scaleLeadingAmount(text, factor)).toEqual({ text: expected, scaled: true });
  });

  it.each(['a pinch', 'to taste', 'some', ''])('leaves %p untouched and says so', (text) => {
    expect(scaleLeadingAmount(text, 2)).toEqual({ text, scaled: false });
  });

  it('is the identity at 1×', () => {
    expect(scaleLeadingAmount('a pinch', 1)).toEqual({ text: 'a pinch', scaled: true });
    expect(scaleLeadingAmount('1 1/2', 1)).toEqual({ text: '1 1/2', scaled: true });
  });
});

describe('scaleServings', () => {
  it('scales the first amount anywhere in the line', () => {
    expect(scaleServings('Serves 4-6', 2).text).toBe('Serves 8-12');
    expect(scaleServings('2 dozen', 0.5).text).toBe('1 dozen');
    expect(scaleServings('makes 1 loaf', 3).text).toBe('makes 3 loaf');
  });

  it('reports lines without a number', () => {
    expect(scaleServings('a crowd', 2)).toEqual({ text: 'a crowd', scaled: false });
  });
});

it('labels multipliers', () => {
  expect([0.5, 1, 2, 3].map(multiplierLabel)).toEqual(['½×', '1×', '2×', '3×']);
});

describe('scaleIngredientQuantity', () => {
  it('scales, flags unscalable text, and leaves missing quantities alone', () => {
    expect(scaleIngredientQuantity('1 1/2', 2)).toEqual({ text: '3', unscalable: false });
    expect(scaleIngredientQuantity('a pinch', 2)).toEqual({ text: 'a pinch', unscalable: true });
    expect(scaleIngredientQuantity('a pinch', 1)).toEqual({ text: 'a pinch', unscalable: false });
    expect(scaleIngredientQuantity(null, 3)).toEqual({ text: null, unscalable: false });
  });
});
