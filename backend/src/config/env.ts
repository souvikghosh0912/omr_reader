import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Loads a `.env` file into `process.env`.
 *
 * Values already present in the environment always win, so a real
 * deployment's variables are never overwritten by a stray file. The loader
 * is deliberately dependency-free and supports the usual `KEY=value` form,
 * quoted values and `#` comments.
 */
export function loadDotEnv(file = resolve(process.cwd(), '.env')): void {
  let contents: string;
  try {
    contents = readFileSync(file, 'utf8');
  } catch {
    return;
  }

  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) continue;

    const separator = line.indexOf('=');
    if (separator === -1) continue;

    const key = line.slice(0, separator).trim();
    if (key.length === 0) continue;

    let value = line.slice(separator + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const comment = value.indexOf(' #');
      if (comment !== -1) value = value.slice(0, comment).trim();
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/**
 * Runtime configuration.
 *
 * Everything is read from the environment so the same build runs in
 * development and production. No secret has a default value: the server
 * refuses to start if a required secret is missing.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  /** Optional legacy JWT secret; no longer required without login/signup. */
  JWT_SECRET: z.string().optional(),

  /**
   * Key used to encrypt user-supplied API keys at rest. Must be 32 bytes,
   * base64 encoded. When it is absent, bring-your-own API keys are refused.
   */
  SECRET_ENCRYPTION_KEY: z.string().optional(),

  /** Comma separated list of allowed CORS origins. */
  CORS_ORIGINS: z.string().default('*'),

  /** Directory used by the local disk storage driver. */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_PATH: z.string().default('./storage'),
  PUBLIC_BASE_URL: z.string().default(''),

  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  /** Comma separated list of Redis URLs used by the BullMQ queue driver. */
  REDIS_URL: z.string().optional(),

  /**
   * NVIDIA NIM credentials for the server-side default model configuration.
   * These are never shipped to the mobile client.
   */
  NVIDIA_NIM_API_KEY: z.string().optional(),
  NVIDIA_NIM_BASE_URL: z.string().default('https://integrate.api.nvidia.com'),

  /** Maximum size of an uploaded document, in bytes. */
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),

  /** Rate limit: requests per minute per client. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),

  /** AI request timeout, in milliseconds. */
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(90_000),
  /** AI request retry count (exponential backoff). */
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached) return cached;

  if (source === process.env) loadDotEnv();

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('\n  ');
    throw new Error(`Invalid configuration:\n  ${details}`);
  }

  cached = {
    ...parsed.data,
    PUBLIC_BASE_URL: parsed.data.PUBLIC_BASE_URL || source.RENDER_EXTERNAL_URL || '',
  };
  return cached;
}

/** Clears the cached configuration. Used by tests. */
export function resetEnv(): void {
  cached = null;
}

/** The allowed CORS origins as a list. */
export function corsOrigins(env: Env): string[] {
  if (env.CORS_ORIGINS === '*') return ['*'];
  return env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
