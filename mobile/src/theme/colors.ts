import { Platform, Appearance } from 'react-native';
import { AppThemeId, LiquidGlassCustomConfig, DEFAULT_GLASS_CONFIG } from './ThemeService';

export function getWebGlassCardStyle(_isDark: boolean, _isGlass: boolean = false) {
  return {};
}

export function getWebGlassTileStyle(_isDark: boolean, _isGlass: boolean = false) {
  return {};
}

export function getWebGlassPillStyle(_isDark: boolean, _isGlass: boolean = false) {
  return {};
}

export interface ThemePalette {
  // Primary & Accent (Calm Trust Blue + Warm Teal)
  primary: string;
  primaryDark: string;
  primaryLight: string;
  primarySoft: string;
  primaryBorder: string;
  accent: string;
  accentSoft: string;

  // CareRing Dual Ring Accents
  ringCyan: string;
  ringCoral: string;
  ringPeach: string;
  ringNavy: string;

  // Semantic
  accentCyan: string;
  accentCyanSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  surfaceElevated: string;
  surfaceSubtle: string;
  borderFocus: string;

  // Status & Dynamics
  moving: string;
  movingDark: string;
  movingLight: string;
  stationary: string;
  offline: string;

  // Emergency / SOS (Reserved ONLY for emergencies)
  sos: string;
  sosDark: string;
  sosLight: string;
  sosBorder: string;

  // Driving Report Colors
  speeding: string;
  distracted: string;
  rapidAccel: string;
  hardBraking: string;

  // Battery Levels
  batteryHigh: string;
  batteryMed: string;
  batteryLow: string;
  batteryCharging: string;

  // Neutrals, Surfaces, Cards
  background: string;
  canvas: string;
  card: string;
  cardBorder: string;
  cardInnerBorder: string;
  textMain: string;
  textSecondary: string;
  textMuted: string;
  divider: string;

  // Frosted Glass (used ONLY for map overlays)
  glassSurface: string;
  glassWhite: string;
  glassDark: string;
  glassBorder: string;
  glassGlow: string;
  overlay: string;
  blurTint: 'light' | 'dark' | 'default' | 'prominent';
  blurIntensity: number;

  glassSpecularTop: string;
  glassSpecularBottom: string;
  glassRefractionTint: string;
  glassScrimBg: string;
  glassShimmer: string;

  // Tile & Item tokens
  tileBg: string;
  tileBorder: string;
  tileBgElevated: string;
  tileActiveBorder: string;
  modalCardBg: string;

  // Badges & Accents
  amberBadgeBg: string;
  amberBadgeText: string;
  blueBadgeBg: string;
  blueBadgeText: string;
  inputBg: string;
  inputBorder: string;
  iconBg: string;
  statusBar: 'light' | 'dark';
}

const BASE_PALETTE = {
  primary: '#1D4ED8', // WCAG AA >= 6.7:1 on white
  primaryDark: '#1E40AF',
  primaryLight: '#EFF6FF',
  primarySoft: '#DBEAFE',
  primaryBorder: '#BFDBFE',
  accent: '#0F766E', // Warm Teal, WCAG AA >= 5.4:1 on white
  accentSoft: 'rgba(15, 118, 110, 0.12)',

  ringCyan: '#0D9488',
  ringCoral: '#DC2626',
  ringPeach: '#D97706',
  ringNavy: '#0F172A',

  accentCyan: '#0F766E',
  accentCyanSoft: 'rgba(15, 118, 110, 0.12)',
  success: '#047857', // WCAG AA >= 5.4:1 on white
  successSoft: 'rgba(4, 120, 87, 0.12)',
  warning: '#B45309', // WCAG AA >= 5.0:1 on white
  warningSoft: 'rgba(180, 83, 9, 0.12)',
  danger: '#DC2626',
  dangerSoft: 'rgba(220, 38, 38, 0.12)',

  moving: '#047857',
  movingDark: '#065F46',
  movingLight: '#ECFDF5',
  stationary: '#1D4ED8',
  offline: '#64748B',

  // SOS Red reserved strictly for emergency actions & alerts
  sos: '#DC2626',
  sosDark: '#B91C1C',
  sosLight: '#FEF2F2',
  sosBorder: '#FECACA',

  speeding: '#DC2626',
  distracted: '#0F766E',
  rapidAccel: '#7C3AED',
  hardBraking: '#B45309',

  batteryHigh: '#047857',
  batteryMed: '#B45309',
  batteryLow: '#DC2626',
  batteryCharging: '#0F766E',

  amberBadgeBg: '#FEF3C7',
  amberBadgeText: '#92400E',
  blueBadgeBg: '#DBEAFE',
  blueBadgeText: '#1E3A8A',
};

