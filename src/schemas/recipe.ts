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

export const CropRectSchema = z.strictObject({
  originX: z.number().int().nonnegative(),
  originY: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const ImageInputSchema = z.strictObject({
  /** Relative to the app document directory: the iOS container path changes between installs. */
  originalPath: notBlank.refine((p) => !/^(file:|\/|[A-Za-z]:)/.test(p), 'must be a relative path'),
  processedPath: notBlank.refine((p) => !/^(file:|\/|[A-Za-z]:)/.test(p), 'must be a relative path'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: RotationSchema,
  crop: CropRectSchema.nullable(),
});

export type ImageInput = z.infer<typeof ImageInputSchema>;
export type CropRect = z.infer<typeof CropRectSchema>;
