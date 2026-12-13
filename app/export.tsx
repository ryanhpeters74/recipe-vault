import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { Segmented } from '@/components/Segmented';
import { useDatabase } from '@/db/DatabaseProvider';
import { createExport, shareExport, type ExportFormat, type ExportRequest } from '@/export/exportService';
import { useTheme } from '@/theme/useTheme';

const FORMATS: { value: ExportFormat; label: string; help: string }[] = [
  {
    value: 'pdf',
    label: 'PDF',
    help: 'A printable page per recipe. Good for printing or sending to family.',
  },
  {
    value: 'markdown',
    label: 'Markdown',
    help: 'Plain text with light formatting. Opens in notes apps and text editors.',
  },
  {
    value: 'json',
    label: 'JSON',
    help: 'Complete, versioned data including confidence and verification state. For backups and other software.',
  },
];

type Status = { state: 'idle' } | { state: 'working' } | { state: 'done'; text: string } | { state: 'error'; text: string };

/** Export one recipe (recipeId param) or the whole cookbook, then open the share sheet. */
export default function ExportScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { recipeId } = useLocalSearchParams<{ recipeId?: string }>();
  const scope: ExportRequest['scope'] =
    recipeId && /^\d+$/.test(recipeId) ? { kind: 'recipe', id: Number(recipeId) } : { kind: 'all' };
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [includeScans, setIncludeScans] = useState(false);
  const [status, setStatus] = useState<Status>({ state: 'idle' });

  const run = async () => {
    setStatus({ state: 'working' });
    try {
      const file = await createExport(db, { scope, format, includeScans });
      await shareExport(file, scope.kind === 'all' ? 'Share cookbook' : 'Share recipe');
      const label = FORMATS.find((f) => f.value === format)!.label;
      setStatus({
        state: 'done',
        text: `Exported ${file.recipeCount} recipe${file.recipeCount === 1 ? '' : 's'} as ${label}.`,
      });
    } catch (e) {
      setStatus({ state: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const help = FORMATS.find((f) => f.value === format)!.help;
  const scansHelp =
    format === 'json'
      ? 'Embeds the untouched original photos, so nothing is lost. Files get large.'
      : 'Adds the cropped scan of every page below the recipe. Files get large.';

  return (
    <>
      <Stack.Screen options={{ title: scope.kind === 'all' ? 'Export cookbook' : 'Export recipe' }} />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]}>
        <Text style={[styles.label, { color: colors.text }]}>Format</Text>
        <Segmented<ExportFormat>
          accessibilityLabel="Export format"
          options={FORMATS.map(({ value, label }) => ({ value, label }))}
          value={format}
          onChange={setFormat}
          disabled={status.state === 'working'}
        />
        <Text style={{ color: colors.textMuted }}>{help}</Text>

        <View style={[styles.switchRow, { borderColor: colors.border }]}>
          <View style={styles.flex}>
            <Text style={[styles.label, { color: colors.text }]}>Include scans</Text>
            <Text style={{ color: colors.textMuted }}>{scansHelp}</Text>
          </View>
          <Switch
            value={includeScans}
            onValueChange={setIncludeScans}
            disabled={status.state === 'working'}
            accessibilityLabel="Include scans"
            trackColor={{ true: colors.primary }}
          />
        </View>

        {status.state === 'working' ? (
          <View style={styles.row}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textMuted }}>Preparing the file…</Text>
          </View>
        ) : (
          <Button label="Export and share" onPress={() => void run()} />
        )}

        {status.state === 'done' ? <Text style={{ color: colors.accent }}>{status.text}</Text> : null}
        {status.state === 'error' ? (
          <View style={[styles.error, { backgroundColor: colors.confidenceLowBg }]} accessibilityRole="alert">
            <Text style={{ color: colors.confidenceLow, fontWeight: '700' }}>Export failed</Text>
            <Text style={{ color: colors.text }} selectable>
              {status.text}
            </Text>
          </View>
        ) : null}

        <Text style={[styles.note, { color: colors.textMuted }]}>
          Exports never include your API keys or proxy token.
        </Text>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  label: { fontSize: 16, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  error: { borderRadius: 12, padding: 12, gap: 6 },
  note: { fontSize: 13, marginTop: 12 },
});
