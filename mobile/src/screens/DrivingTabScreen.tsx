import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Platform,
  StatusBar,
  Modal,
  TouchableOpacity,
  Switch,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DriveEventType, VehicleProfile } from '@carering/drive-core';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Spacing } from '../theme/layout';
import {
  Avatar,
  Banner,
  Button,
  Card,
  DriveCardSkeleton,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  IconName,
  ListItem,
} from '../ui';
import { useTranslation } from '../i18n';
import { MemberData } from '../models/Member';
import { distancePreferencesService } from '../services/DistancePreferencesService';
import {
  CircleDriveSummaryResponse,
  CircleLeaderboardEntry,
  DriveEventRecord,
  driveService,
  TripListItem,
  UserDriveSettings,
} from '../services/DriveService';
import { driveTripRecorder } from '../services/DriveTripRecorder';
import { formatDistance, formatSpeed } from '../utils/geoMath';
import { formatTripDayLabel, formatTripTimeRange } from '../utils/dateUtils';

export type DriverSafetyEventType =
  | 'speeding'
  | 'distracted'
  | 'rapidAccel'
  | 'hardBraking'
  | 'harshCornering';

interface DrivingTabScreenProps {
  members: MemberData[];
  currentUserId: string;
  selectedCircleId?: string;
  backendUrl?: string;
  isOffline?: boolean;
  onReplayTripOnMap: (trip: any) => void;
  onViewTimeline?: (member?: MemberData, filter?: 'all' | 'places' | 'drives') => void;
}

function getMondayStartOffset(weeksAgo: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + diffToMon - weeksAgo * 7);
  return d.toISOString().slice(0, 10);
}

const EVENT_TYPE_META: Array<{
  type: DriveEventType;
  label: string;
  icon: IconName;
}> = [
  { type: 'speeding', label: 'Speeding', icon: 'zap' },
  { type: 'phone_use', label: 'Phone use', icon: 'smartphone' },
  { type: 'rapid_acceleration', label: 'Rapid acceleration', icon: 'trending-up' },
  { type: 'hard_braking', label: 'Hard braking', icon: 'alert-octagon' },
  { type: 'sharp_turn', label: 'Sharp turns', icon: 'corner-up-right' },
];

