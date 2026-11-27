import type { QuestionStatus } from '../../types/api';

/** How a question's outcome is presented. */
export interface StatusPresentation {
  /** The short label used in lists. */
  label: string;
  /** The glyph shown in the status bubble. */
  glyph: string;
  /** The semantic colour of the status. */
  tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
  /** A sentence explaining the status, shown in the detail sheet. */
  explanation: string;
}

/**
 * Maps a question's evaluation status onto its presentation.
 *
 * The colours are returned as semantic names so that the caller resolves
 * them against the active theme.
 */
export function describeStatus(status: QuestionStatus): StatusPresentation {
  switch (status) {
    case 'correct':
      return {
        label: 'Correct',
        glyph: '✓',
        tone: 'success',
        explanation: 'The marked answer matches the answer key.',
      };
    case 'incorrect':
      return {
        label: 'Incorrect',
        glyph: '✕',
        tone: 'danger',
        explanation: 'The marked answer does not match the answer key.',
      };
    case 'unanswered':
      return {
        label: 'Unanswered',
        glyph: '—',
        tone: 'warning',
        explanation: 'No mark was detected for this question, so it scored no points.',
      };
    case 'ambiguous':
      return {
        label: 'Ambiguous',
        glyph: '?',
        tone: 'info',
        explanation:
          'The mark on this question was unclear, so it was left out of the score. Review the scanned sheet.',
      };
    case 'multiple':
      return {
        label: 'Multiple marks',
        glyph: '±',
        tone: 'info',
        explanation:
          'More than one option was marked on this question, so it was left out of the score. Review the scanned sheet.',
      };
    case 'not_evaluated':
    default:
      return {
        label: 'Not evaluated',
        glyph: '—',
        tone: 'neutral',
        explanation:
          'This question is not in the answer sheet, so it was not evaluated. It is not counted as incorrect.',
      };
  }
}

/** The filters offered on the question breakdown. */
export const BREAKDOWN_FILTERS: Array<{ key: QuestionStatus | 'all'; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'correct', label: 'Correct' },
  { key: 'incorrect', label: 'Incorrect' },
  { key: 'unanswered', label: 'Unanswered' },
  { key: 'ambiguous', label: 'Ambiguous' },
  { key: 'multiple', label: 'Multiple' },
  { key: 'not_evaluated', label: 'Not evaluated' },
];
