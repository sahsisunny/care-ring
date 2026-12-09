import {
  analyzeTrip,
  computeScoreFromEvents,
  computeWeeklyScore,
  DetectedEvent,
  DRIVE_CONFIG,
  GpsSample,
  haversineMeters,
  PhoneSignalSample,
  ScoringTripInput,
  TripMode,
  TripRole,
  TripStatus,
  VehicleProfile,
} from '@carering/drive-core';
import { query } from '../db';
import { speedLimitProvider } from './speedLimitProvider';
import { roomManager } from '../ws/roomManager';
import { notificationService } from './notificationService';
import { reverseGeocode } from './geocodingService';

/**
 * Compute Monday-start week_start (YYYY-MM-DD) in the user's IANA timezone.
 */
export function getMondayWeekStart(dateInput: Date | string, timeZone = 'UTC'): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  let localStr = '';
  try {
    localStr = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    localStr = d.toISOString().slice(0, 10);
  }
  const [y, m, day] = localStr.split('-').map(Number);
  const utcMidnight = new Date(Date.UTC(y, m - 1, day));
  const dow = utcMidnight.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() + diffToMon);
  return utcMidnight.toISOString().slice(0, 10);
}

/**
 * Check if two 1 Hz GPS tracks overlap >= 80% in time and space for >= 1 km.
 */
function checkCoTravelOverlap(trackA: GpsSample[], trackB: GpsSample[]): boolean {
  if (trackA.length < 10 || trackB.length < 10) return false;
  const cfg = DRIVE_CONFIG.modeAndRole;

  let matchedCount = 0;
  let matchedDistanceM = 0;
  let lastMatched: GpsSample | null = null;
  let bIdx = 0;

  for (const a of trackA) {
    while (bIdx < trackB.length - 1 && trackB[bIdx].timestampMs < a.timestampMs - cfg.coTravelTimeToleranceS * 1000) {
      bIdx++;
    }
    let found = false;
    for (let j = bIdx; j < trackB.length && trackB[j].timestampMs <= a.timestampMs + cfg.coTravelTimeToleranceS * 1000; j++) {
      if (haversineMeters(a.lat, a.lng, trackB[j].lat, trackB[j].lng) <= cfg.coTravelSpatialToleranceM) {
        found = true;
        break;
      }
    }
    if (found) {
      matchedCount++;
      if (lastMatched) {
        matchedDistanceM += haversineMeters(lastMatched.lat, lastMatched.lng, a.lat, a.lng);
      }
      lastMatched = a;
    }
  }

  const ratio = matchedCount / trackA.length;
  return ratio >= cfg.coTravelMinOverlapRatio && matchedDistanceM >= cfg.coTravelMinDistanceM;
}

