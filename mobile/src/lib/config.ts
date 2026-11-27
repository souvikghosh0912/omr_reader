import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * The base API configuration.
 *
 * The mobile app never holds a provider API key: it talks to its own
 * backend, which holds the NVIDIA NIM credentials.
 */
const DEFAULT_API_URL = 'http://localhost:4000';

/**
 * The API base URL baked in at build time.
 *
 * On the Android emulator the host machine is reachable at 10.0.2.2, so the
 * build-time default is rewritten there; on a device the address has to be
 * the one the backend is actually reachable at, which the user supplies.
 */
export const BUILD_API_URL: string =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') ?? DEFAULT_API_URL;

/**
 * The API base URL to use when nothing has been configured.
 *
 * The Android emulator runs behind a virtual router, so "localhost" on the
 * device is the device itself rather than the development machine.
 */
export const FALLBACK_API_URL: string =
  Platform.OS === 'android' ? 'http://10.0.2.2:4000' : BUILD_API_URL;

/** The prefix every route shares. */
export const API_PREFIX = '/api/v1';

/** How long a request may take before it is abandoned (allows cloud cold starts). */
export const REQUEST_TIMEOUT_MS = 65_000;

/** How long a request may take when it triggers AI work. */
export const LONG_REQUEST_TIMEOUT_MS = 120_000;

/** How often the importer polls for job progress, in milliseconds. */
export const JOB_POLL_INTERVAL_MS = 1500;

/** Where the configured server address is kept between launches. */
const SERVER_URL_KEY = 'omr.server-url';

let activeApiUrl = FALLBACK_API_URL;

/**
 * The API base URL in use right now.
 *
 * It starts out as the fallback and is replaced by the stored address as
 * soon as that has been read from disk.
 */
export function getApiBaseUrl(): string {
  return activeApiUrl;
}

/**
 * Normalises a user-supplied server address.
 *
 * Returns null when the text is not a usable http(s) URL.
 */
export function normalizeServerUrl(value: string): string | null {
  const trimmed = value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:api(?:\/v1)?|health)$/i, '')
    .replace(/\/+$/, '');

  if (trimmed.length === 0) return null;

  if (!/^https?:\/\//i.test(trimmed)) return null;

  try {
    // eslint-disable-next-line no-new
    new URL(trimmed);
  } catch {
    return null;
  }

  return trimmed;
}

/**
 * Reads the stored server address and makes it the active one.
 */
export async function loadServerUrl(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(SERVER_URL_KEY);
    const normalized = stored ? normalizeServerUrl(stored) : null;

    if (normalized) {
      activeApiUrl = normalized;
    }
  } catch {
    // A storage failure just leaves the fallback in place.
  }

  return activeApiUrl;
}

/**
 * Stores the server address and makes it the active one.
 */
export async function saveServerUrl(value: string): Promise<string> {
  const normalized = normalizeServerUrl(value);

  if (!normalized) {
    throw new Error('Enter a server address such as http://192.168.1.20:4000');
  }

  await AsyncStorage.setItem(SERVER_URL_KEY, normalized);
  activeApiUrl = normalized;

  return normalized;
}

/**
 * Forgets the stored server address and falls back to the default.
 */
export async function clearServerUrl(): Promise<string> {
  await AsyncStorage.removeItem(SERVER_URL_KEY);
  activeApiUrl = FALLBACK_API_URL;

  return activeApiUrl;
}

/** The platform-appropriate default for the secure store. */
export const SECURE_STORE_OPTIONS = {
  keychainAccessible: Platform.OS === 'ios' ? undefined : undefined,
} as const;
