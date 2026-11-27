import React from 'react';
import { Platform, StyleSheet, Text, View, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeProvider';

/**
 * The bottom tab bar.
 *
 * The tabs are the three places a user moves between most often: the
 * dashboard, the answer-sheet library and the scan history.
 */
export default function TabLayout(): React.JSX.Element {
  const { colors, spacing, typography, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primaryLight,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: {
          backgroundColor: colors.backgroundElevated,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 58 + insets.bottom,
          paddingTop: spacing.sm,
          paddingBottom: insets.bottom + spacing.sm,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginTop: 2,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => <TabIcon glyph="⌂" color={color} />,
        }}
      />
      <Tabs.Screen
        name="answers"
        options={{
          title: 'Answers',
          tabBarIcon: ({ color }) => <TabIcon glyph="▤" color={color} />,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ color }) => <TabIcon glyph="◷" color={color} />,
        }}
      />
    </Tabs>
  );
}

/**
 * A simple glyph used as a tab icon.
 *
 * Keeping the icon set text-based avoids pulling in an icon font for three
 * symbols, and it stays crisp at every density.
 */
function TabIcon({ glyph, color }: { glyph: string; color: ColorValue }): React.JSX.Element {
  const { typography } = useTheme();

  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Text
        style={{
          color,
          fontSize: 20,
          lineHeight: 24,
          fontWeight: Platform.OS === 'ios' ? '500' : '600',
        }}
      >
        {glyph}
      </Text>
    </View>
  );
}