export async function recomputeWeeklyScoreForUser(
  userId: string,
  referenceDate: Date | string
): Promise<{
  weekStart: string;
  score: number | null;
  distanceKm: number;
  tripCount: number;
  penalty: number;
  eventCounts: Record<string, number>;
}> {
  const settingsRows = await query<{ timezone: string; score_visible_to_circle: boolean }>(
    `SELECT timezone, score_visible_to_circle FROM user_drive_settings WHERE user_id = $1`,
    [userId]
  );
  const tz = settingsRows[0]?.timezone || 'UTC';
  const weekStart = getMondayWeekStart(referenceDate, tz);

  // Fetch all trips in this Monday-start week [weekStart, weekStart + 7 days)
  const tripRows = await query<{
    id: string;
    distance_m: number;
    mode: TripMode;
    role: TripRole;
    status: TripStatus;
  }>(
    `
    SELECT id, distance_m, mode, role, status
    FROM trips
    WHERE user_id = $1
      AND (started_at AT TIME ZONE $2)::date >= $3::date
      AND (started_at AT TIME ZONE $2)::date < ($3::date + INTERVAL '7 days')
    `,
    [userId, tz, weekStart]
  );

  const tripIds = tripRows.map((t) => t.id);
  let eventRows: Array<{
    trip_id: string;
    client_event_id: string;
    type: any;
    severity: any;
    status: any;
    confidence: string | number;
    started_at: string;
    ended_at: string;
  }> = [];

  if (tripIds.length > 0) {
    eventRows = await query(
      `
      SELECT trip_id, client_event_id, type, severity, status, confidence, started_at, ended_at
      FROM drive_events
      WHERE trip_id = ANY($1::uuid[])
      `,
      [tripIds]
    );
  }

  const eventsByTrip = new Map<string, ScoringTripInput['events']>();
  for (const e of eventRows) {
    const arr = eventsByTrip.get(e.trip_id) || [];
    arr.push({
      clientEventId: e.client_event_id,
      type: e.type,
      severity: e.severity,
      status: e.status,
      confidence: Number(e.confidence),
      startedAtMs: new Date(e.started_at).getTime(),
      endedAtMs: new Date(e.ended_at).getTime(),
    });
    eventsByTrip.set(e.trip_id, arr);
  }

  const scoringTrips: ScoringTripInput[] = tripRows.map((t) => ({
    id: t.id,
    distanceM: Number(t.distance_m),
    mode: t.mode,
    role: t.role,
    status: t.status,
    events: eventsByTrip.get(t.id) || [],
  }));

  const weekly = computeWeeklyScore(scoringTrips);

  const eventCounts: Record<string, number> = {
    speeding: 0,
    phone_use: 0,
    rapid_acceleration: 0,
    hard_braking: 0,
    sharp_turn: 0,
  };
  for (const t of scoringTrips) {
    if (t.status !== 'complete' || (t.mode !== 'driving' && t.mode !== 'two_wheeler') || t.role === 'passenger') {
      continue;
    }
    for (const ev of t.events) {
      if (ev.status === 'confirmed' && ev.confidence >= DRIVE_CONFIG.detectors.common.minConfidenceToScore) {
        eventCounts[ev.type] = (eventCounts[ev.type] || 0) + 1;
      }
    }
  }

  await query(
    `
    INSERT INTO driver_scores_weekly (user_id, week_start, distance_km, trip_count, penalty, score, score_version, event_counts, updated_at)
    VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8::jsonb, NOW())
    ON CONFLICT (user_id, week_start) DO UPDATE SET
      distance_km = EXCLUDED.distance_km,
      trip_count = EXCLUDED.trip_count,
      penalty = EXCLUDED.penalty,
      score = EXCLUDED.score,
      score_version = EXCLUDED.score_version,
      event_counts = EXCLUDED.event_counts,
      updated_at = NOW()
    `,
    [
      userId,
      weekStart,
      weekly.totalDistanceKm,
      weekly.qualifyingTripCount,
      weekly.penaltyPer100Km,
      weekly.score,
      DRIVE_CONFIG.scoreVersion,
      JSON.stringify(eventCounts),
    ]
  );

  return {
    weekStart,
    score: weekly.score,
    distanceKm: weekly.totalDistanceKm,
    tripCount: weekly.qualifyingTripCount,
    penalty: weekly.penaltyPer100Km,
    eventCounts,
  };
}

/**
 * Authoritative server-side trip processing:
 * 1. Loads track + candidate events + phone signals
 * 2. Fetches map-matched road speed limits via SpeedLimitProvider
 * 3. Runs drive-core analyzeTrip (speeding + track-based maneuvers + phone use)
 *    and reconciles candidate maneuver events that carry 10 Hz evidence windows
 * 4. Checks co-travel overlap within the circle
 * 5. Persists authoritative drive_events, trip score, and weekly aggregate
 * 6. Broadcasts DRIVE_TRIP_COMPLETED / DRIVE_SCORE_UPDATED via WebSocket
 */
