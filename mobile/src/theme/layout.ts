import { StyleSheet, Platform, StatusBar } from 'react-native';
import { ThemePalette } from './colors';

/**
 * CareRing Design System — Spacing, Radii, Typography & Accessibility Metrics
 * 4/8dp grid, 48dp minimum touch targets, OS font scaling up to 200% supported.
 */

export const Spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  card: 16,
  base: 16,
  screen: 16,
  headerHorizontal: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const BorderRadius = {
  none: 0,
  xs: 8,
  sm: 12,
  pill: 12,
  badge: 12,
  tile: 16,
  button: 16,
  input: 12,
  card: 16,
  cardLarge: 24,
  modal: 24,
  sheet: 24,
  full: 9999,
} as const;

export const MIN_TOUCH_TARGET = 48;

export const Layout = {
  screenPadding: Spacing.screen,
  headerPaddingHorizontal: Spacing.headerHorizontal,
  headerPaddingBottom: Spacing.md,
  subViewPaddingVertical: Spacing.xs,
  scrollBottomPadding: 112,

  cardPadding: Spacing.base,
  cardGap: Spacing.md,
  cardBorderRadius: BorderRadius.card,
  cardLargeBorderRadius: BorderRadius.cardLarge,
  cardBorderWidth: 1,
  sheetBorderRadius: BorderRadius.sheet,

  iconCircleSize: 40,
  iconCircleBorderRadius: BorderRadius.sm,
  heroIconCircleSize: 56,
  heroIconCircleBorderRadius: BorderRadius.tile,
  buttonHeight: MIN_TOUCH_TARGET,
  buttonHeightLarge: 56,
  buttonBorderRadius: BorderRadius.button,
  buttonPaddingVertical: 12,
  inputHeight: MIN_TOUCH_TARGET,
  inputBorderRadius: BorderRadius.input,
  pillPaddingHorizontal: Spacing.md,
  pillPaddingVertical: 8,
  pillBorderRadius: BorderRadius.pill,
  badgeBorderRadius: BorderRadius.xs,
  minTouchTarget: MIN_TOUCH_TARGET,
} as const;

export const Shadows = {
  card: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
    },
    android: {
      elevation: 2,
    },
    default: {},
  }),
  floating: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 18,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
} as const;

export const Typography = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800' as const,
    letterSpacing: -0.5,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600' as const,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
  },
  bodyStrong: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600' as const,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500' as const,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700' as const,
    letterSpacing: 0.4,
  },

  // Backward-compatible aliases
  screenTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800' as const,
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  subViewTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800' as const,
    letterSpacing: -0.2,
  },
  subViewDesc: {
    fontSize: 14,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 20,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700' as const,
    letterSpacing: 0.6,
    marginTop: 16,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  cardTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700' as const,
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700' as const,
    letterSpacing: 0.3,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700' as const,
  },
} as const;

export function getHeaderPaddingTop(insetTop: number = 0): number {
  const statusBarHeight =
    Platform.OS === 'android'
      ? Math.max(insetTop, StatusBar.currentHeight || 32)
      : Math.max(insetTop, 44);
  return statusBarHeight + 8;
}

export function createSharedLayoutStyles(colors: ThemePalette, _isDark: boolean) {
  return StyleSheet.create({
    screenContainer: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: Layout.screenPadding,
    },
    subViewContainer: {
      paddingVertical: Layout.subViewPaddingVertical,
    },
    subViewTitle: {
      ...Typography.subViewTitle,
      color: colors.textMain,
    },
    subViewDesc: {
      ...Typography.subViewDesc,
      color: colors.textSecondary,
    },
    sectionHeader: {
      ...Typography.sectionHeader,
      color: colors.textMuted,
    },
    card: {
      backgroundColor: colors.tileBg,
      borderColor: colors.tileBorder,
      borderWidth: Layout.cardBorderWidth,
      borderRadius: Layout.cardBorderRadius,
      padding: Layout.cardPadding,
      marginBottom: Spacing.base,
    },
    primaryButton: {
      backgroundColor: colors.primary,
      borderRadius: Layout.buttonBorderRadius,
      minHeight: MIN_TOUCH_TARGET,
      paddingVertical: Layout.buttonPaddingVertical,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonText: {
      ...Typography.buttonText,
      color: '#FFFFFF',
    },
  });
}
