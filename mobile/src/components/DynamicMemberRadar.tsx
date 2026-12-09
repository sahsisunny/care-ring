import React, { useState, useEffect, useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { MemberData, getUnifiedMemberStatus } from '../models/Member';
import { AnimatedActivityIcon, Avatar, Icon } from '../ui';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Shadows, Spacing } from '../theme/layout';
import {
  calculateBearing,
  calculateDistanceMeters,
  getMemberDistanceDisplay,
  formatCompactDistance,
  NEARBY_THRESHOLD_METERS,
} from '../utils/distance';
import {
  distancePreferencesService,
  DistancePreferences,
} from '../services/DistancePreferencesService';
import { MapViewportInfo } from './MapView';
import { hapticService } from '../services/HapticService';

interface DynamicMemberRadarProps {
  members: MemberData[];
  currentUserId: string;
  viewport?: MapViewportInfo | null;
  userLocation?: { latitude: number; longitude: number } | null;
  favoriteMemberIds?: string[];
  nicknames?: Record<string, string>;
  selectedMemberId?: string | null;
  isSheetExpanded?: boolean;
  onSelectMember: (member: MemberData) => void;
}

interface BeaconData {
  member: MemberData;
  side: 'left' | 'right';
  bearing: number;
  distanceMeters: number;
  distanceFormatted: string;
  isMoving: boolean;
  activityType?: string;
  isLowBattery: boolean;
  isFavorite: boolean;
}

function isCoordInsideBounds(
  lat: number,
  lng: number,
  bounds: MapViewportInfo['bounds']
): boolean {
  const latMargin = Math.abs(bounds.north - bounds.south) * 0.04;
  const lngMargin = Math.abs(bounds.east - bounds.west) * 0.04;
  return (
    lat <= bounds.north - latMargin &&
    lat >= bounds.south + latMargin &&
    lng <= bounds.east - lngMargin &&
    lng >= bounds.west + lngMargin
  );
}

