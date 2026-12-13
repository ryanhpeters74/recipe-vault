import type { RecipeExtraction } from '@/schemas/extraction';
import type { RecipeInput } from '@/schemas/recipe';

/**
 * Maps a validated extraction 1:1 onto DB input. Every field is carried over: nothing is
 * dropped, trimmed or reinterpreted. New recipes start in needs_review, with nothing verified.
 */
export function extractionToRecipeInput(x: RecipeExtraction): RecipeInput {
  return {
    title: x.title,
    sourceAttribution: x.source_attribution,
    servings: x.servings,
    prepTimeMinutes: x.prep_time_minutes,
    cookTimeMinutes: x.cook_time_minutes,
    status: 'needs_review',
    ingredients: x.ingredients.map((i) => ({
      quantity: i.quantity,
      unit: i.unit,
      item: i.item,
      notes: i.notes,
      confidence: i.confidence,
      verified: false,
    })),
    steps: x.steps.map((s) => ({
      instruction: s.instruction,
      confidence: s.confidence,
      verified: false,
    })),
    marginNotes: [...x.margin_notes],
    uncertainSpans: x.uncertain_spans.map((u) => ({
      field: u.field,
      rawGuess: u.raw_guess,
      reason: u.reason,
      resolved: false,
    })),
    tags: [],
  };
}
