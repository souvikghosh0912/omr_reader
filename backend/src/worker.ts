import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { disconnect } from './db/prisma.js';
import { logger } from './lib/logger.js';
import { registerJobHandlers } from './modules/jobs/handlers.js';
import { createJobQueue } from './queue/index.js';
import { createStorage } from './storage/index.js';

/**
 * A dedicated worker.
 *
 * It runs the same job handlers as the API but does not serve HTTP
 * requests, so the AI import throughput can be scaled independently of the
 * request path. Several of these can run at once.
 */
async function main(): Promise<void> {
  const env = loadEnv();

  const storage = createStorage(env);
  const queue = createJobQueue(env);

  registerJobHandlers(queue, env, storage);
  await queue.start();

  logger.info({ queue: queue.driver }, 'OMR Reader worker started');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Worker shutting down');
    try {
      await queue.stop();
      await disconnect();
    } catch (error) {
      logger.error({ err: error }, 'Error during shutdown');
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // Keep the process alive; the queue drives the work.
  await new Promise(() => undefined);
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'The worker failed to start');
  process.exit(1);
});
