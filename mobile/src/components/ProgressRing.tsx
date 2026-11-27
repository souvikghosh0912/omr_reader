import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * The accuracy ring shown on the results screen.
 */
export function ProgressRing({
  percentage,
  size = 180,
  strokeWidth = 14,
  label,
  caption,
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  caption?: string;
}): React.JSX.Element {
  const { colors, typography } = useTheme();

  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  const id = React.useId();

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={colors.primaryLight} />
            <Stop offset="100%" stopColor={colors.primaryDark} />
          </LinearGradient>
        </Defs>

        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.surfaceMuted}
          strokeWidth={strokeWidth}
          fill="none"
        />

        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={`url(#${id})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${dash} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>

      <View style={{ alignItems: 'center' }}>
        <Text style={[typography.display, { color: colors.text }]}>
          {label ?? `${Math.round(clamped)}%`}
        </Text>
        {caption ? (
          <Text style={[typography.caption, { color: colors.textTertiary }]}>{caption}</Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * A horizontal progress bar.
 */
export function ProgressBar({
  percentage,
  height = 8,
  tone,
}: {
  percentage: number;
  height?: number;
  tone?: string;
}): React.JSX.Element {
  const { colors, radii } = useTheme();

  const clamped = Math.max(0, Math.min(100, percentage));

  return (
    <View
      style={{
        height,
        borderRadius: radii.pill,
        backgroundColor: colors.surfaceMuted,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          width: `${clamped}%`,
          height: '100%',
          borderRadius: radii.pill,
          backgroundColor: tone ?? colors.primary,
        }}
      />
    </View>
  );
}
