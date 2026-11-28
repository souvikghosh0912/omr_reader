import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../src/lib/api';
import { cacheAnswerSheets, readCachedAnswerSheets } from '../../src/lib/database';
import { recordDebugError } from '../../src/lib/errors';
import { useTheme } from '../../src/theme/ThemeProvider';
import { Button, Chip } from '../../src/components/Button';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/Feedback';
import { SearchField } from '../../src/components/Input';
import { AnswerSheetRow } from '../../src/features/answerSheets/AnswerSheetRow';
import type { AnswerSheet, Paginated } from '../../src/types/api';

type SourceFilter = 'all' | 'manual' | 'ai_import';

const FILTERS: Array<{ key: SourceFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'manual', label: 'Manual' },
  { key: 'ai_import', label: 'AI import' },
];

/**
 * The answer-sheet library.
 *
 * The list is searchable and filterable, and it is cached on the device so
 * that it can be browsed without a connection.
 */
export default function AnswerSheetsScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [offlineSheets, setOfflineSheets] = useState<AnswerSheet[] | null>(null);

  const query = useQuery({
    queryKey: ['answer-sheets', search, filter],
    queryFn: async () => {
      const parameters = new URLSearchParams();
      parameters.set('pageSize', '50');
      if (search.trim().length > 0) parameters.set('query', search.trim());
      if (filter !== 'all') parameters.set('sourceType', filter);

      const response = await apiGet<Paginated<AnswerSheet>>(`/answer-sheets?${parameters}`);
      void cacheAnswerSheets(response.items);
      return response;
    },
    placeholderData: (previous) => previous,
  });

  const onRefresh = useCallback(() => {
    void query.refetch();
  }, [query]);

  const onSearch = useCallback(async () => {
    // Fall back to the on-device copy when the network is unavailable.
    try {
      await query.refetch();
      setOfflineSheets(null);
    } catch (searchError) {
      recordDebugError(searchError, 'Answers Search', 'Fell back to offline answer sheets');
      const cached = await readCachedAnswerSheets();
      setOfflineSheets(cached);
    }
  }, [query]);

  const sheets = useMemo(() => {
    const items = query.data?.items ?? offlineSheets ?? [];

    if (offlineSheets !== null && search.trim().length > 0) {
      const needle = search.trim().toLowerCase();
      return items.filter((sheet) =>
        [sheet.title, sheet.examinationName, sheet.subject]
          .filter((value): value is string => typeof value === 'string')
          .some((value) => value.toLowerCase().includes(needle)),
      );
    }

    return items;
  }, [query.data?.items, offlineSheets, search]);

  const isRefreshing = query.isRefetching;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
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
        <View style={{ flex: 1 }}>
          <Text style={[typography.title1, { color: colors.text }]}>Answer Sheets</Text>
          <Text style={[typography.caption, { color: colors.textTertiary }]}>
            {query.data?.total ?? 0} saved
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create an answer sheet"
          testID="answers-create"
          onPress={() => router.push('/sheets/create')}
          hitSlop={10}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.primary,
          }}
        >
          <Text style={{ color: colors.onPrimary, fontSize: 22, marginTop: -2 }}>+</Text>
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 120, gap: spacing.lg }}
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
        <SearchField
          value={search}
          onChangeText={setSearch}
          onClear={() => setSearch('')}
          onSubmitEditing={() => void onSearch()}
          placeholder="Search answer sheets…"
          testID="answers-search"
        />

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {FILTERS.map((option) => (
            <Chip
              key={option.key}
              label={option.label}
              selected={filter === option.key}
              onPress={() => setFilter(option.key)}
              testID={`answers-filter-${option.key}`}
            />
          ))}
        </View>

        {query.isLoading && offlineSheets === null ? (
          <LoadingState label="Loading your answer sheets…" />
        ) : query.isError && offlineSheets === null ? (
          <ErrorState
            title="Could not load your answer sheets"
            message={query.error instanceof Error ? query.error.message : undefined}
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : sheets.length === 0 ? (
          <EmptyState
            title={search.trim().length > 0 ? 'No matching answer sheets' : 'No answer sheets yet'}
            message={
              search.trim().length > 0
                ? 'Try a different search term, or clear the filter.'
                : 'Create one by hand, or import an existing answer key with AI.'
            }
            actionLabel={search.trim().length > 0 ? 'Clear search' : 'Create Answer Sheet'}
            onAction={
              search.trim().length > 0
                ? () => setSearch('')
                : () => router.push('/sheets/create')
            }
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {offlineSheets !== null ? (
              <Text style={[typography.caption, { color: colors.warning }]}>
                Showing the copy saved on this device.
              </Text>
            ) : null}

            {sheets.map((sheet) => (
              <AnswerSheetRow
                key={sheet.id}
                sheet={sheet}
                testID={`answers-row-${sheet.id}`}
                onPress={() => router.push(`/sheets/${sheet.id}`)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <View
        style={{
          position: 'absolute',
          left: spacing.xl,
          right: spacing.xl,
          bottom: spacing.xxl,
        }}
      >
        <Button
          label="Create Answer Sheet"
          onPress={() => router.push('/sheets/create')}
          fullWidth
          size="lg"
          testID="answers-create-button"
        />
      </View>
    </View>
  );
}
