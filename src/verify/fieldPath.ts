/**
 * Parses the `field` of an uncertain span (e.g. "ingredients[2].quantity") so the review
 * screen can highlight the right input. Anything not understood is 'unknown': it is
 * still listed for the user, never dropped.
 */

export type TopField = 'title' | 'source_attribution' | 'servings' | 'prep_time_minutes' | 'cook_time_minutes';
export type ListName = 'ingredients' | 'steps' | 'margin_notes';

export type ParsedFieldPath =
  | { kind: 'top'; field: TopField }
  | { kind: 'row'; list: ListName; index: number; prop: string | null }
  | { kind: 'unknown' };

const TOP_FIELDS: readonly TopField[] = [
  'title',
  'source_attribution',
  'servings',
  'prep_time_minutes',
  'cook_time_minutes',
];

const ROW_PROPS: Readonly<Record<ListName, readonly string[]>> = {
  ingredients: ['quantity', 'unit', 'item', 'notes'],
  steps: ['instruction'],
  margin_notes: [],
};

/** Accepts "list[2].prop", "list[2]", "list.2.prop" and "list.2". Indices are 0-based. */
const ROW_PATH = /^(ingredients|steps|margin_notes)(?:\[(\d+)\]|\.(\d+))(?:\.([a-z_]+))?$/;

export function parseFieldPath(raw: string): ParsedFieldPath {
  const path = raw.trim();
  if ((TOP_FIELDS as readonly string[]).includes(path)) return { kind: 'top', field: path as TopField };

  const m = ROW_PATH.exec(path);
  if (!m) return { kind: 'unknown' };
  const list = m[1] as ListName;
  const index = Number(m[2] ?? m[3]);
  const prop = m[4] ?? null;
  if (prop !== null && !ROW_PROPS[list].includes(prop)) return { kind: 'unknown' };
  return { kind: 'row', list, index, prop };
}

export function formatRowPath(list: ListName, index: number, prop: string | null): string {
  return `${list}[${index}]${prop ? `.${prop}` : ''}`;
}
