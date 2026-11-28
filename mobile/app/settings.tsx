import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, apiPut } from '../src/lib/api';
import {
  clearServerUrl,
  FALLBACK_API_URL,
  getApiBaseUrl,
  normalizeServerUrl,
  saveServerUrl,
} from '../src/lib/config';
import { recordDebugError, showErrorAlert } from '../src/lib/errors';
import { useDebugLog } from '../src/state/debug';
import { useAppSettings } from '../src/state/session';
import { useTheme } from '../src/theme/ThemeProvider';
import { Badge, Button, Chip } from '../src/components/Button';
import { Card, DetailRow } from '../src/components/Card';
import { Banner, LoadingState, ModalSheet } from '../src/components/Feedback';
import { SectionHeader } from '../src/components/Gradient';
import { TextField } from '../src/components/Input';
import type { ModelRole, UserSettings } from '../src/types/api';

interface ModelsResponse {
  roles: ModelRole[];
  serverConfigured: boolean;
}

interface SecretSummary {
  id: string;
  name: string;
  hint: string | null;
  createdAt: string;
}

const THEME_OPTIONS: Array<{ key: UserSettings['theme']; label: string }> = [
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
  { key: 'system', label: 'System' },
];

/**
 * The settings screen.
 *
 * The technical options stay hidden until "More settings" is switched on, so
 * that a normal user is not confronted with model names and endpoints.
 */
