import React, { useRef, useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Platform,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Shadows, Spacing } from '../theme/layout';
import { Icon } from './Icon';
import { hapticService } from '../services/HapticService';
import { useTranslation } from '../i18n';

export interface SOSHoldButtonProps {
  onTriggered: () => void;
  holdDurationMs?: number;
}

export const SOSHoldButton: React.FC<SOSHoldButtonProps> = ({
  onTriggered,
  holdDurationMs = 2800,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();

  const [holding, setHolding] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(3);
  const progress = useRef(new Animated.Value(0)).current;
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const triggeredRef = useRef(false);

  const cancelHold = () => {
    setHolding(false);
    setSecondsLeft(3);
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    progress.stopAnimation();
    progress.setValue(0);
  };

  useEffect(() => {
    return () => cancelHold();
  }, []);

  const startHold = () => {
    triggeredRef.current = false;
    setHolding(true);
    setSecondsLeft(Math.ceil(holdDurationMs / 1000));
    hapticService.medium();

    const start = Date.now();
    countdownTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - start;
      const rem = Math.max(1, Math.ceil((holdDurationMs - elapsed) / 1000));
      setSecondsLeft(rem);
    }, 250);

    Animated.timing(progress, {
      toValue: 1,
      duration: holdDurationMs,
      useNativeDriver: false,
    }).start();

    holdTimerRef.current = setTimeout(() => {
      triggeredRef.current = true;
      cancelHold();
      hapticService.heavy();
      onTriggered();
    }, holdDurationMs);
  };

  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.wrap}>
      {holding ? (
        <View
          style={[
            styles.holdBanner,
            { backgroundColor: colors.sosDark },
            Shadows.floating,
          ]}
          accessibilityLiveRegion="assertive"
        >
          <View style={styles.holdHeader}>
            <Icon name="alert-triangle" size={18} color="#FFFFFF" />
            <Text maxFontSizeMultiplier={1.6} style={styles.holdText}>
              {t('sos.sendingIn', { seconds: secondsLeft })}
            </Text>
            <TouchableOpacity
              onPress={cancelHold}
              accessibilityRole="button"
              accessibilityLabel={t('map.sosCancel')}
              style={styles.cancelPill}
            >
              <Text maxFontSizeMultiplier={1.5} style={styles.cancelText}>
                {t('map.sosCancel')}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.track}>
            <Animated.View style={[styles.fill, { width: progressWidth }]} />
          </View>
        </View>
      ) : null}

      <TouchableOpacity
        activeOpacity={0.9}
        onPressIn={startHold}
        onPressOut={() => {
          if (!triggeredRef.current) cancelHold();
        }}
        accessibilityRole="button"
        accessibilityLabel={t('map.sosHold')}
        accessibilityHint={t('map.sosHint')}
        style={[
          styles.button,
          {
            minHeight: simpleMode ? 58 : MIN_TOUCH_TARGET + 4,
            backgroundColor: colors.sos,
            borderColor: '#FFFFFF',
          },
          Shadows.floating,
        ]}
      >
        <Icon name="alert-circle" size={20} color="#FFFFFF" />
        <Text maxFontSizeMultiplier={1.6} style={styles.btnText}>
          {holding ? `${secondsLeft}s` : t('map.sosHold')}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.base,
    borderRadius: BorderRadius.full,
    borderWidth: 2,
  },
  btnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: 0.3,
  },
  holdBanner: {
    width: 240,
    borderRadius: BorderRadius.card,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  holdHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  holdText: {
    flex: 1,
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  cancelPill: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  cancelText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
});

