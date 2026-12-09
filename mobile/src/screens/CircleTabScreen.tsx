import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Share,
  Alert,
  TextInput,
  Modal,
  Platform,
  StatusBar,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Shadows, Spacing } from '../theme/layout';
import {
  Avatar,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  Icon,
  IconButton,
  ListItem,
  SegmentedControl,
  SwitchRow,
} from '../ui';
import { useTranslation } from '../i18n';
import { Circle } from '../models/Circle';
import { MemberData } from '../models/Member';
import { AppThemeId } from '../theme/ThemeService';
import { notificationService, NotificationPreferences } from '../services/NotificationService';
import { distancePreferencesService, DistanceUnit } from '../services/DistancePreferencesService';
import { hapticService } from '../services/HapticService';

export interface CircleTabScreenProps {
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar?: string | null;
  circles: Circle[];
  selectedCircle: Circle | null;
  members: MemberData[];
  nicknames: Record<string, string>;
  isSelfInBubble: boolean;
  isOffline?: boolean;
  onSelectCircle: (circle: Circle) => void;
  onCreateCircle: (name: string) => Promise<void>;
  onJoinCircle: (code: string) => Promise<void>;
  onUpdateMemberRole: (memberId: string, role: 'admin' | 'member' | 'owner') => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onToggleGhostMode: (enabled: boolean, durationMinutes?: number) => Promise<void>;
  onDeleteHistory: () => Promise<void>;
  onUpdateNickname: (memberId: string, nickname: string) => Promise<void>;
  onUpdateAvatar: (uri: string | null) => Promise<void>;
  onUpdateName?: (newName: string) => Promise<void>;
  onRenameCircle?: (newName: string) => Promise<void>;
  onLeaveCircle?: () => Promise<void>;
  onDeleteCircle?: () => Promise<void>;
  onOpenFeaturesCatalog: () => void;
  onSignOut: () => void;
}

