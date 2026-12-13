import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { makePreview } from '@/capture/imageOps';
import { MAX_PAGES, type CapturePage } from '@/capture/session';
import { deleteFiles, importOriginal, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { PageStrip } from '@/components/PageStrip';
import { newUuid } from '@/lib/ids';
import { previewPath } from '@/lib/scanPaths';
import { useTheme } from '@/theme/useTheme';
import { BOTTOM_CLEARANCE } from '@/theme/layout';

export default function CaptureScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { session, sessionRef, committedRef, committed, dispatch, ensureFresh, discard } = useCaptureSession();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [focused, setFocused] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    ensureFresh();
  }, [ensureFresh]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  // Leaving with unsaved pages asks first, then deletes their files. After a save the
  // pages belong to the recipe (committed), so the guard is off. To let a blocked action
  // through, call repeat(): it lifts the guard first. Dispatching data.action directly
  // would be blocked again and loop.
  usePreventRemove(session.pages.length > 0 && !committed, ({ repeat }) => {
    if (committedRef.current) {
      repeat();
      return;
    }
    const n = sessionRef.current.pages.length;
    Alert.alert('Discard this scan?', `${n} page${n === 1 ? '' : 's'} will be deleted.`, [
      { text: 'Keep scanning', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          discard();
          repeat();
        },
      },
    ]);
  });

  const remaining = MAX_PAGES - session.pages.length;

  /** Copies each source into permanent storage and builds its preview. All-or-nothing per page. */
  const addSources = async (sourceUris: string[]) => {
    const draftId = session.draftId;
    const added: CapturePage[] = [];
    try {
      for (const [i, uri] of sourceUris.entries()) {
        setBusy(`Saving page ${i + 1} of ${sourceUris.length}…`);
        const id = newUuid();
        const orig = await importOriginal(uri, draftId, id);
        const prev = previewPath(draftId, id);
        try {
          const size = await makePreview(orig, prev);
          added.push({
            id,
            originalPath: orig,
            previewPath: prev,
            previewWidth: size.width,
            previewHeight: size.height,
            rotation: 0,
            crop: null,
            processed: null,
          });
        } catch (e) {
          deleteFiles([orig, prev]);
          throw e;
        }
      }
    } catch (e) {
      Alert.alert('Could not add the photo', e instanceof Error ? e.message : String(e));
    } finally {
      if (added.length > 0) dispatch({ type: 'add', pages: added });
      setBusy(null);
    }
  };

  const takePhoto = async () => {
    if (!cameraRef.current || remaining <= 0) return;
    setBusy('Capturing…');
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 1, exif: false });
      await addSources([photo.uri]);
    } catch (e) {
      setBusy(null);
      Alert.alert('Could not take the photo', e instanceof Error ? e.message : String(e));
    }
  };

  const pickFromLibrary = async () => {
    if (remaining <= 0) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: remaining,
      quality: 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled) return;
    await addSources(result.assets.slice(0, remaining).map((a) => a.uri));
  };

  const removePage = (id: string) => {
    const page = session.pages.find((p) => p.id === id);
    if (!page) return;
    dispatch({ type: 'remove', id });
    deleteFiles([page.originalPath, page.previewPath, ...(page.processed ? [page.processed.path] : [])]);
  };

  const cameraBlock = () => {
    if (!permission) return <ActivityIndicator color={colors.primary} />;
    if (!permission.granted) {
      return (
        <View style={styles.permission}>
          <Text style={styles.permissionText}>
            RecipeVault needs the camera to photograph recipe cards. You can also add photos from your library.
          </Text>
          {permission.canAskAgain ? (
            <Button label="Allow camera" onPress={requestPermission} />
          ) : (
            <Button label="Open Settings" onPress={() => void Linking.openSettings()} />
          )}
        </View>
      );
    }
    return (
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={focused}
        animateShutter
        onCameraReady={() => setCameraReady(true)}
        onMountError={(e) => Alert.alert('Camera unavailable', e.message)}
      />
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.camera}>
        {cameraBlock()}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color="#fff" />
            <Text style={styles.busyText}>{busy}</Text>
          </View>
        ) : null}
      </View>

      {session.pages.length > 0 ? (
        <PageStrip
          pages={session.pages.map((p) => ({ key: p.id, uri: uriOf(p.previewPath), rotation: p.rotation }))}
          onPress={(id) => router.push({ pathname: '/capture/page/[id]', params: { id } })}
          onMove={(id, delta) => dispatch({ type: 'move', id, delta })}
          onRemove={removePage}
        />
      ) : (
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          Photograph each side of the card or each notebook page. Tap a page to crop or rotate it.
        </Text>
      )}

      <View
        style={[
          styles.actions,
          {
            paddingBottom: BOTTOM_CLEARANCE + insets.bottom,
            paddingLeft: 12 + insets.left,
            paddingRight: 12 + insets.right,
          },
        ]}
      >
        <Button
          variant="secondary"
          label="Library"
          onPress={pickFromLibrary}
          disabled={!!busy || remaining <= 0}
          accessibilityLabel="Add photos from library"
          style={styles.flex1}
        />
        <Button
          label={remaining <= 0 ? 'Page limit reached' : 'Take photo'}
          onPress={takePhoto}
          disabled={!!busy || !permission?.granted || !cameraReady || remaining <= 0}
          style={styles.flex2}
        />
        <Button
          variant="secondary"
          label={`Next (${session.pages.length})`}
          onPress={() => router.push('/capture/submit')}
          disabled={!!busy || session.pages.length === 0}
          accessibilityLabel={`Continue with ${session.pages.length} pages`}
          style={styles.flex1}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  camera: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  permission: { padding: 24, gap: 16, alignItems: 'center' },
  permissionText: { textAlign: 'center', fontSize: 16, color: '#fff' },
  busy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  busyText: { color: '#fff', fontSize: 15 },
  hint: { padding: 12, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8, padding: 12 },
  flex1: { flex: 1 },
  flex2: { flex: 2 },
});
