import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/Button';
import { useDatabase } from '@/db/DatabaseProvider';
import { listRecipes } from '@/db/recipesRepo';
import { buildFtsQuery, searchRecipes } from '@/db/search';
import { listTags } from '@/db/tagsRepo';
import type { RecipeSummary } from '@/db/types';
import { useTheme } from '@/theme/useTheme';

const SEARCH_DEBOUNCE_MS = 200;

/** Cookbook: every recipe, full-text search (FTS5), and an optional tag filter from the Tags tab. */
export default function CookbookScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ tagId?: string }>();
  const tagId = params.tagId && /^\d+$/.test(params.tagId) ? Number(params.tagId) : undefined;
  const [tagName, setTagName] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text]);

  const searching = buildFtsQuery(debounced) !== null;

  const load = useCallback(() => {
    const mine = ++seq.current;
    const q = buildFtsQuery(debounced) !== null ? searchRecipes(db, debounced, { tagId }) : listRecipes(db, { tagId });
    q.then((r) => {
      if (mine !== seq.current) return; // a newer query superseded this one
      setRecipes(r);
      setLoaded(true);
      setError(null);
    }).catch((e: unknown) => {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    });
    if (tagId !== undefined) {
      listTags(db)
        .then((tags) => setTagName(tags.find((t) => t.id === tagId)?.name ?? null))
        .catch(() => setTagName(null));
    } else setTagName(null);
  }, [db, debounced, tagId]);

  // Re-query on focus (recipes may have changed) and whenever the query changes.
  useFocusEffect(load);

  const empty = !loaded
    ? null
    : searching
      ? `No recipes match “${debounced.trim()}”${tagName ? ` in ${tagName}` : ''}.`
      : tagId !== undefined
        ? 'No recipes with this tag.'
        : 'No recipes yet. Tap “Scan a recipe” to photograph your first card.';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.searchBar}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Search titles, ingredients, steps, notes, tags"
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search recipes"
          style={[styles.search, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]}
        />
        {tagId !== undefined ? (
          <View style={styles.filterRow}>
            <Text style={{ color: colors.textMuted }}>Tag:</Text>
            <Pressable
              onPress={() => router.setParams({ tagId: undefined })}
              accessibilityRole="button"
              accessibilityLabel={`Remove tag filter ${tagName ?? ''}`}
              style={[styles.filterChip, { borderColor: colors.accent }]}
            >
              <Text style={{ color: colors.accent, fontWeight: '600' }}>{tagName ?? '…'}  ✕</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      {error ? <Text style={[styles.error, { color: colors.confidenceLow }]}>{error}</Text> : null}
      <FlatList
        data={recipes}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={empty ? <Text style={[styles.empty, { color: colors.textMuted }]}>{empty}</Text> : undefined}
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
              {item.sourceAttribution ? <Text style={{ color: colors.textMuted }}>{item.sourceAttribution}</Text> : null}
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
  searchBar: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  search: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterChip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  error: { paddingHorizontal: 16, paddingTop: 8 },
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
