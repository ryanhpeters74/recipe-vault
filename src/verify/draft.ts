import type { Confidence } from '@/schemas/extraction';
import { RecipeInputSchema, type RecipeInput, type RecipeStatus } from '@/schemas/recipe';
import { formatRowPath, parseFieldPath, type ListName, type TopField } from './fieldPath';

/**
 * Editable state of the review screen. Pure: every change goes through draftReducer, and
 * toRecipeInput is the only way out, so what gets saved is deterministic and validated.
 *
 * Text inputs hold strings; at save, an exactly-empty optional field becomes null.
 * Uncertain spans are attached to rows by key, so they follow a row when it moves.
 */

export interface DraftIngredient {
  key: string;
  quantity: string;
  unit: string;
  item: string;
  notes: string;
  confidence: Confidence;
  verified: boolean;
}

export interface DraftStep {
  key: string;
  instruction: string;
  confidence: Confidence;
  verified: boolean;
}

export interface DraftNote {
  key: string;
  text: string;
}

export type SpanTarget =
  | { kind: 'top'; field: TopField }
  | { kind: 'row'; list: ListName; rowKey: string; prop: string | null }
  /** The row it pointed at was deleted. */
  | { kind: 'detached' }
  /** The path could not be matched to a field. */
  | { kind: 'unmapped' };

export interface DraftSpan {
  key: string;
  /** The path as the model (or a previous save) wrote it. */
  field: string;
  target: SpanTarget;
  rawGuess: string;
  reason: string;
  resolved: boolean;
}

export type TopDraftField = 'title' | 'sourceAttribution' | 'servings' | 'prepTime' | 'cookTime';

export interface RecipeDraft {
  title: string;
  sourceAttribution: string;
  servings: string;
  prepTime: string;
  cookTime: string;
  ingredients: DraftIngredient[];
  steps: DraftStep[];
  marginNotes: DraftNote[];
  spans: DraftSpan[];
  tags: string[];
  /** Counter for new row keys. */
  nextKey: number;
}

export const TOP_FIELD_OF: Readonly<Record<TopDraftField, TopField>> = {
  title: 'title',
  sourceAttribution: 'source_attribution',
  servings: 'servings',
  prepTime: 'prep_time_minutes',
  cookTime: 'cook_time_minutes',
};

type RowList = 'ingredients' | 'steps' | 'marginNotes';

const LIST_NAME: Readonly<Record<RowList, ListName>> = {
  ingredients: 'ingredients',
  steps: 'steps',
  marginNotes: 'margin_notes',
};

export type DraftAction =
  | { type: 'setTop'; field: TopDraftField; value: string }
  | { type: 'updateIngredient'; key: string; patch: Partial<Pick<DraftIngredient, 'quantity' | 'unit' | 'item' | 'notes'>> }
  | { type: 'updateStep'; key: string; instruction: string }
  | { type: 'updateNote'; key: string; text: string }
  | { type: 'addRow'; list: RowList }
  | { type: 'removeRow'; list: RowList; key: string }
  | { type: 'moveRow'; list: RowList; key: string; delta: -1 | 1 }
  | { type: 'setVerified'; list: 'ingredients' | 'steps'; key: string; verified: boolean }
  | { type: 'setSpanResolved'; key: string; resolved: boolean }
  | { type: 'setTags'; tags: string[] };

const str = (v: string | null): string => v ?? '';
const minutesToText = (v: number | null): string => (v === null ? '' : String(v));

export function emptyDraft(): RecipeDraft {
  return draftFromInput({
    title: '',
    sourceAttribution: null,
    servings: null,
    prepTimeMinutes: null,
    cookTimeMinutes: null,
    status: 'needs_review',
    ingredients: [],
    steps: [],
    marginNotes: [],
    uncertainSpans: [],
    tags: [],
  });
}

