import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import { useTheme } from '@/theme/useTheme';

interface Props {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  flex?: number;
  /** Visually smaller label, for dense rows. */
  dense?: boolean;
}

export function Field({ label, value, onChangeText, placeholder, multiline, keyboardType, flex, dense }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.wrap, flex !== undefined && { flex }]}>
      <Text style={[styles.label, dense && styles.denseLabel, { color: colors.textMuted }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        accessibilityLabel={label}
        autoCorrect={false}
        style={[
          styles.input,
          multiline && styles.multiline,
          { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4, minWidth: 0 },
  label: { fontSize: 13, fontWeight: '600' },
  denseLabel: { fontSize: 11 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
    minHeight: 42,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
});
