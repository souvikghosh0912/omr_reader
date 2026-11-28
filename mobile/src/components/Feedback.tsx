import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../theme/ThemeProvider';
import { useAppSettings } from '../state/session';
import { formatErrorDetails } from '../lib/errors';
import { Button } from './Button';

/**
 * The placeholder shown when a list has nothing in it.
 */
export function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
  icon,
  style,
}: {
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();

  return (
    <View style={[{ alignItems: 'center', paddingVertical: spacing.xxxl, gap: spacing.md }, style]}>
      {icon}
      <Text style={[typography.title3, { color: colors.text, textAlign: 'center' }]}>{title}</Text>
      {message ? (
        <Text
          style={[
            typography.body,
            { color: colors.textTertiary, textAlign: 'center', maxWidth: 320 },
          ]}
        >
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="outline" size="sm" />
      ) : null}
    </View>
  );
}

/**
 * A centred loading indicator with an optional label.
 */
export function LoadingState({ label = 'Loading…' }: { label?: string }): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();

  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.giant, gap: spacing.md }}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[typography.caption, { color: colors.textTertiary }]}>{label}</Text>
    </View>
  );
}

/**
 * Expandable technical error panel shown when Debug Mode is enabled.
 */
export function DebugErrorBox({
  error,
  fallbackMessage,
  testID,
}: {
  error?: unknown;
  fallbackMessage?: string;
  testID?: string;
}): React.JSX.Element | null {
  const { colors, radii, spacing, typography } = useTheme();
  const debugMode = useAppSettings((state) => Boolean(state.settings.debugMode));
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!debugMode) return null;

  const target = error !== undefined && error !== null ? error : fallbackMessage;
  if (!target) return null;

  const detailText = formatErrorDetails(target);

  const onCopy = () => {
    void Clipboard.setStringAsync(detailText)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          setCopied(false);
        }, 1500);
      })
      .catch(() => undefined);
  };

  return (
    <View
      testID={testID ?? 'debug-error-box'}
      style={{
        alignSelf: 'stretch',
        backgroundColor: colors.surfaceMuted,
        borderRadius: radii.sm,
        borderWidth: 1,
        borderColor: colors.borderStrong,
        padding: spacing.md,
        gap: spacing.sm,
        marginTop: spacing.xs,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[typography.micro, { color: colors.warning, textTransform: 'uppercase' }]}>
          Debug details
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy error details"
          onPress={onCopy}
          hitSlop={8}
        >
          <Text style={[typography.captionStrong, { color: colors.primaryLight }]}>
            {copied ? 'Copied' : 'Copy'}
          </Text>
        </Pressable>
      </View>

      <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>
        <Text
          selectable
          style={{
            color: colors.textSecondary,
            fontSize: 11,
            lineHeight: 16,
            fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
          }}
        >
          {detailText}
        </Text>
      </ScrollView>
    </View>
  );
}

/**
 * An error message with a retry action.
 */
export function ErrorState({
  title = 'Something went wrong',
  message,
  error,
  onRetry,
  style,
}: {
  title?: string;
  message?: string;
  error?: unknown;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();

  return (
    <View
      style={[
        {
          alignItems: 'center',
          paddingVertical: spacing.giant,
          paddingHorizontal: spacing.xl,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      <Text style={[typography.title3, { color: colors.danger, textAlign: 'center' }]}>{title}</Text>
      {message ? (
        <Text
          style={[
            typography.body,
            { color: colors.textTertiary, textAlign: 'center', maxWidth: 320 },
          ]}
        >
          {message}
        </Text>
      ) : null}
      <DebugErrorBox error={error} fallbackMessage={message} testID="error-state-debug" />
      {onRetry ? <Button label="Try again" onPress={onRetry} variant="outline" size="sm" /> : null}
    </View>
  );
}

/**
 * A prominent message about the state of the current operation.
 */
export function Banner({
  tone = 'info',
  title,
  message,
  error,
  action,
  style,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  message: string;
  error?: unknown;
  action?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const toneColor = {
    info: colors.info,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  }[tone];

  const toneSurface = {
    info: colors.infoSurface,
    success: colors.successSurface,
    warning: colors.warningSurface,
    danger: colors.dangerSurface,
  }[tone];

  const showDebug = tone === 'danger' || error !== undefined;

  return (
    <View
      style={[
        {
          backgroundColor: toneSurface,
          borderRadius: radii.md,
          borderLeftWidth: 3,
          borderLeftColor: toneColor,
          padding: spacing.lg,
          gap: spacing.xs,
        },
        style,
      ]}
    >
      {title ? (
        <Text style={[typography.bodyStrong, { color: toneColor }]}>{title}</Text>
      ) : null}
      <Text style={[typography.body, { color: colors.textSecondary }]}>{message}</Text>
      {showDebug ? (
        <DebugErrorBox error={error} fallbackMessage={message} testID="banner-debug" />
      ) : null}
      {action}
    </View>
  );
}

/**
 * A modal sheet used for confirmations and pickers.
 */
export function ModalSheet({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}): React.JSX.Element | null {
  const { colors, radii, spacing, typography } = useTheme();

  if (!visible) return null;

  return (
    <View
      style={{
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.scrim,
        justifyContent: 'flex-end',
      }}
      accessibilityViewIsModal
    >
      <View
        style={{
          backgroundColor: colors.surface,
          borderTopLeftRadius: radii.xl,
          borderTopRightRadius: radii.xl,
          padding: spacing.xl,
          gap: spacing.lg,
          maxHeight: '85%',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={[typography.title2, { color: colors.text, flex: 1 }]}>{title}</Text>
          <Text
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={[typography.bodyStrong, { color: colors.primaryLight }]}
          >
            Close
          </Text>
        </View>

        {children}

        {footer}
      </View>
    </View>
  );
}
