import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components/Button';
import { Segmented } from '@/components/Segmented';
import { useDatabase } from '@/db/DatabaseProvider';
import { getProviderConfig, setProviderConfig } from '@/db/settingsRepo';
import type { DirectProvider, ProviderConfig } from '@/schemas/providerConfig';
import { useTheme } from '@/theme/useTheme';
import { deleteSecret, getSecret, hasSecret, setSecret } from '@/vision/credentials';
import { describeVisionError } from '@/vision/errors';
import {
  configFromForm,
  formFromConfig,
  secretKindForForm,
  switchMode,
  switchProvider,
  type FormField,
  type ProviderForm,
} from '@/vision/providerForm';
import type { ProviderKind } from '@/vision/RecipeVisionProvider';
import { createProvider } from '@/vision/registry';

const PROVIDERS: { value: DirectProvider; label: string }[] = [
  { value: 'anthropic', label: 'Claude' },
  { value: 'openai-compatible', label: 'OpenAI-compat.' },
  { value: 'gemini', label: 'Gemini' },
];

type Notice = { tone: 'ok' | 'error' | 'info'; text: string } | null;

export default function SettingsScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  const [saved, setSaved] = useState<ProviderConfig | null>(null);
  const [form, setForm] = useState<ProviderForm | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FormField, string>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keySaved, setKeySaved] = useState<Partial<Record<ProviderKind, boolean>>>({});
  const [keyInput, setKeyInput] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [testing, setTesting] = useState(false);
  const testAbort = useRef<AbortController | null>(null);

  const refreshKeys = useCallback(async () => {
    const kinds: ProviderKind[] = ['anthropic', 'openai-compatible', 'gemini', 'proxy'];
    const entries = await Promise.all(kinds.map(async (k) => [k, await hasSecret(k)] as const));
    setKeySaved(Object.fromEntries(entries));
  }, []);

  useFocusEffect(
    useCallback(() => {
      getProviderConfig(db)
        .then((c) => {
          setSaved(c);
          setForm((f) => f ?? formFromConfig(c));
          setLoadError(null);
        })
        .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
      refreshKeys().catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
      return () => testAbort.current?.abort();
    }, [db, refreshKeys]),
  );

  if (loadError) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.confidenceLow }}>Settings could not be loaded: {loadError}</Text>
      </View>
    );
  }
  if (!form || !saved) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const kind = secretKindForForm(form);
  const keyName = form.mode === 'proxy' ? 'proxy token' : 'API key';
  const result = configFromForm(form);
  const dirty = !result.ok || JSON.stringify(result.config) !== JSON.stringify(saved);

  const update = (next: ProviderForm) => {
    setForm(next);
    setErrors({});
    setNotice(null);
  };

  const save = async () => {
    const r = configFromForm(form);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    try {
      await setProviderConfig(db, r.config);
      setSaved(r.config);
      setForm(formFromConfig(r.config));
      setNotice({ tone: 'ok', text: 'Provider settings saved.' });
    } catch (e) {
      setNotice({ tone: 'error', text: `Could not save: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const saveKey = async () => {
    const value = keyInput.trim();
    if (value === '') return;
    try {
      await setSecret(kind, value);
      setKeyInput('');
      await refreshKeys();
      setNotice({ tone: 'ok', text: `The ${keyName} is saved in this device's secure storage.` });
    } catch (e) {
      setNotice({ tone: 'error', text: `Could not save the ${keyName}: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const removeKey = async () => {
    try {
      await deleteSecret(kind);
      await refreshKeys();
      setNotice({ tone: 'info', text: `The ${keyName} was removed from this device.` });
    } catch (e) {
      setNotice({ tone: 'error', text: `Could not remove the ${keyName}: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const test = async () => {
    const r = configFromForm(form);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    testAbort.current?.abort();
    const controller = new AbortController();
    testAbort.current = controller;
    setTesting(true);
    setNotice(null);
    try {
      const v = await createProvider(r.config, { getSecret }).validateConfig({ signal: controller.signal });
      if (v.ok) setNotice({ tone: 'ok', text: 'Connection works. The key and model were accepted.' });
      else if (v.error.kind !== 'aborted') {
        const d = describeVisionError(v.error);
        setNotice({ tone: 'error', text: `${d.title}. ${d.detail}` });
      }
    } finally {
      setTesting(false);
    }
  };

  const tone = (t: 'ok' | 'error' | 'info') =>
    t === 'error' ? colors.confidenceLow : t === 'ok' ? colors.accent : colors.textMuted;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          AI extraction
        </Text>
        <Segmented
          accessibilityLabel="Connection"
          options={[
            { value: 'direct', label: 'My own API key' },
            { value: 'proxy', label: 'Proxy server' },
          ]}
          value={form.mode}
          onChange={(m) => update(switchMode(form, m))}
        />
        <Text style={[styles.help, { color: colors.textMuted }]}>
          {form.mode === 'direct'
            ? 'Scans go straight from this device to the provider, using your key.'
            : 'Scans go to your RecipeVault proxy, which holds the provider key.'}
        </Text>

        {form.mode === 'direct' ? (
          <Segmented
            accessibilityLabel="Provider"
            options={PROVIDERS}
            value={form.provider}
            onChange={(p) => update(switchProvider(form, p))}
          />
        ) : null}

        <Field label={form.mode === 'proxy' ? 'Proxy address' : 'API address'} error={errors.baseUrl}>
          <TextInput
            value={form.baseUrl}
            onChangeText={(baseUrl) => update({ ...form, baseUrl })}
            placeholder="https://"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={[styles.input, { color: colors.text, borderColor: errors.baseUrl ? colors.confidenceLow : colors.border, backgroundColor: colors.surface }]}
          />
        </Field>
        <Field label={form.mode === 'proxy' ? 'Model (optional)' : 'Model'} error={errors.model}>
          <TextInput
            value={form.model}
            onChangeText={(model) => update({ ...form, model })}
            placeholder={form.mode === 'proxy' ? 'Proxy default' : 'Model name, e.g. from the provider’s docs'}
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: colors.text, borderColor: errors.model ? colors.confidenceLow : colors.border, backgroundColor: colors.surface }]}
          />
        </Field>
        <Button label={dirty ? 'Save provider settings' : 'Saved'} onPress={() => void save()} disabled={!dirty} />

        <Text style={[styles.subheading, { color: colors.text }]} accessibilityRole="header">
          {form.mode === 'proxy' ? 'Proxy token' : 'API key'}
        </Text>
        <Text style={{ color: keySaved[kind] ? colors.accent : colors.textMuted }}>
          {keySaved[kind]
            ? `A ${keyName} is saved on this device.`
            : form.mode === 'proxy'
              ? 'No token saved. Only needed if your proxy requires one.'
              : 'No key saved yet.'}
        </Text>
        <TextInput
          value={keyInput}
          onChangeText={setKeyInput}
          placeholder={keySaved[kind] ? `Paste a new ${keyName} to replace it` : `Paste your ${keyName}`}
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          importantForAutofill="no"
          accessibilityLabel={keyName}
          style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }]}
        />
        <View style={styles.row}>
          <Button label={`Save ${keyName}`} onPress={() => void saveKey()} disabled={keyInput.trim() === ''} style={styles.flex} />
          {keySaved[kind] ? <Button variant="danger" label="Remove" onPress={() => void removeKey()} /> : null}
        </View>
        <Text style={[styles.help, { color: colors.textMuted }]}>
          Stored only in the device’s secure keychain. It is never written to the recipe database, logs or exports.
        </Text>

        {testing ? (
          <View style={styles.row}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textMuted }}>Checking the connection…</Text>
          </View>
        ) : (
          <Button variant="secondary" label="Test connection" onPress={() => void test()} />
        )}

        {notice ? (
          <Text style={{ color: tone(notice.tone) }} accessibilityLiveRegion="polite" selectable>
            {notice.text}
          </Text>
        ) : null}

        <Text style={[styles.heading, styles.section, { color: colors.text }]} accessibilityRole="header">
          Cookbook
        </Text>
        <Button variant="secondary" label="Export the whole cookbook…" onPress={() => router.push('/export')} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={{ color: colors.text, fontWeight: '600' }}>{label}</Text>
      {children}
      {error ? <Text style={{ color: colors.confidenceLow }}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  heading: { fontSize: 20, fontWeight: '700' },
  subheading: { fontSize: 17, fontWeight: '700', marginTop: 8 },
  section: { marginTop: 24 },
  help: { fontSize: 13 },
  field: { gap: 4 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flex: { flex: 1 },
});
