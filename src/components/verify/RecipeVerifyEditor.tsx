import { usePreventRemove } from 'expo-router';
import { useMemo, useReducer, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { PageStrip } from '@/components/PageStrip';
import { ZoomableImage } from '@/components/ZoomableImage';
import type { RecipeInput } from '@/schemas/recipe';
import {
  draftReducer,
  errorKey,
  openSpansForRow,
  openSpansForTop,
  reviewSummary,
  toRecipeInput,
  type DraftErrors,
  type RecipeDraft,
  type TopDraftField,
} from '@/verify/draft';
import { useTheme } from '@/theme/useTheme';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { ConfidenceField } from './ConfidenceField';
import { Field } from './Field';
import { IngredientRow, NoteRow, StepRow } from './RowEditors';
import { UncertainSpansPanel } from './UncertainSpansPanel';

export interface VerifyPage {
  key: string;
  uri: string;
}

type Mode = 'split' | 'scan' | 'fields';

interface Props {
  initialDraft: RecipeDraft;
  pages: readonly VerifyPage[];
  saveLabel: string;
  /** Persist the validated input. Throw to report failure; the draft is kept. */
  onSave: (input: RecipeInput) => Promise<void>;
  /** Called after a successful save, once the unsaved-changes guard is off. */
  onSaved: () => void;
}

/**
 * The cursive verification screen: the scan (pinch-zoomable) and the editable fields,
 * side by side, stacked, or as tabs. Fields the model was unsure about are highlighted
 * until the user verifies them.
 */
export function RecipeVerifyEditor({ initialDraft, pages, saveLabel, onSave, onSaved }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;

  const [draft, dispatch] = useReducer(draftReducer, initialDraft);
  const [mode, setMode] = useState<Mode>('split');
  const [pageIndex, setPageIndex] = useState(0);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tagText, setTagText] = useState(initialDraft.tags.join(', '));

  const page = pages[Math.min(pageIndex, pages.length - 1)];
  const summary = reviewSummary(draft);

  // Unsaved-changes guard, off once the recipe is saved (or the edits are discarded).
  // A blocked action is let through with repeat(), which lifts the guard first:
  // dispatching data.action directly is blocked again and loops, freezing the app.
  const [left, setLeft] = useState(false);
  const [initialJson] = useState(() => JSON.stringify(initialDraft));
  const dirty = useMemo(
    () => JSON.stringify(draft) !== initialJson || tagText !== initialDraft.tags.join(', '),
    [draft, initialJson, tagText, initialDraft.tags],
  );
  const disableLeaveGuard = usePreventRemove(dirty && !left, ({ repeat }) => {
    Alert.alert('Discard changes?', 'Your edits to this recipe have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setLeft(true);
          repeat();
        },
      },
    ]);
  });

  const setTop = (field: TopDraftField) => (value: string) => dispatch({ type: 'setTop', field, value });

  const commitTags = (text: string) => {
    const tags = text
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    dispatch({ type: 'setTags', tags });
    return tags;
  };

  const save = async () => {
    const tags = commitTags(tagText);
    const result = toRecipeInput({ ...draft, tags });
    if (!result.ok) {
      setErrors(result.errors);
      setMode((m) => (m === 'scan' ? 'fields' : m));
      const n = Object.keys(result.errors).length;
      Alert.alert('Check the highlighted fields', `${n} field${n === 1 ? ' needs' : 's need'} fixing before saving.`);
      return;
    }
    setErrors({});
    setSaveError(null);
    setSaving(true);
    let saved = false;
    try {
      await onSave(result.input);
      saved = true;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setSaveError(message);
      Alert.alert('Could not save', message);
    } finally {
      setSaving(false);
    }
    if (saved) {
      // Saved: leaving must not ask. Lift the guard before navigating away.
      setLeft(true);
      disableLeaveGuard();
      try {
        onSaved();
      } catch (e) {
        // The recipe is already saved; only leaving the screen failed.
        Alert.alert('Saved, but could not open it', e instanceof Error ? e.message : String(e));
      }
    }
  };

  const topField = (field: TopDraftField, label: string, opts: { placeholder?: string; numeric?: boolean } = {}) => (
    <ConfidenceField level={null} spans={openSpansForTop(draft, field)} error={errors[errorKey.top(field)]}>
      <Field
        label={label}
        value={draft[field]}
        onChangeText={setTop(field)}
        placeholder={opts.placeholder}
        keyboardType={opts.numeric ? 'number-pad' : 'default'}
      />
    </ConfidenceField>
  );

  const scanPane = page ? (
    <View style={styles.scanPane}>
      <ZoomableImage key={page.uri} uri={page.uri} accessibilityLabel={`Scan, page ${pageIndex + 1} of ${pages.length}`} />
      {pages.length > 1 ? (
        <View style={[styles.stripOverlay, { backgroundColor: colors.background }]}>
          <PageStrip pages={pages} selectedKey={page.key} onPress={(_k, i) => setPageIndex(i)} />
        </View>
      ) : null}
    </View>
  ) : (
    <View style={[styles.scanPane, styles.center]}>
      <Text style={{ color: colors.textMuted }}>No scan for this recipe.</Text>
    </View>
  );

  const fieldsPane = (
    <ScrollView
      style={styles.fieldsPane}
      contentContainerStyle={styles.fieldsContent}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View
        style={[
          styles.summary,
          {
            backgroundColor: summary.flaggedRows + summary.openSpans > 0 ? colors.confidenceMediumBg : colors.surface,
            borderColor: colors.border,
          },
        ]}
        accessibilityRole="summary"
      >
        <Text style={{ color: colors.text, fontWeight: '600' }}>
          {summary.flaggedRows + summary.openSpans === 0
            ? '✓ Nothing left to check'
            : `${summary.flaggedRows} line${summary.flaggedRows === 1 ? '' : 's'} to check · ${summary.openSpans} unsure word${summary.openSpans === 1 ? '' : 's'}`}
        </Text>
      </View>

      {errors[errorKey.form()] ? <Text style={{ color: colors.confidenceLow }}>{errors[errorKey.form()]}</Text> : null}

      {topField('title', 'Title', { placeholder: 'Grandma’s apple cake' })}
      {topField('sourceAttribution', 'Written by / date', { placeholder: 'Rose, 1962' })}
      <View style={styles.line}>
        <View style={styles.flex1}>{topField('servings', 'Servings', { placeholder: '8' })}</View>
        <View style={styles.flex1}>{topField('prepTime', 'Prep (min)', { numeric: true })}</View>
        <View style={styles.flex1}>{topField('cookTime', 'Cook (min)', { numeric: true })}</View>
      </View>

      <Section title="Ingredients" onAdd={() => dispatch({ type: 'addRow', list: 'ingredients' })} addLabel="Add ingredient">
        {draft.ingredients.map((row, i) => (
          <IngredientRow
            key={row.key}
            row={row}
            index={i}
            count={draft.ingredients.length}
            spans={openSpansForRow(draft, 'ingredients', row.key)}
            errors={errors}
            dispatch={dispatch}
          />
        ))}
      </Section>

      <Section title="Steps" onAdd={() => dispatch({ type: 'addRow', list: 'steps' })} addLabel="Add step">
        {draft.steps.map((row, i) => (
          <StepRow
            key={row.key}
            row={row}
            index={i}
            count={draft.steps.length}
            spans={openSpansForRow(draft, 'steps', row.key)}
            errors={errors}
            dispatch={dispatch}
          />
        ))}
      </Section>

      <Section title="Margin notes" onAdd={() => dispatch({ type: 'addRow', list: 'marginNotes' })} addLabel="Add note">
        {draft.marginNotes.map((row, i) => (
          <NoteRow
            key={row.key}
            row={row}
            index={i}
            count={draft.marginNotes.length}
            spans={openSpansForRow(draft, 'marginNotes', row.key)}
            errors={errors}
            dispatch={dispatch}
          />
        ))}
      </Section>

      <ConfidenceField level={null} spans={[]} error={errors[errorKey.tags()]}>
        <Field label="Tags (comma separated)" value={tagText} onChangeText={setTagText} placeholder="Dessert, Holidays" />
      </ConfidenceField>

      <UncertainSpansPanel draft={draft} dispatch={dispatch} />

      {saveError ? (
        <Text style={{ color: colors.confidenceLow }} accessibilityRole="alert" selectable>
          Could not save: {saveError}
        </Text>
      ) : null}
      <Button label={saving ? 'Saving…' : saveLabel} onPress={save} disabled={saving} />
    </ScrollView>
  );

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <View style={[styles.modes, { borderColor: colors.border }]} accessibilityRole="tablist">
        {(['split', 'scan', 'fields'] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
            style={[styles.mode, mode === m && { backgroundColor: colors.primary }]}
          >
            <Text style={{ color: mode === m ? colors.onPrimary : colors.text, fontWeight: '600' }}>
              {m === 'split' ? 'Side by side' : m === 'scan' ? 'Scan' : 'Fields'}
            </Text>
          </Pressable>
        ))}
      </View>
      {mode === 'scan' ? (
        scanPane
      ) : mode === 'fields' ? (
        fieldsPane
      ) : (
        <View style={[styles.split, landscape && styles.splitRow]}>
          <View style={landscape ? styles.flex1 : styles.splitScan}>{scanPane}</View>
          <View style={styles.flex1}>{fieldsPane}</View>
        </View>
      )}
    </View>
  );
}

function Section({
  title,
  children,
  onAdd,
  addLabel,
}: {
  title: string;
  children: React.ReactNode;
  onAdd: () => void;
  addLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
      <Button variant="secondary" label={`+ ${addLabel}`} onPress={onAdd} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  modes: { flexDirection: 'row', margin: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, overflow: 'hidden' },
  mode: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  split: { flex: 1 },
  splitRow: { flexDirection: 'row' },
  splitScan: { height: '42%' },
  scanPane: { flex: 1 },
  stripOverlay: { opacity: 0.95 },
  center: { alignItems: 'center', justifyContent: 'center' },
  fieldsPane: { flex: 1 },
  fieldsContent: { padding: 12, gap: 12, paddingBottom: 48 + BOTTOM_CLEARANCE },
  summary: { borderRadius: 10, padding: 10, borderWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', gap: 8 },
  flex1: { flex: 1 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 8 },
});
