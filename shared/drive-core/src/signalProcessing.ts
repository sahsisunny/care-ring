import { DRIVE_CONFIG } from './driveConfig';
import {
  angleDiffDeg,
  bearingDeg,
  clamp,
  cross3,
  dot3,
  haversineMeters,
  norm3,
  normalize3,
  toDeg,
  toRad,
} from './geo';
import {
  DataQualityMetrics,
  GpsSample,
  ImuSample,
  ProcessedSample10Hz,
} from './types';

export interface CleanedGpsResult {
  cleaned: GpsSample[];
  droppedCount: number;
  gapIntervals: Array<{ startMs: number; endMs: number }>;
}

/**
 * Step 1: Clean raw GPS fixes.
 * Drops fixes with poor accuracy (> 25m), bad speedAccuracy, duplicate/out-of-order timestamps,
 * or impossible jumps (> 70 m/s or > 15 m/s^2). Marks GPS gaps > 5s.
 */
export function cleanGpsTrack(raw: GpsSample[]): CleanedGpsResult {
  const cfg = DRIVE_CONFIG.gpsCleaning;
  const cleaned: GpsSample[] = [];
  const gapIntervals: Array<{ startMs: number; endMs: number }> = [];
  let droppedCount = 0;

  for (const fix of raw) {
    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng) || !Number.isFinite(fix.timestampMs)) {
      droppedCount++;
      continue;
    }
    if (fix.accuracyM != null && fix.accuracyM > cfg.maxHorizontalAccuracyM) {
      droppedCount++;
      continue;
    }
    if (fix.speedAccuracyMs != null && (fix.speedAccuracyMs < 0 || fix.speedAccuracyMs > cfg.maxSpeedAccuracyMs)) {
      droppedCount++;
      continue;
    }
    if (!Number.isFinite(fix.speedMs) || fix.speedMs < 0 || fix.speedMs > cfg.maxImpliedSpeedMs) {
      droppedCount++;
      continue;
    }

    const prev = cleaned[cleaned.length - 1];
    if (prev) {
      const dtS = (fix.timestampMs - prev.timestampMs) / 1000;
      if (dtS <= 0) {
        droppedCount++;
        continue;
      }
      const distM = haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
      const impliedSpeed = distM / dtS;
      const impliedAccel = Math.abs(fix.speedMs - prev.speedMs) / dtS;
      if (impliedSpeed > cfg.maxImpliedSpeedMs || (dtS <= 5 && impliedAccel > cfg.maxImpliedAccelMs2)) {
        droppedCount++;
        continue;
      }
      if (dtS > cfg.gpsGapThresholdS) {
        gapIntervals.push({ startMs: prev.timestampMs, endMs: fix.timestampMs });
      }
    }

    cleaned.push({ ...fix });
  }

  return { cleaned, droppedCount, gapIntervals };
}

/** 2nd-order Butterworth low-pass biquad filter. */
class ButterworthLowPass {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private initialized = false;

  constructor(sampleRateHz: number, cutoffHz: number) {
    const wc = Math.tan((Math.PI * cutoffHz) / sampleRateHz);
    const k1 = Math.SQRT2 * wc;
    const k2 = wc * wc;
    const a0 = k2 + k1 + 1;
    this.b0 = k2 / a0;
    this.b1 = (2 * k2) / a0;
    this.b2 = k2 / a0;
    this.a1 = (2 * (k2 - 1)) / a0;
    this.a2 = (1 - k1 + k2) / a0;
  }

  public reset(initialVal = 0): void {
    this.x1 = initialVal;
    this.x2 = initialVal;
    this.y1 = initialVal;
    this.y2 = initialVal;
    this.initialized = true;
  }

