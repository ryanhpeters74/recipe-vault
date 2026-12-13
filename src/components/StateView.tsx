import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { RecipeState } from '@/db/useRecipe';
import { useTheme } from '@/theme/useTheme';

/** Loading / missing / error screens for a recipe route. Returns null when ready. */
export function RecipeStateView({ state }: { state: RecipeState }) {
  const { colors } = useTheme();
  if (state.status === 'ready') return null;
  return (
    <View style={[styles.center, { backgroundColor: colors.background }]}>
      {state.status === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}
      {state.status === 'missing' ? <Text style={{ color: colors.text }}>This recipe no longer exists.</Text> : null}
      {state.status === 'error' ? (
        <>
          <Text style={[styles.title, { color: colors.confidenceLow }]}>Could not load the recipe</Text>
          <Text style={{ color: colors.text }}>{state.message}</Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 17, fontWeight: '600' },
});
