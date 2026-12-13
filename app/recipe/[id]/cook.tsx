import { useKeepAwake } from 'expo-keep-awake';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { MultiplierPicker, parseMultiplier, ScaledIngredients } from '@/components/ScaledIngredients';
import { Segmented } from '@/components/Segmented';
import { RecipeStateView } from '@/components/StateView';
import type { Recipe } from '@/db/types';
import { useRecipe } from '@/db/useRecipe';
import { scaleServings, type Multiplier } from '@/lib/quantity';
import { useTheme } from '@/theme/useTheme';
import { BOTTOM_CLEARANCE } from '@/theme/layout';

/** Hands-busy kitchen view: screen stays on, large type, one step at a time. */
export default function CookModeScreen() {
  const { id, x } = useLocalSearchParams<{ id: string; x?: string }>();
  const state = useRecipe(id);
  useKeepAwake();
  if (state.status !== 'ready') return <RecipeStateView state={state} />;
  return <CookMode recipe={state.recipe} initialFactor={parseMultiplier(x)} />;
}

type CookSection = 'ingredients' | 'steps';

function CookMode({ recipe, initialFactor }: { recipe: Recipe; initialFactor: Multiplier }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<CookSection>('ingredients');
  const [factor, setFactor] = useState<Multiplier>(initialFactor);
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  const [stepIndex, setStepIndex] = useState(0);

  const toggle = (ingredientId: number) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(ingredientId)) next.delete(ingredientId);
      else next.add(ingredientId);
      return next;
    });

  const step = recipe.steps[stepIndex];
  const servings = recipe.servings ? scaleServings(recipe.servings, factor) : null;

  return (
    <>
      <Stack.Screen options={{ title: recipe.title }} />
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.background,
            paddingBottom: BOTTOM_CLEARANCE + insets.bottom,
            paddingLeft: 16 + insets.left,
            paddingRight: 16 + insets.right,
          },
        ]}
      >
        <Segmented<CookSection>
          large
          accessibilityLabel="Cook Mode section"
          options={[
            { value: 'ingredients', label: `Ingredients (${recipe.ingredients.length})` },
            { value: 'steps', label: `Steps (${recipe.steps.length})` },
          ]}
          value={view}
          onChange={setView}
          style={styles.tabs}
        />

        {view === 'ingredients' ? (
          <ScrollView contentContainerStyle={styles.scroll}>
            <MultiplierPicker large value={factor} onChange={setFactor} />
            {servings ? (
              <Text style={[styles.meta, { color: colors.textMuted }]}>
                {factor === 1 || !servings.scaled ? `Serves ${recipe.servings}` : `Serves ${servings.text} (×${factor})`}
              </Text>
            ) : null}
            <ScaledIngredients ingredients={recipe.ingredients} factor={factor} large checked={checked} onToggle={toggle} />
            {recipe.marginNotes.length > 0 ? (
              <View style={[styles.notes, { borderColor: colors.border }]}>
                <Text style={[styles.notesTitle, { color: colors.accent }]}>Notes on the card</Text>
                {recipe.marginNotes.map((n, i) => (
                  <Text key={i} style={[styles.noteText, { color: colors.text }]}>
                    “{n}”
                  </Text>
                ))}
              </View>
            ) : null}
            {recipe.steps.length > 0 ? (
              <Button label="Start cooking →" onPress={() => setView('steps')} style={styles.start} />
            ) : null}
          </ScrollView>
        ) : step ? (
          <View style={styles.stepView}>
            <Text style={[styles.stepCount, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
              Step {stepIndex + 1} of {recipe.steps.length}
            </Text>
            <ScrollView contentContainerStyle={styles.stepScroll}>
              <Text style={[styles.stepText, { color: colors.text }]} accessibilityRole="text">
                {step.instruction}
              </Text>
            </ScrollView>
            <View style={styles.nav}>
              <Button
                variant="secondary"
                label="← Back"
                disabled={stepIndex === 0}
                onPress={() => setStepIndex((i) => Math.max(0, i - 1))}
                style={styles.navButton}
              />
              <Button
                label={stepIndex === recipe.steps.length - 1 ? 'Done' : 'Next →'}
                disabled={stepIndex === recipe.steps.length - 1}
                onPress={() => setStepIndex((i) => Math.min(recipe.steps.length - 1, i + 1))}
                style={styles.navButton}
              />
            </View>
          </View>
        ) : (
          <Text style={[styles.meta, { color: colors.textMuted }]}>This recipe has no steps.</Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 16 },
  tabs: {},
  scroll: { gap: 18, paddingBottom: 48 },
  meta: { fontSize: 20 },
  notes: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  notesTitle: { fontSize: 20, fontWeight: '700' },
  noteText: { fontSize: 22, fontStyle: 'italic', lineHeight: 30 },
  start: { marginTop: 8, minHeight: 56 },
  stepView: { flex: 1, gap: 12 },
  stepCount: { fontSize: 20, fontWeight: '600' },
  stepScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 12 },
  stepText: { fontSize: 32, lineHeight: 44, fontWeight: '500' },
  nav: { flexDirection: 'row', gap: 12 },
  navButton: { flex: 1, minHeight: 64 },
});
