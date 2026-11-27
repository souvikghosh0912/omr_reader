import { z } from 'zod';
import type { AnswerKey, AnswerKeyEntry, AnswerOptions, OptionLabel } from './types.js';

/** Upper bound on questions in a single sheet — protects the UI and the DB. */
export const MAX_QUESTIONS_PER_SHEET = 1000;
/** Upper bound on distinct answer options per sheet. */
export const MAX_ANSWER_OPTIONS = 10;

export const answerOptionsSchema = z
  .array(z.string().trim().min(1).max(8))
  .min(2, 'At least two answer options are required')
  .max(MAX_ANSWER_OPTIONS, `At most ${MAX_ANSWER_OPTIONS} answer options are supported`)
  .refine(
    (options) => new Set(options.map((o) => o.toUpperCase())).size === options.length,
    'Answer options must be unique',
  );

export const answerKeyEntrySchema = z.object({
  questionNumber: z
    .number()
    .int('Question numbers must be whole numbers')
    .min(1, 'Question numbers start at 1')
    .max(MAX_QUESTIONS_PER_SHEET * 10),
  correctAnswer: z.string().trim().min(1, 'A correct answer is required'),
  section: z.string().trim().max(200).nullish(),
  confidence: z.number().min(0).max(1).nullish(),
  sourceRef: z.string().trim().max(2000).nullish(),
});

export const answerKeySchema = z.object({
  title: z.string().trim().min(1, 'A title is required').max(200),
  examinationName: z.string().trim().max(200).nullish(),
  subject: z.string().trim().max(200).nullish(),
  description: z.string().trim().max(5000).nullish(),
  totalQuestions: z.number().int().min(1).max(MAX_QUESTIONS_PER_SHEET),
  answerOptions: answerOptionsSchema,
  entries: z.array(answerKeyEntrySchema).min(1, 'At least one question is required'),
});

export type AnswerKeyInput = z.infer<typeof answerKeySchema>;

/** A single validation problem, addressed to the user. */
export interface AnswerKeyIssue {
  /** Machine-readable code, e.g. "duplicate_question_number". */
  code: string;
  /** Human-readable message. */
  message: string;
  /** 1-based index into the submitted entries array, when applicable. */
  entryIndex?: number;
  /** The question number the issue relates to, when applicable. */
  questionNumber?: number;
}

/** Result of validating an answer key. */
export interface AnswerKeyValidationResult {
  valid: boolean;
  errors: AnswerKeyIssue[];
  warnings: AnswerKeyIssue[];
  /** Normalised key, present when `valid` is true. */
  key: AnswerKey | null;
}

/**
 * Normalises an option label against the sheet's allowed options.
 *
 * Handles the label variations that show up in real answer keys: lowercase,
 * surrounding whitespace, an "Option " prefix, parentheses, and — when the
 * sheet uses letters — a numeric position ("3" -> "C").
 *
 * Returns `null` when the label cannot be mapped onto an allowed option.
 */
export function normalizeOptionLabel(
  raw: unknown,
  allowed: AnswerOptions,
): OptionLabel | null {
  if (typeof raw !== 'string') return null;

  let value = raw.trim().toUpperCase();
  if (value.length === 0) return null;

  // Strip decorations such as "(B)", "Option B", "B." or trailing punctuation.
  value = value.replace(/^OPTION\s+/, '');
  value = value.replace(/^\((.+)\)$/, '$1');
  value = value.replace(/[.\):]+$/, '').trim();
  if (value.length === 0) return null;

  const upperAllowed = allowed.map((option) => option.trim().toUpperCase());

  // Exact match against an allowed label wins.
  const exact = upperAllowed.indexOf(value);
  if (exact !== -1) return allowed[exact] ?? null;

  // A numeric label maps onto the option at that position.
  if (/^\d+$/.test(value)) {
    const index = Number.parseInt(value, 10) - 1;
    if (index >= 0 && index < allowed.length) return allowed[index] ?? null;
    return null;
  }

  // A single letter maps onto the option at that letter's position.
  if (/^[A-Z]$/.test(value)) {
    const index = value.charCodeAt(0) - 65;
    if (index >= 0 && index < allowed.length) return allowed[index] ?? null;
    return null;
  }

  return null;
}

