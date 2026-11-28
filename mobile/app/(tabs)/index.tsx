import React, { useCallback, useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../src/lib/api';
import { cacheAnswerSheets, cacheHistory } from '../../src/lib/database';
import { formatAccuracy, formatQuestionCount } from '../../src/lib/format';
import { useTheme } from '../../src/theme/ThemeProvider';
import { Button } from '../../src/components/Button';
import { Card, StatTile } from '../../src/components/Card';
import { ErrorState, LoadingState } from '../../src/components/Feedback';
import { GradientBackground, SectionHeader } from '../../src/components/Gradient';
import { ScanHistoryRow } from '../../src/features/history/ScanHistoryRow';
import type { AnswerSheet, HistoryItem, Paginated } from '../../src/types/api';

/**
 * The dashboard.
 *
 * It is the entry point: the primary action, the two ways of adding an
 * answer sheet, the headline numbers and the most recent scans.
 */
export default function DashboardScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii, isDark } = useTheme();
  const router = useRouter();

  const historyQuery = useQuery({
    queryKey: ['history', 'dashboard'],
    queryFn: async () => {
      const response = await apiGet<Paginated<HistoryItem>>('/history?pageSize=5');
      void cacheHistory(response.items);
      return response;
    },
  });

  const sheetsQuery = useQuery({
    queryKey: ['answer-sheets', 'dashboard'],
    queryFn: async () => {
      const response = await apiGet<Paginated<AnswerSheet>>('/answer-sheets?pageSize=1');
      void cacheAnswerSheets(response.items);
      return response;
    },
  });

  const onRefresh = useCallback(() => {
    void historyQuery.refetch();
    void sheetsQuery.refetch();
  }, [historyQuery, sheetsQuery]);

  const recentScans = historyQuery.data?.items ?? [];

  const averageAccuracy = useMemo(() => {
    const graded = recentScans
      .map((scan) => scan.evaluation)
      .filter((evaluation): evaluation is NonNullable<typeof evaluation> => evaluation !== null);

    if (graded.length === 0) return null;

    const total = graded.reduce((sum, evaluation) => sum + evaluation.accuracy, 0);
    return total / graded.length;
  }, [recentScans]);

  const isLoading = historyQuery.isLoading && sheetsQuery.isLoading;
  const isRefreshing = historyQuery.isRefetching || sheetsQuery.isRefetching;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientBackground
        colors={
          isDark
            ? ['rgba(124, 58, 237, 0.34)', 'rgba(76, 29, 149, 0.16)', 'transparent']
            : ['rgba(139, 92, 246, 0.18)', 'rgba(109, 40, 217, 0.06)', 'transparent']
        }
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320 }}
      />

      <View style={{ flex: 1 }}>
        <View
          style={{
            paddingTop: spacing.xxl + spacing.lg,
            paddingHorizontal: spacing.xl,
            paddingBottom: spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
          }}
        >
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: radii.md,
              backgroundColor: colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: colors.onPrimary, fontSize: 18, fontWeight: '700' }}>⌗</Text>
          </View>

          <Text style={[typography.title2, { color: colors.text, flex: 1 }]}>OMR Eval</Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            testID="dashboard-settings"
            onPress={() => router.push('/settings')}
            hitSlop={10}
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ color: colors.text, fontSize: 16 }}>⚙</Text>
          </Pressable>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={colors.primaryLight}
            />
          }
        >
          <View style={{ paddingHorizontal: spacing.xl, gap: spacing.xxl, paddingBottom: spacing.huge }}>
                <View style={{ gap: spacing.sm }}>
                  <Text style={[typography.display, { color: colors.text, maxWidth: 340 }]}>
                    Scan OMR sheets, match answers and get results instantly.
                  </Text>
                </View>

                <Button
                  label="Scan OMR Sheet"
                  size="lg"
                  fullWidth
                  icon={<Text style={{ color: colors.onPrimary, fontSize: 18 }}>⛶</Text>}
                  onPress={() => router.push('/scan')}
                  accessibilityHint="Opens the camera to scan an answer sheet"
                  testID="dashboard-scan"
                />

                <View style={{ flexDirection: 'row', gap: spacing.md }}>
                  <QuickAction
                    title="Create Answer Sheet"
                    glyph="✎"
                    onPress={() => router.push('/sheets/create')}
                    testID="dashboard-create"
                  />
                  <QuickAction
                    title="Import Answer Sheet"
                    glyph="⇪"
                    onPress={() => router.push('/import')}
                    testID="dashboard-import"
                  />
                </View>

                <View>
                  <SectionHeader title="Overview" />
                  <View style={{ flexDirection: 'row', gap: spacing.md }}>
                    <StatTile
                      value={sheetsQuery.data?.total ?? 0}
                      label="Answer sheets"
                      tone="primary"
                    />
                    <StatTile
                      value={historyQuery.data?.total ?? 0}
                      label="Scans"
                      tone="neutral"
                    />
                    <StatTile
                      value={averageAccuracy === null ? '—' : formatAccuracy(averageAccuracy)}
                      label="Avg. accuracy"
                      tone={
                        averageAccuracy === null
                          ? 'neutral'
                          : averageAccuracy >= 50
                            ? 'success'
                            : 'warning'
                      }
                    />
                  </View>
                </View>

                <View>
                  <SectionHeader
                    title="Recent Scans"
                    action={
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="View all scans"
                        onPress={() => router.push('/history')}
                        hitSlop={8}
                      >
                        <Text style={[typography.captionStrong, { color: colors.primaryLight }]}>
                          View all
                        </Text>
                      </Pressable>
                    }
                  />

                  {isLoading ? (
                    <LoadingState label="Loading your scans…" />
                  ) : historyQuery.isError || sheetsQuery.isError ? (
                    <ErrorState
                      title="Could not load your scans"
                      message={
                        historyQuery.error instanceof Error
                          ? historyQuery.error.message
                          : sheetsQuery.error instanceof Error
                            ? sheetsQuery.error.message
                            : undefined
                      }
                      error={historyQuery.error ?? sheetsQuery.error}
                      onRetry={() => {
                        void historyQuery.refetch();
                        void sheetsQuery.refetch();
                      }}
                    />
                  ) : recentScans.length === 0 ? (
                    <Card>
                      <Text style={[typography.body, { color: colors.textSecondary }]}>
                        You have not scanned anything yet. Scan a sheet and it will show up here.
                      </Text>
                    </Card>
                  ) : (
                    <View style={{ gap: spacing.md }}>
                      {recentScans.map((scan) => (
                        <ScanHistoryRow
                          key={scan.id}
                          item={scan}
                          testID={`dashboard-scan-${scan.id}`}
                          onPress={() =>
                            router.push(
                              scan.evaluation
                                ? `/results/${scan.evaluation.id}`
                                : `/scan/confirm?scanId=${scan.id}`,
                            )
                          }
                        />
                      ))}
                    </View>
                  )}
                </View>

                {sheetsQuery.data && sheetsQuery.data.items.length > 0 ? (
                  <View>
                    <SectionHeader
                      title="Your Answer Sheets"
                      action={
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="View all answer sheets"
                          onPress={() => router.push('/answers')}
                          hitSlop={8}
                        >
                          <Text style={[typography.captionStrong, { color: colors.primaryLight }]}>
                            View all
                          </Text>
                        </Pressable>
                      }
                    />
                    <View style={{ gap: spacing.md }}>
                      {sheetsQuery.data.items.slice(0, 3).map((sheet) => (
                        <Card
                          key={sheet.id}
                          onPress={() => router.push(`/sheets/${sheet.id}`)}
                          accessibilityLabel={sheet.title}
                        >
                          <Text style={[typography.bodyStrong, { color: colors.text }]} numberOfLines={1}>
                            {sheet.title}
                          </Text>
                          <Text style={[typography.caption, { color: colors.textTertiary }]}>
                            {formatQuestionCount(sheet.totalQuestions)}
                          </Text>
                        </Card>
                      ))}
                    </View>
                  </View>
                ) : null}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

/**
 * A large shortcut to one of the two ways of adding an answer sheet.
 */
function QuickAction({
  title,
  glyph,
  onPress,
  testID,
}: {
  title: string;
  glyph: string;
  onPress: () => void;
  testID?: string;
}): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();

  return (
    <Card
      onPress={onPress}
      accessibilityLabel={title}
      testID={testID}
      style={{
        flex: 1,
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xl,
      }}
    >
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: radii.md,
          backgroundColor: colors.surfaceMuted,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: colors.primaryLight, fontSize: 20 }}>{glyph}</Text>
      </View>

      <Text style={[typography.captionStrong, { color: colors.text, textAlign: 'center' }]}>
        {title}
      </Text>
    </Card>
  );
}
