import { rectsEqual, type NRect, type Rotation } from './geometry';

/**
 * State of one in-progress capture (all pages of one recipe). Pure reducer: file I/O
 * happens in the screens, which then dispatch the result.
 */

export const MAX_PAGES = 12;

export interface ProcessedImage {
  /** Relative path of the rotated + cropped JPEG. */
  path: string;
  width: number;
  height: number;
  /** The edit this image was rendered from; if the page's edit changes, it is stale. */
  rotation: Rotation;
  crop: NRect | null;
}

export interface CapturePage {
  id: string;
  /** Untouched capture, relative path. */
  originalPath: string;
  /** Downsampled, EXIF-oriented copy for on-screen editing, relative path. */
  previewPath: string;
  previewWidth: number;
  previewHeight: number;
  rotation: Rotation;
  /** null = whole image. */
  crop: NRect | null;
  processed: ProcessedImage | null;
}

export interface CaptureSession {
  /** Folder under scans/ holding this capture's files. */
  draftId: string;
  pages: CapturePage[];
}

export type CaptureAction =
  | { type: 'add'; pages: CapturePage[] }
  | { type: 'remove'; id: string }
  | { type: 'move'; id: string; delta: -1 | 1 }
  | { type: 'edit'; id: string; rotation: Rotation; crop: NRect | null }
  | { type: 'processed'; id: string; processed: ProcessedImage }
  | { type: 'reset'; draftId: string };

export class CaptureSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptureSessionError';
  }
}

export function createSession(draftId: string): CaptureSession {
  return { draftId, pages: [] };
}

function indexOrThrow(s: CaptureSession, id: string): number {
  const i = s.pages.findIndex((p) => p.id === id);
  if (i < 0) throw new CaptureSessionError(`Unknown page ${id}`);
  return i;
}

export function captureReducer(state: CaptureSession, action: CaptureAction): CaptureSession {
  switch (action.type) {
    case 'add': {
      if (state.pages.length + action.pages.length > MAX_PAGES) {
        throw new CaptureSessionError(`A recipe can have at most ${MAX_PAGES} pages`);
      }
      return { ...state, pages: [...state.pages, ...action.pages] };
    }
    case 'remove': {
      const i = indexOrThrow(state, action.id);
      return { ...state, pages: state.pages.filter((_, j) => j !== i) };
    }
    case 'move': {
      const i = indexOrThrow(state, action.id);
      const j = i + action.delta;
      if (j < 0 || j >= state.pages.length) return state;
      const pages = [...state.pages];
      [pages[i], pages[j]] = [pages[j]!, pages[i]!];
      return { ...state, pages };
    }
    case 'edit': {
      const i = indexOrThrow(state, action.id);
      const pages = [...state.pages];
      pages[i] = { ...pages[i]!, rotation: action.rotation, crop: action.crop };
      return { ...state, pages };
    }
    case 'processed': {
      const i = indexOrThrow(state, action.id);
      const pages = [...state.pages];
      pages[i] = { ...pages[i]!, processed: action.processed };
      return { ...state, pages };
    }
    case 'reset':
      return createSession(action.draftId);
  }
}

/** True if the page's processed image matches its current rotation and crop. */
export function isProcessedCurrent(page: CapturePage): boolean {
  const p = page.processed;
  return p !== null && p.rotation === page.rotation && rectsEqual(p.crop, page.crop);
}

export function pagesNeedingProcessing(session: CaptureSession): CapturePage[] {
  return session.pages.filter((p) => !isProcessedCurrent(p));
}
