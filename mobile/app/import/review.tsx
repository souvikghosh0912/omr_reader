import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { AppHeader, Screen } from '@/components/Screen';
import { Button, Badge } from '@/components/Button';
import { Card, CardHeader, DetailRow, StatTile } from '@/components/Card';
import { TextField } from '@/components/Input';
import { Banner, EmptyState, ErrorState, LoadingState, ModalSheet } from '@/components/Feedback';
import { ProgressBar } from '@/components/ProgressRing';
import { Divider, SectionHeader } from '@/components/Gradient';
import { apiGet, apiPost, ApiError } from '@/lib/api';
import { useTheme } from '@/theme/ThemeProvider';
import { OptionPicker, formatBytes } from '@/features/answerSheets/OptionPicker';
import type { AnswerSheet, ExtractedAnswer, ExtractedAnswerKey, JobStatus } from '@/types/api';

interface DocumentResponse {
  document: {
    id: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    pageCount: number | null;
    createdAt: string;
    url: string;
  };
}

interface CreateResponse {
  answerSheet: AnswerSheet;
  warnings: Array<{ code: string; message: string }>;
}

/**
 * Reviews the answer key extracted from a document.
 *
 * Nothing is written to the library until the user confirms, and every
 * extracted answer can be corrected before saving.
 */
