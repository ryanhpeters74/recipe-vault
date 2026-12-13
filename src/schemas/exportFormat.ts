import { z } from 'zod';
import { ConfidenceSchema } from './extraction';
import { CropRectSchema, RecipeStatusSchema, RotationSchema } from './recipe';

/**
 * Versioned JSON export. Bump EXPORT_VERSION on any breaking change and keep the old
 * schema importable. Secrets are never part of an export: there is no field for them.
 */

export const EXPORT_FORMAT = 'hubertech-recipevault' as const;
export const EXPORT_VERSION = 1 as const;

const nullableText = z.string().nullable();

export const ExportScanSchema = z.strictObject({
  pageIndex: z.number().int().nonnegative(),
  /** Size of the processed (rotated + cropped) page. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: RotationSchema,
  crop: CropRectSchema.nullable(),
  /** The untouched original capture, base64; null when scans were not included. */
  original: z
    .strictObject({
      fileName: z.string().regex(/\S/),
      mimeType: z.string().regex(/^image\//),
      base64: z.string(),
    })
    .nullable(),
});

export const ExportRecipeSchema = z.strictObject({
  uuid: z.string().regex(/\S/),
  title: z.string().regex(/\S/),
  sourceAttribution: nullableText,
  servings: nullableText,
  prepTimeMinutes: z.number().int().nonnegative().nullable(),
  cookTimeMinutes: z.number().int().nonnegative().nullable(),
  status: RecipeStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  tags: z.array(z.string()),
  ingredients: z.array(
    z.strictObject({
      quantity: nullableText,
      unit: nullableText,
      item: z.string(),
      notes: nullableText,
      confidence: ConfidenceSchema,
      verified: z.boolean(),
    }),
  ),
  steps: z.array(
    z.strictObject({
      order: z.number().int().positive(),
      instruction: z.string(),
      confidence: ConfidenceSchema,
      verified: z.boolean(),
    }),
  ),
  marginNotes: z.array(z.string()),
  uncertainSpans: z.array(
    z.strictObject({
      field: z.string(),
      rawGuess: z.string(),
      reason: z.string(),
      resolved: z.boolean(),
    }),
  ),
  scans: z.array(ExportScanSchema),
});

export const ExportFileSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  includesScans: z.boolean(),
  recipes: z.array(ExportRecipeSchema),
});

export type ExportScan = z.infer<typeof ExportScanSchema>;
export type ExportRecipe = z.infer<typeof ExportRecipeSchema>;
export type ExportFile = z.infer<typeof ExportFileSchema>;
