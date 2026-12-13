import type { Recipe } from '@/db/types';
import {
  buildExportFile,
  escapeHtml,
  escapeMarkdown,
  exportFileToJson,
  fileStem,
  recipesToHtml,
  recipesToMarkdown,
} from '@/export/formatters';
import { ExportFileSchema } from '@/schemas/exportFormat';

function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: 7,
    uuid: 'b7f0c2de-0000-4000-8000-000000000007',
    title: "Grandma's <Best> Apple Cake",
    sourceAttribution: 'Rose M., 1962',
    status: 'needs_review',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    servings: '8',
    prepTimeMinutes: 20,
    cookTimeMinutes: null,
    ingredients: [
      { id: 1, position: 0, quantity: '2', unit: 'cups', item: 'flour', notes: 'sifted', confidence: 'high', verified: false },
      { id: 2, position: 1, quantity: null, unit: null, item: '*secret* spice', notes: null, confidence: 'low', verified: false },
      { id: 3, position: 2, quantity: '1/2', unit: 'tsp', item: 'salt', notes: null, confidence: 'low', verified: true },
    ],
    steps: [
      { id: 1, order: 1, instruction: 'Cream butter & sugar.', confidence: 'high', verified: true },
      { id: 2, order: 2, instruction: '1. Bake at 350°F\n# until done', confidence: 'medium', verified: false },
    ],
    marginNotes: ['Better with Granny Smiths'],
    uncertainSpans: [{ id: 1, position: 0, field: 'ingredients[1].item', rawGuess: 'spice', reason: 'faded', resolved: false }],
    tags: ['Dessert'],
    images: [
      {
        id: 41,
        pageIndex: 0,
        originalPath: 'scans/d/p-original.heic',
        processedPath: 'scans/d/p-processed-1.jpg',
        width: 1500,
        height: 2000,
        rotation: 90,
        crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('buildExportFile', () => {
  it('produces a versioned file that passes its own schema, without scans', () => {
    const file = buildExportFile([recipe()], { exportedAt: '2026-12-13T09:00:00.000Z' });
    expect(file).toMatchObject({ format: 'hubertech-recipevault', version: 1, includesScans: false });
    const r = file.recipes[0]!;
    expect(r.ingredients).toHaveLength(3);
    expect(r.uncertainSpans[0]).toEqual({ field: 'ingredients[1].item', rawGuess: 'spice', reason: 'faded', resolved: false });
    expect(r.scans[0]).toEqual({
      pageIndex: 0,
      width: 1500,
      height: 2000,
      rotation: 90,
      crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      original: null,
    });
    // Round-trips through JSON text.
    expect(ExportFileSchema.parse(JSON.parse(exportFileToJson(file)))).toEqual(file);
  });

  it('embeds originals when included', () => {
    const originals = new Map([[41, { fileName: 'p-original.heic', mimeType: 'image/heic', base64: 'AAAA' }]]);
    const file = buildExportFile([recipe()], { exportedAt: '2026-12-13T09:00:00.000Z', originals });
    expect(file.includesScans).toBe(true);
    expect(file.recipes[0]!.scans[0]!.original).toEqual({ fileName: 'p-original.heic', mimeType: 'image/heic', base64: 'AAAA' });
  });

  it('fails loudly if a scan was not loaded, rather than exporting it silently without', () => {
    expect(() => buildExportFile([recipe()], { exportedAt: '2026-12-13T09:00:00.000Z', originals: new Map() })).toThrow(
      /not loaded/,
    );
  });

  it('has no field that could carry a secret', () => {
    const keys: string[] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          keys.push(k);
          walk(x);
        }
      }
    };
    walk(JSON.parse(exportFileToJson(buildExportFile([recipe()], { exportedAt: '2026-12-13T09:00:00.000Z' }))));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect(k).not.toMatch(/key|token|secret|password|auth/i);
  });
});

describe('Markdown', () => {
  it('renders every section and marks unverified low-confidence items', () => {
    const md = recipesToMarkdown([recipe()]);
    expect(md).toContain("# Grandma's \\<Best\\> Apple Cake");
    expect(md).toContain('*Rose M., 1962*');
    expect(md).toContain('Serves 8 · Prep 20 min');
    expect(md).toContain('- 2 cups flour, sifted\n');
    expect(md).toContain('- \\*secret\\* spice (?)');
    expect(md).toContain('- 1/2 tsp salt\n'); // verified: no mark
    expect(md).toContain('2. 1\\. Bake at 350°F  \n\\# until done (?)');
    expect(md).toContain('> Better with Granny Smiths');
    expect(md).toContain('Not fully verified');
    expect(md).not.toContain('Original scans');
  });

  it('embeds scans as data URIs when included', () => {
    const md = recipesToMarkdown([recipe()], { scans: new Map([[41, 'data:image/jpeg;base64,AAAA']]) });
    expect(md).toContain('![Page 1](data:image/jpeg;base64,AAAA)');
  });

  it('separates multiple recipes', () => {
    const md = recipesToMarkdown([recipe(), recipe({ id: 8, title: 'Biscuits', status: 'verified' })]);
    expect(md.split('\n---\n')).toHaveLength(2);
  });

  it('escapes formatting characters', () => {
    expect(escapeMarkdown('- not a list')).toBe('\\- not a list');
    expect(escapeMarkdown('a_b *c* [d]')).toBe('a\\_b \\*c\\* \\[d\\]');
  });
});

describe('HTML', () => {
  it('escapes all recipe text', () => {
    const html = recipesToHtml([recipe()], { documentTitle: 'Cake <1>' });
    expect(html).toContain('<title>Cake &lt;1&gt;</title>');
    expect(html).toContain('Grandma&#39;s &lt;Best&gt; Apple Cake');
    expect(html).toContain('Cream butter &amp; sugar.');
    expect(html).toContain('<li value="2">1. Bake at 350°F<br># until done');
    expect(html).not.toContain('<Best>');
  });

  it('includes figures only when scans are included', () => {
    expect(recipesToHtml([recipe()], { documentTitle: 'x' })).not.toContain('<figure>');
    const withScans = recipesToHtml([recipe()], { documentTitle: 'x', scans: new Map([[41, 'data:image/jpeg;base64,AAAA']]) });
    expect(withScans).toContain('<img src="data:image/jpeg;base64,AAAA" alt="Page 1">');
  });

  it('escapeHtml covers quotes', () => {
    expect(escapeHtml(`"'<>&`)).toBe('&quot;&#39;&lt;&gt;&amp;');
  });
});

describe('fileStem', () => {
  it.each([
    ["Grandma's Apple Cake", 'grandma-s-apple-cake'],
    ['Crème Brûlée', 'creme-brulee'],
    ['???', 'recipe'],
  ])('%p → %p', (title, stem) => {
    expect(fileStem(title)).toBe(stem);
  });
});
