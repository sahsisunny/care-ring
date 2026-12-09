import React from 'react';
import { TouchableOpacity, View, Text, StyleSheet, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Shadows, Spacing } from '../theme/layout';
import { hapticService } from '../services/HapticService';
import { Avatar, AvatarStatusTone } from './Avatar';
import { Icon, IconName } from './Icon';

export interface MemberChipProps {
  name: string;
  avatarUrl?: string | null;
  statusLabel: string;
  statusTone: AvatarStatusTone;
  selected?: boolean;
  frosted?: boolean;
  onPress: () => void;
}

const TONE_ICON: Record<AvatarStatusTone, IconName> = {
  moving: 'navigation',
  stationary: 'map-pin',
  ghost: 'eye-off',
  offline: 'wifi-off',
};

export const MemberChip: React.FC<MemberChipProps> = React.memo(({
  name,
  avatarUrl,
  statusLabel,
  statusTone,
  selected = false,
  frosted = true,
  onPress,
}) => {
  const { colors, isDark, simpleMode } = useTheme();
  const toneColor =
    statusTone === 'moving'
      ? colors.moving
      : statusTone === 'ghost'
      ? colors.accent
      : statusTone === 'offline'
      ? colors.offline
      : colors.primary;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => {
        hapticService.light();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${statusLabel}`}
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          minHeight: MIN_TOUCH_TARGET,
          backgroundColor: selected
            ? colors.primaryLight
            : frosted
            ? colors.glassSurface
            : colors.card,
          borderColor: selected ? colors.primary : frosted ? colors.glassBorder : colors.cardBorder,
        },
        Shadows.floating,
      ]}
    >
      {frosted && !selected && Platform.OS !== 'web' ? (
        <BlurView
          intensity={colors.blurIntensity}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      <Avatar
        name={name}
        avatarUrl={avatarUrl}
        size={simpleMode ? 36 : 32}
        statusTone={statusTone}
      />

      <View style={styles.textCol}>
        <Text
          maxFontSizeMultiplier={1.6}
          numberOfLines={1}
          style={[styles.name, { color: colors.textMain, fontSize: simpleMode ? 15 : 13 }]}
        >
          {name}
        </Text>
        <View style={styles.statusRow}>
          <Icon name={TONE_ICON[statusTone]} size={11} color={toneColor} />
          <Text
            maxFontSizeMultiplier={1.5}
            numberOfLines={1}
            style={[styles.status, { color: colors.textMuted }]}
          >
            {statusLabel}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    gap: Spacing.sm,
    overflow: 'hidden',
    maxWidth: 190,
  },
  textCol: {
    flexShrink: 1,
  },
  name: {
    fontWeight: '700',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  status: {
    fontSize: 11,
    fontWeight: '600',
  },
});

