import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { uriOf } from '@/capture/storage';
import { RecipeStateView } from '@/components/StateView';
import { RecipeVerifyEditor } from '@/components/verify/RecipeVerifyEditor';
import { useDatabase } from '@/db/DatabaseProvider';
import { updateRecipe } from '@/db/recipesRepo';
import type { Recipe } from '@/db/types';
import { useRecipe } from '@/db/useRecipe';
import { recipeToInput } from '@/lib/recipeToInput';
import type { RecipeInput } from '@/schemas/recipe';
import { draftFromInput } from '@/verify/draft';

export default function VerifyRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useRecipe(id);
  if (state.status !== 'ready') return <RecipeStateView state={state} />;
  // Keyed by id + updatedAt: a reload with newer data starts a fresh draft.
  return <Editor key={`${state.recipe.id}:${state.recipe.updatedAt}`} recipe={state.recipe} />;
}

function Editor({ recipe }: { recipe: Recipe }) {
  const db = useDatabase();
  const initialDraft = useMemo(() => draftFromInput(recipeToInput(recipe)), [recipe]);
  const pages = recipe.images.map((img) => ({ key: String(img.id), uri: uriOf(img.processedPath) }));

  return (
    <RecipeVerifyEditor
      initialDraft={initialDraft}
      pages={pages}
      saveLabel="Save changes"
      onSave={async (input: RecipeInput) => {
        await updateRecipe(db, recipe.id, input);
      }}
      onSaved={() => router.back()}
    />
  );
}
