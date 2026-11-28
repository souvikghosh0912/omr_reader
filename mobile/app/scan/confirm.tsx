import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from '../../src/theme/ThemeProvider';
import { AppHeader, Screen } from '../../src/components/Screen';
import { Badge, Button } from '../../src/components/Button';
import { Card, DetailRow, StatTile } from '../../src/components/Card';
import { Banner, EmptyState, ErrorState, LoadingState } from '../../src/components/Feedback';
import { OptionPicker } from '../../src/features/scanner/OptionPicker';
import { apiGet, apiPatch } from '../../src/lib/api';
import { showErrorAlert } from '../../src/lib/errors';
import type { OMRResponse, Scan } from '../../src/types/api';

const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** The status of a recognised answer, and how it is presented. */
function statusPresentation(status: OMRResponse['status']): {
  label: string;
  tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
} {
  switch (status) {
    case 'answered':
      return { label: 'Answered', tone: 'success' };
    case 'unanswered':
      return { label: 'Not answered', tone: 'warning' };
    case 'multiple':
      return { label: 'Multiple marks', tone: 'danger' };
    case 'ambiguous':
      return { label: 'Unclear', tone: 'info' };
    default:
      return { label: 'Not found', tone: 'neutral' };
  }
}

/**
 * The scan confirmation screen.
 *
 * Nothing is evaluated until the user has seen exactly what was read and
 * confirmed it, so a misread sheet can always be corrected first.
 */
