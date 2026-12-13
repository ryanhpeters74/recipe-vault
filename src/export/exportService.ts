import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { fileOf } from '@/capture/storage';
import type { SqlDriver } from '@/db/driver';
import { NotFoundError } from '@/db/errors';
import { getRecipe, listRecipes } from '@/db/recipesRepo';
import type { Recipe } from '@/db/types';
import { extensionOf } from '@/lib/scanPaths';
import {
  buildExportFile,
  exportFileToJson,
  fileStem,
  recipesToHtml,
  recipesToMarkdown,
  type OriginalScan,
} from './formatters';

/** Export I/O: loads recipes and scans, writes the file to the cache, opens the share sheet. */

export type ExportFormat = 'json' | 'markdown' | 'pdf';

export interface ExportRequest {
  /** One recipe, or the whole cookbook. */
  scope: { kind: 'recipe'; id: number } | { kind: 'all' };
  format: ExportFormat;
  includeScans: boolean;
}

export interface ExportedFile {
  uri: string;
  mimeType: string;
  uti: string;
  recipeCount: number;
}

const EXPORTS_DIR = 'exports';

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  gif: 'image/gif',
};

async function loadRecipes(db: SqlDriver, scope: ExportRequest['scope']): Promise<Recipe[]> {
  if (scope.kind === 'recipe') {
    const r = await getRecipe(db, scope.id);
    if (!r) throw new NotFoundError('recipe', scope.id);
    return [r];
  }
  const out: Recipe[] = [];
  const PAGE = 200;
  for (let offset = 0; ; offset += PAGE) {
    const page = await listRecipes(db, { limit: PAGE, offset });
    for (const s of page) {
      const r = await getRecipe(db, s.id);
      if (r) out.push(r);
    }
    if (page.length < PAGE) break;
  }
  // Alphabetical reads better in a printed or shared cookbook than "recently edited".
  return out.sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
}

async function readBase64(relativePath: string): Promise<string> {
  const f = fileOf(relativePath);
  if (!f.exists) throw new Error(`Scan file is missing: ${relativePath}`);
  return f.base64();
}

async function loadOriginals(recipes: readonly Recipe[]): Promise<Map<number, OriginalScan>> {
  const map = new Map<number, OriginalScan>();
  for (const r of recipes) {
    for (const img of r.images) {
      const ext = extensionOf(img.originalPath).toLowerCase();
      map.set(img.id, {
        fileName: img.originalPath.slice(img.originalPath.lastIndexOf('/') + 1),
        mimeType: MIME_BY_EXT[ext] ?? 'image/jpeg',
        base64: await readBase64(img.originalPath),
      });
    }
  }
  return map;
}

/** The processed pages (always JPEG) as data: URIs for Markdown and HTML. */
async function loadDisplayScans(recipes: readonly Recipe[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  for (const r of recipes) {
    for (const img of r.images) {
      map.set(img.id, `data:image/jpeg;base64,${await readBase64(img.processedPath)}`);
    }
  }
  return map;
}

function freshExportsDir(): Directory {
  const dir = new Directory(Paths.cache, EXPORTS_DIR);
  // Only the latest export is kept; older ones were already handed to the share sheet.
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  return dir;
}

function baseName(recipes: readonly Recipe[], scope: ExportRequest['scope']): string {
  if (scope.kind === 'recipe' && recipes[0]) return fileStem(recipes[0].title);
  return `cookbook-${new Date().toISOString().slice(0, 10)}`;
}

export async function createExport(db: SqlDriver, req: ExportRequest): Promise<ExportedFile> {
  const recipes = await loadRecipes(db, req.scope);
  if (recipes.length === 0) throw new Error('There are no recipes to export yet.');
  const dir = freshExportsDir();
  const stem = baseName(recipes, req.scope);

  if (req.format === 'json') {
    const originals = req.includeScans ? await loadOriginals(recipes) : undefined;
    const file = buildExportFile(recipes, { exportedAt: new Date().toISOString(), originals });
    const out = new File(dir, `${stem}.recipevault.json`);
    out.create({ overwrite: true });
    await out.write(exportFileToJson(file));
    return { uri: out.uri, mimeType: 'application/json', uti: 'public.json', recipeCount: recipes.length };
  }

  const scans = req.includeScans ? await loadDisplayScans(recipes) : undefined;

  if (req.format === 'markdown') {
    const out = new File(dir, `${stem}.md`);
    out.create({ overwrite: true });
    await out.write(recipesToMarkdown(recipes, { scans }));
    return { uri: out.uri, mimeType: 'text/markdown', uti: 'net.daringfireball.markdown', recipeCount: recipes.length };
  }

  const title = req.scope.kind === 'recipe' ? recipes[0]!.title : 'Family cookbook';
  const printed = await Print.printToFileAsync({ html: recipesToHtml(recipes, { scans, documentTitle: title }) });
  const pdf = new File(printed.uri);
  const out = new File(dir, `${stem}.pdf`);
  await pdf.move(out);
  return { uri: pdf.uri, mimeType: 'application/pdf', uti: 'com.adobe.pdf', recipeCount: recipes.length };
}

export async function shareExport(file: ExportedFile, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }
  await Sharing.shareAsync(file.uri, { mimeType: file.mimeType, UTI: file.uti, dialogTitle });
}
