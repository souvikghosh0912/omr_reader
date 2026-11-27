import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { apiGet } from '../src/lib/api';
import { clearServerUrl, getApiBaseUrl, normalizeServerUrl } from '../src/lib/config';
import App from '../app/_layout';
import SettingsScreen from '../app/settings';

const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};

jest.mock('expo-router', () => {
  const ReactActual = require('react');
  const { Text } = require('react-native');

  function Stack({ children }: { children?: React.ReactNode }) {
    return ReactActual.createElement(Text, { testID: 'main-stack' }, children);
  }
  Stack.Screen = function Screen({ name }: { name: string }) {
    return ReactActual.createElement(Text, { testID: `route-${name}` }, name);
  };

  return {
    Stack,
    useRouter: () => mockRouter,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  return {
    GestureHandlerRootView: ({ children, ...props }: { children?: React.ReactNode }) =>
      ReactActual.createElement(View, props, children),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaProvider: ({ children }: { children?: React.ReactNode }) =>
      ReactActual.createElement(View, null, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

describe('passwordless startup and API access', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await clearServerUrl();
  });

  it('boots directly into the main stack without any login or signup screen', async () => {
    await render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('main-stack')).toBeTruthy();
    });

    expect(screen.getByTestId('route-(tabs)')).toBeTruthy();
    expect(screen.getByTestId('route-settings')).toBeTruthy();
    expect(screen.queryByTestId('auth-email')).toBeNull();
    expect(screen.queryByTestId('auth-password')).toBeNull();
    expect(screen.queryByTestId('auth-submit')).toBeNull();
  });

  it('calls backend endpoints without an Authorization header', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ items: [] }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await apiGet('/answer-sheets');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
  });

  it('shows server settings in SettingsScreen without sign-out controls', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
    });

    await render(
      <QueryClientProvider client={client}>
        <ThemeProvider preference="dark">
          <SettingsScreen />
        </ThemeProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
    expect(screen.queryByText(/Signed in as/i)).toBeNull();

    await fireEvent.press(screen.getByTestId('settings-server-edit'));
    await fireEvent.changeText(
      screen.getByTestId('settings-server-url'),
      'http://192.168.1.50:4000/',
    );
    await fireEvent.press(screen.getByTestId('settings-server-save'));

    await waitFor(() => {
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        'omr.server-url',
        'http://192.168.1.50:4000',
      );
      expect(getApiBaseUrl()).toBe('http://192.168.1.50:4000');
    });

    client.clear();
  });

  it('normalizes pasted server URLs by stripping /api/v1 and /health suffixes', () => {
    expect(normalizeServerUrl('https://omr-reader-api.onrender.com/')).toBe(
      'https://omr-reader-api.onrender.com',
    );
    expect(normalizeServerUrl('https://omr-reader-api.onrender.com/api/v1/')).toBe(
      'https://omr-reader-api.onrender.com',
    );
    expect(normalizeServerUrl('https://omr-reader-api.onrender.com/health')).toBe(
      'https://omr-reader-api.onrender.com',
    );
  });
});
