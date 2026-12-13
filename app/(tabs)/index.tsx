import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { useDatabase } from '@/db/DatabaseProvider';
import { listRecipes } from '@/db/recipesRepo';
import type { RecipeSummary } from '@/db/types';
import { useTheme } from '@/theme/useTheme';

/** Cookbook list. Search arrives in Phase 4. */
export default function CookbookScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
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
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {error ? <Text style={{ color: colors.confidenceLow }}>{error}</Text> : null}
      <FlatList
        data={recipes}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.textMuted }]}>
            No recipes yet. Tap “Scan a recipe” to photograph your first card.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: String(item.id) } })}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}${item.status === 'needs_review' ? ', needs review' : ''}`}
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <View style={styles.rowText}>
              <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
              {item.sourceAttribution ? (
                <Text style={{ color: colors.textMuted }}>{item.sourceAttribution}</Text>
              ) : null}
            </View>
            {item.status === 'needs_review' ? (
              <Text style={[styles.badge, { color: colors.confidenceMedium, borderColor: colors.confidenceMedium }]}>
                Needs review
              </Text>
            ) : null}
          </Pressable>
        )}
      />
      <Button label="＋ Scan a recipe" onPress={() => router.push('/capture')} style={styles.fab} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 96 },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 16 },
  row: {
    padding: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowText: { flex: 1, gap: 2 },
  title: { fontSize: 17, fontWeight: '600' },
  badge: { fontSize: 12, fontWeight: '700', borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  fab: { position: 'absolute', left: 16, right: 16, bottom: 16 },
});
