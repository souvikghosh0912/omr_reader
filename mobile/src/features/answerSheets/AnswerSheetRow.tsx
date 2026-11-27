import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Badge } from '../../components/Button';
import { Card } from '../../components/Card';
import {
  describeSource,
  formatOptions,
  formatQuestionCount,
  formatRelativeTime,
  sourceTone,
} from '../../lib/format';
import type { AnswerSheet } from '../../types/api';

/**
 * A single answer sheet in the library list.
 */
export function AnswerSheetRow({
  sheet,
  onPress,
  testID,
}: {
  sheet: AnswerSheet;
  onPress: () => void;
  testID?: string;
}): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();

  const questionCount = sheet.entries.length > 0 ? sheet.entries.length : sheet.totalQuestions;

  return (
    <Card
      onPress={onPress}
      accessibilityLabel={`${sheet.title}, ${formatQuestionCount(questionCount)}`}
      style={{ padding: spacing.lg }}
      testID={testID}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: radii.md,
            backgroundColor: colors.surfaceMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: colors.primaryLight, fontSize: 18 }}>▤</Text>
        </View>

        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[typography.bodyStrong, { color: colors.text }]} numberOfLines={1}>
            {sheet.title}
          </Text>

          <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
            {formatQuestionCount(questionCount)} · {formatOptions(sheet.answerOptions)}
          </Text>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              marginTop: spacing.xs,
            }}
          >
            <Badge label={describeSource(sheet.sourceType)} tone={sourceTone(sheet.sourceType)} />
            <Text style={[typography.micro, { color: colors.textTertiary }]}>
              Updated {formatRelativeTime(sheet.updatedAt)}
            </Text>
          </View>
        </View>
      </View>
    </Card>
  );
}
