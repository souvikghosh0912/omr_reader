import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { routeParams, routeQuery } from '../../lib/http.js';
import { prisma } from '../../db/prisma.js';
import { normalizeOptionLabel, validateAnswerKey } from '../../core/answerKey.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import type { AnswerKeyEntry } from '../../core/types.js';

const createSchema = z.object({
  title: z.string().trim().min(1, 'A title is required.').max(200),
  examinationName: z.string().trim().max(200).nullish(),
  subject: z.string().trim().max(200).nullish(),
  description: z.string().trim().max(5000).nullish(),
  totalQuestions: z.number().int().min(1).max(1000),
  answerOptions: z.array(z.string().trim().min(1).max(8)).min(2).max(10),
  entries: z
    .array(
      z.object({
        questionNumber: z.number().int().min(1),
        correctAnswer: z.string().trim().min(1),
        section: z.string().trim().max(200).nullish(),
        confidence: z.number().min(0).max(1).nullish(),
        sourceRef: z.string().trim().max(2000).nullish(),
      }),
    )
    .min(1),
  sourceType: z.enum(['manual', 'ai_import', 'duplicate']).default('manual'),
  sourceDocumentId: z.string().uuid().nullish(),
});

const updateSchema = createSchema.partial();

const listSchema = z.object({
  query: z.string().trim().max(200).optional(),
  sourceType: z.enum(['manual', 'ai_import', 'duplicate']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

/** Serialises an answer sheet row for the API. */
export function serializeAnswerSheet(sheet: {
  id: string;
  title: string;
  examinationName: string | null;
  subject: string | null;
  description: string | null;
  totalQuestions: number;
  answerOptions: string;
  questionNumbers: string;
  sourceType: string;
  sourceDocumentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  entries: Array<{
    questionNumber: number;
    correctAnswer: string;
    section: string | null;
    confidence: number | null;
    sourceRef: string | null;
  }>;
}) {
  return {
    id: sheet.id,
    title: sheet.title,
    examinationName: sheet.examinationName,
    subject: sheet.subject,
    description: sheet.description,
    totalQuestions: sheet.totalQuestions,
    answerOptions: JSON.parse(sheet.answerOptions) as string[],
    questionNumbers: JSON.parse(sheet.questionNumbers) as number[],
    sourceType: sheet.sourceType,
    sourceDocumentId: sheet.sourceDocumentId,
    createdAt: sheet.createdAt,
    updatedAt: sheet.updatedAt,
    entries: sheet.entries.map((entry) => ({
      questionNumber: entry.questionNumber,
      correctAnswer: entry.correctAnswer,
      section: entry.section,
      confidence: entry.confidence,
      sourceRef: entry.sourceRef,
    })),
  };
}

/** Registers the answer sheet routes. */
export async function answerSheetRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/api/v1/answer-sheets',
    { preHandler: app.authenticate },
    async (request) => {
      const parsed = listSchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid filters.');
      }

      const { query, sourceType, page, pageSize } = parsed.data;

      const where = {
        deletedAt: null,
        ...(sourceType ? { sourceType } : {}),
        ...(query
          ? {
              OR: [
                { title: { contains: query } },
                { examinationName: { contains: query } },
                { subject: { contains: query } },
              ],
            }
          : {}),
      };

      const [sheets, total] = await Promise.all([
        prisma.answerSheet.findMany({
          where,
          orderBy: { updatedAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { entries: { orderBy: { questionNumber: 'asc' } } },
        }),
        prisma.answerSheet.count({ where }),
      ]);

      return {
        items: sheets.map(serializeAnswerSheet),
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    },
  );

  app.get(
    '/api/v1/answer-sheets/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const sheet = await prisma.answerSheet.findFirst({
        where: { id, deletedAt: null },
        include: { entries: { orderBy: { questionNumber: 'asc' } } },
      });

      if (!sheet) throw new NotFoundError('That answer sheet does not exist.');
      return { answerSheet: serializeAnswerSheet(sheet) };
    },
  );

  app.post(
    '/api/v1/answer-sheets',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid answer sheet.', parsed.error.issues);
      }

      const validation = validateAnswerKey(parsed.data);
      if (!validation.valid || !validation.key) {
        throw new ValidationError('The answer sheet could not be saved.', validation.errors);
      }

      const key = validation.key;

      const sheet = await prisma.answerSheet.create({
        data: {
          userId: request.authUser!.id,
          title: key.title,
          examinationName: parsed.data.examinationName ?? null,
          subject: parsed.data.subject ?? null,
          description: parsed.data.description ?? null,
          totalQuestions: key.totalQuestions,
          answerOptions: JSON.stringify(key.answerOptions),
          questionNumbers: JSON.stringify(key.entries.map((entry) => entry.questionNumber)),
          sourceType: parsed.data.sourceType,
          sourceDocumentId: parsed.data.sourceDocumentId ?? null,
          entries: {
            create: key.entries.map((entry) => ({
              questionNumber: entry.questionNumber,
              correctAnswer: entry.correctAnswer,
              section: entry.section ?? null,
              confidence: entry.confidence ?? null,
              sourceRef: entry.sourceRef ?? null,
            })),
          },
        },
        include: { entries: { orderBy: { questionNumber: 'asc' } } },
      });

      await reply.status(201).send({
        answerSheet: serializeAnswerSheet(sheet),
        warnings: validation.warnings,
      });
    },
  );

  app.patch(
    '/api/v1/answer-sheets/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const existing = await prisma.answerSheet.findFirst({
        where: { id, deletedAt: null },
        include: { entries: true },
      });
      if (!existing) throw new NotFoundError('That answer sheet does not exist.');

      const parsed = updateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid answer sheet.');
      }

      const merged = {
        title: parsed.data.title ?? existing.title,
        totalQuestions: parsed.data.totalQuestions ?? existing.totalQuestions,
        answerOptions:
          parsed.data.answerOptions ?? (JSON.parse(existing.answerOptions) as string[]),
        entries:
          parsed.data.entries ??
          existing.entries.map((entry) => ({
            questionNumber: entry.questionNumber,
            correctAnswer: entry.correctAnswer,
            section: entry.section,
            confidence: entry.confidence,
            sourceRef: entry.sourceRef,
          })),
      };

      const validation = validateAnswerKey(merged);
      if (!validation.valid || !validation.key) {
        throw new ValidationError('The answer sheet could not be saved.', validation.errors);
      }

      const key = validation.key;

      const sheet = await prisma.$transaction(async (tx) => {
        await tx.answerKeyEntry.deleteMany({ where: { answerSheetId: id } });
        return tx.answerSheet.update({
          where: { id },
          data: {
            title: key.title,
            examinationName: parsed.data.examinationName ?? existing.examinationName,
            subject: parsed.data.subject ?? existing.subject,
            description: parsed.data.description ?? existing.description,
            totalQuestions: key.totalQuestions,
            answerOptions: JSON.stringify(key.answerOptions),
            questionNumbers: JSON.stringify(key.entries.map((entry) => entry.questionNumber)),
            sourceType: parsed.data.sourceType ?? existing.sourceType,
            entries: {
              create: key.entries.map((entry) => ({
                questionNumber: entry.questionNumber,
                correctAnswer: entry.correctAnswer,
                section: entry.section ?? null,
                confidence: entry.confidence ?? null,
                sourceRef: entry.sourceRef ?? null,
              })),
            },
          },
          include: { entries: { orderBy: { questionNumber: 'asc' } } },
        });
      });

      return { answerSheet: serializeAnswerSheet(sheet), warnings: validation.warnings };
    },
  );

  app.post(
    '/api/v1/answer-sheets/:id/duplicate',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { id } = routeParams<{ id: string }>(request);

      const existing = await prisma.answerSheet.findFirst({
        where: { id, deletedAt: null },
        include: { entries: { orderBy: { questionNumber: 'asc' } } },
      });
      if (!existing) throw new NotFoundError('That answer sheet does not exist.');

      const copy = await prisma.answerSheet.create({
        data: {
          userId: request.authUser!.id,
          title: `${existing.title} (copy)`,
          examinationName: existing.examinationName,
          subject: existing.subject,
          description: existing.description,
          totalQuestions: existing.totalQuestions,
          answerOptions: existing.answerOptions,
          questionNumbers: existing.questionNumbers,
          sourceType: 'duplicate',
          sourceDocumentId: existing.sourceDocumentId,
          entries: {
            create: existing.entries.map((entry) => ({
              questionNumber: entry.questionNumber,
              correctAnswer: entry.correctAnswer,
              section: entry.section,
              confidence: entry.confidence,
              sourceRef: entry.sourceRef,
            })),
          },
        },
        include: { entries: { orderBy: { questionNumber: 'asc' } } },
      });

      await reply.status(201).send({ answerSheet: serializeAnswerSheet(copy) });
    },
  );

  app.delete(
    '/api/v1/answer-sheets/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const result = await prisma.answerSheet.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      if (result.count === 0) throw new NotFoundError('That answer sheet does not exist.');
      return { deleted: true };
    },
  );

  /**
   * Validates a key without saving it. The mobile creator uses this to
   * give feedback while the user types.
   */
  app.post(
    '/api/v1/answer-sheets/validate',
    { preHandler: app.authenticate },
    async (request) => {
      const validation = validateAnswerKey(request.body);
      return {
        valid: validation.valid,
        errors: validation.errors,
        warnings: validation.warnings,
      };
    },
  );
}

/**
 * Normalises the entries of a key for storage.
 */
export function normaliseEntries(
  entries: AnswerKeyEntry[],
  options: string[],
): AnswerKeyEntry[] {
  return entries.map((entry) => ({
    ...entry,
    correctAnswer: normalizeOptionLabel(entry.correctAnswer, options) ?? entry.correctAnswer,
  }));
}
