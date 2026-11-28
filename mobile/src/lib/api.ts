import { API_PREFIX, getApiBaseUrl, LONG_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from './config';
import { useDebugLog } from '../state/debug';

/** Optional diagnostic metadata attached to an {@link ApiError}. */
export interface ApiErrorMeta {
  method?: string;
  url?: string;
  rawBody?: string;
  causeMessage?: string;
  durationMs?: number;
}

/** An error raised by the API client, carrying the server's error code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly method?: string;
  readonly url?: string;
  readonly rawBody?: string;
  readonly causeMessage?: string;
  readonly durationMs?: number;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: unknown,
    meta?: ApiErrorMeta,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.method = meta?.method;
    this.url = meta?.url;
    this.rawBody = meta?.rawBody;
    this.causeMessage = meta?.causeMessage;
    this.durationMs = meta?.durationMs;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** A multipart form body. */
  form?: FormData;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function recordApiFailure(error: ApiError): void {
  const lines = [
    `Name: ${error.name}`,
    `Status: HTTP ${error.status} (${error.code})`,
    error.method || error.url ? `Request: ${error.method ?? 'GET'} ${error.url ?? ''}` : null,
    error.durationMs !== undefined ? `Duration: ${error.durationMs}ms` : null,
    `Message: ${error.message}`,
    error.causeMessage ? `Cause: ${error.causeMessage}` : null,
    error.details !== undefined ? `Details: ${safeStringify(error.details)}` : null,
    error.rawBody ? `Raw response: ${error.rawBody}` : null,
  ].filter((line): line is string => line !== null);

  useDebugLog.getState().record({
    source: 'API',
    title: `${error.method ?? 'GET'} ${error.url ?? ''}`.trim() || `HTTP ${error.status}`,
    message: error.message,
    detailText: lines.join('\n'),
  });
}

function safeStringify(value: unknown): string {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Performs an API request.
 *
 * The server's structured error payload is turned into an {@link ApiError}.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, form, timeoutMs = REQUEST_TIMEOUT_MS, signal } = options;
  const url = `${getApiBaseUrl()}${API_PREFIX}${path}`;
  const startedAt = Date.now();

  const headers: Record<string, string> = { Accept: 'application/json' };

  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  signal?.addEventListener('abort', () => controller.abort(), { once: true });

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });

    const text = await response.text();
    const payload = text.length > 0 ? safeParse(text) : null;
    const durationMs = Date.now() - startedAt;

    if (!response.ok) {
      const error = (payload as { error?: { code?: string; message?: string; details?: unknown } })
        ?.error;

      const apiError = new ApiError(
        error?.message ?? `The request failed (HTTP ${response.status}).`,
        response.status,
        error?.code ?? 'unknown_error',
        error?.details,
        {
          method,
          url,
          rawBody: text.length > 0 ? text.slice(0, 4000) : undefined,
          durationMs,
        },
      );
      recordApiFailure(apiError);
      throw apiError;
    }

    return payload as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;

    const durationMs = Date.now() - startedAt;
    const err = error as Error;

    if (err?.name === 'AbortError') {
      const timeoutError = new ApiError(
        'The request timed out. Please check your connection.',
        408,
        'timeout',
        undefined,
        {
          method,
          url,
          causeMessage: `Request aborted after ${timeoutMs}ms`,
          durationMs,
        },
      );
      recordApiFailure(timeoutError);
      throw timeoutError;
    }

    const networkError = new ApiError(
      'Could not reach the server. Check your connection and try again.',
      0,
      'network_error',
      undefined,
      {
        method,
        url,
        causeMessage: err ? `${err.name}: ${err.message}` : String(error),
        durationMs,
      },
    );
    recordApiFailure(networkError);
    throw networkError;
  } finally {
    clearTimeout(timer);
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text };
  }
}

/** A convenience wrapper for a JSON GET. */
export function apiGet<T>(path: string, options?: { signal?: AbortSignal }): Promise<T> {
  return apiRequest<T>(path, { method: 'GET', ...options });
}

/** A convenience wrapper for a JSON POST. */
export function apiPost<T>(
  path: string,
  body?: unknown,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<T> {
  return apiRequest<T>(path, { method: 'POST', body, ...options });
}

/** A convenience wrapper for a JSON PATCH. */
export function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, { method: 'PATCH', body });
}

/** A convenience wrapper for a JSON PUT. */
export function apiPut<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, { method: 'PUT', body });
}

/** A convenience wrapper for a DELETE. */
export function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: 'DELETE' });
}

/**
 * Downloads a text response, such as a CSV export.
 */
export async function apiDownloadText(
  path: string,
  accept = 'text/csv, application/json, text/plain',
): Promise<string> {
  const url = `${getApiBaseUrl()}${API_PREFIX}${path}`;
  const startedAt = Date.now();
  const headers: Record<string, string> = { Accept: accept };

  try {
    const response = await fetch(url, { headers });
    const text = await response.text();
    const durationMs = Date.now() - startedAt;

    if (!response.ok) {
      const parsed = text.length > 0 ? safeParse(text) : null;
      const errObj = (parsed as { error?: { code?: string; message?: string; details?: unknown } })
        ?.error;
      const apiError = new ApiError(
        errObj?.message ?? `The download failed (HTTP ${response.status}).`,
        response.status,
        errObj?.code ?? 'download_failed',
        errObj?.details,
        {
          method: 'GET',
          url,
          rawBody: text.length > 0 ? text.slice(0, 4000) : undefined,
          durationMs,
        },
      );
      recordApiFailure(apiError);
      throw apiError;
    }

    return text;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const err = error as Error;
    const networkError = new ApiError(
      'Could not download the file. Check your connection and try again.',
      0,
      'network_error',
      undefined,
      {
        method: 'GET',
        url,
        causeMessage: err ? `${err.name}: ${err.message}` : String(error),
        durationMs: Date.now() - startedAt,
      },
    );
    recordApiFailure(networkError);
    throw networkError;
  }
}

/**
 * Uploads a file as multipart form data.
 */
export function apiUpload<T>(
  path: string,
  file: { uri: string; name: string; type: string },
  extraFields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  form.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.type,
  } as unknown as Blob);

  for (const [key, value] of Object.entries(extraFields)) {
    form.append(key, value);
  }

  return apiRequest<T>(path, {
    method: 'POST',
    form,
    timeoutMs: LONG_REQUEST_TIMEOUT_MS,
  });
}
