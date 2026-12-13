import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deleteScanFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { MultiplierPicker, ScaledIngredients } from '@/components/ScaledIngredients';
import { RecipeStateView } from '@/components/StateView';
import { useDatabase } from '@/db/DatabaseProvider';
import { deleteRecipe } from '@/db/recipesRepo';
import type { Recipe } from '@/db/types';
import { useRecipe } from '@/db/useRecipe';
import { scaleServings, type Multiplier } from '@/lib/quantity';
import { useTheme } from '@/theme/useTheme';

/** Read-only recipe view with serving multiplier, Cook Mode and export. */
export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useRecipe(id);
  if (state.status !== 'ready') return <RecipeStateView state={state} />;
  return <RecipeDetail recipe={state.recipe} />;
}

function RecipeDetail({ recipe }: { recipe: Recipe }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const db = useDatabase();
  const [factor, setFactor] = useState<Multiplier>(1);
  const openIssues =
    recipe.ingredients.filter((i) => !i.verified && i.confidence !== 'high').length +
    recipe.steps.filter((s) => !s.verified && s.confidence !== 'high').length +
    recipe.uncertainSpans.filter((u) => !u.resolved).length;

  const confirmDelete = () =>
    Alert.alert('Delete this recipe?', `“${recipe.title}” and its scans will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const { imagePaths } = await deleteRecipe(db, recipe.id);
            try {
              deleteScanFiles(imagePaths);
            } catch (e) {
              console.warn('Recipe deleted but some scan files remain', e);
            }
            router.back();
          } catch (e) {
            Alert.alert('Could not delete', e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);

  const meta = [
    recipe.servings ? `Serves ${recipe.servings}` : null,
    recipe.prepTimeMinutes !== null ? `Prep ${recipe.prepTimeMinutes} min` : null,
    recipe.cookTimeMinutes !== null ? `Cook ${recipe.cookTimeMinutes} min` : null,
  ].filter(Boolean);

  return (
    <>
      <Stack.Screen options={{ title: recipe.title }} />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]}>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {recipe.title}
        </Text>
        {recipe.sourceAttribution ? (
          <Text style={[styles.byline, { color: colors.textMuted }]}>{recipe.sourceAttribution}</Text>
        ) : null}
        {meta.length > 0 ? <Text style={{ color: colors.textMuted }}>{meta.join(' · ')}</Text> : null}
        {recipe.tags.length > 0 ? (
          <View style={styles.tags}>
            {recipe.tags.map((t) => (
              <Text key={t} style={[styles.tag, { backgroundColor: colors.surface, color: colors.accent, borderColor: colors.border }]}>
                {t}
              </Text>
            ))}
          </View>
        ) : null}

        {openIssues > 0 ? (
          <View style={[styles.banner, { backgroundColor: colors.confidenceMediumBg }]}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>
              {openIssues} item{openIssues === 1 ? '' : 's'} still need checking against the scan.
            </Text>
          </View>
        ) : null}

        <Button
          label={openIssues > 0 ? 'Verify against scan' : 'Edit'}
          onPress={() => router.push({ pathname: '/recipe/[id]/verify', params: { id: String(recipe.id) } })}
        />

        {recipe.images.length > 0 ? (
          <ScrollView horizontal contentContainerStyle={styles.scans} showsHorizontalScrollIndicator={false}>
            {recipe.images.map((img, i) => (
              <Pressable
                key={img.id}
                onPress={() => router.push({ pathname: '/recipe/[id]/verify', params: { id: String(recipe.id) } })}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Scan page ${i + 1}. Opens the verification view.`}
              >
                <Image source={{ uri: uriOf(img.processedPath) }} style={[styles.scan, { borderColor: colors.border }]} resizeMode="cover" />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <View style={styles.actions}>
          <Button
            label="Cook Mode"
            onPress={() => router.push({ pathname: '/recipe/[id]/cook', params: { id: String(recipe.id), x: String(factor) } })}
            style={styles.flex}
          />
          <Button
            variant="secondary"
            label="Export…"
            onPress={() => router.push({ pathname: '/export', params: { recipeId: String(recipe.id) } })}
            style={styles.flex}
          />
        </View>

        <Text style={[styles.section, { color: colors.text }]} accessibilityRole="header">
          Ingredients
        </Text>
        <MultiplierPicker value={factor} onChange={setFactor} />
        {factor !== 1 && recipe.servings ? (
          <Text style={{ color: colors.textMuted }}>
            {scaleServings(recipe.servings, factor).scaled
              ? `Now serves ${scaleServings(recipe.servings, factor).text} (originally ${recipe.servings})`
              : `Originally: ${recipe.servings}`}
          </Text>
        ) : null}
        <ScaledIngredients ingredients={recipe.ingredients} factor={factor} />

        <Text style={[styles.section, { color: colors.text }]} accessibilityRole="header">
          Steps
        </Text>
        {recipe.steps.length === 0 ? <Text style={{ color: colors.textMuted }}>None</Text> : null}
        {recipe.steps.map((s) => (
          <Text key={s.id} style={[styles.body, { color: colors.text }]}>
            {s.order}. {s.instruction}
          </Text>
        ))}

        {recipe.marginNotes.length > 0 ? (
          <>
            <Text style={[styles.section, { color: colors.text }]} accessibilityRole="header">
              Margin notes
            </Text>
            {recipe.marginNotes.map((n, i) => (
              <Text key={i} style={[styles.body, styles.note, { color: colors.text }]}>
                “{n}”
              </Text>
            ))}
          </>
        ) : null}

        <Button variant="danger" label="Delete recipe" onPress={confirmDelete} style={styles.delete} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  title: { fontSize: 26, fontWeight: '700' },
  byline: { fontSize: 15, fontStyle: 'italic' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  banner: { borderRadius: 10, padding: 10 },
  scans: { gap: 10, paddingVertical: 4 },
  scan: { width: 110, height: 140, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, backgroundColor: '#000' },
  section: { fontSize: 19, fontWeight: '700', marginTop: 12 },
  body: { fontSize: 17, lineHeight: 25 },
  note: { fontStyle: 'italic' },
  delete: { marginTop: 24 },
  actions: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
