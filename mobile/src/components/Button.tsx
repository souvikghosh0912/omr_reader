import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
  testID?: string;
}

/**
 * The primary action control.
 *
 * The filled variant paints a violet gradient; the other variants use a
 * tinted surface so that the hierarchy stays clear.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  fullWidth = false,
  style,
  accessibilityHint,
  testID,
}: ButtonProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const height = size === 'sm' ? 38 : size === 'lg' ? 56 : 48;
  const paddingHorizontal = size === 'sm' ? spacing.lg : spacing.xl;

  const background: ViewStyle =
    variant === 'primary'
      ? { backgroundColor: colors.primary }
      : variant === 'danger'
        ? { backgroundColor: colors.danger }
        : variant === 'secondary'
          ? { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border }
          : variant === 'outline'
            ? { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary }
            : { backgroundColor: 'transparent' };

  const textColor =
    variant === 'primary' || variant === 'danger'
      ? colors.onPrimary
      : variant === 'outline'
        ? colors.primary
        : variant === 'ghost'
          ? colors.textSecondary
          : colors.text;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        {
          height,
          paddingHorizontal,
          borderRadius: radii.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          opacity: disabled ? 0.45 : pressed ? 0.82 : 1,
          transform: [{ scale: pressed && !disabled ? 0.985 : 1 }],
        },
        background,
        fullWidth ? { alignSelf: 'stretch' } : null,
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={textColor} /> : icon}
      <Text style={[typography.bodyStrong, { color: textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A compact, tappable option used for filters and multi-select controls.
 */
export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  style,
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? 'rgba(139, 92, 246, 0.16)' : colors.surface,
          opacity: pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {icon}
      <Text
        style={[
          typography.captionStrong,
          { color: selected ? colors.primaryLight : colors.textSecondary },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A small status pill.
 */
export function Badge({
  label,
  tone = 'neutral',
  style,
  testID,
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'primary';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const toneColor = {
    neutral: colors.textSecondary,
    success: colors.success,
    danger: colors.danger,
    warning: colors.warning,
    info: colors.info,
    primary: colors.primaryLight,
  }[tone];

  const toneSurface = {
    neutral: colors.surfaceMuted,
    success: colors.successSurface,
    danger: colors.dangerSurface,
    warning: colors.warningSurface,
    info: colors.infoSurface,
    primary: 'rgba(139, 92, 246, 0.16)',
  }[tone];

  return (
    <View
      testID={testID}
      style={[
        {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.sm,
          backgroundColor: toneSurface,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      <Text style={[typography.micro, { color: toneColor }]}>{label.toUpperCase()}</Text>
    </View>
  );
}