/** Builds the canonical question-number list for a sheet of `total` questions. */
export function buildQuestionNumbers(total: number): number[] {
  return Array.from({ length: total }, (_, index) => index + 1);
}

/**
 * True when `numbers` is exactly 1..n with no gaps and no duplicates.
 */
export function isSequential(numbers: readonly number[]): boolean {
  if (numbers.length === 0) return false;
  const sorted = [...numbers].sort((a, b) => a - b);
  for (let index = 0; index < sorted.length; index += 1) {
    if (sorted[index] !== index + 1) return false;
  }
  return true;
}

/**
 * Validates an answer key payload.
 *
 * Beyond the structural checks this reports the problems that matter for a
 * real exam: duplicate question numbers, answers that fall outside the
 * sheet's option set, missing answers and non-sequential numbering.
 */
export function validateAnswerKey(input: unknown): AnswerKeyValidationResult {
  const errors: AnswerKeyIssue[] = [];
  const warnings: AnswerKeyIssue[] = [];

  const parsed = answerKeySchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        code: issue.code,
        message: issue.message,
        ...(issue.path.length > 0 ? { entryIndex: Number(issue.path[0]) } : {}),
      });
    }
    return { valid: false, errors, warnings, key: null };
  }

  const data = parsed.data;
  const options = data.answerOptions.map((option) => option.trim().toUpperCase());

  const seen = new Map<number, number>();
  const normalizedEntries: AnswerKeyEntry[] = [];

  data.entries.forEach((entry, index) => {
    const previousIndex = seen.get(entry.questionNumber);
    if (previousIndex !== undefined) {
      errors.push({
        code: 'duplicate_question_number',
        message: `Question ${entry.questionNumber} appears more than once in the answer key.`,
        entryIndex: index,
        questionNumber: entry.questionNumber,
      });
      return;
    }
    seen.set(entry.questionNumber, index);

    const normalized = normalizeOptionLabel(entry.correctAnswer, options);
    if (normalized === null) {
      errors.push({
        code: 'invalid_answer_option',
        message: `"${entry.correctAnswer}" is not one of the available options (${options.join(', ')}).`,
        entryIndex: index,
        questionNumber: entry.questionNumber,
      });
      return;
    }

    normalizedEntries.push({
      questionNumber: entry.questionNumber,
      correctAnswer: normalized,
      section: entry.section ?? null,
      confidence: entry.confidence ?? null,
      sourceRef: entry.sourceRef ?? null,
    });
  });

  if (normalizedEntries.length !== data.totalQuestions) {
    warnings.push({
      code: 'question_count_mismatch',
      message: `The sheet is declared as ${data.totalQuestions} questions but contains ${normalizedEntries.length} answers.`,
    });
  }

  const numbers = normalizedEntries.map((entry) => entry.questionNumber);
  if (!isSequential(numbers) && numbers.length > 0) {
    warnings.push({
      code: 'non_sequential_numbering',
      message: 'Question numbers are not a continuous run starting at 1. They will still be matched by number.',
    });
  }

  if (normalizedEntries.length === 0) {
    errors.push({
      code: 'no_entries',
      message: 'At least one question with a correct answer is required.',
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, key: null };
  }

  const key: AnswerKey = {
    title: data.title,
    totalQuestions: data.totalQuestions,
    answerOptions: options,
    entries: normalizedEntries.sort((a, b) => a.questionNumber - b.questionNumber),
  };

  return { valid: true, errors, warnings, key };
}

/**
 * Produces the question numbers a new sheet should contain, given a declared
 * total. Used by the manual creator.
 */
export function sheetQuestionNumbers(totalQuestions: number): number[] {
  return buildQuestionNumbers(totalQuestions);
}
