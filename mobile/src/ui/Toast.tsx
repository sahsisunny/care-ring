import React, { useEffect, useRef } from 'react';
import { Animated, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Shadows, Spacing } from '../theme/layout';
import { Icon, IconName } from './Icon';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastProps {
  visible: boolean;
  message: string;
  tone?: ToastTone;
  onDismiss?: () => void;
  durationMs?: number;
}

const TONE_ICONS: Record<ToastTone, IconName> = {
  info: 'info',
  success: 'check-circle',
  warning: 'alert-triangle',
  danger: 'alert-circle',
};

export const Toast: React.FC<ToastProps> = ({
  visible,
  message,
  tone = 'info',
  onDismiss,
  durationMs = 3200,
}) => {
  const { colors, reduceMotion } = useTheme();
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      opacity.setValue(0);
      return;
    }

    if (reduceMotion) {
      opacity.setValue(1);
    } else {
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    }

    if (durationMs > 0 && onDismiss) {
      const timer = setTimeout(onDismiss, durationMs);
      return () => clearTimeout(timer);
    }
  }, [visible, durationMs, onDismiss, opacity, reduceMotion]);

  if (!visible) return null;

  const toneColor =
    tone === 'success'
      ? colors.success
      : tone === 'warning'
      ? colors.warning
      : tone === 'danger'
      ? colors.danger
      : colors.primary;

  return (
    <Animated.View
      style={[
        styles.toast,
        {
          opacity,
          backgroundColor: colors.card,
          borderColor: toneColor,
        },
        Shadows.floating,
      ]}
      accessibilityLiveRegion="polite"
    >
      <Icon name={TONE_ICONS[tone]} size={18} color={toneColor} />
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.text, { color: colors.textMain }]}
      >
        {message}
      </Text>
      {onDismiss ? (
        <TouchableOpacity
          onPress={onDismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Icon name="x" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    marginHorizontal: Spacing.base,
  },
  text: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
});

