import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../../theme/ThemeProvider';
import { Badge } from '../../components/Button';
import { formatAccuracy, formatQuestionCount, formatRelativeTime } from '../../lib/format';
import type { HistoryItem } from '../../types/api';

/**
 * A single scan in the history list.
 *
 * The row shows the captured sheet, the key it was matched against and the
 * score that came out of it.
 */
export function ScanHistoryRow({
  item,
  onPress,
  testID,
}: {
  item: HistoryItem;
  onPress: () => void;
  testID?: string;
}): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();

  const evaluation = item.evaluation;
  const accuracy = evaluation ? Math.round(evaluation.accuracy) : null;

  const statusBadge =
    item.status === 'evaluated' && accuracy !== null
      ? { label: `${accuracy}%`, tone: 'success' as const }
      : item.status === 'failed'
        ? { label: 'Failed', tone: 'danger' as const }
        : item.status === 'reviewed'
          ? { label: 'Ready', tone: 'warning' as const }
          : { label: 'Scanned', tone: 'neutral' as const };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Scan from ${formatRelativeTime(item.createdAt)}, ${formatQuestionCount(item.detectedQuestionCount)}`}
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: pressed ? 0.85 : 1,
        backgroundColor: colors.surface,
        borderRadius: radii.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.lg,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.lg,
      })}
    >
      {item.imageUrl ? (
        <Image
          source={{ uri: item.imageUrl }}
          style={{
            width: 52,
            height: 64,
            borderRadius: radii.sm,
            backgroundColor: colors.surfaceMuted,
          }}
          contentFit="cover"
          transition={150}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View
          style={{
            width: 52,
            height: 64,
            borderRadius: radii.sm,
            backgroundColor: colors.surfaceMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: colors.textTertiary, fontSize: 18 }}>▤</Text>
        </View>
      )}

      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[typography.bodyStrong, { color: colors.text }]} numberOfLines={1}>
          {item.answerSheet?.title ?? 'Unmarked scan'}
        </Text>

        <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
          {formatQuestionCount(item.detectedQuestionCount)} detected ·{' '}
          {formatRelativeTime(item.createdAt)}
        </Text>

        {evaluation ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              marginTop: spacing.xs,
            }}
          >
            <Badge
              label={statusBadge.label}
              tone={accuracy !== null && accuracy < 50 ? 'warning' : statusBadge.tone}
            />
            <Text style={[typography.micro, { color: colors.textTertiary }]}>
              {evaluation.correctCount} correct · {evaluation.incorrectCount} incorrect
            </Text>
          </View>
        ) : (
          <View style={{ marginTop: spacing.xs }}>
            <Badge label={statusBadge.label} tone={statusBadge.tone} />
          </View>
        )}
      </View>
    </Pressable>
  );
}
