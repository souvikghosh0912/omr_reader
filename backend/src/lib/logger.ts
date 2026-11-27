import pino from 'pino';

/**
 * The application logger.
 *
 * Structured logging makes the request trail easy to follow in production.
 * Secrets never reach the log: the Fastify logger redacts the
 * authorization header, and the AI layer never logs credentials.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'warn'),
  redact: {
    paths: ['apiKey', '*.apiKey', 'authorization', 'req.headers.authorization'],
    censor: '[redacted]',
  },
});
