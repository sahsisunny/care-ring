import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ScrollViewInstance,
  Platform,
  StatusBar,
  Image,
  Keyboard,
  Linking,
  Modal,
  Alert,
  BackHandler,
  ToastAndroid,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { authService } from '../services/AuthService';
import { googleAuthService } from '../services/GoogleAuthService';
import { appleAuthService } from '../services/AppleAuthService';
import { Colors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { Avatar } from '../components/Avatar';
import { ServerConfigModal } from '../components/modals/ServerConfigModal';
import { serverConfigService } from '../services/ServerConfigService';
import {
  LANDING_PAGE_URL,
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
} from '../constants/urls';
import { InlineButtonLoader } from '../components/common/Loader';
import { navigationService } from '../services/NavigationService';
import { PRODUCTION_WS_URL } from '../services/backendUrl';

interface AuthScreenProps {
  backendWsUrl?: string;
  onAuthenticated: () => void;
  onServerChanged?: (newWsUrl: string) => void;
}

type AuthMode = 'welcome' | 'profile_setup';

interface MergePromptData {
  provider: 'google' | 'apple';
  email: string;
  existingProvider: string;
  existingName?: string;
  payload: any;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  backendWsUrl = PRODUCTION_WS_URL,
  onAuthenticated,
  onServerChanged,
}) => {
  const [mode, setMode] = useState<AuthMode>('welcome');
  const { colors, isDark } = useTheme();
  const [showServerModal, setShowServerModal] = useState(false);


  // Account Merge State (when user signs in with Apple/Google and the same email exists on the other provider)
  const [mergeData, setMergeData] = useState<MergePromptData | null>(null);



  // Profile setup states (shown after authentication: name, image, phone - NOT email)
  const [userEmail, setUserEmail] = useState('');
  const [authProvider, setAuthProvider] = useState<'google' | 'apple'>('google');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [uploadedAvatar, setUploadedAvatar] = useState<string | null>(null);

  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [mergeLoading, setMergeLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const isAuthenticating = googleLoading || appleLoading;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const insets = useSafeAreaInsets();
  const statusBarHeight =
    Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 36)
      : Math.max(insets.top, 44);



  // Auto-redirect if user already has an active session
  useEffect(() => {
    if (authService.isAuthenticated()) {
      onAuthenticated();
    }
  }, []);

  // Back button handler & state navigation
  const lastBackPressRef = useRef<number>(0);

  useEffect(() => {
    const handleAuthBack = (): boolean => {
      if (mergeData) {
        setMergeData(null);
        return true;
      }
      if (showServerModal) {
        setShowServerModal(false);
        return true;
      }
      if (mode === 'profile_setup') {
        // Return to welcome step, preserving entered state
        setMode('welcome');
        return true;
      }
      // On welcome screen: prevent sudden app exit, require double-back press
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        BackHandler.exitApp();
        return true;
      }
      lastBackPressRef.current = now;
      if (Platform.OS === 'android') {
        ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
      }
      return true;
    };

    const unregister = navigationService.registerBackHandler('auth_screen', handleAuthBack, 80);
    return () => unregister();
  }, [mergeData, showServerModal, mode]);

  // Pick Avatar from Gallery
  const handlePickAvatar = async () => {
    try {
      if (Platform.OS !== 'web') {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Camera roll permission is required to upload a profile photo.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const dataUri = asset.base64
          ? `data:image/jpeg;base64,${asset.base64}`
          : asset.uri;
        setUploadedAvatar(dataUri);
      }
    } catch (err) {
      console.warn('[AuthScreen] Error picking avatar:', err);
    }
  };

  // Take Avatar Photo with Camera
  const handleTakeAvatarPhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Camera permission is required to take a profile photo.');
          return;
        }
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const dataUri = asset.base64
          ? `data:image/jpeg;base64,${asset.base64}`
          : asset.uri;
        setUploadedAvatar(dataUri);
      }
    } catch (err) {
      console.warn('[AuthScreen] Error taking photo:', err);
    }
  };

  // ─── 1. Real Google Authentication ────────────────────────────────────────
  const handleContinueWithActualGoogle = async () => {
    Keyboard.dismiss();
    setErrorMessage(null);
    setGoogleLoading(true);

    try {
      const activeClientId = await googleAuthService.getClientId(backendWsUrl);
      if (!activeClientId) {
        if (serverConfigService.isCustomServer()) {
          Alert.alert(
            'Google OAuth Required',
            'Your custom private server requires a Google OAuth Client ID. Please configure it in Server Settings.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => setShowServerModal(true) },
            ]
          );
        } else {
          setErrorMessage(
            'Google Client ID is not configured in environment. Please set EXPO_PUBLIC_GOOGLE_CLIENT_ID in mobile/.env.'
          );
        }
        return;
      }

      const googleProfile = await googleAuthService.promptAsync(backendWsUrl);
      if (!googleProfile) {
        return;
      }

      const payload = {
        backendUrl: backendWsUrl,
        email: googleProfile.email,
        fullName: googleProfile.fullName,
        avatarUrl: googleProfile.avatarUrl,
        googleId: googleProfile.googleId,
      };

      const res = await authService.signInWithGoogle(payload);

      // Check if merge is requested because account exists on Apple
      if (res.requiresMerge) {
        setMergeData({
          provider: 'google',
          email: googleProfile.email,
          existingProvider: res.existingProvider || 'apple',
          existingName: res.existingName,
          payload,
        });
        return;
      }

      // If user already has an account in CareRing, automatically redirect to home screen
      if (isExistingCareRingAccount(res)) {
        onAuthenticated();
        return;
      }

      // Brand new user registration -> Open profile customization screen
      onAuthSuccess(res.user, 'google');
    } catch (e: any) {
      if (e.message?.includes('GOOGLE_CLIENT_ID_REQUIRED')) {
        if (serverConfigService.isCustomServer()) {
          Alert.alert(
            'Google OAuth Required',
            'Your custom private server requires a Google OAuth Client ID. Please configure it in Server Settings.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => setShowServerModal(true) },
            ]
          );
        } else {
          setErrorMessage(
            'Google Client ID is not configured in environment. Please set EXPO_PUBLIC_GOOGLE_CLIENT_ID in mobile/.env.'
          );
        }
      } else {
        setErrorMessage(e.message || 'Google authentication failed. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  // ─── 2. Real Apple Authentication ─────────────────────────────────────────
  const handleContinueWithApple = async () => {
    Keyboard.dismiss();
    setErrorMessage(null);
    setAppleLoading(true);

    try {
      const isAppleAvail = await appleAuthService.isAvailable();
      if (!isAppleAvail) {
        Alert.alert(
          'Sign in with Apple',
          'Sign in with Apple is available on iOS devices with an active Apple ID. On Android, please use Continue with Google.'
        );
        return;
      }

      const appleProfile = await appleAuthService.promptAsync();
      if (!appleProfile) {
        return;
      }

      const payload = {
        backendUrl: backendWsUrl,
        email: appleProfile.email,
        fullName: appleProfile.fullName,
        appleId: appleProfile.appleId,
      };

      const res = await authService.signInWithApple(payload);

      // Check if merge is requested because account exists on Google
      if (res.requiresMerge) {
        setMergeData({
          provider: 'apple',
          email: appleProfile.email,
          existingProvider: res.existingProvider || 'google',
          existingName: res.existingName,
          payload,
        });
        return;
      }

      // If user already has an account in CareRing, automatically redirect to home screen
      if (isExistingCareRingAccount(res)) {
        onAuthenticated();
        return;
      }

      // Brand new user registration -> Open profile customization screen
      onAuthSuccess(res.user, 'apple');
    } catch (e: any) {
      setErrorMessage(e.message || 'Apple authentication failed. Please try again.');
    } finally {
      setAppleLoading(false);
    }
  };

  // ─── Confirm Account Merging Action ───────────────────────────────────────
  const handleConfirmMerge = async () => {
    if (!mergeData) return;
    setMergeLoading(true);

    try {
      if (mergeData.provider === 'apple') {
        await authService.signInWithApple({
          ...mergeData.payload,
          merge: true,
        });
      } else {
        await authService.signInWithGoogle({
          ...mergeData.payload,
          merge: true,
        });
      }

      setMergeData(null);
      // Account was merged into existing account -> automatically redirect to home screen
      onAuthenticated();
    } catch (e: any) {
      setErrorMessage(e.message || 'Account merging failed. Please try again.');
    } finally {
      setMergeLoading(false);
    }
  };

  // Helper to determine if the user already has an existing account in CareRing
  const isExistingCareRingAccount = (authResult: {
    isNewUser?: boolean;
    merged?: boolean;
    circles?: any[];
    user?: any;
  }): boolean => {
    // 1. Explicit flag from server: if not a new user, they already have an account
    if (authResult.isNewUser === false) {
      return true;
    }

    // 2. Account was merged with an existing account
    if (authResult.merged) {
      return true;
    }

    // 3. User is already a member of one or more circles
    if (Array.isArray(authResult.circles) && authResult.circles.length > 0) {
      return true;
    }

    // 4. User account creation timestamp is in the past (> 30s ago)
    if (authResult.user?.created_at) {
      const createdTime = new Date(authResult.user.created_at).getTime();
      if (!isNaN(createdTime) && Date.now() - createdTime > 30000) {
        return true;
      }
    }

    // 5. User has a saved phone number (profile was previously customized)
    if (
      authResult.user?.phone &&
      typeof authResult.user.phone === 'string' &&
      authResult.user.phone.trim().length > 0
    ) {
      return true;
    }

    // Explicit new user flag without any existing markers
    if (authResult.isNewUser === true) {
      return false;
    }

    return false;
  };

  // Helper for brand new users: opens the profile customization screen
  const onAuthSuccess = (user: any, provider: 'google' | 'apple') => {
    setUserEmail(user.email || '');
    setAuthProvider(provider);
    // Maintain state if user already typed their information, otherwise use social provider data
    setFullName((prev) => (prev && prev.trim().length > 0 ? prev : (user.full_name || '')));
    setUploadedAvatar((prev) => prev || user.avatar_url || null);
    setPhone((prev) => (prev && prev.trim().length > 0 ? prev : (user.phone || '')));
    setMode('profile_setup');
  };





  // ─── Profile Setup Save Action ────────────────────────────────────
  const handleSaveProfileSetup = async () => {
    Keyboard.dismiss();
    setErrorMessage(null);

    if (!fullName.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }

    setProfileSaving(true);

    try {
      await authService.updateProfile({
        backendUrl: backendWsUrl,
        fullName: fullName.trim(),
        avatarUrl: uploadedAvatar,
        phone: phone.trim() || null,
      });

      // Proceed directly to the main map dashboard
      onAuthenticated();
    } catch (e: any) {
      setErrorMessage(e.message || 'Failed to save profile. Please try again.');
    } finally {
      setProfileSaving(false);
    }
  };

  return (
    <View style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.scrollContent, { paddingTop: statusBarHeight + 20 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets={true}
        bounces={true}
      >
        {/* ─── 1. App Header & Branding ─── */}
        <View style={styles.heroHeader}>
          <View
            style={[
              styles.logoBadgeContainer,
              {
                borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : colors.primaryBorder,
                shadowColor: colors.primary,
              },
            ]}
          >
            <Image
              source={require('../../assets/icon.png')}
              style={styles.logoImage}
              resizeMode="cover"
            />
          </View>
          <View style={[styles.heroPill, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}>
            <View style={[styles.heroPillDot, { backgroundColor: colors.success }]} />
            <Text style={[styles.heroPillText, { color: colors.primary }]}>ENTERPRISE FAMILY SAFETY</Text>
          </View>
          <Text style={[styles.appTitle, { color: colors.textMain }]}>CareRing</Text>
        </View>

        {mode === 'welcome' ? (
          <>
            <Text style={[styles.appSubtitle, { color: colors.textSecondary }]}>
              Real-time family location circles, intelligent crash &amp; drive safety, and instant SOS alerts.
            </Text>

            {/* Feature Highlights Grid */}
            <View
              style={[
                styles.featuresCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.cardBorder,
                },
              ]}
            >
              <View style={styles.featureItem}>
                <View style={[styles.featureIconBubble, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="navigate-circle" size={21} color={colors.primary} />
                </View>
                <View style={styles.featureTextCol}>
                  <Text style={[styles.featureTitle, { color: colors.textMain }]}>Live GPS Circles</Text>
                  <Text style={[styles.featureDesc, { color: colors.textMuted }]}>
                    Real-time radar, battery status &amp; place arrival alerts.
                  </Text>
                </View>
              </View>

              <View style={[styles.featureDivider, { backgroundColor: colors.divider }]} />

              <View style={styles.featureItem}>
                <View style={[styles.featureIconBubble, { backgroundColor: colors.successSoft }]}>
                  <Ionicons name="shield-checkmark" size={21} color={colors.success} />
                </View>
                <View style={styles.featureTextCol}>
                  <Text style={[styles.featureTitle, { color: colors.textMain }]}>Drive &amp; Crash Protection</Text>
                  <Text style={[styles.featureDesc, { color: colors.textMuted }]}>
                    24/7 crash detection, speeding &amp; trip safety scores.
                  </Text>
                </View>
              </View>

              <View style={[styles.featureDivider, { backgroundColor: colors.divider }]} />

              <View style={styles.featureItem}>
                <View style={[styles.featureIconBubble, { backgroundColor: colors.accentCyanSoft }]}>
                  <Ionicons name="lock-closed" size={21} color={colors.accentCyan} />
                </View>
                <View style={styles.featureTextCol}>
                  <Text style={[styles.featureTitle, { color: colors.textMain }]}>Private &amp; Encrypted</Text>
                  <Text style={[styles.featureDesc, { color: colors.textMuted }]}>
                    End-to-end circle privacy. Never sold or shared with third parties.
                  </Text>
                </View>
              </View>
            </View>

            {/* Error Banner */}
            {errorMessage && (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft, borderColor: colors.sosBorder }]}>
                <Ionicons name="alert-circle" size={18} color={colors.sos} />
                <Text style={[styles.errorText, { color: colors.sos }]}>{errorMessage}</Text>
              </View>
            )}

            {/* ─── OPTION 1: Apple Sign-In Button (iOS Only) ─── */}
            {Platform.OS === 'ios' && (
              <TouchableOpacity
                activeOpacity={0.88}
                onPress={handleContinueWithApple}
                disabled={isAuthenticating}
                style={[
                  styles.applePrimaryBtn,
                  { backgroundColor: isDark ? '#FFFFFF' : '#0B1220' },
                ]}
              >
                {appleLoading ? (
                  <InlineButtonLoader
                    size={18}
                    color={isDark ? '#0B1220' : '#FFFFFF'}
                    label="Connecting with Apple..."
                  />
                ) : (
                  <View style={styles.socialBtnInner}>
                    <View style={styles.socialIconWrapper}>
                      <Ionicons name="logo-apple" size={20} color={isDark ? '#0B1220' : '#FFFFFF'} />
                    </View>
                    <Text style={[styles.appleBtnText, { color: isDark ? '#0B1220' : '#FFFFFF' }]}>
                      Continue with Apple
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            )}

            {/* ─── OPTION 2: Google Sign-In Button ─── */}
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={handleContinueWithActualGoogle}
              disabled={isAuthenticating}
              style={[
                styles.googlePrimaryBtn,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.cardBorder,
                },
              ]}
            >
              {googleLoading ? (
                <InlineButtonLoader size={18} color={colors.textMain} label="Connecting with Google..." />
              ) : (
                <View style={styles.socialBtnInner}>
                  <View style={styles.socialIconWrapper}>
                    <Ionicons name="logo-google" size={20} color="#EA4335" />
                  </View>
                  <Text style={[styles.googleBtnText, { color: colors.textMain }]}>
                    Continue with Google
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Trust & Privacy Notice */}
            <View style={styles.trustBadge}>
              <Ionicons name="shield-checkmark-outline" size={13} color={colors.textMuted} />
              <Text style={[styles.trustBadgeText, { color: colors.textMuted }]}>
                {Platform.OS === 'ios'
                  ? 'Zero passwords required • Official Apple & Google OAuth'
                  : 'Zero passwords required • Official Google OAuth'}
              </Text>
            </View>

            {/* Legal Notice */}
            <View style={styles.legalNoticeContainer}>
              <Text style={[styles.legalNoticeText, { color: colors.textMuted }]}>
                By continuing, you agree to CareRing's{' '}
                <Text
                  style={[styles.legalLinkText, { color: colors.primary }]}
                  onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}
                >
                  Terms
                </Text>{' '}
                &amp;{' '}
                <Text
                  style={[styles.legalLinkText, { color: colors.primary }]}
                  onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}
                >
                  Privacy Policy
                </Text>
                .
              </Text>
            </View>
          </>
        ) : (
          /* ─── 2. Profile Setup Mode (Shown right after authentication) ─── */
          <View style={styles.profileSetupWrapper}>
            {/* Top Navigation Row: Back Button to Welcome & Step Badge */}
            <View style={styles.profileNavHeader}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setMode('welcome')}
                style={styles.profileBackBtn}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="arrow-back" size={18} color={Colors.primary} />
                <Text style={styles.profileBackBtnText}>Back</Text>
              </TouchableOpacity>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>STEP 2 OF 2 • PROFILE DETAILS</Text>
              </View>
            </View>

            <Text style={[styles.sectionHeaderTitle, { color: colors.textMain }]}>Customize Your Profile</Text>
            <Text style={[styles.sectionHeaderSubtitle, { color: colors.textSecondary }]}>
              Update how your name and photo appear to circle members. Your {authProvider === 'apple' ? 'Apple' : 'Google'} email is securely linked.
            </Text>

            {/* Profile Photo Editor */}
            <View style={[styles.avatarEditCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.avatarWithBadgeWrapper}>
                <Avatar
                  name={fullName || 'U'}
                  avatarUrl={uploadedAvatar}
                  size={84}
                  borderWidth={3}
                  borderColor={colors.primary}
                />
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handlePickAvatar}
                  style={[styles.floatingCameraBadge, { backgroundColor: colors.primary }]}
                >
                  <Feather name="camera" size={15} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <View style={styles.avatarDetailsCol}>
                <Text style={[styles.fieldLabel, { color: colors.textMain }]}>Profile Photo</Text>
                <Text style={[styles.fieldSubLabel, { color: colors.textMuted }]}>
                  {uploadedAvatar ? 'Custom photo selected' : 'Initial / social avatar'}
                </Text>

                <View style={styles.avatarButtonsRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={handlePickAvatar}
                    style={[styles.avatarSmallBtn, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}
                  >
                    <Feather name="image" size={13} color={colors.primary} />
                    <Text style={[styles.avatarSmallBtnText, { color: colors.primary }]}>Gallery</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={handleTakeAvatarPhoto}
                    style={[styles.avatarSmallBtn, { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder }]}
                  >
                    <Feather name="camera" size={13} color={colors.primary} />
                    <Text style={[styles.avatarSmallBtnText, { color: colors.primary }]}>Camera</Text>
                  </TouchableOpacity>

                  {uploadedAvatar && (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setUploadedAvatar(null)}
                      style={[styles.avatarRemoveSmallBtn, { backgroundColor: colors.dangerSoft }]}
                    >
                      <Feather name="trash-2" size={13} color={colors.danger} />
                      <Text style={[styles.avatarRemoveSmallBtnText, { color: colors.danger }]}>Reset</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>

            {/* Profile Form Card */}
            <View style={[styles.setupCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              {/* Field 1: Full Name (Editable) */}
              <Text style={[styles.inputLabelText, { color: colors.textMain }]}>Full Name</Text>
              <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
                <Ionicons
                  name="person-outline"
                  size={18}
                  color={colors.primary}
                  style={styles.inputIcon}
                />
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="e.g. Sunny Sahsi or Dad"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.inputField, { color: colors.textMain }]}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
              </View>

              {/* Field 2: Mobile Phone Number (Editable) */}
              <Text style={[styles.inputLabelText, { marginTop: 14, color: colors.textMain }]}>
                Mobile Phone Number
              </Text>
              <Text style={[styles.inputHelperText, { color: colors.textMuted }]}>
                Used for emergency SOS calls &amp; circle safety notifications
              </Text>
              <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
                <Ionicons
                  name="call-outline"
                  size={18}
                  color={colors.primary}
                  style={styles.inputIcon}
                />
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+1 (555) 000-0000"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                  style={[styles.inputField, { color: colors.textMain }]}
                  returnKeyType="done"
                  onSubmitEditing={handleSaveProfileSetup}
                />
              </View>

              {/* Field 3: Verified Email (LOCKED / NOT EDITABLE) */}
              <Text style={[styles.inputLabelText, { marginTop: 14, color: colors.textMain }]}>
                Verified Account Email
              </Text>
              <View style={[styles.lockedEmailContainer, { backgroundColor: colors.surfaceSubtle, borderColor: colors.cardBorder }]}>
                <View style={styles.lockedEmailRow}>
                  {authProvider === 'apple' ? (
                    <Ionicons
                      name="logo-apple"
                      size={17}
                      color={colors.textMain}
                      style={{ marginRight: 8 }}
                    />
                  ) : (
                    <Ionicons
                      name="logo-google"
                      size={16}
                      color="#EA4335"
                      style={{ marginRight: 8 }}
                    />
                  )}
                  <Text style={[styles.lockedEmailText, { color: colors.textMain }]} numberOfLines={1}>
                    {userEmail || 'user@example.com'}
                  </Text>
                  <View style={[styles.lockedBadge, { backgroundColor: colors.card }]}>
                    <Feather name="lock" size={11} color={colors.textMuted} />
                    <Text style={[styles.lockedBadgeText, { color: colors.textMuted }]}>Locked</Text>
                  </View>
                </View>
                <Text style={[styles.lockedEmailCaption, { color: colors.textMuted }]}>
                  Verified by {authProvider === 'apple' ? 'Apple' : 'Google'}. Permanently linked to your account.
                </Text>
              </View>
            </View>

            {/* Error Banner */}
            {errorMessage && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={Colors.sos} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            {/* Primary Save Button */}
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleSaveProfileSetup}
              disabled={profileSaving}
              style={styles.primaryBtn}
            >
              {profileSaving ? (
                <InlineButtonLoader size={18} color="#FFFFFF" label="Saving Changes..." />
              ) : (
                <Text style={styles.primaryBtnText}>Save & Enter CareRing</Text>
              )}
            </TouchableOpacity>

            {/* Secondary Skip / Continue with defaults */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => onAuthenticated()}
              style={styles.skipBtn}
            >
              <Text style={styles.skipBtnText}>Continue with defaults</Text>
            </TouchableOpacity>

            {/* Switch Account */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                authService.signOut();
                setMode('welcome');
              }}
              style={styles.switchAccountBtn}
            >
              <Text style={styles.switchAccountText}>
                Sign in with a different account
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ─── Self-Hosted Server Configuration Pill ─── */}
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setShowServerModal(true)}
          style={styles.serverPill}
        >
          <View
            style={[
              styles.serverStatusDot,
              { backgroundColor: serverConfigService.isCustomServer() ? '#A855F7' : '#10B981' },
            ]}
          />
          <Ionicons
            name="server-outline"
            size={13}
            color="#64748B"
            style={{ marginRight: 6 }}
          />
          <Text style={styles.serverPillText} numberOfLines={1}>
            Server:{' '}
            <Text style={styles.serverPillHost}>
              {serverConfigService.getCleanHost(backendWsUrl)}
            </Text>
          </Text>
          <Feather name="settings" size={12} color="#64748B" style={{ marginLeft: 6 }} />
        </TouchableOpacity>

        {/* ─── Official Landing Page Link ─── */}
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => Linking.openURL(LANDING_PAGE_URL)}
          style={styles.websiteLink}
        >
          <Ionicons name="globe-outline" size={13} color="#64748B" />
          <Text style={styles.websiteLinkText}>
            Official Website:{' '}
            <Text style={styles.websiteLinkDomain}>care-ring.netlify.app</Text>
          </Text>
          <Feather name="external-link" size={11} color="#64748B" />
        </TouchableOpacity>
      </ScrollView>

      {/* ─── Account Merge Confirmation Modal ─── */}
      <Modal
        visible={!!mergeData}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setMergeData(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.mergeModalContent}>
            {/* Header with Linked Badges */}
            <View style={styles.mergeIconRow}>
              <View style={[styles.mergeProviderIcon, { backgroundColor: '#F8FAFC' }]}>
                <Ionicons
                  name={mergeData?.existingProvider === 'apple' ? 'logo-apple' : 'logo-google'}
                  size={24}
                  color={mergeData?.existingProvider === 'apple' ? '#0F172A' : '#EA4335'}
                />
              </View>
              <Feather name="link-2" size={20} color={Colors.primary} style={{ marginHorizontal: 8 }} />
              <View style={[styles.mergeProviderIcon, { backgroundColor: '#F8FAFC' }]}>
                <Ionicons
                  name={mergeData?.provider === 'apple' ? 'logo-apple' : 'logo-google'}
                  size={24}
                  color={mergeData?.provider === 'apple' ? '#0F172A' : '#EA4335'}
                />
              </View>
            </View>

            <Text style={styles.mergeModalTitle}>Link & Merge Accounts?</Text>
            <Text style={styles.mergeModalSubtitle}>
              An existing account for <Text style={{ fontWeight: '800', color: '#0F172A' }}>{mergeData?.email}</Text> was found via{' '}
              <Text style={{ fontWeight: '800', color: '#0F172A' }}>
                {mergeData?.existingProvider === 'apple' ? 'Apple Sign-In' : 'Google Sign-In'}
              </Text>.
            </Text>

            <View style={styles.mergeBenefitsCard}>
              <View style={styles.mergeBenefitRow}>
                <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                <Text style={styles.mergeBenefitText}>
                  Keep all your family circles, members, and history
                </Text>
              </View>
              <View style={styles.mergeBenefitRow}>
                <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                <Text style={styles.mergeBenefitText}>
                  {Platform.OS === 'ios'
                    ? 'Sign in anytime with either Apple or Google'
                    : 'Access your existing account & data with Google'}
                </Text>
              </View>
            </View>

            {/* Merge Button */}
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleConfirmMerge}
              disabled={mergeLoading}
              style={[styles.primaryBtn, { marginBottom: 10 }]}
            >
              {mergeLoading ? (
                <InlineButtonLoader size={18} color="#FFFFFF" label="Merging Accounts..." />
              ) : (
                <Text style={styles.primaryBtnText}>Merge & Link Accounts</Text>
              )}
            </TouchableOpacity>

            {/* Cancel Button */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setMergeData(null)}
              style={styles.skipBtn}
            >
              <Text style={styles.skipBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>





      {/* ─── Server Config Modal ─── */}
      <ServerConfigModal
        visible={showServerModal}
        onClose={() => setShowServerModal(false)}
        onServerSaved={(newUrl) => {
          if (onServerChanged) {
            onServerChanged(newUrl);
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 100,
    alignItems: 'center',
  },
  heroHeader: {
    alignItems: 'center',
    marginBottom: 8,
  },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 10,
  },
  heroPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  logoBadgeContainer: {
    width: 84,
    height: 84,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#060913',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
  },
  logoImage: {
    width: 84,
    height: 84,
    borderRadius: 24,
  },
  appTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: Colors.textMain,
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  appSubtitle: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 320,
    marginBottom: 20,
  },
  featuresCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  featureIconBubble: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  featureTextCol: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 16,
  },
  featureDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 8,
  },
  applePrimaryBtn: {
    width: '100%',
    height: 54,
    backgroundColor: '#000000',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 10,
  },
  appleBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  googlePrimaryBtn: {
    width: '100%',
    height: 54,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
    marginBottom: 12,
  },
  socialBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialIconWrapper: {
    marginRight: 12,
  },
  googleBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    letterSpacing: -0.2,
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    marginBottom: 4,
  },
  trustBadgeText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  legalNoticeContainer: {
    marginTop: 2,
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  legalNoticeText: {
    fontSize: 11.5,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 16,
  },
  legalLinkText: {
    color: Colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  devDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginVertical: 10,
  },
  devDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E2E8F0',
  },
  devBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    marginHorizontal: 10,
  },
  devBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#4F46E5',
    letterSpacing: 0.6,
  },
  devDirectBtn: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderColor: '#E0E7FF',
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
    marginBottom: 10,
  },
  devBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  devIconWrapper: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  devBtnTextCol: {
    flex: 1,
  },
  devBtnTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E1B4B',
    marginBottom: 2,
  },
  devBtnSubtitle: {
    fontSize: 11,
    color: '#6366F1',
    fontWeight: '500',
  },

  profileSetupWrapper: {
    width: '100%',
    alignItems: 'center',
  },
  profileNavHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 12,
  },
  profileBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  profileBackBtnText: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 4,
  },
  stepBadge: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  stepBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.primary,
    letterSpacing: 0.5,
  },
  sectionHeaderTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0F172A',
    marginBottom: 4,
    textAlign: 'center',
  },
  sectionHeaderSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
    paddingHorizontal: 10,
  },
  avatarEditCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarWithBadgeWrapper: {
    position: 'relative',
  },
  floatingCameraBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: Colors.primary,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  avatarDetailsCol: {
    flex: 1,
    marginLeft: 16,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  fieldSubLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
    marginBottom: 8,
  },
  avatarButtonsRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  avatarSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  avatarSmallBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
  },
  avatarRemoveSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  avatarRemoveSmallBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
  },
  setupCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 16,
  },
  inputLabelText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 2,
  },
  inputHelperText: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#F8FAFC',
    marginTop: 4,
  },
  inputIcon: {
    marginRight: 10,
  },
  inputField: {
    flex: 1,
    fontSize: 15,
    color: Colors.textMain,
  },
  lockedEmailContainer: {
    marginTop: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  lockedEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  lockedEmailText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  lockedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  lockedEmailCaption: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 5,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.sosLight,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 12,
    borderRadius: 14,
    marginBottom: 16,
    width: '100%',
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: Colors.sos,
  },
  primaryBtn: {
    width: '100%',
    height: 52,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
    marginBottom: 10,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  skipBtn: {
    paddingVertical: 8,
    marginBottom: 4,
  },
  skipBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  switchAccountBtn: {
    paddingVertical: 6,
  },
  switchAccountText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primary,
    textDecorationLine: 'underline',
  },
  serverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  serverStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 6,
  },
  serverPillText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  serverPillHost: {
    color: '#0F172A',
    fontWeight: '700',
  },
  websiteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  websiteLinkText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  websiteLinkDomain: {
    color: Colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },

  mergeModalContent: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
  },
  mergeIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  mergeProviderIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mergeModalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#0F172A',
    marginBottom: 8,
    textAlign: 'center',
  },
  mergeModalSubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
    paddingHorizontal: 6,
  },
  mergeBenefitsCard: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 18,
    gap: 8,
  },
  mergeBenefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mergeBenefitText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
});
