import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Platform,
  StatusBar,
  Modal,
  Image,
  TouchableWithoutFeedback,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Shadows, Spacing } from '../theme/layout';
import {
  AnimatedActivityIcon,
  Avatar,
  Banner,
  BottomSheet,
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  IconName,
  ListItem,
  MemberCardSkeleton,
  SnapPoint,
} from '../ui';
import { SOSHoldButton } from '../ui/SOSHoldButton';
import { useTranslation } from '../i18n';
import { Circle } from '../models/Circle';
import {
  MemberData,
  formatLastSeenTime,
  getUnifiedMemberStatus,
} from '../models/Member';
import { MapStyleConfig, ALL_MAP_STYLES } from '../models/MapStyle';
import { MapView, MapViewRef, MapViewportInfo } from '../components/MapView';
import { DynamicMemberRadar } from '../components/DynamicMemberRadar';
import { distancePreferencesService } from '../services/DistancePreferencesService';
import { authService } from '../services/AuthService';
import { formatLocalTime } from '../utils/dateUtils';
import {
  calculateDistanceMeters,
  formatDistance,
  getMemberDistanceDisplay,
  NEARBY_THRESHOLD_METERS,
} from '../utils/distance';
import { hapticService } from '../services/HapticService';

export interface MapTabViewProps {
  mapRef: React.RefObject<MapViewRef | null>;
  currentUserId: string;
  circles: Circle[];
  selectedCircle: Circle | null;
  backendUrl?: string;
  members: MemberData[];
  isLoadingMembers?: boolean;
  isOffline?: boolean;
  nicknames: Record<string, string>;
  myPosition: {
    latitude: number;
    longitude: number;
    heading: number;
    speed?: number;
  } | null;
  activeMapStyle: MapStyleConfig;
  savedPlaces: any[];
  isSelfInBubble: boolean;
  selectedMember: MemberData | null;
  mapViewport: MapViewportInfo | null;
  favoriteMemberIds: string[];
  activeTimelineRouteUser: string | null;
  onViewportChange: (vp: MapViewportInfo) => void;
  onSelectMember: (member: MemberData | null) => void;
  onSelectCircle: (circle: Circle) => void;
  onCirclePress: () => void;
  onRecenter: () => void;
  onSelectMapStyle: (style: MapStyleConfig) => void;
  onTriggerSOS: () => void;
  onMessageMember: (member: MemberData) => void;
  onHistoryMember: (member: MemberData) => void;
  onCheckInMember: (member: MemberData) => void;
  onToggleFavorite?: (member: MemberData) => void;
  onShareLocationToMember?: (member: MemberData) => void;
  onInvitePress: () => void;
}

