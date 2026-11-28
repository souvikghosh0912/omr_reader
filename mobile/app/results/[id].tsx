import React, { useMemo, useState } from 'react';
import { Alert, Image, Pressable, Text, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '../../src/theme/ThemeProvider';
import { AppHeader, Screen } from '../../src/components/Screen';
import { Button } from '../../src/components/Button';
import { Card, DetailRow, StatTile } from '../../src/components/Card';
import { Banner, ErrorState, LoadingState } from '../../src/components/Feedback';
import { ProgressRing } from '../../src/components/ProgressRing';
import { apiDownloadText, apiGet } from '../../src/lib/api';
import { showErrorAlert } from '../../src/lib/errors';
import type { Evaluation } from '../../src/types/api';

/**
 * The evaluation result.
 *
 * It shows the score, the breakdown of every outcome, and the warnings that
 * came out of the comparison between the sheet and the key.
 */
export default function ResultScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [exporting, setExporting] = useState(false);

  const evaluationQuery = useQuery({
    queryKey: ['evaluation', id],
    queryFn: () => apiGet<{ evaluation: Evaluation }>(`/evaluations/${id}`),
    enabled: typeof id === 'string' && id.length > 0,
  });

  const exportResult = async (format: 'csv' | 'json'): Promise<void> => {
    setExporting(true);
    try {
      const body = await apiDownloadText(`/evaluations/${id}/export?format=${format}`);
      const filename = `omr-result-${id}.${format}`;

      const file = new File(Paths.cache, filename);
      try {
        file.create({ overwrite: true });
      } catch {
        // The file already exists and was replaced.
      }
      await file.write(body);

      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Export ready', `The export was saved to ${file.uri}.`);
        return;
      }

      await Sharing.shareAsync(file.uri, {
        mimeType: format === 'csv' ? 'text/csv' : 'application/json',
        dialogTitle: 'Share the evaluation result',
      });
    } catch (error) {
      showErrorAlert(
        'The export could not be shared',
        error instanceof Error ? error.message : 'Please try again.',
        error,
        'Export',
      );
    } finally {
      setExporting(false);
    }
  };

  const mismatchWarnings = useMemo(() => {
    const evaluation = evaluationQuery.data?.evaluation;
    if (!evaluation) return [];
    if (evaluation.mismatchReport.countsMatch) return [];
    return evaluation.mismatchReport.warnings ?? [];
  }, [evaluationQuery.data]);

  if (evaluationQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Results" />
        <LoadingState label="Loading the result…" />
      </Screen>
    );
  }

  if (evaluationQuery.isError || !evaluationQuery.data?.evaluation) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Results" />
        <ErrorState
          message={
            evaluationQuery.error instanceof Error
              ? evaluationQuery.error.message
              : undefined
          }
          error={evaluationQuery.error}
          onRetry={() => void evaluationQuery.refetch()}
        />
      </Screen>
    );
  }

  const evaluation = evaluationQuery.data.evaluation;

  return (
    <Screen>
      <AppHeader
        title="Results"
        subtitle={evaluation.answerSheetTitle ?? 'Evaluation'}
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        {mismatchWarnings.length > 0 ? (
          <Banner
            tone="warning"
            title="The sheet and the key did not match perfectly"
            message={mismatchWarnings.join('\n\n')}
          />
        ) : null}

        <Card style={{ alignItems: 'center', gap: spacing.md }}>
          <ProgressRing
            percentage={evaluation.accuracy}
            label={`${Math.round(evaluation.accuracy)}%`}
            caption={`${evaluation.correctCount} / ${evaluation.totalDetected}`}
          />

          <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center' }]}>
            Score {evaluation.score} of {evaluation.maxScore}
          </Text>

          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Button
              label="View Question-wise Results"
              onPress={() =>
                router.push({ pathname: '/results/[id]/breakdown', params: { id: evaluation.id } })
              }
              fullWidth
              size="lg"
              testID="results-breakdown"
            />
          </View>
        </Card>

        <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
          <StatTile value={evaluation.correctCount} label="Correct" tone="success" />
          <StatTile value={evaluation.incorrectCount} label="Incorrect" tone="danger" />
          <StatTile value={evaluation.unansweredCount} label="Unanswered" tone="warning" />
          <StatTile value={evaluation.ambiguousCount} label="Ambiguous" tone="primary" />
          <StatTile value={evaluation.notEvaluatedCount} label="Not evaluated" tone="neutral" />
        </View>

        <Card>
          <Text style={[typography.title3, { color: colors.text, marginBottom: spacing.sm }]}>
            Answer sheet
          </Text>

          {evaluation.answerSheet ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                evaluation.answerSheet &&
                router.push({
                  pathname: '/sheets/[id]',
                  params: { id: evaluation.answerSheet.id },
                })
              }
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.md,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              {evaluation.scanImageUrl ? (
                <Image
                  source={{ uri: evaluation.scanImageUrl }}
                  style={{
                    width: 56,
                    height: 72,
                    borderRadius: radii.sm,
                    backgroundColor: colors.surfaceMuted,
                  }}
                  resizeMode="contain"
                  accessibilityLabel="The scanned answer sheet"
                />
              ) : null}

              <View style={{ flex: 1 }}>
                <Text style={[typography.bodyStrong, { color: colors.text }]}>
                  {evaluation.answerSheet.title}
                </Text>
                <Text style={[typography.caption, { color: colors.textTertiary }]}>
                  Tap to open the answer key
                </Text>
              </View>

              <Text style={{ color: colors.primaryLight, fontSize: 20 }}>›</Text>
            </Pressable>
          ) : (
            <Text style={[typography.body, { color: colors.textTertiary }]}>
              The answer sheet has been deleted.
            </Text>
          )}
        </Card>

        <Card>
          <Text style={[typography.title3, { color: colors.text, marginBottom: spacing.sm }]}>
            Summary
          </Text>
          <DetailRow label="Questions detected" value={evaluation.totalDetected} />
          <DetailRow label="Questions evaluated" value={evaluation.evaluatedCount} />
          <DetailRow label="Accuracy" value={`${evaluation.accuracy}%`} />
          <DetailRow
            label="Marking scheme"
            value={`+${evaluation.markingScheme.correct} correct, ${evaluation.markingScheme.incorrect} incorrect, ${evaluation.markingScheme.unanswered} unanswered`}
          />
        </Card>

        <View style={{ gap: spacing.sm }}>
          <Button
            label="Export as CSV"
            variant="outline"
            onPress={() => void exportResult('csv')}
            loading={exporting}
            fullWidth
            testID="results-export-csv"
          />
          <Button
            label="Export as JSON"
            variant="ghost"
            onPress={() => void exportResult('json')}
            loading={exporting}
            fullWidth
          />
          <Button
            label="Evaluate against another key"
            variant="ghost"
            onPress={() =>
              router.push({
                pathname: '/scan/key',
                params: { scanId: evaluation.scanSessionId },
              })
            }
            fullWidth
          />
        </View>
      </View>
    </Screen>
  );
}
