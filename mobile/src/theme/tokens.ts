/**
 * The design tokens.
 *
 * The palette is built around a violet accent on a deep, slightly purple
 * canvas. Both themes carry the same semantic meanings so that a component
 * never has to know which theme is active.
 */

export interface ColorTokens {
  /** The page background. */
  background: string;
  /** A slightly raised background used behind modals and sheets. */
  backgroundElevated: string;
  /** The default card surface. */
  surface: string;
  /** A card that sits on top of another card. */
  surfaceElevated: string;
  /** A muted surface used for inputs and inactive rows. */
  surfaceMuted: string;
  /** The primary accent. */
  primary: string;
  /** The lighter end of the primary gradient. */
  primaryLight: string;
  /** The darker end of the primary gradient. */
  primaryDark: string;
  /** A soft accent used for highlights. */
  accent: string;
  /** Text on a primary-coloured surface. */
  onPrimary: string;
  /** The main text colour. */
  text: string;
  /** Secondary text, such as supporting copy. */
  textSecondary: string;
  /** Tertiary text, such as timestamps. */
  textTertiary: string;
  /** Hairline borders. */
  border: string;
  /** A stronger border, used for focused inputs. */
  borderStrong: string;
  /** Success state. */
  success: string;
  /** Success surface. */
  successSurface: string;
  /** Error state. */
  danger: string;
  /** Error surface. */
  dangerSurface: string;
  /** Warning state. */
  warning: string;
  /** Warning surface. */
  warningSurface: string;
  /** Informational state. */
  info: string;
  /** Informational surface. */
  infoSurface: string;
  /** The scrim behind a modal. */
  scrim: string;
  /** The shadow colour. */
  shadow: string;
}

export const darkColors: ColorTokens = {
  background: '#0A0910',
  backgroundElevated: '#100E18',
  surface: '#151320',
  surfaceElevated: '#1C1929',
  surfaceMuted: '#221E31',
  primary: '#8B5CF6',
  primaryLight: '#A78BFA',
  primaryDark: '#6D28D9',
  accent: '#C4B5FD',
  onPrimary: '#FFFFFF',
  text: '#FFFFFF',
  textSecondary: '#A7A0B8',
  textTertiary: '#6F6983',
  border: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  success: '#22C55E',
  successSurface: 'rgba(34, 197, 94, 0.14)',
  danger: '#EF4444',
  dangerSurface: 'rgba(239, 68, 68, 0.14)',
  warning: '#F59E0B',
  warningSurface: 'rgba(245, 158, 11, 0.14)',
  info: '#60A5FA',
  infoSurface: 'rgba(96, 165, 250, 0.14)',
  scrim: 'rgba(3, 2, 6, 0.72)',
  shadow: '#000000',
};

export const lightColors: ColorTokens = {
  background: '#F6F5FA',
  backgroundElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#F0EEF7',
  primary: '#7C3AED',
  primaryLight: '#8B5CF6',
  primaryDark: '#6D28D9',
  accent: '#6D28D9',
  onPrimary: '#FFFFFF',
  text: '#141220',
  textSecondary: '#5F5975',
  textTertiary: '#8B85A0',
  border: '#E6E3F0',
  borderStrong: '#CFC9E0',
  success: '#16A34A',
  successSurface: 'rgba(22, 163, 74, 0.10)',
  danger: '#DC2626',
  dangerSurface: 'rgba(220, 38, 38, 0.10)',
  warning: '#B45309',
  warningSurface: 'rgba(180, 83, 9, 0.10)',
  info: '#2563EB',
  infoSurface: 'rgba(37, 99, 235, 0.10)',
  scrim: 'rgba(20, 18, 32, 0.45)',
  shadow: '#2A2440',
};

/** The spacing scale, in points. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 40,
  giant: 48,
} as const;

/** The corner radius scale, in points. */
export const radii = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

/** The type scale. */
export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700' },
  title1: { fontSize: 26, lineHeight: 32, fontWeight: '700' },
  title2: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  title3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  captionStrong: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
} as const;

/** The elevation scale. */
export const shadows = {
  none: {},
  card: {
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  raised: {
    shadowColor: '#000000',
    shadowOpacity: 0.26,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  glow: {
    shadowColor: '#7C3AED',
    shadowOpacity: 0.45,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
} as const;

/** The gradient used for primary actions. */
export const primaryGradient = ['#A78BFA', '#7C3AED', '#5B21B6'] as const;