export default function ScanConfirmScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { scanId } = useLocalSearchParams<{ scanId?: string }>();

  const [responses, setResponses] = useState<OMRResponse[]>([]);
  const [editing, setEditing] = useState<OMRResponse | null>(null);
  const [dirty, setDirty] = useState(false);

  const scanQuery = useQuery({
    queryKey: ['scan', scanId],
    queryFn: () => apiGet<{ scan: Scan }>(`/scans/${scanId}`),
    enabled: typeof scanId === 'string' && scanId.length > 0,
  });

  useEffect(() => {
    if (scanQuery.data?.scan) {
      setResponses(scanQuery.data.scan.responses);
    }
  }, [scanQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async (payload: OMRResponse[]) => {
      await apiPatch(`/scans/${scanId}/responses`, {
        responses: payload.map((response) => ({
          questionNumber: response.questionNumber,
          status: response.status,
          selectedOption: response.selectedOption,
          markedOptions: response.markedOptions,
          confidence: response.confidence,
          fillRatio: response.fillRatio,
        })),
      });
    },
    onSuccess: () => {
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['scan', scanId] });
    },
    onError: (error) => {
      showErrorAlert(
        'Could not save corrections',
        error instanceof Error ? error.message : 'Please try again.',
        error,
        'Scan Confirm',
      );
    },
  });

  const counts = useMemo(() => {
    const base = { answered: 0, unanswered: 0, multiple: 0, ambiguous: 0, invalid: 0 };
    for (const response of responses) {
      if (response.status in base) {
        base[response.status as keyof typeof base] += 1;
      }
    }
    return base;
  }, [responses]);

  const applyOption = (questionNumber: number, option: string | null) => {
    setResponses((previous) =>
      previous.map((response) =>
        response.questionNumber === questionNumber
          ? {
              ...response,
              status: option === null ? 'unanswered' : 'answered',
              selectedOption: option,
              markedOptions: option === null ? [] : [option],
              confidence: option === null ? 0 : 1,
            }
          : response,
      ),
    );
    setDirty(true);
    setEditing(null);
  };

  if (scanQuery.isLoading) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Preview answers" />
        <LoadingState label="Reading the scan…" />
      </Screen>
    );
  }

  if (scanQuery.isError || !scanQuery.data?.scan) {
    return (
      <Screen scroll={false}>
        <AppHeader title="Preview answers" />
        <ErrorState
          message={scanQuery.error instanceof Error ? scanQuery.error.message : undefined}
          error={scanQuery.error}
          onRetry={() => void scanQuery.refetch()}
        />
      </Screen>
    );
  }

  const scan = scanQuery.data.scan;
  const quality = scan.detection.quality;
  const warnings = scan.detection.warnings ?? [];

  return (
    <Screen>
      <AppHeader
        title="Preview answers"
        subtitle="Check the reading before evaluating"
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        {warnings.length > 0 ? (
          <Banner tone="warning" title="Worth checking" message={warnings.join('\n')} />
        ) : null}

        <Card>
          <View style={{ gap: spacing.md }}>
            <Image
              source={{ uri: scan.imageUrl }}
              style={{
                width: '100%',
                height: 220,
                borderRadius: radii.md,
                backgroundColor: colors.surfaceMuted,
              }}
              resizeMode="contain"
              accessibilityLabel="The captured answer sheet"
            />

            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Badge label={`${responses.length} questions detected`} tone="primary" />
              {quality ? (
                <Badge
                  label={quality.acceptable ? 'Image quality good' : 'Image quality poor'}
                  tone={quality.acceptable ? 'success' : 'warning'}
                />
              ) : null}
            </View>

            {quality ? (
              <DetailRow
                label="Sharpness"
                value={
                  quality.sharpness >= 42
                    ? 'Sharp'
                    : 'Blurry — retake if the reading looks wrong'
                }
                valueColor={quality.sharpness >= 42 ? colors.success : colors.warning}
              />
            ) : null}

            {quality ? (
              <DetailRow
                label="Lighting"
                value={
                  quality.brightness >= 52 && quality.brightness <= 228
                    ? 'Even'
                    : 'Uneven — retake if the reading looks wrong'
                }
                valueColor={
                  quality.brightness >= 52 && quality.brightness <= 228
                    ? colors.success
                    : colors.warning
                }
              />
            ) : null}
          </View>
        </Card>

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <StatTile value={counts.answered} label="Answered" tone="success" />
          <StatTile value={counts.unanswered} label="Unanswered" tone="warning" />
          <StatTile value={counts.multiple} label="Multiple" tone="danger" />
          <StatTile value={counts.ambiguous} label="Unclear" tone="primary" />
        </View>

        {responses.length === 0 ? (
          <EmptyState
            title="Nothing was read"
            message="No answer bubbles were found on this sheet. Retake it with the whole sheet in frame."
            actionLabel="Retake"
            onAction={() => router.replace('/scan')}
          />
        ) : (
          <Card>
            <Text style={[typography.title3, { color: colors.text, marginBottom: spacing.sm }]}>
              Detected answers
            </Text>
            <Text
              style={[
                typography.caption,
                { color: colors.textTertiary, marginBottom: spacing.md },
              ]}
            >
              Tap a question to correct it.
            </Text>

            <ScrollView style={{ maxHeight: 460 }} nestedScrollEnabled>
              <View style={{ gap: spacing.xs }}>
                {responses.map((response) => {
                  const presentation = statusPresentation(response.status);
                  const needsAttention =
                    response.status !== 'answered' && response.status !== 'invalid';

                  return (
                    <Pressable
                      key={response.questionNumber}
                      accessibilityRole="button"
                      accessibilityLabel={`Question ${response.questionNumber}, ${
                        response.selectedOption ?? 'not answered'
                      }`}
                      onPress={() => setEditing(response)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing.md,
                        paddingVertical: spacing.sm,
                        paddingHorizontal: spacing.md,
                        borderRadius: radii.sm,
                        backgroundColor: needsAttention ? colors.warningSurface : 'transparent',
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <Text
                        style={[
                          typography.captionStrong,
                          { color: colors.textSecondary, width: 38 },
                        ]}
                      >
                        Q{response.questionNumber}
                      </Text>

                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor:
                            response.selectedOption !== null
                              ? colors.primary
                              : 'transparent',
                          borderWidth: response.selectedOption !== null ? 0 : 1,
                          borderColor: colors.border,
                        }}
                      >
                        {response.selectedOption !== null ? (
                          <Text style={[typography.captionStrong, { color: colors.onPrimary }]}>
                            {response.selectedOption}
                          </Text>
                        ) : null}
                      </View>

                      <View style={{ flex: 1 }}>
                        <Text style={[typography.body, { color: colors.text }]}>
                          {response.selectedOption !== null
                            ? `Marked ${response.selectedOption}`
                            : 'No mark detected'}
                        </Text>
                        {response.status === 'multiple' ? (
                          <Text style={[typography.caption, { color: colors.danger }]}>
                            {response.markedOptions.join(' and ')} are both marked
                          </Text>
                        ) : null}
                        {response.status === 'ambiguous' ? (
                          <Text style={[typography.caption, { color: colors.info }]}>
                            The mark is too faint to read confidently
                          </Text>
                        ) : null}
                      </View>

                      <Badge label={presentation.label} tone={presentation.tone} />
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </Card>
        )}

        {dirty ? (
          <Button
            label="Save corrections"
            variant="outline"
            onPress={() => saveMutation.mutate(responses)}
            loading={saveMutation.isPending}
            fullWidth
            testID="confirm-save"
          />
        ) : null}

        <Button
          label="Use Answer Sheet"
          onPress={async () => {
            if (dirty) {
              await saveMutation.mutateAsync(responses);
            }
            router.push({ pathname: '/scan/key', params: { scanId: scan.id } });
          }}
          disabled={responses.length === 0}
          fullWidth
          size="lg"
          testID="confirm-use-key"
        />

        <Button
          label="Retake the sheet"
          variant="ghost"
          onPress={() =>
            Alert.alert('Retake', 'This will discard the current reading.', [
              { text: 'Keep it', style: 'cancel' },
              { text: 'Retake', style: 'destructive', onPress: () => router.replace('/scan') },
            ])
          }
          fullWidth
        />
      </View>

      <OptionPicker
        visible={editing !== null}
        questionNumber={editing?.questionNumber ?? null}
        options={OPTION_LABELS}
        selectedOption={editing?.selectedOption ?? null}
        onSelect={(option) => editing && applyOption(editing.questionNumber, option)}
        onClose={() => setEditing(null)}
      />
    </Screen>
  );
}
