import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCaptureSession } from '@/capture/CaptureSessionProvider';
import { renderProcessed } from '@/capture/imageOps';
import { currentExtraction, isProcessedCurrent, pagesKey } from '@/capture/session';
import { deleteFiles, uriOf } from '@/capture/storage';
import { Button } from '@/components/Button';
import { PageStrip } from '@/components/PageStrip';
import { VisionErrorPanel } from '@/components/VisionErrorPanel';
import { useDatabase } from '@/db/DatabaseProvider';
import { getProviderConfig } from '@/db/settingsRepo';
import { processedPath } from '@/lib/scanPaths';
import { useTheme } from '@/theme/useTheme';
import { getSecret } from '@/vision/credentials';
import { describeVisionError } from '@/vision/errors';
import { preparePages } from '@/vision/imagePrep';
import type { VisionError } from '@/vision/RecipeVisionProvider';
import { createProvider } from '@/vision/registry';
import { extractAndRecord } from '@/vision/runExtraction';

type Status = { state: 'processing'; done: number; total: number } | { state: 'ready' } | { state: 'error'; message: string };

type Extraction =
  | { state: 'idle' }
  | { state: 'running'; model: string }
  | { state: 'failed'; error: VisionError; raw: string | null }
  | { state: 'crashed'; message: string };

/** Renders every page's final (rotated + cropped) image, then extracts or transcribes. */
export default function SubmitScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const db = useDatabase();
  const { session, sessionRef, dispatch } = useCaptureSession();
  const [status, setStatus] = useState<Status>({ state: 'processing', done: 0, total: 0 });
  const [extraction, setExtraction] = useState<Extraction>({ state: 'idle' });
  const running = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // Leaving the screen cancels an extraction in flight.
  useEffect(() => () => abortRef.current?.abort(), []);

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

  const extract = useCallback(async () => {
    const s = sessionRef.current;
    if (s.pages.length === 0 || !s.pages.every(isProcessedCurrent)) return;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const config = await getProviderConfig(db);
      const provider = createProvider(config, { getSecret });
      setExtraction({ state: 'running', model: provider.model });
      const key = pagesKey(s);
      const { result, runId } = await extractAndRecord(
        db,
        provider,
        () => preparePages(s.pages.map((p) => p.processed!)),
        { signal: controller.signal },
      );
      if (result.ok) {
        dispatch({ type: 'extracted', runId, data: result.data, pagesKey: key });
        setExtraction({ state: 'idle' });
        if (!controller.signal.aborted) router.push('/capture/review');
      } else {
        dispatch({ type: 'extractionFailed', runId });
        setExtraction({ state: 'failed', error: result.error, raw: result.raw });
      }
    } catch (e) {
      // Settings unreadable or the run could not be recorded: surface it, never swallow it.
      setExtraction({ state: 'crashed', message: e instanceof Error ? e.message : String(e) });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [db, sessionRef, dispatch]);

  const allReady = session.pages.length > 0 && session.pages.every(isProcessedCurrent);
  const extracted = currentExtraction(session);
  const busy = extraction.state === 'running';

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, { paddingBottom: 48 + insets.bottom }]}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {session.pages.length} page{session.pages.length === 1 ? '' : 's'}
      </Text>
      <PageStrip
        pages={session.pages.map((p) => ({
          key: p.id,
          uri: p.processed && isProcessedCurrent(p) ? uriOf(p.processed.path) : uriOf(p.previewPath),
          rotation: p.processed && isProcessedCurrent(p) ? 0 : p.rotation,
        }))}
        onPress={(id) => {
          if (!busy) router.push({ pathname: '/capture/page/[id]', params: { id } });
        }}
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

      {extraction.state === 'running' ? (
        <View style={[styles.runningBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.status}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.text, flex: 1 }}>
              Reading the handwriting with {extraction.model}. This can take a minute.
            </Text>
          </View>
          <Button variant="secondary" label="Cancel" onPress={() => abortRef.current?.abort()} />
        </View>
      ) : null}

      {extraction.state === 'failed' ? (
        <VisionErrorPanel error={extraction.error} raw={extraction.raw}>
          {extraction.error.kind === 'not_configured' || (extraction.error.kind === 'http' && (extraction.error.status === 401 || extraction.error.status === 403)) ? (
            <Button label="Open Settings" onPress={() => router.push('/settings')} />
          ) : null}
          {describeVisionError(extraction.error).retryable ? (
            <Button label="Try again" onPress={() => void extract()} disabled={!allReady} />
          ) : null}
        </VisionErrorPanel>
      ) : null}

      {extraction.state === 'crashed' ? (
        <View style={[styles.errorBox, { backgroundColor: colors.confidenceLowBg }]} accessibilityRole="alert">
          <Text style={{ color: colors.confidenceLow, fontWeight: '600' }}>Extraction could not run</Text>
          <Text style={{ color: colors.text }} selectable>
            {extraction.message}
          </Text>
        </View>
      ) : null}

      <View style={styles.choices}>
        {extracted ? (
          <Button label="Review extraction" disabled={busy} onPress={() => router.push('/capture/review')} />
        ) : null}
        <Button
          variant={extracted ? 'secondary' : 'primary'}
          label={extracted ? 'Extract again' : 'Extract with AI'}
          disabled={!allReady || busy}
          onPress={() => void extract()}
        />
        <Text style={[styles.note, { color: colors.textMuted }]}>
          The pages are sent to the AI provider chosen in Settings. Every result is shown next to the scan for you to check
          before it is saved.
        </Text>
        <Button
          variant="secondary"
          label="Transcribe manually"
          disabled={!allReady || busy}
          onPress={() => router.push({ pathname: '/capture/review', params: { manual: '1' } })}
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
  runningBox: { borderRadius: 12, padding: 12, gap: 10, borderWidth: StyleSheet.hairlineWidth },
  choices: { gap: 10 },
  note: { fontSize: 13 },
});
