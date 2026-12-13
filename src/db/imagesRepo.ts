import { z } from 'zod';
import { CropRectSchema, ImageInputSchema, RotationSchema, type ImageInput } from '@/schemas/recipe';
import type { SqlExecutor } from './driver';
import { CorruptDataError, parseOrThrow } from './errors';
import type { RecipeImage } from './types';

interface ImageRow {
  id: number;
  page_index: number;
  original_path: string;
  processed_path: string;
  width: number;
  height: number;
  rotation: number;
  crop_json: string | null;
  created_at: string;
}

function toImage(row: ImageRow): RecipeImage {
  const rotation = RotationSchema.safeParse(row.rotation);
  if (!rotation.success) throw new CorruptDataError(`recipe_images ${row.id}: bad rotation`);
  let crop: RecipeImage['crop'] = null;
  if (row.crop_json !== null) {
    let raw: unknown;
    try {
      raw = JSON.parse(row.crop_json);
    } catch (cause) {
      throw new CorruptDataError(`recipe_images ${row.id}: crop_json is not JSON`, { cause });
    }
    const parsed = CropRectSchema.safeParse(raw);
    if (!parsed.success) throw new CorruptDataError(`recipe_images ${row.id}: crop_json invalid`);
    crop = parsed.data;
  }
  return {
    id: row.id,
    pageIndex: row.page_index,
    originalPath: row.original_path,
    processedPath: row.processed_path,
    width: row.width,
    height: row.height,
    rotation: rotation.data,
    crop,
    createdAt: row.created_at,
  };
}

/** Replaces all page images of a recipe; page_index follows array order. Call inside a transaction. */
export async function replaceImages(
  tx: SqlExecutor,
  recipeId: number,
  images: readonly ImageInput[],
): Promise<void> {
  const valid = parseOrThrow('images', z.array(ImageInputSchema), images);
  await tx.run('DELETE FROM recipe_images WHERE recipe_id = ?', [recipeId]);
  for (const [i, img] of valid.entries()) {
    await tx.run(
      `INSERT INTO recipe_images
         (recipe_id, page_index, original_path, processed_path, width, height, rotation, crop_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        recipeId,
        i,
        img.originalPath,
        img.processedPath,
        img.width,
        img.height,
        img.rotation,
        img.crop === null ? null : JSON.stringify(img.crop),
      ],
    );
  }
}

export async function listImages(ex: SqlExecutor, recipeId: number): Promise<RecipeImage[]> {
  const rows = await ex.all<ImageRow>(
    'SELECT * FROM recipe_images WHERE recipe_id = ? ORDER BY page_index',
    [recipeId],
  );
  return rows.map(toImage);
}
