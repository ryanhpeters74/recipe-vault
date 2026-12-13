import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/Button';
import { useDatabase } from '@/db/DatabaseProvider';
import { deleteTag, listTags, renameTag, type TagWithCount } from '@/db/tagsRepo';
import { useTheme } from '@/theme/useTheme';

/** Browse tags: tap to filter the cookbook; rename or delete a tag across all recipes. */
export default function TagsScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  const [tags, setTags] = useState<TagWithCount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const load = useCallback(() => {
    listTags(db)
      .then((t) => {
        setTags(t);
        setLoaded(true);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [db]);

  useFocusEffect(load);

  const commitRename = async () => {
    if (!editing) return;
    try {
      await renameTag(db, editing.id, editing.name);
      setEditing(null);
      load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/UNIQUE/i.test(msg) ? `A tag named “${editing.name.trim()}” already exists.` : msg);
    }
  };

  const confirmDelete = (t: TagWithCount) =>
    Alert.alert(
      `Delete “${t.name}”?`,
      t.recipeCount === 0
        ? 'No recipes use this tag.'
        : `It will be removed from ${t.recipeCount} recipe${t.recipeCount === 1 ? '' : 's'}. The recipes are kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteTag(db, t.id)
              .then(load)
              .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
          },
        },
      ],
    );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {error ? <Text style={[styles.error, { color: colors.confidenceLow }]}>{error}</Text> : null}
      <FlatList
        data={tags}
        keyExtractor={(t) => String(t.id)}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loaded ? (
            <Text style={[styles.empty, { color: colors.textMuted }]}>
              No tags yet. Add tags while verifying or editing a recipe.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) =>
          editing?.id === item.id ? (
            <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.accent }]}>
              <TextInput
                value={editing.name}
                onChangeText={(name) => setEditing({ id: item.id, name })}
                autoFocus
                onSubmitEditing={() => void commitRename()}
                returnKeyType="done"
                accessibilityLabel={`New name for ${item.name}`}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              />
              <Button compact label="Save" onPress={() => void commitRename()} disabled={!/\S/.test(editing.name)} />
              <Button compact variant="ghost" label="Cancel" onPress={() => setEditing(null)} />
            </View>
          ) : (
            <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Pressable
                style={styles.main}
                onPress={() => router.navigate({ pathname: '/', params: { tagId: String(item.id) } })}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.recipeCount} recipe${item.recipeCount === 1 ? '' : 's'}. Shows them in the cookbook.`}
              >
                <Text style={[styles.name, { color: colors.text }]}>{item.name}</Text>
                <Text style={{ color: colors.textMuted }}>
                  {item.recipeCount} recipe{item.recipeCount === 1 ? '' : 's'}
                </Text>
              </Pressable>
              <Button compact variant="ghost" label="Rename" onPress={() => setEditing({ id: item.id, name: item.name })} />
              <Button compact variant="ghost" label="Delete" onPress={() => confirmDelete(item)} />
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  error: { paddingHorizontal: 16, paddingTop: 12 },
  list: { padding: 16, gap: 8 },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  main: { flex: 1, gap: 2, paddingVertical: 4 },
  name: { fontSize: 17, fontWeight: '600' },
  input: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16 },
});
