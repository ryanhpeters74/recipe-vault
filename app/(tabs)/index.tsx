import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useDatabase } from '@/db/DatabaseProvider';
import { listRecipes } from '@/db/recipesRepo';
import type { RecipeSummary } from '@/db/types';
import { useTheme } from '@/theme/useTheme';

/** Phase 2 placeholder: proves the DB is wired. Search and capture arrive in Phases 3–4. */
export default function CookbookScreen() {
  const db = useDatabase();
  const theme = useTheme();
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      listRecipes(db)
        .then((r) => {
          setRecipes(r);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [db]),
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      {error ? <Text style={{ color: theme.colors.confidenceLow }}>{error}</Text> : null}
      <FlatList
        data={recipes}
        keyExtractor={(r) => String(r.id)}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: theme.colors.textMuted }]}>
            No recipes yet. Scanning arrives in the next phase.
          </Text>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Text style={[styles.title, { color: theme.colors.text }]}>{item.title}</Text>
            {item.sourceAttribution ? (
              <Text style={{ color: theme.colors.textMuted }}>{item.sourceAttribution}</Text>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 16 },
  row: { padding: 16, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '600' },
});
