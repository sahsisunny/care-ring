import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  Platform,
  StatusBar,
  Keyboard,
  Linking,
  Alert,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Pedometer } from 'expo-sensors';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import {
  Avatar,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  Icon,
  IconName,
} from '../ui';
import { useTranslation } from '../i18n';
import { authService } from '../services/AuthService';
import { googleAuthService } from '../services/GoogleAuthService';
import { appleAuthService } from '../services/AppleAuthService';
import { serverConfigService } from '../services/ServerConfigService';
import { backgroundLocationService } from '../services/BackgroundLocationService';
import { ServerConfigModal } from '../components/modals/ServerConfigModal';
import { PRODUCTION_WS_URL } from '../services/backendUrl';

interface AuthScreenProps {
  backendWsUrl?: string;
  onAuthenticated: () => void;
  onServerChanged?: (newWsUrl: string) => void;
}

type OnboardingStep =
  | 'intro'
  | 'signin'
  | 'profile'
  | 'circle'
  | 'perm_location'
  | 'perm_motion'
  | 'perm_notifications';

interface MergePromptData {
  provider: 'google' | 'apple';
  email: string;
  existingProvider: string;
  payload: any;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  backendWsUrl = PRODUCTION_WS_URL,
  onAuthenticated,
  onServerChanged,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const topPadding =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.base;

  const [step, setStep] = useState<OnboardingStep>('intro');
  const [introIndex, setIntroIndex] = useState(0);
  const [showServerModal, setShowServerModal] = useState(false);
  const [mergeData, setMergeData] = useState<MergePromptData | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [uploadedAvatar, setUploadedAvatar] = useState<string | null>(null);

  const [circleMode, setCircleMode] = useState<'create' | 'join'>('create');
  const [circleInput, setCircleInput] = useState('');

  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [permDenied, setPermDenied] = useState(false);

  useEffect(() => {
    if (authService.isAuthenticated() && step === 'intro') {
      onAuthenticated();
    }
  }, []);

  const introSlides: Array<{ icon: IconName; title: string; body: string }> = [
    {
      icon: 'map-pin',
      title: t('auth.intro1Title'),
      body: t('auth.intro1Body'),
    },
    {
      icon: 'shield',
      title: t('auth.intro2Title'),
      body: t('auth.intro2Body'),
    },
    {
      icon: 'alert-circle',
      title: t('auth.intro3Title'),
      body: t('auth.intro3Body'),
    },
  ];

  const isExistingAccount = (res: any) =>
    !res?.isNewUser && Array.isArray(res?.circles) && res.circles.length > 0;

  const handleGoogleSignIn = async () => {
    Keyboard.dismiss();
    setErrorMessage(null);
    setGoogleLoading(true);
    try {
      const clientId = await googleAuthService.getClientId(backendWsUrl);
      if (!clientId) {
        if (serverConfigService.isCustomServer()) {
          setShowServerModal(true);
        } else {
          setErrorMessage('Google sign-in is not configured yet.');
        }
        return;
      }
      const profile = await googleAuthService.promptAsync(backendWsUrl);
      if (!profile) return;

      const payload = {
        backendUrl: backendWsUrl,
        email: profile.email,
        fullName: profile.fullName,
        avatarUrl: profile.avatarUrl,
        googleId: profile.googleId,
      };
      const res = await authService.signInWithGoogle(payload);
      if (res.requiresMerge) {
        setMergeData({
          provider: 'google',
          email: profile.email,
          existingProvider: res.existingProvider || 'apple',
          payload,
        });
        return;
      }
      setFullName(res.user?.fullName || profile.fullName || '');
      setUploadedAvatar(res.user?.avatarUrl || profile.avatarUrl || null);
      if (isExistingAccount(res)) {
        setStep('perm_location');
      } else {
        setStep('profile');
      }
    } catch (e: any) {
      setErrorMessage(e?.message || 'Could not sign in with Google. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    Keyboard.dismiss();
    setErrorMessage(null);
    setAppleLoading(true);
    try {
      const avail = await appleAuthService.isAvailable();
      if (!avail) {
        Alert.alert('Sign in with Apple', 'Apple sign-in is available on iOS devices.');
        return;
      }
      const profile = await appleAuthService.promptAsync();
      if (!profile) return;

      const payload = {
        backendUrl: backendWsUrl,
        email: profile.email,
        fullName: profile.fullName,
        appleId: profile.appleId,
      };
      const res = await authService.signInWithApple(payload);
      if (res.requiresMerge) {
        setMergeData({
          provider: 'apple',
          email: profile.email,
          existingProvider: res.existingProvider || 'google',
          payload,
        });
        return;
      }
      setFullName(res.user?.fullName || profile.fullName || '');
      if (isExistingAccount(res)) {
        setStep('perm_location');
      } else {
        setStep('profile');
      }
    } catch (e: any) {
      setErrorMessage(e?.message || 'Could not sign in with Apple. Please try again.');
    } finally {
      setAppleLoading(false);
    }
  };

  const handleConfirmMerge = async () => {
    if (!mergeData) return;
    setSaving(true);
    try {
      if (mergeData.provider === 'apple') {
        await authService.signInWithApple({ ...mergeData.payload, merge: true });
      } else {
        await authService.signInWithGoogle({ ...mergeData.payload, merge: true });
      }
      setMergeData(null);
      setStep('perm_location');
    } catch (e: any) {
      setErrorMessage(e?.message || 'Could not merge accounts.');
    } finally {
      setSaving(false);
    }
  };

  const handlePickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setUploadedAvatar(result.assets[0].uri);
    }
  };

