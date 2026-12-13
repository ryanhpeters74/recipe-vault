import {
  draftDir,
  draftIdOfPath,
  extensionOf,
  orphanDraftDirs,
  originalPath,
  previewPath,
  processedPath,
} from '@/lib/scanPaths';

const DRAFT = '3f2a9c1e-0b7d-4e55-9a10-6c2d8e4f1a77';
const PAGE = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

describe('scan paths', () => {
  it('builds relative paths under scans/<draftId>/', () => {
    expect(draftDir(DRAFT)).toBe(`scans/${DRAFT}`);
    expect(originalPath(DRAFT, PAGE, 'file:///cache/Camera/IMG_1.HEIC')).toBe(`scans/${DRAFT}/${PAGE}-original.heic`);
    expect(previewPath(DRAFT, PAGE)).toBe(`scans/${DRAFT}/${PAGE}-preview.jpg`);
    expect(processedPath(DRAFT, PAGE, 7)).toBe(`scans/${DRAFT}/${PAGE}-processed-7.jpg`);
  });

  it('never produces an absolute path', () => {
    for (const p of [draftDir(DRAFT), originalPath(DRAFT, PAGE, 'x.jpg'), previewPath(DRAFT, PAGE)]) {
      expect(p).not.toMatch(/^(\/|file:|[A-Za-z]:)/);
    }
  });

  it.each(['../etc', 'a/b', '', 'a b', 'x.jpg'])('rejects unsafe id %j', (bad) => {
    expect(() => draftDir(bad)).toThrow(/Unsafe/);
    expect(() => previewPath(DRAFT, bad)).toThrow(/Unsafe/);
  });

  it('rejects a bad revision', () => {
    expect(() => processedPath(DRAFT, PAGE, -1)).toThrow();
    expect(() => processedPath(DRAFT, PAGE, 1.5)).toThrow();
  });

  it.each([
    ['file:///a/b/photo.JPG', 'jpg'],
    ['file:///a/b/photo.png?x=1', 'png'],
    ['content://media/external/images/123', 'jpg'],
    ['/tmp/no-extension', 'jpg'],
  ])('extensionOf(%s) = %s', (uri, ext) => {
    expect(extensionOf(uri)).toBe(ext);
  });

  it('extracts the draft id of a stored path', () => {
    expect(draftIdOfPath(`scans/${DRAFT}/${PAGE}-processed-1.jpg`)).toBe(DRAFT);
    expect(draftIdOfPath('exports/x.json')).toBeNull();
  });
});

describe('orphanDraftDirs', () => {
  it('returns folders no recipe references and that are not active, sorted', () => {
    const dirs = ['c-draft', 'a-draft', 'kept', 'active', '.DS_Store'];
    const referenced = ['scans/kept/p-original.jpg', 'scans/kept/p-processed-1.jpg', 'scans/gone/p.jpg'];
    expect(orphanDraftDirs(dirs, referenced, ['active'])).toEqual(['a-draft', 'c-draft']);
  });

  it('keeps everything when everything is referenced', () => {
    expect(orphanDraftDirs(['a'], ['scans/a/x.jpg'])).toEqual([]);
  });
});
