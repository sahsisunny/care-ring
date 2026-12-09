import { DRIVE_CONFIG } from './driveConfig';
import {
  angleDiffDeg,
  clamp,
  dot3,
  haversineMeters,
  normalize3,
  percentile,
  toDeg,
} from './geo';
import { processTripSignals } from './signalProcessing';
import {
  ActivityHint,
  ActivitySample,
  DetectedEvent,
  DriveEventType,
  EventSeverity,
  EvidencePoint,
  GpsSample,
  ImuSample,
  ModeClassification,
  PhoneSignalSample,
  ProcessedSample10Hz,
  SpeedLimitSegment,
  TripAnalysisResult,
  TripMode,
  TripRole,
  VehicleProfile,
} from './types';

function makeClientEventId(type: DriveEventType, startedAtMs: number): string {
  return `evt_${type}_${Math.round(startedAtMs)}`;
}

function isInIntervals(tMs: number, intervals: Array<{ startMs: number; endMs: number }>): boolean {
  for (const iv of intervals) {
    if (tMs >= iv.startMs && tMs <= iv.endMs) return true;
  }
  return false;
}

function extractEvidenceWindow(
  samples10Hz: ProcessedSample10Hz[],
  phoneSignals: PhoneSignalSample[],
  startedAtMs: number,
  endedAtMs: number
): EvidencePoint[] {
  const halfMs = DRIVE_CONFIG.signalProcessing.evidenceWindowHalfS * 1000;
  const winStart = startedAtMs - halfMs;
  const winEnd = endedAtMs + halfMs;
  const out: EvidencePoint[] = [];

  let pIdx = 0;
  for (const s of samples10Hz) {
    if (s.timestampMs < winStart) continue;
    if (s.timestampMs > winEnd) break;
    while (pIdx < phoneSignals.length - 1 && phoneSignals[pIdx + 1].timestampMs <= s.timestampMs) {
      pIdx++;
    }
    const ps = phoneSignals[pIdx];
    out.push({
      timestampMs: s.timestampMs,
      speedKmh: Math.round(s.speedKmh * 10) / 10,
      aLong: Math.round(s.aLong * 100) / 100,
      aLat: Math.round(s.aLat * 100) / 100,
      headingDeg: Math.round(s.headingDeg * 10) / 10,
      screenOn: ps?.screenOn,
      onCall: ps?.onCall,
      audioRoute: ps?.audioRoute,
    });
  }
  return out;
}

interface RawManeuverSpan {
  type: 'rapid_acceleration' | 'hard_braking' | 'sharp_turn';
  startIdx: number;
  endIdx: number;
  peakVal: number;
  meanVal: number;
  confidence: number;
  signals: Record<string, unknown>;
}

/**
 * Detect Rapid Acceleration, Hard Braking, and Sharp Turn from 10 Hz processed samples.
 */
