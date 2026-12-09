import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { computeScoreFromEvents, DRIVE_CONFIG, GpsSample } from '@carering/drive-core';
import { query } from '../db';
import { normalizeToUuid } from '../utils/uuid';
import {
  getMondayWeekStart,
  processTripAuthoritative,
  recomputeWeeklyScoreForUser,
} from '../services/drivePipelineService';
import { driveQueueService } from '../services/driveQueueService';

function getRequesterUuid(request: any, fallbackUserId?: string): string | null {
  const raw =
    (request.headers['x-user-id'] as string) ||
    (request.query as any)?.requesterId ||
    fallbackUserId ||
    '';
  if (!raw || !raw.trim()) return null;
  return normalizeToUuid(raw.trim());
}

async function isCircleMember(circleUuid: string, userUuid: string): Promise<boolean> {
  const rows = await query<{ ok: number }>(
    `SELECT 1 AS ok FROM circle_members WHERE circle_id = $1 AND user_id = $2 LIMIT 1`,
    [circleUuid, userUuid]
  );
  return rows.length > 0;
}

const GpsPointSchema = z.object({
  timestampMs: z.number(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedMs: z.number().min(0),
  speedAccuracyMs: z.number().nullable().optional(),
  headingDeg: z.number().nullable().optional(),
  accuracyM: z.number().nullable().optional(),
  altitudeM: z.number().nullable().optional(),
});

const EvidencePointSchema = z.object({
  timestampMs: z.number(),
  speedKmh: z.number(),
  aLong: z.number(),
  aLat: z.number(),
  headingDeg: z.number(),
  screenOn: z.boolean().optional(),
  onCall: z.boolean().optional(),
  audioRoute: z
    .enum(['bluetooth', 'wired', 'car_audio', 'speaker', 'earpiece', 'unknown'])
    .optional(),
});

const CandidateEventSchema = z.object({
  clientEventId: z.string().min(1),
  type: z.enum(['rapid_acceleration', 'hard_braking', 'sharp_turn', 'speeding', 'phone_use']),
  severity: z.enum(['mild', 'moderate', 'severe']),
  status: z.enum(['confirmed', 'uncertain', 'disputed']).optional(),
  startedAtMs: z.number(),
  endedAtMs: z.number(),
  peakValue: z.number(),
  meanValue: z.number(),
  speedStartKmh: z.number(),
  speedEndKmh: z.number(),
  lat: z.number(),
  lng: z.number(),
  roadSpeedLimitKmh: z.number().nullable().optional(),
  limitSource: z.enum(['posted', 'inferred', 'none']).optional(),
  confidence: z.number().min(0).max(1),
  signals: z.record(z.unknown()).default({}),
  evidence: z.array(EvidencePointSchema).default([]),
  detectorVersion: z.string().default(DRIVE_CONFIG.detectorVersion),
});

const PhoneSignalSchema = z.object({
  timestampMs: z.number(),
  screenOn: z.boolean().optional(),
  unlocked: z.boolean().optional(),
  onCall: z.boolean().optional(),
  audioRoute: z
    .enum(['bluetooth', 'wired', 'car_audio', 'speaker', 'earpiece', 'unknown'])
    .optional(),
  carConnected: z.boolean().optional(),
});

const TripUpsertSchema = z.object({
  clientTripId: z.string().min(1),
  userId: z.string().min(1),
  circleId: z.string().nullable().optional(),
  startedAtMs: z.number(),
  endedAtMs: z.number().optional(),
  vehicleProfile: z.enum(['car', 'two_wheeler']).default('car'),
  mode: z
    .enum(['driving', 'two_wheeler', 'cycling', 'public_transit', 'walking', 'unknown'])
    .optional(),
  role: z.enum(['driver', 'passenger', 'unknown']).optional(),
  roleConfidence: z.number().min(0).max(1).optional(),
  carBluetoothConnected: z.boolean().optional(),
  carPlayOrAndroidAuto: z.boolean().optional(),
  gpsTrack: z.array(GpsPointSchema).default([]),
  phoneSignals: z.array(PhoneSignalSchema).default([]),
  candidateEvents: z.array(CandidateEventSchema).default([]),
  detectorVersion: z.string().default(DRIVE_CONFIG.detectorVersion),
});

export async function driveRoutes(fastify: FastifyInstance) {
  // 1. POST /api/trips — Idempotent upsert / chunk upload
  fastify.post('/api/trips', async (request, reply) => {
    const parsed = TripUpsertSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.format() });
    }

    const body = parsed.data;
    const userUuid = normalizeToUuid(body.userId);
    const circleUuid = body.circleId ? normalizeToUuid(body.circleId) : null;

    if (circleUuid) {
      const member = await isCircleMember(circleUuid, userUuid);
      if (!member) {
        return reply.status(403).send({ error: 'User is not a member of this circle' });
      }
    }

    const startPt = body.gpsTrack[0];
    const endPt = body.gpsTrack[body.gpsTrack.length - 1];
    const startedAtIso = new Date(body.startedAtMs).toISOString();
    const endedAtIso = body.endedAtMs ? new Date(body.endedAtMs).toISOString() : null;

    const tripRows = await query<{ id: string }>(
      `
      INSERT INTO trips (
        client_trip_id, user_id, circle_id, started_at, ended_at,
        start_geom, end_geom, mode, vehicle_profile, role, role_confidence,
        status, detector_version, phone_signals, car_bluetooth_connected, carplay_or_android_auto
      )
      VALUES (
        $1, $2, $3, $4, $5,
        CASE WHEN $6::double precision IS NOT NULL THEN ST_SetSRID(ST_MakePoint($7, $6), 4326) ELSE NULL END,
        CASE WHEN $8::double precision IS NOT NULL THEN ST_SetSRID(ST_MakePoint($9, $8), 4326) ELSE NULL END,
        $10, $11, $12, $13,
        'recording', $14, $15::jsonb, $16, $17
      )
      ON CONFLICT (client_trip_id) DO UPDATE SET
        ended_at = COALESCE(EXCLUDED.ended_at, trips.ended_at),
        end_geom = COALESCE(EXCLUDED.end_geom, trips.end_geom),
        phone_signals = CASE
          WHEN jsonb_array_length(EXCLUDED.phone_signals) > 0
          THEN trips.phone_signals || EXCLUDED.phone_signals
          ELSE trips.phone_signals
        END,
        car_bluetooth_connected = trips.car_bluetooth_connected OR EXCLUDED.car_bluetooth_connected,
        carplay_or_android_auto = trips.carplay_or_android_auto OR EXCLUDED.carplay_or_android_auto,
        updated_at = NOW()
      RETURNING id
      `,
      [
        body.clientTripId,
        userUuid,
        circleUuid,
        startedAtIso,
        endedAtIso,
        startPt ? startPt.lat : null,
        startPt ? startPt.lng : null,
        endPt ? endPt.lat : null,
        endPt ? endPt.lng : null,
        body.mode || (body.vehicleProfile === 'two_wheeler' ? 'two_wheeler' : 'driving'),
        body.vehicleProfile,
        body.role || 'unknown',
        body.roleConfidence ?? 0.5,
        body.detectorVersion,
        JSON.stringify(body.phoneSignals),
        Boolean(body.carBluetoothConnected),
        Boolean(body.carPlayOrAndroidAuto),
      ]
    );

    const tripId = tripRows[0].id;

    // Append / merge 1 Hz track points idempotently sorted by timestampMs
    if (body.gpsTrack.length > 0) {
      const existingTrack = await query<{ points_json: GpsSample[] }>(
        `SELECT points_json FROM trip_tracks WHERE trip_id = $1`,
        [tripId]
      );
      const prevPts: GpsSample[] = Array.isArray(existingTrack[0]?.points_json)
        ? existingTrack[0].points_json
        : [];
      const byTs = new Map<number, GpsSample>();
      for (const p of prevPts) byTs.set(p.timestampMs, p);
      for (const p of body.gpsTrack) byTs.set(p.timestampMs, p);
      const merged = Array.from(byTs.values()).sort((a, b) => a.timestampMs - b.timestampMs);

      await query(
        `
        INSERT INTO trip_tracks (trip_id, points_json, point_count, updated_at)
        VALUES ($1, $2::jsonb, $3, NOW())
        ON CONFLICT (trip_id) DO UPDATE SET
          points_json = EXCLUDED.points_json,
          point_count = EXCLUDED.point_count,
          updated_at = NOW()
        `,
        [tripId, JSON.stringify(merged), merged.length]
      );
    }

    // Store candidate events with their +-5s 10Hz evidence windows
    for (const ev of body.candidateEvents) {
      await query(
        `
        INSERT INTO drive_events (
          client_event_id, trip_id, user_id, type, severity, started_at, ended_at,
          peak_value, mean_value, speed_start, speed_end, geom,
          road_speed_limit, limit_source, confidence, signals, evidence, status, detector_version
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, ST_SetSRID(ST_MakePoint($13, $12), 4326),
          $14, $15, $16, $17::jsonb, $18::jsonb, $19, $20
        )
        ON CONFLICT (client_event_id) DO NOTHING
        `,
        [
          ev.clientEventId,
          tripId,
          userUuid,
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
          ev.status ||
            (ev.confidence >= DRIVE_CONFIG.detectors.common.minConfidenceToScore
              ? 'confirmed'
              : 'uncertain'),
          ev.detectorVersion,
        ]
      );
    }

    return reply.send({ success: true, tripId, clientTripId: body.clientTripId });
  });

  // 2. POST /api/trips/:id/complete — Mark trip complete and enqueue authoritative processing
  fastify.post('/api/trips/:id/complete', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { sync } = request.query as { sync?: string };
    const bodySchema = z
      .object({
        endedAtMs: z.number().optional(),
      })
      .optional();
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.format() });
    }

    const tripUuid = normalizeToUuid(id);
    const existing = await query<{ id: string }>(`SELECT id FROM trips WHERE id = $1`, [tripUuid]);
    if (existing.length === 0) {
      return reply.status(404).send({ error: 'Trip not found' });
    }

    await query(
      `
      UPDATE trips SET
        ended_at = COALESCE($2, ended_at, NOW()),
        status = 'processing',
        updated_at = NOW()
      WHERE id = $1
      `,
      [tripUuid, parsed.data?.endedAtMs ? new Date(parsed.data.endedAtMs).toISOString() : null]
    );

    if (sync === 'true' || sync === '1') {
      const result = await processTripAuthoritative(tripUuid);
      return reply.send({ success: true, ...result });
    }

    const jobId = await driveQueueService.enqueueTripProcessing(tripUuid);
    return reply.send({ success: true, tripId: tripUuid, status: 'processing', jobId });
  });

  // 3. GET /api/trips — Paged trip history for a user
  fastify.get('/api/trips', async (request, reply) => {
    const q = request.query as {
      userId?: string;
      from?: string;
      to?: string;
      limit?: string;
      offset?: string;
    };
    const requester = getRequesterUuid(request, q.userId);
    if (!requester) {
      return reply.status(400).send({ error: 'userId is required' });
    }
    const targetUserUuid = q.userId ? normalizeToUuid(q.userId) : requester;
    const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
    const offset = Math.max(0, Number(q.offset || 0));

    const rows = await query<any>(
      `
      SELECT
        t.id, t.client_trip_id, t.user_id, t.circle_id, t.started_at, t.ended_at,
        t.distance_m, t.duration_s, t.max_speed, t.avg_speed,
        t.mode, t.vehicle_profile, t.role, t.role_confidence, t.status,
        t.score, t.score_version, t.detector_version, t.start_address, t.end_address,
        (SELECT COUNT(*)::int FROM drive_events de WHERE de.trip_id = t.id AND de.status = 'confirmed') AS event_count
      FROM trips t
      WHERE t.user_id = $1
        AND ($2::timestamptz IS NULL OR t.started_at >= $2::timestamptz)
        AND ($3::timestamptz IS NULL OR t.started_at <= $3::timestamptz)
        AND t.status <> 'discarded'
      ORDER BY t.started_at DESC
      LIMIT $4 OFFSET $5
      `,
      [targetUserUuid, q.from || null, q.to || null, limit, offset]
    );

    return reply.send({ success: true, trips: rows, limit, offset });
  });

  // 4. GET /api/trips/:id — Full trip detail (route, events, score breakdown)
  fastify.get('/api/trips/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const tripUuid = normalizeToUuid(id);

    const trips = await query<any>(
      `
      SELECT
        id, client_trip_id, user_id, circle_id, started_at, ended_at,
        distance_m, duration_s, max_speed, avg_speed, mode, vehicle_profile,
        role, role_confidence, status, score, score_version, detector_version,
        data_quality, score_breakdown, start_address, end_address
      FROM trips WHERE id = $1
      `,
      [tripUuid]
    );
    if (trips.length === 0) {
      return reply.status(404).send({ error: 'Trip not found' });
    }
    const trip = trips[0];

    const trackRows = await query<{ points_json: GpsSample[] }>(
      `SELECT points_json FROM trip_tracks WHERE trip_id = $1`,
      [tripUuid]
    );

    const events = await query<any>(
      `
      SELECT
        id, client_event_id, type, severity, started_at, ended_at,
        peak_value, mean_value, speed_start, speed_end,
        ST_Y(geom) AS lat, ST_X(geom) AS lng,
        road_speed_limit, limit_source, confidence, signals, status, detector_version
      FROM drive_events
      WHERE trip_id = $1
      ORDER BY started_at ASC
      `,
      [tripUuid]
    );

    return reply.send({
      success: true,
      trip,
      track: trackRows[0]?.points_json || [],
      events,
    });
  });

  // 5. PATCH /api/trips/:id — Update role (driver|passenger), vehicle profile, or confirm co-travel
  fastify.patch('/api/trips/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const tripUuid = normalizeToUuid(id);
    const schema = z.object({
      role: z.enum(['driver', 'passenger', 'unknown']).optional(),
      vehicleProfile: z.enum(['car', 'two_wheeler']).optional(),
      confirmDriver: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.format() });
    }

    const existing = await query<any>(`SELECT * FROM trips WHERE id = $1`, [tripUuid]);
    if (existing.length === 0) {
      return reply.status(404).send({ error: 'Trip not found' });
    }
    const trip = existing[0];
    const requester = getRequesterUuid(request, trip.user_id);
    if (requester !== trip.user_id) {
      return reply.status(403).send({ error: 'Only the trip owner can modify this trip' });
    }

    const newRole = parsed.data.role ?? trip.role;
    const newProfile = parsed.data.vehicleProfile ?? trip.vehicle_profile;
    const newStatus =
      trip.status === 'needs_confirmation' && (parsed.data.confirmDriver || parsed.data.role)
        ? 'complete'
        : trip.status;

    await query(
      `
      UPDATE trips SET
        role = $2,
        role_confidence = CASE WHEN $2 <> 'unknown' THEN 1.0 ELSE role_confidence END,
        vehicle_profile = $3,
        status = $4,
        updated_at = NOW()
      WHERE id = $1
      `,
      [tripUuid, newRole, newProfile, newStatus]
    );

    if (parsed.data.vehicleProfile && parsed.data.vehicleProfile !== trip.vehicle_profile) {
      await processTripAuthoritative(tripUuid, { isReprocess: true });
    } else {
      await recomputeWeeklyScoreForUser(trip.user_id, trip.started_at);
    }

    const updated = await query<any>(`SELECT * FROM trips WHERE id = $1`, [tripUuid]);
    return reply.send({ success: true, trip: updated[0] });
  });

  // 6. PATCH /api/drive-events/:id — User dispute feedback ("Not me / wrong")
  fastify.patch('/api/drive-events/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      status: z.enum(['disputed', 'confirmed']),
      reason: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.format() });
    }

    const eventRows = await query<any>(
      `SELECT * FROM drive_events WHERE id::text = $1 OR client_event_id = $1 LIMIT 1`,
      [id]
    );
    if (eventRows.length === 0) {
      return reply.status(404).send({ error: 'Drive event not found' });
    }
    const ev = eventRows[0];

    await query(
      `
      UPDATE drive_events SET
        status = $2,
        signals = signals || $3::jsonb
      WHERE id = $1
      `,
      [
        ev.id,
        parsed.data.status,
        JSON.stringify({ userFeedback: parsed.data.status, feedbackReason: parsed.data.reason || null }),
      ]
    );

    // Recompute trip score and weekly aggregate
    const tripEvents = await query<any>(`SELECT * FROM drive_events WHERE trip_id = $1`, [ev.trip_id]);
    const tripRows = await query<any>(`SELECT * FROM trips WHERE id = $1`, [ev.trip_id]);
    const trip = tripRows[0];

    const breakdown = computeScoreFromEvents(
      tripEvents.map((te) => ({
        clientEventId: te.client_event_id,
        type: te.type,
        severity: te.severity,
        status: te.status,
        confidence: Number(te.confidence),
        startedAtMs: new Date(te.started_at).getTime(),
        endedAtMs: new Date(te.ended_at).getTime(),
      })),
      Number(trip.distance_m) / 1000,
      { enforceMinDistanceKm: false }
    );

    await query(
      `UPDATE trips SET score = $2, score_breakdown = $3::jsonb, updated_at = NOW() WHERE id = $1`,
      [trip.id, breakdown.score, JSON.stringify(breakdown)]
    );

    const weekly = await recomputeWeeklyScoreForUser(trip.user_id, trip.started_at);

    return reply.send({
      success: true,
      eventId: ev.id,
      status: parsed.data.status,
      tripScore: breakdown.score,
      weeklyScore: weekly.score,
    });
  });

  // 7. GET /api/circles/:circleId/drive-summary?week=YYYY-MM-DD
  fastify.get('/api/circles/:circleId/drive-summary', async (request, reply) => {
    const { circleId } = request.params as { circleId: string };
    const { week } = request.query as { week?: string };
    const circleUuid = normalizeToUuid(circleId);
    const requester = getRequesterUuid(request);

    if (requester) {
      const ok = await isCircleMember(circleUuid, requester);
      if (!ok) return reply.status(403).send({ error: 'Not a circle member' });
    }

    const weekStart = week ? getMondayWeekStart(week, 'UTC') : getMondayWeekStart(new Date(), 'UTC');
    const prevDate = new Date(`${weekStart}T00:00:00Z`);
    prevDate.setUTCDate(prevDate.getUTCDate() - 7);
    const prevWeekStart = prevDate.toISOString().slice(0, 10);

    const members = await query<{
      user_id: string;
      full_name: string;
      avatar_url: string | null;
      score_visible_to_circle: boolean | null;
      distance_km: string | null;
      trip_count: number | null;
      penalty: string | null;
      score: number | null;
      event_counts: Record<string, number> | null;
      prev_score: number | null;
    }>(
      `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.avatar_url,
        COALESCE(uds.score_visible_to_circle, TRUE) AS score_visible_to_circle,
        dsw.distance_km,
        dsw.trip_count,
        dsw.penalty,
        dsw.score,
        dsw.event_counts,
        prev.score AS prev_score
      FROM circle_members cm
      JOIN users u ON u.id = cm.user_id
      LEFT JOIN user_drive_settings uds ON uds.user_id = u.id
      LEFT JOIN driver_scores_weekly dsw ON dsw.user_id = u.id AND dsw.week_start = $2::date
      LEFT JOIN driver_scores_weekly prev ON prev.user_id = u.id AND prev.week_start = $3::date
      WHERE cm.circle_id = $1
      `,
      [circleUuid, weekStart, prevWeekStart]
    );

    // Rank only members with a non-null visible score; ties share rank
    const scored = members
      .filter((m) => m.score !== null && (m.score_visible_to_circle || m.user_id === requester))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    const rankMap = new Map<string, number>();
    let lastScore: number | null = null;
    let lastRank = 0;
    scored.forEach((m, idx) => {
      if (m.score !== lastScore) {
        lastRank = idx + 1;
        lastScore = m.score;
      }
      rankMap.set(m.user_id, lastRank);
    });

    const leaderboard = members.map((m) => {
      const canSee = Boolean(m.score_visible_to_circle) || m.user_id === requester;
      const score = canSee ? m.score : null;
      const prevScore = canSee ? m.prev_score : null;
      const trend = score !== null && prevScore !== null ? score - prevScore : null;
      return {
        userId: m.user_id,
        fullName: m.full_name,
        avatarUrl: m.avatar_url,
        rank: canSee ? rankMap.get(m.user_id) ?? null : null,
        score,
        prevScore,
        trend,
        distanceKm: canSee ? Number(m.distance_km || 0) : 0,
        tripCount: canSee ? Number(m.trip_count || 0) : 0,
        penalty: canSee ? Number(m.penalty || 0) : 0,
        eventCounts: canSee
          ? m.event_counts || {
              speeding: 0,
              phone_use: 0,
              rapid_acceleration: 0,
              hard_braking: 0,
              sharp_turn: 0,
            }
          : null,
        scoreVisible: Boolean(m.score_visible_to_circle),
      };
    });

    leaderboard.sort((a, b) => {
      if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;
      return a.fullName.localeCompare(b.fullName);
    });

    return reply.send({
      success: true,
      weekStart,
      prevWeekStart,
      minDistanceKm: DRIVE_CONFIG.scoring.minWeeklyDistanceKm,
      scoreVersion: DRIVE_CONFIG.scoreVersion,
      leaderboard,
    });
  });

  // 8. GET & PUT /api/users/me/drive-settings
  fastify.get('/api/users/me/drive-settings', async (request, reply) => {
    const requester = getRequesterUuid(request);
    if (!requester) return reply.status(401).send({ error: 'x-user-id header required' });

    const rows = await query<any>(
      `SELECT * FROM user_drive_settings WHERE user_id = $1`,
      [requester]
    );
    if (rows.length === 0) {
      return reply.send({
        success: true,
        settings: {
          userId: requester,
          analyticsEnabled: false,
          consentAcceptedAt: null,
          vehicleProfile: 'car',
          scoreVisibleToCircle: true,
          registeredBluetoothIds: [],
          timezone: 'UTC',
        },
      });
    }
    const r = rows[0];
    return reply.send({
      success: true,
      settings: {
        userId: r.user_id,
        analyticsEnabled: r.analytics_enabled,
        consentAcceptedAt: r.consent_accepted_at,
        vehicleProfile: r.vehicle_profile,
        scoreVisibleToCircle: r.score_visible_to_circle,
        registeredBluetoothIds: r.registered_bluetooth_ids || [],
        timezone: r.timezone,
      },
    });
  });

  fastify.put('/api/users/me/drive-settings', async (request, reply) => {
    const requester = getRequesterUuid(request);
    if (!requester) return reply.status(401).send({ error: 'x-user-id header required' });

    const schema = z.object({
      analyticsEnabled: z.boolean().optional(),
      consentAccepted: z.boolean().optional(),
      vehicleProfile: z.enum(['car', 'two_wheeler']).optional(),
      scoreVisibleToCircle: z.boolean().optional(),
      registeredBluetoothIds: z.array(z.string()).optional(),
      timezone: z.string().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.format() });

    const d = parsed.data;
    const rows = await query<any>(
      `
      INSERT INTO user_drive_settings (
        user_id, analytics_enabled, consent_accepted_at, vehicle_profile,
        score_visible_to_circle, registered_bluetooth_ids, timezone, updated_at
      )
      VALUES (
        $1,
        COALESCE($2, FALSE),
        CASE WHEN $3::boolean IS TRUE THEN NOW() ELSE NULL END,
        COALESCE($4, 'car'),
        COALESCE($5, TRUE),
        COALESCE($6, '{}'::text[]),
        COALESCE($7, 'UTC'),
        NOW()
      )
      ON CONFLICT (user_id) DO UPDATE SET
        analytics_enabled = COALESCE($2, user_drive_settings.analytics_enabled),
        consent_accepted_at = CASE
          WHEN $3::boolean IS TRUE THEN COALESCE(user_drive_settings.consent_accepted_at, NOW())
          ELSE user_drive_settings.consent_accepted_at
        END,
        vehicle_profile = COALESCE($4, user_drive_settings.vehicle_profile),
        score_visible_to_circle = COALESCE($5, user_drive_settings.score_visible_to_circle),
        registered_bluetooth_ids = COALESCE($6, user_drive_settings.registered_bluetooth_ids),
        timezone = COALESCE($7, user_drive_settings.timezone),
        updated_at = NOW()
      RETURNING *
      `,
      [
        requester,
        d.analyticsEnabled ?? null,
        d.consentAccepted ?? null,
        d.vehicleProfile ?? null,
        d.scoreVisibleToCircle ?? null,
        d.registeredBluetoothIds ?? null,
        d.timezone ?? null,
      ]
    );

    const r = rows[0];
    return reply.send({
      success: true,
      settings: {
        userId: r.user_id,
        analyticsEnabled: r.analytics_enabled,
        consentAcceptedAt: r.consent_accepted_at,
        vehicleProfile: r.vehicle_profile,
        scoreVisibleToCircle: r.score_visible_to_circle,
        registeredBluetoothIds: r.registered_bluetooth_ids || [],
        timezone: r.timezone,
      },
    });
  });

  // 9. DELETE /api/trips/:id and DELETE /api/trips (bulk privacy delete)
  fastify.delete('/api/trips/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const tripUuid = normalizeToUuid(id);
    const existing = await query<{ id: string; user_id: string; started_at: string }>(
      `SELECT id, user_id, started_at FROM trips WHERE id = $1`,
      [tripUuid]
    );
    if (existing.length === 0) return reply.status(404).send({ error: 'Trip not found' });

    const requester = getRequesterUuid(request, existing[0].user_id);
    if (requester !== existing[0].user_id) {
      return reply.status(403).send({ error: 'Forbidden' });
    }

    await query(`DELETE FROM trips WHERE id = $1`, [tripUuid]);
    await recomputeWeeklyScoreForUser(existing[0].user_id, existing[0].started_at);
    return reply.send({ success: true, deletedTripId: tripUuid });
  });

  fastify.delete('/api/trips', async (request, reply) => {
    const requester = getRequesterUuid(request);
    if (!requester) return reply.status(401).send({ error: 'x-user-id header required' });

    const res = await query<{ id: string }>(
      `DELETE FROM trips WHERE user_id = $1 RETURNING id`,
      [requester]
    );
    await query(`DELETE FROM driver_scores_weekly WHERE user_id = $1`, [requester]);
    return reply.send({ success: true, deletedCount: res.length });
  });

  // 10. POST /api/admin/drive/reprocess — Admin-only reprocess job
  fastify.post('/api/admin/drive/reprocess', async (request, reply) => {
    const adminKey = process.env.ADMIN_API_KEY;
    const providedKey = request.headers['x-admin-key'] as string | undefined;
    if (adminKey && providedKey !== adminKey) {
      return reply.status(403).send({ error: 'Admin key required' });
    }

    const schema = z.object({
      tripId: z.string().optional(),
      userId: z.string().optional(),
      weekStart: z.string().optional(),
      limit: z.number().min(1).max(500).default(100),
    });
    const parsed = schema.safeParse(request.body || {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.format() });

    const { tripId, userId, weekStart, limit } = parsed.data;
    let tripIds: string[] = [];

    if (tripId) {
      tripIds = [normalizeToUuid(tripId)];
    } else {
      const rows = await query<{ id: string }>(
        `
        SELECT id FROM trips
        WHERE ($1::uuid IS NULL OR user_id = $1::uuid)
          AND ($2::date IS NULL OR (started_at AT TIME ZONE 'UTC')::date >= $2::date)
          AND ($2::date IS NULL OR (started_at AT TIME ZONE 'UTC')::date < ($2::date + INTERVAL '7 days'))
        ORDER BY started_at DESC
        LIMIT $3
        `,
        [userId ? normalizeToUuid(userId) : null, weekStart || null, limit]
      );
      tripIds = rows.map((r) => r.id);
    }

    const jobId = await driveQueueService.enqueueReprocess(tripIds);
    return reply.send({
      success: true,
      queuedTrips: tripIds.length,
      detectorVersion: DRIVE_CONFIG.detectorVersion,
      scoreVersion: DRIVE_CONFIG.scoreVersion,
      jobId,
    });
  });
}

