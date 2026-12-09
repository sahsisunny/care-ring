import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { AccessibilityInfo, Appearance, AppState, Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppThemeId,
  AppThemeConfig,
  ALL_APP_THEMES,
  themeService,
  LiquidGlassCustomConfig,
  DEFAULT_GLASS_CONFIG,
} from './ThemeService';
import { ThemePalette, getThemePalette, applyThemeToColors } from './colors';

const SIMPLE_MODE_STORAGE_KEY = '@carering_simple_mode_v1';

interface ThemeContextType {
  themeId: AppThemeId;
  resolvedThemeId: 'dark' | 'light';
  theme: AppThemeConfig;
  colors: ThemePalette;
  isDark: boolean;
  isGlass: boolean;
  simpleMode: boolean;
  reduceMotion: boolean;
  glassConfig: LiquidGlassCustomConfig;
  setTheme: (themeId: AppThemeId) => Promise<void>;
  setSimpleMode: (enabled: boolean) => Promise<void>;
  updateGlassConfig: (config: Partial<LiquidGlassCustomConfig>) => Promise<void>;
  resetGlassConfig: () => Promise<void>;
}

const getSystemTheme = (rnScheme?: string | null): 'dark' | 'light' => {
  if (rnScheme === 'dark' || rnScheme === 'light') {
    return rnScheme;
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const appScheme = Appearance.getColorScheme();
  if (appScheme === 'dark' || appScheme === 'light') {
    return appScheme;
  }
  return 'light';
};

const initialOs = getSystemTheme();
const defaultTheme = ALL_APP_THEMES[0];
const defaultPalette = getThemePalette(defaultTheme.id);

const ThemeContext = createContext<ThemeContextType>({
  themeId: defaultTheme.id,
  resolvedThemeId: initialOs,
  theme: defaultTheme,
  colors: defaultPalette,
  isDark: initialOs === 'dark',
  isGlass: false,
  simpleMode: false,
  reduceMotion: false,
  glassConfig: DEFAULT_GLASS_CONFIG,
  setTheme: async () => {},
  setSimpleMode: async () => {},
  updateGlassConfig: async () => {},
  resetGlassConfig: async () => {},
});

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const rnColorScheme = useColorScheme();
  const [themeId, setThemeId] = useState<AppThemeId>(themeService.getActiveThemeId());
  const [glassConfig] = useState<LiquidGlassCustomConfig>(DEFAULT_GLASS_CONFIG);
  const [simpleMode, setSimpleModeState] = useState<boolean>(false);
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);

  const [systemScheme, setSystemScheme] = useState<'dark' | 'light'>(() =>
    getSystemTheme(rnColorScheme)
  );

  const resolveCanonical = useCallback(
    (id: AppThemeId, osScheme: 'dark' | 'light'): 'dark' | 'light' => {
      if (id === 'system') return osScheme;
      return id === 'dark' || id === 'dark-glass' ? 'dark' : 'light';
    },
    []
  );

  useEffect(() => {
    setSystemScheme(getSystemTheme(rnColorScheme));
  }, [rnColorScheme]);

  useEffect(() => {
    themeService.init().then(({ themeId: id }) => {
      setThemeId(id);
      const os = getSystemTheme(rnColorScheme);
      applyThemeToColors(resolveCanonical(id, os));
    });

    AsyncStorage.getItem(SIMPLE_MODE_STORAGE_KEY)
      .then((val) => {
        if (val === 'true') setSimpleModeState(true);
      })
      .catch(() => {});

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(Boolean(enabled)))
      .catch(() => {});

    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });

    const unsubscribe = themeService.subscribe((id) => {
      setThemeId(id);
      const os = getSystemTheme(rnColorScheme);
      applyThemeToColors(resolveCanonical(id, os));
    });

    return () => {
      unsubscribe();
      motionSub.remove();
    };
  }, [rnColorScheme, resolveCanonical]);

  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme === 'dark' ? 'dark' : 'light');
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setSystemScheme(getSystemTheme(Appearance.getColorScheme()));
      }
    });

    return () => {
      subscription.remove();
      appStateSub.remove();
    };
  }, []);

  const canonicalThemeId = resolveCanonical(themeId, systemScheme);
  useEffect(() => {
    applyThemeToColors(canonicalThemeId);
  }, [canonicalThemeId]);

  const handleSetTheme = async (newThemeId: AppThemeId) => {
    setThemeId(newThemeId);
    const os = getSystemTheme(rnColorScheme);
    applyThemeToColors(resolveCanonical(newThemeId, os));
    await themeService.setTheme(newThemeId);
  };

  const handleSetSimpleMode = async (enabled: boolean) => {
    setSimpleModeState(enabled);
    try {
      await AsyncStorage.setItem(SIMPLE_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  };

  const currentTheme = ALL_APP_THEMES.find((t) => t.id === themeId) || ALL_APP_THEMES[0];
  const palette = getThemePalette(canonicalThemeId);
  const isDark = canonicalThemeId === 'dark';

  return (
    <ThemeContext.Provider
      value={{
        themeId,
        resolvedThemeId: canonicalThemeId,
        theme: currentTheme,
        colors: palette,
        isDark,
        isGlass: false,
        simpleMode,
        reduceMotion,
        glassConfig,
        setTheme: handleSetTheme,
        setSimpleMode: handleSetSimpleMode,
        updateGlassConfig: async () => {},
        resetGlassConfig: async () => {},
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
