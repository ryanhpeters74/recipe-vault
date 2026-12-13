import type { Dispatch } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import type { DraftAction, DraftSpan, RecipeDraft } from '@/verify/draft';
import { useTheme } from '@/theme/useTheme';

function where(d: RecipeDraft, s: DraftSpan): string {
  const t = s.target;
  switch (t.kind) {
    case 'top':
      return t.field.replace(/_/g, ' ');
    case 'row': {
      const rows: readonly { key: string }[] =
        t.list === 'ingredients' ? d.ingredients : t.list === 'steps' ? d.steps : d.marginNotes;
      const n = rows.findIndex((r) => r.key === t.rowKey) + 1;
      const noun = t.list === 'ingredients' ? 'Ingredient' : t.list === 'steps' ? 'Step' : 'Margin note';
      return `${noun} ${n}${t.prop ? ` · ${t.prop}` : ''}`;
    }
    case 'detached':
      return `${s.field} (row removed)`;
    case 'unmapped':
      return `${s.field} (not matched to a field)`;
  }
}

/** Every uncertain span the model reported, resolved or not: nothing is hidden. */
export function UncertainSpansPanel({ draft, dispatch }: { draft: RecipeDraft; dispatch: Dispatch<DraftAction> }) {
  const { colors } = useTheme();
  if (draft.spans.length === 0) return null;
  return (
    <View style={[styles.panel, { borderColor: colors.accent, backgroundColor: colors.surface }]}>
      <Text style={[styles.title, { color: colors.accent }]}>Words the model was unsure about</Text>
      {draft.spans.map((s) => (
        <View key={s.key} style={[styles.row, { borderColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.where, { color: colors.text, textDecorationLine: s.resolved ? 'line-through' : 'none' }]}>
              {where(draft, s)}
            </Text>
            <Text style={{ color: colors.textMuted }}>
              Guess: “{s.rawGuess}” · {s.reason}
            </Text>
          </View>
          <Button
            compact
            variant={s.resolved ? 'secondary' : 'primary'}
            label={s.resolved ? 'Reopen' : 'Resolved'}
            accessibilityLabel={s.resolved ? `Reopen: ${where(draft, s)}` : `Mark resolved: ${where(draft, s)}`}
            onPress={() => dispatch({ type: 'setSpanResolved', key: s.key, resolved: !s.resolved })}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  title: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  text: { flex: 1, gap: 2 },
  where: { fontWeight: '600' },
});
