import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { AppHeader, Screen } from '@/components/Screen';
import { Button, Badge } from '@/components/Button';
import { Card, CardHeader, DetailRow } from '@/components/Card';
import { Banner } from '@/components/Feedback';
import { ProgressBar, ProgressRing } from '@/components/ProgressRing';
import { Divider, SectionHeader } from '@/components/Gradient';
import { apiGet, apiUpload, ApiError } from '@/lib/api';
import { JOB_POLL_INTERVAL_MS } from '@/lib/config';
import { recordDebugError } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import { formatBytes } from '@/features/answerSheets/OptionPicker';
import type { JobStatus } from '@/types/api';

/** A document the user has chosen to import. */
interface ImportItem {
  /** A local identifier for the row. */
  key: string;
  uri: string;
  name: string;
  mimeType: string;
  size: number | undefined;
  jobId: string | undefined;
  documentId: string | undefined;
  status: 'waiting' | 'uploading' | 'processing' | 'done' | 'failed';
  progress: number;
  note: string | null;
  error: string | null;
  errorDetail?: unknown;
}

interface UploadResponse {
  document: { id: string; filename: string; mimeType: string; sizeBytes: number };
  jobId: string;
}

const STATUS_LABEL: Record<ImportItem['status'], string> = {
  waiting: 'Ready',
  uploading: 'Uploading',
  processing: 'Extracting',
  done: 'Ready to review',
  failed: 'Failed',
};

const STATUS_TONE: Record<
  ImportItem['status'],
  'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'primary'
> = {
  waiting: 'neutral',
  uploading: 'info',
  processing: 'primary',
  done: 'success',
  failed: 'danger',
};

/**
 * Imports an answer key from a document using the two-stage AI pipeline.
 *
 * The upload returns a job; the screen polls the job until the extraction
 * finishes and then hands the result to the review screen.
 */
