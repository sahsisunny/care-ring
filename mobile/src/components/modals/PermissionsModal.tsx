import React, { useState, useEffect, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  AppState,
  AppStateStatus,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { backgroundLocationService, PermissionsStatus } from '../../services/BackgroundLocationService';
import { useTheme } from '../../theme/ThemeContext';
import { InlineButtonLoader } from '../common/Loader';
import { ActionButton, StatusPill } from '../common/UIPrimitives';
import { hapticService } from '../../services/HapticService';

interface PermissionsModalProps {
  visible?: boolean;
  isEmbedded?: boolean;
  onClose: () => void;
  onPermissionsGranted?: () => void;
}

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  visible = true,
  isEmbedded = false,
  onClose,
  onPermissionsGranted,
}) => {
  const { colors, isDark } = useTheme();
  const [loading, setLoading] = useState(false);
  const [activeRequest, setActiveRequest] = useState<string | null>(null);
  const [disclosureAccepted, setDisclosureAccepted] = useState(false);
  const [showDisclosureStep, setShowDisclosureStep] = useState(false);
  const [status, setStatus] = useState<PermissionsStatus>({
    foregroundLocation: false,
    backgroundLocation: false,
    notifications: false,
    activityRecognition: false,
    allGranted: false,
  });

  const checkStatus = useCallback(async () => {
    const [res, accepted] = await Promise.all([
      backgroundLocationService.checkPermissions(),
      backgroundLocationService.hasAcceptedBackgroundDisclosure(),
    ]);
    setStatus(res);
    setDisclosureAccepted(accepted);
    if (res.allGranted && !isEmbedded) {
      onPermissionsGranted?.();
      onClose();
    }
  }, [isEmbedded, onClose, onPermissionsGranted]);

  useEffect(() => {
    if (!visible) return;
    checkStatus();

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        checkStatus();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [visible, checkStatus]);

  const handleRequestAll = async () => {
    if (!disclosureAccepted && !status.backgroundLocation && Platform.OS === 'android') {
      setShowDisclosureStep(true);
      return;
    }

    setLoading(true);
    const res = await backgroundLocationService.requestAllPermissions();
    setStatus(res);
    setLoading(false);

    if (res.foregroundLocation || res.allGranted) {
      backgroundLocationService.markPermissionsAutoPrompted();
      onPermissionsGranted?.();
      if (!isEmbedded) onClose();
    }
  };

  const handleAcceptDisclosureAndContinue = async () => {
    hapticService.medium();
    await backgroundLocationService.acceptBackgroundDisclosure();
    setDisclosureAccepted(true);
    setShowDisclosureStep(false);

    setLoading(true);
    const res = await backgroundLocationService.requestAllPermissions();
    setStatus(res);
    setLoading(false);

    if (res.foregroundLocation || res.allGranted) {
      backgroundLocationService.markPermissionsAutoPrompted();
      onPermissionsGranted?.();
      if (!isEmbedded) onClose();
    }
  };

  const handleSinglePermission = async (
    key: 'foreground' | 'background' | 'notifications' | 'activity'
  ) => {
    hapticService.light();
    if (key === 'background' && !disclosureAccepted && Platform.OS === 'android') {
      setShowDisclosureStep(true);
      return;
    }

    setActiveRequest(key);
    let res: PermissionsStatus;
    if (key === 'foreground') {
      res = await backgroundLocationService.requestForegroundLocationPermission();
    } else if (key === 'background') {
      res = await backgroundLocationService.requestBackgroundLocationPermission();
    } else if (key === 'notifications') {
      res = await backgroundLocationService.requestNotificationsPermission();
    } else {
      res = await backgroundLocationService.requestActivityRecognitionPermission();
    }
    setStatus(res);
    setActiveRequest(null);
  };

  const handleOpenSettings = () => {
    hapticService.light();
    backgroundLocationService.openSystemSettings();
  };

  const handleClose = () => {
    hapticService.light();
    backgroundLocationService.dismissPermissionsPromptForSession();
    onClose();
  };

  const grantedCount = [
    status.foregroundLocation,
    status.backgroundLocation,
    status.notifications,
    status.activityRecognition,
  ].filter(Boolean).length;

  const permissionItems: Array<{
    key: 'foreground' | 'background' | 'notifications' | 'activity';
    title: string;
    desc: string;
    icon: keyof typeof Ionicons.glyphMap;
    iconColor: string;
    iconBg: string;
    granted: boolean;
    canAskAgain: boolean;
    badge?: string;
  }> = [
    {
      key: 'foreground',
      title: 'Precise Location',
      desc: 'Live GPS position sharing with your family circle.',
      icon: 'navigate',
      iconColor: colors.primary,
      iconBg: colors.primaryLight,
      granted: status.foregroundLocation,
      canAskAgain: status.foregroundCanAskAgain ?? true,
      badge: 'Required',
    },
    {
      key: 'background',
      title: 'Background Location',
      desc: 'Arrival/departure place alerts, trip timeline & crash SOS even when closed.',
      icon: 'infinite',
      iconColor: colors.success,
      iconBg: colors.successSoft,
      granted: status.backgroundLocation,
      canAskAgain: status.backgroundCanAskAgain ?? true,
      badge: 'Allow All The Time',
    },
    {
      key: 'notifications',
      title: 'Safety Notifications',
      desc: 'SOS alerts, crash countdown & foreground safety status.',
      icon: 'notifications',
      iconColor: colors.warning,
      iconBg: colors.warningSoft,
      granted: status.notifications,
      canAskAgain: status.notificationsCanAskAgain ?? true,
    },
    {
      key: 'activity',
      title: 'Motion & Activity',
      desc: 'Detects driving, walking & stops while preserving battery.',
      icon: 'fitness',
      iconColor: colors.accentCyan,
      iconBg: colors.accentCyanSoft,
      granted: status.activityRecognition,
      canAskAgain: status.activityCanAskAgain ?? true,
      badge: 'Smart Battery',
    },
  ];

  const FeaturesContainer: any = isEmbedded ? View : ScrollView;
  const featuresProps = isEmbedded
    ? { style: { marginBottom: 14 } }
    : { style: styles.featuresList, showsVerticalScrollIndicator: false };

  const disclosureView = (
    <View style={styles.disclosureWrapper}>
      <View style={[styles.heroIconWrap, { backgroundColor: colors.primaryLight }]}>
        <Ionicons name="location" size={30} color={colors.primary} />
      </View>
      <StatusPill label="Google Play Location Disclosure" tone="primary" icon="shield-checkmark" />
      <Text style={[styles.title, { color: colors.textMain, marginTop: 12 }]}>
        Background Location Access
      </Text>
      <View
        style={[
          styles.disclosureBox,
          { backgroundColor: colors.surfaceSubtle, borderColor: colors.cardBorder },
        ]}
      >
        <Text style={[styles.disclosureText, { color: colors.textSecondary }]}>
          <Text style={{ fontWeight: '800', color: colors.textMain }}>CareRing</Text> collects
          location data to enable real-time family circle location sharing, automatic place
          arrival/departure alerts, daily trip timeline recording, and emergency crash/SOS
          dispatch{' '}
          <Text style={{ fontWeight: '700', color: colors.textMain }}>
            even when the app is closed or not in use
          </Text>
          .
        </Text>
        <View style={[styles.disclosureDivider, { backgroundColor: colors.divider }]} />
        <Text style={[styles.disclosureNote, { color: colors.textMuted }]}>
          Your location is only shared with members of your private circles and is never sold or
          used for advertising. You can revoke this anytime in System Settings.
        </Text>
      </View>

      <ActionButton
        title="Agree & Continue"
        icon="checkmark-circle"
        onPress={handleAcceptDisclosureAndContinue}
        loading={loading}
        style={{ width: '100%', marginTop: 14 }}
      />
      <TouchableOpacity
        onPress={() => setShowDisclosureStep(false)}
        style={styles.laterBtn}
        activeOpacity={0.7}
      >
        <Text style={[styles.laterText, { color: colors.textMuted }]}>Back</Text>
      </TouchableOpacity>
    </View>
  );

  const cardContent = (
    <View
      style={[
        isEmbedded ? { flex: 1, backgroundColor: 'transparent', padding: 0 } : styles.card,
        !isEmbedded && {
          backgroundColor: colors.card,
          borderColor: colors.cardBorder,
        },
      ]}
    >
      {showDisclosureStep ? (
        disclosureView
      ) : (
        <>
          {!isEmbedded && (
            <View style={styles.headerBlock}>
              <View style={[styles.heroIconWrap, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="shield-checkmark" size={30} color={colors.primary} />
              </View>
              <StatusPill
                label={`${grantedCount}/4 Permissions Active`}
                tone={grantedCount === 4 ? 'success' : 'primary'}
              />
              <Text style={[styles.title, { color: colors.textMain, marginTop: 10 }]}>
                24/7 Family Protection
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Enable location, notifications, and motion sensors for continuous safety alerts
                and trip timelines.
              </Text>
            </View>
          )}

          <FeaturesContainer {...featuresProps}>
            {permissionItems.map((item) => {
              const isBusy = activeRequest === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  activeOpacity={item.granted ? 1 : 0.78}
                  disabled={item.granted || isBusy}
                  onPress={() => handleSinglePermission(item.key)}
                  style={[
                    styles.featureItem,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: item.granted ? colors.successSoft : colors.cardBorder,
                    },
                  ]}
                >
                  <View style={[styles.featureIconWrap, { backgroundColor: item.iconBg }]}>
                    <Ionicons name={item.icon} size={19} color={item.iconColor} />
                  </View>
                  <View style={styles.featureTextWrap}>
                    <View style={styles.titleBadgeRow}>
                      <Text style={[styles.featureTitle, { color: colors.textMain }]}>
                        {item.title}
                      </Text>
                      {item.badge && (
                        <View
                          style={[
                            styles.badgePill,
                            { backgroundColor: item.iconBg },
                          ]}
                        >
                          <Text style={[styles.badgeText, { color: item.iconColor }]}>
                            {item.badge}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.featureDesc, { color: colors.textMuted }]}>
                      {item.desc}
                    </Text>
                  </View>
                  {isBusy ? (
                    <InlineButtonLoader size={16} color={colors.primary} />
                  ) : item.granted ? (
                    <Ionicons name="checkmark-circle" size={22} color={colors.success} />
                  ) : (
                    <View
                      style={[
                        styles.grantChip,
                        {
                          backgroundColor: colors.primaryLight,
                          borderColor: colors.primaryBorder,
                        },
                      ]}
                    >
                      <Text style={[styles.grantChipText, { color: colors.primary }]}>
                        {item.canAskAgain ? 'Allow' : 'Settings'}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </FeaturesContainer>

          {Platform.OS === 'android' && !status.backgroundLocation && (
            <View
              style={[
                styles.hintBox,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Ionicons name="information-circle" size={18} color={colors.primary} />
              <Text style={[styles.hintText, { color: colors.textSecondary }]}>
                On Android 11+, select <Text style={{ fontWeight: '800' }}>"Allow all the time"</Text>{' '}
                in Location Settings so arrival &amp; SOS alerts work when the app is closed.
              </Text>
            </View>
          )}

          {Platform.OS === 'ios' && !status.backgroundLocation && !status.isExpoGo && (
            <View
              style={[
                styles.hintBox,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Ionicons name="information-circle" size={18} color={colors.primary} />
              <Text style={[styles.hintText, { color: colors.textSecondary }]}>
                In iOS Settings → Location, choose{' '}
                <Text style={{ fontWeight: '800' }}>"Always"</Text> for 24/7 family protection.
              </Text>
            </View>
          )}

          <View style={styles.actionsWrap}>
            {!status.allGranted ? (
              <ActionButton
                title={
                  status.foregroundLocation && !status.backgroundLocation
                    ? 'Enable Background Access'
                    : 'Enable All Permissions'
                }
                icon="shield-checkmark"
                onPress={handleRequestAll}
                loading={loading}
                style={{ width: '100%' }}
              />
            ) : (
              <View
                style={[
                  styles.allGrantedBanner,
                  { backgroundColor: colors.successSoft, borderColor: colors.success },
                ]}
              >
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                <Text style={[styles.allGrantedText, { color: colors.success }]}>
                  All 24/7 Protection Permissions Active
                </Text>
              </View>
            )}

            <View style={styles.secondaryRow}>
              <TouchableOpacity
                onPress={handleOpenSettings}
                style={[styles.secondaryLinkBtn, { borderColor: colors.cardBorder }]}
                activeOpacity={0.75}
              >
                <Ionicons name="settings-outline" size={15} color={colors.textSecondary} />
                <Text style={[styles.secondaryLinkText, { color: colors.textSecondary }]}>
                  System Settings
                </Text>
              </TouchableOpacity>

              {!isEmbedded && (
                <TouchableOpacity
                  onPress={handleClose}
                  style={styles.laterBtn}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.laterText, { color: colors.textMuted }]}>
                    {status.foregroundLocation ? 'Done' : 'Not Now'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );

  if (isEmbedded) {
    return cardContent;
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={[styles.overlay, { backgroundColor: colors.overlay }]}>{cardContent}</View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 26,
    padding: 22,
    borderWidth: 1,
    maxHeight: '90%',
  },
  headerBlock: {
    alignItems: 'center',
    marginBottom: 16,
  },
  heroIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
  },
  featuresList: {
    maxHeight: 290,
    marginBottom: 12,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
    gap: 12,
  },
  featureIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTextWrap: {
    flex: 1,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  badgePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  featureDesc: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  grantChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  grantChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  hintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  hintText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  actionsWrap: {
    gap: 10,
  },
  allGrantedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  allGrantedText: {
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  secondaryLinkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryLinkText: {
    fontSize: 13,
    fontWeight: '700',
  },
  laterBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterText: {
    fontSize: 13,
    fontWeight: '700',
  },
  disclosureWrapper: {
    alignItems: 'center',
  },
  disclosureBox: {
    width: '100%',
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 14,
  },
  disclosureText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  disclosureDivider: {
    height: 1,
    marginVertical: 12,
  },
  disclosureNote: {
    fontSize: 12,
    lineHeight: 17,
  },
});
