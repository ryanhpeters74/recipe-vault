import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Ingredient } from '@/db/types';
import { MULTIPLIERS, multiplierLabel, scaleIngredientQuantity, type Multiplier } from '@/lib/quantity';
import { useTheme } from '@/theme/useTheme';
import { Segmented } from './Segmented';

export function MultiplierPicker({ value, onChange, large }: { value: Multiplier; onChange(m: Multiplier): void; large?: boolean }) {
  return (
    <Segmented
      accessibilityLabel="Serving size multiplier"
      options={MULTIPLIERS.map((m) => ({
        value: m,
        label: multiplierLabel(m),
        accessibilityLabel: m === 0.5 ? 'Half quantity' : m === 1 ? 'Original quantity' : `${m} times quantity`,
      }))}
      value={value}
      onChange={onChange}
      large={large}
    />
  );
}

export function parseMultiplier(param: string | undefined): Multiplier {
  const n = Number(param);
  return (MULTIPLIERS as readonly number[]).includes(n) ? (n as Multiplier) : 1;
}

interface Props {
  ingredients: readonly Ingredient[];
  factor: Multiplier;
  large?: boolean;
  /** When given, rows are tappable checkboxes (Cook Mode). */
  checked?: ReadonlySet<number>;
  onToggle?(id: number): void;
}

/** Ingredients at the chosen multiplier. Quantities that cannot be scaled are flagged, never guessed. */
export function ScaledIngredients({ ingredients, factor, large, checked, onToggle }: Props) {
  const { colors } = useTheme();
  const text = large ? styles.largeText : styles.text;
  if (ingredients.length === 0) return <Text style={[text, { color: colors.textMuted }]}>None</Text>;
  return (
    <View style={large ? styles.largeList : styles.list}>
      {ingredients.map((i) => {
        const q = scaleIngredientQuantity(i.quantity, factor);
        const line = [q.text, i.unit, i.item].filter((p): p is string => p !== null && /\S/.test(p)).join(' ');
        const done = checked?.has(i.id) ?? false;
        const body = (
          <Text style={[text, { color: done ? colors.textMuted : colors.text }, done && styles.done]}>
            {onToggle ? (done ? '☑ ' : '☐ ') : '• '}
            {line}
            {i.notes ? <Text style={{ color: colors.textMuted }}>, {i.notes}</Text> : null}
            {q.unscalable ? <Text style={[styles.flag, { color: colors.confidenceMedium }]}>  (adjust by hand)</Text> : null}
          </Text>
        );
        return onToggle ? (
          <Pressable
            key={i.id}
            onPress={() => onToggle(i.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done }}
            style={styles.row}
          >
            {body}
          </Pressable>
        ) : (
          <View key={i.id}>{body}</View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4 },
  largeList: { gap: 14 },
  row: { minHeight: 48, justifyContent: 'center' },
  text: { fontSize: 17, lineHeight: 25 },
  largeText: { fontSize: 26, lineHeight: 36 },
  done: { textDecorationLine: 'line-through' },
  flag: { fontSize: 14, fontWeight: '600' },
});
