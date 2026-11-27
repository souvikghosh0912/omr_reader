import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { disconnect } from './db/prisma.js';
import { logger } from './lib/logger.js';

async function main(): Promise<void> {
  const env = loadEnv();

  const { app, queue } = await buildApp();

  await queue.start();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down');
    try {
      await queue.stop();
      await app.close();
      await disconnect();
    } catch (error) {
      logger.error({ err: error }, 'Error during shutdown');
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: env.HOST, port: env.PORT });

  logger.info(
    { host: env.HOST, port: env.PORT, queue: queue.driver, storage: env.STORAGE_DRIVER },
    'OMR Reader API listening',
  );
}

main().catch((error: unknown) => {
  logger.error({ err: error }, 'The server failed to start');
  process.exit(1);
});
