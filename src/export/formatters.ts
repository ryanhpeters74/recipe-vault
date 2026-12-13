import type { Ingredient, Recipe, Step } from '@/db/types';
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  ExportFileSchema,
  type ExportFile,
  type ExportScan,
} from '@/schemas/exportFormat';

/**
 * Pure export formatters (no I/O; tested). Scan data is passed in already loaded:
 * originals as base64 for JSON, display images as data: URIs for Markdown and HTML.
 */

export interface OriginalScan {
  fileName: string;
  mimeType: string;
  base64: string;
}

/** imageId → loaded scan. Absent map = scans not included. */
export type OriginalScans = ReadonlyMap<number, OriginalScan>;
export type ScanDataUris = ReadonlyMap<number, string>;

export function buildExportFile(
  recipes: readonly Recipe[],
  { exportedAt, originals }: { exportedAt: string; originals?: OriginalScans },
): ExportFile {
  const file: ExportFile = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt,
    includesScans: originals !== undefined,
    recipes: recipes.map((r) => ({
      uuid: r.uuid,
      title: r.title,
      sourceAttribution: r.sourceAttribution,
      servings: r.servings,
      prepTimeMinutes: r.prepTimeMinutes,
      cookTimeMinutes: r.cookTimeMinutes,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      tags: [...r.tags],
      ingredients: r.ingredients.map((i) => ({
        quantity: i.quantity,
        unit: i.unit,
        item: i.item,
        notes: i.notes,
        confidence: i.confidence,
        verified: i.verified,
      })),
      steps: r.steps.map((s) => ({ order: s.order, instruction: s.instruction, confidence: s.confidence, verified: s.verified })),
      marginNotes: [...r.marginNotes],
      uncertainSpans: r.uncertainSpans.map((u) => ({
        field: u.field,
        rawGuess: u.rawGuess,
        reason: u.reason,
        resolved: u.resolved,
      })),
      scans: r.images.map(
        (img): ExportScan => {
          let original: ExportScan['original'] = null;
          if (originals) {
            const o = originals.get(img.id);
            if (!o) throw new Error(`Scan ${img.id} of “${r.title}” was not loaded for export`);
            original = { fileName: o.fileName, mimeType: o.mimeType, base64: o.base64 };
          }
          return {
            pageIndex: img.pageIndex,
            width: img.width,
            height: img.height,
            rotation: img.rotation,
            crop: img.crop,
            original,
          };
        },
      ),
    })),
  };
  // The export must satisfy its own published schema; fail loudly rather than write a bad file.
  return ExportFileSchema.parse(file);
}

