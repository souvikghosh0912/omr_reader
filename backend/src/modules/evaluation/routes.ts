import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { routeParams, routeQuery } from '../../lib/http.js';
import { prisma } from '../../db/prisma.js';
import { evaluateSheet } from '../../core/evaluation.js';
import { DEFAULT_MARKING_SCHEME, type MarkingScheme, type OMRResponse } from '../../core/types.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import type { StorageDriver } from '../../storage/index.js';

const evaluateSchema = z.object({
  answerSheetId: z.string().uuid(),
  /** Set to false to refuse the evaluation when the question counts differ. */
  acknowledgeMismatch: z.boolean().default(false),
  markingScheme: z
    .object({
      correct: z.number(),
      incorrect: z.number(),
      unanswered: z.number(),
    })
    .partial()
    .optional(),
});

/** Registers the evaluation routes. */
export async function evaluationRoutes(
  app: FastifyInstance,
  options: { storage: StorageDriver },
): Promise<void> {
  const { storage } = options;

  /**
   * Evaluates a scan against an answer sheet.
   *
   * When the question counts differ the request is refused unless the
   * client has acknowledged the mismatch, so the user always sees the
   * warning first.
   */
  app.post(
    '/api/v1/scans/:id/evaluate',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { id } = routeParams<{ id: string }>(request);

      const parsed = evaluateSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid request.');
      }

      const scan = await prisma.scanSession.findFirst({
        where: { id, deletedAt: null },
        include: { recognitions: { orderBy: { questionNumber: 'asc' } } },
      });
      if (!scan) throw new NotFoundError('That scan does not exist.');

      const sheet = await prisma.answerSheet.findFirst({
        where: {
          id: parsed.data.answerSheetId,
          deletedAt: null,
        },
        include: { entries: true },
      });
      if (!sheet) throw new NotFoundError('That answer sheet does not exist.');

      const responses: OMRResponse[] = scan.recognitions.map((recognition) => ({
        questionNumber: recognition.questionNumber,
        status: recognition.status as OMRResponse['status'],
        selectedOption: recognition.selectedOption,
        markedOptions: JSON.parse(recognition.markedOptions) as string[],
        confidence: recognition.confidence,
        fillRatio: recognition.fillRatio,
      }));

      const keyOptions = JSON.parse(sheet.answerOptions) as string[];
      const sheetOptions = keyOptions;

      const scheme: MarkingScheme = {
        ...DEFAULT_MARKING_SCHEME,
        ...(parsed.data.markingScheme ?? {}),
      };

      const outcome = evaluateSheet({
        responses,
        keyEntries: sheet.entries.map((entry) => ({
          questionNumber: entry.questionNumber,
          correctAnswer: entry.correctAnswer,
          section: entry.section,
          confidence: entry.confidence,
          sourceRef: entry.sourceRef,
        })),
        keyOptions,
        sheetOptions,
        keyTotalQuestions: sheet.totalQuestions,
        markingScheme: scheme,
      });

      if (!outcome.mismatchReport.countsMatch && !parsed.data.acknowledgeMismatch) {
        await reply.status(409).send({
          error: {
            code: 'question_count_mismatch',
            message:
              outcome.mismatchReport.keyQuestionCount > outcome.totalDetected
                ? `The selected answer sheet contains ${outcome.mismatchReport.keyQuestionCount} questions, but the scanned OMR sheet contains only ${outcome.totalDetected} questions.`
                : `The selected answer sheet contains ${outcome.mismatchReport.keyQuestionCount} questions, but the scanned OMR sheet contains ${outcome.totalDetected} questions.`,
            details: {
              mismatchReport: outcome.mismatchReport,
              warning:
                outcome.mismatchReport.keyQuestionCount > outcome.totalDetected
                  ? `The selected answer sheet contains ${outcome.mismatchReport.keyQuestionCount} questions, but the scanned OMR sheet contains only ${outcome.totalDetected} questions.`
                  : `The selected answer sheet contains ${outcome.mismatchReport.keyQuestionCount} questions, but the scanned OMR sheet contains ${outcome.totalDetected} questions.`,
              detail:
                outcome.mismatchReport.keyQuestionCount > outcome.totalDetected
                  ? `Only the ${outcome.totalDetected} questions present on the scanned sheet will be evaluated. The remaining ${outcome.mismatchReport.keyQuestionCount - outcome.totalDetected} questions in the answer sheet have no matching question on the sheet and will be ignored.`
                  : `Only the ${outcome.mismatchReport.keyQuestionCount} matching questions will be evaluated. The remaining ${outcome.totalDetected - outcome.mismatchReport.keyQuestionCount} questions on the scanned sheet have no answer in the answer sheet and will be marked as NOT EVALUATED.`,
            },
          },
        });
        return;
      }

      const evaluation = await prisma.evaluationResult.create({
        data: {
          userId: request.authUser!.id,
          scanSessionId: scan.id,
          answerSheetId: sheet.id,
          totalDetected: outcome.totalDetected,
          evaluatedCount: outcome.evaluatedCount,
          correctCount: outcome.correctCount,
          incorrectCount: outcome.incorrectCount,
          unansweredCount: outcome.unansweredCount,
          ambiguousCount: outcome.ambiguousCount,
          notEvaluatedCount: outcome.notEvaluatedCount,
          score: outcome.score,
          maxScore: outcome.maxScore,
          accuracy: outcome.accuracy,
          markingScheme: JSON.stringify(outcome.markingScheme),
          mismatchReport: JSON.stringify(outcome.mismatchReport),
          questionResults: {
            create: outcome.questions.map((question) => ({
              questionNumber: question.questionNumber,
              userAnswer: question.userAnswer,
              correctAnswer: question.correctAnswer,
              status: question.status,
              score: question.score,
              note: question.note,
            })),
          },
        },
        include: { questionResults: { orderBy: { questionNumber: 'asc' } } },
      });

      await prisma.scanSession.update({
        where: { id: scan.id },
        data: { status: 'evaluated', answerSheetId: sheet.id },
      });

      await reply.status(201).send({
        evaluation: serializeEvaluation(evaluation, sheet.title),
      });
    },
  );

  app.get(
    '/api/v1/evaluations/:id',
    { preHandler: app.authenticate },
    async (request) => {
      const { id } = routeParams<{ id: string }>(request);

      const evaluation = await prisma.evaluationResult.findFirst({
        where: { id },
        include: {
          questionResults: { orderBy: { questionNumber: 'asc' } },
          answerSheet: { select: { id: true, title: true } },
          scanSession: { select: { id: true, imageKey: true } },
        },
      });

      if (!evaluation) throw new NotFoundError('That result does not exist.');

      return {
        evaluation: {
          ...serializeEvaluation(evaluation, evaluation.answerSheet?.title ?? null),
          answerSheet: evaluation.answerSheet,
          scanImageUrl: evaluation.scanSession ? storage.publicUrl(evaluation.scanSession.imageKey) : null,
        },
      };
    },
  );

  /**
   * Exports a result as CSV or JSON.
   */
  app.get(
    '/api/v1/evaluations/:id/export',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { id } = routeParams<{ id: string }>(request);
      const { format } = routeQuery<{ format?: string }>(request);

      const evaluation = await prisma.evaluationResult.findFirst({
        where: { id },
        include: {
          questionResults: { orderBy: { questionNumber: 'asc' } },
          answerSheet: { select: { id: true, title: true } },
          scanSession: { select: { id: true, imageKey: true } },
        },
      });

      if (!evaluation) throw new NotFoundError('That result does not exist.');

      if (format === 'json') {
        return reply
          .header('Content-Type', 'application/json')
          .header(
            'Content-Disposition',
            `attachment; filename="omr-result-${evaluation.id}.json"`,
          )
          .send(
            JSON.stringify(
              {
                id: evaluation.id,
                answerSheet: evaluation.answerSheet,
                totals: {
                  totalDetected: evaluation.totalDetected,
                  evaluated: evaluation.evaluatedCount,
                  correct: evaluation.correctCount,
                  incorrect: evaluation.incorrectCount,
                  unanswered: evaluation.unansweredCount,
                  ambiguous: evaluation.ambiguousCount,
                  notEvaluated: evaluation.notEvaluatedCount,
                },
                score: evaluation.score,
                maxScore: evaluation.maxScore,
                accuracy: evaluation.accuracy,
                markingScheme: JSON.parse(evaluation.markingScheme) as MarkingScheme,
                mismatchReport: JSON.parse(evaluation.mismatchReport) as unknown,
                questions: evaluation.questionResults.map((question) => ({
                  questionNumber: question.questionNumber,
                  userAnswer: question.userAnswer,
                  correctAnswer: question.correctAnswer,
                  status: question.status,
                  score: question.score,
                  note: question.note,
                })),
                exportedAt: new Date().toISOString(),
              },
              null,
              2,
            ),
          );
      }

      const header = 'Question,Your answer,Correct answer,Status,Score,Note';
      const lines = evaluation.questionResults.map((question) =>
        [
          question.questionNumber,
          question.userAnswer ?? '',
          question.correctAnswer ?? '',
          question.status,
          question.score,
          (question.note ?? '').replace(/"/g, '""'),
        ]
          .map((value) => {
            const text = String(value);
            return text.includes(',') || text.includes('"') ? `"${text.replace(/"/g, '""')}"` : text;
          })
          .join(','),
      );

      const summary = [
        '',
        `Total detected,${evaluation.totalDetected}`,
        `Evaluated,${evaluation.evaluatedCount}`,
        `Correct,${evaluation.correctCount}`,
        `Incorrect,${evaluation.incorrectCount}`,
        `Unanswered,${evaluation.unansweredCount}`,
        `Ambiguous,${evaluation.ambiguousCount}`,
        `Not evaluated,${evaluation.notEvaluatedCount}`,
        `Score,${evaluation.score}`,
        `Accuracy,${evaluation.accuracy}%`,
      ];

      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="omr-result-${evaluation.id}.csv"`)
        .send([header, ...lines, ...summary].join('\n'));
    },
  );

  /**
   * Lists the scan history.
   */
  app.get(
    '/api/v1/history',
    { preHandler: app.authenticate },
    async (request) => {
      const { query, page, pageSize } = request.query as {
        query?: string;
        page?: string;
        pageSize?: string;
      };

      const pageNumber = Math.max(1, Number.parseInt(page ?? '1', 10) || 1);
      const size = Math.min(100, Math.max(1, Number.parseInt(pageSize ?? '30', 10) || 30));

      const where = {
        deletedAt: null,
        ...(query
          ? {
              OR: [
                { answerSheet: { title: { contains: query } } },
                { id: { contains: query } },
              ],
            }
          : {}),
      };

      const [scans, total] = await Promise.all([
        prisma.scanSession.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (pageNumber - 1) * size,
          take: size,
          include: {
            recognitions: { select: { status: true } },
            answerSheet: { select: { id: true, title: true } },
            evaluations: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                id: true,
                correctCount: true,
                incorrectCount: true,
                unansweredCount: true,
                totalDetected: true,
                accuracy: true,
                score: true,
              },
            },
          },
        }),
        prisma.scanSession.count({ where }),
      ]);

      return {
        items: scans.map((scan) => ({
          id: scan.id,
          status: scan.status,
          createdAt: scan.createdAt,
          imageUrl: storage.publicUrl(scan.imageKey),
          detectedQuestionCount: scan.recognitions.length,
          answerSheet: scan.answerSheet,
          evaluation: scan.evaluations[0] ?? null,
        })),
        page: pageNumber,
        pageSize: size,
        total,
        totalPages: Math.max(1, Math.ceil(total / size)),
      };
    },
  );
}

/** Serialises an evaluation result. */
export function serializeEvaluation(
  evaluation: {
    id: string;
    scanSessionId: string;
    answerSheetId: string | null;
    totalDetected: number;
    evaluatedCount: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    ambiguousCount: number;
    notEvaluatedCount: number;
    score: number;
    maxScore: number;
    accuracy: number;
    markingScheme: string;
    mismatchReport: string;
    createdAt: Date;
    questionResults: Array<{
      questionNumber: number;
      userAnswer: string | null;
      correctAnswer: string | null;
      status: string;
      score: number;
      note: string | null;
    }>;
  },
  answerSheetTitle: string | null,
) {
  return {
    id: evaluation.id,
    scanSessionId: evaluation.scanSessionId,
    answerSheetId: evaluation.answerSheetId,
    answerSheetTitle,
    totalDetected: evaluation.totalDetected,
    evaluatedCount: evaluation.evaluatedCount,
    correctCount: evaluation.correctCount,
    incorrectCount: evaluation.incorrectCount,
    unansweredCount: evaluation.unansweredCount,
    ambiguousCount: evaluation.ambiguousCount,
    notEvaluatedCount: evaluation.notEvaluatedCount,
    score: evaluation.score,
    maxScore: evaluation.maxScore,
    accuracy: evaluation.accuracy,
    markingScheme: JSON.parse(evaluation.markingScheme) as MarkingScheme,
    mismatchReport: JSON.parse(evaluation.mismatchReport) as unknown,
    createdAt: evaluation.createdAt,
    questions: evaluation.questionResults.map((question) => ({
      questionNumber: question.questionNumber,
      userAnswer: question.userAnswer,
      correctAnswer: question.correctAnswer,
      status: question.status,
      score: question.score,
      note: question.note,
    })),
  };
}