export const DrivingTabScreen: React.FC<DrivingTabScreenProps> = React.memo(({
  members,
  currentUserId,
  selectedCircleId,
  backendUrl,
  isOffline = false,
  onReplayTripOnMap,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const headerTop =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.sm;

  const [distancePrefs, setDistancePrefs] = useState(() =>
    distancePreferencesService.getPreferencesSync()
  );
  const [weekOffset, setWeekOffset] = useState(0);
  const selectedWeekStart = useMemo(() => getMondayStartOffset(weekOffset), [weekOffset]);

  const [summary, setSummary] = useState<CircleDriveSummaryResponse | null>(null);
  const [trips, setTrips] = useState<TripListItem[]>([]);
  const [settings, setSettings] = useState<UserDriveSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedDriver, setSelectedDriver] = useState<CircleLeaderboardEntry | null>(null);
  const [selectedTripDetail, setSelectedTripDetail] = useState<{
    trip: any;
    track: any[];
    events: DriveEventRecord[];
  } | null>(null);
  const [selectedEventType, setSelectedEventType] = useState<DriveEventType | null>(null);
  const [allWeekEvents, setAllWeekEvents] = useState<DriveEventRecord[]>([]);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isDebugRecording, setIsDebugRecording] = useState(false);

  useEffect(() => {
    return distancePreferencesService.subscribe(setDistancePrefs);
  }, []);

  const fetchDrivingData = useCallback(
    async (isPull = false) => {
      if (!selectedCircleId || !backendUrl || !currentUserId) return;
      if (isPull) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const targetUserId = selectedDriver?.userId || currentUserId;
        const weekFrom = `${selectedWeekStart}T00:00:00.000Z`;
        const endDate = new Date(`${selectedWeekStart}T00:00:00.000Z`);
        endDate.setUTCDate(endDate.getUTCDate() + 7);
        const weekTo = endDate.toISOString();

        const [sumRes, tripsRes, settingsRes] = await Promise.all([
          driveService.fetchCircleDriveSummary(
            selectedCircleId,
            currentUserId,
            selectedWeekStart,
            backendUrl
          ),
          driveService.fetchTrips(targetUserId, {
            from: weekFrom,
            to: weekTo,
            limit: 50,
            backendUrl,
          }),
          driveService.fetchDriveSettings(currentUserId, backendUrl),
        ]);

        setSummary(sumRes);
        setTrips(tripsRes);
        if (settingsRes) {
          setSettings(settingsRes);
          driveTripRecorder
            .configure({
              userId: currentUserId,
              circleId: selectedCircleId,
              vehicleProfile: settingsRes.vehicleProfile,
              analyticsEnabled: settingsRes.analyticsEnabled,
            })
            .catch(() => {});
        }

        // Load events for the week's trips (up to 15 most recent trips)
        const eventLists = await Promise.all(
          tripsRes.slice(0, 15).map((tr) =>
            driveService.fetchTripDetail(tr.id, targetUserId, backendUrl)
          )
        );
        const collected: DriveEventRecord[] = [];
        for (const d of eventLists) {
          if (d?.events) collected.push(...d.events);
        }
        setAllWeekEvents(collected);
      } catch {
        setError(t('common.genericErrorBody'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedCircleId, backendUrl, currentUserId, selectedWeekStart, selectedDriver, t]
  );

  useEffect(() => {
    fetchDrivingData(false);
  }, [fetchDrivingData]);

  const activeLeaderboardEntry: CircleLeaderboardEntry | null = useMemo(() => {
    if (selectedDriver) return selectedDriver;
    return summary?.leaderboard.find((e) => e.userId === currentUserId) || null;
  }, [summary, selectedDriver, currentUserId]);

  const score: number | null = activeLeaderboardEntry?.score ?? null;
  const distanceKm = activeLeaderboardEntry?.distanceKm ?? 0;
  const minDistKm = summary?.minDistanceKm ?? 10;
  const trend = activeLeaderboardEntry?.trend ?? null;

  const scoreColor =
    score === null
      ? colors.textMuted
      : score >= 85
      ? colors.success
      : score >= 65
      ? colors.warning
      : colors.danger;

  const coTravelTrips = useMemo(
    () => trips.filter((tr) => tr.status === 'needs_confirmation' && !selectedDriver),
    [trips, selectedDriver]
  );

  const eventSummaryRows = useMemo(() => {
    return EVENT_TYPE_META.map((m) => {
      const matching = allWeekEvents.filter(
        (e) => e.type === m.type && e.status !== 'disputed'
      );
      const mild = matching.filter((e) => e.severity === 'mild').length;
      const moderate = matching.filter((e) => e.severity === 'moderate').length;
      const severe = matching.filter((e) => e.severity === 'severe').length;
      const color =
        m.type === 'speeding'
          ? colors.speeding
          : m.type === 'phone_use'
          ? colors.distracted
          : m.type === 'rapid_acceleration'
          ? colors.rapidAccel
          : m.type === 'hard_braking'
          ? colors.hardBraking
          : colors.primary;

      return {
        ...m,
        count: matching.length,
        mild,
        moderate,
        severe,
        color,
        events: matching,
      };
    });
  }, [allWeekEvents, colors]);

  const handleAcceptConsent = async () => {
    if (!currentUserId || !backendUrl) return;
    const updated = await driveService.updateDriveSettings(
      currentUserId,
      {
        analyticsEnabled: true,
        consentAccepted: true,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      },
      backendUrl
    );
    if (updated) {
      setSettings(updated);
      fetchDrivingData(false);
    }
  };

  const handleOpenTrip = async (tripId: string) => {
    if (!backendUrl || !currentUserId) return;
    const targetUser = selectedDriver?.userId || currentUserId;
    const detail = await driveService.fetchTripDetail(tripId, targetUser, backendUrl);
    if (detail) setSelectedTripDetail(detail);
  };

  const handleDisputeEvent = async (eventId: string) => {
    if (!backendUrl || !currentUserId) return;
    const ok = await driveService.disputeDriveEvent(eventId, currentUserId, 'Not me / wrong', backendUrl);
    if (ok) {
      await fetchDrivingData(false);
      if (selectedTripDetail) {
        const refreshed = await driveService.fetchTripDetail(
          selectedTripDetail.trip.id,
          currentUserId,
          backendUrl
        );
        if (refreshed) setSelectedTripDetail(refreshed);
      }
    }
  };

  // ── TRIP DETAIL VIEW ───────────────────────────────────────────────────────
  if (selectedTripDetail) {
    const tr = selectedTripDetail.trip;
    const topSpeed =
      typeof tr.max_speed === 'number' || typeof tr.max_speed === 'string'
        ? formatSpeed(Number(tr.max_speed), distancePrefs.unit)
        : '—';
    const dist = formatDistance(Number(tr.distance_m || 0), distancePrefs.unit);
    const dur = `${Math.max(1, Math.round(Number(tr.duration_s || 0) / 60))} min`;
    const trackPts = Array.isArray(selectedTripDetail.track) ? selectedTripDetail.track : [];
    const maxTrackSpd = Math.max(
      1,
      ...trackPts.map((p: any) => (typeof p.speedMs === 'number' ? p.speedMs * 3.6 : 0))
    );
    // Sample up to 24 bars for the speed profile chart
    const step = Math.max(1, Math.floor(trackPts.length / 24));
    const chartBars = trackPts.filter((_: any, i: number) => i % step === 0).slice(0, 24);

    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.header,
            { paddingTop: headerTop, backgroundColor: colors.card, borderBottomColor: colors.cardBorder },
          ]}
        >
          <IconButton
            icon="arrow-left"
            accessibilityLabel={t('common.back')}
            onPress={() => setSelectedTripDetail(null)}
          />
          <View style={styles.headerText}>
            <Text maxFontSizeMultiplier={2} style={[styles.headerTitle, { color: colors.textMain }]}>
              {tr.end_address || 'Trip details'}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.headerSub, { color: colors.textMuted }]}>
              {formatTripDayLabel(tr.started_at)} •{' '}
              {formatTripTimeRange(tr.started_at, tr.ended_at)}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Card style={styles.metricsCard}>
            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Icon name="navigation" size={20} color={colors.primary} />
                <Text style={[styles.metricValue, { color: colors.textMain }]}>{dist}</Text>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{t('drive.distance')}</Text>
              </View>
              <View style={styles.metricBox}>
                <Icon name="clock" size={20} color={colors.accent} />
                <Text style={[styles.metricValue, { color: colors.textMain }]}>{dur}</Text>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{t('drive.duration')}</Text>
              </View>
              <View style={styles.metricBox}>
                <Icon name="activity" size={20} color={colors.warning} />
                <Text style={[styles.metricValue, { color: colors.textMain }]}>{topSpeed}</Text>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{t('drive.topSpeed')}</Text>
              </View>
              <View style={styles.metricBox}>
                <Icon name="shield" size={20} color={colors.success} />
                <Text style={[styles.metricValue, { color: colors.textMain }]}>
                  {tr.role === 'passenger' ? '—' : tr.score ?? '—'}
                </Text>
                <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Score</Text>
              </View>
            </View>
          </Card>

          {/* Speed Profile Chart */}
          {chartBars.length > 0 ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.textMuted, marginBottom: 8 }]}>
                Speed profile
              </Text>
              <View style={styles.chartRow}>
                {chartBars.map((p: any, i: number) => {
                  const spd = typeof p.speedMs === 'number' ? p.speedMs * 3.6 : 0;
                  const h = Math.max(4, Math.round((spd / maxTrackSpd) * 56));
                  return (
                    <View
                      key={i}
                      style={[
                        styles.chartBar,
                        {
                          height: h,
                          backgroundColor: spd > 100 ? colors.danger : colors.primary,
                        },
                      ]}
                    />
                  );
                })}
              </View>
            </Card>
          ) : null}

          {/* Role Toggle: I was a passenger */}
          {!selectedDriver ? (
            <Card>
              <View style={styles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scoreTitle, { color: colors.textMain }]}>I was a passenger</Text>
                  <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
                    Exclude this trip from your driving score
                  </Text>
                </View>
                <Switch
                  value={tr.role === 'passenger'}
                  onValueChange={async (isPass) => {
                    if (!backendUrl) return;
                    const ok = await driveService.updateTripRoleOrProfile(
                      tr.id,
                      currentUserId,
                      { role: isPass ? 'passenger' : 'driver', confirmDriver: !isPass },
                      backendUrl
                    );
                    if (ok) {
                      await handleOpenTrip(tr.id);
                      fetchDrivingData(false);
                    }
                  }}
                />
              </View>
            </Card>
          ) : null}

          {/* Trip Events */}
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
            Events ({selectedTripDetail.events.length})
          </Text>
          {selectedTripDetail.events.length === 0 ? (
            <Card>
              <Text style={{ color: colors.textMuted }}>No driving events detected on this trip.</Text>
            </Card>
          ) : (
            selectedTripDetail.events.map((ev) => (
              <Card key={ev.id}>
                <View style={styles.eventDetailRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.scoreTitle, { color: colors.textMain }]}>
                      {ev.type.replace('_', ' ').toUpperCase()} • {ev.severity}
                    </Text>
                    <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
                      {formatTripTimeRange(ev.started_at, ev.ended_at)} •{' '}
                      {Math.round(ev.speed_start)} km/h •{' '}
                      {ev.status === 'disputed'
                        ? 'Disputed (excluded)'
                        : ev.confidence >= 0.6
                        ? 'Confirmed'
                        : 'Uncertain (not scored)'}
                    </Text>
                  </View>
                  {ev.status !== 'disputed' && !selectedDriver ? (
                    <Button
                      title="Not me"
                      size="md"
                      variant="secondary"
                      onPress={() => handleDisputeEvent(ev.id)}
                    />
                  ) : null}
                </View>
              </Card>
            ))
          )}

          <Button
            title={t('drive.replayRoute')}
            icon="play"
            size="lg"
            fullWidth
            onPress={() => {
              onReplayTripOnMap({
                ...tr,
                routeCoordinates: trackPts.map((p: any) => [p.lat, p.lng]),
              });
              setSelectedTripDetail(null);
            }}
          />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          { paddingTop: headerTop, backgroundColor: colors.card, borderBottomColor: colors.cardBorder },
        ]}
      >
        {selectedDriver ? (
          <IconButton
            icon="arrow-left"
            accessibilityLabel={t('common.back')}
            onPress={() => setSelectedDriver(null)}
          />
        ) : null}
        <View style={styles.headerText}>
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.headerTitle, { color: colors.textMain, fontSize: simpleMode ? 24 : 22 }]}
          >
            {selectedDriver ? selectedDriver.fullName : t('drive.title')}
          </Text>
          <Text maxFontSizeMultiplier={2} style={[styles.headerSub, { color: colors.textMuted }]}>
            Week of {selectedWeekStart}
          </Text>
        </View>
        {!selectedDriver ? (
          <IconButton
            icon="settings"
            accessibilityLabel="Drive settings"
            onPress={() => setShowSettings(true)}
          />
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchDrivingData(true)}
            tintColor={colors.primary}
          />
        }
      >
        {isOffline ? <Banner message={t('common.offlineBanner')} tone="warning" /> : null}

        {/* Explicit Privacy & Consent Prompt */}
        {!selectedDriver && settings && !settings.analyticsEnabled && !settings.consentAcceptedAt ? (
          <Card style={{ gap: Spacing.sm }}>
            <Text style={[styles.scoreTitle, { color: colors.textMain }]}>
              Enable Driving Safety Analytics
            </Text>
            <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
              CareRing collects motion sensors, GPS speed, and screen/call state only while driving to compute your safety score. We never read messages, app contents, or audio. You can turn this off or delete your trips at any time.
            </Text>
            <Button title="Enable Driving Analytics" onPress={handleAcceptConsent} />
          </Card>
        ) : null}

        {/* Week Selector */}
        <View style={styles.weekRow}>
          {[
            { label: 'This week', offset: 0 },
            { label: 'Last week', offset: 1 },
            { label: '2 weeks ago', offset: 2 },
          ].map((w) => (
            <TouchableOpacity
              key={w.offset}
              onPress={() => setWeekOffset(w.offset)}
              style={[
                styles.weekChip,
                {
                  backgroundColor: weekOffset === w.offset ? colors.primary : colors.card,
                  borderColor: colors.cardBorder,
                },
              ]}
            >
              <Text
                style={{
                  color: weekOffset === w.offset ? '#fff' : colors.textMain,
                  fontWeight: '600',
                  fontSize: 12,
                }}
              >
                {w.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Co-travel confirmation banner */}
        {coTravelTrips.map((ct) => (
          <Card key={ct.id} style={{ gap: Spacing.sm, borderColor: colors.warning, borderWidth: 1 }}>
            <Text style={[styles.scoreTitle, { color: colors.textMain }]}>
              Were you driving?
            </Text>
            <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
              Trip on {formatTripDayLabel(ct.started_at)} overlapped with a circle member.
            </Text>
            <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
              <Button
                title="I was driving"
                size="md"
                onPress={async () => {
                  if (!backendUrl) return;
                  await driveService.updateTripRoleOrProfile(
                    ct.id,
                    currentUserId,
                    { role: 'driver', confirmDriver: true },
                    backendUrl
                  );
                  fetchDrivingData(false);
                }}
              />
              <Button
                title="I was a passenger"
                size="md"
                variant="secondary"
                onPress={async () => {
                  if (!backendUrl) return;
                  await driveService.updateTripRoleOrProfile(
                    ct.id,
                    currentUserId,
                    { role: 'passenger', confirmDriver: true },
                    backendUrl
                  );
                  fetchDrivingData(false);
                }}
              />
            </View>
          </Card>
        ))}

        {loading && !summary ? (
          <DriveCardSkeleton count={3} />
        ) : error && !summary ? (
          <ErrorState
            title={t('common.genericErrorTitle')}
            body={error}
            retryLabel={t('common.retry')}
            onRetry={() => fetchDrivingData(false)}
          />
        ) : (
          <>
            {/* Weekly Safety Score Ring */}
            <Card style={styles.scoreCard}>
              <View style={[styles.scoreRing, { borderColor: scoreColor }]}>
                <Text maxFontSizeMultiplier={1.6} style={[styles.scoreNum, { color: scoreColor }]}>
                  {score !== null ? score : '—'}
                </Text>
                {score !== null ? (
                  <Text maxFontSizeMultiplier={1.5} style={[styles.scoreOutOf, { color: colors.textMuted }]}>
                    / 100
                  </Text>
                ) : null}
              </View>
              <View style={styles.scoreInfo}>
                <Text
                  maxFontSizeMultiplier={2}
                  style={[styles.scoreTitle, { color: colors.textMain, fontSize: simpleMode ? 19 : 17 }]}
                >
                  {score !== null ? t('drive.weeklyScore') : 'No score yet'}
                </Text>
                <Text maxFontSizeMultiplier={2} style={[styles.scoreSub, { color: colors.textMuted }]}>
                  {score === null
                    ? `Drive ${minDistKm} km to get your first score (${distanceKm.toFixed(1)} / ${minDistKm} km)`
                    : `${distanceKm.toFixed(1)} km driven • ${
                        trend !== null ? (trend >= 0 ? `+${trend} vs last week` : `${trend} vs last week`) : 'First scored week'
                      }`}
                </Text>
                <TouchableOpacity onPress={() => setShowHowItWorks(true)}>
                  <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                    How is this calculated?
                  </Text>
                </TouchableOpacity>
              </View>
            </Card>

            {/* Event Breakdown */}
            <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
              {t('drive.eventsTitle')}
            </Text>
            <Card padding={Spacing.sm}>
              {eventSummaryRows.map((ev, idx) => (
                <React.Fragment key={ev.type}>
                  {idx > 0 ? <View style={[styles.divider, { backgroundColor: colors.divider }]} /> : null}
                  <ListItem
                    title={ev.label}
                    subtitle={
                      ev.count > 0
                        ? `Mild ${ev.mild} • Mod ${ev.moderate} • Sev ${ev.severe}`
                        : 'No events'
                    }
                    leadingIcon={ev.icon}
                    leadingIconColor={ev.color}
                    trailing={
                      <Text
                        maxFontSizeMultiplier={1.8}
                        style={[styles.eventCount, { color: ev.count > 0 ? ev.color : colors.textMuted }]}
                      >
                        {ev.count}
                      </Text>
                    }
                    showChevron={ev.count > 0}
                    onPress={() => {
                      if (ev.count > 0) setSelectedEventType(ev.type);
                    }}
                  />
                </React.Fragment>
              ))}
            </Card>

            {/* Circle Leaderboard */}
            {!selectedDriver && summary && summary.leaderboard.length > 0 ? (
              <>
                <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
                  {t('drive.leaderboard')}
                </Text>
                <Card padding={Spacing.sm}>
                  {summary.leaderboard.map((entry, idx) => {
                    const member = members.find((m) => m.id === entry.userId);
                    const name = entry.fullName || member?.fullName || 'Member';
                    return (
                      <React.Fragment key={entry.userId}>
                        {idx > 0 ? <View style={[styles.divider, { backgroundColor: colors.divider }]} /> : null}
                        <ListItem
                          title={entry.rank !== null ? `${entry.rank}. ${name}` : name}
                          subtitle={
                            !entry.scoreVisible && entry.userId !== currentUserId
                              ? 'Score hidden'
                              : `${entry.tripCount} trips • ${entry.distanceKm.toFixed(1)} km`
                          }
                          leading={<Avatar name={name} avatarUrl={member?.avatarUrl} size={40} />}
                          trailing={
                            <Text
                              maxFontSizeMultiplier={1.6}
                              style={[
                                styles.lbScore,
                                { color: entry.score !== null ? colors.primary : colors.textMuted },
                              ]}
                            >
                              {entry.score !== null ? entry.score : '—'}
                            </Text>
                          }
                          showChevron={entry.scoreVisible || entry.userId === currentUserId}
                          onPress={() => {
                            if (entry.scoreVisible || entry.userId === currentUserId) {
                              setSelectedDriver(entry);
                            }
                          }}
                        />
                      </React.Fragment>
                    );
                  })}
                </Card>
              </>
            ) : null}

            {/* Recent Trips */}
            <Text maxFontSizeMultiplier={2} style={[styles.sectionTitle, { color: colors.textMuted }]}>
              {t('drive.tripsTitle')}
            </Text>
            {trips.length === 0 ? (
              <EmptyState
                icon="navigation"
                title={t('drive.noTripsTitle')}
                body={t('drive.noTripsBody')}
              />
            ) : (
              trips.map((trip) => (
                <Card key={trip.id} onPress={() => handleOpenTrip(trip.id)}>
                  <ListItem
                    title={trip.end_address || 'Completed trip'}
                    subtitle={`${formatTripDayLabel(trip.started_at)} • ${formatDistance(
                      Number(trip.distance_m || 0),
                      distancePrefs.unit
                    )} • ${Math.max(1, Math.round(Number(trip.duration_s || 0) / 60))}m`}
                    leadingIcon="navigation"
                    trailing={
                      <Text style={[styles.lbScore, { color: colors.primary }]}>
                        {trip.role === 'passenger' ? 'Passenger' : trip.score ?? '—'}
                      </Text>
                    }
                    showChevron
                  />
                </Card>
              ))
            )}
          </>
        )}
      </ScrollView>

      {/* Event List Modal */}
      <Modal visible={selectedEventType !== null} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.scoreTitle, { color: colors.textMain }]}>
                {EVENT_TYPE_META.find((m) => m.type === selectedEventType)?.label || 'Events'}
              </Text>
              <IconButton icon="x" accessibilityLabel="Close" onPress={() => setSelectedEventType(null)} />
            </View>
            <ScrollView style={{ maxHeight: 420 }}>
              {allWeekEvents
                .filter((e) => e.type === selectedEventType && e.status !== 'disputed')
                .map((ev) => (
                  <View key={ev.id} style={[styles.eventModalItem, { borderBottomColor: colors.divider }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.scoreTitle, { color: colors.textMain }]}>
                        {ev.severity.toUpperCase()} • {Math.round(ev.speed_start)} km/h
                      </Text>
                      <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
                        {formatTripDayLabel(ev.started_at)} {formatTripTimeRange(ev.started_at, ev.ended_at)} •{' '}
                        {ev.confidence >= 0.6 ? 'Confirmed' : 'Uncertain'}
                      </Text>
                    </View>
                    {!selectedDriver ? (
                      <Button
                        title="Not me / wrong"
                        size="md"
                        variant="secondary"
                        onPress={() => handleDisputeEvent(ev.id)}
                      />
                    ) : null}
                  </View>
                ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* How is this calculated? Modal */}
      <Modal visible={showHowItWorks} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, gap: Spacing.sm }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.scoreTitle, { color: colors.textMain }]}>How your score is calculated</Text>
              <IconButton icon="x" accessibilityLabel="Close" onPress={() => setShowHowItWorks(false)} />
            </View>
            <Text style={[styles.scoreSub, { color: colors.textMuted }]}>
              • Only confirmed driver trips (Car / Two-wheeler) count. Trips under 1 km or 3 min and passenger trips are excluded.{'\n'}
              • Weekly scores require at least 10 km of driving.{'\n'}
              • Each confirmed event (confidence ≥ 0.6) adds a weighted penalty (mild 1, moderate 3, severe 6) scaled by event type.{'\n'}
              • Penalty per 100 km = 100 × sum(weights) / (distance_km + 20).{'\n'}
              • Score = round(100 × exp(-0.04 × penalty_per_100km)).
            </Text>
          </View>
        </View>
      </Modal>

      {/* Settings & Debug Drive Recorder Modal */}
      <Modal visible={showSettings} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, gap: Spacing.md }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.scoreTitle, { color: colors.textMain }]}>Driving Settings</Text>
              <IconButton icon="x" accessibilityLabel="Close" onPress={() => setShowSettings(false)} />
            </View>

            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textMain, fontWeight: '600' }}>Driving analytics</Text>
              <Switch
                value={settings?.analyticsEnabled ?? false}
                onValueChange={async (val) => {
                  if (!backendUrl) return;
                  const u = await driveService.updateDriveSettings(
                    currentUserId,
                    { analyticsEnabled: val, consentAccepted: val },
                    backendUrl
                  );
                  if (u) setSettings(u);
                }}
              />
            </View>

            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textMain, fontWeight: '600' }}>Show my score to circle</Text>
              <Switch
                value={settings?.scoreVisibleToCircle ?? true}
                onValueChange={async (val) => {
                  if (!backendUrl) return;
                  const u = await driveService.updateDriveSettings(
                    currentUserId,
                    { scoreVisibleToCircle: val },
                    backendUrl
                  );
                  if (u) setSettings(u);
                }}
              />
            </View>

            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textMain, fontWeight: '600' }}>Vehicle profile</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['car', 'two_wheeler'] as VehicleProfile[]).map((vp) => (
                  <TouchableOpacity
                    key={vp}
                    onPress={async () => {
                      if (!backendUrl) return;
                      const u = await driveService.updateDriveSettings(
                        currentUserId,
                        { vehicleProfile: vp },
                        backendUrl
                      );
                      if (u) setSettings(u);
                    }}
                    style={[
                      styles.weekChip,
                      {
                        backgroundColor:
                          (settings?.vehicleProfile || 'car') === vp ? colors.primary : colors.background,
                        borderColor: colors.cardBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: (settings?.vehicleProfile || 'car') === vp ? '#fff' : colors.textMain,
                        fontSize: 12,
                      }}
                    >
                      {vp === 'car' ? 'Car' : 'Two-wheeler'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Debug Drive Recorder */}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: Spacing.sm, gap: 8 }}>
              <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
                Developer Drive Recorder
              </Text>
              {!isDebugRecording ? (
                <Button
                  title="Start Debug Recording"
                  variant="secondary"
                  size="md"
                  onPress={() => {
                    driveTripRecorder.startDebugRecording('mount');
                    setIsDebugRecording(true);
                  }}
                />
              ) : (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {(['hard_brake', 'rapid_accel', 'sharp_turn', 'speeding', 'phone_use'] as const).map(
                      (lbl) => (
                        <Button
                          key={lbl}
                          title={`+ ${lbl.replace('_', ' ')}`}
                          size="md"
                          variant="secondary"
                          onPress={() => driveTripRecorder.addDebugLabel(lbl)}
                        />
                      )
                    )}
                  </View>
                  <Button
                    title="Stop & Save Recording"
                    size="md"
                    onPress={async () => {
                      const rec = await driveTripRecorder.stopDebugRecording();
                      setIsDebugRecording(false);
                      Alert.alert(
                        'Recording Saved',
                        `Saved ${rec?.gpsTrack.length || 0} GPS pts & ${rec?.labels.length || 0} labels.`
                      );
                    }}
                  />
                </View>
              )}
            </View>

            <Button
              title="Delete all my driving data"
              variant="danger"
              onPress={() => {
                Alert.alert('Delete Driving Data', 'Permanently delete all your trips and scores?', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                      if (!backendUrl) return;
                      await driveService.deleteAllTrips(currentUserId, backendUrl);
                      setShowSettings(false);
                      fetchDrivingData(false);
                    },
                  },
                ]);
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
  },
  headerText: { flex: 1, gap: 2 },
  headerTitle: { fontWeight: '800' },
  headerSub: { fontSize: 13 },
  scrollContent: { padding: Spacing.base, paddingBottom: 120, gap: Spacing.md },
  weekRow: { flexDirection: 'row', gap: Spacing.sm },
  weekChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  scoreCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.base },
  scoreRing: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreNum: { fontSize: 26, fontWeight: '800' },
  scoreOutOf: { fontSize: 11, fontWeight: '600' },
  scoreInfo: { flex: 1, gap: 4 },
  scoreTitle: { fontWeight: '800' },
  scoreSub: { fontSize: 13, lineHeight: 18 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: Spacing.xs,
  },
  divider: { height: 1, marginHorizontal: Spacing.xs },
  eventCount: { fontSize: 16, fontWeight: '800' },
  lbScore: { fontSize: 16, fontWeight: '800' },
  metricsCard: { padding: Spacing.base },
  metricsRow: { flexDirection: 'row', justifyContent: 'space-around' },
  metricBox: { alignItems: 'center', gap: 4 },
  metricValue: { fontSize: 18, fontWeight: '800' },
  metricLabel: { fontSize: 12 },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', height: 60, gap: 3 },
  chartBar: { flex: 1, borderRadius: 2 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  eventDetailRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: Spacing.lg,
    paddingBottom: 36,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  eventModalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    gap: Spacing.sm,
  },
});