export function exportFileToJson(file: ExportFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

// ---------- shared text helpers ----------

export function ingredientText(i: Pick<Ingredient, 'quantity' | 'unit' | 'item'>): string {
  return [i.quantity, i.unit, i.item].filter((p): p is string => p !== null && /\S/.test(p)).join(' ');
}

function needsCheck(x: { confidence: string; verified: boolean }): boolean {
  return !x.verified && x.confidence !== 'high';
}

function metaParts(r: Recipe): string[] {
  return [
    r.servings ? `Serves ${r.servings}` : null,
    r.prepTimeMinutes !== null ? `Prep ${r.prepTimeMinutes} min` : null,
    r.cookTimeMinutes !== null ? `Cook ${r.cookTimeMinutes} min` : null,
  ].filter((p): p is string => p !== null);
}

/** Safe file name stem: letters, digits and dashes only. */
export function fileStem(title: string): string {
  const s = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s === '' ? 'recipe' : s;
}

// ---------- Markdown ----------

/** Escapes characters Markdown would treat as formatting, so handwriting is shown as written. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/([\\`*_{}[\]<>#|~])/g, '\\$1')
    .replace(/^(\s*)([+-])(\s)/gm, '$1\\$2$3')
    .replace(/^(\s*\d+)\.(\s)/gm, '$1\\.$2')
    .replace(/\r?\n/g, '  \n');
}

function recipeMarkdown(r: Recipe, scans: ScanDataUris | undefined): string {
  const out: string[] = [`# ${escapeMarkdown(r.title)}`, ''];
  if (r.sourceAttribution) out.push(`*${escapeMarkdown(r.sourceAttribution)}*`, '');
  const meta = metaParts(r);
  if (meta.length > 0) out.push(escapeMarkdown(meta.join(' · ')), '');
  if (r.tags.length > 0) out.push(`Tags: ${r.tags.map(escapeMarkdown).join(', ')}`, '');
  if (r.status === 'needs_review') {
    out.push('> Not fully verified: items marked (?) were not checked against the scan.', '');
  }

  out.push('## Ingredients', '');
  if (r.ingredients.length === 0) out.push('None', '');
  for (const i of r.ingredients) {
    const notes = i.notes ? `, ${escapeMarkdown(i.notes)}` : '';
    out.push(`- ${escapeMarkdown(ingredientText(i))}${notes}${needsCheck(i) ? ' (?)' : ''}`);
  }
  if (r.ingredients.length > 0) out.push('');

  out.push('## Steps', '');
  if (r.steps.length === 0) out.push('None', '');
  for (const s of r.steps) out.push(`${s.order}. ${escapeMarkdown(s.instruction)}${needsCheck(s) ? ' (?)' : ''}`);
  if (r.steps.length > 0) out.push('');

  if (r.marginNotes.length > 0) {
    out.push('## Margin notes', '');
    for (const n of r.marginNotes) out.push(`> ${escapeMarkdown(n)}`, '');
  }

  if (scans && r.images.length > 0) {
    out.push('## Original scans', '');
    for (const img of r.images) {
      const uri = scans.get(img.id);
      if (!uri) throw new Error(`Scan ${img.id} of “${r.title}” was not loaded for export`);
      out.push(`![Page ${img.pageIndex + 1}](${uri})`, '');
    }
  }
  return out.join('\n');
}

export function recipesToMarkdown(recipes: readonly Recipe[], { scans }: { scans?: ScanDataUris } = {}): string {
  return `${recipes.map((r) => recipeMarkdown(r, scans).trimEnd()).join('\n\n---\n\n')}\n`;
}

// ---------- HTML (for print / PDF) ----------

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function html(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

function mark(x: { confidence: string; verified: boolean }): string {
  return needsCheck(x) ? ' <span class="check" title="Not verified against the scan">(?)</span>' : '';
}

function stepHtml(s: Step): string {
  return `<li value="${s.order}">${html(s.instruction)}${mark(s)}</li>`;
}

function recipeHtml(r: Recipe, scans: ScanDataUris | undefined): string {
  const parts: string[] = [`<section class="recipe">`, `<h1>${html(r.title)}</h1>`];
  if (r.sourceAttribution) parts.push(`<p class="byline">${html(r.sourceAttribution)}</p>`);
  const meta = metaParts(r);
  if (meta.length > 0) parts.push(`<p class="meta">${html(meta.join(' · '))}</p>`);
  if (r.tags.length > 0) parts.push(`<p class="tags">${r.tags.map((t) => `<span>${html(t)}</span>`).join(' ')}</p>`);
  if (r.status === 'needs_review') {
    parts.push('<p class="review">Not fully verified: items marked (?) were not checked against the scan.</p>');
  }
  parts.push('<h2>Ingredients</h2>');
  parts.push(
    r.ingredients.length === 0
      ? '<p>None</p>'
      : `<ul>${r.ingredients
          .map((i) => `<li>${html(ingredientText(i))}${i.notes ? `<span class="notes">, ${html(i.notes)}</span>` : ''}${mark(i)}</li>`)
          .join('')}</ul>`,
  );
  parts.push('<h2>Steps</h2>');
  parts.push(r.steps.length === 0 ? '<p>None</p>' : `<ol>${r.steps.map(stepHtml).join('')}</ol>`);
  if (r.marginNotes.length > 0) {
    parts.push('<h2>Margin notes</h2>');
    parts.push(r.marginNotes.map((n) => `<blockquote>${html(n)}</blockquote>`).join(''));
  }
  if (scans && r.images.length > 0) {
    parts.push('<h2>Original scans</h2>');
    for (const img of r.images) {
      const uri = scans.get(img.id);
      if (!uri) throw new Error(`Scan ${img.id} of “${r.title}” was not loaded for export`);
      parts.push(`<figure><img src="${escapeHtml(uri)}" alt="Page ${img.pageIndex + 1}"><figcaption>Page ${img.pageIndex + 1}</figcaption></figure>`);
    }
  }
  parts.push('</section>');
  return parts.join('\n');
}

const CSS = `
  @page { margin: 18mm 16mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #1B2347; font-size: 12pt; line-height: 1.45; }
  .recipe + .recipe { page-break-before: always; }
  h1 { font-size: 22pt; margin: 0 0 4pt; color: #1B2347; }
  h2 { font-size: 13pt; margin: 14pt 0 4pt; color: #4A2C7A; border-bottom: 1px solid #D9DCEB; padding-bottom: 2pt; }
  .byline { font-style: italic; margin: 0; }
  .meta { color: #4A4F66; margin: 4pt 0; }
  .tags span { display: inline-block; border: 1px solid #B9A6DA; color: #4A2C7A; border-radius: 8pt; padding: 0 6pt; font-size: 9pt; }
  .review { background: #FFF4DB; padding: 6pt 8pt; border-radius: 4pt; font-size: 10pt; }
  .check { color: #A33A2B; font-size: 9pt; }
  .notes { color: #4A4F66; }
  li { margin-bottom: 3pt; }
  blockquote { font-style: italic; margin: 4pt 0 4pt 12pt; }
  figure { margin: 10pt 0; page-break-inside: avoid; }
  figure img { max-width: 100%; max-height: 230mm; }
  figcaption { font-size: 9pt; color: #4A4F66; }
`;

export function recipesToHtml(
  recipes: readonly Recipe[],
  { scans, documentTitle }: { scans?: ScanDataUris; documentTitle: string },
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(documentTitle)}</title>
<style>${CSS}</style>
</head>
<body>
${recipes.map((r) => recipeHtml(r, scans)).join('\n')}
</body>
</html>
`;
}
