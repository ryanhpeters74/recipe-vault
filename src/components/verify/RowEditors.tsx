import { memo, type Dispatch } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import {
  errorKey,
  rowFlag,
  type DraftAction,
  type DraftErrors,
  type DraftIngredient,
  type DraftNote,
  type DraftSpan,
  type DraftStep,
} from '@/verify/draft';
import { useTheme } from '@/theme/useTheme';
import { ConfidenceField } from './ConfidenceField';
import { Field } from './Field';

type RowList = 'ingredients' | 'steps' | 'marginNotes';

interface ControlsProps {
  list: RowList;
  rowKey: string;
  index: number;
  count: number;
  noun: string;
  dispatch: Dispatch<DraftAction>;
  /** Shown only when the row still needs verifying. */
  verify?: { list: 'ingredients' | 'steps'; needed: boolean; verified: boolean };
}

function RowControls({ list, rowKey, index, count, noun, dispatch, verify }: ControlsProps) {
  const n = index + 1;
  return (
    <View style={styles.controls}>
      {verify && (verify.needed || verify.verified) ? (
        <Button
          compact
          variant={verify.verified ? 'secondary' : 'primary'}
          label={verify.verified ? '✓ Verified' : 'Mark verified'}
          accessibilityLabel={verify.verified ? `Unmark ${noun} ${n} as verified` : `Mark ${noun} ${n} as verified`}
          onPress={() => dispatch({ type: 'setVerified', list: verify.list, key: rowKey, verified: !verify.verified })}
        />
      ) : null}
      <View style={styles.spacer} />
      <Button compact variant="ghost" label="↑" accessibilityLabel={`Move ${noun} ${n} up`} disabled={index === 0} onPress={() => dispatch({ type: 'moveRow', list, key: rowKey, delta: -1 })} />
      <Button compact variant="ghost" label="↓" accessibilityLabel={`Move ${noun} ${n} down`} disabled={index === count - 1} onPress={() => dispatch({ type: 'moveRow', list, key: rowKey, delta: 1 })} />
      <Button compact variant="danger" label="Remove" accessibilityLabel={`Remove ${noun} ${n}`} onPress={() => dispatch({ type: 'removeRow', list, key: rowKey })} />
    </View>
  );
}

interface IngredientProps {
  row: DraftIngredient;
  index: number;
  count: number;
  spans: readonly DraftSpan[];
  errors: DraftErrors;
  dispatch: Dispatch<DraftAction>;
}

export const IngredientRow = memo(function IngredientRow({ row, index, count, spans, errors, dispatch }: IngredientProps) {
  const { colors } = useTheme();
  const level = rowFlag(row);
  const update = (patch: Partial<Pick<DraftIngredient, 'quantity' | 'unit' | 'item' | 'notes'>>) =>
    dispatch({ type: 'updateIngredient', key: row.key, patch });
  const error = errors[errorKey.ingredient(row.key, 'item')];
  return (
    <ConfidenceField level={level} spans={spans} error={error}>
      <Text style={[styles.rowTitle, { color: colors.textMuted }]}>Ingredient {index + 1}</Text>
      <View style={styles.line}>
        <Field dense flex={1} label="Qty" value={row.quantity} onChangeText={(v) => update({ quantity: v })} placeholder="1 ½" />
        <Field dense flex={1} label="Unit" value={row.unit} onChangeText={(v) => update({ unit: v })} placeholder="cup" />
        <Field dense flex={2.4} label="Item" value={row.item} onChangeText={(v) => update({ item: v })} placeholder="flour" />
      </View>
      <Field dense label="Notes" value={row.notes} onChangeText={(v) => update({ notes: v })} placeholder="sifted" />
      <RowControls
        list="ingredients"
        rowKey={row.key}
        index={index}
        count={count}
        noun="ingredient"
        dispatch={dispatch}
        verify={{ list: 'ingredients', needed: level !== null, verified: row.verified && row.confidence !== 'high' }}
      />
    </ConfidenceField>
  );
});

interface StepProps {
  row: DraftStep;
  index: number;
  count: number;
  spans: readonly DraftSpan[];
  errors: DraftErrors;
  dispatch: Dispatch<DraftAction>;
}

export const StepRow = memo(function StepRow({ row, index, count, spans, errors, dispatch }: StepProps) {
  const level = rowFlag(row);
  return (
    <ConfidenceField level={level} spans={spans} error={errors[errorKey.step(row.key)]}>
      <Field
        label={`Step ${index + 1}`}
        value={row.instruction}
        onChangeText={(v) => dispatch({ type: 'updateStep', key: row.key, instruction: v })}
        multiline
      />
      <RowControls
        list="steps"
        rowKey={row.key}
        index={index}
        count={count}
        noun="step"
        dispatch={dispatch}
        verify={{ list: 'steps', needed: level !== null, verified: row.verified && row.confidence !== 'high' }}
      />
    </ConfidenceField>
  );
});

interface NoteProps {
  row: DraftNote;
  index: number;
  count: number;
  spans: readonly DraftSpan[];
  errors: DraftErrors;
  dispatch: Dispatch<DraftAction>;
}

export const NoteRow = memo(function NoteRow({ row, index, count, spans, errors, dispatch }: NoteProps) {
  return (
    <ConfidenceField level={null} spans={spans} error={errors[errorKey.note(row.key)]}>
      <Field
        label={`Margin note ${index + 1}`}
        value={row.text}
        onChangeText={(v) => dispatch({ type: 'updateNote', key: row.key, text: v })}
        multiline
      />
      <RowControls list="marginNotes" rowKey={row.key} index={index} count={count} noun="note" dispatch={dispatch} />
    </ConfidenceField>
  );
});

const styles = StyleSheet.create({
  rowTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  line: { flexDirection: 'row', gap: 8 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  spacer: { flex: 1 },
});