export function getThemePalette(
  themeId: AppThemeId,
  _glassConfig: LiquidGlassCustomConfig = DEFAULT_GLASS_CONFIG
): ThemePalette {
  let isDark = themeId === 'dark' || themeId === 'dark-glass';
  if (themeId === 'system') {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    } else {
      isDark = Appearance.getColorScheme() === 'dark';
    }
  }

  if (isDark) {
    return {
      ...BASE_PALETTE,
      primary: '#60A5FA', // High contrast on #090D16 & #111827
      primaryDark: '#3B82F6',
      primaryLight: 'rgba(96, 165, 250, 0.16)',
      primarySoft: 'rgba(96, 165, 250, 0.12)',
      primaryBorder: 'rgba(96, 165, 250, 0.35)',
      accent: '#2DD4BF',
      accentSoft: 'rgba(45, 212, 191, 0.14)',

      accentCyan: '#2DD4BF',
      accentCyanSoft: 'rgba(45, 212, 191, 0.14)',
      success: '#34D399',
      successSoft: 'rgba(52, 211, 153, 0.15)',
      warning: '#FBBF24',
      warningSoft: 'rgba(251, 191, 36, 0.15)',
      danger: '#F87171',
      dangerSoft: 'rgba(248, 113, 113, 0.16)',
      surfaceElevated: '#1E293B',
      surfaceSubtle: '#0F172A',
      borderFocus: '#93C5FD',

      moving: '#34D399',
      movingDark: '#10B981',
      movingLight: 'rgba(52, 211, 153, 0.15)',
      stationary: '#60A5FA',
      offline: '#94A3B8',

      sos: '#EF4444',
      sosDark: '#DC2626',
      sosLight: 'rgba(239, 68, 68, 0.16)',
      sosBorder: 'rgba(248, 113, 113, 0.4)',

      background: '#090D16',
      canvas: '#0F172A',
      card: '#111827',
      cardBorder: 'rgba(255, 255, 255, 0.10)',
      cardInnerBorder: 'rgba(255, 255, 255, 0.14)',

      tileBg: '#111827',
      tileBorder: 'rgba(255, 255, 255, 0.10)',
      tileBgElevated: '#1E293B',
      tileActiveBorder: '#60A5FA',
      modalCardBg: '#111827',

      textMain: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8', // >= 6.5:1 on #111827
      divider: 'rgba(255, 255, 255, 0.08)',

      glassSurface: 'rgba(17, 24, 39, 0.82)',
      glassWhite: '#1E293B',
      glassDark: '#090D16',
      glassBorder: 'rgba(255, 255, 255, 0.14)',
      glassGlow: 'transparent',
      overlay: 'rgba(2, 6, 16, 0.78)',
      blurTint: 'dark',
      blurIntensity: 60,

      glassSpecularTop: 'transparent',
      glassSpecularBottom: 'transparent',
      glassRefractionTint: 'transparent',
      glassScrimBg: '#111827',
      glassShimmer: 'transparent',

      inputBg: '#0F172A',
      inputBorder: 'rgba(255, 255, 255, 0.18)',
      iconBg: '#1E293B',
      statusBar: 'light',
    };
  }

  return {
    ...BASE_PALETTE,
    surfaceElevated: '#FFFFFF',
    surfaceSubtle: '#F1F5F9',
    borderFocus: '#1D4ED8',

    background: '#F6F8FB',
    canvas: '#EDF2F7',
    card: '#FFFFFF',
    cardBorder: '#E2E8F0',
    cardInnerBorder: '#CBD5E1',

    tileBg: '#FFFFFF',
    tileBorder: '#E2E8F0',
    tileBgElevated: '#FFFFFF',
    tileActiveBorder: '#1D4ED8',
    modalCardBg: '#FFFFFF',

    textMain: '#0F172A',
    textSecondary: '#334155',
    textMuted: '#475569', // >= 7.5:1 on #FFFFFF (WCAG AA/AAA)
    divider: '#E2E8F0',

    glassSurface: 'rgba(255, 255, 255, 0.85)',
    glassWhite: '#FFFFFF',
    glassDark: '#0F172A',
    glassBorder: 'rgba(15, 23, 42, 0.08)',
    glassGlow: 'transparent',
    overlay: 'rgba(15, 23, 42, 0.52)',
    blurTint: 'light',
    blurIntensity: 60,

    glassSpecularTop: 'transparent',
    glassSpecularBottom: 'transparent',
    glassRefractionTint: 'transparent',
    glassScrimBg: '#FFFFFF',
    glassShimmer: 'transparent',

    inputBg: '#F8FAFC',
    inputBorder: '#CBD5E1',
    iconBg: '#EFF6FF',
    statusBar: 'dark',
  };
}

export const Colors: ThemePalette = {
  ...getThemePalette('light', DEFAULT_GLASS_CONFIG),
};

export function applyThemeToColors(
  themeId: AppThemeId,
  glassConfig: LiquidGlassCustomConfig = DEFAULT_GLASS_CONFIG
): void {
  const newPalette = getThemePalette(themeId, glassConfig);
  Object.assign(Colors, newPalette);
}

const AVATAR_COLORS = [
  '#1D4ED8',
  '#0F766E',
  '#6D28D9',
  '#B45309',
  '#BE185D',
  '#047857',
  '#4338CA',
  '#0369A1',
];

export function getAvatarColor(name: string): string {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_COLORS.length;
  return AVATAR_COLORS[index];
}

export * from './layout';
