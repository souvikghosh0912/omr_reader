import { Queue, Worker, type JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '../db/prisma.js';
import type { Env } from '../config/env.js';

/** The job types the application processes. */
export type JobType = 'document_import' | 'omr_recognition' | 'evaluation';

/** A unit of background work. */
export interface JobPayload {
  type: JobType;
  userId: string;
  /** The id of the ProcessingJob row that tracks this work. */
  recordId: string;
  /** Type-specific data. */
  data: Record<string, unknown>;
}

/** The queue abstraction. */
export interface JobQueue {
  readonly driver: 'redis' | 'in-process';
  /** Enqueues a job. */
  enqueue(payload: JobPayload, options?: { delayMs?: number; jobId?: string }): Promise<string>;
  /** Registers the handler that processes a job type. */
  registerHandler(type: JobType, handler: (payload: JobPayload) => Promise<void>): void;
  /** Starts processing. */
  start(): Promise<void>;
  /** Stops processing. */
  stop(): Promise<void>;
}

/**
 * The in-process queue.
 *
 * It runs the same handlers as the Redis-backed queue but keeps everything
 * in the current process. This makes the application fully functional
 * without a Redis server, which is what a developer or a small deployment
 * needs.
 */
export class InProcessJobQueue implements JobQueue {
  readonly driver = 'in-process';

  private readonly handlers = new Map<JobType, (payload: JobPayload) => Promise<void>>();
  private readonly pending: JobPayload[] = [];
  private running = false;
  private draining = false;

  /**
   * Queues a job.
   *
   * The promise resolves as soon as the job is accepted, not when it has
   * run: the caller is waiting on an HTTP response, and the work itself
   * happens in the background.
   */
  enqueue(payload: JobPayload): Promise<string> {
    this.pending.push(payload);
    if (this.running) void this.drain();
    return Promise.resolve(payload.recordId);
  }

  registerHandler(type: JobType, handler: (payload: JobPayload) => Promise<void>): void {
    this.handlers.set(type, handler);
  }

  async start(): Promise<void> {
    this.running = true;
    void this.drain();
  }

  async stop(): Promise<void> {
    this.running = false;
    // Let the current job finish before the process exits.
    while (this.draining) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;

    try {
      while (this.pending.length > 0) {
        const payload = this.pending.shift();
        if (!payload) break;

        // A job must not block the next one, so it runs without being
        // awaited here; the queue stays free to accept more work.
        void this.run(payload).catch(() => undefined);
      }
    } finally {
      this.draining = false;
    }
  }

  private async run(payload: JobPayload): Promise<void> {
    const handler = this.handlers.get(payload.type);
    if (!handler) {
      await markJob(payload, 'failed', `No handler is registered for ${payload.type}.`);
      return;
    }

    await markJob(payload, 'running');

    try {
      await handler(payload);
      await markJob(payload, 'succeeded');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The job failed.';
      await markJob(payload, 'failed', message);
      throw error;
    }
  }
}

/**
 * The Redis-backed queue, used in production so that workers can run on
 * several machines.
 */
export class RedisJobQueue implements JobQueue {
  readonly driver = 'redis';

  private readonly connection: IORedis;
  private readonly queue: Queue;
  private readonly workers = new Map<JobType, Worker>();
  private readonly handlers = new Map<JobType, (payload: JobPayload) => Promise<void>>();

  constructor(redisUrl: string) {
    this.connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.queue = new Queue('omr-jobs', { connection: this.connection });
  }

  async enqueue(payload: JobPayload, options?: { delayMs?: number; jobId?: string }): Promise<string> {
    const jobOptions: JobsOptions = {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    };

    if (options?.delayMs) jobOptions.delay = options.delayMs;
    if (options?.jobId) jobOptions.jobId = options.jobId;

    const job = await this.queue.add(payload.type, payload, jobOptions);
    return job.id ?? payload.recordId;
  }

  registerHandler(type: JobType, handler: (payload: JobPayload) => Promise<void>): void {
    this.handlers.set(type, handler);
  }

  async start(): Promise<void> {
    for (const [type, handler] of this.handlers) {
      const worker = new Worker(
        'omr-jobs',
        async (job) => {
          const payload = job.data as JobPayload;
          await markJob(payload, 'running');

          try {
            await handler(payload);
            await markJob(payload, 'succeeded');
          } catch (error) {
            const message = error instanceof Error ? error.message : 'The job failed.';
            await markJob(payload, 'failed', message);
            throw error;
          }
        },
        { connection: this.connection, concurrency: 4 },
      );

      worker.on('failed', (job, error) => {
        if (!job) return;
        const payload = job.data as JobPayload;
        void markJob(payload, 'failed', error.message);
      });

      this.workers.set(type, worker);
    }
  }

  async stop(): Promise<void> {
    await Promise.all([...this.workers.values()].map((worker) => worker.close()));
    await this.queue.close();
    await this.connection.quit();
  }
}

/** Builds the queue named by the environment. */
export function createJobQueue(env: Env): JobQueue {
  if (env.REDIS_URL && env.REDIS_URL.trim().length > 0) {
    return new RedisJobQueue(env.REDIS_URL.trim());
  }
  return new InProcessJobQueue();
}

async function markJob(
  payload: JobPayload,
  status: 'running' | 'succeeded' | 'failed',
  error?: string,
): Promise<void> {
  await prisma.processingJob.update({
    where: { id: payload.recordId },
    data: {
      status,
      error: error ?? null,
      attempts: { increment: 1 },
      ...(status === 'running' ? { startedAt: new Date() } : {}),
      ...(status === 'succeeded' || status === 'failed' ? { completedAt: new Date() } : {}),
      ...(status === 'succeeded' ? { progress: 1 } : {}),
    },
  });
}