export default function SettingsScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const settings = useAppSettings((state) => state.settings);
  const setTheme = useAppSettings((state) => state.setTheme);
  const updateSettings = useAppSettings((state) => state.update);
  const toggleDebugMode = useAppSettings((state) => state.toggleDebugMode);

  const debugEntries = useDebugLog((state) => state.entries);
  const clearDebugLog = useDebugLog((state) => state.clear);

  const [showMore, setShowMore] = useState(settings.moreSettingsEnabled);
  const [showDebugLogs, setShowDebugLogs] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [testingRole, setTestingRole] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    role: string;
    ok: boolean;
    message: string;
    error?: unknown;
  } | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [showKeySheet, setShowKeySheet] = useState(false);

  const [activeServerUrl, setActiveServerUrl] = useState(() => getApiBaseUrl());
  const [editingServer, setEditingServer] = useState(false);
  const [serverInput, setServerInput] = useState(() => getApiBaseUrl());
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    setShowMore(settings.moreSettingsEnabled);
  }, [settings.moreSettingsEnabled]);

  const modelsQuery = useQuery({
    queryKey: ['models'],
    queryFn: () => apiGet<ModelsResponse>('/models'),
    enabled: showMore,
  });

  const secretsQuery = useQuery({
    queryKey: ['secrets'],
    queryFn: () => apiGet<{ secrets: SecretSummary[] }>('/secrets'),
    enabled: showMore,
  });

  const settingsMutation = useMutation({
    mutationFn: async (patch: Partial<UserSettings>) => {
      await apiPatch('/settings', patch);
    },
  });

  const modelMutation = useMutation({
    mutationFn: async (payload: {
      role: string;
      adapterKind: string;
      baseUrl: string;
      model: string;
      temperature: number;
      maxTokens: number;
      timeoutMs: number;
      maxRetries: number;
    }) => {
      await apiPut(`/models/${payload.role}`, payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['models'] });
    },
    onError: (error) => {
      showErrorAlert(
        'Could not save the model',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Settings',
      );
    },
  });

  const secretMutation = useMutation({
    mutationFn: async () => {
      await apiPost('/secrets', { name: newKeyName.trim(), apiKey: newKeyValue.trim() });
    },
    onSuccess: () => {
      setNewKeyValue('');
      setNewKeyName('');
      setShowKeySheet(false);
      void queryClient.invalidateQueries({ queryKey: ['secrets'] });
    },
    onError: (error) => {
      showErrorAlert(
        'Could not store the API key',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Settings',
      );
    },
  });

  const deleteSecretMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiDelete(`/secrets/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['secrets'] });
    },
    onError: (error) => {
      showErrorAlert(
        'Could not remove the API key',
        error instanceof ApiError ? error.message : 'Please try again.',
        error,
        'Settings',
      );
    },
  });

  const applyTheme = useCallback(
    async (theme: UserSettings['theme']) => {
      await setTheme(theme);
      settingsMutation.mutate({ theme });
    },
    [setTheme, settingsMutation],
  );

  const onToggleMore = useCallback(() => {
    const next = !showMore;
    setShowMore(next);
    void updateSettings({ moreSettingsEnabled: next });
    settingsMutation.mutate({ moreSettingsEnabled: next });
  }, [showMore, updateSettings, settingsMutation]);

  const testConnection = useCallback(
    async (role: string) => {
      setTestingRole(role);
      setTestResult(null);

      try {
        const response = await apiPost<{
          ok: boolean;
          message: string;
          latencyMs?: number;
          status?: number;
          details?: unknown;
          model?: string;
          adapterKind?: string;
        }>('/models/test', { role });

        let failureInfo: Record<string, unknown> | undefined;
        if (!response.ok) {
          failureInfo = {
            role,
            model: response.model,
            adapterKind: response.adapterKind,
            status: response.status,
            latencyMs: response.latencyMs,
            message: response.message,
            details: response.details,
          };
          recordDebugError(
            new Error(response.message),
            'Model Test',
            `Model test failed (${role})`,
            failureInfo,
          );
        }

        setTestResult({
          role,
          ok: response.ok,
          message: response.message,
          error: failureInfo,
        });
      } catch (error) {
        setTestResult({
          role,
          ok: false,
          message: error instanceof ApiError ? error.message : 'The connection test failed.',
          error,
        });
      } finally {
        setTestingRole(null);
      }
    },
    [],
  );

  const onSaveServer = useCallback(async () => {
    setServerError(null);

    if (!normalizeServerUrl(serverInput)) {
      setServerError('Enter a server address such as http://192.168.1.20:4000');
      return;
    }

    try {
      const saved = await saveServerUrl(serverInput);
      setActiveServerUrl(saved);
      setServerInput(saved);
      setEditingServer(false);
      void queryClient.invalidateQueries();
    } catch (saveError) {
      setServerError(saveError instanceof Error ? saveError.message : 'The address was not saved.');
    }
  }, [serverInput, queryClient]);

  const onResetServer = useCallback(async () => {
    setServerError(null);
    const reset = await clearServerUrl();
    setActiveServerUrl(reset);
    setServerInput(reset);
    setEditingServer(false);
    void queryClient.invalidateQueries();
  }, [queryClient]);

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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          hitSlop={10}
        >
          <Text style={{ color: colors.primaryLight, fontSize: 18, marginTop: -2 }}>‹</Text>
        </Pressable>

        <Text style={[typography.title1, { color: colors.text, flex: 1 }]}>Settings</Text>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: spacing.xl,
          paddingBottom: spacing.giant,
          gap: spacing.xxl,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View>
          <SectionHeader title="Appearance" />

          <Card>
            <Text style={[typography.bodyStrong, { color: colors.text, marginBottom: spacing.md }]}>
              Theme
            </Text>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {THEME_OPTIONS.map((option) => (
                <Chip
                  key={option.key}
                  label={option.label}
                  selected={settings.theme === option.key}
                  onPress={() => void applyTheme(option.key)}
                  testID={`settings-theme-${option.key}`}
                />
              ))}
            </View>

            <Text
              style={[
                typography.caption,
                { color: colors.textTertiary, marginTop: spacing.md },
              ]}
            >
              The theme applies everywhere in the app, including the scanner and the results.
            </Text>
          </Card>
        </View>

        <View>
          <SectionHeader title="Server" />

          <Card>
            {editingServer ? (
              <View style={{ gap: spacing.md }}>
                <TextField
                  label="Server address"
                  value={serverInput}
                  onChangeText={setServerInput}
                  placeholder="http://192.168.1.20:4000"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  inputMode="url"
                  error={serverError}
                  hint={`The address of your OMR Eval backend. The default is ${FALLBACK_API_URL}.`}
                  testID="settings-server-url"
                />

                <View style={{ flexDirection: 'row', gap: spacing.md }}>
                  <Button
                    label="Cancel"
                    variant="secondary"
                    onPress={() => {
                      setServerInput(activeServerUrl);
                      setServerError(null);
                      setEditingServer(false);
                    }}
                    style={{ flex: 1 }}
                    testID="settings-server-cancel"
                  />
                  <Button
                    label="Save"
                    onPress={() => void onSaveServer()}
                    style={{ flex: 1 }}
                    testID="settings-server-save"
                  />
                </View>

                {activeServerUrl !== FALLBACK_API_URL ? (
                  <Button
                    label="Reset to default"
                    variant="ghost"
                    size="sm"
                    onPress={() => void onResetServer()}
                    testID="settings-server-reset"
                  />
                ) : null}
              </View>
            ) : (
              <View style={{ gap: spacing.md }}>
                <DetailRow label="Server address" value={activeServerUrl} />
                <Button
                  label="Change server address"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    setServerInput(activeServerUrl);
                    setServerError(null);
                    setEditingServer(true);
                  }}
                  testID="settings-server-edit"
                />
              </View>
            )}
          </Card>
        </View>

        <View>
          <SectionHeader title="Advanced" />

          <View style={{ gap: spacing.md }}>
            <Card>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.lg,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.bodyStrong, { color: colors.text }]}>Debug Mode</Text>
                  <Text style={[typography.caption, { color: colors.textTertiary }]}>
                    Show full HTTP status, URLs, payloads and stack traces on every error.
                  </Text>
                </View>

                <Switch
                  value={Boolean(settings.debugMode)}
                  onValueChange={() => void toggleDebugMode()}
                  trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
                  thumbColor={colors.text}
                  accessibilityLabel="Debug Mode"
                  testID="settings-debug-toggle"
                />
              </View>

              {settings.debugMode ? (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: spacing.sm,
                    marginTop: spacing.md,
                    paddingTop: spacing.md,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                  }}
                >
                  <Button
                    label={`View error log (${debugEntries.length})`}
                    variant="secondary"
                    size="sm"
                    onPress={() => setShowDebugLogs(true)}
                    style={{ flex: 1 }}
                    testID="settings-debug-view-logs"
                  />
                  {debugEntries.length > 0 ? (
                    <Button
                      label="Clear"
                      variant="ghost"
                      size="sm"
                      onPress={clearDebugLog}
                      testID="settings-debug-clear"
                    />
                  ) : null}
                </View>
              ) : null}
            </Card>

            <Card>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.lg,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[typography.bodyStrong, { color: colors.text }]}>More Settings</Text>
                  <Text style={[typography.caption, { color: colors.textTertiary }]}>
                    AI models, API keys, scanner options and request settings.
                  </Text>
                </View>

                <Switch
                  value={showMore}
                  onValueChange={onToggleMore}
                  trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
                  thumbColor={colors.text}
                  accessibilityLabel="More Settings"
                  testID="settings-more-toggle"
                />
              </View>
            </Card>
          </View>
        </View>

        {showMore ? (
          <View style={{ gap: spacing.xxl }}>
            <View>
              <SectionHeader title="AI models" />

              {!modelsQuery.data ? (
                modelsQuery.isError ? (
                  <Banner
                    tone="danger"
                    title="Could not load the model configuration"
                    message={
                      modelsQuery.error instanceof Error
                        ? modelsQuery.error.message
                        : 'The model configuration could not be loaded.'
                    }
                    error={modelsQuery.error}
                  />
                ) : (
                  <LoadingState label="Loading the model configuration…" />
                )
              ) : (
                <View style={{ gap: spacing.md }}>
                  {!modelsQuery.data.serverConfigured ? (
                    <Banner
                      tone="warning"
                      title="No server key configured"
                      message="The server has no NVIDIA NIM API key of its own. Add your own key below to use the AI features."
                    />
                  ) : null}

                  {modelsQuery.data.roles.map((role) => (
                    <ModelRoleCard
                      key={role.role}
                      role={role}
                      testing={testingRole === role.role}
                      testResult={testResult?.role === role.role ? testResult : null}
                      onTest={() => void testConnection(role.role)}
                      onSave={(payload) => modelMutation.mutate(payload)}
                    />
                  ))}
                </View>
              )}
            </View>

            <View>
              <SectionHeader
                title="API keys"
                action={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add an API key"
                    onPress={() => setShowKeySheet(true)}
                    hitSlop={8}
                  >
                    <Text style={[typography.captionStrong, { color: colors.primaryLight }]}>
                      Add key
                    </Text>
                  </Pressable>
                }
              />

              {secretsQuery.isError ? (
                <Banner
                  tone="danger"
                  title="Could not load API keys"
                  message={
                    secretsQuery.error instanceof Error
                      ? secretsQuery.error.message
                      : 'The stored API keys could not be loaded.'
                  }
                  error={secretsQuery.error}
                />
              ) : secretsQuery.data && secretsQuery.data.secrets.length > 0 ? (
                <Card>
                  {secretsQuery.data.secrets.map((secret, index) => (
                    <View key={secret.id}>
                      {index > 0 ? (
                        <View
                          style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.sm }}
                        />
                      ) : null}

                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: spacing.md,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[typography.bodyStrong, { color: colors.text }]}>
                            {secret.name}
                          </Text>
                          <Text style={[typography.caption, { color: colors.textTertiary }]}>
                            {secret.hint ? `••••${secret.hint}` : 'Stored'}
                          </Text>
                        </View>

                        <Button
                          label="Remove"
                          variant="ghost"
                          size="sm"
                          onPress={() => deleteSecretMutation.mutate(secret.id)}
                          testID={`settings-secret-remove-${secret.id}`}
                        />
                      </View>
                    </View>
                  ))}
                </Card>
              ) : (
                <Card>
                  <Text style={[typography.body, { color: colors.textSecondary }]}>
                    Your keys are encrypted on the server and are never sent to the device.
                  </Text>
                </Card>
              )}
            </View>

            <View>
              <SectionHeader title="Marking scheme" />

              <Card>
                <DetailRow label="Correct" value={settings.markingScheme.correct} />
                <DetailRow label="Incorrect" value={settings.markingScheme.incorrect} />
                <DetailRow label="Unanswered" value={settings.markingScheme.unanswered} />

                <Text style={[typography.caption, { color: colors.textTertiary, marginTop: spacing.sm }]}>
                  Negative marking is not used yet. Change these values on the server to
                  experiment with a different scheme.
                </Text>
              </Card>
            </View>

            <View>
              <SectionHeader title="Scanner" />

              <Card>
                <Text style={[typography.bodyStrong, { color: colors.text }]}>Default options</Text>
                <Text style={[typography.caption, { color: colors.textTertiary }]}>
                  {settings.defaultAnswerOptions.join(', ')}
                </Text>

                <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                  {['A', 'B', 'C', 'D', 'E'].map((option) => {
                    const selected = settings.defaultAnswerOptions.includes(option);

                    return (
                      <Chip
                        key={option}
                        label={option}
                        selected={selected}
                        onPress={() => {
                          const next = selected
                            ? settings.defaultAnswerOptions.filter((item) => item !== option)
                            : [...settings.defaultAnswerOptions, option].sort();

                          if (next.length < 2) return;

                          void updateSettings({ defaultAnswerOptions: next });
                          settingsMutation.mutate({ defaultAnswerOptions: next });
                        }}
                        testID={`settings-option-${option}`}
                      />
                    );
                  })}
                </View>
              </Card>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ModalSheet
        visible={showKeySheet}
        onClose={() => setShowKeySheet(false)}
        title="Add an API key"
        footer={
          <Button
            label="Store key"
            fullWidth
            loading={secretMutation.isPending}
            disabled={newKeyName.trim().length === 0 || newKeyValue.trim().length < 10}
            onPress={() => secretMutation.mutate()}
            testID="settings-secret-save"
          />
        }
      >
        <Text style={[typography.body, { color: colors.textSecondary }]}>
          The key is encrypted before it is stored and is only ever used on the server.
        </Text>

        <TextInput
          value={newKeyName}
          onChangeText={setNewKeyName}
          placeholder="Name, e.g. NVIDIA NIM"
          placeholderTextColor={colors.textTertiary}
          style={{
            backgroundColor: colors.surfaceMuted,
            borderRadius: radii.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            color: colors.text,
            minHeight: 48,
          }}
          testID="settings-secret-name"
        />

        <TextInput
          value={newKeyValue}
          onChangeText={setNewKeyValue}
          placeholder="nvapi-…"
          placeholderTextColor={colors.textTertiary}
          secureTextEntry
          autoCapitalize="none"
          style={{
            backgroundColor: colors.surfaceMuted,
            borderRadius: radii.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            color: colors.text,
            minHeight: 48,
          }}
          testID="settings-secret-value"
        />
      </ModalSheet>

      <ModalSheet
        visible={showDebugLogs}
        onClose={() => setShowDebugLogs(false)}
        title={`Error log (${debugEntries.length})`}
        footer={
          debugEntries.length > 0 ? (
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Button
                label="Clear logs"
                variant="secondary"
                onPress={clearDebugLog}
                style={{ flex: 1 }}
                testID="debug-modal-clear"
              />
              <Button
                label={copiedLogs ? 'Copied all' : 'Copy all'}
                onPress={() => {
                  const text = debugEntries
                    .map((entry) => `[${entry.timestamp}] (${entry.source}) ${entry.title}\n${entry.detailText}`)
                    .join('\n\n---\n\n');
                  void Clipboard.setStringAsync(text)
                    .then(() => {
                      setCopiedLogs(true);
                      setTimeout(() => setCopiedLogs(false), 1500);
                    })
                    .catch(() => undefined);
                }}
                style={{ flex: 1 }}
                testID="debug-modal-copy-all"
              />
            </View>
          ) : undefined
        }
      >
        {debugEntries.length === 0 ? (
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            No errors have been recorded in this session yet. Any API, upload, scanner, or runtime
            errors will appear here in full detail.
          </Text>
        ) : (
          <ScrollView style={{ maxHeight: 380 }} nestedScrollEnabled>
            <View style={{ gap: spacing.md }}>
              {debugEntries.map((entry) => (
                <View
                  key={entry.id}
                  style={{
                    backgroundColor: colors.surfaceMuted,
                    borderRadius: radii.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    padding: spacing.md,
                    gap: spacing.xs,
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Badge label={entry.source} tone="danger" />
                    <Text style={[typography.micro, { color: colors.textTertiary }]}>
                      {entry.timestamp.slice(11, 19)}
                    </Text>
                  </View>

                  <Text style={[typography.captionStrong, { color: colors.text }]} numberOfLines={2}>
                    {entry.title}
                  </Text>

                  <Text
                    selectable
                    style={{
                      color: colors.textSecondary,
                      fontSize: 11,
                      lineHeight: 16,
                      fontFamily: Platform.select({
                        ios: 'Menlo',
                        android: 'monospace',
                        default: 'monospace',
                      }),
                    }}
                  >
                    {entry.detailText}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </ModalSheet>
    </View>
  );
}

/**
 * The configuration for one AI role.
 */
function ModelRoleCard({
  role,
  testing,
  testResult,
  onTest,
  onSave,
}: {
  role: ModelRole;
  testing: boolean;
  testResult: { ok: boolean; message: string; error?: unknown } | null;
  onTest: () => void;
  onSave: (payload: {
    role: string;
    adapterKind: string;
    baseUrl: string;
    model: string;
    temperature: number;
    maxTokens: number;
    timeoutMs: number;
    maxRetries: number;
  }) => void;
}): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();

  const configuration = role.configuration;
  const [model, setModel] = useState(configuration?.model ?? role.defaultModel);
  const [adapterKind, setAdapterKind] = useState(
    configuration?.adapterKind ?? role.defaultAdapterKind,
  );
  const [baseUrl, setBaseUrl] = useState(configuration?.baseUrl ?? 'https://integrate.api.nvidia.com');
  const [timeoutMs, setTimeoutMs] = useState(String(configuration?.timeoutMs ?? 60000));
  const [maxRetries, setMaxRetries] = useState(String(configuration?.maxRetries ?? 2));
  const [temperature, setTemperature] = useState(String(configuration?.temperature ?? 0.1));
  const [maxTokens, setMaxTokens] = useState(String(configuration?.maxTokens ?? 8192));
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setModel(configuration?.model ?? role.defaultModel);
    setAdapterKind(configuration?.adapterKind ?? role.defaultAdapterKind);
    setBaseUrl(configuration?.baseUrl ?? 'https://integrate.api.nvidia.com');
    setTimeoutMs(String(configuration?.timeoutMs ?? 60000));
    setMaxRetries(String(configuration?.maxRetries ?? 2));
    setTemperature(String(configuration?.temperature ?? 0.1));
    setMaxTokens(String(configuration?.maxTokens ?? 8192));
  }, [configuration, role.defaultAdapterKind, role.defaultModel]);

  const title =
    role.role === 'vision'
      ? 'Sheet details'
      : role.role === 'document'
        ? 'Document extraction'
        : 'Answer interpretation';

  const description =
    role.role === 'vision'
      ? 'Reads the printed details on a scanned sheet.'
      : role.role === 'document'
        ? 'Extracts the raw content of an uploaded answer key.'
        : 'Turns that content into a normalised answer key.';

  return (
    <Card>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
          marginBottom: spacing.md,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[typography.bodyStrong, { color: colors.text }]}>{title}</Text>
          <Text style={[typography.caption, { color: colors.textTertiary }]}>{description}</Text>
        </View>

        <Badge label={role.role} tone="primary" />
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>Model</Text>

        <View style={{ gap: spacing.sm }}>
          {role.availableModels.map((option) => (
            <Chip
              key={option.model}
              label={option.label}
              selected={model === option.model}
              onPress={() => setModel(option.model)}
              testID={`settings-model-${option.model}`}
            />
          ))}
        </View>
      </View>

      {role.allowedAdapters.length > 1 ? (
        <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
          <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>API format</Text>

          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
            {role.allowedAdapters.map((adapter) => (
              <Chip
                key={adapter}
                label={adapter}
                selected={adapterKind === adapter}
                onPress={() => setAdapterKind(adapter)}
                testID={`settings-adapter-${adapter}`}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
        <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>Endpoint</Text>

        <TextInput
          value={baseUrl}
          onChangeText={setBaseUrl}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://integrate.api.nvidia.com"
          placeholderTextColor={colors.textTertiary}
          style={{
            backgroundColor: colors.surfaceMuted,
            borderRadius: radii.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            color: colors.text,
            minHeight: 48,
          }}
          testID={`settings-endpoint-${role.role}`}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Show request settings"
        onPress={() => setShowAdvanced((value) => !value)}
        hitSlop={8}
        style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}
      >
        <Text style={[typography.captionStrong, { color: colors.primaryLight }]}>
          {showAdvanced ? 'Hide request settings' : 'Request settings'}
        </Text>
      </Pressable>

      {showAdvanced ? (
        <View style={{ gap: spacing.md, marginTop: spacing.sm }}>
          <NumberRow
            label="Timeout (ms)"
            value={timeoutMs}
            onChangeText={setTimeoutMs}
            testID={`settings-timeout-${role.role}`}
          />
          <NumberRow
            label="Retries"
            value={maxRetries}
            onChangeText={setMaxRetries}
            testID={`settings-retries-${role.role}`}
          />
          <NumberRow
            label="Temperature"
            value={temperature}
            onChangeText={setTemperature}
            decimal
            testID={`settings-temperature-${role.role}`}
          />
          <NumberRow
            label="Max tokens"
            value={maxTokens}
            onChangeText={setMaxTokens}
            testID={`settings-tokens-${role.role}`}
          />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
        <Button
          label="Test"
          variant="secondary"
          loading={testing}
          onPress={onTest}
          style={{ flex: 1 }}
          testID={`settings-test-${role.role}`}
        />

        <Button
          label="Save"
          style={{ flex: 1 }}
          onPress={() =>
            onSave({
              role: role.role,
              adapterKind,
              baseUrl: baseUrl.trim(),
              model,
              temperature: Number.parseFloat(temperature) || 0,
              maxTokens: Number.parseInt(maxTokens, 10) || 4096,
              timeoutMs: Number.parseInt(timeoutMs, 10) || 60000,
              maxRetries: Number.parseInt(maxRetries, 10) || 0,
            })
          }
          testID={`settings-save-${role.role}`}
        />
      </View>

      {testResult ? (
        <Banner
          tone={testResult.ok ? 'success' : 'danger'}
          message={testResult.message}
          error={testResult.ok ? undefined : testResult.error}
          style={{ marginTop: spacing.md }}
        />
      ) : null}
    </Card>
  );
}

/**
 * A labelled numeric input.
 */
function NumberRow({
  label,
  value,
  onChangeText,
  decimal = false,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  decimal?: boolean;
  testID?: string;
}): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <Text style={[typography.body, { color: colors.textSecondary, flex: 1 }]}>{label}</Text>

      <TextInput
        testID={testID}
        value={value}
        onChangeText={(next) => onChangeText(next.replace(/[^0-9.]/g, ''))}
        keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
        inputMode={decimal ? 'decimal' : 'numeric'}
        style={{
          width: 110,
          backgroundColor: colors.surfaceMuted,
          borderRadius: radii.sm,
          borderWidth: 1,
          borderColor: colors.border,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          color: colors.text,
          minHeight: 42,
          textAlign: 'right',
        }}
      />
    </View>
  );
}
