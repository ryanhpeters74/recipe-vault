import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { isFullRect } from '@/capture/geometry';
import { currentExtraction, isProcessedCurrent } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { RecipeVerifyEditor } from '@/components/verify/RecipeVerifyEditor';
import { useDatabase } from '@/db/DatabaseProvider';
import { createRecipe } from '@/db/recipesRepo';
import { extractionToRecipeInput } from '@/lib/extractionToRecipe';
import type { ImageInput, RecipeInput } from '@/schemas/recipe';
import { useTheme } from '@/theme/useTheme';
import { draftFromInput, emptyDraft } from '@/verify/draft';

/** Review a new recipe against its scans (seeded from the AI extraction if there is one), then save. */
export default function NewRecipeReviewScreen() {
  const { colors } = useTheme();
  const db = useDatabase();
  const { manual } = useLocalSearchParams<{ manual?: string }>();
  const { session, commit } = useCaptureSession();
  const extraction = manual === '1' ? null : currentExtraction(session);
  // Seeded once per screen visit: later session changes must not reset the user's edits.
  const initialDraft = useMemo(
    () => (extraction ? draftFromInput(extractionToRecipeInput(extraction)) : emptyDraft()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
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
    // Every attempt for this capture, failed ones included, is linked to the saved recipe.
    const recipe = await createRecipe(db, input, images, { extractionRunIds: session.runIds });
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