export function draftFromInput(input: RecipeInput): RecipeDraft {
  const ingredients = input.ingredients.map((i, n) => ({
    key: `i${n}`,
    quantity: str(i.quantity),
    unit: str(i.unit),
    item: i.item,
    notes: str(i.notes),
    confidence: i.confidence,
    verified: i.verified,
  }));
  const steps = input.steps.map((s, n) => ({
    key: `s${n}`,
    instruction: s.instruction,
    confidence: s.confidence,
    verified: s.verified,
  }));
  const marginNotes = input.marginNotes.map((text, n) => ({ key: `n${n}`, text }));
  const rowsByList: Record<ListName, readonly { key: string }[]> = {
    ingredients,
    steps,
    margin_notes: marginNotes,
  };

  const spans: DraftSpan[] = input.uncertainSpans.map((u, n) => {
    const parsed = parseFieldPath(u.field);
    let target: SpanTarget = { kind: 'unmapped' };
    if (parsed.kind === 'top') {
      target = { kind: 'top', field: parsed.field };
    } else if (parsed.kind === 'row') {
      const row = rowsByList[parsed.list][parsed.index];
      if (row) target = { kind: 'row', list: parsed.list, rowKey: row.key, prop: parsed.prop };
    }
    return { key: `u${n}`, field: u.field, target, rawGuess: u.rawGuess, reason: u.reason, resolved: u.resolved };
  });

  return {
    title: input.title,
    sourceAttribution: str(input.sourceAttribution),
    servings: str(input.servings),
    prepTime: minutesToText(input.prepTimeMinutes),
    cookTime: minutesToText(input.cookTimeMinutes),
    ingredients,
    steps,
    marginNotes,
    spans,
    tags: [...input.tags],
    nextKey: 0,
  };
}

function moveByKey<T extends { key: string }>(rows: T[], key: string, delta: -1 | 1): T[] {
  const i = rows.findIndex((r) => r.key === key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= rows.length) return rows;
  const out = [...rows];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

function updateByKey<T extends { key: string }>(rows: T[], key: string, f: (row: T) => T): T[] {
  return rows.map((r) => (r.key === key ? f(r) : r));
}

export function draftReducer(d: RecipeDraft, a: DraftAction): RecipeDraft {
  switch (a.type) {
    case 'setTop':
      return { ...d, [a.field]: a.value };
    case 'updateIngredient':
      return { ...d, ingredients: updateByKey(d.ingredients, a.key, (r) => ({ ...r, ...a.patch })) };
    case 'updateStep':
      return { ...d, steps: updateByKey(d.steps, a.key, (r) => ({ ...r, instruction: a.instruction })) };
    case 'updateNote':
      return { ...d, marginNotes: updateByKey(d.marginNotes, a.key, (r) => ({ ...r, text: a.text })) };
    case 'addRow': {
      const key = `new${d.nextKey}`;
      const next = { ...d, nextKey: d.nextKey + 1 };
      // Rows typed by the user are their own verification.
      if (a.list === 'ingredients') {
        return {
          ...next,
          ingredients: [
            ...d.ingredients,
            { key, quantity: '', unit: '', item: '', notes: '', confidence: 'high', verified: true },
          ],
        };
      }
      if (a.list === 'steps') {
        return { ...next, steps: [...d.steps, { key, instruction: '', confidence: 'high', verified: true }] };
      }
      return { ...next, marginNotes: [...d.marginNotes, { key, text: '' }] };
    }
    case 'removeRow': {
      const listName = LIST_NAME[a.list];
      const spans = d.spans.map((s) =>
        s.target.kind === 'row' && s.target.list === listName && s.target.rowKey === a.key
          ? { ...s, target: { kind: 'detached' } as const }
          : s,
      );
      const rows = (d[a.list] as { key: string }[]).filter((r) => r.key !== a.key);
      return { ...d, [a.list]: rows, spans };
    }
    case 'moveRow':
      return { ...d, [a.list]: moveByKey(d[a.list] as { key: string }[], a.key, a.delta) };
    case 'setVerified':
      if (a.list === 'ingredients') {
        return { ...d, ingredients: updateByKey(d.ingredients, a.key, (r) => ({ ...r, verified: a.verified })) };
      }
      return { ...d, steps: updateByKey(d.steps, a.key, (r) => ({ ...r, verified: a.verified })) };
    case 'setSpanResolved':
      return { ...d, spans: updateByKey(d.spans, a.key, (s) => ({ ...s, resolved: a.resolved })) };
    case 'setTags':
      return { ...d, tags: [...a.tags] };
  }
}

// ───────────── highlighting ─────────────

export type FlagLevel = 'medium' | 'low' | null;

/** A row needs attention until the user verifies it, unless the model was highly confident. */
export function rowFlag(row: { confidence: Confidence; verified: boolean }): FlagLevel {
  if (row.verified || row.confidence === 'high') return null;
  return row.confidence;
}

export function openSpansForTop(d: RecipeDraft, field: TopDraftField): DraftSpan[] {
  const top = TOP_FIELD_OF[field];
  return d.spans.filter((s) => !s.resolved && s.target.kind === 'top' && s.target.field === top);
}

export function openSpansForRow(d: RecipeDraft, list: RowList, rowKey: string): DraftSpan[] {
  const listName = LIST_NAME[list];
  return d.spans.filter(
    (s) => !s.resolved && s.target.kind === 'row' && s.target.list === listName && s.target.rowKey === rowKey,
  );
}

export interface ReviewSummary {
  flaggedRows: number;
  openSpans: number;
}

export function reviewSummary(d: RecipeDraft): ReviewSummary {
  const flaggedRows =
    d.ingredients.filter((r) => rowFlag(r) !== null).length + d.steps.filter((r) => rowFlag(r) !== null).length;
  return { flaggedRows, openSpans: d.spans.filter((s) => !s.resolved).length };
}

export function computeStatus(d: RecipeDraft): RecipeStatus {
  const s = reviewSummary(d);
  return s.flaggedRows === 0 && s.openSpans === 0 ? 'verified' : 'needs_review';
}

// ───────────── save ─────────────

export type DraftErrors = Record<string, string>;

export const errorKey = {
  top: (field: TopDraftField) => field,
  ingredient: (key: string, prop: string) => `ingredients:${key}:${prop}`,
  step: (key: string) => `steps:${key}:instruction`,
  note: (key: string) => `marginNotes:${key}`,
  tags: () => 'tags',
  form: () => 'form',
} as const;

function parseMinutes(text: string): { ok: true; value: number | null } | { ok: false } {
  const t = text.trim();
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,6}$/.test(t)) return { ok: false };
  return { ok: true, value: Number(t) };
}

