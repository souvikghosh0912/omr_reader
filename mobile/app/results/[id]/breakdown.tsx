import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '../../../src/theme/ThemeProvider';
import { AppHeader, Screen } from '../../../src/components/Screen';
import { Badge, Chip } from '../../../src/components/Button';
import { Card, StatTile } from '../../../src/components/Card';
import { ErrorState, LoadingState, ModalSheet } from '../../../src/components/Feedback';
import { apiGet } from '../../../src/lib/api';
import type { Evaluation, EvaluationQuestion, QuestionStatus } from '../../../src/types/api';

type Filter = 'all' | QuestionStatus;

interface StatusStyle {
  label: string;
  glyph: string;
  tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
}

const STATUS_STYLES: Record<QuestionStatus, StatusStyle> = {
  correct: { label: 'Correct', glyph: '✓', tone: 'success' },
  incorrect: { label: 'Incorrect', glyph: '✕', tone: 'danger' },
  unanswered: { label: 'Unanswered', glyph: '—', tone: 'warning' },
  ambiguous: { label: 'Ambiguous', glyph: '?', tone: 'info' },
  multiple: { label: 'Multiple', glyph: '≠', tone: 'info' },
  not_evaluated: { label: 'Not evaluated', glyph: '∅', tone: 'neutral' },
};

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'correct', label: 'Correct' },
  { key: 'incorrect', label: 'Incorrect' },
  { key: 'unanswered', label: 'Unanswered' },
  { key: 'ambiguous', label: 'Ambiguous' },
  { key: 'not_evaluated', label: 'Not evaluated' },
];

/**
 * The question-by-question breakdown of an evaluation.
 */
export default function BreakdownScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<EvaluationQuestion | null>(null);

  const evaluationQuery = useQuery({
    queryKey: ['evaluation', id],
    queryFn: () => apiGet<{ evaluation: Evaluation }>(`/evaluations/${id}`),
    enabled: typeof id === 'string' && id.length > 0,
  });

  const evaluation = evaluationQuery.data?.evaluation;

  const counts = useMemo(() => {
    const base: Record<Filter, number> = {
      all: 0,
      correct: 0,
      incorrect: 0,
      unanswered: 0,
      ambiguous: 0,
      multiple: 0,
      not_evaluated: 0,
    };

    for (const question of evaluation?.questions ?? []) {
      base.all += 1;
      base[question.status] += 1;
    }

    return base;
  }, [evaluation]);

  const visible = useMemo(() => {
    const questions = evaluation?.questions ?? [];
    return filter === 'all' ? questions : questions.filter((question) => question.status === filter);
  }, [evaluation, filter]);

  if (evaluationQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Question breakdown" />
        <LoadingState label="Loading the questions…" />
      </Screen>
    );
  }

  if (evaluationQuery.isError || !evaluation) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Question breakdown" />
        <ErrorState
          message={
            evaluationQuery.error instanceof Error ? evaluationQuery.error.message : undefined
          }
          error={evaluationQuery.error}
          onRetry={() => void evaluationQuery.refetch()}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader
        title="Question breakdown"
        subtitle={evaluation.answerSheetTitle ?? undefined}
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
          {FILTERS.map((entry) => (
            <Chip
              key={entry.key}
              label={`${entry.label} (${counts[entry.key]})`}
              selected={filter === entry.key}
              onPress={() => setFilter(entry.key)}
              testID={`breakdown-filter-${entry.key}`}
            />
          ))}
        </View>

        <View style={{ gap: spacing.sm }}>
          {visible.map((question) => {
            const style = STATUS_STYLES[question.status];
            const statusColor = {
              success: colors.success,
              danger: colors.danger,
              warning: colors.warning,
              info: colors.info,
              neutral: colors.textTertiary,
            }[style.tone];

            return (
              <Pressable
                key={question.questionNumber}
                accessibilityRole="button"
                accessibilityLabel={`Question ${question.questionNumber}, ${style.label}`}
                onPress={() => setSelected(question)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.md,
                  padding: spacing.lg,
                  borderRadius: radii.md,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: statusColor,
                  }}
                >
                  <Text style={[typography.captionStrong, { color: '#FFFFFF' }]}>
                    {style.glyph}
                  </Text>
                </View>

                <Text
                  style={[
                    typography.bodyStrong,
                    { color: colors.textSecondary, width: 42 },
                  ]}
                >
                  Q{question.questionNumber}
                </Text>

                <View style={{ flex: 1 }}>
                  <Text style={[typography.body, { color: colors.text }]}>
                    {question.userAnswer ?? 'No answer'}
                    {question.correctAnswer && question.correctAnswer !== question.userAnswer
                      ? ` · correct: ${question.correctAnswer}`
                      : ''}
                  </Text>
                  {question.note ? (
                    <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
                      {question.note}
                    </Text>
                  ) : null}
                </View>

                <Badge label={style.label} tone={style.tone} />
              </Pressable>
            );
          })}

          {visible.length === 0 ? (
            <Text
              style={[
                typography.body,
                { color: colors.textTertiary, textAlign: 'center', paddingVertical: spacing.xl },
              ]}
            >
              No questions in this category.
            </Text>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <StatTile value={counts.correct} label="Correct" tone="success" />
          <StatTile value={counts.incorrect} label="Incorrect" tone="danger" />
          <StatTile value={counts.unanswered} label="Unanswered" tone="warning" />
        </View>
      </View>

      <ModalSheet
        visible={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Question ${selected.questionNumber}` : 'Question'}
      >
        {selected ? (
          <Card>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Your answer
            </Text>
            <Text style={[typography.title2, { color: colors.text, marginBottom: spacing.md }]}>
              {selected.userAnswer ?? 'Not answered'}
            </Text>

            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Correct answer
            </Text>
            <Text style={[typography.title2, { color: colors.text, marginBottom: spacing.md }]}>
              {selected.correctAnswer ?? 'No answer on the key'}
            </Text>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Badge
                label={STATUS_STYLES[selected.status].label}
                tone={STATUS_STYLES[selected.status].tone}
              />
              <Text style={[typography.caption, { color: colors.textTertiary }]}>
                Score {selected.score}
              </Text>
            </View>

            {selected.note ? (
              <Text
                style={[
                  typography.caption,
                  { color: colors.textSecondary, marginTop: spacing.md },
                ]}
              >
                {selected.note}
              </Text>
            ) : null}
          </Card>
        ) : null}
      </ModalSheet>
    </Screen>
  );
}
