import { DRIVE_CONFIG } from './driveConfig';
import { clamp } from './geo';
import {
  DetectedEvent,
  EventPenaltyContribution,
  ScoreBreakdown,
  TripMode,
  TripRole,
  TripStatus,
} from './types';

export function computeEventPenaltyWeight(event: Pick<DetectedEvent, 'type' | 'severity' | 'startedAtMs' | 'endedAtMs'>): {
  weight: number;
  durationS: number;
} {
  const cfg = DRIVE_CONFIG.scoring;
  const sevWeight = cfg.severityWeights[event.severity] ?? 1;
  const typeFactor = cfg.typeFactors[event.type] ?? 1;
  const durationS = Math.max(0, (event.endedAtMs - event.startedAtMs) / 1000);

  let weight = sevWeight * typeFactor;
  if (event.type === 'speeding') {
    const durBonus = Math.min(
      durationS / cfg.speedingDurationDivisorS,
      cfg.speedingDurationMaxMultiplierBonus
    );
    weight *= 1 + durBonus;
  }

  return {
    weight: Math.round(weight * 1000) / 1000,
    durationS: Math.round(durationS * 10) / 10,
  };
}

export function computeScoreFromEvents(
  events: Array<
    Pick<DetectedEvent, 'clientEventId' | 'type' | 'severity' | 'status' | 'confidence' | 'startedAtMs' | 'endedAtMs'>
  >,
  totalDistanceKm: number,
  options?: { enforceMinDistanceKm?: boolean }
): ScoreBreakdown {
  const cfg = DRIVE_CONFIG.scoring;
  const contributions: EventPenaltyContribution[] = [];
  let totalPenaltyWeight = 0;

  for (const ev of events) {
    if (ev.status !== 'confirmed') continue;
    if (ev.confidence < DRIVE_CONFIG.detectors.common.minConfidenceToScore) continue;

    const { weight, durationS } = computeEventPenaltyWeight(ev);
    totalPenaltyWeight += weight;
    contributions.push({
      clientEventId: ev.clientEventId,
      type: ev.type,
      severity: ev.severity,
      weight,
      durationS,
    });
  }

  totalPenaltyWeight = Math.round(totalPenaltyWeight * 1000) / 1000;
  const distKm = Math.max(0, totalDistanceKm);
  const penaltyPer100Km =
    Math.round(((100 * totalPenaltyWeight) / (distKm + cfg.distancePriorKm)) * 1000) / 1000;

  if (options?.enforceMinDistanceKm && distKm < cfg.minWeeklyDistanceKm) {
    return {
      score: null,
      penaltyPer100Km,
      totalPenaltyWeight,
      totalDistanceKm: Math.round(distKm * 100) / 100,
      countedEventCount: contributions.length,
      scoreVersion: DRIVE_CONFIG.scoreVersion,
      contributions,
    };
  }

  const rawScore = Math.round(100 * Math.exp(-cfg.scoreDecayK * penaltyPer100Km));
  const score = clamp(rawScore, 0, 100);

  return {
    score,
    penaltyPer100Km,
    totalPenaltyWeight,
    totalDistanceKm: Math.round(distKm * 100) / 100,
    countedEventCount: contributions.length,
    scoreVersion: DRIVE_CONFIG.scoreVersion,
    contributions,
  };
}

export interface ScoringTripInput {
  id: string;
  distanceM: number;
  mode: TripMode;
  role: TripRole;
  status: TripStatus;
  events: Array<
    Pick<DetectedEvent, 'clientEventId' | 'type' | 'severity' | 'status' | 'confidence' | 'startedAtMs' | 'endedAtMs'>
  >;
}

/**
 * Weekly score is computed from aggregated penalty and aggregated distance
 * across all qualifying trips (never by averaging trip scores).
 */
export function computeWeeklyScore(trips: ScoringTripInput[]): ScoreBreakdown & { qualifyingTripCount: number } {
  const qualifying = trips.filter(
    (t) =>
      t.status === 'complete' &&
      (t.mode === 'driving' || t.mode === 'two_wheeler') &&
      t.role !== 'passenger'
  );

  const totalDistanceKm = qualifying.reduce((acc, t) => acc + Math.max(0, t.distanceM) / 1000, 0);
  const allEvents = qualifying.flatMap((t) => t.events);

  const breakdown = computeScoreFromEvents(allEvents, totalDistanceKm, {
    enforceMinDistanceKm: true,
  });

  return {
    ...breakdown,
    qualifyingTripCount: qualifying.length,
  };
}