export function detectManeuverEvents(
  samples10Hz: ProcessedSample10Hz[],
  profile: VehicleProfile,
  potholeIntervals: Array<{ startMs: number; endMs: number }> = [],
  phoneSignals: PhoneSignalSample[] = []
): { events: DetectedEvent[]; discardedLowConfidenceCount: number } {
  if (samples10Hz.length < 10) return { events: [], discardedLowConfidenceCount: 0 };

  const common = DRIVE_CONFIG.detectors.common;
  const profCfg = DRIVE_CONFIG.detectors.profiles[profile];
  const minSamples = Math.ceil(common.minSustainedS * DRIVE_CONFIG.signalProcessing.resampleHz);

  const rawSpans: RawManeuverSpan[] = [];

  // Helper to scan contiguous threshold-exceeding spans
  const scanType = (
    type: 'rapid_acceleration' | 'hard_braking' | 'sharp_turn',
    predicate: (s: ProcessedSample10Hz) => boolean,
    valueOf: (s: ProcessedSample10Hz) => number
  ) => {
    let startIdx: number | null = null;
    for (let i = 0; i < samples10Hz.length; i++) {
      const s = samples10Hz[i];
      const valid = !s.gpsGap && !isInIntervals(s.timestampMs, potholeIntervals) && predicate(s);
      if (valid) {
        if (startIdx === null) startIdx = i;
      } else if (startIdx !== null) {
        if (i - startIdx >= minSamples) {
          emitSpan(type, startIdx, i - 1, valueOf);
        }
        startIdx = null;
      }
    }
    if (startIdx !== null && samples10Hz.length - startIdx >= minSamples) {
      emitSpan(type, startIdx, samples10Hz.length - 1, valueOf);
    }
  };

  const emitSpan = (
    type: 'rapid_acceleration' | 'hard_braking' | 'sharp_turn',
    startIdx: number,
    endIdx: number,
    valueOf: (s: ProcessedSample10Hz) => number
  ) => {
    // Merge with previous span of same type if gap <= mergeGapS
    const prev = [...rawSpans].reverse().find((sp) => sp.type === type);
    if (prev && (samples10Hz[startIdx].timestampMs - samples10Hz[prev.endIdx].timestampMs) / 1000 <= common.mergeGapS) {
      prev.endIdx = endIdx;
      return;
    }
    rawSpans.push({
      type,
      startIdx,
      endIdx,
      peakVal: 0,
      meanVal: 0,
      confidence: 1,
      signals: {},
    });
    void valueOf;
  };

  scanType(
    'rapid_acceleration',
    (s) => s.aLong >= profCfg.rapidAccel.mildMs2,
    (s) => s.aLong
  );
  scanType(
    'hard_braking',
    (s) => s.aLong <= profCfg.hardBraking.mildMs2,
    (s) => s.aLong
  );
  scanType(
    'sharp_turn',
    (s) => Math.abs(s.aLat) >= profCfg.sharpTurn.mildMs2 && s.speedKmh >= profCfg.sharpTurn.minSpeedKmh,
    (s) => Math.abs(s.aLat)
  );

  // Evaluate corroboration, confidence, severity, and cooldown
  const events: DetectedEvent[] = [];
  let discardedLowConfidenceCount = 0;
  const lastEndByType: Record<string, number> = {};

  for (const span of rawSpans) {
    const startS = samples10Hz[span.startIdx];
    const endS = samples10Hz[span.endIdx];

    if (lastEndByType[span.type] != null) {
      const gapS = (startS.timestampMs - lastEndByType[span.type]) / 1000;
      if (gapS < common.cooldownS) continue;
    }

    const slice = samples10Hz.slice(span.startIdx, span.endIdx + 1);
    let peakVal = 0;
    let sumVal = 0;
    let unalignedCount = 0;
    let avgAccM = 0;

    for (const s of slice) {
      const v =
        span.type === 'rapid_acceleration'
          ? s.aLong
          : span.type === 'hard_braking'
          ? s.aLong
          : Math.abs(s.aLat);
      if (span.type === 'hard_braking') {
        if (v < peakVal || peakVal === 0) peakVal = v;
      } else {
        if (v > peakVal) peakVal = v;
      }
      sumVal += v;
      if (!s.alignmentValid) unalignedCount++;
      avgAccM += s.accuracyM;
    }
    const meanVal = sumVal / slice.length;
    avgAccM /= slice.length;

    let confidence = 0.92;
    if (unalignedCount > slice.length * 0.3) confidence -= 0.25;
    if (avgAccM > 15) confidence -= 0.15;

    let severity: EventSeverity = 'mild';
    let corroborated = true;
    const signals: Record<string, unknown> = {
      sampleCount: slice.length,
      avgAccuracyM: Math.round(avgAccM * 10) / 10,
      alignmentValidPct: Math.round(((slice.length - unalignedCount) / slice.length) * 100),
    };

    if (span.type === 'rapid_acceleration') {
      const speedRise = endS.speedKmh - startS.speedKmh;
      signals.speedRiseKmh = Math.round(speedRise * 10) / 10;
      if (speedRise < profCfg.rapidAccel.minSpeedRiseKmh) {
        corroborated = false;
        confidence = Math.min(confidence, common.uncorroboratedConfidenceCap);
      }
      if (peakVal >= profCfg.rapidAccel.severeMs2) severity = 'severe';
      else if (peakVal >= profCfg.rapidAccel.moderateMs2) severity = 'moderate';
    } else if (span.type === 'hard_braking') {
      // Look up to 4s ahead for speed drop corroboration
      const lookEndMs = Math.max(
        endS.timestampMs,
        startS.timestampMs + profCfg.hardBraking.maxDropWindowS * 1000
      );
      let minAfterKmh = endS.speedKmh;
      for (let k = span.endIdx; k < samples10Hz.length && samples10Hz[k].timestampMs <= lookEndMs; k++) {
        if (samples10Hz[k].speedKmh < minAfterKmh) minAfterKmh = samples10Hz[k].speedKmh;
      }
      const speedDrop = startS.speedKmh - minAfterKmh;
      signals.speedBeforeKmh = Math.round(startS.speedKmh * 10) / 10;
      signals.speedDropKmh = Math.round(speedDrop * 10) / 10;

      if (startS.speedKmh < profCfg.hardBraking.minSpeedBeforeKmh) {
        continue; // Ignore low-speed rolling stops
      }
      if (speedDrop < profCfg.hardBraking.minSpeedDropKmh) {
        corroborated = false;
        confidence = Math.min(confidence, common.uncorroboratedConfidenceCap);
      }
      if (peakVal <= profCfg.hardBraking.severeMs2) severity = 'severe';
      else if (peakVal <= profCfg.hardBraking.moderateMs2) severity = 'moderate';
    } else if (span.type === 'sharp_turn') {
      let totalHeadingChange = 0;
      for (let k = 1; k < slice.length; k++) {
        totalHeadingChange += Math.abs(angleDiffDeg(slice[k].headingDeg, slice[k - 1].headingDeg));
      }
      const netHeadingChange = Math.abs(angleDiffDeg(endS.headingDeg, startS.headingDeg));
      const headingChange = Math.max(totalHeadingChange, netHeadingChange);
      signals.headingChangeDeg = Math.round(headingChange * 10) / 10;
      if (headingChange < profCfg.sharpTurn.minHeadingChangeDeg) {
        corroborated = false;
        confidence = Math.min(confidence, common.uncorroboratedConfidenceCap);
      }
      if (peakVal >= profCfg.sharpTurn.severeMs2) severity = 'severe';
      else if (peakVal >= profCfg.sharpTurn.moderateMs2) severity = 'moderate';
    }

    signals.corroborated = corroborated;
    confidence = clamp(Math.round(confidence * 100) / 100, 0, 1);

    if (confidence < common.minConfidenceToStore) {
      discardedLowConfidenceCount++;
      continue;
    }

    const status = confidence >= common.minConfidenceToScore ? 'confirmed' : 'uncertain';
    lastEndByType[span.type] = endS.timestampMs;

    const midSample = slice[Math.floor(slice.length / 2)];
    events.push({
      clientEventId: makeClientEventId(span.type, startS.timestampMs),
      type: span.type,
      severity,
      status,
      startedAtMs: startS.timestampMs,
      endedAtMs: endS.timestampMs,
      peakValue: Math.round(peakVal * 100) / 100,
      meanValue: Math.round(meanVal * 100) / 100,
      speedStartKmh: Math.round(startS.speedKmh * 10) / 10,
      speedEndKmh: Math.round(endS.speedKmh * 10) / 10,
      lat: midSample.lat,
      lng: midSample.lng,
      confidence,
      signals,
      evidence: extractEvidenceWindow(samples10Hz, phoneSignals, startS.timestampMs, endS.timestampMs),
      detectorVersion: DRIVE_CONFIG.detectorVersion,
    });
  }

  return { events, discardedLowConfidenceCount };
}

