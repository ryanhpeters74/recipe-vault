import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDatabase } from '@/db/DatabaseProvider';
import { getProviderConfig } from '@/db/settingsRepo';
import type { ProviderConfig } from '@/schemas/providerConfig';
import { useTheme } from '@/theme/useTheme';

/** Phase 2 placeholder: shows the active provider config. Key entry UI arrives with Phase 4. */
export default function SettingsScreen() {
  const db = useDatabase();
  const theme = useTheme();
  const [config, setConfig] = useState<ProviderConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      getProviderConfig(db)
        .then(setConfig)
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [db]),
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text style={[styles.heading, { color: theme.colors.text }]}>Vision provider</Text>
      {error ? <Text style={{ color: theme.colors.confidenceLow }}>{error}</Text> : null}
      {config ? (
        <Text style={{ color: theme.colors.textMuted }}>
          {config.mode === 'direct'
            ? `Direct (on-device key): ${config.provider} · ${config.model}`
            : `Proxy: ${config.baseUrl}`}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 8 },
  heading: { fontSize: 17, fontWeight: '600' },
});
