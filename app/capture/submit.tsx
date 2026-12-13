import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { renderProcessed } from '@/capture/imageOps';
import { isProcessedCurrent } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { PageStrip } from '@/components/PageStrip';
import { processedPath } from '@/lib/scanPaths';
import { useTheme } from '@/theme/useTheme';

type Status = { state: 'processing'; done: number; total: number } | { state: 'ready' } | { state: 'error'; message: string };

/** Renders every page's final (rotated + cropped) image, then offers the next step. */
export default function SubmitScreen() {
  const { colors } = useTheme();
  const { session, sessionRef, dispatch } = useCaptureSession();
  const [status, setStatus] = useState<Status>({ state: 'processing', done: 0, total: 0 });
  const running = useRef(false);

  const processAll = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      const s = sessionRef.current;
      const todo = s.pages.filter((p) => !isProcessedCurrent(p));
      for (const [i, page] of todo.entries()) {
        setStatus({ state: 'processing', done: i, total: todo.length });
        const dest = processedPath(s.draftId, page.id, Date.now());
        const size = await renderProcessed(page.originalPath, page.rotation, page.crop, dest);
        if (page.processed) deleteFiles([page.processed.path]);
        dispatch({
          type: 'processed',
          id: page.id,
          processed: { path: dest, width: size.width, height: size.height, rotation: page.rotation, crop: page.crop },
        });
      }
      setStatus({ state: 'ready' });
    } catch (e) {
      setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      running.current = false;
    }
  }, [sessionRef, dispatch]);

  // Runs on arrival and again after returning from the page editor.
  useFocusEffect(
    useCallback(() => {
      void processAll();
    }, [processAll]),
  );

  const allReady = session.pages.length > 0 && session.pages.every(isProcessedCurrent);

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {session.pages.length} page{session.pages.length === 1 ? '' : 's'}
      </Text>
      <PageStrip
        pages={session.pages.map((p) => ({
          key: p.id,
          uri: p.processed && isProcessedCurrent(p) ? uriOf(p.processed.path) : uriOf(p.previewPath),
          rotation: p.processed && isProcessedCurrent(p) ? 0 : p.rotation,
        }))}
        onPress={(id) => router.push({ pathname: '/capture/page/[id]', params: { id } })}
      />

      {status.state === 'processing' ? (
        <View style={styles.status}>
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.textMuted }}>
            Preparing page {Math.min(status.done + 1, Math.max(status.total, 1))} of {Math.max(status.total, 1)}…
          </Text>
        </View>
      ) : null}

      {status.state === 'error' ? (
        <View style={[styles.errorBox, { backgroundColor: colors.confidenceLowBg }]}>
          <Text style={{ color: colors.confidenceLow, fontWeight: '600' }}>A page could not be prepared</Text>
          <Text style={{ color: colors.text }}>{status.message}</Text>
          <Button label="Try again" onPress={() => void processAll()} />
        </View>
      ) : null}

      {status.state === 'ready' && !allReady ? (
        <Button variant="secondary" label="Apply page edits" onPress={() => void processAll()} />
      ) : null}

      <View style={styles.choices}>
        <Button label="Extract with AI" onPress={() => undefined} disabled accessibilityLabel="Extract with AI, not available yet" />
        <Text style={[styles.note, { color: colors.textMuted }]}>
          AI extraction isn’t connected yet. For now you can type the recipe in while looking at the scan.
        </Text>
        <Button
          variant="secondary"
          label="Transcribe manually"
          disabled={!allReady}
          onPress={() => router.push('/capture/review')}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 12, gap: 16 },
  heading: { fontSize: 18, fontWeight: '700' },
  status: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  errorBox: { borderRadius: 12, padding: 12, gap: 8 },
  choices: { gap: 10 },
  note: { fontSize: 13 },
});
