import { Platform, Appearance } from 'react-native';
import { AppThemeId, LiquidGlassCustomConfig, DEFAULT_GLASS_CONFIG } from './ThemeService';

/**
 * Web helper functions - Flat UI has zero blur or glass filters
 */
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
  // CareRing Signature Brand Palette
  primary: string;
  primaryDark: string;
  primaryLight: string;
  primarySoft: string;
  primaryBorder: string;

  // CareRing Dual Ring Accents
  ringCyan: string;
  ringCoral: string;
  ringPeach: string;
  ringNavy: string;

  // Modern Enterprise Semantic Accents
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

  // Emergency / SOS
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

  // Core Glass tokens (retained as solid Flat UI surfaces for compatibility)
  glassSurface: string;
  glassWhite: string;
  glassDark: string;
  glassBorder: string;
  glassGlow: string;
  overlay: string;
  blurTint: 'light' | 'dark' | 'default' | 'prominent';
  blurIntensity: number;

  // Physical Rendering tokens (solid flat fallbacks)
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
  primary: '#2563EB',
  primaryDark: '#1D4ED8',
  primaryLight: '#EFF6FF',
  primarySoft: '#DBEAFE',
  primaryBorder: '#BFDBFE',

  ringCyan: '#06B6D4',
  ringCoral: '#F43F5E',
  ringPeach: '#FB923C',
  ringNavy: '#070B14',

  accentCyan: '#06B6D4',
  accentCyanSoft: 'rgba(6, 182, 212, 0.12)',
  success: '#10B981',
  successSoft: 'rgba(16, 185, 129, 0.12)',
  warning: '#F59E0B',
  warningSoft: 'rgba(245, 158, 11, 0.12)',
  danger: '#E11D48',
  dangerSoft: 'rgba(225, 29, 72, 0.12)',

  moving: '#10B981',
  movingDark: '#059669',
  movingLight: '#ECFDF5',
  stationary: '#2563EB',
  offline: '#94A3B8',

  sos: '#E11D48',
  sosDark: '#BE123C',
  sosLight: '#FFF1F2',
  sosBorder: '#FECDD3',

  speeding: '#F43F5E',
  distracted: '#06B6D4',
  rapidAccel: '#A855F7',
  hardBraking: '#F59E0B',

  batteryHigh: '#10B981',
  batteryMed: '#F59E0B',
  batteryLow: '#E11D48',
  batteryCharging: '#06B6D4',

  amberBadgeBg: '#FEF3C7',
  amberBadgeText: '#B45309',
  blueBadgeBg: '#DBEAFE',
  blueBadgeText: '#1E40AF',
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

  // ──────────────────────────────────────────────────────────────────────
  // DARK MODE ENTERPRISE OBSIDIAN (Deep midnight surfaces, crisp borders)
  // ──────────────────────────────────────────────────────────────────────
  if (isDark) {
    return {
      ...BASE_PALETTE,
      primary: '#3B82F6',
      primaryDark: '#2563EB',
      primaryLight: 'rgba(59, 130, 246, 0.16)',
      primarySoft: 'rgba(59, 130, 246, 0.12)',
      primaryBorder: 'rgba(59, 130, 246, 0.35)',

      accentCyan: '#22D3EE',
      accentCyanSoft: 'rgba(34, 211, 238, 0.14)',
      success: '#10B981',
      successSoft: 'rgba(16, 185, 129, 0.15)',
      warning: '#FBBF24',
      warningSoft: 'rgba(251, 191, 36, 0.15)',
      danger: '#FB7185',
      dangerSoft: 'rgba(251, 113, 133, 0.16)',
      surfaceElevated: '#162033',
      surfaceSubtle: '#0B101E',
      borderFocus: '#60A5FA',

      // Canvas & Surfaces
      background: '#060913',
      canvas: '#0A0F1D',
      card: '#0F172A',
      cardBorder: 'rgba(255, 255, 255, 0.085)',
      cardInnerBorder: 'rgba(255, 255, 255, 0.12)',

      // Tiles & Lists
      tileBg: '#0F172A',
      tileBorder: 'rgba(255, 255, 255, 0.085)',
      tileBgElevated: '#162033',
      tileActiveBorder: '#3B82F6',
      modalCardBg: '#0F172A',

      // Typography
      textMain: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      divider: 'rgba(255, 255, 255, 0.075)',

      // Flat surfaces
      glassSurface: '#131C31',
      glassWhite: '#1E293B',
      glassDark: '#060913',
      glassBorder: 'rgba(255, 255, 255, 0.1)',
      glassGlow: 'transparent',
      overlay: 'rgba(2, 6, 16, 0.78)',
      blurTint: 'dark',
      blurIntensity: 0,

      glassSpecularTop: 'transparent',
      glassSpecularBottom: 'transparent',
      glassRefractionTint: 'transparent',
      glassScrimBg: '#0F172A',
      glassShimmer: 'transparent',

      inputBg: '#0A0F1D',
      inputBorder: 'rgba(255, 255, 255, 0.14)',
      iconBg: '#162033',
      statusBar: 'light',
    };
  }

  // ──────────────────────────────────────────────────────────────────────
  // LIGHT MODE ENTERPRISE PEARL (Crisp clean surfaces, subtle elevation)
  // ──────────────────────────────────────────────────────────────────────
  return {
    ...BASE_PALETTE,
    primary: '#2563EB',
    primaryDark: '#1D4ED8',
    primaryLight: '#EFF6FF',
    primarySoft: '#DBEAFE',
    primaryBorder: '#BFDBFE',

    surfaceElevated: '#FFFFFF',
    surfaceSubtle: '#F1F5F9',
    borderFocus: '#2563EB',

    // Canvas & Surfaces
    background: '#F4F6FA',
    canvas: '#EAEFF7',
    card: '#FFFFFF',
    cardBorder: '#E5E9F2',
    cardInnerBorder: '#D8E0EE',

    // Tiles & Lists
    tileBg: '#FFFFFF',
    tileBorder: '#E5E9F2',
    tileBgElevated: '#FFFFFF',
    tileActiveBorder: '#2563EB',
    modalCardBg: '#FFFFFF',

    // Typography
    textMain: '#0B1220',
    textSecondary: '#334155',
    textMuted: '#64748B',
    divider: '#EDF1F7',

    // Flat surfaces
    glassSurface: '#FFFFFF',
    glassWhite: '#FFFFFF',
    glassDark: '#0B1220',
    glassBorder: '#E2E8F0',
    glassGlow: 'transparent',
    overlay: 'rgba(11, 18, 32, 0.52)',
    blurTint: 'default',
    blurIntensity: 0,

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

// Mutable Colors object for backward compatibility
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

// Initial Avatar Deterministic Vibrant Colors
const AVATAR_COLORS = [
  '#7C3AED',
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#E11D48',
  '#059669',
  '#4F46E5',
  '#DB2777',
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

// Re-export design architecture tokens for application-wide unified layout
export * from './layout';


