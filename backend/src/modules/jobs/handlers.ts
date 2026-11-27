import { prisma } from '../../db/prisma.js';
import { decodeDocument } from '../../cv/io.js';
import { resolveModelConfiguration } from '../ai/registry.js';
import { runDocumentImport } from '../ai/orchestrator.js';
import { normalizeOptionLabel } from '../../core/answerKey.js';
import type { JobQueue, JobPayload } from '../../queue/index.js';
import type { Env } from '../../config/env.js';
import type { StorageDriver } from '../../storage/index.js';
import type { StructuredAnswerKey } from '../ai/orchestrator.js';

/**
 * Registers the background job handlers.
 *
 * The AI import runs here so that the mobile client never waits on a long
 * model call; it polls the job status instead.
 */
export function registerJobHandlers(
  queue: JobQueue,
  env: Env,
  storage: StorageDriver,
): void {
  queue.registerHandler('document_import', async (payload: JobPayload) => {
    const documentId = String(payload.data.documentId ?? '');
    if (!documentId) throw new Error('The job did not name a document.');

    const document = await prisma.uploadedDocument.findUnique({
      where: { id: documentId },
    });
    if (!document) throw new Error('The document no longer exists.');

    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: { progress: 0.1, progressNote: 'Reading the document' },
    });

    const buffer = await storage.get(document.storageKey);
    const decoded = await decodeDocument(buffer, document.mimeType);

    await prisma.uploadedDocument.update({
      where: { id: documentId },
      data: { pageCount: decoded.pageCount },
    });

    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: { progress: 0.3, progressNote: 'Extracting the document content' },
    });

    const documentConfiguration = await resolveModelConfiguration(
      payload.userId,
      'document',
      env,
    );
    const interpretationConfiguration = await resolveModelConfiguration(
      payload.userId,
      'interpretation',
      env,
    );

    const { extraction, rawText, answerKey } = await runDocumentImport(
      documentConfiguration,
      interpretationConfiguration,
      decoded.pagePngs.map((png) => ({ buffer: png, mimeType: 'image/png' })),
    );

    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: { progress: 0.75, progressNote: 'Building the answer key' },
    });

    // The model's output is stored as-is so that it can be reviewed, and a
    // deterministic pass turns it into entries that are safe to store.
    const validated = validateStructuredKey(answerKey);

    await prisma.documentExtraction.createMany({
      data: [
        {
          documentId,
          userId: payload.userId,
          stage: 'stage1_raw',
          adapterKind: documentConfiguration.adapterKind,
          modelId: documentConfiguration.model,
          rawContent: rawText.slice(0, 200_000),
          data: JSON.stringify(extraction),
          warnings: JSON.stringify(extraction.notes),
          attempt: 1,
        },
        {
          documentId,
          userId: payload.userId,
          stage: 'stage2_structured',
          adapterKind: interpretationConfiguration.adapterKind,
          modelId: interpretationConfiguration.model,
          rawContent: null,
          data: JSON.stringify(validated),
          warnings: JSON.stringify(validated.warnings),
          confidence: validated.confidence,
          attempt: 1,
        },
      ],
    });

    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: {
        progress: 1,
        progressNote: 'Ready for review',
        result: JSON.stringify({
          documentId,
          answerKey: validated,
        }),
      },
    });
  });

  queue.registerHandler('omr_recognition', async (payload: JobPayload) => {
    // Recognition currently runs inline during the scan upload; this handler
    // exists so that a queued re-scan can be added without a schema change.
    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: { progress: 1, progressNote: 'Recognition complete' },
    });
  });

  queue.registerHandler('evaluation', async (payload: JobPayload) => {
    await prisma.processingJob.update({
      where: { id: payload.recordId },
      data: { progress: 1, progressNote: 'Evaluation complete' },
    });
  });
}

/**
 * Turns the model's answer key into a deterministic, storable structure.
 *
 * The model is never trusted: entries without a usable answer are dropped,
 * duplicates are resolved in favour of the first occurrence and every
 * problem is recorded as a warning.
 */
export function validateStructuredKey(key: StructuredAnswerKey): {
  totalQuestions: number;
  answerOptions: string[];
  sections: StructuredAnswerKey['sections'];
  answers: Array<{
    questionNumber: number;
    correctAnswer: string | null;
    status: 'resolved' | 'unresolved' | 'ambiguous';
    section: string | null;
    sourceRef: string | null;
    reason: string | null;
  }>;
  warnings: string[];
  confidence: number;
} {
  const warnings = [...key.warnings];
  const seen = new Map<number, number>();

  const options = key.answerOptions
    .map((option) => option.trim().toUpperCase())
    .filter((option) => option.length > 0);

  const answers: Array<{
    questionNumber: number;
    correctAnswer: string | null;
    status: 'resolved' | 'unresolved' | 'ambiguous';
    section: string | null;
    sourceRef: string | null;
    reason: string | null;
  }> = [];

  for (const answer of key.answers) {
    const existing = seen.get(answer.questionNumber);
    if (existing !== undefined) {
      warnings.push(
        `Question ${answer.questionNumber} appears more than once in the extracted answer key.`,
      );
      continue;
    }
    seen.set(answer.questionNumber, answers.length);

    if (answer.status !== 'resolved') {
      answers.push({
        questionNumber: answer.questionNumber,
        correctAnswer: null,
        status: answer.status,
        section: answer.section,
        sourceRef: answer.sourceRef,
        reason: answer.reason,
      });
      continue;
    }

    const normalized = normalizeOptionLabel(answer.correctAnswer ?? '', options);
    if (normalized === null) {
      warnings.push(
        `Question ${answer.questionNumber} has the answer "${answer.correctAnswer}", which is not one of the available options.`,
      );
      answers.push({
        questionNumber: answer.questionNumber,
        correctAnswer: null,
        status: 'unresolved',
        section: answer.section,
        sourceRef: answer.sourceRef,
        reason: 'The extracted answer is not one of the available options.',
      });
      continue;
    }

    answers.push({
      questionNumber: answer.questionNumber,
      correctAnswer: normalized,
      status: 'resolved',
      section: answer.section,
      sourceRef: answer.sourceRef,
      reason: answer.reason,
    });
  }

  const unresolved = answers.filter((answer) => answer.correctAnswer === null).length;
  if (unresolved > 0) {
    warnings.push(
      `${unresolved} question(s) could not be resolved automatically. Please review them before saving.`,
    );
  }

  return {
    totalQuestions: Math.max(key.totalQuestions, answers.length),
    answerOptions: options.length > 0 ? options : ['A', 'B', 'C', 'D'],
    sections: key.sections,
    answers: answers.sort((a, b) => a.questionNumber - b.questionNumber),
    warnings,
    confidence: key.confidence,
  };
}
