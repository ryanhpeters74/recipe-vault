import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';

/** Phase 2 placeholder. */
export default function TagsScreen() {
  const theme = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text style={{ color: theme.colors.textMuted }}>Tag browsing arrives in Phase 4.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
