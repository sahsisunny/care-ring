import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Spacing } from '../theme/layout';
import { Icon, IconName } from './Icon';

export type BannerTone = 'info' | 'warning' | 'danger' | 'success';

export interface BannerProps {
  message: string;
  tone?: BannerTone;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

const DEFAULT_ICONS: Record<BannerTone, IconName> = {
  info: 'info',
  warning: 'wifi-off',
  danger: 'alert-triangle',
  success: 'check-circle',
};

export const Banner: React.FC<BannerProps> = ({
  message,
  tone = 'info',
  icon,
  actionLabel,
  onAction,
  style,
}) => {
  const { colors, simpleMode } = useTheme();

  const palette =
    tone === 'warning'
      ? { bg: colors.warningSoft, fg: colors.warning }
      : tone === 'danger'
      ? { bg: colors.dangerSoft, fg: colors.danger }
      : tone === 'success'
      ? { bg: colors.successSoft, fg: colors.success }
      : { bg: colors.primaryLight, fg: colors.primary };

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: palette.bg, borderColor: palette.fg },
        style,
      ]}
      accessibilityRole="alert"
    >
      <Icon name={icon || DEFAULT_ICONS[tone]} size={18} color={palette.fg} />
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.text, { color: colors.textMain, fontSize: simpleMode ? 15 : 13 }]}
      >
        {message}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={styles.actionBtn}
        >
          <Text maxFontSizeMultiplier={1.8} style={[styles.actionText, { color: palette.fg }]}>
            {actionLabel}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    fontWeight: '600',
    lineHeight: 18,
  },
  actionBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  actionText: {
    fontWeight: '700',
    fontSize: 13,
  },
});