/**
 * Speeding detector using 90th-percentile Doppler speed over a short window
 * and map-matched road speed limits.
 */
export function detectSpeedingEvents(
  samples10Hz: ProcessedSample10Hz[],
  speedLimits: SpeedLimitSegment[],
  phoneSignals: PhoneSignalSample[] = []
): DetectedEvent[] {
  if (samples10Hz.length < 20) return [];

  const cfg = DRIVE_CONFIG.detectors.speeding;
  const hz = DRIVE_CONFIG.signalProcessing.resampleHz;
  const winSamples = cfg.dopplerWindowS * hz;

  // Build 1 Hz-ish or 10 Hz limit lookup
  let limitIdx = 0;
  const limitAt = (tMs: number): SpeedLimitSegment | null => {
    if (speedLimits.length === 0) return null;
    while (limitIdx < speedLimits.length - 1 && speedLimits[limitIdx + 1].timestampMs <= tMs) {
      limitIdx++;
    }
    return speedLimits[limitIdx];
  };

  const events: DetectedEvent[] = [];
  let activeStartIdx: number | null = null;
  let lastOverIdx = 0;
  let peakSpeed = 0;
  let sumSpeed = 0;
  let countSamples = 0;
  let activeLimit: number | null = null;
  let activeLimitSource: 'posted' | 'inferred' | 'none' = 'none';
  let distM = 0;

  const flush = (endIdx: number) => {
    if (activeStartIdx === null) return;
    const startS = samples10Hz[activeStartIdx];
    const endS = samples10Hz[endIdx];
    const durS = (endS.timestampMs - startS.timestampMs) / 1000;

    if (durS >= cfg.minSustainedS || distM >= cfg.minDistanceM) {
      const meanSpeed = sumSpeed / Math.max(1, countSamples);
      let severity: EventSeverity = 'mild';
      let confidence = 0.9;

      if (activeLimit !== null && activeLimitSource !== 'none') {
        const excess = peakSpeed - activeLimit;
        const excessPct = excess / activeLimit;
        if (excessPct > cfg.severeOverPct || excess > cfg.severeOverKmh) {
          severity = 'severe';
        } else if (excessPct > cfg.moderateOverPct) {
          severity = 'moderate';
        }
        if (activeLimitSource === 'inferred') confidence = 0.78;
      } else {
        // No reliable limit -> only absolute cap (> 120 km/h) with low confidence
        confidence = cfg.noLimitConfidence;
        severity = peakSpeed > cfg.absoluteCapNoLimitKmh + 20 ? 'moderate' : 'mild';
      }

      const status =
        confidence >= DRIVE_CONFIG.detectors.common.minConfidenceToScore ? 'confirmed' : 'uncertain';

      const mid = samples10Hz[Math.floor((activeStartIdx + endIdx) / 2)];
      events.push({
        clientEventId: makeClientEventId('speeding', startS.timestampMs),
        type: 'speeding',
        severity,
        status,
        startedAtMs: startS.timestampMs,
        endedAtMs: endS.timestampMs,
        peakValue: Math.round(peakSpeed * 10) / 10,
        meanValue: Math.round(meanSpeed * 10) / 10,
        speedStartKmh: Math.round(startS.speedKmh * 10) / 10,
        speedEndKmh: Math.round(endS.speedKmh * 10) / 10,
        lat: mid.lat,
        lng: mid.lng,
        roadSpeedLimitKmh: activeLimit,
        limitSource: activeLimitSource,
        confidence,
        signals: {
          durationS: Math.round(durS),
          distanceM: Math.round(distM),
          limitKph: activeLimit,
          limitSource: activeLimitSource,
        },
        evidence: extractEvidenceWindow(samples10Hz, phoneSignals, startS.timestampMs, endS.timestampMs),
        detectorVersion: DRIVE_CONFIG.detectorVersion,
      });
    }

    activeStartIdx = null;
    peakSpeed = 0;
    sumSpeed = 0;
    countSamples = 0;
    distM = 0;
  };

  for (let i = 0; i < samples10Hz.length; i++) {
    const s = samples10Hz[i];
    if (s.gpsGap) {
      if (activeStartIdx !== null) flush(lastOverIdx);
      continue;
    }

    const wStart = Math.max(0, i - winSamples + 1);
    const windowSpeeds = samples10Hz.slice(wStart, i + 1).map((x) => x.speedKmh);
    const p90Speed = percentile(windowSpeeds, cfg.dopplerPercentile);

    const limSeg = limitAt(s.timestampMs);
    const lim = limSeg?.limitKph ?? null;
    const limSrc = limSeg?.source ?? 'none';

    let isOver = false;
    if (lim !== null && limSrc !== 'none') {
      const tol = Math.max(lim * cfg.tolerancePct, cfg.toleranceMinKmh);
      isOver = p90Speed > lim + tol;
    } else {
      isOver = p90Speed > cfg.absoluteCapNoLimitKmh;
    }

    if (isOver) {
      if (activeStartIdx === null) {
        activeStartIdx = i;
        activeLimit = lim;
        activeLimitSource = limSrc;
      } else if (i > 0) {
        distM += haversineMeters(samples10Hz[i - 1].lat, samples10Hz[i - 1].lng, s.lat, s.lng);
      }
      lastOverIdx = i;
      peakSpeed = Math.max(peakSpeed, p90Speed);
      sumSpeed += p90Speed;
      countSamples++;
    } else if (activeStartIdx !== null) {
      const dipS = (s.timestampMs - samples10Hz[lastOverIdx].timestampMs) / 1000;
      if (dipS > cfg.maxDipS) {
        flush(lastOverIdx);
      }
    }
  }

  if (activeStartIdx !== null) {
    flush(lastOverIdx);
  }

  return events;
}