const DynamicMemberRadarInner: React.FC<DynamicMemberRadarProps> = ({
  members,
  currentUserId,
  viewport,
  userLocation,
  favoriteMemberIds = [],
  nicknames = {},
  selectedMemberId,
  isSheetExpanded = false,
  onSelectMember,
}) => {
  const { colors, isDark } = useTheme();
  const [distancePrefs, setDistancePrefs] = useState<DistancePreferences>(() =>
    distancePreferencesService.getPreferencesSync()
  );

  useEffect(() => {
    return distancePreferencesService.subscribe(setDistancePrefs);
  }, []);

  const { leftBeacons, rightBeacons } = useMemo(() => {
    if (isSheetExpanded || !viewport?.center || !viewport?.bounds) {
      return { leftBeacons: [], rightBeacons: [] };
    }

    const { center, bounds } = viewport;
    const selfLat =
      userLocation?.latitude ||
      members.find((m) => m.id === currentUserId)?.latitude ||
      center.lat;
    const selfLng =
      userLocation?.longitude ||
      members.find((m) => m.id === currentUserId)?.longitude ||
      center.lng;

    const candidates: BeaconData[] = [];

    for (const m of members) {
      if (m.id === currentUserId || !m.latitude || !m.longitude) continue;
      if (isCoordInsideBounds(m.latitude, m.longitude, bounds)) continue;

      const bearing = calculateBearing(center.lat, center.lng, m.latitude, m.longitude);
      const distInfo = getMemberDistanceDisplay(
        selfLat,
        selfLng,
        m.latitude,
        m.longitude,
        distancePrefs
      );
      const distanceMeters =
        distInfo?.rawMeters ||
        calculateDistanceMeters(selfLat, selfLng, m.latitude, m.longitude);
      const distanceFormatted =
        distInfo?.compactDistance ||
        formatCompactDistance(distanceMeters, distancePrefs.unit);

      const unified = getUnifiedMemberStatus(m, {
        isSelf: false,
        unit: distancePrefs.unit,
      });

      candidates.push({
        member: m,
        side: bearing >= 180 && bearing < 360 ? 'left' : 'right',
        bearing,
        distanceMeters,
        distanceFormatted:
          distanceMeters <= NEARBY_THRESHOLD_METERS ? 'Nearby' : distanceFormatted,
        isMoving: unified.isMoving,
        activityType: unified.activity?.type || m.activityType,
        isLowBattery: typeof m.batteryLevel === 'number' && m.batteryLevel <= 20,
        isFavorite: favoriteMemberIds.includes(m.id),
      });
    }

    candidates.sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      if (a.isMoving !== b.isMoving) return a.isMoving ? -1 : 1;
      if (a.isLowBattery !== b.isLowBattery) return a.isLowBattery ? -1 : 1;
      return a.distanceMeters - b.distanceMeters;
    });

    return {
      leftBeacons: candidates.filter((c) => c.side === 'left').slice(0, 2),
      rightBeacons: candidates.filter((c) => c.side === 'right').slice(0, 2),
    };
  }, [
    isSheetExpanded,
    viewport,
    members,
    currentUserId,
    userLocation,
    favoriteMemberIds,
    distancePrefs,
  ]);

  if (isSheetExpanded || (leftBeacons.length === 0 && rightBeacons.length === 0)) {
    return null;
  }

  const renderBeacon = (beacon: BeaconData) => {
    const isLeft = beacon.side === 'left';
    const isSelected = selectedMemberId === beacon.member.id;
    const firstName =
      nicknames[beacon.member.id]?.trim() ||
      beacon.member.fullName?.trim().split(' ')[0] ||
      'Member';

    const statusTone = beacon.isMoving ? 'moving' : 'stationary';

    const arrow = (
      <View style={{ transform: [{ rotate: `${Math.round(beacon.bearing)}deg` }] }}>
        <Icon
          name="arrow-up"
          size={12}
          color={isSelected ? colors.primary : colors.textMuted}
        />
      </View>
    );

    return (
      <TouchableOpacity
        key={beacon.member.id}
        activeOpacity={0.85}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        onPress={() => {
          hapticService.light();
          onSelectMember(beacon.member);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Locate ${firstName}, ${beacon.distanceFormatted} away`}
        style={[
          styles.pill,
          {
            backgroundColor: colors.glassSurface,
            borderColor: isSelected ? colors.primary : colors.glassBorder,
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

        {isLeft ? arrow : null}
        <Avatar
          name={beacon.member.fullName}
          avatarUrl={beacon.member.avatarUrl}
          size={24}
          statusTone={statusTone}
        />
        <Text
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={[styles.label, { color: colors.textMain }]}
        >
          {firstName}
          <Text style={[styles.dist, { color: colors.textMuted }]}>
            {` · ${beacon.distanceFormatted}`}
          </Text>
        </Text>
        {beacon.isMoving ? (
          <AnimatedActivityIcon
            activityType={beacon.activityType || beacon.member.activityType}
            isMoving={true}
            size={11}
            color={colors.moving}
          />
        ) : null}
        {!isLeft ? arrow : null}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      {leftBeacons.length > 0 ? (
        <View style={styles.leftRail} pointerEvents="box-none">
          {leftBeacons.map(renderBeacon)}
        </View>
      ) : null}
      {rightBeacons.length > 0 ? (
        <View style={styles.rightRail} pointerEvents="box-none">
          {rightBeacons.map(renderBeacon)}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 5000,
    elevation: 50,
  },
  leftRail: {
    position: 'absolute',
    left: Spacing.md,
    top: 108,
    gap: Spacing.xs + 2,
    alignItems: 'flex-start',
  },
  rightRail: {
    position: 'absolute',
    right: Spacing.md,
    top: 108,
    gap: Spacing.xs + 2,
    alignItems: 'flex-end',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    gap: 6,
    maxWidth: 156,
    overflow: 'hidden',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  dist: {
    fontSize: 11,
    fontWeight: '600',
  },
});

export const DynamicMemberRadar = React.memo(DynamicMemberRadarInner);
