import {
  captureReducer,
  CaptureSessionError,
  currentExtraction,
  pagesKey,
  createSession,
  isProcessedCurrent,
  MAX_PAGES,
  pagesNeedingProcessing,
  type CapturePage,
  type CaptureSession,
} from '@/capture/session';

const page = (id: string, overrides: Partial<CapturePage> = {}): CapturePage => ({
  id,
  originalPath: `scans/d/${id}-original.jpg`,
  previewPath: `scans/d/${id}-preview.jpg`,
  previewWidth: 1200,
  previewHeight: 1600,
  rotation: 0,
  crop: null,
  processed: null,
  ...overrides,
});

const ids = (s: CaptureSession) => s.pages.map((p) => p.id);

describe('captureReducer', () => {
  const base = captureReducer(createSession('d'), { type: 'add', pages: [page('a'), page('b'), page('c')] });

  it('adds pages in order', () => {
    expect(ids(base)).toEqual(['a', 'b', 'c']);
  });

  it('refuses to exceed the page limit instead of dropping pages', () => {
    const many = Array.from({ length: MAX_PAGES }, (_, i) => page(`p${i}`));
    const full = captureReducer(createSession('d'), { type: 'add', pages: many });
    expect(() => captureReducer(full, { type: 'add', pages: [page('extra')] })).toThrow(CaptureSessionError);
  });

  it('moves pages and ignores moves past either end', () => {
    expect(ids(captureReducer(base, { type: 'move', id: 'c', delta: -1 }))).toEqual(['a', 'c', 'b']);
    expect(ids(captureReducer(base, { type: 'move', id: 'a', delta: 1 }))).toEqual(['b', 'a', 'c']);
    expect(captureReducer(base, { type: 'move', id: 'a', delta: -1 })).toBe(base);
    expect(captureReducer(base, { type: 'move', id: 'c', delta: 1 })).toBe(base);
  });

  it('removes a page', () => {
    expect(ids(captureReducer(base, { type: 'remove', id: 'b' }))).toEqual(['a', 'c']);
  });

  it('throws on an unknown page id', () => {
    expect(() => captureReducer(base, { type: 'remove', id: 'zz' })).toThrow(CaptureSessionError);
    expect(() => captureReducer(base, { type: 'edit', id: 'zz', rotation: 90, crop: null })).toThrow(
      CaptureSessionError,
    );
  });

  it('does not mutate the previous state', () => {
    const before = JSON.stringify(base);
    captureReducer(base, { type: 'edit', id: 'a', rotation: 90, crop: null });
    captureReducer(base, { type: 'move', id: 'a', delta: 1 });
    expect(JSON.stringify(base)).toBe(before);
  });

  it('reset starts an empty session with a new draft id', () => {
    expect(captureReducer(base, { type: 'reset', draftId: 'e' })).toEqual({ draftId: 'e', pages: [], extraction: null, runIds: [] });
  });
});

describe('processed image freshness', () => {
  const crop = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };

  it('is stale until processed, current after, stale again after an edit', () => {
    let s = captureReducer(createSession('d'), { type: 'add', pages: [page('a')] });
    expect(isProcessedCurrent(s.pages[0]!)).toBe(false);

    s = captureReducer(s, {
      type: 'processed',
      id: 'a',
      processed: { path: 'scans/d/a-processed-1.jpg', width: 900, height: 1200, rotation: 0, crop: null },
    });
    expect(isProcessedCurrent(s.pages[0]!)).toBe(true);
    expect(pagesNeedingProcessing(s)).toEqual([]);

    s = captureReducer(s, { type: 'edit', id: 'a', rotation: 90, crop });
    expect(isProcessedCurrent(s.pages[0]!)).toBe(false);
    expect(pagesNeedingProcessing(s).map((p) => p.id)).toEqual(['a']);
  });

  it('treats a full-image crop the same as no crop', () => {
    const p = page('a', {
      crop: { x: 0, y: 0, width: 1, height: 1 },
      processed: { path: 'x', width: 1, height: 1, rotation: 0, crop: null },
    });
    expect(isProcessedCurrent(p)).toBe(true);
  });
});

describe('extraction state', () => {
  const extraction = {
    title: 'Biscuits',
    source_attribution: null,
    servings: null,
    prep_time_minutes: null,
    cook_time_minutes: null,
    ingredients: [],
    steps: [{ order: 1, instruction: 'Bake.', confidence: 'high' as const }],
    margin_notes: [],
    uncertain_spans: [],
  };
  const processedPage = (id: string, path: string) =>
    page(id, { processed: { path, width: 10, height: 10, rotation: 0, crop: null } });

  it('starts empty and is cleared by reset', () => {
    const s = createSession('d');
    expect(s.extraction).toBeNull();
    expect(s.runIds).toEqual([]);
    const withRun = captureReducer(s, { type: 'extractionFailed', runId: 3 });
    expect(captureReducer(withRun, { type: 'reset', draftId: 'e' })).toEqual(createSession('e'));
  });

  it('collects every run id, failed and successful, in order', () => {
    let s = captureReducer(createSession('d'), { type: 'add', pages: [processedPage('a', 'scans/d/a-processed-1.jpg')] });
    s = captureReducer(s, { type: 'extractionFailed', runId: 1 });
    s = captureReducer(s, { type: 'extracted', runId: 2, data: extraction, pagesKey: pagesKey(s) });
    expect(s.runIds).toEqual([1, 2]);
    expect(currentExtraction(s)).toEqual(extraction);
  });

  it('goes stale when a page is edited, added, removed or reordered', () => {
    let s = captureReducer(createSession('d'), {
      type: 'add',
      pages: [processedPage('a', 'scans/d/a-processed-1.jpg'), processedPage('b', 'scans/d/b-processed-1.jpg')],
    });
    s = captureReducer(s, { type: 'extracted', runId: 1, data: extraction, pagesKey: pagesKey(s) });
    expect(currentExtraction(captureReducer(s, { type: 'move', id: 'b', delta: -1 }))).toBeNull();
    expect(currentExtraction(captureReducer(s, { type: 'remove', id: 'b' }))).toBeNull();
    expect(currentExtraction(captureReducer(s, { type: 'add', pages: [processedPage('c', 'scans/d/c-processed-1.jpg')] }))).toBeNull();
    expect(currentExtraction(captureReducer(s, { type: 'edit', id: 'a', rotation: 90, crop: null }))).toBeNull();
    const reprocessed = captureReducer(s, {
      type: 'processed',
      id: 'a',
      processed: { path: 'scans/d/a-processed-2.jpg', width: 10, height: 10, rotation: 0, crop: null },
    });
    expect(currentExtraction(reprocessed)).toBeNull();
    expect(currentExtraction(s)).toEqual(extraction);
  });
});
