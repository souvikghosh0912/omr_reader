import { Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ApiError } from './api';
import { useDebugLog } from '../state/debug';
import { useAppSettings } from '../state/session';

function serializeValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Formats an error into a full multi-line diagnostic string for Debug Mode.
 */
export function formatErrorDetails(
  error: unknown,
  context?: { source?: string; extra?: Record<string, unknown> },
): string {
  const lines: string[] = [];

  if (context?.source) {
    lines.push(`Source: ${context.source}`);
  }

  if (error instanceof ApiError) {
    lines.push(`Type: ApiError`);
    lines.push(`HTTP: ${error.status} (${error.code})`);
    if (error.method || error.url) {
      lines.push(`Request: ${error.method ?? 'GET'} ${error.url ?? ''}`);
    }
    if (error.durationMs !== undefined) {
      lines.push(`Duration: ${error.durationMs}ms`);
    }
    lines.push(`Message: ${error.message}`);
    if (error.causeMessage) {
      lines.push(`Cause: ${error.causeMessage}`);
    }
    if (error.details !== undefined) {
      lines.push(`Details:\n${serializeValue(error.details)}`);
    }
    if (error.rawBody && error.rawBody !== serializeValue(error.details)) {
      lines.push(`Raw body:\n${error.rawBody}`);
    }
    if (error.stack) {
      lines.push(`Stack:\n${error.stack}`);
    }
  } else if (error instanceof Error) {
    lines.push(`Type: ${error.name || 'Error'}`);
    lines.push(`Message: ${error.message}`);
    if ('cause' in error && (error as Error & { cause?: unknown }).cause !== undefined) {
      lines.push(`Cause: ${serializeValue((error as Error & { cause?: unknown }).cause)}`);
    }
    if (error.stack) {
      lines.push(`Stack:\n${error.stack}`);
    }
  } else if (error !== null && error !== undefined) {
    lines.push(`Value: ${serializeValue(error)}`);
  } else {
    lines.push('No additional error object was provided.');
  }

  if (context?.extra && Object.keys(context.extra).length > 0) {
    lines.push(`Context:\n${serializeValue(context.extra)}`);
  }

  return lines.join('\n');
}

/**
 * Extracts a concise user-facing summary message from any thrown value.
 */
export function extractErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === 'string' && error.trim().length > 0) return error;
  return fallback;
}

/**
 * Records a non-API or UI error into the Debug Mode error log.
 */
export function recordDebugError(
  error: unknown,
  source: string,
  title?: string,
  extra?: Record<string, unknown>,
): string {
  const message = extractErrorMessage(error);
  const detailText = formatErrorDetails(error, { source, extra });

  useDebugLog.getState().record({
    source,
    title: title ?? source,
    message,
    detailText,
  });

  return detailText;
}

/**
 * Shows an error Alert, expanding into full diagnostic details with a Copy
 * action whenever Debug Mode is enabled.
 */
export function showErrorAlert(
  title: string,
  fallbackMessage: string,
  error: unknown,
  source = 'UI',
): void {
  const detailText =
    error instanceof ApiError
      ? formatErrorDetails(error, { source })
      : recordDebugError(error, source, title);

  const debugMode = Boolean(useAppSettings.getState().settings.debugMode);

  if (!debugMode) {
    Alert.alert(title, fallbackMessage);
    return;
  }

  Alert.alert(title, detailText, [
    {
      text: 'Copy details',
      onPress: () => {
        void Clipboard.setStringAsync(detailText).catch(() => undefined);
      },
    },
    { text: 'OK', style: 'cancel' },
  ]);
}
