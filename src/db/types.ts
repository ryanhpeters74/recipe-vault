import type { Confidence } from '@/schemas/extraction';
import type { CropRect, RecipeStatus } from '@/schemas/recipe';

export interface Ingredient {
  id: number;
  position: number;
  quantity: string | null;
  unit: string | null;
  item: string;
  notes: string | null;
  confidence: Confidence;
  verified: boolean;
}

export interface Step {
  id: number;
  order: number;
  instruction: string;
  confidence: Confidence;
  verified: boolean;
}

export interface UncertainSpan {
  id: number;
  position: number;
  field: string;
  rawGuess: string;
  reason: string;
  resolved: boolean;
}

export interface RecipeImage {
  id: number;
  pageIndex: number;
  originalPath: string;
  processedPath: string;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  crop: CropRect | null;
  createdAt: string;
}

export interface RecipeSummary {
  id: number;
  uuid: string;
  title: string;
  sourceAttribution: string | null;
  status: RecipeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Recipe extends RecipeSummary {
  servings: string | null;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  ingredients: Ingredient[];
  steps: Step[];
  marginNotes: string[];
  uncertainSpans: UncertainSpan[];
  tags: string[];
  images: RecipeImage[];
}
