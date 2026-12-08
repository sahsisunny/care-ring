import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Platform,
  StatusBar,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { Colors, getWebGlassCardStyle, getWebGlassTileStyle } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { PlaceCardSkeleton } from '../components/common/Skeleton';
import { MemberData } from '../models/Member';
import { sirenService } from '../services/SirenService';
import { safetyService } from '../services/SafetyService';
import { safetyDetectionEngine } from '../safety';

export interface SafetyTabScreenProps {
  places?: any[];
  placesLoading?: boolean;
  onTriggerSOS: () => void;
  onOpenAlertsHistory?: () => void;
  unreadAlertCount?: number;
  onOpenSavePlace: () => void;
  onDeletePlace?: (placeId: string) => void;
  onEditPlace?: (place: any) => void;
  onViewTimeline?: (filter?: 'all' | 'places' | 'drives') => void;
  members?: MemberData[];
  currentUserId?: string;
  pullUpTrigger?: number;
  onCheckInTapped?: () => void;
  onGhostModeTapped?: () => void;
  isSelfInBubble?: boolean;
  onToggleMapLayers?: () => void;
  onGoToMyLocation?: () => void;
  onExpandChange?: (isExpanded: boolean) => void;
}

export const SafetyTabScreen: React.FC<SafetyTabScreenProps> = React.memo(({
  places = [],
  placesLoading = false,
  onTriggerSOS,
  onOpenAlertsHistory,
  unreadAlertCount = 0,
  onOpenSavePlace,
  onDeletePlace,
  onEditPlace,
  onViewTimeline,
  members = [],
  currentUserId,
}) => {
  const insets = useSafeAreaInsets();
  const statusBarHeight = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 36) : Math.max(insets.top, 44);
  const headerPaddingTop = statusBarHeight + 12;

  const { colors, isDark, isGlass } = useTheme();

  const webGlassTile = getWebGlassTileStyle(isDark, isGlass);
  const webGlassCard = getWebGlassCardStyle(isDark, isGlass);

  const [silentSOS, setSilentSOS] = useState(false);
  const [crashDetectionEnabled, setCrashDetectionEnabled] = useState(true);
  const [isTestingSiren, setIsTestingSiren] = useState(false);
  const sirenTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem('care_ring_silent_sos').then((val) => {
      if (val !== null) setSilentSOS(val === 'true');
    });
    safetyService.isCrashDetectionEnabled().then((enabled) => {
      setCrashDetectionEnabled(enabled);
      safetyDetectionEngine.setCrashDetectionEnabled(enabled);
    });
    return () => {
      if (sirenTimeoutRef.current) {
        clearTimeout(sirenTimeoutRef.current);
      }
    };
  }, []);

  const handleToggleSilentSOS = (val: boolean) => {
    setSilentSOS(val);
    AsyncStorage.setItem('care_ring_silent_sos', val ? 'true' : 'false');
  };

  const handleToggleCrashDetection = (val: boolean) => {
    setCrashDetectionEnabled(val);
    safetyDetectionEngine.setCrashDetectionEnabled(val);
    safetyService.setCrashDetectionEnabled(val);
  };

  const handleToggleTestSiren = async () => {
    if (sirenTimeoutRef.current) {
      clearTimeout(sirenTimeoutRef.current);
      sirenTimeoutRef.current = null;
    }
    if (isTestingSiren) {
      await sirenService.stopSiren();
      setIsTestingSiren(false);
    } else {
      setIsTestingSiren(true);
      await sirenService.playSiren();
      // Auto stop after 3.5 seconds
      sirenTimeoutRef.current = setTimeout(async () => {
        await sirenService.stopSiren();
        setIsTestingSiren(false);
        sirenTimeoutRef.current = null;
      }, 3500);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: headerPaddingTop,
            backgroundColor: colors.card,
            borderBottomColor: colors.cardBorder,
          },
        ]}
      >
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.headerTitle, { color: colors.textMain }]}>Safety Center</Text>
          <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
            Emergency dispatch, geofenced places &amp; crash protection
          </Text>
        </View>
        <View
          style={[
            styles.liveStatusChip,
            {
              backgroundColor: crashDetectionEnabled ? colors.successSoft : colors.warningSoft,
            },
          ]}
        >
          <View
            style={[
              styles.liveStatusDot,
              { backgroundColor: crashDetectionEnabled ? colors.success : colors.warning },
            ]}
          />
          <Text
            style={[
              styles.liveStatusText,
              { color: crashDetectionEnabled ? colors.success : colors.warning },
            ]}
          >
            {crashDetectionEnabled ? 'Protected' : 'Paused'}
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 90, 120) },
        ]}
      >
        {/* Emergency SOS Hero Card */}
        <TouchableOpacity
          activeOpacity={0.86}
          onPress={onTriggerSOS}
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.card,
              borderColor: isDark ? 'rgba(225, 29, 72, 0.45)' : colors.sosBorder,
            },
            webGlassTile,
          ]}
        >
          <View
            style={[
              styles.heroIconCircle,
              { backgroundColor: colors.dangerSoft, borderColor: colors.sos },
            ]}
          >
            <Ionicons name="alert-circle" size={28} color={colors.sos} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heroCardTitle, { color: colors.textMain }]} numberOfLines={1}>
              Emergency SOS
            </Text>
            <Text style={[styles.heroCardSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
              Broadcast live GPS &amp; alert your circle
            </Text>
            <View style={styles.statusTag}>
              <Ionicons name="radio" size={11} color={colors.sos} />
              <Text style={[styles.statusTagText, { color: colors.sos }]}>INSTANT DISPATCH READY</Text>
            </View>
          </View>
          <View style={[styles.heroActionPill, { backgroundColor: colors.sos }]}>
            <Text style={[styles.heroActionPillText, { color: '#FFFFFF' }]}>SOS</Text>
            <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
          </View>
        </TouchableOpacity>

        {/* Section 1: Unlimited Saved Places */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionHeader, { color: colors.textMuted, marginTop: 0, marginBottom: 0 }]}>
            UNLIMITED SAVED PLACES
          </Text>
          <TouchableOpacity onPress={onOpenSavePlace} style={[styles.addPlaceBtn, { backgroundColor: isDark ? 'rgba(79, 70, 229, 0.2)' : '#EEF2FF' }]}>
            <Feather name="plus" size={12} color={colors.primary} />
            <Text style={[styles.addPlaceBtnText, { color: colors.primary }]}>Add Place</Text>
          </TouchableOpacity>
        </View>

        {placesLoading ? (
          <PlaceCardSkeleton count={3} />
        ) : places.length === 0 ? (
          <View style={[styles.emptyPlacesCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
            <View style={[styles.emptyPlacesIconCircle, { backgroundColor: colors.card }]}>
              <Ionicons name="location-outline" size={28} color={colors.textMuted} />
            </View>
            <Text style={[styles.emptyPlacesTitle, { color: colors.textMain }]}>No Saved Places Yet</Text>
            <Text style={[styles.emptyPlacesSub, { color: colors.textMuted }]}>
              Add locations like Home, Work, or School to get automated geofence arrival and departure alerts for your circle.
            </Text>
            <TouchableOpacity onPress={onOpenSavePlace} style={[styles.addFirstPlaceBtn, { backgroundColor: colors.primary }]}>
              <Feather name="plus" size={15} color="#FFFFFF" />
              <Text style={styles.addFirstPlaceBtnText}>Add Your First Place</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={[styles.menuCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
            {places.map((place, idx) => {
              const catEmoji =
                place.category === 'home' ? '🏠'
                : place.category === 'work' ? '🏢'
                : place.category === 'school' ? '🏫'
                : place.category === 'gym' ? '🏋️'
                : '📍';
              const radiusVal = place.radius_meters || place.radiusMeters || 200;
              const radiusLabel = radiusVal >= 1000 ? `${(radiusVal / 1000).toFixed(1)} km` : `${radiusVal} m`;
              const addressLabel = place.address || place.name;
              return (
                <TouchableOpacity
                  key={place.id}
                  activeOpacity={0.8}
                  onPress={() => onEditPlace?.(place)}
                  style={[
                    styles.menuRow,
                    { borderBottomColor: colors.divider },
                    idx === places.length - 1 && { borderBottomWidth: 0 },
                  ]}
                >
                  <View style={[styles.menuEmojiCircle, { backgroundColor: isDark ? 'rgba(79, 70, 229, 0.18)' : '#EEF2FF' }]}>
                    <Text style={{ fontSize: 20 }}>{catEmoji}</Text>
                  </View>
                  <View style={styles.menuTextWrap}>
                    <Text style={[styles.menuTitle, { color: colors.textMain }]}>{place.name}</Text>
                    <Text style={[styles.menuSub, { color: colors.textMuted }]} numberOfLines={1}>
                      {addressLabel !== place.name ? addressLabel + ' • ' : ''}{radiusLabel} radius
                    </Text>
                  </View>
                  <View style={styles.placeActions}>
                    {onEditPlace && (
                      <TouchableOpacity
                        onPress={() => onEditPlace(place)}
                        style={styles.placeActionBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Feather name="edit-2" size={14} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                    {onDeletePlace && (
                      <TouchableOpacity
                        onPress={() => onDeletePlace(place.id)}
                        style={styles.placeActionBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Feather name="trash-2" size={14} color="#EF4444" />
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Places & Geofence Activity Log Strip */}
        <View style={[styles.menuCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder, marginTop: 2 }, webGlassTile]}>
          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            activeOpacity={0.7}
            onPress={() => onViewTimeline?.('places')}
          >
            <View style={[styles.menuIconCircle, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#ECFDF5' }]}>
              <Feather name="map-pin" size={18} color="#10B981" />
            </View>
            <View style={styles.menuTextWrap}>
              <Text style={[styles.menuTitle, { color: colors.textMain }]}>Places & Geofence Activity Log</Text>
              <Text style={[styles.menuSub, { color: colors.textMuted }]}>
                Review arrivals, departures & dwell times at places
              </Text>
            </View>
            <View style={styles.badgeStatus}>
              <Text style={styles.badgeStatusText}>LOGS</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Section 2: Crash Detection & Protection */}
        <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>CRASH DETECTION & PROTECTION</Text>
        <View style={[styles.menuCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
          <View style={[styles.menuRow, { borderBottomColor: colors.divider }]}>
            <View style={[styles.menuIconCircle, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#FEE2E2' }]}>
              <Ionicons name="shield-checkmark" size={18} color={crashDetectionEnabled ? '#EF4444' : colors.textMuted} />
            </View>
            <View style={styles.menuTextWrap}>
              <Text style={[styles.menuTitle, { color: colors.textMain }]}>Automatic Crash Detection</Text>
              <Text style={[styles.menuSub, { color: colors.textMuted }]}>
                Detects ≥3.5G vehicular impacts + standstill with a 20s cancelable SOS countdown
              </Text>
            </View>
            <Switch
              accessibilityLabel="Toggle automatic crash detection"
              value={crashDetectionEnabled}
              onValueChange={handleToggleCrashDetection}
              trackColor={{ true: '#EF4444', false: isDark ? '#334155' : '#CBD5E1' }}
            />
          </View>
          <View style={styles.crashStatusRow}>
            <View
              style={[
                styles.statusDotLive,
                { backgroundColor: crashDetectionEnabled ? '#10B981' : '#F59E0B' },
              ]}
            />
            <Text style={[styles.statusText, { color: crashDetectionEnabled ? '#059669' : '#D97706' }]}>
              {crashDetectionEnabled
                ? 'Active · Multi-sensor impact & speed monitoring ready'
                : 'Paused · Enable to protect your drives automatically'}
            </Text>
          </View>
        </View>

        {/* Section 3: 24/7 Roadside Assistance */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionHeader, { color: colors.textMuted, marginTop: 0, marginBottom: 0 }]}>
            24/7 ROADSIDE ASSISTANCE
          </Text>
          <View style={styles.comingSoonBadge}>
            <Text style={styles.comingSoonBadgeText}>INCLUDED</Text>
          </View>
        </View>

        <View style={styles.roadsideGrid}>
          <View style={[styles.roadsideCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
            <View style={[styles.roadsideIconCircle, { backgroundColor: isDark ? 'rgba(79, 70, 229, 0.2)' : '#EEF2FF' }]}>
              <Ionicons name="car-outline" size={20} color={colors.primary} />
            </View>
            <Text style={[styles.roadsideLabel, { color: colors.textMain }]}>Towing</Text>
            <Text style={[styles.roadsideSub, { color: colors.textMuted }]}>Up to 5 miles</Text>
          </View>
          <View style={[styles.roadsideCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
            <View style={[styles.roadsideIconCircle, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.2)' : '#FEF3C7' }]}>
              <Ionicons name="flash-outline" size={20} color="#F59E0B" />
            </View>
            <Text style={[styles.roadsideLabel, { color: colors.textMain }]}>Jumpstart</Text>
            <Text style={[styles.roadsideSub, { color: colors.textMuted }]}>Battery boost</Text>
          </View>
          <View style={[styles.roadsideCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
            <View style={[styles.roadsideIconCircle, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#ECFDF5' }]}>
              <Ionicons name="key-outline" size={20} color="#10B981" />
            </View>
            <Text style={[styles.roadsideLabel, { color: colors.textMain }]}>Lockout</Text>
            <Text style={[styles.roadsideSub, { color: colors.textMuted }]}>Key retrieval</Text>
          </View>
        </View>

        {/* Section 4: Safety Preferences */}
        <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>SAFETY PREFERENCES</Text>
        <View style={[styles.menuCard, { backgroundColor: colors.tileBg, borderColor: colors.tileBorder }, webGlassTile]}>
          <View style={[styles.menuRow, { borderBottomColor: colors.divider }]}>
            <View style={[styles.menuIconCircle, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#EEF2FF' }]}>
              <Ionicons name="notifications-off-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.menuTextWrap}>
              <Text style={[styles.menuTitle, { color: colors.textMain }]}>Discreet SOS Broadcast</Text>
              <Text style={[styles.menuSub, { color: colors.textMuted }]}>
                Triggers distress signals silently on your phone to keep you safe, while sounding sirens on family devices
              </Text>
            </View>
            <Switch
              value={silentSOS}
              onValueChange={handleToggleSilentSOS}
              trackColor={{ true: colors.primary, false: isDark ? '#334155' : '#CBD5E1' }}
            />
          </View>

          {/* Test Siren Audio Row */}
          <View style={[styles.menuRow, { borderBottomWidth: 0 }]}>
            <View style={[styles.menuIconCircle, { backgroundColor: isTestingSiren ? '#FEE2E2' : (isDark ? 'rgba(239, 68, 68, 0.2)' : '#FEF2F2') }]}>
              <Ionicons name={isTestingSiren ? 'volume-high' : 'volume-medium-outline'} size={18} color="#EF4444" />
            </View>
            <View style={styles.menuTextWrap}>
              <Text style={[styles.menuTitle, { color: colors.textMain }]}>Emergency Siren Audio</Text>
              <Text style={[styles.menuSub, { color: colors.textMuted }]}>
                {isTestingSiren ? 'Blaring emergency panic siren now...' : 'Test loudspeaker emergency siren sound'}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleToggleTestSiren}
              style={{
                backgroundColor: isTestingSiren ? '#DC2626' : (isDark ? 'rgba(239, 68, 68, 0.25)' : '#FEE2E2'),
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: isTestingSiren ? '#B91C1C' : '#FCA5A5',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: isTestingSiren ? '#FFFFFF' : '#DC2626' }}>
                {isTestingSiren ? 'STOP' : 'TEST SIREN'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Section 5: Activity & Alerts History */}
        {onOpenAlertsHistory && (
          <View style={{ marginTop: 22 }}>
            <Text style={[styles.sectionHeader, { color: colors.textMuted, marginTop: 0 }]}>
              ACTIVITY & ALERTS HISTORY
            </Text>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onOpenAlertsHistory}
              style={[
                styles.alertsHistoryCard,
                {
                  backgroundColor: colors.tileBg,
                  borderColor: unreadAlertCount > 0
                    ? (isDark ? 'rgba(56, 189, 248, 0.5)' : '#38BDF8')
                    : colors.tileBorder,
                },
                webGlassTile,
              ]}
            >
              <View style={styles.alertsIconCircleWrap}>
                <View
                  style={[
                    styles.alertsIconCircle,
                    {
                      backgroundColor: isDark ? 'rgba(56, 189, 248, 0.18)' : '#E0F2FE',
                      borderColor: isDark ? 'rgba(56, 189, 248, 0.4)' : '#BAE6FD',
                    },
                  ]}
                >
                  <Ionicons name="notifications" size={24} color={isDark ? '#38BDF8' : '#0284C7'} />
                </View>
                {unreadAlertCount > 0 && (
                  <View style={styles.iconCountBadge}>
                    <Text style={styles.iconCountBadgeText}>
                      {unreadAlertCount > 99 ? '99+' : unreadAlertCount}
                    </Text>
                  </View>
                )}
              </View>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <Text style={[styles.heroCardTitle, { color: colors.textMain }]} numberOfLines={1}>
                  Alerts & Notification History
                </Text>
                <Text style={[styles.heroCardSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
                  Arrivals, departures, SOS & safety alerts
                </Text>
              </View>
              <View
                style={[
                  styles.heroActionPill,
                  { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.2)' : '#E0F2FE' },
                ]}
              >
                <Text style={[styles.heroActionPillText, { color: isDark ? '#38BDF8' : '#0284C7' }]}>
                  View
                </Text>
                <Ionicons name="chevron-forward" size={14} color={isDark ? '#38BDF8' : '#0284C7'} />
              </View>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}); // end React.memo

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleWrap: {
    flex: 1,
  },
  liveStatusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  liveStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  liveStatusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 13,
    marginTop: 3,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sosQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.sos,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    shadowColor: Colors.sos,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  sosQuickBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  scrollContent: {
    padding: 18,
  },
  alertsHistoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    gap: 12,
    marginBottom: 14,
    overflow: 'visible',
  },
  alertsIconCircleWrap: {
    position: 'relative',
  },
  alertsIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCountBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 3,
    elevation: 5,
    zIndex: 10,
  },
  iconCountBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
    lineHeight: 12,
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    gap: 14,
    marginBottom: 20,
    overflow: 'hidden',
  },
  heroIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCardTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  heroCardSubtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  statusTagText: {
    fontSize: 9,
    fontWeight: '800',
  },
  heroActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  heroActionPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    marginTop: 14,
  },
  addPlaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  addPlaceBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  menuCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 16,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  menuIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTextWrap: {
    flex: 1,
  },
  menuTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  menuSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  badgeStatus: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    marginRight: 4,
  },
  badgeStatusText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#059669',
  },
  crashStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  statusDotLive: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10B981',
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#059669',
  },
  roadsideGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  roadsideCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
  },
  roadsideIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  roadsideLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    marginTop: 4,
  },
  roadsideSub: {
    fontSize: 10.5,
    marginTop: 2,
    textAlign: 'center',
  },
  comingSoonBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  comingSoonBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#D97706',
    letterSpacing: 0.3,
  },
  emptyPlacesCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyPlacesIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyPlacesTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyPlacesSub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
    paddingHorizontal: 12,
  },
  addFirstPlaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
  },
  addFirstPlaceBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  menuEmojiCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  placeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  placeActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 58, 237, 0.08)',
  },
});