  const handleSaveProfile = async () => {
    if (!fullName.trim()) {
      setErrorMessage('Please enter your name.');
      return;
    }
    setErrorMessage(null);
    setSaving(true);
    try {
      await authService.updateProfile({
        backendUrl: backendWsUrl,
        fullName: fullName.trim(),
        avatarUrl: uploadedAvatar,
        phone: phone.trim() || null,
      });
      setStep('circle');
    } catch (e: any) {
      setErrorMessage(e?.message || 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCircleSubmit = async () => {
    if (!circleInput.trim()) {
      setErrorMessage(
        circleMode === 'create'
          ? 'Please enter a circle name.'
          : 'Please enter an invite code.'
      );
      return;
    }
    setErrorMessage(null);
    setSaving(true);
    try {
      if (circleMode === 'create') {
        await authService.createCircle({
          backendUrl: backendWsUrl,
          name: circleInput.trim(),
        });
      } else {
        await authService.joinCircle({
          backendUrl: backendWsUrl,
          inviteCode: circleInput.trim(),
        });
      }
      setPermDenied(false);
      setStep('perm_location');
    } catch (e: any) {
      setErrorMessage(e?.message || 'Could not complete circle setup.');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestLocation = async () => {
    setPermDenied(false);
    const res = await backgroundLocationService.requestAllPermissions();
    if (res.foregroundLocation || res.backgroundLocation) {
      setStep('perm_motion');
    } else {
      setPermDenied(true);
    }
  };

  const handleRequestMotion = async () => {
    setPermDenied(false);
    try {
      if (Platform.OS !== 'web' && Pedometer?.requestPermissionsAsync) {
        const res = await Pedometer.requestPermissionsAsync();
        if (!res.granted) {
          setPermDenied(true);
          return;
        }
      }
      setStep('perm_notifications');
    } catch {
      setStep('perm_notifications');
    }
  };

  const handleRequestNotifications = async () => {
    setPermDenied(false);
    const granted = await backgroundLocationService.requestNotificationsPermission();
    if (granted || Platform.OS === 'web') {
      onAuthenticated();
    } else {
      setPermDenied(true);
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: topPadding,
          paddingBottom: Math.max(insets.bottom, Spacing.xl),
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {errorMessage ? <Banner message={errorMessage} tone="danger" /> : null}

        {/* 1. INTRO SLIDES (<= 3 skippable cards) */}
        {step === 'intro' ? (
          <View style={styles.centerSection}>
            <View style={styles.skipRow}>
              <Button
                title={t('auth.skipIntro')}
                variant="ghost"
                onPress={() => setStep('signin')}
              />
            </View>

            <View style={[styles.heroCircle, { backgroundColor: colors.primaryLight }]}>
              <Icon
                name={introSlides[introIndex].icon}
                size={44}
                color={colors.primary}
              />
            </View>

            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.heroTitle,
                { color: colors.textMain, fontSize: simpleMode ? 30 : 26 },
              ]}
            >
              {introSlides[introIndex].title}
            </Text>
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.heroBody,
                { color: colors.textSecondary, fontSize: simpleMode ? 17 : 15 },
              ]}
            >
              {introSlides[introIndex].body}
            </Text>

            <View style={styles.dotsRow}>
              {introSlides.map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    {
                      backgroundColor:
                        idx === introIndex ? colors.primary : colors.cardBorder,
                      width: idx === introIndex ? 24 : 8,
                    },
                  ]}
                />
              ))}
            </View>

            <Button
              title={
                introIndex < introSlides.length - 1
                  ? t('common.next')
                  : t('auth.getStarted')
              }
              iconRight="arrow-right"
              size="lg"
              fullWidth
              onPress={() => {
                if (introIndex < introSlides.length - 1) {
                  setIntroIndex((i) => i + 1);
                } else {
                  setStep('signin');
                }
              }}
            />
          </View>
        ) : null}

        {/* 2. SIGN IN */}
        {step === 'signin' ? (
          <View style={styles.centerSection}>
            <View style={[styles.heroCircle, { backgroundColor: colors.primaryLight }]}>
              <Icon name="shield" size={40} color={colors.primary} />
            </View>
            <Text maxFontSizeMultiplier={2} style={[styles.heroTitle, { color: colors.textMain }]}>
              {t('auth.signInTitle')}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.heroBody, { color: colors.textSecondary }]}>
              {t('auth.signInSubtitle')}
            </Text>

            <View style={styles.stack}>
              <Button
                title={t('auth.continueWithGoogle')}
                icon="globe"
                size="lg"
                fullWidth
                loading={googleLoading}
                onPress={handleGoogleSignIn}
              />
              {Platform.OS === 'ios' ? (
                <Button
                  title={t('auth.continueWithApple')}
                  icon="smartphone"
                  variant="secondary"
                  size="lg"
                  fullWidth
                  loading={appleLoading}
                  onPress={handleAppleSignIn}
                />
              ) : null}
              <Button
                title="Server settings"
                variant="ghost"
                onPress={() => setShowServerModal(true)}
              />
            </View>
          </View>
        ) : null}

        {/* 3. PROFILE SETUP */}
        {step === 'profile' ? (
          <View style={styles.formSection}>
            <Text maxFontSizeMultiplier={2} style={[styles.stepTag, { color: colors.primary }]}>
              Step 1 of 2
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.heroTitle, { color: colors.textMain, textAlign: 'left' }]}>
              {t('auth.profileTitle')}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.heroBody, { color: colors.textSecondary, textAlign: 'left' }]}>
              {t('auth.profileSubtitle')}
            </Text>

            <TouchableOpacity
              onPress={handlePickAvatar}
              accessibilityRole="button"
              accessibilityLabel={t('auth.choosePhoto')}
              style={styles.avatarPicker}
            >
              <Avatar name={fullName || 'You'} avatarUrl={uploadedAvatar} size={84} />
              <Text maxFontSizeMultiplier={1.8} style={[styles.pickText, { color: colors.primary }]}>
                {t('auth.choosePhoto')}
              </Text>
            </TouchableOpacity>

            <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
              {t('auth.fullNameLabel')}
            </Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder={t('auth.fullNamePlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.textMain,
                },
              ]}
            />

            <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
              {t('auth.phoneLabel')}
            </Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder={t('auth.phonePlaceholder')}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.textMain,
                },
              ]}
            />

            <Button
              title={t('common.next')}
              iconRight="arrow-right"
              size="lg"
              fullWidth
              loading={saving}
              onPress={handleSaveProfile}
            />
          </View>
        ) : null}

        {/* 4. CREATE OR JOIN CIRCLE */}
        {step === 'circle' ? (
          <View style={styles.formSection}>
            <Text maxFontSizeMultiplier={2} style={[styles.stepTag, { color: colors.primary }]}>
              Step 2 of 2
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.heroTitle, { color: colors.textMain, textAlign: 'left' }]}>
              {t('auth.circleStepTitle')}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.heroBody, { color: colors.textSecondary, textAlign: 'left' }]}>
              {t('auth.circleStepSubtitle')}
            </Text>

            <View style={styles.stack}>
              <Card
                onPress={() => {
                  setCircleMode('create');
                  setCircleInput('');
                }}
                style={
                  circleMode === 'create'
                    ? { borderColor: colors.primary, borderWidth: 2 }
                    : undefined
                }
              >
                <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: colors.textMain }]}>
                  {t('auth.createCircleCard')}
                </Text>
                <Text maxFontSizeMultiplier={2} style={[styles.cardDesc, { color: colors.textMuted }]}>
                  {t('auth.createCircleDesc')}
                </Text>
              </Card>

              <Card
                onPress={() => {
                  setCircleMode('join');
                  setCircleInput('');
                }}
                style={
                  circleMode === 'join'
                    ? { borderColor: colors.primary, borderWidth: 2 }
                    : undefined
                }
              >
                <Text maxFontSizeMultiplier={2} style={[styles.cardTitle, { color: colors.textMain }]}>
                  {t('auth.joinCircleCard')}
                </Text>
                <Text maxFontSizeMultiplier={2} style={[styles.cardDesc, { color: colors.textMuted }]}>
                  {t('auth.joinCircleDesc')}
                </Text>
              </Card>
            </View>

            <TextInput
              value={circleInput}
              onChangeText={setCircleInput}
              placeholder={
                circleMode === 'create'
                  ? t('auth.circleNamePlaceholder')
                  : t('auth.inviteCodePlaceholder')
              }
              placeholderTextColor={colors.textMuted}
              autoCapitalize={circleMode === 'join' ? 'characters' : 'words'}
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.textMain,
                },
              ]}
            />

            <Button
              title={circleMode === 'create' ? t('auth.createCircleBtn') : t('auth.joinCircleBtn')}
              size="lg"
              fullWidth
              loading={saving}
              onPress={handleCircleSubmit}
            />
          </View>
        ) : null}

        {/* 5. PERMISSION PRIMING (1 per screen) */}
        {step === 'perm_location' || step === 'perm_motion' || step === 'perm_notifications' ? (
          <View style={styles.centerSection}>
            <Text maxFontSizeMultiplier={1.8} style={[styles.stepTag, { color: colors.primary }]}>
              {step === 'perm_location'
                ? 'Permission 1 of 3'
                : step === 'perm_motion'
                ? 'Permission 2 of 3'
                : 'Permission 3 of 3'}
            </Text>

            <View style={[styles.heroCircle, { backgroundColor: colors.primaryLight }]}>
              <Icon
                name={
                  step === 'perm_location'
                    ? 'map-pin'
                    : step === 'perm_motion'
                    ? 'activity'
                    : 'bell'
                }
                size={42}
                color={colors.primary}
              />
            </View>

            <Text maxFontSizeMultiplier={2} style={[styles.heroTitle, { color: colors.textMain }]}>
              {step === 'perm_location'
                ? t('auth.permLocationTitle')
                : step === 'perm_motion'
                ? t('auth.permMotionTitle')
                : t('auth.permNotifTitle')}
            </Text>

            <Text maxFontSizeMultiplier={2} style={[styles.heroBody, { color: colors.textSecondary }]}>
              {step === 'perm_location'
                ? t('auth.permLocationBody')
                : step === 'perm_motion'
                ? t('auth.permMotionBody')
                : t('auth.permNotifBody')}
            </Text>

            {permDenied ? (
              <Banner
                tone="warning"
                message={t('auth.permDeniedBody')}
                actionLabel={t('auth.openSettings')}
                onAction={() => Linking.openSettings().catch(() => {})}
              />
            ) : null}

            <View style={styles.stack}>
              <Button
                title={
                  step === 'perm_location'
                    ? t('auth.permLocationBtn')
                    : step === 'perm_motion'
                    ? t('auth.permMotionBtn')
                    : t('auth.permNotifBtn')
                }
                size="lg"
                fullWidth
                onPress={
                  step === 'perm_location'
                    ? handleRequestLocation
                    : step === 'perm_motion'
                    ? handleRequestMotion
                    : handleRequestNotifications
                }
              />
              <Button
                title={t('auth.continueAnyway')}
                variant="ghost"
                onPress={() => {
                  setPermDenied(false);
                  if (step === 'perm_location') setStep('perm_motion');
                  else if (step === 'perm_motion') setStep('perm_notifications');
                  else onAuthenticated();
                }}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(mergeData)}
        title="Existing account found"
        message={`An account for ${mergeData?.email || ''} already exists with ${mergeData?.existingProvider || 'another provider'}. Link them together?`}
        confirmLabel="Link accounts"
        cancelLabel={t('common.cancel')}
        loading={saving}
        onCancel={() => setMergeData(null)}
        onConfirm={handleConfirmMerge}
      />

      <ServerConfigModal
        visible={showServerModal}
        onClose={() => setShowServerModal(false)}
        onServerSaved={(newUrl: string) => onServerChanged?.(newUrl)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.xxl,
    justifyContent: 'center',
    gap: Spacing.lg,
  },
  skipRow: {
    alignSelf: 'flex-end',
  },
  centerSection: {
    alignItems: 'center',
    gap: Spacing.base,
  },
  formSection: {
    gap: Spacing.md,
  },
  heroCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: '800',
    textAlign: 'center',
  },
  heroBody: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginVertical: Spacing.sm,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  stack: {
    width: '100%',
    gap: Spacing.md,
    marginTop: Spacing.sm,
  },
  stepTag: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  avatarPicker: {
    alignItems: 'center',
    gap: Spacing.sm,
    marginVertical: Spacing.sm,
  },
  pickText: {
    fontSize: 15,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: BorderRadius.input,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    fontSize: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
});