export default function ImportReviewScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { jobId, documentId } = useLocalSearchParams<{ jobId?: string; documentId?: string }>();

  const [title, setTitle] = useState('');
  const [answers, setAnswers] = useState<ExtractedAnswer[] | null>(null);
  const [editing, setEditing] = useState<ExtractedAnswer | null>(null);
  const [issues, setIssues] = useState<string[]>([]);

  const job = useQuery({
    queryKey: ['import-job', jobId],
    queryFn: () => apiGet<{ job: JobStatus }>(`/jobs/${jobId as string}`),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.job.status;
      return status === 'queued' || status === 'running' ? 1500 : false;
    },
  });

  const documentQuery = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => apiGet<DocumentResponse>(`/documents/${documentId as string}`),
    enabled: Boolean(documentId),
  });

  const extracted: ExtractedAnswerKey | undefined = job.data?.job.result?.answerKey;

  // Seed the editable copy the first time the extraction arrives.
  React.useEffect(() => {
    if (!extracted || answers !== null) return;
    setAnswers(extracted.answers);
    setTitle(extracted.answerOptions.length > 0 ? 'Imported answer key' : 'Imported answer key');
  }, [extracted, answers]);

  const options = useMemo(
    () => extracted?.answerOptions ?? ['A', 'B', 'C', 'D'],
    [extracted],
  );

  const resolvedCount = useMemo(
    () => (answers ?? []).filter((answer) => answer.correctAnswer !== null).length,
    [answers],
  );

  const unresolvedCount = useMemo(
    () => (answers ?? []).filter((answer) => answer.status === 'unresolved').length,
    [answers],
  );

  const ambiguousCount = useMemo(
    () => (answers ?? []).filter((answer) => answer.status === 'ambiguous').length,
    [answers],
  );

  const save = useMutation({
    mutationFn: async () => {
      const current = answers ?? [];
      const entries = current
        .filter((answer) => answer.correctAnswer !== null)
        .map((answer) => ({
          questionNumber: answer.questionNumber,
          correctAnswer: answer.correctAnswer as string,
          section: answer.section,
          sourceRef: answer.sourceRef,
          confidence: answer.status === 'resolved' ? (extracted?.confidence ?? null) : null,
        }));

      if (entries.length === 0) {
        throw new ApiError(
          'Fill in at least one answer before saving the key.',
          400,
          'validation_error',
        );
      }

      return apiPost<CreateResponse>('/answer-sheets', {
        title: title.trim() || 'Imported answer key',
        examinationName: null,
        subject: null,
        description: null,
        totalQuestions: Math.max(extracted?.totalQuestions ?? 0, entries.length),
        answerOptions: options,
        entries,
        sourceType: 'ai_import',
        sourceDocumentId: documentId ?? null,
      });
    },
    onSuccess: async (response) => {
      await queryClient.invalidateQueries({ queryKey: ['answer-sheets'] });

      Alert.alert(
        'Answer sheet saved',
        `${response.answerSheet.entries.length} answers are now in your library.`,
        [
          {
            text: 'View',
            onPress: () => router.replace(`/sheets/${response.answerSheet.id}`),
          },
          { text: 'Done', onPress: () => router.back() },
        ],
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'validation_error') {
        setIssues([error.message]);
        return;
      }
      setIssues([
        error instanceof ApiError ? error.message : 'The answer sheet could not be saved.',
      ]);
    },
  });

  const applyAnswer = useCallback(
    (answer: ExtractedAnswer, option: string | null) => {
      setAnswers((current) =>
        (current ?? []).map((entry) =>
          entry.questionNumber === answer.questionNumber
            ? {
                ...entry,
                correctAnswer: option,
                status: option === null ? 'unresolved' : 'resolved',
                reason: option === null ? 'Corrected by you.' : entry.reason,
              }
            : entry,
        ),
      );
      setEditing(null);
    },
    [],
  );

  if (job.isLoading) {
    return (
      <Screen>
        <AppHeader title="Extracted answers" onBack={() => router.back()} />
        <LoadingState label="Reading the extracted answer key…" />
      </Screen>
    );
  }

  if (job.isError) {
    return (
      <Screen>
        <AppHeader title="Extracted answers" onBack={() => router.back()} />
        <ErrorState
          title="The extraction could not be loaded"
          message={job.error instanceof ApiError ? job.error.message : undefined}
          error={job.error}
          onRetry={() => void job.refetch()}
        />
      </Screen>
    );
  }

  const jobStatus = job.data?.job.status;

  if (jobStatus === 'failed') {
    return (
      <Screen>
        <AppHeader title="Extracted answers" onBack={() => router.back()} />
        <ErrorState
          title="The extraction failed"
          message={job.data?.job.error ?? 'The document could not be processed.'}
          error={{
            jobId,
            documentId,
            attempts: job.data?.job.attempts,
            error: job.data?.job.error,
          }}
        />
      </Screen>
    );
  }

  if (jobStatus !== 'succeeded' || !extracted || !answers) {
    return (
      <Screen>
        <AppHeader title="Extracted answers" onBack={() => router.back()} />
        <View style={{ gap: spacing.lg }}>
          <LoadingState label={job.data?.job.progressNote ?? 'Extracting the answer key…'} />
          <ProgressBar
            percentage={(job.data?.job.progress ?? 0) * 100}
          />
        </View>
      </Screen>
    );
  }

  const document = documentQuery.data?.document;
  const isImage = document?.mimeType.startsWith('image/') ?? false;

  return (
    <Screen>
      <AppHeader
        title="Extracted answers"
        subtitle="Check the key before saving"
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        <Card>
          <CardHeader
            title="Source document"
            subtitle={document?.filename ?? 'Uploaded document'}
            trailing={
              <Badge
                label={document?.pageCount ? `${document.pageCount} pages` : 'Document'}
                tone="neutral"
              />
            }
          />

          {isImage && document ? (
            <Image
              source={{ uri: document.url }}
              style={{
                width: '100%',
                height: 200,
                borderRadius: radii.md,
                backgroundColor: colors.surfaceMuted,
              }}
              contentFit="contain"
              accessibilityLabel="The document that was imported"
            />
          ) : null}

          <View style={{ marginTop: spacing.md }}>
            <DetailRow label="File" value={document?.filename ?? '—'} />
            <DetailRow label="Size" value={formatBytes(document?.sizeBytes)} />
            <DetailRow
              label="Extraction confidence"
              value={`${Math.round((extracted.confidence ?? 0) * 100)}%`}
              valueColor={
                (extracted.confidence ?? 0) >= 0.8
                  ? colors.success
                  : (extracted.confidence ?? 0) >= 0.5
                    ? colors.warning
                    : colors.danger
              }
            />
          </View>
        </Card>

        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <StatTile value={answers.length} label="Questions found" tone="primary" />
          <StatTile value={resolvedCount} label="Resolved" tone="success" />
          <StatTile
            value={unresolvedCount + ambiguousCount}
            label="Needs review"
            tone={unresolvedCount + ambiguousCount > 0 ? 'warning' : 'neutral'}
          />
        </View>

        {extracted.warnings.length > 0 ? (
          <Banner
            tone="warning"
            title="The extraction reported some issues"
            message={extracted.warnings.join('\n')}
          />
        ) : null}

        {issues.length > 0 ? (
          <Banner tone="danger" message={issues.join('\n')} error={save.error} />
        ) : null}

        <Card>
          <CardHeader title="Save details" />
          <TextField
            label="Title"
            value={title}
            onChangeText={setTitle}
            placeholder="Imported answer key"
            testID="review-title"
            hint="Give the key a name you will recognise in your library."
          />
        </Card>

        <View style={{ gap: spacing.md }}>
          <SectionHeader
            title="Extracted answers"
            action={
              <Badge
                label={`${resolvedCount}/${answers.length} resolved`}
                tone={resolvedCount === answers.length ? 'success' : 'warning'}
              />
            }
          />

          {answers.length === 0 ? (
            <Card>
              <EmptyState
                title="No answers were found"
                message="The document did not contain a readable answer key. Try a clearer scan of the document."
              />
            </Card>
          ) : (
            answers.map((answer) => (
              <Card
                key={answer.questionNumber}
                onPress={() => setEditing(answer)}
                accessibilityLabel={`Question ${answer.questionNumber}, answer ${
                  answer.correctAnswer ?? 'unresolved'
                }`}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                  }}
                >
                  <Text
                    style={[
                      typography.bodyStrong,
                      {
                        color: colors.textTertiary,
                        width: 48,
                        fontVariant: ['tabular-nums'],
                      },
                    ]}
                  >
                    Q{answer.questionNumber}
                  </Text>

                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[typography.bodyStrong, { color: colors.text }]}>
                      {answer.correctAnswer ?? 'Not resolved'}
                    </Text>
                    {answer.section ? (
                      <Text style={[typography.caption, { color: colors.textTertiary }]}>
                        {answer.section}
                      </Text>
                    ) : answer.reason ? (
                      <Text style={[typography.caption, { color: colors.textTertiary }]}>
                        {answer.reason}
                      </Text>
                    ) : null}
                  </View>

                  <Badge
                    label={
                      answer.correctAnswer === null
                        ? 'Unresolved'
                        : answer.status === 'ambiguous'
                          ? 'Ambiguous'
                          : 'Resolved'
                    }
                    tone={
                      answer.correctAnswer === null
                        ? 'danger'
                        : answer.status === 'ambiguous'
                          ? 'warning'
                          : 'success'
                    }
                  />
                </View>
              </Card>
            ))
          )}
        </View>

        <Button
          label={
            unresolvedCount + ambiguousCount > 0
              ? `Save with ${unresolvedCount + ambiguousCount} question(s) unresolved`
              : 'Save answer sheet'
          }
          onPress={() => save.mutate()}
          loading={save.isPending}
          disabled={resolvedCount === 0}
          fullWidth
          size="lg"
          testID="review-save"
        />

        <Text style={[typography.caption, { color: colors.textTertiary, textAlign: 'center' }]}>
          Questions you leave unresolved are saved without an answer so you can fill them in
          later.
        </Text>
      </View>

      <ModalSheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `Question ${editing.questionNumber}` : ''}
      >
        {editing ? (
          <View style={{ gap: spacing.lg }}>
            <View style={{ gap: spacing.sm }}>
              <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>
                The correct answer
              </Text>
              <OptionPicker
                options={options}
                value={editing.correctAnswer}
                onChange={(option) => applyAnswer(editing, option)}
                testID="review-option"
              />
            </View>

            {editing.sourceRef ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>
                  Taken from the document
                </Text>
                <Text style={[typography.caption, { color: colors.textTertiary }]}>
                  {editing.sourceRef}
                </Text>
              </View>
            ) : null}

            {editing.reason ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>
                  Why the model flagged this
                </Text>
                <Text style={[typography.caption, { color: colors.textTertiary }]}>
                  {editing.reason}
                </Text>
              </View>
            ) : null}

            <Divider />

            <Button
              label="Leave unresolved"
              variant="outline"
              onPress={() => applyAnswer(editing, null)}
              fullWidth
              testID="review-unresolved"
            />
          </View>
        ) : null}
      </ModalSheet>
    </Screen>
  );
}