export async function processTripAuthoritative(
  tripId: string,
  options?: { isReprocess?: boolean }
): Promise<{
  tripId: string;
  previousScore: number | null;
  newScore: number | null;
  status: TripStatus;
  eventCount: number;
}> {
  const startWallMs = Date.now();
  const tripRows = await query<any>(`SELECT * FROM trips WHERE id = $1`, [tripId]);
  if (tripRows.length === 0) {
    throw new Error(`Trip not found: ${tripId}`);
  }
  const trip = tripRows[0];
  const previousScore: number | null = trip.score ?? null;

  const trackRows = await query<{ points_json: GpsSample[] }>(
    `SELECT points_json FROM trip_tracks WHERE trip_id = $1`,
    [tripId]
  );
  const gpsTrack: GpsSample[] = Array.isArray(trackRows[0]?.points_json) ? trackRows[0].points_json : [];
  const phoneSignals: PhoneSignalSample[] = Array.isArray(trip.phone_signals) ? trip.phone_signals : [];
  const vehicleProfile: VehicleProfile = trip.vehicle_profile === 'two_wheeler' ? 'two_wheeler' : 'car';

  if (gpsTrack.length < 2) {
    await query(
      `UPDATE trips SET status = 'discarded', updated_at = NOW() WHERE id = $1`,
      [tripId]
    );
    return { tripId, previousScore, newScore: null, status: 'discarded', eventCount: 0 };
  }

  // 1. Fetch road speed limits
  const speedLimits = await speedLimitProvider.getSpeedLimitsForTrack(gpsTrack);

  // 2. Run pure drive-core analysis on 1 Hz GPS + phone signals + speed limits
  const analysis = analyzeTrip({
    gpsTrack,
    phoneSignals,
    speedLimits,
    vehicleProfile,
    carBluetoothConnected: Boolean(trip.car_bluetooth_connected),
    carPlayOrAndroidAuto: Boolean(trip.carplay_or_android_auto),
  });

  // 3. Reconcile existing candidate events (which may have 10Hz IMU evidence windows from phone)
  const existingEvents = await query<any>(
    `SELECT * FROM drive_events WHERE trip_id = $1`,
    [tripId]
  );
  const disputedIds = new Set(
    existingEvents.filter((e) => e.status === 'disputed').map((e) => e.client_event_id)
  );

  // Keep phone-submitted maneuver/phone_use events that have 10Hz evidence windows
  // and re-score their confidence/status, while replacing speeding events with authoritative map-matched speeding.
  const mergedEventsMap = new Map<string, DetectedEvent>();
  for (const ev of analysis.events) {
    if (disputedIds.has(ev.clientEventId)) {
      ev.status = 'disputed';
    }
    mergedEventsMap.set(ev.clientEventId, ev);
  }

  for (const existing of existingEvents) {
    if (existing.type === 'speeding') continue; // Server map-matched speeding is always authoritative
    if (!mergedEventsMap.has(existing.client_event_id)) {
      const conf = Number(existing.confidence);
      const status =
        existing.status === 'disputed'
          ? 'disputed'
          : conf >= DRIVE_CONFIG.detectors.common.minConfidenceToScore
          ? 'confirmed'
          : 'uncertain';
      mergedEventsMap.set(existing.client_event_id, {
        clientEventId: existing.client_event_id,
        type: existing.type,
        severity: existing.severity,
        status,
        startedAtMs: new Date(existing.started_at).getTime(),
        endedAtMs: new Date(existing.ended_at).getTime(),
        peakValue: Number(existing.peak_value || 0),
        meanValue: Number(existing.mean_value || 0),
        speedStartKmh: Number(existing.speed_start || 0),
        speedEndKmh: Number(existing.speed_end || 0),
        lat: 0,
        lng: 0,
        confidence: conf,
        signals: existing.signals || {},
        evidence: existing.evidence || [],
        detectorVersion: DRIVE_CONFIG.detectorVersion,
      });
    }
  }

  const finalEvents = Array.from(mergedEventsMap.values());

  // 4. Determine trip status (discarded < 1km or < 3min, or co-travel needs_confirmation)
  let finalStatus: TripStatus = 'complete';
  const distanceM = Math.max(Number(trip.distance_m || 0), analysis.distanceM);
  const durationS = Math.max(Number(trip.duration_s || 0), analysis.durationS);

  if (
    distanceM < DRIVE_CONFIG.tripLifecycle.minTripDistanceM ||
    durationS < DRIVE_CONFIG.tripLifecycle.minTripDurationS
  ) {
    finalStatus = 'discarded';
  }

  // Respect user-explicit role if already set to driver/passenger
  let finalRole: TripRole = trip.role || analysis.modeClassification.role;
  let finalRoleConf = Number(trip.role_confidence ?? analysis.modeClassification.roleConfidence);
  const finalMode: TripMode = trip.mode && trip.mode !== 'unknown' ? trip.mode : analysis.modeClassification.mode;

  // Co-travel detection with circle members (only if role isn't already confirmed by CarPlay/BT or user)
  if (finalStatus === 'complete' && trip.circle_id && finalRole !== 'passenger' && finalRoleConf < 0.9) {
    const peerTrips = await query<{ id: string; user_id: string; points_json: GpsSample[] }>(
      `
      SELECT t.id, t.user_id, tt.points_json
      FROM trips t
      JOIN trip_tracks tt ON tt.trip_id = t.id
      WHERE t.circle_id = $1
        AND t.user_id <> $2
        AND t.status IN ('complete', 'needs_confirmation')
        AND t.started_at <= $4::timestamptz
        AND t.ended_at >= $3::timestamptz
      `,
      [trip.circle_id, trip.user_id, trip.started_at, trip.ended_at]
    );

    for (const peer of peerTrips) {
      const peerTrack: GpsSample[] = Array.isArray(peer.points_json) ? peer.points_json : [];
      if (checkCoTravelOverlap(gpsTrack, peerTrack)) {
        finalStatus = 'needs_confirmation';
        // Flag peer too if not yet confirmed
        await query(
          `UPDATE trips SET status = 'needs_confirmation', updated_at = NOW() WHERE id = $1 AND role_confidence < 0.9`,
          [peer.id]
        );
        notificationService
          .saveNotification(
            trip.user_id,
            trip.circle_id,
            null,
            'DRIVE_COTRAVEL_CONFIRM',
            'Were you driving?',
            'We noticed you traveled together with a circle member. Confirm if you were the driver.',
            { tripId }
          )
          .catch(() => {});
        break;
      }
    }
  }

  // 5. Persist authoritative events (replace non-evidence fields on conflict, preserve disputed)
  for (const ev of finalEvents) {
    await query(
      `
      INSERT INTO drive_events (
        client_event_id, trip_id, user_id, type, severity, started_at, ended_at,
        peak_value, mean_value, speed_start, speed_end, geom,
        road_speed_limit, limit_source, confidence, signals, evidence, status, detector_version
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        CASE WHEN $12::double precision <> 0 OR $13::double precision <> 0 THEN ST_SetSRID(ST_MakePoint($13, $12), 4326) ELSE NULL END,
        $14, $15, $16, $17::jsonb, $18::jsonb, $19, $20
      )
      ON CONFLICT (client_event_id) DO UPDATE SET
        type = EXCLUDED.type,
        severity = EXCLUDED.severity,
        peak_value = EXCLUDED.peak_value,
        mean_value = EXCLUDED.mean_value,
        road_speed_limit = COALESCE(EXCLUDED.road_speed_limit, drive_events.road_speed_limit),
        limit_source = EXCLUDED.limit_source,
        confidence = EXCLUDED.confidence,
        signals = EXCLUDED.signals,
        evidence = COALESCE(NULLIF(EXCLUDED.evidence, '[]'::jsonb), drive_events.evidence),
        status = CASE WHEN drive_events.status = 'disputed' THEN 'disputed' ELSE EXCLUDED.status END,
        detector_version = EXCLUDED.detector_version
      `,
      [
        ev.clientEventId,
        tripId,
        trip.user_id,
        ev.type,
        ev.severity,
        new Date(ev.startedAtMs).toISOString(),
        new Date(ev.endedAtMs).toISOString(),
        ev.peakValue,
        ev.meanValue,
        ev.speedStartKmh,
        ev.speedEndKmh,
        ev.lat,
        ev.lng,
        ev.roadSpeedLimitKmh ?? null,
        ev.limitSource ?? 'none',
        ev.confidence,
        JSON.stringify(ev.signals),
        JSON.stringify(ev.evidence),
        ev.status,
        DRIVE_CONFIG.detectorVersion,
      ]
    );
  }

  // 6. Compute per-trip score
  const scoreBreakdown = computeScoreFromEvents(finalEvents, distanceM / 1000, {
    enforceMinDistanceKm: false,
  });

  // Reverse geocode start/end addresses if missing
  let startAddress = trip.start_address;
  let endAddress = trip.end_address;
  if (!startAddress && gpsTrack[0]) {
    startAddress = await reverseGeocode(gpsTrack[0].lat, gpsTrack[0].lng).catch(() => null);
  }
  if (!endAddress && gpsTrack[gpsTrack.length - 1]) {
    const last = gpsTrack[gpsTrack.length - 1];
    endAddress = await reverseGeocode(last.lat, last.lng).catch(() => null);
  }

  // Build PostGIS LineString WKT from simplified GPS track (max 200 vertices)
  const step = Math.max(1, Math.floor(gpsTrack.length / 200));
  const routePts: GpsSample[] = [];
  for (let i = 0; i < gpsTrack.length; i += step) routePts.push(gpsTrack[i]);
  if (routePts[routePts.length - 1] !== gpsTrack[gpsTrack.length - 1]) {
    routePts.push(gpsTrack[gpsTrack.length - 1]);
  }
  const lineWkt =
    routePts.length >= 2
      ? `LINESTRING(${routePts.map((p) => `${p.lng} ${p.lat}`).join(', ')})`
      : null;

  await query(
    `
    UPDATE trips SET
      distance_m = $2,
      duration_s = $3,
      max_speed = $4,
      avg_speed = $5,
      mode = $6,
      role = $7,
      role_confidence = $8,
      status = $9,
      score = $10,
      score_version = $11,
      detector_version = $12,
      data_quality = $13::jsonb,
      score_breakdown = $14::jsonb,
      start_address = COALESCE($15, start_address),
      end_address = COALESCE($16, end_address),
      route = CASE WHEN $17::text IS NOT NULL THEN ST_GeomFromText($17, 4326) ELSE route END,
      updated_at = NOW()
    WHERE id = $1
    `,
    [
      tripId,
      distanceM,
      durationS,
      analysis.maxSpeedKmh,
      analysis.avgSpeedKmh,
      finalMode,
      finalRole,
      finalRoleConf,
      finalStatus,
      scoreBreakdown.score,
      DRIVE_CONFIG.scoreVersion,
      DRIVE_CONFIG.detectorVersion,
      JSON.stringify(analysis.dataQuality),
      JSON.stringify(scoreBreakdown),
      startAddress,
      endAddress,
      lineWkt,
    ]
  );

  // 7. Update weekly score aggregate
  const weekly = await recomputeWeeklyScoreForUser(trip.user_id, trip.started_at);

  // 8. Structured observability log
  const distKm = Math.max(0.01, distanceM / 1000);
  const confirmedCount = finalEvents.filter((e) => e.status === 'confirmed').length;
  const uncertainCount = finalEvents.filter((e) => e.status === 'uncertain').length;
  const eventsPer100Km = Math.round(((confirmedCount * 100) / distKm) * 10) / 10;
  const lowConfPct =
    finalEvents.length > 0 ? Math.round((uncertainCount / finalEvents.length) * 100) : 0;

  console.log(
    JSON.stringify({
      metric: 'drive_trip_processed',
      tripId,
      userId: trip.user_id,
      status: finalStatus,
      distanceKm: Math.round(distKm * 100) / 100,
      eventsPer100Km,
      lowConfPct,
      gpsCoveragePct: analysis.dataQuality.gpsCoveragePct,
      processingMs: Date.now() - startWallMs,
      isReprocess: Boolean(options?.isReprocess),
      scoreDelta:
        previousScore !== null && scoreBreakdown.score !== null
          ? scoreBreakdown.score - previousScore
          : null,
    })
  );

  // 9. Broadcast WebSocket updates to circle (respecting visibility)
  if (trip.circle_id && !options?.isReprocess) {
    const visRows = await query<{ score_visible_to_circle: boolean }>(
      `SELECT score_visible_to_circle FROM user_drive_settings WHERE user_id = $1`,
      [trip.user_id]
    );
    const visible = visRows[0]?.score_visible_to_circle ?? true;

    roomManager.broadcastToCircle(trip.circle_id, {
      type: 'DRIVE_TRIP_COMPLETED',
      data: {
        tripId,
        userId: trip.user_id,
        status: finalStatus,
        distanceM,
        durationS,
        score: visible ? scoreBreakdown.score : null,
      },
    } as any);

    if (visible) {
      roomManager.broadcastToCircle(trip.circle_id, {
        type: 'DRIVE_SCORE_UPDATED',
        data: {
          userId: trip.user_id,
          weekStart: weekly.weekStart,
          score: weekly.score,
          distanceKm: weekly.distanceKm,
          tripCount: weekly.tripCount,
        },
      } as any);
    }
  }

  return {
    tripId,
    previousScore,
    newScore: scoreBreakdown.score,
    status: finalStatus,
    eventCount: confirmedCount,
  };
}
