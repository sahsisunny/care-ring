import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Platform,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { SafetyConfig, SafetyEvent } from '../../safety';
import { sirenService } from '../../services/SirenService';
import { hapticService } from '../../services/HapticService';

interface CrashCountdownModalProps {
  visible: boolean;
  crashEvent: SafetyEvent | null;
  onCancel: () => void;
  onConfirmSOS: (event: SafetyEvent | null) => void;
}

export const CrashCountdownModal: React.FC<CrashCountdownModalProps> = ({
  visible,
  crashEvent,
  onCancel,
  onConfirmSOS,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const totalSeconds = SafetyConfig.CRASH_COUNTDOWN_SECONDS;
  const [countdown, setCountdown] = useState(totalSeconds);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const dispatchedRef = useRef(false);
  const onConfirmRef = useRef(onConfirmSOS);

  useEffect(() => {
    onConfirmRef.current = onConfirmSOS;
  }, [onConfirmSOS]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let hapticTimer: ReturnType<typeof setInterval> | null = null;
    let pulseLoop: Animated.CompositeAnimation | null = null;

    if (visible) {
      dispatchedRef.current = false;
      setCountdown(totalSeconds);

      sirenService.playSiren().catch(() => {});
      hapticService.heavy();

      hapticTimer = setInterval(() => {
        hapticService.heavy();
      }, 2000);

      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.12,
            duration: 450,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 450,
            useNativeDriver: true,
          }),
        ])
      );
      pulseLoop.start();

      timer = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            if (timer) clearInterval(timer);
            if (!dispatchedRef.current) {
              dispatchedRef.current = true;
              sirenService.stopSiren().catch(() => {});
              setTimeout(() => {
                onConfirmRef.current?.(crashEvent);
              }, 0);
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      sirenService.stopSiren().catch(() => {});
      setCountdown(totalSeconds);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (hapticTimer) clearInterval(hapticTimer);
      if (pulseLoop) pulseLoop.stop();
      sirenService.stopSiren().catch(() => {});
    };
  }, [visible, crashEvent, totalSeconds, pulseAnim]);

  const handleCancelPress = () => {
    dispatchedRef.current = true;
    sirenService.stopSiren().catch(() => {});
    hapticService.medium();
    onCancel();
  };

  const handleSendNowPress = () => {
    if (dispatchedRef.current) return;
    dispatchedRef.current = true;
    sirenService.stopSiren().catch(() => {});
    hapticService.heavy();
    onConfirmSOS(crashEvent);
  };

  const peakG = crashEvent?.metadata?.peakImpactG ?? crashEvent?.acceleration ?? 3.8;
  const speedBefore = crashEvent?.speedBefore ?? 0;
  const speedAfter = crashEvent?.speedAfter ?? crashEvent?.speed ?? 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleCancelPress}
    >
      <View
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(insets.top + 16, 32),
            paddingBottom: Math.max(insets.bottom + 16, 32),
          },
        ]}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#111827' : '#FFFFFF',
              borderColor: '#EF4444',
            },
          ]}
        >
          <View style={styles.badgeRow}>
            <View style={styles.alertBadge}>
              <MaterialIcons name="car-crash" size={16} color="#FFFFFF" />
              <Text style={styles.alertBadgeText}>CRASH IMPACT DETECTED</Text>
            </View>
          </View>

          <Animated.View style={[styles.countdownCircle, { transform: [{ scale: pulseAnim }] }]}>
            <Text style={styles.countdownNumber}>{countdown}</Text>
            <Text style={styles.countdownUnit}>SEC</Text>
          </Animated.View>

          <Text style={[styles.title, { color: colors.textMain }]}>Are you okay?</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            A severe impact was detected. Emergency SOS will automatically notify your Circle and reveal your live location when the timer reaches zero.
          </Text>

          <View
            style={[
              styles.telemetryBox,
              {
                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2',
                borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#FECACA',
              },
            ]}
          >
            <View style={styles.telemetryItem}>
              <Text style={[styles.telemetryLabel, { color: colors.textMuted }]}>PEAK FORCE</Text>
              <Text style={[styles.telemetryValue, { color: '#EF4444' }]}>
                {Number(peakG).toFixed(1)}G
              </Text>
            </View>
            <View style={[styles.telemetryDivider, { backgroundColor: colors.divider }]} />
            <View style={styles.telemetryItem}>
              <Text style={[styles.telemetryLabel, { color: colors.textMuted }]}>SPEED DROP</Text>
              <Text style={[styles.telemetryValue, { color: colors.textMain }]}>
                {Math.round(speedBefore)} → {Math.round(speedAfter)} km/h
              </Text>
            </View>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="I am okay, cancel emergency alert"
            activeOpacity={0.85}
            onPress={handleCancelPress}
            style={[styles.cancelBtn, { backgroundColor: '#10B981' }]}
          >
            <Ionicons name="checkmark-circle" size={22} color="#FFFFFF" />
            <Text style={styles.cancelBtnText}>I'm Okay — Cancel Alert</Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Send emergency SOS immediately"
            activeOpacity={0.85}
            onPress={handleSendNowPress}
            style={[
              styles.sosNowBtn,
              {
                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEE2E2',
                borderColor: '#EF4444',
              },
            ]}
          >
            <Ionicons name="radio" size={18} color="#EF4444" />
            <Text style={styles.sosNowBtnText}>Send SOS Now</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 29, 0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 28,
    borderWidth: 2,
    padding: 24,
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#EF4444',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.35,
        shadowRadius: 24,
      },
      android: {
        elevation: 16,
      },
    }),
  },
  badgeRow: {
    marginBottom: 18,
  },
  alertBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EF4444',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  alertBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  countdownCircle: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: '#DC2626',
    borderWidth: 5,
    borderColor: '#FCA5A5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  countdownNumber: {
    color: '#FFFFFF',
    fontSize: 42,
    fontWeight: '900',
    lineHeight: 46,
  },
  countdownUnit: {
    color: '#FEE2E2',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 18,
  },
  telemetryBox: {
    width: '100%',
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 20,
  },
  telemetryItem: {
    flex: 1,
    alignItems: 'center',
  },
  telemetryDivider: {
    width: 1,
    marginHorizontal: 8,
  },
  telemetryLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  telemetryValue: {
    fontSize: 15,
    fontWeight: '800',
  },
  cancelBtn: {
    width: '100%',
    height: 54,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
  },
  cancelBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  sosNowBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sosNowBtnText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '800',
  },
});

