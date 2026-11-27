import { PrismaClient } from '@prisma/client';
import { loadDotEnv } from '../config/env.js';

// The client reads DATABASE_URL when it is created, so the environment file
// has to be loaded before that happens.
loadDotEnv();

/**
 * The shared Prisma client.
 *
 * A single client is reused across the process so that the connection pool
 * is not exhausted under load.
 */
export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

/** Closes the database connection. Called on shutdown. */
export async function disconnect(): Promise<void> {
  await prisma.$disconnect();
}
