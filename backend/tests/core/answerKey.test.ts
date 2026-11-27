import { describe, expect, it } from 'vitest';
import {
  buildQuestionNumbers,
  isSequential,
  normalizeOptionLabel,
  validateAnswerKey,
} from '../../src/core/answerKey.js';

describe('normalizeOptionLabel', () => {
  const options = ['A', 'B', 'C', 'D'];

  it('accepts an exact label', () => {
    expect(normalizeOptionLabel('B', options)).toBe('B');
  });

  it('is case insensitive and ignores surrounding space', () => {
    expect(normalizeOptionLabel('  b ', options)).toBe('B');
  });

  it('strips a decorative prefix', () => {
    expect(normalizeOptionLabel('Option C', options)).toBe('C');
  });

  it('strips brackets', () => {
    expect(normalizeOptionLabel('(D)', options)).toBe('D');
  });

  it('maps a number onto its position', () => {
    expect(normalizeOptionLabel('3', options)).toBe('C');
  });

  it('maps a letter outside the allowed range onto nothing', () => {
    expect(normalizeOptionLabel('E', options)).toBeNull();
  });

  it('maps a number outside the allowed range onto nothing', () => {
    expect(normalizeOptionLabel('9', options)).toBeNull();
  });

  it('rejects a label that is not a single option', () => {
    expect(normalizeOptionLabel('A or B', options)).toBeNull();
  });

  it('rejects an empty label', () => {
    expect(normalizeOptionLabel('   ', options)).toBeNull();
  });

  it('works with numeric option labels', () => {
    expect(normalizeOptionLabel('3', ['1', '2', '3', '4'])).toBe('3');
  });
});

describe('isSequential', () => {
  it('accepts a gapless run starting at one', () => {
    expect(isSequential([1, 2, 3, 4])).toBe(true);
  });

  it('rejects a run with a gap', () => {
    expect(isSequential([1, 2, 4, 5])).toBe(false);
  });

  it('rejects a run that does not start at one', () => {
    expect(isSequential([2, 3, 4])).toBe(false);
  });

  it('rejects an empty run', () => {
    expect(isSequential([])).toBe(false);
  });
});

describe('buildQuestionNumbers', () => {
  it('produces exactly the requested number of questions', () => {
    expect(buildQuestionNumbers(5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildQuestionNumbers(50)).toHaveLength(50);
  });
});

describe('validateAnswerKey', () => {
  const valid = {
    title: 'Physics Mock Test',
    totalQuestions: 5,
    answerOptions: ['A', 'B', 'C', 'D'],
    entries: [
      { questionNumber: 1, correctAnswer: 'A' },
      { questionNumber: 2, correctAnswer: 'C' },
      { questionNumber: 3, correctAnswer: 'B' },
      { questionNumber: 4, correctAnswer: 'D' },
      { questionNumber: 5, correctAnswer: 'A' },
    ],
  };

  it('accepts a well formed key', () => {
    const result = validateAnswerKey(valid);
    expect(result.valid).toBe(true);
    expect(result.key?.entries).toHaveLength(5);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects a key with no title', () => {
    const result = validateAnswerKey({ ...valid, title: '   ' });
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.message).toMatch(/title/i);
  });

  it('rejects a key with no entries', () => {
    const result = validateAnswerKey({ ...valid, entries: [] });
    expect(result.valid).toBe(false);
  });

  it('rejects a duplicate question number', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [
        { questionNumber: 1, correctAnswer: 'A' },
        { questionNumber: 1, correctAnswer: 'B' },
      ],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.some((issue) => issue.code === 'duplicate_question_number')).toBe(true);
  });

  it('rejects an answer that is not one of the options', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [
        { questionNumber: 1, correctAnswer: 'A' },
        { questionNumber: 2, correctAnswer: 'Z' },
      ],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.some((issue) => issue.code === 'invalid_answer_option')).toBe(true);
  });

  it('rejects a missing answer', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [{ questionNumber: 1, correctAnswer: '' }],
    });

    expect(result.valid).toBe(false);
  });

  it('rejects fewer than two options', () => {
    const result = validateAnswerKey({ ...valid, answerOptions: ['A'] });
    expect(result.valid).toBe(false);
  });

  it('rejects duplicate options', () => {
    const result = validateAnswerKey({ ...valid, answerOptions: ['A', 'A', 'B'] });
    expect(result.valid).toBe(false);
  });

  it('warns when the declared count does not match the answers', () => {
    const result = validateAnswerKey({ ...valid, totalQuestions: 10 });
    expect(result.valid).toBe(true);
    expect(result.warnings.some((warning) => warning.code === 'question_count_mismatch')).toBe(true);
  });

  it('warns about non-sequential numbering without failing', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [
        { questionNumber: 1, correctAnswer: 'A' },
        { questionNumber: 3, correctAnswer: 'B' },
      ],
      totalQuestions: 2,
    });

    expect(result.valid).toBe(true);
    expect(result.warnings.some((warning) => warning.code === 'non_sequential_numbering')).toBe(true);
  });

  it('normalises the answers it accepts', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [
        { questionNumber: 1, correctAnswer: 'option a' },
        { questionNumber: 2, correctAnswer: '(b)' },
      ],
      totalQuestions: 2,
    });

    expect(result.valid).toBe(true);
    expect(result.key?.entries[0]?.correctAnswer).toBe('A');
    expect(result.key?.entries[1]?.correctAnswer).toBe('B');
  });

  it('supports more than four options', () => {
    const result = validateAnswerKey({
      title: 'Five options',
      totalQuestions: 2,
      answerOptions: ['A', 'B', 'C', 'D', 'E'],
      entries: [
        { questionNumber: 1, correctAnswer: 'E' },
        { questionNumber: 2, correctAnswer: 'A' },
      ],
    });

    expect(result.valid).toBe(true);
    expect(result.key?.answerOptions).toHaveLength(5);
  });

  it('rejects a question number below one', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [{ questionNumber: 0, correctAnswer: 'A' }],
    });
    expect(result.valid).toBe(false);
  });

  it('rejects a non-whole question number', () => {
    const result = validateAnswerKey({
      ...valid,
      entries: [{ questionNumber: 1.5, correctAnswer: 'A' }],
    });
    expect(result.valid).toBe(false);
  });
});
