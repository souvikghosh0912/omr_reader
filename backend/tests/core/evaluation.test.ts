import { describe, expect, it } from 'vitest';
import { buildMismatchReport, evaluateSheet } from '../../src/core/evaluation.js';
import type { AnswerKeyEntry, OMRResponse } from '../../src/core/types.js';

const options = ['A', 'B', 'C', 'D'];

function response(
  questionNumber: number,
  selectedOption: string | null,
  overrides: Partial<OMRResponse> = {},
): OMRResponse {
  return {
    questionNumber,
    status: selectedOption === null ? 'unanswered' : 'answered',
    selectedOption,
    markedOptions: selectedOption ? [selectedOption] : [],
    confidence: 1,
    fillRatio: selectedOption ? 1 : 0,
    ...overrides,
  };
}

const key: AnswerKeyEntry[] = [
  { questionNumber: 1, correctAnswer: 'A' },
  { questionNumber: 2, correctAnswer: 'B' },
  { questionNumber: 3, correctAnswer: 'C' },
];

describe('evaluateSheet', () => {
  it('grades correct and incorrect answers', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'D'), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.totalDetected).toBe(3);
    expect(outcome.evaluatedCount).toBe(3);
    expect(outcome.correctCount).toBe(2);
    expect(outcome.incorrectCount).toBe(1);
    expect(outcome.accuracy).toBeCloseTo(66.67, 1);
    expect(outcome.score).toBe(2);
    expect(outcome.maxScore).toBe(3);
  });

  it('matches answers by question number, not by array position', () => {
    // The responses arrive out of order and the key skips a number.
    const outcome = evaluateSheet({
      responses: [response(10, 'C'), response(4, 'A'), response(7, 'B')],
      keyEntries: [
        { questionNumber: 4, correctAnswer: 'A' },
        { questionNumber: 7, correctAnswer: 'B' },
        { questionNumber: 10, correctAnswer: 'C' },
      ],
      keyOptions: options,
    });

    expect(outcome.correctCount).toBe(3);
    expect(outcome.incorrectCount).toBe(0);
  });

  it('does not treat a question missing from the key as incorrect', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'B'), response(3, 'C'), response(4, 'D')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.totalDetected).toBe(4);
    expect(outcome.notEvaluatedCount).toBe(1);
    expect(outcome.incorrectCount).toBe(0);
    expect(outcome.correctCount).toBe(3);

    const unevaluated = outcome.questions.find((question) => question.questionNumber === 4);
    expect(unevaluated?.status).toBe('not_evaluated');
    expect(unevaluated?.note).toMatch(/no answer/i);
  });

  it('marks unanswered questions as unanswered, not incorrect', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, null), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.unansweredCount).toBe(1);
    expect(outcome.incorrectCount).toBe(0);
    expect(outcome.correctCount).toBe(2);

    const unanswered = outcome.questions.find((question) => question.questionNumber === 2);
    expect(unanswered?.status).toBe('unanswered');
    expect(unanswered?.score).toBe(0);
  });

  it('marks a question with more than one bubble as multiple', () => {
    const outcome = evaluateSheet({
      responses: [
        response(1, 'A'),
        response(2, 'B', { status: 'multiple', markedOptions: ['B', 'C'] }),
        response(3, 'C'),
      ],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.ambiguousCount).toBe(1);
    expect(outcome.correctCount).toBe(2);

    const multiple = outcome.questions.find((question) => question.questionNumber === 2);
    expect(multiple?.status).toBe('multiple');
    expect(multiple?.note).toMatch(/more than one/i);
  });

  it('marks a single unclear mark as ambiguous', () => {
    const outcome = evaluateSheet({
      responses: [
        response(1, 'A'),
        response(2, 'B', { status: 'ambiguous', confidence: 0.3 }),
        response(3, 'C'),
      ],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.ambiguousCount).toBe(1);
    expect(outcome.correctCount).toBe(2);
    expect(outcome.questions[1]?.status).toBe('ambiguous');
  });

  it('applies a negative marking scheme', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'D'), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
      markingScheme: { correct: 4, incorrect: -1, unanswered: 0 },
    });

    expect(outcome.score).toBe(4 + 4 - 1);
    expect(outcome.maxScore).toBe(12);
  });

  it('applies the marking scheme to unanswered questions', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, null), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
      markingScheme: { correct: 1, incorrect: 0, unanswered: -1 },
    });

    expect(outcome.score).toBe(1 - 1 + 1);
  });

  it('normalises different answer formats before comparing', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'a'), response(2, 'B'), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.correctCount).toBe(3);
  });

  it('reports a key with more questions than the sheet', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'B')],
      keyEntries: [...key, { questionNumber: 4, correctAnswer: 'D' }],
      keyOptions: options,
    });

    expect(outcome.mismatchReport.countsMatch).toBe(false);
    expect(outcome.mismatchReport.keyQuestionCount).toBe(4);
    expect(outcome.mismatchReport.omrQuestionCount).toBe(2);
    expect(outcome.mismatchReport.missingFromOmr).toEqual([3, 4]);
    expect(outcome.mismatchReport.warnings[0]).toBe(
      'The selected answer sheet contains 4 questions, but the scanned OMR sheet contains only 2 questions.',
    );
    expect(outcome.mismatchReport.warnings[1]).toMatch(/will be evaluated/i);
  });

  it('reports a sheet with more questions than the key and marks them not evaluated', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'B'), response(3, 'C'), response(4, 'D')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.mismatchReport.countsMatch).toBe(false);
    expect(outcome.mismatchReport.warnings[0]).toBe(
      'The selected answer sheet contains 3 questions, but the scanned OMR sheet contains 4 questions.',
    );
    expect(outcome.mismatchReport.warnings[1]).toMatch(/NOT EVALUATED/i);

    expect(outcome.notEvaluatedCount).toBe(1);
    expect(outcome.incorrectCount).toBe(0);
    expect(outcome.evaluatedCount).toBe(3);
    expect(outcome.questions[3]?.status).toBe('not_evaluated');
  });

  it('reports duplicate question numbers in the key', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A')],
      keyEntries: [
        { questionNumber: 1, correctAnswer: 'A' },
        { questionNumber: 1, correctAnswer: 'B' },
      ],
      keyOptions: options,
    });

    expect(outcome.mismatchReport.duplicateKeyQuestions).toEqual([1]);
    expect(outcome.mismatchReport.warnings.join(' ')).toMatch(/duplicate/i);
  });

  it('reports duplicate question numbers on the sheet', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(1, 'B')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.mismatchReport.duplicateOmrQuestions).toEqual([1]);
  });

  it('reports missing question numbers', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(3, 'C')],
      keyEntries: key,
      keyOptions: options,
    });

    // Question 2 is in the key but was not detected on the sheet.
    expect(outcome.mismatchReport.missingFromOmr).toEqual([2]);
    expect(outcome.mismatchReport.missingFromKey).toEqual([]);
  });

  it('flags non-sequential numbering on both sides', () => {
    const outcome = evaluateSheet({
      responses: [response(5, 'A'), response(9, 'B')],
      keyEntries: [
        { questionNumber: 5, correctAnswer: 'A' },
        { questionNumber: 9, correctAnswer: 'B' },
      ],
      keyOptions: options,
    });

    expect(outcome.mismatchReport.omrNumberingIsSequential).toBe(false);
    expect(outcome.mismatchReport.keyNumberingIsSequential).toBe(false);
    expect(outcome.mismatchReport.warnings.join(' ')).toMatch(/continuous run/i);
  });

  it('does not evaluate a question whose key entry has no answer', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'B')],
      keyEntries: [
        { questionNumber: 1, correctAnswer: 'A' },
        { questionNumber: 2, correctAnswer: '  ' },
      ],
      keyOptions: options,
    });

    expect(outcome.notEvaluatedCount).toBe(1);
    expect(outcome.questions[1]?.note).toMatch(/no correct answer/i);
  });

  it('handles an empty scan without dividing by zero', () => {
    const outcome = evaluateSheet({
      responses: [],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.totalDetected).toBe(0);
    expect(outcome.accuracy).toBe(0);
    expect(outcome.mismatchReport.countsMatch).toBe(false);
  });

  it('warns when the key and the sheet use different option formats', () => {
    const outcome = evaluateSheet({
      responses: [response(1, 'A'), response(2, 'B')],
      keyEntries: key,
      keyOptions: options,
      sheetOptions: ['1', '2', '3', '4'],
    });

    expect(outcome.mismatchReport.warnings.join(' ')).toMatch(/different answer option formats/i);
  });

  it('orders the questions by number', () => {
    const outcome = evaluateSheet({
      responses: [response(3, 'C'), response(1, 'A'), response(2, 'B')],
      keyEntries: key,
      keyOptions: options,
    });

    expect(outcome.questions.map((question) => question.questionNumber)).toEqual([1, 2, 3]);
  });
});

describe('buildMismatchReport', () => {
  it('counts the questions on both sides', () => {
    const report = buildMismatchReport(
      [response(1, 'A'), response(2, 'B')],
      key,
      3,
    );

    expect(report.omrQuestionCount).toBe(2);
    expect(report.keyQuestionCount).toBe(3);
    expect(report.countsMatch).toBe(false);
  });

  it('warns when the declared count does not match the stored answers', () => {
    const report = buildMismatchReport([response(1, 'A')], key, 99);
    expect(report.warnings.join(' ')).toMatch(/declares 99 questions/i);
  });
});
