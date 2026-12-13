import * as SecureStore from 'expo-secure-store';
import type { ProviderKind } from './RecipeVisionProvider';

/**
 * API keys (direct mode) and proxy auth tokens (proxy mode) live ONLY in expo-secure-store
 * (iOS Keychain / Android Keystore). They are never written to SQLite, exports or logs.
 */

function keyFor(kind: ProviderKind): string {
  return `rv.secret.${kind}`;
}

export async function getSecret(kind: ProviderKind): Promise<string | null> {
  return SecureStore.getItemAsync(keyFor(kind));
}

export async function setSecret(kind: ProviderKind, value: string): Promise<void> {
  if (!/\S/.test(value)) throw new Error('Secret must not be blank');
  await SecureStore.setItemAsync(keyFor(kind), value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function deleteSecret(kind: ProviderKind): Promise<void> {
  await SecureStore.deleteItemAsync(keyFor(kind));
}

export async function hasSecret(kind: ProviderKind): Promise<boolean> {
  return (await getSecret(kind)) !== null;
}
