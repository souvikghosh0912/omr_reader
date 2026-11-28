import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { routeParams, routeQuery } from '../../lib/http.js';
import { prisma } from '../../db/prisma.js';
import { encryptSecret } from '../../lib/crypto.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import {
  AVAILABLE_MODELS,
  DEFAULT_MODELS,
  ROLE_ADAPTERS,
  resolveModelConfiguration,
  testModelConnection,
} from '../ai/registry.js';
import type { Env } from '../../config/env.js';
import type { AIRole, AdapterKind } from '../ai/types.js';

const settingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  moreSettingsEnabled: z.boolean().optional(),
  defaultAnswerOptions: z.array(z.string().trim().min(1).max(8)).min(2).max(10).optional(),
  markingScheme: z
    .object({
      correct: z.number(),
      incorrect: z.number(),
      unanswered: z.number(),
    })
    .partial()
    .optional(),
  scannerPreferences: z.record(z.string(), z.unknown()).optional(),
});

const modelConfigSchema = z.object({
  role: z.enum(['vision', 'document', 'interpretation']),
  adapterKind: z.enum(['openai-chat', 'nim-parse', 'nim-ocr']),
  baseUrl: z.string().trim().url().optional(),
  model: z.string().trim().min(1).max(200),
  secretId: z.string().uuid().nullish(),
  enabled: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(131072).optional(),
  timeoutMs: z.number().int().min(1000).max(600000).optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
});

const secretSchema = z.object({
  name: z.string().trim().min(1).max(120),
  apiKey: z.string().trim().min(10, 'Enter a valid API key.').max(500),
});

