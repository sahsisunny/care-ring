import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Linking,
  Platform,
  StatusBar,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Spacing } from '../theme/layout';
import { Button, Card, Icon, IconButton, Avatar } from '../ui';
import { useTranslation } from '../i18n';
import { SOSAlertData } from '../models/Telemetry';
import { formatLastSeenTime } from '../models/Member';
import { hapticService } from '../services/HapticService';

interface SenderSOSScreenProps {
  visible: boolean;
  memberCount: number;
  isSirenPlaying: boolean;
  onToggleSiren: () => void;
  onResolveSOS: () => void;
}

export const SenderSOSScreen: React.FC<SenderSOSScreenProps> = ({
  visible,
  memberCount,
  isSirenPlaying,
  onToggleSiren,
  onResolveSOS,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [pulseCount, setPulseCount] = useState(1);

  useEffect(() => {
    if (!visible) return;
    const interval = setInterval(() => {
      setPulseCount((c) => c + 1);
    }, 4000);
    return () => clearInterval(interval);
  }, [visible]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onResolveSOS}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.sosDark,
            paddingTop: Math.max(insets.top, StatusBar.currentHeight || 24) + Spacing.base,
            paddingBottom: Math.max(insets.bottom, Spacing.xl),
          },
        ]}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={styles.badgePill}>
            <Icon name="alert-triangle" size={18} color="#FFFFFF" />
            <Text maxFontSizeMultiplier={1.8} style={styles.badgeText}>
              {t('map.sosSent', { count: Math.max(1, memberCount) })}
            </Text>
          </View>

          <Text
            maxFontSizeMultiplier={2}
            style={[styles.heroTitle, { fontSize: simpleMode ? 32 : 28 }]}
          >
            {t('sos.activeTitle')}
          </Text>
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.heroSubtitle, { fontSize: simpleMode ? 18 : 16 }]}
          >
            {t('sos.activeSubtitle')}
          </Text>

          <Card style={styles.statusCard}>
            <View style={styles.statusRow}>
              <Icon name="radio" size={22} color={colors.sos} />
              <View style={styles.statusTextCol}>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.statusTitle, { color: colors.textMain }]}
                >
                  Live location burst active
                </Text>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.statusSub, { color: colors.textMuted }]}
                >
                  Updates sent: {pulseCount}
                </Text>
              </View>
            </View>
          </Card>

          <View style={styles.actionsStack}>
            <Button
              title={isSirenPlaying ? t('sos.sirenOn') : t('sos.sirenOff')}
              icon={isSirenPlaying ? 'volume-2' : 'volume-x'}
              variant="secondary"
              size="lg"
              fullWidth
              onPress={() => {
                hapticService.heavy();
                onToggleSiren();
              }}
            />

            <Button
              title={t('sos.callEmergency')}
              icon="phone-call"
              variant="secondary"
              size="lg"
              fullWidth
              onPress={() => {
                hapticService.heavy();
                Linking.openURL('tel:911').catch(() => {});
              }}
            />
          </View>
        </ScrollView>

        <View style={styles.bottomBar}>
          <Button
            title={t('sos.imSafe')}
            icon="check-circle"
            variant="secondary"
            size="lg"
            fullWidth
            onPress={() => {
              hapticService.medium();
              onResolveSOS();
            }}
          />
        </View>
      </View>
    </Modal>
  );
};

interface ReceiverSOSScreenProps {
  alert: SOSAlertData | null;
  isSirenPlaying: boolean;
  onToggleSiren: () => void;
  onDismiss: () => void;
}

export const ReceiverSOSScreen: React.FC<ReceiverSOSScreenProps> = ({
  alert,
  isSirenPlaying,
  onToggleSiren,
  onDismiss,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  if (!alert) return null;

  const openDirections = () => {
    const { latitude, longitude } = alert;
    const url =
      Platform.OS === 'ios'
        ? `maps://?daddr=${latitude},${longitude}`
        : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
    Linking.openURL(url).catch(() => {});
  };

  const callMember = () => {
    if (alert.phone) {
      Linking.openURL(`tel:${alert.phone}`).catch(() => {});
    }
  };

  return (
    <Modal
      visible={Boolean(alert)}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onDismiss}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.sosDark,
            paddingTop: Math.max(insets.top, StatusBar.currentHeight || 24) + Spacing.base,
            paddingBottom: Math.max(insets.bottom, Spacing.xl),
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.badgePill}>
            <Icon name="alert-circle" size={18} color="#FFFFFF" />
            <Text maxFontSizeMultiplier={1.6} style={styles.badgeText}>
              SOS ALERT
            </Text>
          </View>
          <IconButton
            icon="x"
            accessibilityLabel={t('sos.dismiss')}
            onPress={onDismiss}
          />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={styles.avatarCenter}>
            <Avatar name={alert.userName} size={88} borderWidth={4} borderColor="#FFFFFF" />
          </View>

          <Text
            maxFontSizeMultiplier={2}
            style={[styles.heroTitle, { fontSize: simpleMode ? 32 : 26 }]}
          >
            {t('sos.receiverTitle', { name: alert.userName })}
          </Text>
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.heroSubtitle, { fontSize: simpleMode ? 17 : 15 }]}
          >
            {t('sos.receiverSubtitle', {
              time: formatLastSeenTime(new Date(alert.timestamp)),
            })}
          </Text>

          <Card style={styles.statusCard}>
            <View style={styles.statusRow}>
              <Icon name="map-pin" size={22} color={colors.sos} />
              <View style={styles.statusTextCol}>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.statusTitle, { color: colors.textMain }]}
                >
                  {alert.placeName || alert.address || 'Last known coordinates'}
                </Text>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.statusSub, { color: colors.textMuted }]}
                >
                  {alert.latitude.toFixed(5)}, {alert.longitude.toFixed(5)}
                </Text>
              </View>
            </View>
          </Card>

          <View style={styles.actionsStack}>
            {alert.phone ? (
              <Button
                title={t('sos.callMember', { name: alert.userName })}
                icon="phone"
                variant="secondary"
                size="lg"
                fullWidth
                onPress={callMember}
              />
            ) : null}

            <Button
              title={t('sos.getDirections')}
              icon="navigation"
              variant="secondary"
              size="lg"
              fullWidth
              onPress={openDirections}
            />

            {isSirenPlaying ? (
              <Button
                title={t('sos.silenceSiren')}
                icon="volume-x"
                variant="secondary"
                size="lg"
                fullWidth
                onPress={onToggleSiren}
              />
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.bottomBar}>
          <Button
            title={t('sos.dismiss')}
            variant="ghost"
            size="lg"
            fullWidth
            onPress={onDismiss}
            textStyle={{ color: '#FFFFFF' }}
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Spacing.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  scrollContent: {
    paddingTop: Spacing.lg,
    gap: Spacing.lg,
    alignItems: 'center',
  },
  avatarCenter: {
    marginBottom: Spacing.xs,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderRadius: BorderRadius.full,
  },
  badgeText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    textAlign: 'center',
  },
  heroSubtitle: {
    color: 'rgba(255, 255, 255, 0.92)',
    textAlign: 'center',
    lineHeight: 22,
  },
  statusCard: {
    width: '100%',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  statusTextCol: {
    flex: 1,
    gap: 2,
  },
  statusTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  statusSub: {
    fontSize: 13,
  },
  actionsStack: {
    width: '100%',
    gap: Spacing.md,
  },
  bottomBar: {
    paddingTop: Spacing.md,
  },
});

