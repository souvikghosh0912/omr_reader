import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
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
 * An error message with a retry action.
 */
export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  style,
}: {
  title?: string;
  message?: string;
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
  action,
  style,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  message: string;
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
