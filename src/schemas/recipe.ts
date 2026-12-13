import { z } from 'zod';
import { ConfidenceSchema } from './extraction';

/**
 * Input accepted by the DB layer when creating or replacing a recipe.
 * List order is the stored order (ingredients.position, steps.step_order = index + 1).
 */

const notBlank = z.string().regex(/\S/, 'must not be blank');
const minutes = z.number().int().nonnegative().nullable();

export const RecipeStatusSchema = z.enum(['needs_review', 'verified']);
export type RecipeStatus = z.infer<typeof RecipeStatusSchema>;

export const IngredientInputSchema = z.strictObject({
  quantity: z.string().nullable(),
  unit: z.string().nullable(),
  item: notBlank,
  notes: z.string().nullable(),
  confidence: ConfidenceSchema,
  verified: z.boolean(),
});

export const StepInputSchema = z.strictObject({
  instruction: notBlank,
  confidence: ConfidenceSchema,
  verified: z.boolean(),
});

export const UncertainSpanInputSchema = z.strictObject({
  field: notBlank,
  rawGuess: z.string(),
  reason: notBlank,
  resolved: z.boolean(),
});

export const RecipeInputSchema = z.strictObject({
  title: notBlank,
  sourceAttribution: z.string().nullable(),
  servings: z.string().nullable(),
  prepTimeMinutes: minutes,
  cookTimeMinutes: minutes,
  status: RecipeStatusSchema,
  ingredients: z.array(IngredientInputSchema),
  steps: z.array(StepInputSchema),
  marginNotes: z.array(z.string()),
  uncertainSpans: z.array(UncertainSpanInputSchema),
  tags: z.array(notBlank),
});

export type IngredientInput = z.infer<typeof IngredientInputSchema>;
export type StepInput = z.infer<typeof StepInputSchema>;
export type UncertainSpanInput = z.infer<typeof UncertainSpanInputSchema>;
export type RecipeInput = z.infer<typeof RecipeInputSchema>;

export const RotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);

/**
 * Crop as fractions (0–1) of the ROTATED original image, so it is independent of resolution.
 * processed = crop(rotate(original, rotation), crop).
 */
const EPS = 1e-9;
const fraction = z.number().min(0).max(1);
export const CropRectSchema = z
  .strictObject({
    x: fraction,
    y: fraction,
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine((r) => r.x + r.width <= 1 + EPS && r.y + r.height <= 1 + EPS, 'crop must lie inside the image');

const relativePath = notBlank.refine((p) => !/^(file:|\/|[A-Za-z]:)/.test(p), 'must be a relative path');

export const ImageInputSchema = z.strictObject({
  /** Untouched capture. Relative to the app document directory: the iOS container path changes between installs. */
  originalPath: relativePath,
  /** Rotated + cropped image, the one shown for verification and sent to the vision model. */
  processedPath: relativePath,
  /** Pixel size of the processed image. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: RotationSchema,
  crop: CropRectSchema.nullable(),
});

export type ImageInput = z.infer<typeof ImageInputSchema>;
export type CropRect = z.infer<typeof CropRectSchema>;
