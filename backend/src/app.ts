import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { loadEnv, corsOrigins, type Env } from './config/env.js';
import { AppError, isAppError } from './lib/errors.js';
import { createStorage, type StorageDriver } from './storage/index.js';
import { createJobQueue, type JobQueue } from './queue/index.js';
import { answerSheetRoutes } from './modules/answerSheets/routes.js';
import { documentRoutes } from './modules/documents/routes.js';
import { scanRoutes } from './modules/scans/routes.js';
import { evaluationRoutes } from './modules/evaluation/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';
import { registerJobHandlers } from './modules/jobs/handlers.js';
import { ensureDefaultWorkspaceUser } from './plugins/auth.js';

export interface AppContext {
  app: FastifyInstance;
  env: Env;
  storage: StorageDriver;
  queue: JobQueue;
}

/**
 * Builds the HTTP application.
 *
 * The app is created without listening so that tests can drive it with
 * `app.inject`.
 */
export async function buildApp(overrides: Partial<Env> = {}): Promise<AppContext> {
  const env = { ...loadEnv(), ...overrides } as Env;

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'warn',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.apiKey',
          'res.headers["set-cookie"]',
        ],
        censor: '[redacted]',
      },
    },
    bodyLimit: 4 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: corsOrigins(env), credentials: true });
  await app.register(multipart, {
    limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1 },
  });
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
  });

  const storage = createStorage(env);
  const queue = createJobQueue(env);

  // Attach the single local workspace identity without requiring login.
  app.decorate('authenticate', async (request) => {
    request.authUser = await ensureDefaultWorkspaceUser();
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'validation_error',
          message: error.issues[0]?.message ?? 'The request was not valid.',
          details: error.issues,
        },
      });
    }

    if (isAppError(error)) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    }

    const statusCode = error.statusCode ?? 500;

    // Unexpected failures are logged in full but reported generically.
    request.log.error({ err: error }, 'Unhandled error');

    return reply.status(statusCode).send({
      error: {
        code: 'internal_error',
        message:
          statusCode >= 500
            ? 'Something went wrong on the server. Please try again.'
            : error.message,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: {
        code: 'not_found',
        message: `No route matches ${request.method} ${request.url}.`,
      },
    });
  });

  app.get('/', async () => ({ status: 'ok', service: 'omr-reader-api', health: '/health' }));
  app.get('/health', async () => ({ status: 'ok', service: 'omr-reader-api' }));

  await app.register(answerSheetRoutes);
  await app.register(documentRoutes, { storage, queue, env });
  await app.register(scanRoutes, { storage, env });
  await app.register(evaluationRoutes, { storage });
  await app.register(settingsRoutes, env);

  // Static access to locally stored files.
  if (storage.name === 'local') {
    const storageRoot = resolve(env.STORAGE_PATH);
    mkdirSync(storageRoot, { recursive: true });
    await app.register(staticFiles, {
      root: storageRoot,
      prefix: '/files/',
      decorateReply: false,
    });
  }

  registerJobHandlers(queue, env, storage);

  return { app, env, storage, queue };
}