export default function ImportAnswerSheetScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [items, setItems] = useState<ImportItem[]>([]);

  const updateItem = useCallback((key: string, patch: Partial<ImportItem>) => {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }, []);

  const pickDocument = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      multiple: true,
      copyToCacheDirectory: true,
    });

    if (result.canceled) return;

    const picked = result.assets.map((asset, index) => ({
      key: `${Date.now()}-${index}`,
      uri: asset.uri,
      name: asset.name ?? `document-${index + 1}`,
      mimeType: asset.mimeType ?? 'application/pdf',
      size: asset.size,
      jobId: undefined,
      documentId: undefined,
      status: 'waiting' as const,
      progress: 0,
      note: null,
      error: null,
    }));

    setItems((current) => [...current, ...picked]);
  }, []);

  const pickImage = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Permission needed',
        'Allow access to your photos to import an answer key from an image.',
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 1,
      allowsMultipleSelection: true,
    });

    if (result.canceled) return;

    const picked = result.assets.map((asset, index) => ({
      key: `${Date.now()}-${index}`,
      uri: asset.uri,
      name: asset.fileName ?? `image-${index + 1}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
      size: asset.fileSize,
      jobId: undefined,
      documentId: undefined,
      status: 'waiting' as const,
      progress: 0,
      note: null,
      error: null,
    }));

    setItems((current) => [...current, ...picked]);
  }, []);

  const upload = useMutation({
    mutationFn: async (item: ImportItem) => {
      const response = await apiUpload<UploadResponse>('/documents', {
        uri: item.uri,
        name: item.name,
        type: item.mimeType,
      });

      return { key: item.key, response };
    },
    onSuccess: ({ key, response }) => {
      updateItem(key, {
        jobId: response.jobId,
        documentId: response.document.id,
        status: 'processing',
        progress: 0.1,
      });
    },
    onError: (error, item) => {
      updateItem(item.key, {
        status: 'failed',
        error: error instanceof ApiError ? error.message : 'The upload failed.',
        errorDetail: error,
      });
    },
  });

  const startExtraction = useCallback(() => {
    for (const item of items) {
      if (item.status === 'waiting') {
        updateItem(item.key, { status: 'uploading', error: null });
        upload.mutate(item);
      }
    }
  }, [items, updateItem, upload]);

  const activeJobIds = useMemo(
    () =>
      items
        .map((item) => item.jobId)
        .filter((jobId): jobId is string => Boolean(jobId)),
    [items],
  );

  const hasActiveJobs = items.some(
    (item) => item.status === 'uploading' || item.status === 'processing',
  );

  // Poll the running jobs so the progress shown is the server's own.
  const jobs = useQuery({
    queryKey: ['import-jobs', activeJobIds.join(',')],
    queryFn: async () => {
      const results = await Promise.all(
        activeJobIds.map(async (jobId) => {
          try {
            const response = await apiGet<{ job: JobStatus }>(`/jobs/${jobId}`);
            return { jobId, job: response.job };
          } catch (pollError) {
            recordDebugError(pollError, 'Import Poll', `Job poll failed (${jobId})`);
            return null;
          }
        }),
      );
      return results.filter((entry): entry is { jobId: string; job: JobStatus } => entry !== null);
    },
    enabled: activeJobIds.length > 0,
    refetchInterval: hasActiveJobs ? JOB_POLL_INTERVAL_MS : false,
  });

  // Fold the polled job state back into the list.
  const polled = jobs.data;
  React.useEffect(() => {
    if (!polled) return;

    for (const { jobId, job } of polled) {
      const item = items.find((candidate) => candidate.jobId === jobId);
      if (!item) continue;

      if (job.status === 'succeeded') {
        if (item.status !== 'done') {
          updateItem(item.key, {
            status: 'done',
            progress: 1,
            note: 'The answer key has been extracted.',
          });
        }
        continue;
      }

      if (job.status === 'failed') {
        if (item.status !== 'failed') {
          const message = job.error ?? 'The extraction failed.';
          const detail = {
            jobId,
            documentId: item.documentId,
            filename: item.name,
            attempts: job.attempts,
            error: message,
          };
          recordDebugError(new Error(message), 'Import Job', `Extraction failed: ${item.name}`, detail);
          updateItem(item.key, {
            status: 'failed',
            error: message,
            errorDetail: detail,
            progress: 0,
          });
        }
        continue;
      }

      if (item.status !== 'processing') continue;

      updateItem(item.key, {
        status: 'processing',
        progress: Math.max(0.1, job.progress),
        note: job.progressNote,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polled]);

  const openReview = useCallback(
    (item: ImportItem) => {
      if (!item.jobId || !item.documentId) return;

      router.push({
        pathname: '/import/review',
        params: { jobId: item.jobId, documentId: item.documentId },
      });
    },
    [router],
  );

  const readyCount = items.filter((item) => item.status === 'done').length;
  const failedCount = items.filter((item) => item.status === 'failed').length;

  return (
    <Screen>
      <AppHeader
        title="Import Answer Sheet"
        subtitle="Read a key from a document with AI"
        onBack={() => router.back()}
      />

      <View style={{ gap: spacing.lg }}>
        <Card>
          <CardHeader
            title="How the extraction works"
            subtitle="Two stages, checked before anything is saved"
          />

          <View style={{ gap: spacing.md }}>
            <StageRow
              index={1}
              title="Read the document"
              description="Every visible question number, answer label and marking is transcribed, with the page and the evidence it came from."
            />
            <StageRow
              index={2}
              title="Build the answer key"
              description="The transcription is turned into a structured key. Questions that cannot be read are left unresolved rather than guessed."
            />
          </View>

          <Divider />

          <Text style={[typography.caption, { color: colors.textTertiary }]}>
            Nothing is saved to your library until you have reviewed the extracted answers.
          </Text>
        </Card>

        <View style={{ gap: spacing.md }}>
          <SectionHeader title="Choose a document" />

          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Button
              label="Files"
              icon={<Text style={{ color: colors.onPrimary, fontSize: 16 }}>▤</Text>}
              onPress={() => void pickDocument()}
              style={{ flex: 1 }}
              testID="import-pick-file"
            />
            <Button
              label="Photos"
              variant="secondary"
              icon={<Text style={{ color: colors.text, fontSize: 16 }}>▣</Text>}
              onPress={() => void pickImage()}
              style={{ flex: 1 }}
              testID="import-pick-image"
            />
          </View>

          <Text style={[typography.caption, { color: colors.textTertiary }]}>
            PDF, JPG, PNG and WEBP are supported. You can import more than one document.
          </Text>
        </View>

        {items.length > 0 ? (
          <View style={{ gap: spacing.md }}>
            <SectionHeader
              title={`${items.length} document${items.length === 1 ? '' : 's'}`}
              action={
                <Button
                  label="Remove all"
                  variant="ghost"
                  size="sm"
                  onPress={() => setItems([])}
                />
              }
            />

            {items.map((item) => (
              <Card key={item.key}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[typography.bodyStrong, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                    <Text style={[typography.caption, { color: colors.textTertiary }]}>
                      {formatBytes(item.size)}
                      {item.note ? ` · ${item.note}` : ''}
                    </Text>
                  </View>

                  <Badge label={STATUS_LABEL[item.status]} tone={STATUS_TONE[item.status]} />
                </View>

                {item.status === 'processing' || item.status === 'uploading' ? (
                  <View style={{ marginTop: spacing.md }}>
                    <ProgressBar percentage={item.progress * 100} />
                  </View>
                ) : null}

                {item.error ? (
                  <View style={{ marginTop: spacing.md }}>
                    <Banner tone="danger" message={item.error} error={item.errorDetail} />
                  </View>
                ) : null}

                {item.status === 'done' ? (
                  <View style={{ marginTop: spacing.md }}>
                    <Button
                      label="Review extracted answers"
                      onPress={() => openReview(item)}
                      fullWidth
                      testID={`import-review-${item.key}`}
                    />
                  </View>
                ) : null}
              </Card>
            ))}

            <Button
              label={
                hasActiveJobs
                  ? 'Extracting…'
                  : readyCount > 0
                    ? 'Extract more documents'
                    : 'Extract with AI'
              }
              onPress={startExtraction}
              loading={upload.isPending}
              disabled={hasActiveJobs || items.every((item) => item.status !== 'waiting')}
              fullWidth
              size="lg"
              testID="import-start"
            />

            {failedCount > 0 ? (
              <Banner
                tone="danger"
                title={`${failedCount} document${failedCount === 1 ? '' : 's'} failed`}
                message="Remove the failed document and try again."
              />
            ) : null}
          </View>
        ) : (
          <Card>
            <View style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg }}>
              <ProgressRing percentage={0} size={84} strokeWidth={8} label="0" caption="documents" />
              <Text style={[typography.body, { color: colors.textTertiary, textAlign: 'center' }]}>
                No documents chosen yet. Pick a file or a photo of your answer key to get
                started.
              </Text>
            </View>
          </Card>
        )}

        <View style={{ gap: spacing.sm }}>
          <SectionHeader title="What happens to my document" />
          <Card>
            <DetailRow label="Uploaded to" value="Your private storage" />
            <DetailRow label="Processed" value="Server-side, by NVIDIA NIM" />
            <DetailRow label="Used to" value="Build the answer key only" />
          </Card>
        </View>
      </View>
    </Screen>
  );
}

/**
 * One stage of the extraction pipeline, described for the user.
 */
function StageRow({
  index,
  title,
  description,
}: {
  index: number;
  title: string;
  description: string;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View style={{ flexDirection: 'row', gap: spacing.md }}>
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: radii.sm,
          backgroundColor: 'rgba(139, 92, 246, 0.16)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={[typography.micro, { color: colors.primaryLight }]}>{index}</Text>
      </View>

      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[typography.bodyStrong, { color: colors.text }]}>{title}</Text>
        <Text style={[typography.caption, { color: colors.textTertiary }]}>{description}</Text>
      </View>
    </View>
  );
}
