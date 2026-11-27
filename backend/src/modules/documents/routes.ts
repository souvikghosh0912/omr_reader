import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { routeParams, routeQuery } from '../../lib/http.js';
import { prisma } from '../../db/prisma.js';
import { decodeDocument, detectMimeType, MAX_PAGES_PER_DOCUMENT } from '../../cv/io.js';
import { UploadError, ValidationError, NotFoundError } from '../../lib/errors.js';
import { buildStorageKey, type StorageDriver } from '../../storage/index.js';
import type { JobQueue } from '../../queue/index.js';
import type { Env } from '../../config/env.js';
import { sha256 } from '../../lib/crypto.js';

/** The file types the importer accepts. */
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/tiff',
]);

const EXTENSION_BY_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/tiff': 'tif',
};

const createJobSchema = z.object({
  documentId: z.string().uuid(),
});

/** Registers the document upload and AI import routes. */
export async function documentRoutes(
  app: FastifyInstance,
  options: { storage: StorageDriver; queue: JobQueue; env: Env },
): Promise<void> {
  const { storage, queue, env } = options;

  app.post(
    '/api/v1/documents',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const upload = await request.file({ limits: { fileSize: env.MAX_UPLOAD_BYTES } });

      if (!upload) throw new UploadError('No file was supplied.');

      const buffer = await upload.toBuffer();

      if (buffer.length === 0) throw new UploadError('The uploaded file is empty.');
      if (buffer.length > env.MAX_UPLOAD_BYTES) {
        throw new UploadError(
          `The file is larger than the ${Math.round(env.MAX_UPLOAD_BYTES / (1024 * 1024))}MB limit.`,
        );
      }

      // The declared type is not trusted; the content is inspected.
      const detected = detectMimeType(buffer);
      const declared = upload.mimetype?.toLowerCase() ?? '';

      const mimeType = detected ?? declared;
      if (!mimeType || !ALLOWED_MIME_TYPES.has(mimeType)) {
        throw new UploadError(
          'That file type is not supported. Upload a PDF, JPG, PNG or WEBP document.',
          'unsupported_file_type',
        );
      }

      const extension = EXTENSION_BY_MIME[mimeType] ?? 'bin';
      const userId = request.authUser!.id;

      const document = await prisma.uploadedDocument.create({
        data: {
          userId,
          filename: upload.filename ?? `upload.${extension}`,
          mimeType,
          sizeBytes: buffer.length,
          storageKey: 'pending',
          sha256: sha256(buffer),
          kind: 'answer_key',
          status: 'pending',
        },
      });

      const key = buildStorageKey(userId, 'documents', document.id, extension, buffer);
      await storage.put(key, buffer, mimeType);

      await prisma.uploadedDocument.update({
        where: { id: document.id },
        data: { storageKey: key, status: 'ready' },
      });

      const job = await prisma.processingJob.create({
        data: {
          userId,
          type: 'document_import',
          status: 'queued',
          payload: JSON.stringify({ documentId: document.id }),
          idempotencyKey: `document_import:${document.id}`,
        },
      });

      await queue.enqueue({
        type: 'document_import',
        userId,
        recordId: job.id,
        data: { documentId: document.id },
      });

      await reply.status(202).send({
        document: {
          id: document.id,
          filename: document.filename,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          status: document.status,
          createdAt: document.createdAt,
        },
        jobId: job.id,
      });
    },
  );

  app.get(
    '/api/v1/documents/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const document = await prisma.uploadedDocument.findFirst({
        where: { id, deletedAt: null },
      });

      if (!document) throw new NotFoundError('That document does not exist.');

      return {
        document: {
          id: document.id,
          filename: document.filename,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          status: document.status,
          pageCount: document.pageCount,
          createdAt: document.createdAt,
          url: storage.publicUrl(document.storageKey),
        },
      };
    },
  );

  /**
   * Creates an import job for a document that was uploaded earlier.
   */
  app.post(
    '/api/v1/documents/:id/import',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { id } = routeParams<{ id: string }>(request);

      const document = await prisma.uploadedDocument.findFirst({
        where: { id, deletedAt: null },
      });
      if (!document) throw new NotFoundError('That document does not exist.');

      const job = await prisma.processingJob.create({
        data: {
          userId: request.authUser!.id,
          type: 'document_import',
          status: 'queued',
          payload: JSON.stringify({ documentId: document.id }),
        },
      });

      await queue.enqueue({
        type: 'document_import',
        userId: request.authUser!.id,
        recordId: job.id,
        data: { documentId: document.id },
      });

      await reply.status(202).send({ jobId: job.id });
    },
  );

  /**
   * Reports the state of a background job.
   *
   * The mobile client polls this while an import runs.
   */
  app.get(
    '/api/v1/jobs/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const job = await prisma.processingJob.findFirst({
        where: { id },
      });

      if (!job) throw new NotFoundError('That job does not exist.');

      return {
        job: {
          id: job.id,
          type: job.type,
          status: job.status,
          progress: job.progress,
          progressNote: job.progressNote,
          error: job.error,
          attempts: job.attempts,
          createdAt: job.createdAt,
          completedAt: job.completedAt,
          result: job.result ? (JSON.parse(job.result) as unknown) : null,
        },
      };
    },
  );

  void createJobSchema;
  void decodeDocument;
  void MAX_PAGES_PER_DOCUMENT;
}