/**
 * Phone use (distraction) detector combining:
 * 1. Handling signature (gravity rotation >= 35 deg in 2s + >= 3s non-mount gyro energy)
 * 2. Screen interaction (screenOn / unlocked while moving >= 16 km/h for >= 5s)
 * 3. Handheld call (onCall AND audioRoute not bluetooth/wired/car_audio)
 * Excludes CarPlay / Android Auto when phone is stable.
 */
export function detectPhoneUseEvents(
  samples10Hz: ProcessedSample10Hz[],
  imuSamples: ImuSample[],
  phoneSignals: PhoneSignalSample[]
): DetectedEvent[] {
  if (samples10Hz.length < 50) return [];

  const cfg = DRIVE_CONFIG.detectors.phoneUse;
  const sortedImu = [...imuSamples].sort((a, b) => a.timestampMs - b.timestampMs);

  // Compute per-10Hz-sample handling flag from IMU gravity rotation + gyro energy
  const handlingAtSample: boolean[] = new Array(samples10Hz.length).fill(false);
  if (sortedImu.length >= 20) {
    // Compute gravity vector at each IMU sample
    const gravs: Array<{ t: number; g: [number, number, number]; gyroMag: number }> = [];
    let gVec: [number, number, number] = [sortedImu[0].ax, sortedImu[0].ay, sortedImu[0].az];
    for (const s of sortedImu) {
      const alpha = 0.15;
      gVec = [
        alpha * s.ax + (1 - alpha) * gVec[0],
        alpha * s.ay + (1 - alpha) * gVec[1],
        alpha * s.az + (1 - alpha) * gVec[2],
      ];
      const gyroMag = Math.sqrt(s.gx * s.gx + s.gy * s.gy + s.gz * s.gz);
      gravs.push({ t: s.timestampMs, g: normalize3(gVec), gyroMag });
    }

    // Detect rotation >= 35 deg within 2s followed by >= 3s of elevated gyro energy
    let imuIdx = 0;
    let handlingUntilMs = 0;
    for (let i = 0; i < samples10Hz.length; i++) {
      const s = samples10Hz[i];
      while (imuIdx < gravs.length - 1 && gravs[imuIdx].t < s.timestampMs) imuIdx++;
      const cur = gravs[imuIdx];

      // Find sample ~2s earlier
      let prevIdx = imuIdx;
      while (prevIdx > 0 && cur.t - gravs[prevIdx].t < cfg.handlingRotationWindowS * 1000) {
        prevIdx--;
      }
      const rotDeg = toDeg(Math.acos(clamp(dot3(cur.g, gravs[prevIdx].g), -1, 1)));

      // Check post-rotation gyro energy over next 3s
      let sumGyroSq = 0;
      let gCount = 0;
      for (let k = imuIdx; k < gravs.length && gravs[k].t <= cur.t + cfg.handlingPostMotionS * 1000; k++) {
        sumGyroSq += gravs[k].gyroMag * gravs[k].gyroMag;
        gCount++;
      }
      const rmsGyro = gCount > 0 ? Math.sqrt(sumGyroSq / gCount) : 0;

      // Vehicle turn alone shouldn't explain a 35-deg gravity tilt (unless steep banking, unlikely)
      if (
        rotDeg >= cfg.handlingRotationDeg &&
        rmsGyro >= cfg.handlingGyroEnergyMin &&
        Math.abs(s.yawRateRad) < cfg.maxVehicleTurnGyroForHandling
      ) {
        handlingUntilMs = Math.max(handlingUntilMs, cur.t + cfg.handlingPostMotionS * 1000);
      }

      if (s.timestampMs <= handlingUntilMs || rmsGyro >= cfg.handlingGyroEnergyMin * 1.4) {
        // Only count elevated gyro energy if vehicle is not turning sharply
        if (s.timestampMs <= handlingUntilMs || Math.abs(s.aLat) < 2.0) {
          if (s.timestampMs <= handlingUntilMs) {
            handlingAtSample[i] = true;
          }
        }
      }
    }
  }

  // Scan 10Hz samples for phone distraction episodes
  interface RawPhoneSpan {
    startIdx: number;
    endIdx: number;
    handlingHits: number;
    screenHits: number;
    handheldCallHits: number;
    speakerCallHits: number;
    carConnectedHits: number;
  }

  const spans: RawPhoneSpan[] = [];
  let curSpan: RawPhoneSpan | null = null;
  let pIdx = 0;

  for (let i = 0; i < samples10Hz.length; i++) {
    const s = samples10Hz[i];
    while (pIdx < phoneSignals.length - 1 && phoneSignals[pIdx + 1].timestampMs <= s.timestampMs) {
      pIdx++;
    }
    const ps = phoneSignals[pIdx];
    const movingFast = !s.gpsGap && s.speedKmh >= cfg.minSpeedKmh;

    const isHandling = movingFast && handlingAtSample[i];
    const isScreen = movingFast && Boolean(ps?.screenOn || ps?.unlocked);
    const isCall = movingFast && Boolean(ps?.onCall);
    const route = ps?.audioRoute ?? 'unknown';
    const isHandsFreeRoute = route === 'bluetooth' || route === 'wired' || route === 'car_audio';
    const isHandheldCall = isCall && !isHandsFreeRoute;
    const isSpeakerCall = isCall && route === 'speaker';
    const isCarConnected = Boolean(ps?.carConnected);

    // Exclude if CarPlay/Android Auto is connected and phone is NOT being handled
    const active =
      movingFast &&
      !(isCarConnected && !isHandling) &&
      (isHandling || isScreen || isHandheldCall);

    if (active) {
      if (!curSpan) {
        curSpan = {
          startIdx: i,
          endIdx: i,
          handlingHits: 0,
          screenHits: 0,
          handheldCallHits: 0,
          speakerCallHits: 0,
          carConnectedHits: 0,
        };
      } else {
        curSpan.endIdx = i;
      }
      if (isHandling) curSpan.handlingHits++;
      if (isScreen) curSpan.screenHits++;
      if (isHandheldCall) curSpan.handheldCallHits++;
      if (isSpeakerCall) curSpan.speakerCallHits++;
      if (isCarConnected) curSpan.carConnectedHits++;
    } else if (curSpan) {
      const gapS = (s.timestampMs - samples10Hz[curSpan.endIdx].timestampMs) / 1000;
      if (gapS > cfg.mergeGapS) {
        spans.push(curSpan);
        curSpan = null;
      }
    }
  }
  if (curSpan) spans.push(curSpan);

  const events: DetectedEvent[] = [];
  for (const sp of spans) {
    const startS = samples10Hz[sp.startIdx];
    const endS = samples10Hz[sp.endIdx];
    const durS = (endS.timestampMs - startS.timestampMs) / 1000;
    if (durS < cfg.minSpeedSustainedS) continue;

    const hasHandling = sp.handlingHits >= 5;
    const hasHandheldCall = sp.handheldCallHits >= 10;
    const hasScreenOnly = sp.screenHits > 0 && !hasHandling && !hasHandheldCall;

    let confidence = 0.85;
    let severity: EventSeverity = 'mild';
    if (durS > cfg.severeDurationS) severity = 'severe';
    else if (durS >= cfg.moderateDurationS) severity = 'moderate';

    if (hasScreenOnly) {
      // Phone in stable mount with screen on -> possibly navigation, do not score
      confidence = cfg.mountedScreenConfidence;
      severity = 'mild';
    } else if (sp.speakerCallHits > sp.handheldCallHits * 0.5 && !hasHandling) {
      // Speaker mode reduces severity by one step
      if (severity === 'severe') severity = 'moderate';
      else if (severity === 'moderate') severity = 'mild';
    }

    const status =
      confidence >= DRIVE_CONFIG.detectors.common.minConfidenceToScore ? 'confirmed' : 'uncertain';
    const mid = samples10Hz[Math.floor((sp.startIdx + sp.endIdx) / 2)];

    events.push({
      clientEventId: makeClientEventId('phone_use', startS.timestampMs),
      type: 'phone_use',
      severity,
      status,
      startedAtMs: startS.timestampMs,
      endedAtMs: endS.timestampMs,
      peakValue: Math.round(durS * 10) / 10,
      meanValue: Math.round(durS * 10) / 10,
      speedStartKmh: Math.round(startS.speedKmh * 10) / 10,
      speedEndKmh: Math.round(endS.speedKmh * 10) / 10,
      lat: mid.lat,
      lng: mid.lng,
      confidence,
      signals: {
        handling: hasHandling,
        screenInteraction: sp.screenHits > 0,
        handheldCall: hasHandheldCall,
        speakerMode: sp.speakerCallHits > 0,
        mountedNavigationSuspected: hasScreenOnly,
        durationS: Math.round(durS),
      },
      evidence: extractEvidenceWindow(samples10Hz, phoneSignals, startS.timestampMs, endS.timestampMs),
      detectorVersion: DRIVE_CONFIG.detectorVersion,
    });
  }

  return events;
}

