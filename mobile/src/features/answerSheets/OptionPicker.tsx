import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * A horizontal picker of answer options.
 *
 * It is used both to choose the option letters a sheet supports and to set
 * the correct answer for a single question, so it stays deliberately
 * compact: a 100-question key has to be editable on a phone screen.
 */
export function OptionPicker({
  options,
  value,
  onChange,
  size = 'md',
  disabled = false,
  testID,
}: {
  options: readonly string[];
  value: string | null | undefined;
  onChange: (option: string) => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
  testID?: string;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const boxSize = size === 'sm' ? 30 : 36;

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {options.map((option) => {
        const selected = value === option;

        return (
          <Pressable
            key={option}
            testID={testID ? `${testID}-${option}` : undefined}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={`Option ${option}`}
            disabled={disabled}
            onPress={() => onChange(option)}
            style={({ pressed }) => ({
              width: boxSize,
              height: boxSize,
              borderRadius: radii.sm,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1.5,
              borderColor: selected ? colors.primary : colors.border,
              backgroundColor: selected ? colors.primary : colors.surfaceMuted,
              opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
            })}
          >
            <Text
              style={[
                size === 'sm' ? typography.captionStrong : typography.bodyStrong,
                { color: selected ? colors.onPrimary : colors.textSecondary },
              ]}
            >
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A single question row: its number and the option picker for its answer.
 */
export function QuestionAnswerRow({
  questionNumber,
  options,
  value,
  onChange,
  highlighted = false,
  disabled = false,
}: {
  questionNumber: number;
  options: readonly string[];
  value: string | null | undefined;
  onChange: (option: string) => void;
  highlighted?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.md,
        borderRadius: radii.sm,
        backgroundColor: highlighted ? colors.surfaceMuted : 'transparent',
      }}
    >
      <Text
        style={[
          typography.bodyStrong,
          { color: colors.textTertiary, width: 46, fontVariant: ['tabular-nums'] },
        ]}
      >
        Q{questionNumber}
      </Text>

      <OptionPicker
        options={options}
        value={value}
        onChange={onChange}
        size="sm"
        disabled={disabled}
      />
    </View>
  );
}

/**
 * The default option letters a new answer sheet offers.
 */
export const DEFAULT_ANSWER_OPTIONS = ['A', 'B', 'C', 'D'];

/**
 * The option letters a user may choose between when creating a sheet.
 */
export const SELECTABLE_ANSWER_OPTIONS = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Normalises an option label the same way the server does, so that a label
 * typed in one place behaves the same everywhere.
 */
export function normalizeOption(
  raw: string,
  allowed: readonly string[],
): string | null {
  let value = raw.trim().toUpperCase();
  if (value.length === 0) return null;

  value = value.replace(/^OPTION\s+/, '');
  value = value.replace(/^\((.+)\)$/, '$1');
  value = value.replace(/[.\):]+$/, '').trim();
  if (value.length === 0) return null;

  const upper = allowed.map((option) => option.toUpperCase());

  const exact = upper.indexOf(value);
  if (exact !== -1) return allowed[exact] ?? null;

  if (/^\d+$/.test(value)) {
    const index = Number.parseInt(value, 10) - 1;
    if (index >= 0 && index < allowed.length) return allowed[index] ?? null;
    return null;
  }

  if (/^[A-Z]$/.test(value)) {
    const index = value.charCodeAt(0) - 65;
    if (index >= 0 && index < allowed.length) return allowed[index] ?? null;
  }

  return null;
}

/**
 * Formats a byte count for display.
 */
export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return 'Unknown size';

  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Formats a date as a short relative phrase.
 */
export function formatRelativeDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);

  if (Number.isNaN(seconds)) return '';
  if (seconds < 60) return 'just now';

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;

  const weeks = Math.round(days / 7);
  if (weeks < 5) return `${weeks}w ago`;

  return date.toLocaleDateString();
}
