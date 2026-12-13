import { z } from 'zod';

/**
 * Contract for what a vision model must return for one recipe.
 *
 * Rules:
 * - strictObject everywhere: an unknown key is a validation error, never silently stripped.
 * - nullable, never optional: every key must be present, even when its value is null.
 * - No transforms or coercion: the validated value is exactly what the model returned.
 */

const notBlank = z.string().regex(/\S/, 'must not be blank');

export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const IngredientSchema = z.strictObject({
  quantity: z.string().nullable(),
  unit: z.string().nullable(),
  item: notBlank,
  notes: z.string().nullable(),
  confidence: ConfidenceSchema,
});

export const StepSchema = z.strictObject({
  order: z.number().int().min(1),
  instruction: notBlank,
  confidence: ConfidenceSchema,
});

export const UncertainSpanSchema = z.strictObject({
  /** Path to the field in question, e.g. "ingredients[2].quantity". */
  field: notBlank,
  raw_guess: z.string(),
  reason: notBlank,
});

const minutes = z.number().int().nonnegative().nullable();

export const RecipeExtractionSchema = z
  .strictObject({
    title: notBlank,
    source_attribution: z.string().nullable(),
    servings: z.string().nullable(),
    prep_time_minutes: minutes,
    cook_time_minutes: minutes,
    ingredients: z.array(IngredientSchema),
    steps: z.array(StepSchema),
    margin_notes: z.array(z.string()),
    uncertain_spans: z.array(UncertainSpanSchema),
  })
  .superRefine((r, ctx) => {
    r.steps.forEach((step, i) => {
      if (step.order !== i + 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', i, 'order'],
          message: `expected order ${i + 1}, got ${step.order}`,
        });
      }
    });
    if (r.ingredients.length === 0 && r.steps.length === 0 && r.margin_notes.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'extraction contains no ingredients, no steps and no margin notes',
      });
    }
  });

export type RecipeExtraction = z.infer<typeof RecipeExtractionSchema>;
export type ExtractedIngredient = z.infer<typeof IngredientSchema>;
export type ExtractedStep = z.infer<typeof StepSchema>;
export type ExtractedUncertainSpan = z.infer<typeof UncertainSpanSchema>;

/** JSON Schema for provider structured-output modes. Refinements are enforced only by Zod. */
export const RecipeExtractionJsonSchema = z.toJSONSchema(RecipeExtractionSchema);
