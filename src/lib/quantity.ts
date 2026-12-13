/**
 * Serving-size scaling for quantities exactly as people write them on recipe cards:
 * "2", "1.5", "1,5", "1/2", "1 1/2", "1-1/2", "½", "1½", "2-3", "1/2 to 1".
 * Only the leading amount is scaled; whatever follows ("heaping", "(8 oz)") is kept.
 * Text without a leading amount ("a pinch", "to taste") is returned unchanged and reported
 * as not scaled, so the UI can say so instead of pretending.
 */

export const MULTIPLIERS = [0.5, 1, 2, 3] as const;
export type Multiplier = (typeof MULTIPLIERS)[number];

export function multiplierLabel(m: number): string {
  return m === 0.5 ? '½×' : `${m}×`;
}

const UNICODE_FRACTIONS: Readonly<Record<string, number>> = {
  '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4,
  '⅓': 1 / 3, '⅔': 2 / 3,
  '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6,
  '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const UNI = '[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]';

/** Fraction glyphs we output, by "n/d". */
const GLYPH: Readonly<Record<string, string>> = {
  '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾',
  '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞',
};

type Style = 'integer' | 'fraction' | 'unicode' | 'decimal';

export interface Amount {
  value: number;
  style: Style;
  /** Decimal separator used in the source, for decimals. */
  decimalSep: '.' | ',';
}

const AMOUNT_SRC =
  `(?:\\d+(?:\\s+|-)\\d+\\s*/\\s*\\d+` + // 1 1/2, 1-1/2
  `|\\d+\\s*${UNI}` + // 1½, 1 ½
  `|\\d+\\s*/\\s*\\d+` + // 1/2
  `|${UNI}` + // ½
  `|\\d+(?:[.,]\\d+)?)`; // 2, 1.5, 1,5
const RANGE_SEP_SRC = `\\s*(?:-|–|—|\\s+to\\s+)\\s*`;
const LEADING = new RegExp(`^\\s*(${AMOUNT_SRC})(?:(${RANGE_SEP_SRC})(${AMOUNT_SRC}))?`, 'u');

export function parseAmount(text: string): Amount | null {
  const s = text.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)(?:\s+|-)(\d+)\s*\/\s*(\d+)$/.exec(s))) {
    const d = Number(m[3]);
    if (d === 0) return null;
    return { value: Number(m[1]) + Number(m[2]) / d, style: 'fraction', decimalSep: '.' };
  }
  if ((m = new RegExp(`^(\\d+)\\s*(${UNI})$`, 'u').exec(s))) {
    return { value: Number(m[1]) + UNICODE_FRACTIONS[m[2]!]!, style: 'unicode', decimalSep: '.' };
  }
  if ((m = /^(\d+)\s*\/\s*(\d+)$/.exec(s))) {
    const d = Number(m[2]);
    if (d === 0) return null;
    return { value: Number(m[1]) / d, style: 'fraction', decimalSep: '.' };
  }
  if (s.length === 1 && UNICODE_FRACTIONS[s] !== undefined) {
    return { value: UNICODE_FRACTIONS[s]!, style: 'unicode', decimalSep: '.' };
  }
  if ((m = /^(\d+)(?:([.,])(\d+))?$/.exec(s))) {
    if (m[2] === undefined) return { value: Number(m[1]), style: 'integer', decimalSep: '.' };
    return { value: Number(`${m[1]}.${m[3]}`), style: 'decimal', decimalSep: m[2] as '.' | ',' };
  }
  return null;
}

function formatDecimal(v: number, sep: '.' | ','): string {
  const s = String(Math.round(v * 100) / 100);
  return sep === ',' ? s.replace('.', ',') : s;
}

/** Formats in the same style the source used; fractions snap to halves, thirds, quarters, eighths. */
export function formatAmount(value: number, style: Style, decimalSep: '.' | ',' = '.'): string {
  if (style === 'decimal') return formatDecimal(value, decimalSep);
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  if (frac < 0.01) return String(whole);
  if (frac > 0.99) return String(whole + 1);
  for (const d of [2, 3, 4, 8]) {
    const n = Math.round(frac * d);
    if (n > 0 && n < d && Math.abs(frac - n / d) < 0.01) {
      const key = `${n}/${d}`;
      if (style === 'unicode' && GLYPH[key]) return whole === 0 ? GLYPH[key]! : `${whole}${GLYPH[key]}`;
      return whole === 0 ? key : `${whole} ${key}`;
    }
  }
  return formatDecimal(value, decimalSep);
}

export interface ScaledText {
  text: string;
  /** False when the text has no leading amount to scale. */
  scaled: boolean;
}

/** Scales the amount (or range) at the start of `text`; the rest is kept verbatim. */
export function scaleLeadingAmount(text: string, factor: number): ScaledText {
  if (factor === 1) return { text, scaled: true };
  const m = LEADING.exec(text);
  if (!m) return { text, scaled: false };
  const a = parseAmount(m[1]!);
  if (!a) return { text, scaled: false };
  const lead = text.slice(0, text.length - text.trimStart().length);
  let out = formatAmount(a.value * factor, a.style === 'integer' && !Number.isInteger(a.value * factor) ? 'fraction' : a.style, a.decimalSep);
  if (m[3] !== undefined) {
    const b = parseAmount(m[3]);
    if (!b) return { text, scaled: false };
    const bStyle = b.style === 'integer' && !Number.isInteger(b.value * factor) ? 'fraction' : b.style;
    out += m[2]! + formatAmount(b.value * factor, bStyle, b.decimalSep);
  }
  return { text: lead + out + text.slice(m[0].length), scaled: true };
}

/** Scales the first amount anywhere in a servings line ("Serves 4-6" → "Serves 8-12"). */
export function scaleServings(text: string, factor: number): ScaledText {
  if (factor === 1) return { text, scaled: true };
  const at = text.search(new RegExp(`\\d|${UNI}`, 'u'));
  if (at < 0) return { text, scaled: false };
  const r = scaleLeadingAmount(text.slice(at), factor);
  return r.scaled ? { text: text.slice(0, at) + r.text, scaled: true } : { text, scaled: false };
}

export interface ScaledQuantity {
  text: string | null;
  /** True when a quantity is written but could not be scaled (e.g. "a pinch" at 2×). */
  unscalable: boolean;
}

/** An ingredient's quantity at the chosen multiplier. Missing quantities stay missing. */
export function scaleIngredientQuantity(quantity: string | null, factor: number): ScaledQuantity {
  if (quantity === null || !/\S/.test(quantity)) return { text: quantity, unscalable: false };
  const r = scaleLeadingAmount(quantity, factor);
  return { text: r.text, unscalable: !r.scaled };
}
