import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A raised surface that groups related content.
 */
export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
  testID,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}): React.JSX.Element {
  const { colors, radii, spacing, shadows } = useTheme();

  const content = (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderRadius: radii.lg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          padding: spacing.lg,
        },
        shadows.card,
        style,
      ]}
    >
      {children}
    </View>
  );

  if (!onPress) return <View testID={testID}>{content}</View>;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
    >
      {content}
    </Pressable>
  );
}

/**
 * A card with a title row and optional trailing content.
 */
export function CardHeader({
  title,
  subtitle,
  trailing,
  leading,
}: {
  title: string;
  subtitle?: string | null;
  trailing?: React.ReactNode;
  leading?: React.ReactNode;
}): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        marginBottom: spacing.md,
      }}
    >
      {leading}
      <View style={{ flex: 1 }}>
        <Text style={[typography.title3, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

/**
 * A labelled row inside a card.
 */
export function DetailRow({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: React.ReactNode;
  valueColor?: string;
}): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.sm,
        gap: spacing.lg,
      }}
    >
      <Text style={[typography.body, { color: colors.textSecondary, flexShrink: 1 }]}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? (
        <Text
          style={[
            typography.bodyStrong,
            { color: valueColor ?? colors.text, textAlign: 'right' },
          ]}
        >
          {value}
        </Text>
      ) : (
        value
      )}
    </View>
  );
}

/**
 * A large number with a label, used in the statistics row.
 */
export function StatTile({
  value,
  label,
  tone,
  style,
}: {
  value: string | number;
  label: string;
  tone?: 'success' | 'danger' | 'warning' | 'neutral' | 'primary';
  style?: StyleProp<ViewStyle>;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const toneColor = {
    success: colors.success,
    danger: colors.danger,
    warning: colors.warning,
    neutral: colors.text,
    primary: colors.primaryLight,
  }[tone ?? 'neutral'];

  return (
    <View
      style={[
        {
          flex: 1,
          backgroundColor: colors.surface,
          borderRadius: radii.md,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          paddingVertical: spacing.lg,
          paddingHorizontal: spacing.md,
          alignItems: 'center',
          gap: spacing.xs,
        },
        style,
      ]}
    >
      <Text style={[typography.title1, { color: toneColor }]}>{value}</Text>
      <Text style={[typography.caption, { color: colors.textTertiary }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
