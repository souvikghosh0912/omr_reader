import React, { useEffect, useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';
import { useAppSettings } from '../src/state/session';
import { loadServerUrl } from '../src/lib/config';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

function Root(): React.JSX.Element {
  const { hydrated, hydrate } = useAppSettings();
  const [serverReady, setServerReady] = useState(false);

  useEffect(() => {
    let active = true;
    // Read stored preferences and server address before the first screen queries the API.
    void Promise.all([hydrate(), loadServerUrl()]).finally(() => {
      if (active) setServerReady(true);
    });
    return () => {
      active = false;
    };
    // Hydrated once when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!hydrated || !serverReady) {
    return <BootSplash />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: 'transparent' },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="scan" options={{ animation: 'fade' }} />
      <Stack.Screen name="scan/confirm" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="scan/key" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="sheets/create" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="sheets/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="import/index" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="import/review" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="results/[id]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="results/[id]/breakdown" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}

function BootSplash(): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.background,
      }}
    />
  );
}

function ThemedRoot(): React.JSX.Element {
  const { settings } = useAppSettings();

  return (
    <ThemeProvider preference={settings.theme}>
      <ThemedStatusBar />
      <Root />
    </ThemeProvider>
  );
}

function ThemedStatusBar(): React.JSX.Element {
  const theme = useTheme();
  return <StatusBar style={theme.isDark ? 'light' : 'dark'} />;
}

export default function App(): React.JSX.Element {
  const client = useMemo(() => queryClient, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={client}>
          <ThemedRoot />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
