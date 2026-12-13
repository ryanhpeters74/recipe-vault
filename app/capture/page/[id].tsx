import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import {
  isFullRect,
  rotateClockwise,
  rotateCounterClockwise,
  rotateRectClockwise,
  rotateRectCounterClockwise,
  type NRect,
  type Rotation,
} from '@/capture/geometry';
import { uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { CropOverlay } from '@/components/CropOverlay';
import { useTheme } from '@/theme/useTheme';
import { BOTTOM_CLEARANCE } from '@/theme/layout';

/** Crop and rotate one page. Changes apply only on "Done". */
export default function PageEditorScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, dispatch } = useCaptureSession();
  const index = session.pages.findIndex((p) => p.id === id);
  const page = session.pages[index];

  const [rotation, setRotation] = useState<Rotation>(page?.rotation ?? 0);
  const [crop, setCrop] = useState<NRect | null>(page?.crop ?? null);
  const onCropChange = useCallback((r: NRect) => setCrop(isFullRect(r) ? null : r), []);

  if (!page) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text }}>This page no longer exists.</Text>
        <Button label="Back" onPress={() => router.back()} />
      </View>
    );
  }

  // The crop rect turns with the image so it keeps framing the same part of the page.
  const turn = (dir: 'cw' | 'ccw') => {
    setRotation((r) => (dir === 'cw' ? rotateClockwise(r) : rotateCounterClockwise(r)));
    setCrop((c) => (c === null ? null : dir === 'cw' ? rotateRectClockwise(c) : rotateRectCounterClockwise(c)));
  };

  const done = () => {
    dispatch({ type: 'edit', id: page.id, rotation, crop });
    router.back();
  };

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingBottom: BOTTOM_CLEARANCE + insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <Text style={[styles.title, { color: colors.textMuted }]}>
        Page {index + 1} of {session.pages.length}
      </Text>
      <View style={styles.editor}>
        <CropOverlay
          previewUri={uriOf(page.previewPath)}
          previewWidth={page.previewWidth}
          previewHeight={page.previewHeight}
          rotation={rotation}
          crop={crop}
          onChange={onCropChange}
        />
      </View>
      <View style={styles.row}>
        <Button variant="secondary" label="⟲ Left" accessibilityLabel="Rotate left 90 degrees" onPress={() => turn('ccw')} style={styles.flex1} />
        <Button variant="secondary" label="Reset crop" onPress={() => setCrop(null)} disabled={crop === null} style={styles.flex1} />
        <Button variant="secondary" label="Right ⟳" accessibilityLabel="Rotate right 90 degrees" onPress={() => turn('cw')} style={styles.flex1} />
      </View>
      <View style={styles.row}>
        <Button variant="ghost" label="Cancel" onPress={() => router.back()} style={styles.flex1} />
        <Button label="Done" onPress={done} style={styles.flex2} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  title: { textAlign: 'center', paddingVertical: 6 },
  editor: { flex: 1 },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
});