/** Registers the settings and AI configuration routes. */
export async function settingsRoutes(app: FastifyInstance, env: Env): Promise<void> {
  app.get(
    '/api/v1/settings',
    { preHandler: app.authenticate },
    async (request) => {
      const settings = await prisma.userSettings.findUnique({
        where: { userId: request.authUser!.id },
      });

      return {
        settings: {
          theme: settings?.theme ?? 'system',
          moreSettingsEnabled: settings?.moreSettingsEnabled ?? false,
          defaultAnswerOptions: settings
            ? (JSON.parse(settings.defaultAnswerOptions) as string[])
            : ['A', 'B', 'C', 'D'],
          markingScheme: settings
            ? (JSON.parse(settings.markingScheme) as Record<string, number>)
            : { correct: 1, incorrect: 0, unanswered: 0 },
          scannerPreferences: settings
            ? (JSON.parse(settings.scannerPreferences) as Record<string, unknown>)
            : {},
        },
      };
    },
  );

  app.patch(
    '/api/v1/settings',
    { preHandler: app.authenticate },
    async (request) => {
      const parsed = settingsSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid settings.');
      }

      const data = parsed.data;

      await prisma.userSettings.upsert({
        where: { userId: request.authUser!.id },
        create: {
          userId: request.authUser!.id,
          ...(data.theme ? { theme: data.theme } : {}),
          ...(data.moreSettingsEnabled !== undefined
            ? { moreSettingsEnabled: data.moreSettingsEnabled }
            : {}),
          ...(data.defaultAnswerOptions
            ? { defaultAnswerOptions: JSON.stringify(data.defaultAnswerOptions) }
            : {}),
          ...(data.markingScheme
            ? { markingScheme: JSON.stringify(data.markingScheme) }
            : {}),
          ...(data.scannerPreferences
            ? { scannerPreferences: JSON.stringify(data.scannerPreferences) }
            : {}),
        },
        update: {
          ...(data.theme ? { theme: data.theme } : {}),
          ...(data.moreSettingsEnabled !== undefined
            ? { moreSettingsEnabled: data.moreSettingsEnabled }
            : {}),
          ...(data.defaultAnswerOptions
            ? { defaultAnswerOptions: JSON.stringify(data.defaultAnswerOptions) }
            : {}),
          ...(data.markingScheme ? { markingScheme: JSON.stringify(data.markingScheme) } : {}),
          ...(data.scannerPreferences
            ? { scannerPreferences: JSON.stringify(data.scannerPreferences) }
            : {}),
        },
      });

      const settings = await prisma.userSettings.findUnique({
        where: { userId: request.authUser!.id },
      });

      return {
        settings: {
          theme: settings?.theme ?? 'system',
          moreSettingsEnabled: settings?.moreSettingsEnabled ?? false,
          defaultAnswerOptions: settings
            ? (JSON.parse(settings.defaultAnswerOptions) as string[])
            : ['A', 'B', 'C', 'D'],
          markingScheme: settings
            ? (JSON.parse(settings.markingScheme) as Record<string, number>)
            : { correct: 1, incorrect: 0, unanswered: 0 },
          scannerPreferences: settings
            ? (JSON.parse(settings.scannerPreferences) as Record<string, unknown>)
            : {},
        },
      };
    },
  );

  /**
   * Lists the model roles, the models available for each, and the user's
   * current configuration.
   */
  app.get(
    '/api/v1/models',
    { preHandler: app.authenticate },
    async (request) => {
      const configured = await prisma.aIModelConfiguration.findMany({
        where: { userId: request.authUser!.id },
        orderBy: { role: 'asc' },
        include: { secret: { select: { id: true, name: true, hint: true } } },
      });

      return {
        roles: (Object.keys(DEFAULT_MODELS) as AIRole[]).map((role) => ({
          role,
          defaultAdapterKind: DEFAULT_MODELS[role].adapterKind,
          defaultModel: DEFAULT_MODELS[role].model,
          availableModels: AVAILABLE_MODELS[role],
          allowedAdapters: ROLE_ADAPTERS[role],
          configuration:
            configured.find((entry) => entry.role === role) !== undefined
              ? (() => {
                  const entry = configured.find((candidate) => candidate.role === role);
                  return {
                    id: entry?.id,
                    adapterKind: entry?.adapterKind,
                    baseUrl: entry?.baseUrl,
                    model: entry?.model,
                    enabled: entry?.enabled,
                    temperature: entry?.temperature,
                    maxTokens: entry?.maxTokens,
                    timeoutMs: entry?.timeoutMs,
                    maxRetries: entry?.maxRetries,
                    secret: entry?.secret,
                  };
                })()
              : null,
        })),
        serverConfigured: Boolean(env.NVIDIA_NIM_API_KEY),
      };
    },
  );

  app.put(
    '/api/v1/models/:role',
    { preHandler: app.authenticate },
    async (request) => {
      const { role } = routeParams<{ role: AIRole }>(request);

      const parsed = modelConfigSchema.safeParse({ ...(request.body as object), role });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid model configuration.');
      }

      if (!ROLE_ADAPTERS[parsed.data.role].includes(parsed.data.adapterKind)) {
        throw new ValidationError(
          `The ${parsed.data.role} role cannot use the ${parsed.data.adapterKind} adapter.`,
        );
      }

      const data = parsed.data;

      const configuration = await prisma.aIModelConfiguration.upsert({
        where: {
          userId_role: { userId: request.authUser!.id, role: data.role },
        },
        create: {
          userId: request.authUser!.id,
          role: data.role,
          adapterKind: data.adapterKind,
          baseUrl: data.baseUrl ?? env.NVIDIA_NIM_BASE_URL,
          model: data.model,
          secretId: data.secretId ?? null,
          enabled: data.enabled ?? true,
          isDefault: true,
          temperature: data.temperature ?? 0.1,
          maxTokens: data.maxTokens ?? 8192,
          timeoutMs: data.timeoutMs ?? env.AI_TIMEOUT_MS,
          maxRetries: data.maxRetries ?? env.AI_MAX_RETRIES,
        },
        update: {
          adapterKind: data.adapterKind,
          baseUrl: data.baseUrl ?? env.NVIDIA_NIM_BASE_URL,
          model: data.model,
          ...(data.secretId !== undefined ? { secretId: data.secretId } : {}),
          ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
          ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
          ...(data.maxTokens !== undefined ? { maxTokens: data.maxTokens } : {}),
          ...(data.timeoutMs !== undefined ? { timeoutMs: data.timeoutMs } : {}),
          ...(data.maxRetries !== undefined ? { maxRetries: data.maxRetries } : {}),
        },
      });

      return {
        configuration: {
          id: configuration.id,
          role: configuration.role,
          adapterKind: configuration.adapterKind,
          baseUrl: configuration.baseUrl,
          model: configuration.model,
          enabled: configuration.enabled,
          temperature: configuration.temperature,
          maxTokens: configuration.maxTokens,
          timeoutMs: configuration.timeoutMs,
          maxRetries: configuration.maxRetries,
        },
      };
    },
  );

  /**
   * Tests a model configuration.
   *
   * The credentials stay on the server: the client only sends the role it
   * wants to test.
   */
  app.post(
    '/api/v1/models/test',
    { preHandler: app.authenticate },
    async (request) => {
      const { role } = request.body as { role?: AIRole };

      if (!role || !(role in DEFAULT_MODELS)) {
        throw new ValidationError('Choose a role to test.');
      }

      const configuration = await resolveModelConfiguration(request.authUser!.id, role, env);
      const result = await testModelConnection(configuration);

      return {
        role,
        ok: result.ok,
        message: result.message,
        latencyMs: result.latencyMs,
        status: result.status,
        details: result.details,
        model: configuration.model,
        adapterKind: configuration.adapterKind,
      };
    },
  );

  /**
   * Stores an API key for the user, encrypted at rest.
   */
  app.post(
    '/api/v1/secrets',
    { preHandler: app.authenticate },
    async (request, reply) => {
      if (!env.SECRET_ENCRYPTION_KEY) {
        throw new ValidationError(
          'The server is not configured to store personal API keys. Set SECRET_ENCRYPTION_KEY to enable this.',
        );
      }

      const parsed = secretSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid API key.');
      }

      const encrypted = encryptSecret(parsed.data.apiKey, env.SECRET_ENCRYPTION_KEY);

      const secret = await prisma.userSecret.create({
        data: {
          userId: request.authUser!.id,
          name: parsed.data.name,
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          hint: encrypted.hint,
        },
        select: { id: true, name: true, hint: true, createdAt: true },
      });

      await reply.status(201).send({ secret });
    },
  );

  app.get(
    '/api/v1/secrets',
    { preHandler: app.authenticate },
    async (request) => {
      const secrets = await prisma.userSecret.findMany({
        where: { userId: request.authUser!.id },
        select: { id: true, name: true, hint: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });

      return { secrets };
    },
  );

  app.delete(
    '/api/v1/secrets/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const result = await prisma.userSecret.deleteMany({
        where: { id, userId: request.authUser!.id },
      });

      if (result.count === 0) throw new NotFoundError('That API key does not exist.');
      return { deleted: true };
    },
  );
}