/**
 * Mode & role classification (car vs two-wheeler vs cycling vs public_transit; driver vs passenger).
 */
export function classifyTripModeAndRole(params: {
  samples10Hz: ProcessedSample10Hz[];
  vehicleProfile: VehicleProfile;
  activities?: ActivitySample[];
  carBluetoothConnected?: boolean;
  carPlayOrAndroidAuto?: boolean;
}): ModeClassification {
  const { samples10Hz, vehicleProfile, activities = [], carBluetoothConnected, carPlayOrAndroidAuto } = params;

  // 1. Check cycling from OS activity recognition
  const cyclingCount = activities.filter((a) => a.activity === 'cycling').length;
  if (activities.length > 0 && cyclingCount / activities.length >= 0.5) {
    return {
      mode: 'cycling',
      role: 'driver',
      roleConfidence: 0.85,
      reason: 'os_activity_cycling',
    };
  }

  // 2. Public transit heuristic: periodic stop-and-go + very smooth lateral profile
  if (samples10Hz.length >= 600) {
    let stopCycles = 0;
    let wasStopped = false;
    let sumLatSq = 0;
    for (const s of samples10Hz) {
      if (s.speedKmh < 3) {
        if (!wasStopped) {
          stopCycles++;
          wasStopped = true;
        }
      } else if (s.speedKmh > 18) {
        wasStopped = false;
      }
      sumLatSq += s.aLat * s.aLat;
    }
    const rmsLat = Math.sqrt(sumLatSq / samples10Hz.length);
    if (
      stopCycles >= DRIVE_CONFIG.modeAndRole.publicTransitMinStopCycles &&
      rmsLat <= DRIVE_CONFIG.modeAndRole.publicTransitMaxLateralStdMs2 &&
      !carBluetoothConnected &&
      !carPlayOrAndroidAuto
    ) {
      return {
        mode: 'public_transit',
        role: 'passenger',
        roleConfidence: 0.65,
        reason: 'periodic_stops_smooth_lateral',
      };
    }
  }

  const mode: TripMode = vehicleProfile === 'two_wheeler' ? 'two_wheeler' : 'driving';
  if (carPlayOrAndroidAuto || carBluetoothConnected) {
    return {
      mode,
      role: 'driver',
      roleConfidence: 0.92,
      reason: carPlayOrAndroidAuto ? 'carplay_or_android_auto' : 'registered_car_bluetooth',
    };
  }

  return {
    mode,
    role: 'unknown',
    roleConfidence: 0.5,
    reason: 'default_vehicle_profile',
  };
}

