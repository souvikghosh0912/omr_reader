/**
 * Domain types shared across the backend.
 *
 * These are deliberately transport-agnostic: the HTTP layer, the queue
 * workers and the persistence layer all speak in terms of these shapes.
 */

/** A single option label used for a question (e.g. "A", "B", "C", "D", "E"). */
export type OptionLabel = string;

/** The set of option labels a sheet/scan allows. */
export type AnswerOptions = OptionLabel[];

/** A single answer-key entry. */
export interface AnswerKeyEntry {
  questionNumber: number;
  correctAnswer: OptionLabel;
  section?: string | null;
  /** 0..1, reported by the extraction pipeline. `null` for manual entry. */
  confidence?: number | null;
  /** Pointer back into the source document (page/line/snippet). */
  sourceRef?: string | null;
}

/** A complete answer key. */
export interface AnswerKey {
  title: string;
  totalQuestions: number;
  answerOptions: AnswerOptions;
  entries: AnswerKeyEntry[];
}

/**
 * How a candidate's mark was interpreted for one question.
 *
 * - `answered`   exactly one bubble filled
 * - `unanswered` no bubble filled
 * - `multiple`   more than one bubble filled
 * - `ambiguous`  a single bubble filled, but the mark was unclear
 * - `invalid`    the question could not be located on the sheet
 */
export type OMRResponseStatus =
  | 'answered'
  | 'unanswered'
  | 'multiple'
  | 'ambiguous'
  | 'invalid';

/** A recognised mark for a single question. */
export interface OMRResponse {
  questionNumber: number;
  status: OMRResponseStatus;
  /** The resolved option, when the mark was unambiguous. */
  selectedOption?: OptionLabel | null;
  /** Every option whose fill ratio crossed the threshold. */
  markedOptions: OptionLabel[];
  /** Confidence in the decision, 0..1. */
  confidence: number;
  /** Measured fill ratio of the winning bubble, 0..1. */
  fillRatio: number;
}

/** Marking scheme applied during evaluation. */
export interface MarkingScheme {
  /** Points for a correct answer. */
  correct: number;
  /** Points for an incorrect answer. */
  incorrect: number;
  /** Points for an unanswered question. */
  unanswered: number;
}

export const DEFAULT_MARKING_SCHEME: MarkingScheme = {
  correct: 1,
  incorrect: 0,
  unanswered: 0,
};

/** Terminal status of a question in an evaluation. */
export type QuestionEvaluationStatus =
  | 'correct'
  | 'incorrect'
  | 'unanswered'
  | 'ambiguous'
  | 'multiple'
  | 'not_evaluated';

/** Per-question evaluation outcome. */
export interface QuestionEvaluation {
  questionNumber: number;
  userAnswer: OptionLabel | null;
  correctAnswer: OptionLabel | null;
  status: QuestionEvaluationStatus;
  score: number;
  note: string | null;
}

/** Summary of question-count / numbering mismatches between sheet and key. */
export interface MismatchReport {
  omrQuestionCount: number;
  keyQuestionCount: number;
  countsMatch: boolean;
  /** Question numbers present on the sheet but absent from the key. */
  missingFromKey: number[];
  /** Question numbers present in the key but absent from the sheet. */
  missingFromOmr: number[];
  /** Question numbers that appear more than once in the key. */
  duplicateKeyQuestions: number[];
  /** Question numbers that appear more than once on the sheet. */
  duplicateOmrQuestions: number[];
  /** True when the sheet's numbering is not a gapless 1..n run. */
  omrNumberingIsSequential: boolean;
  /** True when the key's numbering is not a gapless 1..n run. */
  keyNumberingIsSequential: boolean;
  /** Human-readable warnings suitable for direct display. */
  warnings: string[];
}

/** The complete result of evaluating a scan against an answer key. */
export interface EvaluationOutcome {
  totalDetected: number;
  evaluatedCount: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  ambiguousCount: number;
  notEvaluatedCount: number;
  score: number;
  maxScore: number;
  /** Correct answers as a percentage of all detected questions. */
  accuracy: number;
  markingScheme: MarkingScheme;
  mismatchReport: MismatchReport;
  questions: QuestionEvaluation[];
}
