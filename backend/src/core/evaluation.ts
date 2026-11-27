import { isSequential, normalizeOptionLabel } from './answerKey.js';
import {
  DEFAULT_MARKING_SCHEME,
  type AnswerKeyEntry,
  type AnswerOptions,
  type EvaluationOutcome,
  type MarkingScheme,
  type MismatchReport,
  type OMRResponse,
  type QuestionEvaluation,
  type QuestionEvaluationStatus,
} from './types.js';

/** Input to the evaluation engine. */
export interface EvaluateInput {
  /** The responses recognised on the scanned sheet. */
  responses: readonly OMRResponse[];
  /** The answer key entries, matched by question number. */
  keyEntries: readonly AnswerKeyEntry[];
  /** The option labels the answer key allows. */
  keyOptions: AnswerOptions;
  /** The option labels the scanned sheet actually uses, when known. */
  sheetOptions?: AnswerOptions;
  /** The number of questions the answer sheet claims to hold. */
  keyTotalQuestions?: number;
  /** The marking scheme to apply. */
  markingScheme?: MarkingScheme;
}

export interface EvaluateResult {
  outcome: EvaluationOutcome;
}

function duplicates(numbers: readonly number[]): number[] {
  const seen = new Set<number>();
  const dups = new Set<number>();
  for (const number of numbers) {
    if (seen.has(number)) dups.add(number);
    else seen.add(number);
  }
  return [...dups].sort((a, b) => a - b);
}

/**
 * Builds the mismatch report describing how the scanned sheet and the answer
 * key differ in size and numbering.
 */
export function buildMismatchReport(
  responses: readonly OMRResponse[],
  keyEntries: readonly AnswerKeyEntry[],
  keyTotalQuestions?: number,
): MismatchReport {
  const omrNumbers = responses.map((response) => response.questionNumber);
  const keyNumbers = keyEntries.map((entry) => entry.questionNumber);

  const omrSet = new Set(omrNumbers);
  const keySet = new Set(keyNumbers);

  const missingFromKey = [...omrSet].filter((number) => !keySet.has(number)).sort((a, b) => a - b);
  const missingFromOmr = [...keySet].filter((number) => !omrSet.has(number)).sort((a, b) => a - b);

  const omrQuestionCount = omrSet.size;
  const keyQuestionCount = keySet.size;
  const countsMatch = omrQuestionCount === keyQuestionCount;

  const warnings: string[] = [];

  if (!countsMatch) {
    if (keyQuestionCount > omrQuestionCount) {
      warnings.push(
        `The selected answer sheet contains ${keyQuestionCount} questions, but the scanned OMR sheet contains only ${omrQuestionCount} questions.`,
      );
      warnings.push(
        `Only the ${omrQuestionCount} questions present on the scanned sheet will be evaluated. The remaining ${keyQuestionCount - omrQuestionCount} questions in the answer sheet have no matching question on the sheet and will be ignored.`,
      );
    } else {
      warnings.push(
        `The selected answer sheet contains ${keyQuestionCount} questions, but the scanned OMR sheet contains ${omrQuestionCount} questions.`,
      );
      warnings.push(
        `Only the ${keyQuestionCount} matching questions will be evaluated. The remaining ${omrQuestionCount - keyQuestionCount} questions on the scanned sheet have no answer in the answer sheet and will be marked as NOT EVALUATED.`,
      );
    }
  }

  if (missingFromKey.length > 0) {
    warnings.push(
      `${missingFromKey.length} question(s) on the scanned sheet are not present in the answer key: ${formatNumbers(missingFromKey)}.`,
    );
  }

  if (missingFromOmr.length > 0) {
    warnings.push(
      `${missingFromOmr.length} question(s) in the answer key were not found on the scanned sheet: ${formatNumbers(missingFromOmr)}.`,
    );
  }

  const duplicateKeyQuestions = duplicates(keyNumbers);
  if (duplicateKeyQuestions.length > 0) {
    warnings.push(
      `The answer key contains duplicate question numbers: ${formatNumbers(duplicateKeyQuestions)}.`,
    );
  }

  const duplicateOmrQuestions = duplicates(omrNumbers);
  if (duplicateOmrQuestions.length > 0) {
    warnings.push(
      `The scanned sheet reported duplicate question numbers: ${formatNumbers(duplicateOmrQuestions)}.`,
    );
  }

  const omrNumberingIsSequential = isSequential([...omrSet]);
  const keyNumberingIsSequential = isSequential([...keySet]);

  if (!omrNumberingIsSequential && omrSet.size > 0) {
    warnings.push(
      'The question numbers detected on the sheet are not a continuous run. Answers were matched by number rather than position.',
    );
  }

  if (!keyNumberingIsSequential && keySet.size > 0) {
    warnings.push(
      'The answer key uses non-sequential question numbers. Answers were matched by number rather than position.',
    );
  }

  if (keyTotalQuestions !== undefined && keyTotalQuestions !== keySet.size) {
    warnings.push(
      `The answer sheet declares ${keyTotalQuestions} questions but only ${keySet.size} answers are stored.`,
    );
  }

  return {
    omrQuestionCount,
    keyQuestionCount,
    countsMatch,
    missingFromKey,
    missingFromOmr,
    duplicateKeyQuestions,
    duplicateOmrQuestions,
    omrNumberingIsSequential,
    keyNumberingIsSequential,
    warnings,
  };
}

