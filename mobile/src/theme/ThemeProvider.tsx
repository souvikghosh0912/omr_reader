import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import {
  darkColors,
  lightColors,
  radii,
  shadows,
  spacing,
  typography,
  type ColorTokens,
} from './tokens';

export type ThemeName = 'light' | 'dark';

export interface Theme {
  name: ThemeName;
  colors: ColorTokens;
  spacing: typeof spacing;
  radii: typeof radii;
  typography: typeof typography;
  shadows: typeof shadows;
  isDark: boolean;
}

const buildTheme = (name: ThemeName): Theme => ({
  name,
  colors: name === 'dark' ? darkColors : lightColors,
  spacing,
  radii,
  typography,
  shadows,
  isDark: name === 'dark',
});

export const ThemeContext = createContext<Theme>(buildTheme('dark'));

/**
 * Provides the active theme.
 *
 * `preference` follows the user's choice: an explicit light or dark theme,
 * or the system setting.
 */
export function ThemeProvider({
  preference,
  children,
}: {
  preference: 'light' | 'dark' | 'system';
  children: React.ReactNode;
}): React.JSX.Element {
  const systemScheme = useColorScheme();

  const theme = useMemo(() => {
    const resolved =
      preference === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : preference;
    return buildTheme(resolved);
  }, [preference, systemScheme]);

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** Reads the active theme. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * Builds a stylesheet from the theme.
 *
 * The factory receives the theme and returns the style object, so every
 * screen derives its styles from the active tokens.
 */
export function createStyles<T extends Record<string, unknown>>(
  factory: (theme: Theme) => T,
): (theme: Theme) => T {
  return factory;
}
