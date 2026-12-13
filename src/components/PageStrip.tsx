import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';

export interface StripPage {
  key: string;
  uri: string;
  /** Applied to the thumbnail so it matches the page's current rotation. */
  rotation?: number;
}

interface Props {
  pages: readonly StripPage[];
  selectedKey?: string | null;
  onPress: (key: string, index: number) => void;
  /** When given, each thumbnail shows move-left, move-right and remove controls. */
  onMove?: (key: string, delta: -1 | 1) => void;
  onRemove?: (key: string) => void;
}

export function PageStrip({ pages, selectedKey, onPress, onMove, onRemove }: Props) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal contentContainerStyle={styles.row} showsHorizontalScrollIndicator={false}>
      {pages.map((p, i) => {
        const selected = p.key === selectedKey;
        return (
          <View key={p.key} style={styles.item}>
            <Pressable
              onPress={() => onPress(p.key, i)}
              accessibilityRole="button"
              accessibilityLabel={`Page ${i + 1} of ${pages.length}`}
              accessibilityState={{ selected }}
              style={[styles.thumbWrap, { borderColor: selected ? colors.accent : colors.border }]}
            >
              <Image
                source={{ uri: p.uri }}
                style={[styles.thumb, p.rotation ? { transform: [{ rotate: `${p.rotation}deg` }] } : null]}
                resizeMode="contain"
              />
              <Text style={[styles.badge, { backgroundColor: colors.primary, color: colors.onPrimary }]}>{i + 1}</Text>
            </Pressable>
            {onMove || onRemove ? (
              <View style={styles.controls}>
                {onMove ? (
                  <Control label="‹" a11y={`Move page ${i + 1} earlier`} disabled={i === 0} onPress={() => onMove(p.key, -1)} />
                ) : null}
                {onRemove ? <Control label="✕" a11y={`Remove page ${i + 1}`} onPress={() => onRemove(p.key)} danger /> : null}
                {onMove ? (
                  <Control
                    label="›"
                    a11y={`Move page ${i + 1} later`}
                    disabled={i === pages.length - 1}
                    onPress={() => onMove(p.key, 1)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

function Control({
  label,
  a11y,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  a11y: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={[styles.control, { backgroundColor: colors.surface, borderColor: colors.border, opacity: disabled ? 0.3 : 1 }]}
    >
      <Text style={{ color: danger ? colors.confidenceLow : colors.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  item: { alignItems: 'center', gap: 6 },
  thumbWrap: { width: 72, height: 92, borderWidth: 2, borderRadius: 8, overflow: 'hidden', backgroundColor: '#000' },
  thumb: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    left: 4,
    top: 4,
    minWidth: 20,
    textAlign: 'center',
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '700',
    overflow: 'hidden',
  },
  controls: { flexDirection: 'row', gap: 4 },
  control: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
