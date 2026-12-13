import type { Recipe } from '@/db/types';
import type { RecipeInput } from '@/schemas/recipe';

/** Strips DB-only fields (ids, positions, timestamps, images) from a stored recipe. */
export function recipeToInput(r: Recipe): RecipeInput {
  return {
    title: r.title,
    sourceAttribution: r.sourceAttribution,
    servings: r.servings,
    prepTimeMinutes: r.prepTimeMinutes,
    cookTimeMinutes: r.cookTimeMinutes,
    status: r.status,
    ingredients: r.ingredients.map((i) => ({
      quantity: i.quantity,
      unit: i.unit,
      item: i.item,
      notes: i.notes,
      confidence: i.confidence,
      verified: i.verified,
    })),
    steps: r.steps.map((s) => ({ instruction: s.instruction, confidence: s.confidence, verified: s.verified })),
    marginNotes: [...r.marginNotes],
    uncertainSpans: r.uncertainSpans.map((u) => ({
      field: u.field,
      rawGuess: u.rawGuess,
      reason: u.reason,
      resolved: u.resolved,
    })),
    tags: [...r.tags],
  };
}
