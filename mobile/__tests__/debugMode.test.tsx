import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { Banner, ErrorState } from '../src/components/Feedback';
import { ApiError, apiGet } from '../src/lib/api';
import { useAppSettings } from '../src/state/session';
import { useDebugLog } from '../src/state/debug';
import SettingsScreen from '../app/settings';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
    push: jest.fn(),
    replace: jest.fn(),
  }),
}));

describe('Debug Mode', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    useDebugLog.getState().clear();
    await useAppSettings.getState().update({ debugMode: false, moreSettingsEnabled: false });
  });

  it('hides technical error details when Debug Mode is off', async () => {
    const error = new ApiError('Missing route', 404, 'not_found', { path: '/bad' }, {
      method: 'GET',
      url: 'https://omr-reader-api.onrender.com/api/v1/bad',
      rawBody: '{"error":{"code":"not_found"}}',
      durationMs: 120,
    });

    await render(
      <ThemeProvider preference="dark">
        <ErrorState title="Failed" message="Missing route" error={error} />
      </ThemeProvider>,
    );

    expect(screen.getByText('Missing route')).toBeTruthy();
    expect(screen.queryByTestId('error-state-debug')).toBeNull();
  });

  it('shows full error details and copies them when Debug Mode is on', async () => {
    await useAppSettings.getState().update({ debugMode: true });

    const error = new ApiError('Missing route', 404, 'not_found', { reason: 'no_route' }, {
      method: 'POST',
      url: 'https://omr-reader-api.onrender.com/api/v1/bad',
      rawBody: '{"error":{"code":"not_found"}}',
      durationMs: 245,
    });

    await render(
      <ThemeProvider preference="dark">
        <Banner tone="danger" title="Request error" message="Missing route" error={error} />
      </ThemeProvider>,
    );

    const debugBox = screen.getByTestId('banner-debug');
    expect(debugBox).toBeTruthy();
    expect(screen.getByText(/HTTP: 404 \(not_found\)/)).toBeTruthy();
    expect(
      screen.getByText(/Request: POST https:\/\/omr-reader-api\.onrender\.com\/api\/v1\/bad/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Copy error details'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
      expect.stringContaining('HTTP: 404 (not_found)'),
    );
  });

  it('toggles Debug Mode in Settings and displays captured API errors in the log modal', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 502,
      text: async () =>
        JSON.stringify({
          error: { code: 'ai_provider_error', message: 'Upstream rejected', details: { status: 404 } },
        }),
    })) as unknown as typeof fetch;

    await expect(apiGet('/documents/missing')).rejects.toThrow('Upstream rejected');
    expect(useDebugLog.getState().entries).toHaveLength(1);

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

    expect(screen.queryByTestId('settings-debug-view-logs')).toBeNull();

    await fireEvent(screen.getByTestId('settings-debug-toggle'), 'valueChange', true);

    await waitFor(() => {
      expect(useAppSettings.getState().settings.debugMode).toBe(true);
      expect(screen.getByTestId('settings-debug-view-logs')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('settings-debug-view-logs'));
    expect(screen.getByText(/Error log \(1\)/)).toBeTruthy();
    expect(screen.getByText(/Status: HTTP 502 \(ai_provider_error\)/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('debug-modal-clear'));
    expect(useDebugLog.getState().entries).toHaveLength(0);

    client.clear();
  });
});
