import { Directory, File, Paths } from 'expo-file-system';
import type { SqlExecutor } from '@/db/driver';
import { draftDir, orphanDraftDirs, originalPath, SCANS_DIR } from '@/lib/scanPaths';

/** File I/O for scans. Every path in and out is relative to the document directory. */

export function fileOf(relativePath: string): File {
  return new File(Paths.document, relativePath);
}

export function uriOf(relativePath: string): string {
  return fileOf(relativePath).uri;
}

export function ensureDraftDir(draftId: string): void {
  const dir = new Directory(Paths.document, draftDir(draftId));
  if (!dir.exists) dir.create({ intermediates: true });
}

/** Copies a camera/picker file (usually in a purgeable cache) into permanent storage. */
export async function importOriginal(sourceUri: string, draftId: string, pageId: string): Promise<string> {
  ensureDraftDir(draftId);
  const rel = originalPath(draftId, pageId, sourceUri);
  const dest = fileOf(rel);
  if (dest.exists) dest.delete();
  await new File(sourceUri).copy(dest);
  return rel;
}

/** Moves a file produced elsewhere (e.g. by the image manipulator's cache) to a relative path. */
export async function moveInto(sourceUri: string, relativePath: string): Promise<void> {
  const dest = fileOf(relativePath);
  if (dest.exists) dest.delete();
  await new File(sourceUri).move(dest);
}

export function deleteFiles(relativePaths: readonly string[]): void {
  for (const p of relativePaths) {
    const f = fileOf(p);
    if (f.exists) f.delete();
  }
}

export function deleteDraftDir(draftId: string): void {
  const dir = new Directory(Paths.document, draftDir(draftId));
  if (dir.exists) dir.delete();
}

/** Deletes a recipe's scan files, then its folder if nothing else is left in it. */
export function deleteScanFiles(relativePaths: readonly string[]): void {
  deleteFiles(relativePaths);
  const dirs = new Set(relativePaths.map((p) => p.slice(0, p.lastIndexOf('/'))).filter(Boolean));
  for (const d of dirs) {
    const dir = new Directory(Paths.document, d);
    if (dir.exists && dir.list().length === 0) dir.delete();
  }
}

/**
 * Removes scan folders that no saved recipe references: abandoned captures, e.g. after
 * the app was killed mid-capture. Call only when no capture is in progress.
 */
export async function cleanupOrphanScans(db: SqlExecutor): Promise<string[]> {
  const root = new Directory(Paths.document, SCANS_DIR);
  if (!root.exists) return [];
  const dirs = root
    .list()
    .filter((e): e is Directory => e instanceof Directory)
    .map((d) => d.name);
  const rows = await db.all<{ p: string }>(
    'SELECT original_path AS p FROM recipe_images UNION SELECT processed_path FROM recipe_images',
  );
  const orphans = orphanDraftDirs(dirs, rows.map((r) => r.p));
  for (const id of orphans) deleteDraftDir(id);
  return orphans;
}
