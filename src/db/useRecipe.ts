import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useDatabase } from './DatabaseProvider';
import { getRecipe } from './recipesRepo';
import type { Recipe } from './types';

export type RecipeState =
  | { status: 'loading' }
  | { status: 'ready'; recipe: Recipe }
  | { status: 'missing' }
  | { status: 'error'; message: string };

/** Loads a recipe by route id and reloads whenever the screen regains focus. */
export function useRecipe(idParam: string | string[] | undefined): RecipeState {
  const db = useDatabase();
  const [state, setState] = useState<RecipeState>({ status: 'loading' });
  const id = typeof idParam === 'string' && /^\d+$/.test(idParam) ? Number(idParam) : null;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (id === null) {
        setState({ status: 'missing' });
        return;
      }
      getRecipe(db, id)
        .then((recipe) => {
          if (active) setState(recipe ? { status: 'ready', recipe } : { status: 'missing' });
        })
        .catch((e: unknown) => {
          if (active) setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
        });
      return () => {
        active = false;
      };
    }, [db, id]),
  );

  return state;
}
