import React from 'react';
import {
  TouchableOpacity,
  View,
  Text,
  StyleSheet,
  ViewStyle,
  Platform,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Shadows } from '../theme/layout';
import { hapticService } from '../services/HapticService';
import { Icon, IconName } from './Icon';

export interface IconButtonProps {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  size?: number;
  iconSize?: number;
  color?: string;
  frosted?: boolean;
  badgeCount?: number;
  active?: boolean;
  style?: ViewStyle;
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  size = MIN_TOUCH_TARGET,
  iconSize = 20,
  color,
  frosted = false,
  badgeCount,
  active = false,
  style,
}) => {
  const { colors, isDark } = useTheme();
  const hitSize = Math.max(size, MIN_TOUCH_TARGET);
  const iconColor = active ? colors.primary : color ?? colors.textMain;

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      onPress={() => {
        hapticService.light();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={[
        styles.button,
        {
          width: hitSize,
          height: hitSize,
          borderRadius: BorderRadius.full,
          backgroundColor: frosted
            ? colors.glassSurface
            : active
            ? colors.primaryLight
            : colors.card,
          borderColor: active
            ? colors.primaryBorder
            : frosted
            ? colors.glassBorder
            : colors.cardBorder,
        },
        Shadows.floating,
        style,
      ]}
    >
      {frosted && Platform.OS !== 'web' ? (
        <BlurView
          intensity={colors.blurIntensity}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <Icon name={icon} size={iconSize} color={iconColor} />
      {badgeCount && badgeCount > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.sos }]}>
          <Text maxFontSizeMultiplier={1.4} style={styles.badgeText}>
            {badgeCount > 99 ? '99+' : badgeCount}
          </Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});

