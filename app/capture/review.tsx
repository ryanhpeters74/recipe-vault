import { router } from 'expo-router';
import { useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { isFullRect } from '@/capture/geometry';
import { isProcessedCurrent } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { RecipeVerifyEditor } from '@/components/verify/RecipeVerifyEditor';
import { useDatabase } from '@/db/DatabaseProvider';
import { createRecipe } from '@/db/recipesRepo';
import type { ImageInput, RecipeInput } from '@/schemas/recipe';
import { useTheme } from '@/theme/useTheme';
import { emptyDraft } from '@/verify/draft';

/** Review a new recipe against its scans, then save it with its images. */
export default function NewRecipeReviewScreen() {
  const { colors } = useTheme();
  const db = useDatabase();
  const { session, commit } = useCaptureSession();
  // Phase 4 seeds this from the vision extraction; for now the user types it in.
  const initialDraft = useMemo(() => emptyDraft(), []);
  const savedId = useRef<number | null>(null);

  const ready = session.pages.length > 0 && session.pages.every(isProcessedCurrent);
  if (!ready) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>The pages changed. Go back to prepare them again.</Text>
        <Button label="Back" onPress={() => router.back()} />
      </View>
    );
  }

  const pages = session.pages.map((p) => ({ key: p.id, uri: uriOf(p.processed!.path) }));

  const onSave = async (input: RecipeInput) => {
    const images: ImageInput[] = session.pages.map((p) => ({
      originalPath: p.originalPath,
      processedPath: p.processed!.path,
      width: p.processed!.width,
      height: p.processed!.height,
      rotation: p.rotation,
      crop: isFullRect(p.crop) ? null : p.crop,
    }));
    const recipe = await createRecipe(db, input, images);
    commit();
    // Editing previews are not part of the saved recipe.
    deleteFiles(session.pages.map((p) => p.previewPath));
    savedId.current = recipe.id;
  };

  const onSaved = () => {
    if (savedId.current === null) return;
    router.dismissAll();
    router.push({ pathname: '/recipe/[id]', params: { id: String(savedId.current) } });
  };

  return (
    <RecipeVerifyEditor initialDraft={initialDraft} pages={pages} saveLabel="Save recipe" onSave={onSave} onSaved={onSaved} />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
});
