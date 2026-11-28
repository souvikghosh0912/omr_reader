import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTheme } from '../../src/theme/ThemeProvider';
import { AppHeader, Screen } from '../../src/components/Screen';
import { Badge, Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { Banner, EmptyState, ErrorState, LoadingState } from '../../src/components/Feedback';
import { SearchField } from '../../src/components/Input';
import { apiGet, apiPost, ApiError } from '../../src/lib/api';
import { showErrorAlert } from '../../src/lib/errors';
import type { AnswerSheet, Evaluation, Paginated, PreflightResult, Scan } from '../../src/types/api';

interface MismatchDetails {
  mismatchReport?: unknown;
  warning?: string;
  detail?: string;
}

/**
 * Choosing the answer sheet to evaluate a scan against.
 *
 * The question counts are compared before the evaluation runs, and any
 * mismatch is explained and confirmed before the scan is graded.
 */
export default function ScanKeyScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const { scanId } = useLocalSearchParams<{ scanId?: string }>();

  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selected, setSelected] = useState<AnswerSheet | null>(null);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const scanQuery = useQuery({
    queryKey: ['scan', scanId],
    queryFn: () => apiGet<{ scan: Scan }>(`/scans/${scanId}`),
    enabled: typeof scanId === 'string' && scanId.length > 0,
  });

  const sheetsQuery = useQuery({
    queryKey: ['answer-sheets', 'picker', debounced],
    queryFn: () =>
      apiGet<Paginated<AnswerSheet>>(
        `/answer-sheets?pageSize=50${debounced ? `&query=${encodeURIComponent(debounced)}` : ''}`,
      ),
  });

  const preflightQuery = useQuery({
    queryKey: ['preflight', scanId, selected?.id],
    queryFn: () =>
      apiGet<PreflightResult>(
        `/scans/${scanId}/preflight?answerSheetId=${encodeURIComponent(selected?.id ?? '')}`,
      ),
    enabled: typeof scanId === 'string' && selected !== null,
  });

  useEffect(() => {
    if (preflightQuery.data) setPreflight(preflightQuery.data);
  }, [preflightQuery.data]);

  const evaluateMutation = useMutation({
    mutationFn: async (acknowledgeMismatch: boolean) => {
      const response = await apiPost<{ evaluation: Evaluation }>(
        `/scans/${scanId}/evaluate`,
        {
          answerSheetId: selected?.id,
          acknowledgeMismatch,
        },
      );
      return response.evaluation;
    },
    onSuccess: (evaluation) => {
      router.replace({ pathname: '/results/[id]', params: { id: evaluation.id } });
    },
    onError: (error, acknowledgeMismatch) => {
      if (
        error instanceof ApiError &&
        error.code === 'question_count_mismatch' &&
        !acknowledgeMismatch
      ) {
        const details = error.details as MismatchDetails | undefined;

        Alert.alert(
          'Question count mismatch',
          `${details?.warning ?? error.message}\n\n${details?.detail ?? ''}`,
          [
            { text: 'Choose another sheet', style: 'cancel' },
            {
              text: 'Evaluate anyway',
              style: 'destructive',
              onPress: () => evaluateMutation.mutate(true),
            },
          ],
        );
        return;
      }

      showErrorAlert(
        'The evaluation could not be completed',
        error instanceof Error ? error.message : 'Please try again.',
        error,
        'Evaluate',
      );
    },
  });

  const detectedCount = scanQuery.data?.scan.responses.length ?? 0;
  const keyCount = selected?.entries.length ?? 0;

  const mismatchWarning = useMemo(() => {
    if (!preflight?.mismatch) return null;
    return {
      warning: preflight.mismatch.warning,
      detail: preflight.mismatch.detail,
    };
  }, [preflight]);

  if (scanQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Choose a key" />
        <LoadingState label="Loading the scan…" />
      </Screen>
    );
  }

  if (scanQuery.isError) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Choose a key" />
        <ErrorState
          message={scanQuery.error instanceof Error ? scanQuery.error.message : undefined}
          error={scanQuery.error}
          onRetry={() => void scanQuery.refetch()}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader
        title="Choose a key"
        subtitle="Which answer sheet should this be graded against?"
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        <Card>
          <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.caption, { color: colors.textTertiary }]}>
                Scanned sheet
              </Text>
              <Text style={[typography.title2, { color: colors.text }]}>
                {detectedCount} {detectedCount === 1 ? 'question' : 'questions'}
              </Text>
            </View>

            {selected ? (
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Text style={[typography.caption, { color: colors.textTertiary }]}>
                  Answer sheet
                </Text>
                <Text style={[typography.title2, { color: colors.text }]}>
                  {keyCount} {keyCount === 1 ? 'question' : 'questions'}
                </Text>
              </View>
            ) : null}
          </View>

          {mismatchWarning ? (
            <Banner
              tone="warning"
              title="The question counts do not match"
              message={`${mismatchWarning.warning}\n\n${mismatchWarning.detail}`}
              style={{ marginTop: spacing.md }}
            />
          ) : null}
        </Card>

        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder="Search answer sheets…"
          onClear={() => setSearch('')}
          testID="key-search"
        />

        {sheetsQuery.isLoading ? (
          <LoadingState label="Loading answer sheets…" />
        ) : sheetsQuery.isError ? (
          <ErrorState
            message={
              sheetsQuery.error instanceof Error ? sheetsQuery.error.message : undefined
            }
            error={sheetsQuery.error}
            onRetry={() => void sheetsQuery.refetch()}
          />
        ) : (sheetsQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            title="No answer sheets found"
            message={
              debounced
                ? 'Try a different search.'
                : 'Create an answer sheet, or import one from a document, to evaluate this scan.'
            }
            actionLabel="Create Answer Sheet"
            onAction={() => router.push('/sheets/create')}
          />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {(sheetsQuery.data?.items ?? []).map((sheet) => {
              const isSelected = selected?.id === sheet.id;
              return (
                <Pressable
                  key={sheet.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setSelected(sheet)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                    padding: spacing.lg,
                    borderRadius: radii.md,
                    backgroundColor: isSelected ? colors.surfaceElevated : colors.surface,
                    borderWidth: 1.5,
                    borderColor: isSelected ? colors.primary : colors.border,
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: isSelected ? colors.primary : colors.borderStrong,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isSelected ? (
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: colors.primary,
                        }}
                      />
                    ) : null}
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={[typography.bodyStrong, { color: colors.text }]} numberOfLines={1}>
                      {sheet.title}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
                      {sheet.entries.length} Questions · {sheet.answerOptions.join(', ')}
                    </Text>
                  </View>

                  <Badge
                    label={sheet.sourceType === 'ai_import' ? 'AI import' : sheet.sourceType}
                    tone={sheet.sourceType === 'ai_import' ? 'primary' : 'neutral'}
                  />
                </Pressable>
              );
            })}
          </View>
        )}

        <Button
          label="Evaluate"
          onPress={() => evaluateMutation.mutate(false)}
          disabled={selected === null}
          loading={evaluateMutation.isPending}
          fullWidth
          size="lg"
          testID="key-evaluate"
        />

        <Button
          label="Import a new answer sheet"
          variant="outline"
          onPress={() => router.push('/import')}
          fullWidth
        />
      </View>
    </Screen>
  );
}
