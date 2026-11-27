/**
 * Formatting helpers shared by the result and history screens.
 */

/**
 * Renders a timestamp as a short relative description.
 *
 * "2h ago" reads better than a full date in a list, but a list that spans
 * more than a week falls back to an absolute date.
 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const timestamp = new Date(iso).getTime();
  if (Number.isNaN(timestamp)) return '';

  const seconds = Math.max(0, Math.floor((now.getTime() - timestamp) / 1000));

  if (seconds < 60) return 'just now';

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  const date = new Date(timestamp);
  const sameYear = date.getFullYear() === now.getFullYear();

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** Formats a timestamp as a full date and time. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Formats an accuracy percentage for display. */
export function formatAccuracy(accuracy: number): string {
  if (!Number.isFinite(accuracy)) return '0%';
  return `${Math.round(accuracy)}%`;
}

/** Formats a score as "12 / 20". */
export function formatScore(score: number, maxScore: number): string {
  const cleanScore = Number.isFinite(score) ? score : 0;
  const cleanMax = Number.isFinite(maxScore) ? maxScore : 0;
  return `${cleanScore} / ${cleanMax}`;
}

/**
 * Summarises the options a sheet uses, such as "A, B, C, D".
 *
 * Long option lists are shortened so that a summary line never wraps.
 */
export function formatOptions(options: readonly string[]): string {
  if (options.length === 0) return '—';
  if (options.length <= 6) return options.join(', ');
  return `${options.slice(0, 6).join(', ')} +${options.length - 6}`;
}

/**
 * Describes a sheet's size, such as "50 questions".
 */
export function formatQuestionCount(count: number): string {
  return `${count} ${count === 1 ? 'question' : 'questions'}`;
}

/** The label shown for how an answer sheet was created. */
export function describeSource(sourceType: string): string {
  switch (sourceType) {
    case 'ai_import':
      return 'AI import';
    case 'duplicate':
      return 'Duplicate';
    default:
      return 'Manual';
  }
}

/** The tone of the badge shown for how an answer sheet was created. */
export function sourceTone(
  sourceType: string,
): 'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'primary' {
  switch (sourceType) {
    case 'ai_import':
      return 'primary';
    case 'duplicate':
      return 'info';
    default:
      return 'neutral';
  }
}

/** Formats a file size, such as "1.4 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Turns a snake_case or kebab-case key into a readable label.
 */
export function humanize(value: string): string {
  const spaced = value.replace(/[_-]+/g, ' ').trim();
  if (spaced.length === 0) return value;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