function formatNumbers(numbers: readonly number[]): string {
  if (numbers.length <= 12) return numbers.join(', ');
  return `${numbers.slice(0, 12).join(', ')} and ${numbers.length - 12} more`;
}

/**
 * Compares a scanned sheet against an answer key.
 *
 * Matching is performed by **question number**, never by array position, so
 * non-sequential and non-contiguous numbering works correctly.
 *
 * A question is only evaluated when it exists on the scanned sheet *and* has
 * an answer in the key. Questions on the sheet without a key entry are marked
 * `not_evaluated` — they are never counted as incorrect.
 */
export function evaluateSheet(input: EvaluateInput): EvaluationOutcome {
  const scheme = input.markingScheme ?? DEFAULT_MARKING_SCHEME;
  const keyOptions = input.keyOptions;

  // Index the key by question number. The first entry wins; duplicates are
  // reported through the mismatch report rather than silently overwriting.
  const keyMap = new Map<number, AnswerKeyEntry>();
  for (const entry of input.keyEntries) {
    if (!keyMap.has(entry.questionNumber)) keyMap.set(entry.questionNumber, entry);
  }

  // Index the sheet responses by question number, keeping the first response.
  const responseMap = new Map<number, OMRResponse>();
  for (const response of input.responses) {
    if (!responseMap.has(response.questionNumber)) {
      responseMap.set(response.questionNumber, response);
    }
  }

  const mismatchReport = buildMismatchReport(
    input.responses,
    input.keyEntries,
    input.keyTotalQuestions,
  );

  // Detect a mismatch between the option labels used by the key and by the
  // sheet, which otherwise shows up as every answer being "incorrect".
  if (input.sheetOptions && input.sheetOptions.length > 0) {
    const sheetLabels = new Set(input.sheetOptions.map((option) => option.trim().toUpperCase()));
    const keyLabels = new Set(keyOptions.map((option) => option.trim().toUpperCase()));
    const onlyInKey = [...keyLabels].filter((label) => !sheetLabels.has(label));
    const onlyOnSheet = [...sheetLabels].filter((label) => !keyLabels.has(label));
    if (onlyInKey.length > 0 || onlyOnSheet.length > 0) {
      mismatchReport.warnings.push(
        `The answer key and the scanned sheet use different answer option formats (key: ${[...keyLabels].join(', ')}; sheet: ${[...sheetLabels].join(', ')}). Answers were normalised before comparison.`,
      );
    }
  }

  const questions: QuestionEvaluation[] = [];
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let ambiguousCount = 0;
  let notEvaluatedCount = 0;
  let scorableCount = 0;
  let score = 0;

  const sortedResponses = [...responseMap.values()].sort(
    (a, b) => a.questionNumber - b.questionNumber,
  );

  for (const response of sortedResponses) {
    const keyEntry = keyMap.get(response.questionNumber);
    const correctAnswer = keyEntry ? keyEntry.correctAnswer : null;

    // A key entry with a blank answer cannot grade the question.
    const keyAnswerUsable =
      keyEntry !== undefined &&
      typeof keyEntry.correctAnswer === 'string' &&
      keyEntry.correctAnswer.trim().length > 0;

    if (!keyAnswerUsable) {
      notEvaluatedCount += 1;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: response.selectedOption ?? null,
        correctAnswer: null,
        status: 'not_evaluated',
        score: 0,
        note:
          keyEntry === undefined
            ? 'No answer for this question in the selected answer sheet.'
            : 'The answer sheet has no correct answer recorded for this question.',
      });
      continue;
    }

    scorableCount += 1;

    if (response.status === 'unanswered') {
      unansweredCount += 1;
      const unansweredScore = scheme.unanswered;
      score += unansweredScore;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: null,
        correctAnswer,
        status: 'unanswered',
        score: unansweredScore,
        note: 'No mark was detected for this question.',
      });
      continue;
    }

    if (response.status === 'multiple') {
      ambiguousCount += 1;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: response.selectedOption ?? null,
        correctAnswer,
        status: 'multiple',
        score: 0,
        note: `More than one option was marked (${response.markedOptions.join(', ')}). Review this question before it is graded.`,
      });
      continue;
    }

    if (response.status === 'ambiguous') {
      ambiguousCount += 1;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: response.selectedOption ?? null,
        correctAnswer,
        status: 'ambiguous',
        score: 0,
        note: 'The mark on this question was unclear. Review it before it is graded.',
      });
      continue;
    }

    if (response.status === 'invalid') {
      notEvaluatedCount += 1;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: response.selectedOption ?? null,
        correctAnswer,
        status: 'not_evaluated',
        score: 0,
        note: 'This question could not be located on the scanned sheet.',
      });
      continue;
    }

    // status === 'answered'
    const normalizedUser = normalizeOptionLabel(response.selectedOption ?? '', keyOptions);
    const normalizedKey = normalizeOptionLabel(correctAnswer, keyOptions);
    const isCorrect =
      normalizedUser !== null && normalizedKey !== null && normalizedUser === normalizedKey;

    if (isCorrect) {
      correctCount += 1;
      score += scheme.correct;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: normalizedUser,
        correctAnswer: normalizedKey,
        status: 'correct',
        score: scheme.correct,
        note: null,
      });
    } else {
      incorrectCount += 1;
      score += scheme.incorrect;
      questions.push({
        questionNumber: response.questionNumber,
        userAnswer: normalizedUser,
        correctAnswer: normalizedKey,
        status: 'incorrect',
        score: scheme.incorrect,
        note:
          normalizedUser === null
            ? 'The marked answer could not be matched to an answer option.'
            : null,
      });
    }
  }

  const totalDetected = questions.length;
  const evaluatedCount = correctCount + incorrectCount;
  const maxScore = scorableCount * scheme.correct;
  const accuracy = totalDetected > 0 ? (correctCount / totalDetected) * 100 : 0;

  return {
    totalDetected,
    evaluatedCount,
    correctCount,
    incorrectCount,
    unansweredCount,
    ambiguousCount,
    notEvaluatedCount,
    score,
    maxScore,
    accuracy: round(accuracy, 2),
    markingScheme: scheme,
    mismatchReport,
    questions,
  };
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** Statuses that indicate the question was not given a definite verdict. */
export const NON_GRADED_STATUSES: ReadonlySet<QuestionEvaluationStatus> = new Set([
  'unanswered',
  'ambiguous',
  'multiple',
  'not_evaluated',
]);