export const MapTabView: React.FC<MapTabViewProps> = ({
  mapRef,
  currentUserId,
  circles = [],
  selectedCircle,
  backendUrl,
  members,
  isLoadingMembers = false,
  isOffline = false,
  nicknames,
  myPosition,
  activeMapStyle,
  savedPlaces,
  isSelfInBubble,
  selectedMember,
  mapViewport,
  favoriteMemberIds,
  onViewportChange,
  onSelectMember,
  onSelectCircle,
  onCirclePress,
  onRecenter,
  onSelectMapStyle,
  onTriggerSOS,
  onMessageMember,
  onHistoryMember,
  onCheckInMember,
  onToggleFavorite,
  onShareLocationToMember,
  onInvitePress,
}) => {
  const { colors, isDark, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const topOffset =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.xs;

  const [sheetSnap, setSheetSnap] = useState<SnapPoint>('peek');
  const [showStylesModal, setShowStylesModal] = useState(false);
  const [showCirclePicker, setShowCirclePicker] = useState(false);
  const [profileTimeline, setProfileTimeline] = useState<Array<{
    id: string;
    type: 'stop' | 'trip';
    title: string;
    time: string;
    meta?: string;
  }>>([]);
  const [profileDrive, setProfileDrive] = useState<{
    score: number | null;
    tripsCount: number;
    eventsCount: number;
  } | null>(null);
  const [loadingProfileExtras, setLoadingProfileExtras] = useState(false);
  const distPrefs = distancePreferencesService.getPreferencesSync();
  const unit = distPrefs.unit;

  useEffect(() => {
    if (!selectedMember || !selectedCircle?.id || !backendUrl) {
      setProfileTimeline([]);
      setProfileDrive(null);
      return;
    }
    let cancelled = false;
    setLoadingProfileExtras(true);

    const todayStr = new Date().toISOString().split('T')[0];
    const httpUrl = backendUrl.replace(/^ws(s?):\/\//i, 'http$1://');
    const session = authService.getSession();

    const fetchTimeline = fetch(
      `${httpUrl}/api/circles/${selectedCircle.id}/members/${selectedMember.id}/timeline?date=${todayStr}`,
      { headers: session ? { 'x-user-id': session.userId } : {} }
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const fetchDrive = authService
      .fetchDriverReport(backendUrl, selectedCircle.id, selectedMember.id)
      .catch(() => null);

    Promise.all([fetchTimeline, fetchDrive]).then(([tlData, drvData]) => {
      if (cancelled) return;
      const items: Array<{
        id: string;
        type: 'stop' | 'trip';
        title: string;
        time: string;
        meta?: string;
        ts: number;
      }> = [];

      if (tlData) {
        for (const s of Array.isArray(tlData.stops) ? tlData.stops : []) {
          const tStr = s.arrivedAt || s.createdAt;
          items.push({
            id: `s_${s.id || tStr}`,
            type: 'stop',
            title: s.placeName || s.address || 'Stopped',
            time: tStr ? formatLocalTime(new Date(tStr)) : '',
            meta: s.durationMinutes ? `${Math.round(s.durationMinutes)}m` : undefined,
            ts: tStr ? new Date(tStr).getTime() : 0,
          });
        }
        for (const tr of Array.isArray(tlData.trips) ? tlData.trips : []) {
          const tStr = tr.startTime || tr.createdAt;
          items.push({
            id: `t_${tr.id || tStr}`,
            type: 'trip',
            title: tr.endAddress || 'Drive',
            time: tStr ? formatLocalTime(new Date(tStr)) : '',
            meta:
              typeof tr.distanceMeters === 'number'
                ? formatDistance(tr.distanceMeters, unit)
                : undefined,
            ts: tStr ? new Date(tStr).getTime() : 0,
          });
        }
        items.sort((a, b) => b.ts - a.ts);
      }
      setProfileTimeline(items.slice(0, 3));

      if (drvData) {
        const eventsCount =
          Number(drvData.speeding?.count || 0) +
          Number(drvData.distracted?.count || 0) +
          Number(drvData.rapidAccel?.count || 0) +
          Number(drvData.hardBraking?.count || 0) +
          Number(drvData.harshCornering?.count || 0);
        const rawScore = drvData.weeklyScore ?? drvData.safetyScore ?? null;
        setProfileDrive({
          score: typeof rawScore === 'number' ? Math.round(rawScore) : null,
          tripsCount: Array.isArray(drvData.trips) ? drvData.trips.length : Number(drvData.totalTrips || 0),
          eventsCount,
        });
      } else {
        setProfileDrive(null);
      }
      setLoadingProfileExtras(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedMember?.id, selectedCircle?.id, backendUrl, unit]);

  const getDisplayName = (m: MemberData) => nicknames[m.id] || m.fullName;

  const selfLat =
    myPosition?.latitude ||
    members.find((m) => m.id === currentUserId)?.latitude;
  const selfLng =
    myPosition?.longitude ||
    members.find((m) => m.id === currentUserId)?.longitude;

  const resolveMemberBadge = (m: MemberData, isMoving: boolean, statusLabel: string) => {
    if (m.id === currentUserId && isSelfInBubble) {
      return {
        isPill: true,
        icon: 'eye-off' as IconName,
        text: t('map.ghostModeOn'),
        fg: colors.accent,
        bg: colors.accentSoft,
        border: colors.accent,
      };
    }
    if (isMoving) {
      return {
        isPill: true,
        icon: 'navigation' as IconName,
        text: statusLabel,
        fg: colors.moving,
        bg: colors.movingLight,
        border: colors.moving,
      };
    }

    // Check saved places proximity
    if (m.latitude && m.longitude && savedPlaces?.length) {
      for (const p of savedPlaces) {
        if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number') continue;
        const d = calculateDistanceMeters(m.latitude, m.longitude, p.latitude, p.longitude);
        if (d <= (p.radiusMeters || 200)) {
          const isHome = (p.name || '').toLowerCase().includes('home') || p.category === 'home';
          return {
            isPill: true,
            icon: (isHome ? 'home' : 'map-pin') as IconName,
            text: isHome ? 'At Home' : `At ${p.name}`,
            fg: isHome ? colors.success : colors.primary,
            bg: isHome ? colors.successSoft : colors.primaryLight,
            border: isHome ? colors.success : colors.primaryBorder,
          };
        }
      }
    }

    const shortAddr = (m.resolvedAddress || '').split(',')[0].trim();
    if (shortAddr) {
      return {
        isPill: false,
        icon: 'map-pin' as IconName,
        text: shortAddr,
        fg: colors.textSecondary,
        bg: 'transparent',
        border: 'transparent',
      };
    }

    return {
      isPill: false,
      icon: (m.isOnline ? 'check-circle' : 'wifi-off') as IconName,
      text: m.isOnline ? 'Online' : 'Offline',
      fg: colors.textMuted,
      bg: 'transparent',
      border: 'transparent',
    };
  };

  const getDistanceInfo = (m: MemberData) => {
    if (m.id === currentUserId || !selfLat || !selfLng || !m.latitude || !m.longitude) {
      return null;
    }
    return getMemberDistanceDisplay(selfLat, selfLng, m.latitude, m.longitude, distPrefs);
  };

  const getBatteryTone = (level?: number | null, charging?: boolean) => {
    if (charging) return colors.batteryCharging;
    if (level == null) return colors.textMuted;
    if (level <= 20) return colors.batteryLow;
    if (level <= 50) return colors.batteryMed;
    return colors.batteryHigh;
  };

  const otherMembersCount = Math.max(0, members.length - 1);
  const compactStatus = isSelfInBubble
    ? t('map.ghostModeOn')
    : `${otherMembersCount} live`;

  const openDirections = (m: MemberData) => {
    if (!m.latitude || !m.longitude) return;
    const url =
      Platform.OS === 'ios'
        ? `maps://?daddr=${m.latitude},${m.longitude}`
        : `https://www.google.com/maps/dir/?api=1&destination=${m.latitude},${m.longitude}`;
    Linking.openURL(url).catch(() => {});
  };

  const callMember = (m: MemberData) => {
    if (m.phone && m.phone.trim().length > 0) {
      Linking.openURL(`tel:${m.phone.trim()}`).catch(() => {});
    } else {
      Alert.alert(
        'Phone Number Unavailable',
        `${getDisplayName(m)} has not added a phone number to their profile yet.`
      );
    }
  };

  const quickActions: Array<{
    id: string;
    label: string;
    icon: IconName;
    primary?: boolean;
    onPress: (m: MemberData) => void;
  }> = useMemo(
    () => [
      {
        id: 'call',
        label: 'Call',
        icon: 'phone',
        primary: true,
        onPress: callMember,
      },
      {
        id: 'msg',
        label: t('map.actions.message'),
        icon: 'message-circle',
        onPress: onMessageMember,
      },
      {
        id: 'dir',
        label: t('map.actions.directions'),
        icon: 'navigation',
        onPress: openDirections,
      },
      {
        id: 'check',
        label: t('map.actions.checkIn'),
        icon: 'check-circle',
        onPress: onCheckInMember,
      },
    ],
    [t, onMessageMember, onCheckInMember]
  );

  return (
    <View style={styles.container}>
      {/* Full-bleed Map */}
      <MapView
        ref={mapRef}
        members={members}
        currentUserId={currentUserId}
        myPosition={myPosition}
        mapStyle={activeMapStyle}
        places={savedPlaces}
        selectedMemberId={selectedMember?.id || null}
        onMemberPress={(m: MemberData) => {
          onSelectMember(m);
          setSheetSnap('half');
        }}
        onMapPress={() => {
          if (selectedMember) {
            onSelectMember(null);
            setSheetSnap('peek');
          }
        }}
        onViewportChange={onViewportChange}
      />

      {/* Compact Off-screen Member Radar */}
      <DynamicMemberRadar
        members={members}
        currentUserId={currentUserId}
        viewport={mapViewport}
        userLocation={myPosition}
        favoriteMemberIds={favoriteMemberIds}
        nicknames={nicknames}
        selectedMemberId={selectedMember?.id || null}
        isSheetExpanded={sheetSnap === 'full'}
        onSelectMember={(m) => {
          onSelectMember(m);
          if (m.latitude && m.longitude) {
            mapRef.current?.animateToPosition(m.latitude, m.longitude, 15.5);
          }
          setSheetSnap('half');
        }}
      />

      {/* Single-line Top Status Bar */}
      <View style={[styles.topOverlay, { top: topOffset }]} pointerEvents="box-none">
        <View style={styles.topRow} pointerEvents="box-none">
          <TouchableOpacity
            onPress={() => {
              hapticService.light();
              setShowCirclePicker(true);
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`${selectedCircle?.name || 'Circle'}, ${compactStatus}`}
            style={[
              styles.statusPill,
              {
                backgroundColor: colors.glassSurface,
                borderColor: isSelfInBubble ? colors.accent : colors.glassBorder,
              },
              Shadows.floating,
            ]}
          >
            {Platform.OS !== 'web' ? (
              <BlurView
                intensity={colors.blurIntensity}
                tint={isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isSelfInBubble ? colors.accent : colors.success },
              ]}
            />
            <Text
              maxFontSizeMultiplier={1.6}
              numberOfLines={1}
              style={[styles.circleTitle, { color: colors.textMain }]}
            >
              {selectedCircle?.name || 'CareRing'}
            </Text>
            <Text
              maxFontSizeMultiplier={1.5}
              numberOfLines={1}
              style={[
                styles.sharingSub,
                { color: isSelfInBubble ? colors.accent : colors.textMuted },
              ]}
            >
              · {compactStatus}
            </Text>
            <Icon name="chevron-down" size={15} color={colors.textMuted} />
          </TouchableOpacity>

          <IconButton
            icon="crosshair"
            frosted
            accessibilityLabel={t('map.recenter')}
            onPress={onRecenter}
          />
        </View>

        {isOffline ? (
          <View style={styles.bannerWrap}>
            <Banner message={t('common.offlineBanner')} tone="warning" />
          </View>
        ) : null}
      </View>

      {/* Right Controls: Map Layers + Hold SOS */}
      {sheetSnap !== 'full' ? (
        <View
          style={[
            styles.rightOverlay,
            { bottom: selectedMember ? 330 : 104 },
          ]}
          pointerEvents="box-none"
        >
          <IconButton
            icon="layers"
            frosted
            accessibilityLabel={t('map.mapStyles')}
            onPress={() => setShowStylesModal(true)}
          />
          <SOSHoldButton onTriggered={onTriggerSOS} />
        </View>
      ) : null}

      {/* Improved Classic Bottom Sheet: Family List Cards & Profile Details */}
      <BottomSheet
        snapPoint={sheetSnap}
        onSnapChange={(nextSnap) => {
          setSheetSnap(nextSnap);
          if (nextSnap === 'peek' && selectedMember) {
            onSelectMember(null);
          }
        }}
        peekHeight={simpleMode ? 104 : 88}
        halfHeight={selectedMember ? 276 : 360}
        allowOverflow={Boolean(selectedMember)}
        header={
          selectedMember ? (
            // ── IMPROVED CLASSIC PROFILE HEADER ──
            (() => {
              const status = getUnifiedMemberStatus(selectedMember, {
                isSelf: selectedMember.id === currentUserId,
                unit,
              });
              const battColor = getBatteryTone(
                selectedMember.batteryLevel,
                selectedMember.isCharging
              );
              return (
                <View style={styles.profileHeaderCentered}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      if (selectedMember.latitude && selectedMember.longitude) {
                        mapRef.current?.animateToPosition(
                          selectedMember.latitude,
                          selectedMember.longitude,
                          16
                        );
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Center on ${getDisplayName(selectedMember)}`}
                    style={[
                      styles.overflowAvatarRing,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.card,
                      },
                      Shadows.floating,
                    ]}
                  >
                    <Avatar
                      name={getDisplayName(selectedMember)}
                      avatarUrl={selectedMember.avatarUrl}
                      size={68}
                      statusTone={status.tone}
                      showOnlineDot
                      isOnline={selectedMember.isOnline}
                    />
                  </TouchableOpacity>

                  <Text
                    maxFontSizeMultiplier={2}
                    numberOfLines={1}
                    style={[styles.profileNameCentered, { color: colors.textMain }]}
                  >
                    {getDisplayName(selectedMember)}
                  </Text>

                  <View style={styles.profileMetaRowCentered}>
                    <Icon name="clock" size={12} color={colors.textMuted} />
                    <Text
                      maxFontSizeMultiplier={1.6}
                      numberOfLines={1}
                      style={[styles.profileSince, { color: colors.textMuted }]}
                    >
                      {status.sinceText}
                    </Text>
                    <View
                      style={[
                        styles.batteryPill,
                        {
                          backgroundColor: colors.surfaceSubtle,
                          borderColor: colors.cardBorder,
                        },
                      ]}
                    >
                      <Icon
                        name={selectedMember.isCharging ? 'zap' : 'battery'}
                        size={11}
                        color={battColor}
                      />
                      <Text
                        maxFontSizeMultiplier={1.4}
                        style={[styles.batteryText, { color: colors.textMain }]}
                      >
                        {selectedMember.batteryLevel ?? 100}%
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })()
          ) : (
            <View style={styles.sheetHeaderRow}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.sheetTitle, { color: colors.textMain }]}
              >
                {t('map.familyMembers')}
              </Text>
              <View style={[styles.countPill, { backgroundColor: colors.primaryLight }]}>
                <Text maxFontSizeMultiplier={1.5} style={[styles.countText, { color: colors.primary }]}>
                  {members.length}
                </Text>
              </View>
            </View>
          )
        }
      >
        <ScrollView contentContainerStyle={styles.sheetBody}>
          {selectedMember ? (
            // ── IMPROVED CLASSIC PROFILE DETAILS ──
            (() => {
              const status = getUnifiedMemberStatus(selectedMember, {
                isSelf: selectedMember.id === currentUserId,
                unit,
              });
              const badge = resolveMemberBadge(selectedMember, status.isMoving, status.label);
              const distInfo = getDistanceInfo(selectedMember);
              const isNearby =
                distInfo && (distInfo.isNearby || distInfo.rawMeters <= NEARBY_THRESHOLD_METERS);

              return (
                <View style={styles.detailCol}>
                  {/* Location & Proximity Info Card */}
                  <View
                    style={[
                      styles.infoCard,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.cardBorder,
                      },
                    ]}
                  >
                    <View style={styles.infoRow}>
                      <View style={[styles.infoIconBox, { backgroundColor: status.isMoving ? colors.movingLight : colors.primaryLight }]}>
                        <AnimatedActivityIcon
                          activityType={status.activity?.type || selectedMember.activityType}
                          isMoving={status.isMoving}
                          isHome={badge.icon === 'home'}
                          size={18}
                          color={status.isMoving ? colors.moving : colors.primary}
                        />
                      </View>
                      <View style={styles.infoTextCol}>
                        <Text
                          maxFontSizeMultiplier={2}
                          numberOfLines={1}
                          style={[styles.infoTitle, { color: colors.textMain }]}
                        >
                          {badge.isPill ? badge.text : selectedMember.resolvedAddress || t('common.unknownLocation')}
                        </Text>
                        {selectedMember.resolvedAddress ? (
                          <Text
                            maxFontSizeMultiplier={1.8}
                            numberOfLines={1}
                            style={[styles.infoSub, { color: colors.textMuted }]}
                          >
                            {selectedMember.resolvedAddress}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {distInfo ? (
                      <View
                        style={[
                          styles.proximityStrip,
                          {
                            backgroundColor: isNearby ? colors.successSoft : colors.card,
                            borderColor: isNearby ? colors.success : colors.cardBorder,
                          },
                        ]}
                      >
                        <Icon
                          name={isNearby ? 'check-circle' : 'navigation'}
                          size={13}
                          color={isNearby ? colors.success : colors.primary}
                        />
                        <Text
                          maxFontSizeMultiplier={1.6}
                          style={[
                            styles.proximityText,
                            { color: isNearby ? colors.success : colors.textSecondary },
                          ]}
                        >
                          {isNearby
                            ? 'Nearby with you'
                            : `${distInfo.compactDistance} away${distInfo.etaText ? ` · ~${distInfo.etaText}` : ''}`}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* 4 Action Pills */}
                  <View style={styles.actionsRow}>
                    {quickActions.map((act) => (
                      <TouchableOpacity
                        key={act.id}
                        activeOpacity={0.82}
                        onPress={() => {
                          hapticService.light();
                          act.onPress(selectedMember);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={act.label}
                        style={[
                          styles.actionTile,
                          {
                            backgroundColor: act.primary ? colors.primary : colors.card,
                            borderColor: act.primary ? colors.primary : colors.cardBorder,
                          },
                        ]}
                      >
                        <Icon
                          name={act.icon}
                          size={18}
                          color={act.primary ? '#FFFFFF' : colors.primary}
                        />
                        <Text
                          maxFontSizeMultiplier={1.5}
                          numberOfLines={1}
                          style={[
                            styles.actionLabel,
                            { color: act.primary ? '#FFFFFF' : colors.textMain },
                          ]}
                        >
                          {act.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Recommended Quick Options */}
                  {selectedMember.id !== currentUserId ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.recommendedRow}
                    >
                      {onToggleFavorite ? (
                        <TouchableOpacity
                          activeOpacity={0.82}
                          onPress={() => {
                            hapticService.light();
                            onToggleFavorite(selectedMember);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={
                            favoriteMemberIds.includes(selectedMember.id)
                              ? 'Pinned on Radar'
                              : 'Pin to Radar'
                          }
                          style={[
                            styles.recChip,
                            {
                              backgroundColor: favoriteMemberIds.includes(selectedMember.id)
                                ? colors.warningSoft
                                : colors.surfaceSubtle,
                              borderColor: favoriteMemberIds.includes(selectedMember.id)
                                ? colors.warning
                                : colors.cardBorder,
                            },
                          ]}
                        >
                          <Icon
                            name="star"
                            size={14}
                            color={
                              favoriteMemberIds.includes(selectedMember.id)
                                ? colors.warning
                                : colors.textSecondary
                            }
                          />
                          <Text
                            maxFontSizeMultiplier={1.5}
                            style={[styles.recChipText, { color: colors.textMain }]}
                          >
                            {favoriteMemberIds.includes(selectedMember.id)
                              ? 'Pinned on Radar'
                              : 'Pin to Radar'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}

                      {onShareLocationToMember ? (
                        <TouchableOpacity
                          activeOpacity={0.82}
                          onPress={() => {
                            hapticService.light();
                            onShareLocationToMember(selectedMember);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Send my location"
                          style={[
                            styles.recChip,
                            {
                              backgroundColor: colors.surfaceSubtle,
                              borderColor: colors.cardBorder,
                            },
                          ]}
                        >
                          <Icon name="map-pin" size={14} color={colors.primary} />
                          <Text
                            maxFontSizeMultiplier={1.5}
                            style={[styles.recChipText, { color: colors.textMain }]}
                          >
                            Send my location
                          </Text>
                        </TouchableOpacity>
                      ) : null}

                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => {
                          hapticService.light();
                          onHistoryMember(selectedMember);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="View History"
                        style={[
                          styles.recChip,
                          {
                            backgroundColor: colors.surfaceSubtle,
                            borderColor: colors.cardBorder,
                          },
                        ]}
                      >
                        <Icon name="clock" size={14} color={colors.accent} />
                        <Text
                          maxFontSizeMultiplier={1.5}
                          style={[styles.recChipText, { color: colors.textMain }]}
                        >
                          History
                        </Text>
                      </TouchableOpacity>
                    </ScrollView>
                  ) : null}

                  {/* Movement Timeline Hero Row */}
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      hapticService.light();
                      onHistoryMember(selectedMember);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Movement Timeline"
                    style={[
                      styles.timelineHero,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.cardBorder,
                      },
                    ]}
                  >
                    <View style={[styles.timelineIcon, { backgroundColor: colors.primaryLight }]}>
                      <Icon name="clock" size={18} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text maxFontSizeMultiplier={1.8} style={[styles.timelineTitle, { color: colors.textMain }]}>
                        Movement Timeline
                      </Text>
                      <Text maxFontSizeMultiplier={1.6} style={[styles.timelineSub, { color: colors.textMuted }]}>
                        Routes, stops &amp; trip replay
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={18} color={colors.textMuted} />
                  </TouchableOpacity>

                  {/* Today's Movement (Compact Daily Timeline Preview) */}
                  <View
                    style={[
                      styles.infoCard,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.cardBorder,
                      },
                    ]}
                  >
                    <View style={styles.sectionMiniHeader}>
                      <Text maxFontSizeMultiplier={1.6} style={[styles.sectionMiniTitle, { color: colors.textMain }]}>
                        Today&apos;s Movement
                      </Text>
                      <TouchableOpacity onPress={() => onHistoryMember(selectedMember)}>
                        <Text maxFontSizeMultiplier={1.6} style={[styles.sectionMiniLink, { color: colors.primary }]}>
                          View all
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {loadingProfileExtras ? (
                      <Text maxFontSizeMultiplier={1.6} style={[styles.infoSub, { color: colors.textMuted }]}>
                        Loading today&apos;s stops &amp; trips…
                      </Text>
                    ) : profileTimeline.length === 0 ? (
                      <Text maxFontSizeMultiplier={1.6} style={[styles.infoSub, { color: colors.textMuted }]}>
                        No stops or trips recorded today yet.
                      </Text>
                    ) : (
                      profileTimeline.map((item, idx) => (
                        <View
                          key={item.id}
                          style={[
                            styles.miniTimelineRow,
                            idx > 0 && { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8 },
                          ]}
                        >
                          <View
                            style={[
                              styles.miniDot,
                              {
                                backgroundColor:
                                  item.type === 'trip' ? colors.primary : colors.success,
                              },
                            ]}
                          />
                          <Text
                            maxFontSizeMultiplier={1.6}
                            numberOfLines={1}
                            style={[styles.miniTimelineTitle, { color: colors.textMain }]}
                          >
                            {item.title}
                          </Text>
                          <Text
                            maxFontSizeMultiplier={1.5}
                            style={[styles.miniTimelineMeta, { color: colors.textMuted }]}
                          >
                            {[item.meta, item.time].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>

                  {/* Driving Record Card */}
                  {profileDrive ? (
                    <View
                      style={[
                        styles.infoCard,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.cardBorder,
                        },
                      ]}
                    >
                      <View style={styles.sectionMiniHeader}>
                        <Text maxFontSizeMultiplier={1.6} style={[styles.sectionMiniTitle, { color: colors.textMain }]}>
                          Driving Record (7d)
                        </Text>
                        <Text
                          maxFontSizeMultiplier={1.6}
                          style={[
                            styles.driveScoreBadge,
                            {
                              color:
                                profileDrive.score === null
                                  ? colors.textMuted
                                  : profileDrive.score >= 85
                                  ? colors.success
                                  : profileDrive.score >= 65
                                  ? colors.warning
                                  : colors.danger,
                            },
                          ]}
                        >
                          {profileDrive.score !== null ? `${profileDrive.score}/100` : 'No score yet'}
                        </Text>
                      </View>
                      <View style={styles.driveStatsRow}>
                        <View style={[styles.driveStatBox, { backgroundColor: colors.surfaceSubtle }]}>
                          <Icon name="navigation" size={14} color={colors.primary} />
                          <Text maxFontSizeMultiplier={1.6} style={[styles.driveStatVal, { color: colors.textMain }]}>
                            {profileDrive.tripsCount} trips
                          </Text>
                        </View>
                        <View style={[styles.driveStatBox, { backgroundColor: colors.surfaceSubtle }]}>
                          <Icon
                            name="shield"
                            size={14}
                            color={profileDrive.eventsCount === 0 ? colors.success : colors.warning}
                          />
                          <Text maxFontSizeMultiplier={1.6} style={[styles.driveStatVal, { color: colors.textMain }]}>
                            {profileDrive.eventsCount} events
                          </Text>
                        </View>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })()
          ) : isLoadingMembers ? (
            <MemberCardSkeleton count={3} />
          ) : members.length <= 1 ? (
            <EmptyState
              icon="users"
              title={t('map.noMembersTitle')}
              body={t('map.noMembersBody')}
              actionLabel={t('map.inviteNow')}
              onAction={onInvitePress}
            />
          ) : (
            // ── IMPROVED CLASSIC FAMILY LIST CARDS ──
            members.map((m) => {
              const isSelf = m.id === currentUserId;
              const status = getUnifiedMemberStatus(m, { isSelf, unit });
              const badge = resolveMemberBadge(m, status.isMoving, status.label);
              const distInfo = getDistanceInfo(m);
              const battColor = getBatteryTone(m.batteryLevel, m.isCharging);
              const displayName = getDisplayName(m);

              return (
                <TouchableOpacity
                  key={m.id}
                  activeOpacity={0.86}
                  onPress={() => {
                    hapticService.light();
                    onSelectMember(m);
                    if (m.latitude && m.longitude) {
                      mapRef.current?.animateToPosition(m.latitude, m.longitude, 15.5);
                    }
                    setSheetSnap('half');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${displayName}, ${badge.text}`}
                  style={[
                    styles.memberCard,
                    {
                      backgroundColor: colors.tileBg,
                      borderColor: isSelf ? colors.primaryBorder : colors.tileBorder,
                    },
                    Shadows.card,
                  ]}
                >
                  <Avatar
                    name={displayName}
                    avatarUrl={m.avatarUrl}
                    size={46}
                    statusTone={status.tone}
                    showOnlineDot
                    isOnline={m.isOnline}
                  />

                  <View style={styles.memberCardMid}>
                    <Text
                      maxFontSizeMultiplier={1.8}
                      numberOfLines={1}
                      style={[styles.memberCardName, { color: colors.textMain }]}
                    >
                      {isSelf ? `${displayName} (${t('common.you')})` : displayName}
                    </Text>

                    {badge.isPill ? (
                      <View
                        style={[
                          styles.statusTag,
                          {
                            backgroundColor: badge.bg,
                            borderColor: badge.border,
                          },
                        ]}
                      >
                        <AnimatedActivityIcon
                          activityType={status.activity?.type || m.activityType}
                          isMoving={status.isMoving}
                          isHome={badge.icon === 'home'}
                          size={11}
                          color={badge.fg}
                        />
                        <Text
                          maxFontSizeMultiplier={1.5}
                          numberOfLines={1}
                          style={[styles.statusTagText, { color: badge.fg }]}
                        >
                          {badge.text}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.plainAddrRow}>
                        <Icon name={badge.icon} size={11} color={badge.fg} />
                        <Text
                          maxFontSizeMultiplier={1.5}
                          numberOfLines={1}
                          style={[styles.plainAddrText, { color: badge.fg }]}
                        >
                          {badge.text}
                        </Text>
                      </View>
                    )}

                    <Text
                      maxFontSizeMultiplier={1.5}
                      numberOfLines={1}
                      style={[styles.memberCardSince, { color: colors.textMuted }]}
                    >
                      {distInfo?.compactDistance ? `${distInfo.compactDistance} · ` : ''}
                      {status.sinceText}
                    </Text>
                  </View>

                  <View style={styles.memberCardRight}>
                    <View
                      style={[
                        styles.batteryPill,
                        {
                          backgroundColor: colors.surfaceSubtle,
                          borderColor: colors.cardBorder,
                        },
                      ]}
                    >
                      <Icon
                        name={m.isCharging ? 'zap' : 'battery'}
                        size={11}
                        color={battColor}
                      />
                      <Text
                        maxFontSizeMultiplier={1.4}
                        style={[styles.batteryText, { color: colors.textMain }]}
                      >
                        {m.batteryLevel ?? 100}%
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      </BottomSheet>

      {/* Clean Circle Switcher Bottom Sheet */}
      <Modal
        visible={showCirclePicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCirclePicker(false)}
      >
        <TouchableWithoutFeedback onPress={() => setShowCirclePicker(false)}>
          <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.stylesSheet,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.cardBorder,
                  },
                  Shadows.floating,
                ]}
              >
                <View style={[styles.sheetHandle, { backgroundColor: colors.divider }]} />
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.modalTitle, { color: colors.textMain }]}
                >
                  Switch Circle
                </Text>

                {circles.map((c) => {
                  const active = c.id === selectedCircle?.id;
                  return (
                    <ListItem
                      key={c.id}
                      title={c.name}
                      subtitle={`${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'} · ${c.role}`}
                      leadingIcon="users"
                      leadingIconColor={active ? colors.primary : colors.textMuted}
                      trailing={
                        active ? (
                          <Icon name="check" size={18} color={colors.primary} />
                        ) : null
                      }
                      onPress={() => {
                        setShowCirclePicker(false);
                        if (!active) {
                          onSelectCircle(c);
                        }
                      }}
                    />
                  );
                })}

                <Button
                  title="Manage, create or join circle"
                  icon="plus-circle"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    setShowCirclePicker(false);
                    onCirclePress();
                  }}
                />
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Enhanced Visual Map Style Sheet Modal */}
      <Modal
        visible={showStylesModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowStylesModal(false)}
      >
        <TouchableWithoutFeedback onPress={() => setShowStylesModal(false)}>
          <View style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.stylesSheet,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.cardBorder,
                  },
                  Shadows.floating,
                ]}
              >
                <View style={[styles.sheetHandle, { backgroundColor: colors.divider }]} />
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.modalTitle, { color: colors.textMain }]}
                >
                  {t('map.mapStyles')}
                </Text>

                <View style={styles.styleGrid}>
                  {ALL_MAP_STYLES.map((st) => {
                    const active = activeMapStyle.id === st.id;
                    return (
                      <TouchableOpacity
                        key={st.id}
                        activeOpacity={0.85}
                        onPress={() => {
                          hapticService.light();
                          onSelectMapStyle(st);
                          setShowStylesModal(false);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={st.name}
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.styleCard,
                          {
                            backgroundColor: active
                              ? colors.primaryLight
                              : colors.surfaceSubtle,
                            borderColor: active ? colors.primary : colors.cardBorder,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                      >
                        <View style={styles.styleThumbWrap}>
                          {st.previewThumbnail ? (
                            <Image
                              source={{ uri: st.previewThumbnail }}
                              style={styles.styleThumb}
                              resizeMode="cover"
                            />
                          ) : (
                            <View
                              style={[
                                styles.styleThumb,
                                {
                                  backgroundColor: colors.primaryLight,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                },
                              ]}
                            >
                              <Icon name="map" size={24} color={colors.primary} />
                            </View>
                          )}
                          {active ? (
                            <View
                              style={[
                                styles.styleCheckBadge,
                                { backgroundColor: colors.primary },
                              ]}
                            >
                              <Icon name="check" size={12} color="#FFFFFF" />
                            </View>
                          ) : null}
                        </View>
                        <Text
                          maxFontSizeMultiplier={1.6}
                          numberOfLines={1}
                          style={[
                            styles.styleCardName,
                            { color: active ? colors.primary : colors.textMain },
                          ]}
                        >
                          {st.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    gap: Spacing.xs + 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  statusPill: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    overflow: 'hidden',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  circleTitle: {
    fontSize: 14,
    fontWeight: '800',
    flexShrink: 1,
  },
  sharingSub: {
    fontSize: 12,
    fontWeight: '600',
  },
  bannerWrap: {
    paddingHorizontal: Spacing.md,
  },
  rightOverlay: {
    position: 'absolute',
    right: Spacing.md,
    alignItems: 'flex-end',
    gap: Spacing.sm,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
  countText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sheetBody: {
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.sm + 2,
  },
  // Classic Improved Family List Card
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    gap: Spacing.md,
  },
  memberCardMid: {
    flex: 1,
    gap: 4,
  },
  memberCardName: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  statusTagText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  plainAddrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  plainAddrText: {
    fontSize: 12.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  memberCardSince: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  memberCardRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  batteryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  batteryText: {
    fontSize: 11,
    fontWeight: '700',
  },
  profileHeaderCentered: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingBottom: Spacing.xs,
  },
  overflowAvatarRing: {
    marginTop: -38,
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
  },
  profileNameCentered: {
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
  },
  profileMetaRowCentered: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  profileSince: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  detailCol: {
    gap: Spacing.md,
  },
  infoCard: {
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  infoIconBox: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTextCol: {
    flex: 1,
    gap: 2,
  },
  infoTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  infoSub: {
    fontSize: 12.5,
  },
  proximityStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
  },
  proximityText: {
    fontSize: 12,
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  actionTile: {
    flex: 1,
    minHeight: 58,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  recommendedRow: {
    gap: Spacing.sm,
    paddingVertical: 2,
  },
  recChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  recChipText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  timelineHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
  },
  timelineIcon: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  timelineSub: {
    fontSize: 12,
  },
  sectionMiniHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionMiniTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  sectionMiniLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  miniTimelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  miniDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  miniTimelineTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  miniTimelineMeta: {
    fontSize: 12,
  },
  driveScoreBadge: {
    fontSize: 14,
    fontWeight: '800',
  },
  driveStatsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  driveStatBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: BorderRadius.sm,
  },
  driveStatVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  stylesSheet: {
    borderTopLeftRadius: BorderRadius.sheet,
    borderTopRightRadius: BorderRadius.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: Spacing.base,
    paddingTop: Spacing.sm + 2,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  styleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm + 2,
  },
  styleCard: {
    width: '48%',
    borderRadius: BorderRadius.card,
    padding: Spacing.xs + 2,
    gap: Spacing.xs + 2,
  },
  styleThumbWrap: {
    width: '100%',
    height: 80,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  styleThumb: {
    width: '100%',
    height: '100%',
  },
  styleCheckBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  styleCardName: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 2,
  },
});