const nullIfEmpty = (v: string): string | null => (v === '' ? null : v);

function spanPath(d: RecipeDraft, s: DraftSpan): string {
  if (s.target.kind !== 'row') return s.field;
  const { list, rowKey, prop } = s.target;
  const rows: readonly { key: string }[] =
    list === 'ingredients' ? d.ingredients : list === 'steps' ? d.steps : d.marginNotes;
  const index = rows.findIndex((r) => r.key === rowKey);
  return index < 0 ? s.field : formatRowPath(list, index, prop);
}

export type ToInputResult = { ok: true; input: RecipeInput } | { ok: false; errors: DraftErrors };

export function toRecipeInput(d: RecipeDraft): ToInputResult {
  const errors: DraftErrors = {};

  const prep = parseMinutes(d.prepTime);
  const cook = parseMinutes(d.cookTime);
  if (!prep.ok) errors[errorKey.top('prepTime')] = 'Enter whole minutes, e.g. 20';
  if (!cook.ok) errors[errorKey.top('cookTime')] = 'Enter whole minutes, e.g. 45';
  d.marginNotes.forEach((n) => {
    if (!/\S/.test(n.text)) errors[errorKey.note(n.key)] = 'Empty note: type it or remove it';
  });

  const input: RecipeInput = {
    title: d.title,
    sourceAttribution: nullIfEmpty(d.sourceAttribution),
    servings: nullIfEmpty(d.servings),
    prepTimeMinutes: prep.ok ? prep.value : null,
    cookTimeMinutes: cook.ok ? cook.value : null,
    status: computeStatus(d),
    ingredients: d.ingredients.map((i) => ({
      quantity: nullIfEmpty(i.quantity),
      unit: nullIfEmpty(i.unit),
      item: i.item,
      notes: nullIfEmpty(i.notes),
      confidence: i.confidence,
      verified: i.verified,
    })),
    steps: d.steps.map((s) => ({ instruction: s.instruction, confidence: s.confidence, verified: s.verified })),
    marginNotes: d.marginNotes.map((n) => n.text),
    uncertainSpans: d.spans.map((s) => ({
      field: spanPath(d, s),
      rawGuess: s.rawGuess,
      reason: s.reason,
      resolved: s.resolved,
    })),
    tags: [...d.tags],
  };

  const parsed = RecipeInputSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [head, index, prop] = issue.path;
      let key: string = errorKey.form();
      if (head === 'title') key = errorKey.top('title');
      else if (head === 'tags') key = errorKey.tags();
      else if (head === 'ingredients' && typeof index === 'number') {
        const row = d.ingredients[index];
        if (row) key = errorKey.ingredient(row.key, typeof prop === 'string' ? prop : 'item');
      } else if (head === 'steps' && typeof index === 'number') {
        const row = d.steps[index];
        if (row) key = errorKey.step(row.key);
      }
      errors[key] ??= issue.message === 'must not be blank' ? 'Required' : issue.message;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, input };
}
