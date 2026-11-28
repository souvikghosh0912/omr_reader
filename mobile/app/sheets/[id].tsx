import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from '../../src/lib/api';
import { removeCachedAnswerSheet } from '../../src/lib/database';
import { showErrorAlert } from '../../src/lib/errors';
import {
  describeSource,
  formatDateTime,
  formatOptions,
  formatQuestionCount,
  formatRelativeTime,
  humanize,
  sourceTone,
} from '../../src/lib/format';
import { useTheme } from '../../src/theme/ThemeProvider';
import { Badge, Button } from '../../src/components/Button';
import { Card, DetailRow } from '../../src/components/Card';
import { Banner, EmptyState, ErrorState, LoadingState, ModalSheet } from '../../src/components/Feedback';
import { SectionHeader } from '../../src/components/Gradient';
import type { AnswerKeyEntry, AnswerSheet } from '../../src/types/api';

/**
 * The answer-sheet detail.
 *
 * The answers can be corrected in place, which is what a user needs when an
 * imported key is not quite right.
 */
export default function AnswerSheetDetailScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [editing, setEditing] = useState<AnswerKeyEntry | null>(null);
  const [entries, setEntries] = useState<AnswerKeyEntry[] | null>(null);

  const query = useQuery({
    queryKey: ['answer-sheet', id],
    queryFn: () => apiGet<{ answerSheet: AnswerSheet }>(`/answer-sheets/${id}`),
    enabled: typeof id === 'string' && id.length > 0,
  });

  const sheet = query.data?.answerSheet;

  const displayEntries = useMemo(() => {
    if (entries !== null) return entries;
    return sheet?.entries ?? [];
  }, [entries, sheet?.entries]);

  const saveMutation = useMutation({
    mutationFn: async (next: AnswerKeyEntry[]) => {
      const response = await apiPatch<{ answerSheet: AnswerSheet }>(`/answer-sheets/${id}`, {
        title: sheet?.title,
        examinationName: sheet?.examinationName ?? undefined,
        subject: sheet?.subject ?? undefined,
        description: sheet?.description ?? undefined,
        totalQuestions: next.length,
        answerOptions: sheet?.answerOptions ?? ['A', 'B', 'C', 'D'],
        entries: next.map((entry) => ({
          questionNumber: entry.questionNumber,
          correctAnswer: entry.correctAnswer,
          section: entry.section ?? undefined,
        })),
      });
      return response.answerSheet;
    },
    onSuccess: (updated) => {
      setEntries(updated.entries);
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['answer-sheets'] });
      void queryClient.invalidateQueries({ queryKey: ['answer-sheet', id] });
    },
    onError: (error) => {
      showErrorAlert(
        'Could not save the change',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Sheet Detail',
      );
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async () => {
      const response = await apiPost<{ answerSheet: AnswerSheet }>(
        `/answer-sheets/${id}/duplicate`,
      );
      return response.answerSheet;
    },
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: ['answer-sheets'] });
      router.replace(`/sheets/${copy.id}`);
    },
    onError: (error) => {
      showErrorAlert(
        'Could not duplicate the sheet',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Sheet Detail',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiDelete(`/answer-sheets/${id}`);
      await removeCachedAnswerSheet(id);
      void queryClient.invalidateQueries({ queryKey: ['answer-sheets'] });
    },
    onSuccess: () => {
      router.replace('/answers');
    },
    onError: (error) => {
      showErrorAlert(
        'Could not delete the sheet',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Sheet Detail',
      );
    },
  });

  const confirmDelete = useCallback(() => {
    Alert.alert(
      'Delete this answer sheet?',
      'It will be removed from your library. Scans that used it keep their results.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteMutation.mutate(),
        },
      ],
    );
  }, [deleteMutation]);

  const chooseOption = useCallback(
    (option: string) => {
      if (!editing) return;

      const next = displayEntries.map((entry) =>
        entry.questionNumber === editing.questionNumber
          ? { ...entry, correctAnswer: option }
          : entry,
      );

      setEntries(next);
      setEditing(null);
      saveMutation.mutate(next);
    },
    [displayEntries, editing, saveMutation],
  );

  if (query.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <LoadingState label="Loading the answer sheet…" />
      </View>
    );
  }

  if (query.isError || !sheet) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ErrorState
          title="Could not load the answer sheet"
          message={query.error instanceof Error ? query.error.message : undefined}
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  const options = sheet.answerOptions.length > 0 ? sheet.answerOptions : ['A', 'B', 'C', 'D'];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={{
          paddingTop: spacing.xxl + spacing.lg,
          paddingHorizontal: spacing.xl,
          paddingBottom: spacing.lg,
          gap: spacing.xs,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/answers'))}
          hitSlop={10}
        >
          <Text style={[typography.bodyStrong, { color: colors.primaryLight }]}>‹ Back</Text>
        </Pressable>

        <Text style={[typography.title1, { color: colors.text }]}>{sheet.title}</Text>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            flexWrap: 'wrap',
          }}
        >
          <Badge label={describeSource(sheet.sourceType)} tone={sourceTone(sheet.sourceType)} />
          <Text style={[typography.caption, { color: colors.textTertiary }]}>
            Updated {formatRelativeTime(sheet.updatedAt)}
          </Text>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: spacing.xl,
          paddingBottom: 140,
          gap: spacing.xxl,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Card>
          <DetailRow label="Questions" value={formatQuestionCount(displayEntries.length)} />
          <DetailRow label="Options" value={formatOptions(options)} />
          {sheet.examinationName ? (
            <DetailRow label="Examination" value={sheet.examinationName} />
          ) : null}
          {sheet.subject ? <DetailRow label="Subject" value={sheet.subject} /> : null}
          <DetailRow label="Created" value={formatDateTime(sheet.createdAt)} />
        </Card>

        {sheet.description ? (
          <View style={{ gap: spacing.sm }}>
            <SectionHeader title="Description" />
            <Card>
              <Text style={[typography.body, { color: colors.textSecondary }]}>
                {sheet.description}
              </Text>
            </Card>
          </View>
        ) : null}

        {saveMutation.isError ? (
          <Banner
            tone="danger"
            title="The change was not saved"
            message={
              saveMutation.error instanceof ApiError
                ? saveMutation.error.message
                : 'Please try again.'
            }
            error={saveMutation.error}
          />
        ) : null}

        <View style={{ gap: spacing.md }}>
          <SectionHeader
            title="Answer key"
            action={
              <Text style={[typography.caption, { color: colors.textTertiary }]}>
                Tap an answer to change it
              </Text>
            }
          />

          {displayEntries.length === 0 ? (
            <EmptyState
              title="This sheet has no answers"
              message="Add an answer for each question before using it to evaluate a scan."
            />
          ) : (
            <View style={{ gap: spacing.sm }}>
              {displayEntries.map((entry) => (
                <Pressable
                  key={entry.questionNumber}
                  accessibilityRole="button"
                  accessibilityLabel={`Question ${entry.questionNumber}, answer ${entry.correctAnswer}`}
                  testID={`entry-${entry.questionNumber}`}
                  onPress={() => setEditing(entry)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: colors.surface,
                    borderRadius: radii.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    paddingHorizontal: spacing.lg,
                    paddingVertical: spacing.md,
                    opacity: pressed ? 0.75 : 1,
                  })}
                >
                  <Text style={[typography.bodyStrong, { color: colors.textSecondary, width: 56 }]}>
                    Q{entry.questionNumber}
                  </Text>

                  <Text style={[typography.bodyStrong, { color: colors.text, flex: 1 }]}>
                    {entry.correctAnswer}
                  </Text>

                  {entry.section ? (
                    <Text
                      style={[typography.micro, { color: colors.textTertiary, marginRight: spacing.sm }]}
                      numberOfLines={1}
                    >
                      {entry.section}
                    </Text>
                  ) : null}

                  {entry.confidence !== null && entry.confidence !== undefined ? (
                    <Badge
                      label={`${Math.round(entry.confidence * 100)}%`}
                      tone={entry.confidence >= 0.8 ? 'success' : 'warning'}
                    />
                  ) : null}
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={{ gap: spacing.md }}>
          <SectionHeader title="Actions" />

          <Button
            label="Duplicate sheet"
            variant="secondary"
            fullWidth
            loading={duplicateMutation.isPending}
            onPress={() => duplicateMutation.mutate()}
            testID="sheet-duplicate"
          />

          <Button
            label="Delete sheet"
            variant="danger"
            fullWidth
            loading={deleteMutation.isPending}
            onPress={confirmDelete}
            testID="sheet-delete"
          />
        </View>
      </ScrollView>

      <ModalSheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `Question ${editing.questionNumber}` : ''}
      >
        <Text style={[typography.body, { color: colors.textSecondary }]}>
          Choose the correct answer for this question.
        </Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
          {options.map((option) => {
            const isCurrent = editing?.correctAnswer === option;

            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: isCurrent }}
                accessibilityLabel={`Answer ${option}`}
                testID={`option-${option}`}
                onPress={() => chooseOption(option)}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: radii.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isCurrent ? colors.primary : colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: isCurrent ? colors.primary : colors.border,
                }}
              >
                <Text
                  style={[
                    typography.title3,
                    { color: isCurrent ? colors.onPrimary : colors.text },
                  ]}
                >
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {saveMutation.isPending ? (
          <Text style={[typography.caption, { color: colors.textTertiary }]}>Saving…</Text>
        ) : null}
      </ModalSheet>
    </View>
  );
}
