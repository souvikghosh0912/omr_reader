import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Paints a vertical gradient behind its children.
 *
 * The gradient is drawn with SVG so that it can be used as the background of
 * any shape without an extra native dependency.
 */
export function GradientBackground({
  colors,
  style,
  children,
}: {
  colors: readonly string[];
  style?: ViewStyle | ViewStyle[];
  children?: React.ReactNode;
}): React.JSX.Element {
  const { radii } = useTheme();
  const id = React.useId();

  const height = 220;
  const stops = colors.map((color, index) => (
    <Stop
      key={`${id}-${index}`}
      offset={colors.length === 1 ? '0%' : `${(index / (colors.length - 1)) * 100}%`}
      stopColor={color}
      stopOpacity="1"
    />
  ));

  return (
    <View style={style}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            {stops}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}

/**
 * A horizontal gradient, used for the header artwork.
 */
export function HorizontalGradient({
  colors,
  height = 180,
  style,
  children,
}: {
  colors: readonly string[];
  height?: number;
  style?: ViewStyle | ViewStyle[];
  children?: React.ReactNode;
}): React.JSX.Element {
  const id = React.useId();

  const stops = colors.map((color, index) => (
    <Stop
      key={`${id}-${index}`}
      offset={colors.length === 1 ? '0%' : `${(index / (colors.length - 1)) * 100}%`}
      stopColor={color}
      stopOpacity="1"
    />
  ));

  return (
    <View style={style}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            {stops}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}

/** A short horizontal rule. */
export function Divider({ style }: { style?: ViewStyle }): React.JSX.Element {
  const { colors, spacing } = useTheme();
  return (
    <View
      style={[
        { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.md },
        style,
      ]}
    />
  );
}

/** A section title with an optional action on the right. */
export function SectionHeader({
  title,
  action,
  style,
}: {
  title: string;
  action?: React.ReactNode;
  style?: ViewStyle;
}): React.JSX.Element {
  const { colors, typography, spacing } = useTheme();

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: spacing.md,
        },
        style,
      ]}
    >
      <Text style={[typography.title3, { color: colors.text }]}>{title}</Text>
      {action}
    </View>
  );
}
