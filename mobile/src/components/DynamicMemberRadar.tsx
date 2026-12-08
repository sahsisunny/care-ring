import React, { useState, useEffect, useMemo } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MemberData, getUnifiedMemberStatus } from '../models/Member';
import { Avatar } from './Avatar';
import { useTheme } from '../theme/ThemeContext';
import {
  calculateBearing,
  calculateDistanceMeters,
  getMemberDistanceDisplay,
  formatCompactDistance,
  formatSpeed,
  NEARBY_THRESHOLD_METERS,
} from '../utils/distance';
import {
  distancePreferencesService,
  DistancePreferences,
} from '../services/DistancePreferencesService';
import { MapViewportInfo } from './MapView';
import { getMovementActivity, MovementActivityInfo } from '../models/MovementActivity';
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
  detailText?: string;
  activity?: MovementActivityInfo;
  isMoving: boolean;
  isLowBattery: boolean;
}

function isCoordInsideBounds(lat: number, lng: number, bounds: MapViewportInfo['bounds']): boolean {
  const latMargin = Math.abs(bounds.north - bounds.south) * 0.03;
  const lngMargin = Math.abs(bounds.east - bounds.west) * 0.03;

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

  const [distancePrefs, setDistancePrefs] = useState<DistancePreferences>(
    distancePreferencesService.getPreferencesSync()
  );

  useEffect(() => {
    const unsub = distancePreferencesService.subscribe((prefs) => {
      setDistancePrefs(prefs);
    });
    return unsub;
  }, []);

  const { leftBeacons, rightBeacons } = useMemo(() => {
    // Show radar beacons ONLY for members added to the Favorites section
    if (
      isSheetExpanded ||
      !viewport ||
      !viewport.center ||
      !viewport.bounds ||
      !favoriteMemberIds ||
      favoriteMemberIds.length === 0
    ) {
      return { leftBeacons: [], rightBeacons: [] };
    }

    const { center, bounds } = viewport;
    const centerLat = center.lat;
    const centerLng = center.lng;

    const selfLat =
      userLocation?.latitude ||
      members.find((m) => m.id === currentUserId)?.latitude ||
      centerLat;
    const selfLng =
      userLocation?.longitude ||
      members.find((m) => m.id === currentUserId)?.longitude ||
      centerLng;

    const candidates: BeaconData[] = [];

    for (const m of members) {
      if (m.id === currentUserId || !favoriteMemberIds.includes(m.id)) {
        continue;
      }
      if (!m.latitude || !m.longitude) {
        continue;
      }
      if (isCoordInsideBounds(m.latitude, m.longitude, bounds)) {
        continue;
      }

      const bearing = calculateBearing(centerLat, centerLng, m.latitude, m.longitude);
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
        distInfo?.compactDistance || formatCompactDistance(distanceMeters, distancePrefs.unit);

      const side: 'left' | 'right' = bearing >= 180 && bearing < 360 ? 'left' : 'right';

      const unified = getUnifiedMemberStatus(m, {
        isSelf: m.id === currentUserId,
        unit: distancePrefs.unit,
      });
      const isMoving = unified.isMoving;
      const activity = unified.activity || undefined;
      const isLowBattery = typeof m.batteryLevel === 'number' && m.batteryLevel <= 20;

      let detailText: string | undefined;
      if (isMoving) {
        detailText = unified.shortLabel;
      } else if (isLowBattery) {
        detailText = `${m.batteryLevel}%`;
      }

      candidates.push({
        member: m,
        side,
        bearing,
        distanceMeters,
        distanceFormatted:
          distanceMeters <= NEARBY_THRESHOLD_METERS ? 'Nearby' : distanceFormatted,
        detailText,
        activity,
        isMoving,
        isLowBattery,
      });
    }

    candidates.sort((a, b) => {
      const aSelected = selectedMemberId === a.member.id;
      const bSelected = selectedMemberId === b.member.id;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      if (a.isMoving !== b.isMoving) return a.isMoving ? -1 : 1;
      if (a.isLowBattery !== b.isLowBattery) return a.isLowBattery ? -1 : 1;
      return a.distanceMeters - b.distanceMeters;
    });

    return {
      leftBeacons: candidates.filter((c) => c.side === 'left').slice(0, 3),
      rightBeacons: candidates.filter((c) => c.side === 'right').slice(0, 3),
    };
  }, [
    isSheetExpanded,
    selectedMemberId,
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
    const memberName =
      nicknames[beacon.member.id]?.trim() ||
      (beacon.member.fullName ? beacon.member.fullName.trim().split(' ')[0] : 'Member');

    const pointer = (
      <Ionicons
        name="arrow-up"
        size={13}
        color={isSelected ? colors.primary : colors.textMuted}
        style={{ transform: [{ rotate: `${Math.round(beacon.bearing)}deg` }] }}
      />
    );

    const ringColor = beacon.isMoving
      ? colors.success
      : beacon.isLowBattery
      ? colors.sos
      : colors.cardBorder;

    return (
      <TouchableOpacity
        key={beacon.member.id}
        activeOpacity={0.82}
        onPress={() => {
          hapticService.light();
          onSelectMember(beacon.member);
        }}
        style={[
          styles.pill,
          {
            backgroundColor: colors.card,
            borderColor: isSelected ? colors.primary : colors.cardBorder,
            shadowColor: isDark ? '#000000' : '#0B1220',
          },
          Platform.OS === 'web' && ({ backdropFilter: 'blur(12px)' } as any),
        ]}
        accessibilityLabel={`Locate favorite ${memberName}, ${beacon.distanceFormatted} away`}
      >
        {isLeft && pointer}

        <Avatar
          name={beacon.member.fullName}
          avatarUrl={beacon.member.avatarUrl}
          size={28}
          borderWidth={1.5}
          borderColor={ringColor}
        />

        <View style={styles.textCol}>
          <View style={styles.nameRow}>
            <Text
              style={[styles.nameText, { color: colors.textMain }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {memberName}
            </Text>
            <Ionicons name="star" size={9} color="#F59E0B" />
          </View>
          <Text style={[styles.metaText, { color: colors.textMuted }]} numberOfLines={1}>
            {beacon.distanceFormatted}
            {beacon.detailText ? (
              <Text
                style={{
                  color: beacon.isMoving
                    ? colors.success
                    : beacon.isLowBattery
                    ? colors.sos
                    : colors.textMuted,
                  fontWeight: '700',
                }}
              >
                {` · ${beacon.detailText}`}
              </Text>
            ) : null}
          </Text>
        </View>

        {!isLeft && pointer}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      {leftBeacons.length > 0 && (
        <View style={styles.leftRail} pointerEvents="box-none">
          {leftBeacons.map(renderBeacon)}
        </View>
      )}
      {rightBeacons.length > 0 && (
        <View style={styles.rightRail} pointerEvents="box-none">
          {rightBeacons.map(renderBeacon)}
        </View>
      )}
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
    left: 12,
    top: 124,
    maxHeight: 260,
    gap: 6,
    alignItems: 'flex-start',
    zIndex: 5001,
    elevation: 51,
  },
  rightRail: {
    position: 'absolute',
    right: 12,
    top: 174,
    maxHeight: 260,
    gap: 6,
    alignItems: 'flex-end',
    zIndex: 5001,
    elevation: 51,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 999,
    borderWidth: 1,
    gap: 7,
    maxWidth: 195,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 5002,
  },
  textCol: {
    flexShrink: 1,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  nameText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.2,
    maxWidth: 88,
  },
  metaText: {
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: 0.5,
  },
});

export const DynamicMemberRadar = React.memo(DynamicMemberRadarInner);