  public step(x: number): number {
    if (!this.initialized) {
      this.reset(x);
      return x;
    }
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

interface AlignedImuSample {
  timestampMs: number;
  aLong: number;
  aLat: number;
  aVert: number;
  yawRateRad: number;
  alignmentValid: boolean;
}

/**
 * Step 2: Orientation alignment & pothole detection.
 * - Estimates gravity via low-pass filter -> vertical axis.
 * - Detects phone re-orientation (> 20 deg gravity shift) and marks unreliable until re-aligned.
 * - Correlates horizontal dynamic acceleration with GPS dv/dt to find vehicle forward axis.
 */
function alignImuSamples(
  gps: GpsSample[],
  rawImu: ImuSample[]
): {
  aligned: AlignedImuSample[];
  alignmentQuality: number;
  potholeIntervals: Array<{ startMs: number; endMs: number }>;
} {
  if (rawImu.length === 0) {
    return { aligned: [], alignmentQuality: 0, potholeIntervals: [] };
  }

  const cfg = DRIVE_CONFIG.signalProcessing;
  const sortedImu = [...rawImu].sort((a, b) => a.timestampMs - b.timestampMs);

  // 1. Estimate gravity vector via LPF and compute horizontal dynamic vectors
  const gravities: Array<[number, number, number]> = [];
  const dynVectors: Array<[number, number, number]> = [];
  const vertAxes: Array<[number, number, number]> = [];
  const alignedFlag: boolean[] = [];

  let g: [number, number, number] = [sortedImu[0].ax, sortedImu[0].ay, sortedImu[0].az];
  let refGravity = normalize3(g);
  let unreliableUntilMs = 0;

  for (let i = 0; i < sortedImu.length; i++) {
    const s = sortedImu[i];
    const accMag = norm3([s.ax, s.ay, s.az]);
    const gyroMag = norm3([s.gx, s.gy, s.gz]);
    // Only update gravity LPF when phone is quasi-static (no maneuver or rotation);
    // freeze gravity during acceleration/braking/turns so maneuvers are not absorbed into g.
    const isQuasiStatic = Math.abs(accMag - 9.81) < 0.3 && gyroMag < 0.15;
    if (isQuasiStatic) {
      const alpha = cfg.gravityLpfAlpha * 0.05;
      g = [
        alpha * s.ax + (1 - alpha) * g[0],
        alpha * s.ay + (1 - alpha) * g[1],
        alpha * s.az + (1 - alpha) * g[2],
      ];
    }
    const vUnit = normalize3(g);
    const cosAngle = clamp(dot3(vUnit, refGravity), -1, 1);
    const degChange = toDeg(Math.acos(cosAngle));

    if (degChange > cfg.gravityRealignDeg) {
      refGravity = vUnit;
      unreliableUntilMs = s.timestampMs + cfg.alignmentUnreliableWindowS * 1000;
    }

    const dyn: [number, number, number] = [s.ax - g[0], s.ay - g[1], s.az - g[2]];
    gravities.push(g);
    vertAxes.push(vUnit);
    dynVectors.push(dyn);
    alignedFlag.push(s.timestampMs >= unreliableUntilMs);
  }

  // 2. Compute GPS-derived longitudinal acceleration dv/dt at each GPS interval
  const gpsAccels: Array<{ tMs: number; dvDt: number }> = [];
  for (let i = 1; i < gps.length; i++) {
    const dt = (gps[i].timestampMs - gps[i - 1].timestampMs) / 1000;
    if (dt >= 0.5 && dt <= 3.0) {
      gpsAccels.push({
        tMs: (gps[i].timestampMs + gps[i - 1].timestampMs) / 2,
        dvDt: (gps[i].speedMs - gps[i - 1].speedMs) / dt,
      });
    }
  }

  // 3. Correlate horizontal dynamic acceleration with GPS dv/dt (least squares)
  let sumVec: [number, number, number] = [0, 0, 0];
  let strongWeightSum = 0;
  let imuIdx = 0;

  for (const ga of gpsAccels) {
    if (Math.abs(ga.dvDt) < cfg.minGpsAccelForAlignmentMs2) continue;
    while (imuIdx < sortedImu.length && sortedImu[imuIdx].timestampMs < ga.tMs - 500) {
      imuIdx++;
    }
    let j = imuIdx;
    let avgDyn: [number, number, number] = [0, 0, 0];
    let count = 0;
    let vAvg: [number, number, number] = [0, 0, 0];
    while (j < sortedImu.length && sortedImu[j].timestampMs <= ga.tMs + 500) {
      if (alignedFlag[j]) {
        avgDyn = [avgDyn[0] + dynVectors[j][0], avgDyn[1] + dynVectors[j][1], avgDyn[2] + dynVectors[j][2]];
        vAvg = [vAvg[0] + vertAxes[j][0], vAvg[1] + vertAxes[j][1], vAvg[2] + vertAxes[j][2]];
        count++;
      }
      j++;
    }
    if (count > 0) {
      avgDyn = [avgDyn[0] / count, avgDyn[1] / count, avgDyn[2] / count];
      const v = normalize3([vAvg[0] / count, vAvg[1] / count, vAvg[2] / count]);
      const vDot = dot3(avgDyn, v);
      const horiz: [number, number, number] = [
        avgDyn[0] - vDot * v[0],
        avgDyn[1] - vDot * v[1],
        avgDyn[2] - vDot * v[2],
      ];
      // Multiply by GPS dv/dt so braking (negative) & accel (positive) add constructively
      sumVec = [
        sumVec[0] + horiz[0] * ga.dvDt,
        sumVec[1] + horiz[1] * ga.dvDt,
        sumVec[2] + horiz[2] * ga.dvDt,
      ];
      strongWeightSum += Math.abs(ga.dvDt);
    }
  }

  let forwardGuess: [number, number, number] = [0, 1, 0];
  let alignmentQuality = 0.5;

  if (norm3(sumVec) > 0.05 && strongWeightSum > 0) {
    forwardGuess = normalize3(sumVec);
    alignmentQuality = clamp(strongWeightSum / 6.0, 0.6, 1.0);
  } else {
    // Fallback: PCA / dominant horizontal energy direction
    let bestH: [number, number, number] = [0, 0, 0];
    let bestNorm = 0;
    for (let i = 0; i < sortedImu.length; i++) {
      const v = vertAxes[i];
      const d = dynVectors[i];
      const vd = dot3(d, v);
      const h: [number, number, number] = [d[0] - vd * v[0], d[1] - vd * v[1], d[2] - vd * v[2]];
      const n = norm3(h);
      if (n > bestNorm) {
        bestNorm = n;
        bestH = h;
      }
    }
    if (bestNorm > 0.2) {
      forwardGuess = normalize3(bestH);
      alignmentQuality = 0.55;
    } else {
      alignmentQuality = 0.4;
    }
  }

  // 4. Project each IMU sample onto (forward, lateral, vertical) + detect potholes
  const aligned: AlignedImuSample[] = [];
  const potholeIntervals: Array<{ startMs: number; endMs: number }> = [];
  let spikeStartMs: number | null = null;

  for (let i = 0; i < sortedImu.length; i++) {
    const s = sortedImu[i];
    const v = vertAxes[i];
    // Gram-Schmidt orthogonalize forwardGuess against current vertical v
    const fDotV = dot3(forwardGuess, v);
    const fOrtho = normalize3([
      forwardGuess[0] - fDotV * v[0],
      forwardGuess[1] - fDotV * v[1],
      forwardGuess[2] - fDotV * v[2],
    ]);
    const lateral = normalize3(cross3(v, fOrtho));

    const d = dynVectors[i];
    const aLong = dot3(d, fOrtho);
    const aLat = dot3(d, lateral);
    const aVert = dot3(d, v);
    const yawRateRad = dot3([s.gx, s.gy, s.gz], v);

    if (Math.abs(aVert) >= cfg.potholeMinVerticalSpikeMs2) {
      if (spikeStartMs === null) spikeStartMs = s.timestampMs;
    } else if (spikeStartMs !== null) {
      const dur = s.timestampMs - spikeStartMs;
      if (dur <= cfg.potholeMaxDurationMs) {
        potholeIntervals.push({ startMs: spikeStartMs - 150, endMs: s.timestampMs + 150 });
      }
      spikeStartMs = null;
    }

    aligned.push({
      timestampMs: s.timestampMs,
      aLong,
      aLat,
      aVert,
      yawRateRad,
      alignmentValid: alignedFlag[i],
    });
  }

  return { aligned, alignmentQuality, potholeIntervals };
}

/**
 * Full signal processing pipeline:
 * 1. GPS cleaning & gap marking
 * 2. Orientation alignment & pothole detection
 * 3. 10 Hz resampling + 1-D Kalman speed fusion
 * 4. Gyro + GPS lateral acceleration cross-check
 * 5. 2.5 Hz Butterworth low-pass filtering + jerk computation
 */
export function processTripSignals(
  rawGps: GpsSample[],
  rawImu: ImuSample[] = []
): {
  samples10Hz: ProcessedSample10Hz[];
  dataQuality: DataQualityMetrics;
  potholeIntervals: Array<{ startMs: number; endMs: number }>;
} {
  const { cleaned, droppedCount, gapIntervals } = cleanGpsTrack(rawGps);
  if (cleaned.length < 2) {
    return {
      samples10Hz: [],
      dataQuality: {
        gpsCoveragePct: 0,
        avgAccuracyM: 99,
        imuCoveragePct: 0,
        alignmentQuality: 0,
        gpsGapCount: gapIntervals.length,
        potholeSuppressedCount: 0,
      },
      potholeIntervals: [],
    };
  }

  const { aligned, alignmentQuality, potholeIntervals } = alignImuSamples(cleaned, rawImu);
  const cfg = DRIVE_CONFIG.signalProcessing;
  const dtMs = 1000 / cfg.resampleHz; // 100 ms
  const dtS = dtMs / 1000;

  const startMs = cleaned[0].timestampMs;
  const endMs = cleaned[cleaned.length - 1].timestampMs;

  const samples10Hz: ProcessedSample10Hz[] = [];
  const lpfLong = new ButterworthLowPass(cfg.resampleHz, cfg.butterworthCutoffHz);
  const lpfLat = new ButterworthLowPass(cfg.resampleHz, cfg.butterworthCutoffHz);

  // 1-D Kalman state for fused speed
  let vEst = cleaned[0].speedMs;
  let pEst = 1.0;

  let gpsIdx = 0;
  let imuIdx = 0;
  let gapIdx = 0;
  let imuCoveredSamples = 0;
  let totalSamples = 0;

  for (let t = startMs; t <= endMs; t += dtMs) {
    totalSamples++;
    while (gpsIdx < cleaned.length - 2 && cleaned[gpsIdx + 1].timestampMs <= t) {
      gpsIdx++;
    }
    while (gapIdx < gapIntervals.length && gapIntervals[gapIdx].endMs < t) {
      gapIdx++;
    }

    const g0 = cleaned[gpsIdx];
    const g1 = cleaned[Math.min(cleaned.length - 1, gpsIdx + 1)];
    const inGap =
      gapIdx < gapIntervals.length &&
      t >= gapIntervals[gapIdx].startMs &&
      t <= gapIntervals[gapIdx].endMs;

    const span = Math.max(1, g1.timestampMs - g0.timestampMs);
    const frac = inGap ? 0 : clamp((t - g0.timestampMs) / span, 0, 1);

    const lat = g0.lat + (g1.lat - g0.lat) * frac;
    const lng = g0.lng + (g1.lng - g0.lng) * frac;
    const gpsSpeedMs = g0.speedMs + (g1.speedMs - g0.speedMs) * frac;
    const accM = g0.accuracyM ?? 10;

    // Heading: prefer GPS heading when moving, else bearing between fixes
    let h0 = g0.headingDeg ?? bearingDeg(g0.lat, g0.lng, g1.lat, g1.lng);
    let h1 = g1.headingDeg ?? h0;
    const headingDelta = angleDiffDeg(h1, h0);
    const headingDeg = (h0 + headingDelta * frac + 360) % 360;

    // Average IMU samples in [t - 50ms, t + 50ms)
    while (imuIdx < aligned.length && aligned[imuIdx].timestampMs < t - dtMs / 2) {
      imuIdx++;
    }
    let j = imuIdx;
    let sumALong = 0;
    let sumALat = 0;
    let sumAVert = 0;
    let sumYaw = 0;
    let imuCount = 0;
    let alignOk = true;
    while (j < aligned.length && aligned[j].timestampMs < t + dtMs / 2) {
      sumALong += aligned[j].aLong;
      sumALat += aligned[j].aLat;
      sumAVert += aligned[j].aVert;
      sumYaw += aligned[j].yawRateRad;
      if (!aligned[j].alignmentValid) alignOk = false;
      imuCount++;
      j++;
    }

    let rawALong = 0;
    let rawALat = 0;
    let aVert = 0;
    let yawRateRad = 0;

    // GPS-derived accel & heading rate
    const gpsDtS = Math.max(0.5, (g1.timestampMs - g0.timestampMs) / 1000);
    const gpsALong = inGap ? 0 : (g1.speedMs - g0.speedMs) / gpsDtS;
    const gpsYawRate = inGap ? 0 : toRad(angleDiffDeg(h1, h0)) / gpsDtS;

    if (imuCount > 0) {
      imuCoveredSamples++;
      rawALong = sumALong / imuCount;
      aVert = sumAVert / imuCount;
      yawRateRad = sumYaw / imuCount;

      // Cross-check gyro yaw rate against GPS heading rate
      const gyroALat = vEst * yawRateRad;
      const gpsALat = vEst * gpsYawRate;
      if (Math.abs(gpsALat) > 0.5 && Math.abs(gyroALat) > 0.5) {
        // Use lower-magnitude (more conservative) when they disagree in sign or > 55%
        if (Math.sign(gyroALat) !== Math.sign(gpsALat)) {
          rawALat = Math.abs(gpsALat) < Math.abs(gyroALat) ? gpsALat : gyroALat;
          rawALat *= 0.5;
        } else {
          rawALat = Math.abs(gyroALat) < Math.abs(gpsALat) ? gyroALat : (0.65 * gyroALat + 0.35 * gpsALat);
        }
      } else {
        rawALat = imuCount > 0 ? (Math.abs(gyroALat) > 0.2 ? gyroALat : sumALat / imuCount) : gpsALat;
      }
    } else {
      rawALong = gpsALong;
      yawRateRad = gpsYawRate;
      rawALat = vEst * gpsYawRate;
      alignOk = false;
    }

    // 1-D Kalman speed fusion
    vEst = Math.max(0, vEst + rawALong * dtS);
    pEst += cfg.kalmanProcessNoise * dtS;
    if (!inGap) {
      const rMeas = g0.speedAccuracyMs != null ? Math.max(0.2, g0.speedAccuracyMs) : cfg.kalmanDefaultMeasNoise;
      const kGain = pEst / (pEst + rMeas);
      vEst = Math.max(0, vEst + kGain * (gpsSpeedMs - vEst));
      pEst = (1 - kGain) * pEst;
    }

    const smoothALong = lpfLong.step(rawALong);
    const smoothALat = lpfLat.step(rawALat);
    const prevSample = samples10Hz[samples10Hz.length - 1];
    const jerk = prevSample ? (smoothALong - prevSample.aLong) / dtS : 0;

    samples10Hz.push({
      timestampMs: t,
      lat,
      lng,
      speedMs: inGap ? 0 : vEst,
      speedKmh: inGap ? 0 : vEst * 3.6,
      headingDeg,
      aLong: smoothALong,
      aLat: smoothALat,
      aVert,
      yawRateRad,
      jerk,
      gpsGap: inGap,
      alignmentValid: imuCount > 0 ? alignOk : true,
      accuracyM: accM,
    });
  }

  const totalDurS = Math.max(1, (endMs - startMs) / 1000);
  const gapDurS = gapIntervals.reduce((acc, g) => acc + (g.endMs - g.startMs) / 1000, 0);
  const gpsCoveragePct = clamp(Math.round(((totalDurS - gapDurS) / totalDurS) * 100), 0, 100);
  const avgAccuracyM =
    Math.round((cleaned.reduce((s, g) => s + (g.accuracyM ?? 10), 0) / cleaned.length) * 10) / 10;
  const imuCoveragePct = totalSamples > 0 ? Math.round((imuCoveredSamples / totalSamples) * 100) : 0;

  return {
    samples10Hz,
    dataQuality: {
      gpsCoveragePct,
      avgAccuracyM,
      imuCoveragePct,
      alignmentQuality: Math.round(alignmentQuality * 100) / 100,
      gpsGapCount: gapIntervals.length,
      potholeSuppressedCount: potholeIntervals.length,
    },
    potholeIntervals,
  };
}
