import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { uriOf } from '@/capture/storage';
import type { PageImage } from './RecipeVisionProvider';

/**
 * Upload copies of the processed pages. Current vision models read up to ~2576 px on the long
 * edge; sending more only costs bandwidth. JPEG quality stays high so faint pencil survives.
 * The saved scans are never touched: these copies live in the cache and are deleted at once.
 */
const UPLOAD_MAX = 2576;
const UPLOAD_QUALITY = 0.9;

export interface ProcessedPageRef {
  path: string;
  width: number;
  height: number;
}

export async function preparePages(pages: readonly ProcessedPageRef[]): Promise<PageImage[]> {
  const out: PageImage[] = [];
  for (const [pageIndex, page] of pages.entries()) {
    const ctx = ImageManipulator.manipulate(uriOf(page.path), { maxWidth: UPLOAD_MAX, maxHeight: UPLOAD_MAX });
    try {
      const ref = await ctx.renderAsync();
      try {
        const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: UPLOAD_QUALITY, base64: true });
        try {
          const tmp = new File(saved.uri);
          if (tmp.exists) tmp.delete();
        } catch {
          // A leftover cache file is harmless; the OS clears the cache.
        }
        if (!saved.base64) throw new Error(`Page ${pageIndex + 1} produced no image data`);
        out.push({
          pageIndex,
          mimeType: 'image/jpeg',
          base64: saved.base64.replace(/\s/g, ''),
          width: saved.width,
          height: saved.height,
        });
      } finally {
        ref.release();
      }
    } finally {
      ctx.release();
    }
  }
  return out;
}
