import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { CaptureSessionProvider } from '@/capture/CaptureSessionProvider';
import { cleanupOrphanScans } from '@/capture/storage';
import { DatabaseProvider, useDatabase } from '@/db/DatabaseProvider';
import { useTheme } from '@/theme/useTheme';

/** Once per launch, before any capture can start: remove scans of abandoned captures. */
function StartupTasks() {
  const db = useDatabase();
  useEffect(() => {
    cleanupOrphanScans(db).catch((e: unknown) => {
      console.warn('Scan cleanup failed', e);
    });
  }, [db]);
  return null;
}

export default function RootLayout() {
  const theme = useTheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DatabaseProvider>
        <StartupTasks />
        <CaptureSessionProvider>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: theme.colors.primary },
              headerTintColor: theme.colors.onPrimary,
              contentStyle: { backgroundColor: theme.colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="capture/index" options={{ title: 'Scan recipe' }} />
            <Stack.Screen name="capture/page/[id]" options={{ title: 'Crop & rotate' }} />
            <Stack.Screen name="capture/submit" options={{ title: 'Pages' }} />
            <Stack.Screen name="capture/review" options={{ title: 'Review' }} />
            <Stack.Screen name="recipe/[id]/index" options={{ title: 'Recipe' }} />
            <Stack.Screen name="recipe/[id]/verify" options={{ title: 'Verify & edit' }} />
            <Stack.Screen name="recipe/[id]/cook" options={{ title: 'Cook Mode' }} />
            <Stack.Screen name="export" options={{ title: 'Export' }} />
          </Stack>
        </CaptureSessionProvider>
      </DatabaseProvider>
      <StatusBar style="light" />
    </GestureHandlerRootView>
  );
}