export const CircleTabScreen: React.FC<CircleTabScreenProps> = React.memo(({
  currentUserId,
  currentUserName,
  currentUserAvatar,
  circles = [],
  selectedCircle,
  members = [],
  nicknames = {},
  isSelfInBubble,
  isOffline = false,
  onSelectCircle,
  onCreateCircle,
  onJoinCircle,
  onUpdateMemberRole,
  onRemoveMember,
  onToggleGhostMode,
  onDeleteHistory,
  onUpdateNickname,
  onUpdateAvatar,
  onUpdateName,
  onRenameCircle,
  onLeaveCircle,
  onDeleteCircle,
  onOpenFeaturesCatalog,
  onSignOut,
}) => {
  const { colors, themeId, setTheme, simpleMode, setSimpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const topPad =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.sm;

  const [ghostDuration, setGhostDuration] = useState<'60' | '240' | '0'>('60');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(() =>
    notificationService.getPreferences()
  );
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>(() =>
    distancePreferencesService.getPreferencesSync().unit
  );

  // Dialogs & sub-modals
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [showDeleteHistoryConfirm, setShowDeleteHistoryConfirm] = useState(false);
  const [roleTargetMember, setRoleTargetMember] = useState<MemberData | null>(null);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<MemberData | null>(null);
  const [nicknameMember, setNicknameMember] = useState<MemberData | null>(null);
  const [nicknameInput, setNicknameInput] = useState('');
  const [circleModalMode, setCircleModalMode] = useState<'create' | 'join' | null>(null);
  const [circleInput, setCircleInput] = useState('');
  const [circleSaving, setCircleSaving] = useState(false);

  // Dedicated Circle & Profile Settings sub-screen
  const [showCircleSettings, setShowCircleSettings] = useState(false);
  const [circleNameDraft, setCircleNameDraft] = useState('');
  const [userNameDraft, setUserNameDraft] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [showLeaveCircleConfirm, setShowLeaveCircleConfirm] = useState(false);
  const [showDeleteCircleConfirm, setShowDeleteCircleConfirm] = useState(false);

  useEffect(() => {
    const unsubNotif = notificationService.subscribePreferences(setNotifPrefs);
    const unsubDist = distancePreferencesService.subscribe((p) => setDistanceUnit(p.unit));
    return () => {
      unsubNotif();
      unsubDist();
    };
  }, []);

  const myRole = (selectedCircle?.role || 'member').toLowerCase();
  const isOwner = myRole === 'owner';
  const isAdminOrOwner = myRole === 'owner' || myRole === 'admin';

  const handleShareInvite = async () => {
    if (!selectedCircle) return;
    hapticService.light();
    await Share.share({
      message: `Join our "${selectedCircle.name}" circle on CareRing! Use invite code: ${selectedCircle.inviteCode}`,
    }).catch(() => {});
  };

  const handlePickAvatar = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      await onUpdateAvatar(res.assets[0].uri);
    }
  };

  const canonicalTheme: 'system' | 'light' | 'dark' =
    themeId === 'light' || themeId === 'standard' || themeId === 'light-glass'
      ? 'light'
      : themeId === 'dark' || themeId === 'dark-glass'
      ? 'dark'
      : 'system';

  const getRoleBadgeStyle = (role: string) => {
    const r = (role || 'member').toLowerCase();
    if (r === 'owner') {
      return {
        label: t('circle.roles.owner'),
        bg: colors.primaryLight,
        fg: colors.primary,
        border: colors.primaryBorder,
      };
    }
    if (r === 'admin') {
      return {
        label: t('circle.roles.admin'),
        bg: colors.accentSoft,
        fg: colors.accent,
        border: colors.accent,
      };
    }
    return {
      label: t('circle.roles.member'),
      bg: colors.surfaceSubtle,
      fg: colors.textMuted,
      border: colors.cardBorder,
    };
  };

  const myRoleBadge = getRoleBadgeStyle(myRole);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: topPad }]}
        showsVerticalScrollIndicator={false}
      >
        {isOffline ? <Banner message={t('common.offlineBanner')} tone="warning" /> : null}

        {/* Modern Profile Hero Card */}
        <Card elevated style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <Avatar name={currentUserName} avatarUrl={currentUserAvatar} size={60} />

            <View style={styles.heroInfoCol}>
              <Text
                maxFontSizeMultiplier={2}
                numberOfLines={1}
                style={[
                  styles.heroName,
                  { color: colors.textMain, fontSize: simpleMode ? 23 : 21 },
                ]}
              >
                {currentUserName}
              </Text>
              <View style={styles.heroBadgesRow}>
                <View
                  style={[
                    styles.rolePill,
                    {
                      backgroundColor: myRoleBadge.bg,
                      borderColor: myRoleBadge.border,
                    },
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.5}
                    style={[styles.rolePillText, { color: myRoleBadge.fg }]}
                  >
                    {myRoleBadge.label}
                  </Text>
                </View>
                <Text
                  maxFontSizeMultiplier={1.6}
                  numberOfLines={1}
                  style={[styles.heroCircleName, { color: colors.textMuted }]}
                >
                  {selectedCircle?.name || t('circle.title')} · {members.length} members
                </Text>
              </View>
            </View>

            <IconButton
              icon="settings"
              accessibilityLabel="Circle & profile settings"
              onPress={() => {
                setCircleNameDraft(selectedCircle?.name || '');
                setUserNameDraft(currentUserName);
                setShowCircleSettings(true);
              }}
            />
          </View>

          {circles.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.circleChips}
            >
              {circles.map((c) => {
                const active = c.id === selectedCircle?.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => {
                      hapticService.light();
                      onSelectCircle(c);
                    }}
                    accessibilityRole="tab"
                    accessibilityLabel={c.name}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.circleChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceSubtle,
                        borderColor: active ? colors.primary : colors.cardBorder,
                      },
                    ]}
                  >
                    <Text
                      maxFontSizeMultiplier={1.6}
                      style={{
                        color: active ? '#FFFFFF' : colors.textMain,
                        fontWeight: '700',
                        fontSize: 13,
                      }}
                    >
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </Card>

        {/* Modern Invite Pass Card */}
        <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
          {t('circle.inviteCardTitle')}
        </Text>
        <Card style={styles.cardGap}>
          {selectedCircle ? (
            <View
              style={[
                styles.invitePassBox,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <View style={styles.invitePassLeft}>
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={[styles.inviteLabel, { color: colors.textSecondary }]}
                >
                  {t('circle.inviteCodeLabel')}
                </Text>
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={[styles.inviteCode, { color: colors.primary }]}
                >
                  {selectedCircle.inviteCode}
                </Text>
              </View>
              <Button
                title={t('circle.shareLink')}
                icon="share-2"
                onPress={handleShareInvite}
              />
            </View>
          ) : null}

          <View style={styles.twoBtns}>
            <Button
              title="New circle"
              icon="plus"
              variant="secondary"
              onPress={() => {
                setCircleInput('');
                setCircleModalMode('create');
              }}
              style={styles.halfBtn}
            />
            <Button
              title="Join circle"
              icon="user-plus"
              variant="secondary"
              onPress={() => {
                setCircleInput('');
                setCircleModalMode('join');
              }}
              style={styles.halfBtn}
            />
          </View>
        </Card>

        {/* Members & Roles */}
        <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
          {t('circle.membersSection')} ({members.length})
        </Text>
        <Card padding={Spacing.sm}>
          {members.map((m, idx) => {
            const displayName = nicknames[m.id] || m.fullName;
            const roleBadge = getRoleBadgeStyle(m.role);
            const isSelf = m.id === currentUserId;

            return (
              <React.Fragment key={m.id}>
                {idx > 0 ? <View style={[styles.divider, { backgroundColor: colors.divider }]} /> : null}
                <TouchableOpacity
                  activeOpacity={isSelf ? 1 : 0.78}
                  disabled={isSelf}
                  onPress={() => {
                    hapticService.light();
                    setRoleTargetMember(m);
                  }}
                  accessibilityRole={isSelf ? undefined : 'button'}
                  accessibilityLabel={`${displayName}, ${roleBadge.label}`}
                  style={styles.memberRow}
                >
                  <Avatar
                    name={displayName}
                    avatarUrl={m.avatarUrl}
                    size={44}
                    showOnlineDot
                    isOnline={m.isOnline}
                  />
                  <View style={styles.memberInfoCol}>
                    <Text
                      maxFontSizeMultiplier={1.8}
                      numberOfLines={1}
                      style={[
                        styles.memberName,
                        { color: colors.textMain, fontSize: simpleMode ? 17 : 15 },
                      ]}
                    >
                      {isSelf ? `${displayName} (${t('common.you')})` : displayName}
                    </Text>
                    <View style={styles.memberMetaRow}>
                      <View
                        style={[
                          styles.rolePill,
                          {
                            backgroundColor: roleBadge.bg,
                            borderColor: roleBadge.border,
                          },
                        ]}
                      >
                        <Text
                          maxFontSizeMultiplier={1.4}
                          style={[styles.rolePillText, { color: roleBadge.fg }]}
                        >
                          {roleBadge.label}
                        </Text>
                      </View>
                      <Text
                        maxFontSizeMultiplier={1.4}
                        style={[
                          styles.onlineText,
                          { color: m.isOnline ? colors.success : colors.textMuted },
                        ]}
                      >
                        {m.isOnline ? 'Online' : 'Offline'}
                      </Text>
                    </View>
                  </View>
                  {!isSelf ? (
                    <Icon name="chevron-right" size={18} color={colors.textMuted} />
                  ) : null}
                </TouchableOpacity>
              </React.Fragment>
            );
          })}
        </Card>

        {/* Privacy & Ghost Mode */}
        <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
          {t('circle.privacySection')}
        </Text>
        <Card style={styles.cardGap}>
          <SwitchRow
            icon="eye-off"
            title={t('circle.ghostModeTitle')}
            description={t('circle.ghostModeDesc')}
            value={isSelfInBubble}
            onValueChange={(val) =>
              onToggleGhostMode(val, val ? Number(ghostDuration) : undefined)
            }
          />
          <SegmentedControl
            value={ghostDuration}
            onChange={(val) => {
              setGhostDuration(val);
              if (isSelfInBubble) {
                onToggleGhostMode(true, Number(val));
              }
            }}
            options={[
              { value: '60', label: t('circle.ghost1h') },
              { value: '240', label: t('circle.ghost4h') },
              { value: '0', label: t('circle.ghostUntilOff') },
            ]}
          />
          <Text maxFontSizeMultiplier={2} style={[styles.helperText, { color: colors.textMuted }]}>
            {t('circle.ghostExplanation')}
          </Text>

          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <ListItem
            leadingIcon="trash-2"
            title={t('circle.deleteHistoryTitle')}
            subtitle={t('circle.deleteHistoryDesc')}
            destructive
            onPress={() => setShowDeleteHistoryConfirm(true)}
          />
        </Card>

        {/* Appearance & Ease of Use */}
        <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
          {t('circle.appearanceSection')}
        </Text>
        <Card style={styles.cardGap}>
          <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
            {t('circle.themeLabel')}
          </Text>
          <SegmentedControl
            value={canonicalTheme}
            onChange={(val) => setTheme(val as AppThemeId)}
            options={[
              { value: 'system', label: t('circle.themeSystem') },
              { value: 'light', label: t('circle.themeLight') },
              { value: 'dark', label: t('circle.themeDark') },
            ]}
          />

          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <SwitchRow
            icon="eye"
            title={t('circle.simpleModeTitle')}
            description={t('circle.simpleModeDesc')}
            value={simpleMode}
            onValueChange={setSimpleMode}
          />

          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
            Distance units
          </Text>
          <SegmentedControl
            value={distanceUnit}
            onChange={(val) => distancePreferencesService.setPreferences({ unit: val })}
            options={[
              { value: 'metric', label: 'Kilometers (km)' },
              { value: 'imperial', label: 'Miles (mi)' },
            ]}
          />
        </Card>

        {/* Notifications */}
        <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
          {t('circle.notificationsSection')}
        </Text>
        <Card padding={Spacing.sm}>
          <SwitchRow
            icon="bell"
            title="All notifications"
            value={notifPrefs.enabled}
            onValueChange={(v) => notificationService.updatePreferences({ enabled: v })}
          />
          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <SwitchRow
            icon="map-pin"
            title="Arrival & departure alerts"
            value={notifPrefs.geofenceAlerts}
            onValueChange={(v) => notificationService.updatePreferences({ geofenceAlerts: v })}
          />
          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <SwitchRow
            icon="alert-triangle"
            title="Emergency SOS alerts"
            value={notifPrefs.sosAlerts}
            onValueChange={(v) => notificationService.updatePreferences({ sosAlerts: v })}
          />
          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <SwitchRow
            icon="message-circle"
            title="Family messages"
            value={notifPrefs.chatAlerts}
            onValueChange={(v) => notificationService.updatePreferences({ chatAlerts: v })}
          />
        </Card>

        {/* Features & Account */}
        <Card padding={Spacing.sm}>
          <ListItem
            leadingIcon="grid"
            title={t('circle.featuresCatalog')}
            showChevron
            onPress={onOpenFeaturesCatalog}
          />
          <View style={[styles.divider, { backgroundColor: colors.divider }]} />
          <ListItem
            leadingIcon="log-out"
            title={t('circle.signOut')}
            destructive
            onPress={() => setShowSignOutConfirm(true)}
          />
        </Card>
      </ScrollView>

      {/* Member Actions Modal (Nickname + Roles) */}
      <Modal
        visible={Boolean(roleTargetMember)}
        transparent
        animationType="fade"
        onRequestClose={() => setRoleTargetMember(null)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <Card style={styles.modalCard}>
            <Text maxFontSizeMultiplier={2} style={[styles.modalTitle, { color: colors.textMain }]}>
              {roleTargetMember ? nicknames[roleTargetMember.id] || roleTargetMember.fullName : ''}
            </Text>

            <Button
              title="Set private nickname"
              icon="edit-2"
              variant="secondary"
              fullWidth
              onPress={() => {
                if (roleTargetMember) {
                  setNicknameInput(nicknames[roleTargetMember.id] || '');
                  setNicknameMember(roleTargetMember);
                  setRoleTargetMember(null);
                }
              }}
            />

            {isAdminOrOwner && roleTargetMember && roleTargetMember.role !== 'owner' ? (
              <>
                <Button
                  title={
                    roleTargetMember.role === 'admin'
                      ? t('circle.demoteToMember')
                      : t('circle.promoteToAdmin')
                  }
                  icon="shield"
                  variant="secondary"
                  fullWidth
                  onPress={async () => {
                    const next = roleTargetMember.role === 'admin' ? 'member' : 'admin';
                    await onUpdateMemberRole(roleTargetMember.id, next);
                    setRoleTargetMember(null);
                  }}
                />
                {isOwner ? (
                  <Button
                    title={t('circle.transferOwnership')}
                    icon="award"
                    variant="secondary"
                    fullWidth
                    onPress={async () => {
                      await onUpdateMemberRole(roleTargetMember.id, 'owner');
                      setRoleTargetMember(null);
                    }}
                  />
                ) : null}
                <Button
                  title={t('circle.removeMember')}
                  icon="user-x"
                  variant="danger"
                  fullWidth
                  onPress={() => {
                    const target = roleTargetMember;
                    setRoleTargetMember(null);
                    setConfirmRemoveMember(target);
                  }}
                />
              </>
            ) : null}

            <Button
              title={t('common.close')}
              variant="ghost"
              fullWidth
              onPress={() => setRoleTargetMember(null)}
            />
          </Card>
        </View>
      </Modal>

      {/* Nickname Modal */}
      <Modal
        visible={Boolean(nicknameMember)}
        transparent
        animationType="fade"
        onRequestClose={() => setNicknameMember(null)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <Card style={styles.modalCard}>
            <Text maxFontSizeMultiplier={2} style={[styles.modalTitle, { color: colors.textMain }]}>
              {t('circle.nicknamesTitle')}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.helperText, { color: colors.textMuted }]}>
              {t('circle.nicknamesDesc')}
            </Text>
            <TextInput
              value={nicknameInput}
              onChangeText={setNicknameInput}
              placeholder="e.g. Mom, Grandpa"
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
            <View style={styles.twoBtns}>
              <Button
                title={t('common.cancel')}
                variant="secondary"
                onPress={() => setNicknameMember(null)}
                style={styles.halfBtn}
              />
              <Button
                title={t('common.save')}
                onPress={async () => {
                  if (nicknameMember) {
                    await onUpdateNickname(nicknameMember.id, nicknameInput.trim());
                    setNicknameMember(null);
                  }
                }}
                style={styles.halfBtn}
              />
            </View>
          </Card>
        </View>
      </Modal>

      {/* Create / Join Circle Modal */}
      <Modal
        visible={Boolean(circleModalMode)}
        transparent
        animationType="fade"
        onRequestClose={() => setCircleModalMode(null)}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <Card style={styles.modalCard}>
            <Text maxFontSizeMultiplier={2} style={[styles.modalTitle, { color: colors.textMain }]}>
              {circleModalMode === 'create'
                ? t('auth.createCircleCard')
                : t('auth.joinCircleCard')}
            </Text>
            <TextInput
              value={circleInput}
              onChangeText={setCircleInput}
              placeholder={
                circleModalMode === 'create'
                  ? t('auth.circleNamePlaceholder')
                  : t('auth.inviteCodePlaceholder')
              }
              placeholderTextColor={colors.textMuted}
              autoCapitalize={circleModalMode === 'join' ? 'characters' : 'words'}
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.textMain,
                },
              ]}
            />
            <View style={styles.twoBtns}>
              <Button
                title={t('common.cancel')}
                variant="secondary"
                onPress={() => setCircleModalMode(null)}
                style={styles.halfBtn}
              />
              <Button
                title={circleModalMode === 'create' ? t('auth.createCircleBtn') : t('auth.joinCircleBtn')}
                loading={circleSaving}
                onPress={async () => {
                  if (!circleInput.trim()) return;
                  setCircleSaving(true);
                  try {
                    if (circleModalMode === 'create') {
                      await onCreateCircle(circleInput.trim());
                    } else {
                      await onJoinCircle(circleInput.trim());
                    }
                    setCircleModalMode(null);
                  } catch (e: any) {
                    Alert.alert('Could not complete', e?.message || 'Please check and try again.');
                  } finally {
                    setCircleSaving(false);
                  }
                }}
                style={styles.halfBtn}
              />
            </View>
          </Card>
        </View>
      </Modal>

      {/* Dedicated Circle & Profile Settings Screen */}
      <Modal
        visible={showCircleSettings}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setShowCircleSettings(false)}
      >
        <View
          style={[
            styles.container,
            {
              backgroundColor: colors.background,
              paddingTop: topPad,
              paddingBottom: Math.max(insets.bottom, Spacing.base),
            },
          ]}
        >
          <View style={[styles.settingsHeader, { borderBottomColor: colors.cardBorder }]}>
            <IconButton
              icon="arrow-left"
              accessibilityLabel={t('common.back')}
              onPress={() => setShowCircleSettings(false)}
            />
            <Text maxFontSizeMultiplier={2} style={[styles.settingsTitle, { color: colors.textMain }]}>
              Circle &amp; Profile Settings
            </Text>
          </View>

          <ScrollView contentContainerStyle={styles.settingsScroll}>
            {/* Profile Photo & Name */}
            <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
              Your Profile
            </Text>
            <Card style={styles.cardGap}>
              <ListItem
                title="Change profile photo"
                subtitle="Choose a photo from your device"
                leading={<Avatar name={currentUserName} avatarUrl={currentUserAvatar} size={44} />}
                showChevron
                onPress={handlePickAvatar}
              />
              <View style={[styles.divider, { backgroundColor: colors.divider }]} />
              <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
                Display name
              </Text>
              <TextInput
                value={userNameDraft}
                onChangeText={setUserNameDraft}
                placeholder="Your name"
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
              {onUpdateName ? (
                <Button
                  title="Save name"
                  variant="secondary"
                  loading={savingSettings}
                  onPress={async () => {
                    if (!userNameDraft.trim()) return;
                    setSavingSettings(true);
                    try {
                      await onUpdateName(userNameDraft.trim());
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                />
              ) : null}
            </Card>

            {/* Circle Management */}
            {selectedCircle ? (
              <>
                <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
                  {selectedCircle.name}
                </Text>
                <Card style={styles.cardGap}>
                  {isAdminOrOwner ? (
                    <>
                      <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
                        Circle name
                      </Text>
                      <TextInput
                        value={circleNameDraft}
                        onChangeText={setCircleNameDraft}
                        placeholder="Circle name"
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
                      {onRenameCircle ? (
                        <Button
                          title="Save circle name"
                          loading={savingSettings}
                          onPress={async () => {
                            if (!circleNameDraft.trim()) return;
                            setSavingSettings(true);
                            try {
                              await onRenameCircle(circleNameDraft.trim());
                            } finally {
                              setSavingSettings(false);
                            }
                          }}
                        />
                      ) : null}
                      <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                    </>
                  ) : null}

                  {!isOwner && onLeaveCircle ? (
                    <ListItem
                      leadingIcon="log-out"
                      title="Leave circle"
                      subtitle={`Stop sharing with ${selectedCircle.name}`}
                      destructive
                      onPress={() => setShowLeaveCircleConfirm(true)}
                    />
                  ) : null}

                  {isOwner && onDeleteCircle ? (
                    <ListItem
                      leadingIcon="trash-2"
                      title="Delete circle"
                      subtitle="Permanently remove this circle for everyone"
                      destructive
                      onPress={() => setShowDeleteCircleConfirm(true)}
                    />
                  ) : null}
                </Card>
              </>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <ConfirmDialog
        visible={showLeaveCircleConfirm}
        title="Leave circle?"
        message={`You will no longer see or share locations with "${selectedCircle?.name || 'this circle'}".`}
        confirmLabel="Leave"
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setShowLeaveCircleConfirm(false)}
        onConfirm={async () => {
          setShowLeaveCircleConfirm(false);
          setShowCircleSettings(false);
          await onLeaveCircle?.();
        }}
      />

      <ConfirmDialog
        visible={showDeleteCircleConfirm}
        title="Delete circle?"
        message={`"${selectedCircle?.name || 'This circle'}" and its shared places will be permanently deleted.`}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setShowDeleteCircleConfirm(false)}
        onConfirm={async () => {
          setShowDeleteCircleConfirm(false);
          setShowCircleSettings(false);
          await onDeleteCircle?.();
        }}
      />

      {/* Confirmations */}
      <ConfirmDialog
        visible={showSignOutConfirm}
        title={t('circle.signOutConfirmTitle')}
        message={t('circle.signOutConfirmBody')}
        confirmLabel={t('circle.signOut')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setShowSignOutConfirm(false)}
        onConfirm={() => {
          setShowSignOutConfirm(false);
          onSignOut();
        }}
      />

      <ConfirmDialog
        visible={showDeleteHistoryConfirm}
        title={t('circle.deleteHistoryTitle')}
        message={t('circle.deleteHistoryConfirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setShowDeleteHistoryConfirm(false)}
        onConfirm={async () => {
          setShowDeleteHistoryConfirm(false);
          await onDeleteHistory();
        }}
      />

      <ConfirmDialog
        visible={Boolean(confirmRemoveMember)}
        title={t('circle.removeMember')}
        message={`Remove ${confirmRemoveMember?.fullName || 'this member'} from ${selectedCircle?.name || 'the circle'}?`}
        confirmLabel={t('common.remove')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setConfirmRemoveMember(null)}
        onConfirm={async () => {
          if (confirmRemoveMember) {
            await onRemoveMember(confirmRemoveMember.id);
            setConfirmRemoveMember(null);
          }
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.base,
    paddingBottom: 120,
    gap: Spacing.md,
  },
  heroCard: {
    gap: Spacing.md,
    borderRadius: BorderRadius.cardLarge,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatarEditWrap: {
    position: 'relative',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInfoCol: {
    flex: 1,
    gap: 6,
  },
  heroName: {
    fontWeight: '800',
  },
  heroBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  heroCircleName: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  rolePillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  circleChips: {
    gap: Spacing.sm,
  },
  circleChip: {
    minHeight: 40,
    paddingHorizontal: Spacing.base,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: Spacing.xs,
    paddingHorizontal: 4,
  },
  cardGap: {
    gap: Spacing.md,
  },
  invitePassBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
  },
  invitePassLeft: {
    gap: 2,
  },
  inviteLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  inviteCode: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  twoBtns: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  halfBtn: {
    flex: 1,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.xs,
    minHeight: 62,
  },
  memberInfoCol: {
    flex: 1,
    gap: 4,
  },
  memberName: {
    fontWeight: '700',
  },
  memberMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  onlineText: {
    fontSize: 12,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    marginHorizontal: Spacing.xs,
  },
  helperText: {
    fontSize: 13,
    lineHeight: 19,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  settingsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
  },
  settingsTitle: {
    fontSize: 19,
    fontWeight: '800',
  },
  settingsScroll: {
    padding: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    gap: Spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: BorderRadius.input,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    fontSize: 15,
  },
});