/**
 * End-to-end pure trip analysis (used on mobile live/post-trip and on server authoritative recompute).
 */
export function analyzeTrip(input: {
  gpsTrack: GpsSample[];
  imuSamples?: ImuSample[];
  phoneSignals?: PhoneSignalSample[];
  speedLimits?: SpeedLimitSegment[];
  vehicleProfile?: VehicleProfile;
  activities?: ActivitySample[];
  carBluetoothConnected?: boolean;
  carPlayOrAndroidAuto?: boolean;
}): TripAnalysisResult {
  const profile: VehicleProfile = input.vehicleProfile ?? 'car';
  const imu = input.imuSamples ?? [];
  const phone = input.phoneSignals ?? [];
  const speedLimits = input.speedLimits ?? [];

  const { samples10Hz, dataQuality, potholeIntervals } = processTripSignals(input.gpsTrack, imu);

  const maneuvers = detectManeuverEvents(samples10Hz, profile, potholeIntervals, phone);
  const speeding = detectSpeedingEvents(samples10Hz, speedLimits, phone);
  const phoneUse = detectPhoneUseEvents(samples10Hz, imu, phone);

  const events = [...maneuvers.events, ...speeding, ...phoneUse].sort(
    (a, b) => a.startedAtMs - b.startedAtMs
  );

  let distanceM = 0;
  let maxSpeedKmh = 0;
  let sumSpeedKmh = 0;
  for (let i = 0; i < samples10Hz.length; i++) {
    const s = samples10Hz[i];
    if (s.speedKmh > maxSpeedKmh) maxSpeedKmh = s.speedKmh;
    sumSpeedKmh += s.speedKmh;
    if (i > 0 && !s.gpsGap) {
      distanceM += haversineMeters(samples10Hz[i - 1].lat, samples10Hz[i - 1].lng, s.lat, s.lng);
    }
  }

  const durationS =
    samples10Hz.length >= 2
      ? (samples10Hz[samples10Hz.length - 1].timestampMs - samples10Hz[0].timestampMs) / 1000
      : 0;
  const avgSpeedKmh = samples10Hz.length > 0 ? sumSpeedKmh / samples10Hz.length : 0;

  const modeClassification = classifyTripModeAndRole({
    samples10Hz,
    vehicleProfile: profile,
    activities: input.activities,
    carBluetoothConnected: input.carBluetoothConnected,
    carPlayOrAndroidAuto: input.carPlayOrAndroidAuto,
  });

  return {
    samples10Hz,
    events,
    discardedLowConfidenceCount: maneuvers.discardedLowConfidenceCount,
    dataQuality,
    distanceM: Math.round(distanceM),
    durationS: Math.round(durationS),
    maxSpeedKmh: Math.round(maxSpeedKmh * 10) / 10,
    avgSpeedKmh: Math.round(avgSpeedKmh * 10) / 10,
    modeClassification,
    detectorVersion: DRIVE_CONFIG.detectorVersion,
  };
}

