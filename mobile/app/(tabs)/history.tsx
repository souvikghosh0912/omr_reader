import React, { useCallback, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDelete, apiGet } from '../../src/lib/api';
import { cacheHistory, readCachedHistory, removeCachedHistory } from '../../src/lib/database';
import { recordDebugError, showErrorAlert } from '../../src/lib/errors';
import { useTheme } from '../../src/theme/ThemeProvider';
import { Button } from '../../src/components/Button';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/Feedback';
import { SearchField } from '../../src/components/Input';
import { ScanHistoryRow } from '../../src/features/history/ScanHistoryRow';
import type { HistoryItem, Paginated } from '../../src/types/api';

const PAGE_SIZE = 25;

/**
 * The scan history.
 *
 * Every scan the user has made is listed here, newest first, and can be
 * reopened, exported or removed.
 */
export default function HistoryScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [offlineItems, setOfflineItems] = useState<HistoryItem[] | null>(null);

  const query = useInfiniteQuery({
    queryKey: ['history', search],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const parameters = new URLSearchParams();
      parameters.set('page', String(pageParam));
      parameters.set('pageSize', String(PAGE_SIZE));
      if (search.trim().length > 0) parameters.set('query', search.trim());

      const response = await apiGet<Paginated<HistoryItem>>(`/history?${parameters}`);
      void cacheHistory(response.items);
      return response;
    },
    getNextPageParam: (lastPage) => {
      const next = lastPage.page + 1;
      return next <= lastPage.totalPages ? next : undefined;
    },
    getPreviousPageParam: (firstPage) => {
      const previous = firstPage.page - 1;
      return previous >= 1 ? previous : undefined;
    },
  });

  const onRefresh = useCallback(() => {
    void query.refetch();
  }, [query]);

  const items = useMemo(
    () => (query.data?.pages ?? []).flatMap((page) => page.items),
    [query.data?.pages],
  );

  const total = query.data?.pages?.[0]?.total ?? 0;

  const loadOffline = useCallback(async () => {
    try {
      await query.refetch();
      setOfflineItems(null);
    } catch (loadError) {
      recordDebugError(loadError, 'History', 'Fell back to offline scan history');
      const cached = await readCachedHistory();
      setOfflineItems(cached);
    }
  }, [query]);

  const confirmDelete = useCallback(
    (item: HistoryItem) => {
      Alert.alert(
        'Delete this scan?',
        'The scanned sheet and its result will be removed from your history.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                await apiDelete(`/scans/${item.id}`);
                await removeCachedHistory(item.id);
                void queryClient.invalidateQueries({ queryKey: ['history'] });
              } catch (error) {
                showErrorAlert(
                  'Could not delete the scan',
                  error instanceof ApiError ? error.message : 'Please try again.',
                  error,
                  'History',
                );
              }
            },
          },
        ],
      );
    },
    [queryClient],
  );

  const openScan = useCallback(
    (item: HistoryItem) => {
      if (item.evaluation) {
        router.push(`/results/${item.evaluation.id}`);
      } else {
        router.push(`/scan/confirm?scanId=${item.id}`);
      }
    },
    [router],
  );

  const isLoading = query.isLoading && offlineItems === null;
  const isRefreshing = query.isRefetching;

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
        <Text style={[typography.title1, { color: colors.text }]}>Scan History</Text>
        <Text style={[typography.caption, { color: colors.textTertiary }]}>
          {total} {total === 1 ? 'scan' : 'scans'}
        </Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: spacing.xl,
          paddingBottom: 120,
          gap: spacing.lg,
        }}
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
          onSubmitEditing={() => void loadOffline()}
          placeholder="Search your scans…"
          testID="history-search"
        />

        {isLoading ? (
          <LoadingState label="Loading your scans…" />
        ) : query.isError && offlineItems === null ? (
          <ErrorState
            title="Could not load your scans"
            message={query.error instanceof Error ? query.error.message : undefined}
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : offlineItems !== null ? (
          <View style={{ gap: spacing.md }}>
            <Text style={[typography.caption, { color: colors.warning }]}>
              Showing the copy saved on this device.
            </Text>

            {offlineItems.map((item) => (
              <ScanHistoryRow
                key={item.id}
                item={item}
                testID={`history-offline-${item.id}`}
                onPress={() => openScan(item)}
              />
            ))}
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            title={search.trim().length > 0 ? 'No matching scans' : 'No scans yet'}
            message={
              search.trim().length > 0
                ? 'Try a different search term.'
                : 'Scan an answer sheet and it will appear here with its result.'
            }
            actionLabel={search.trim().length > 0 ? 'Clear search' : 'Scan OMR Sheet'}
            onAction={
              search.trim().length > 0 ? () => setSearch('') : () => router.push('/scan')
            }
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            {items.map((item) => (
              <View key={item.id} style={{ gap: spacing.xs }}>
                <ScanHistoryRow
                  item={item}
                  testID={`history-row-${item.id}`}
                  onPress={() => openScan(item)}
                />

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md }}>
                  {item.evaluation ? (
                    <Button
                      label="View result"
                      variant="ghost"
                      size="sm"
                      onPress={() => router.push(`/results/${item.evaluation?.id}`)}
                      testID={`history-view-${item.id}`}
                    />
                  ) : null}

                  <Button
                    label="Delete"
                    variant="ghost"
                    size="sm"
                    onPress={() => confirmDelete(item)}
                    testID={`history-delete-${item.id}`}
                  />
                </View>
              </View>
            ))}

            {query.hasNextPage ? (
              <Button
                label="Load more"
                variant="secondary"
                fullWidth
                loading={query.isFetchingNextPage}
                onPress={() => void query.fetchNextPage()}
                testID="history-load-more"
              />
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
