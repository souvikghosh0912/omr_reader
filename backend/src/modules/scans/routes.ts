import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { routeParams, routeQuery } from '../../lib/http.js';
import { prisma } from '../../db/prisma.js';
import { decodeDocument, detectMimeType } from '../../cv/io.js';
import { runOMRPipeline } from '../../cv/pipeline.js';
import type { OMRResponse } from '../../core/types.js';
import { NotFoundError, UploadError, ValidationError } from '../../lib/errors.js';
import { buildStorageKey, type StorageDriver } from '../../storage/index.js';
import type { Env } from '../../config/env.js';

const updateResponsesSchema = z.object({
  responses: z
    .array(
      z.object({
        questionNumber: z.number().int().min(1),
        status: z.enum(['answered', 'unanswered', 'multiple', 'ambiguous', 'invalid']),
        selectedOption: z.string().nullish(),
        markedOptions: z.array(z.string()).default([]),
        confidence: z.number().min(0).max(1).default(0),
        fillRatio: z.number().min(0).max(1).default(0),
      }),
    )
    .min(1),
});

/** Registers the scanning routes. */
export async function scanRoutes(
  app: FastifyInstance,
  options: { storage: StorageDriver; env: Env },
): Promise<void> {
  const { storage, env } = options;

  /**
   * Uploads a captured sheet and runs the recognition pipeline over it.
   */
  app.post(
    '/api/v1/scans',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const upload = await request.file({ limits: { fileSize: env.MAX_UPLOAD_BYTES } });
      if (!upload) throw new UploadError('No image was supplied.');

      const buffer = await upload.toBuffer();
      if (buffer.length === 0) throw new UploadError('The captured image is empty.');

      const detected = detectMimeType(buffer);
      const mimeType = detected ?? upload.mimetype ?? 'image/jpeg';
      if (!mimeType.startsWith('image/')) {
        throw new UploadError('Only image files can be scanned.', 'unsupported_file_type');
      }

      const userId = request.authUser!.id;
      const extension = mimeType === 'image/png' ? 'png' : 'jpg';

      const decoded = await decodeDocument(buffer, mimeType);
      const page = decoded.pages[0];
      if (!page) throw new UploadError('The captured image could not be read.');

      const pipeline = runOMRPipeline(page, {
        answerOptions: ['A', 'B', 'C', 'D'],
      });

      const scan = await prisma.scanSession.create({
        data: {
          userId,
          imageKey: 'pending',
          mimeType,
          sizeBytes: buffer.length,
          status: pipeline.responses.length > 0 ? 'reviewed' : 'failed',
          detectionMeta: JSON.stringify({
            quality: pipeline.quality,
            detection: pipeline.detection,
            rotation: pipeline.rotation,
            orientationAmbiguous: pipeline.orientationAmbiguous,
            warnings: pipeline.warnings,
          }),
          examMetadata: JSON.stringify({}),
          recognitions: {
            create: pipeline.responses.map((response) => ({
              questionNumber: response.questionNumber,
              status: response.status,
              selectedOption: response.selectedOption,
              markedOptions: JSON.stringify(response.markedOptions),
              confidence: response.confidence,
              fillRatio: response.fillRatio,
            })),
          },
        },
        include: { recognitions: { orderBy: { questionNumber: 'asc' } } },
      });

      const key = buildStorageKey(userId, 'scans', scan.id, extension, buffer);
      await storage.put(key, buffer, mimeType);
      await prisma.scanSession.update({ where: { id: scan.id }, data: { imageKey: key } });

      await reply.status(201).send({ scan: serializeScan(scan, storage) });
    },
  );

  app.get(
    '/api/v1/scans/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const scan = await prisma.scanSession.findFirst({
        where: { id, deletedAt: null },
        include: {
          recognitions: { orderBy: { questionNumber: 'asc' } },
          answerSheet: true,
        },
      });

      if (!scan) throw new NotFoundError('That scan does not exist.');
      return { scan: serializeScan(scan, storage) };
    },
  );

  /**
   * Stores the answers the user corrected on the confirmation screen.
   */
  app.patch(
    '/api/v1/scans/:id/responses',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const scan = await prisma.scanSession.findFirst({
        where: { id, deletedAt: null },
      });
      if (!scan) throw new NotFoundError('That scan does not exist.');

      const parsed = updateResponsesSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid responses.');
      }

      await prisma.$transaction(async (tx) => {
        await tx.oMRRecognition.deleteMany({ where: { scanSessionId: id } });

        await tx.oMRRecognition.createMany({
          data: parsed.data.responses.map((response) => ({
            scanSessionId: id,
            questionNumber: response.questionNumber,
            status: response.status,
            selectedOption: response.selectedOption ?? null,
            markedOptions: JSON.stringify(response.markedOptions),
            confidence: response.confidence,
            fillRatio: response.fillRatio,
          })),
        });

        await tx.scanSession.update({ where: { id }, data: { status: 'reviewed' } });
      });

      const updated = await prisma.scanSession.findUniqueOrThrow({
        where: { id },
        include: { recognitions: { orderBy: { questionNumber: 'asc' } } },
      });

      return { scan: serializeScan(updated, storage) };
    },
  );

  /**
   * Compares a scan with a candidate answer sheet before the user commits
   * to an evaluation, so that a question-count mismatch can be shown.
   */
  app.get(
    '/api/v1/scans/:id/preflight',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);
      const { answerSheetId } = request.query as { answerSheetId?: string };

      const scan = await prisma.scanSession.findFirst({
        where: { id, deletedAt: null },
        include: { recognitions: true },
      });
      if (!scan) throw new NotFoundError('That scan does not exist.');

      if (!answerSheetId) {
        return {
          detectedQuestionCount: scan.recognitions.length,
          answerSheet: null,
          mismatch: null,
        };
      }

      const sheet = await prisma.answerSheet.findFirst({
        where: { id: answerSheetId, deletedAt: null },
        include: { entries: true },
      });
      if (!sheet) throw new NotFoundError('That answer sheet does not exist.');

      const detectedQuestionCount = scan.recognitions.length;
      const keyQuestionCount = sheet.entries.length;

      return {
        detectedQuestionCount,
        answerSheet: {
          id: sheet.id,
          title: sheet.title,
          totalQuestions: sheet.totalQuestions,
          entryCount: keyQuestionCount,
        },
        mismatch:
          detectedQuestionCount === keyQuestionCount
            ? null
            : {
                detectedQuestionCount,
                keyQuestionCount,
                warning:
                  keyQuestionCount > detectedQuestionCount
                    ? `The selected answer sheet contains ${keyQuestionCount} questions, but the scanned OMR sheet contains only ${detectedQuestionCount} questions.`
                    : `The selected answer sheet contains ${keyQuestionCount} questions, but the scanned OMR sheet contains ${detectedQuestionCount} questions.`,
                detail:
                  keyQuestionCount > detectedQuestionCount
                    ? `Only the ${detectedQuestionCount} questions present on the scanned sheet will be evaluated. The remaining ${keyQuestionCount - detectedQuestionCount} questions in the answer sheet have no matching question on the sheet and will be ignored.`
                    : `Only the ${keyQuestionCount} matching questions will be evaluated. The remaining ${detectedQuestionCount - keyQuestionCount} questions on the scanned sheet have no answer in the answer sheet and will be marked as NOT EVALUATED.`,
              },
      };
    },
  );

  app.delete(
    '/api/v1/scans/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const result = await prisma.scanSession.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date() },
      });

      if (result.count === 0) throw new NotFoundError('That scan does not exist.');
      return { deleted: true };
    },
  );
}

/** Serialises a scan session for the API. */
export function serializeScan(
  scan: {
    id: string;
    imageKey: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    detectionMeta: string;
    examMetadata: string;
    createdAt: Date;
    answerSheetId: string | null;
    recognitions: Array<{
      questionNumber: number;
      status: string;
      selectedOption: string | null;
      markedOptions: string;
      confidence: number;
      fillRatio: number;
    }>;
  },
  storage: StorageDriver,
) {
  return {
    id: scan.id,
    status: scan.status,
    imageUrl: storage.publicUrl(scan.imageKey),
    mimeType: scan.mimeType,
    sizeBytes: scan.sizeBytes,
    answerSheetId: scan.answerSheetId,
    createdAt: scan.createdAt,
    detection: JSON.parse(scan.detectionMeta) as unknown,
    examMetadata: JSON.parse(scan.examMetadata) as unknown,
    responses: scan.recognitions.map(
      (recognition): OMRResponse => ({
        questionNumber: recognition.questionNumber,
        status: recognition.status as OMRResponse['status'],
        selectedOption: recognition.selectedOption,
        markedOptions: JSON.parse(recognition.markedOptions) as string[],
        confidence: recognition.confidence,
        fillRatio: recognition.fillRatio,
      }),
    ),
  };
}
