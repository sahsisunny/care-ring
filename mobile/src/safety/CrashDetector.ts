/**
 * Multi-Sensor Vehicular Crash Impact Detector
 *
 * Combines high-G accelerometer impact spikes (>= 3.5G), optional gyroscope rotational shock,
 * pre-impact vehicle speed context (>= 20 km/h), and post-impact rapid deceleration / standstill
 * to detect vehicular collisions while rejecting phone drops and potholes.
 */

import { ActivityType, GpsReading, MotionReading } from '../activity/types';
import { SafetyConfig } from './SafetyConfig';
import { DetectorResult, SafetySignalSource } from './types';

interface SpeedSample {
  speed: number;
  timestamp: number;
  isVehicle: boolean;
}

export class CrashDetector {
  private speedHistory: SpeedSample[] = [];
  private activeImpact: {
    timestamp: number;
    peakG: number;
    gyroShock: boolean;
    preImpactSpeed: number;
    wasVehicle: boolean;
    lastMotionTimestamp: number;
  } | null = null;

  private continuousMovingAfterImpactStart = 0;

  public reset(): void {
    this.speedHistory = [];
    this.activeImpact = null;
    this.continuousMovingAfterImpactStart = 0;
  }

  public getPeakImpactG(): number {
    return this.activeImpact ? Math.round(this.activeImpact.peakG * 100) / 100 : 0;
  }

  public hasActiveImpact(): boolean {
    return this.activeImpact !== null;
  }

  /**
   * Ingest high-frequency accelerometer / gyroscope readings.
   * Captures transient high-G impact spikes even between 1-5s GPS fixes.
   */
  public feedMotion(reading: MotionReading): void {
    if (!reading) return;

    const ts =
      typeof reading.timestamp === 'number' && Number.isFinite(reading.timestamp) && reading.timestamp > 0
        ? reading.timestamp
        : Date.now();

    let mag = reading.magnitude;
    if (typeof mag !== 'number' || !Number.isFinite(mag)) {
      const x = Number.isFinite(reading.x) ? reading.x : 0;
      const y = Number.isFinite(reading.y) ? reading.y : 0;
      const z = Number.isFinite(reading.z) ? reading.z : 0;
      mag = Math.sqrt(x * x + y * y + z * z);
    }

    const dynamicG = Math.abs(mag - 1.0);
    const isImpact =
      mag >= SafetyConfig.CRASH_IMPACT_THRESHOLD_G ||
      dynamicG >= SafetyConfig.CRASH_DYNAMIC_THRESHOLD_G;

    let gyroShock = false;
    if (
      typeof reading.gyroX === 'number' &&
      typeof reading.gyroY === 'number' &&
      typeof reading.gyroZ === 'number' &&
      Number.isFinite(reading.gyroX) &&
      Number.isFinite(reading.gyroY) &&
      Number.isFinite(reading.gyroZ)
    ) {
      const gyroMag = Math.sqrt(
        reading.gyroX * reading.gyroX +
          reading.gyroY * reading.gyroY +
          reading.gyroZ * reading.gyroZ
      );
      if (gyroMag >= 3.0) {
        gyroShock = true;
      }
    }

    if (isImpact) {
      const recentPreImpactSpeed = this.getMaxRecentSpeed(ts, SafetyConfig.CRASH_IMPACT_WINDOW_MS);
      const wasVehicle = this.hadRecentVehicleContext(ts, SafetyConfig.CRASH_IMPACT_WINDOW_MS);

      if (
        !this.activeImpact ||
        ts - this.activeImpact.timestamp > SafetyConfig.CRASH_IMPACT_WINDOW_MS
      ) {
        this.activeImpact = {
          timestamp: ts,
          peakG: mag,
          gyroShock,
          preImpactSpeed: recentPreImpactSpeed,
          wasVehicle,
          lastMotionTimestamp: ts,
        };
        this.continuousMovingAfterImpactStart = 0;
      } else {
        this.activeImpact.peakG = Math.max(this.activeImpact.peakG, mag);
        this.activeImpact.gyroShock = this.activeImpact.gyroShock || gyroShock;
        this.activeImpact.preImpactSpeed = Math.max(
          this.activeImpact.preImpactSpeed,
          recentPreImpactSpeed
        );
        this.activeImpact.wasVehicle = this.activeImpact.wasVehicle || wasVehicle;
        this.activeImpact.lastMotionTimestamp = ts;
      }
    }
  }

  public evaluate(
    gps: GpsReading,
    motion?: MotionReading | null,
    isVehicleActivity = false,
    activity?: ActivityType
  ): DetectorResult {
    const currentTime =
      typeof gps.timestamp === 'number' && Number.isFinite(gps.timestamp) && gps.timestamp > 0
        ? gps.timestamp
        : Date.now();
    const currentSpeed =
      typeof gps.speed === 'number' && Number.isFinite(gps.speed) ? Math.max(0, gps.speed) : 0;

    const isVehicleNow =
      isVehicleActivity ||
      activity === 'DRIVING' ||
      activity === 'RIDING';

    // Record speed history before checking impact so pre-impact speed is tracked
    this.speedHistory.push({
      speed: currentSpeed,
      timestamp: currentTime,
      isVehicle: isVehicleNow,
    });
    const historyCutoff = currentTime - 15000;
    this.speedHistory = this.speedHistory.filter((s) => s.timestamp >= historyCutoff);

    if (motion) {
      const motionTs =
        typeof motion.timestamp === 'number' && Number.isFinite(motion.timestamp)
          ? motion.timestamp
          : currentTime;
      if (!this.activeImpact || motionTs >= this.activeImpact.lastMotionTimestamp) {
        this.feedMotion({ ...motion, timestamp: motionTs });
      }
    }

    if (!this.activeImpact) {
      return this.noneResult('No high-G impact detected');
    }

    // Expire stale impact candidate
    if (currentTime - this.activeImpact.timestamp > SafetyConfig.CRASH_IMPACT_WINDOW_MS) {
      this.activeImpact = null;
      this.continuousMovingAfterImpactStart = 0;
      return this.noneResult('Previous impact candidate expired without collision confirmation');
    }

    // Reject poor GPS accuracy (> 50m) unless severe impact >= 5.0G
    if (
      gps.accuracy !== undefined &&
      Number.isFinite(gps.accuracy) &&
      gps.accuracy > 50 &&
      this.activeImpact.peakG < SafetyConfig.CRASH_SEVERE_IMPACT_G
    ) {
      return this.noneResult('GPS accuracy too poor to confirm post-impact standstill');
    }

    const preImpactSpeed = Math.max(
      this.activeImpact.preImpactSpeed,
      this.getMaxRecentSpeed(currentTime, SafetyConfig.CRASH_IMPACT_WINDOW_MS)
    );
    const wasVehicle =
      this.activeImpact.wasVehicle ||
      this.hadRecentVehicleContext(currentTime, SafetyConfig.CRASH_IMPACT_WINDOW_MS) ||
      isVehicleNow;

    // Guard 1: Reject phone drops when user was stationary / walking (not in a vehicle)
    if (!wasVehicle || preImpactSpeed < SafetyConfig.CRASH_MIN_PRE_IMPACT_SPEED_KMH) {
      this.activeImpact = null;
      this.continuousMovingAfterImpactStart = 0;
      return this.noneResult(
        `Impact rejected: pre-impact speed (${Math.round(preImpactSpeed)} km/h) or vehicle context insufficient`
      );
    }

    // Guard 2: Reject potholes / phone drops inside a car that keeps driving normally
    if (currentSpeed >= SafetyConfig.CRASH_CONTINUOUS_DRIVING_CANCEL_SPEED_KMH) {
      if (this.continuousMovingAfterImpactStart === 0) {
        this.continuousMovingAfterImpactStart = currentTime;
      } else if (
        currentTime - this.continuousMovingAfterImpactStart >=
        SafetyConfig.CRASH_CONTINUOUS_DRIVING_CANCEL_MS
      ) {
        this.activeImpact = null;
        this.continuousMovingAfterImpactStart = 0;
        return this.noneResult('Impact cancelled: vehicle continued driving normally');
      }
    } else {
      this.continuousMovingAfterImpactStart = 0;
    }

    const speedDrop = preImpactSpeed - currentSpeed;
    const isStandstill = currentSpeed <= SafetyConfig.CRASH_MAX_POST_IMPACT_SPEED_KMH;
    const hasSignificantDrop = speedDrop >= SafetyConfig.CRASH_MIN_SPEED_DROP_KMH;

    const sourceSignals: SafetySignalSource[] = ['ACCELEROMETER', 'GPS'];
    if (this.activeImpact.gyroShock) {
      sourceSignals.push('GYROSCOPE');
    }
    if (wasVehicle) {
      sourceSignals.push('ACTIVITY_RECOGNITION');
    }

    if (isStandstill && hasSignificantDrop) {
      const peakG = Math.round(this.activeImpact.peakG * 100) / 100;
      const gyroShock = this.activeImpact.gyroShock;
      const durationSec = Math.max(
        1,
        Math.round((currentTime - this.activeImpact.timestamp) / 1000)
      );

      let confidence = 0.84;
      confidence += Math.min(0.08, (peakG - SafetyConfig.CRASH_IMPACT_THRESHOLD_G) * 0.03);
      confidence += Math.min(0.04, (speedDrop - SafetyConfig.CRASH_MIN_SPEED_DROP_KMH) * 0.002);
      if (gyroShock) confidence += 0.03;
      confidence = Math.min(0.99, Math.round(confidence * 100) / 100);

      // Clear active impact so it does not re-trigger on subsequent standstill GPS ticks
      this.activeImpact = null;
      this.continuousMovingAfterImpactStart = 0;

      return {
        detected: true,
        status: 'CONFIRMED',
        type: 'CRASH_DETECTED',
        confidence,
        severity: 'CRITICAL',
        magnitude: peakG,
        duration: durationSec,
        evidence: [
          `High-G impact spike detected (${peakG.toFixed(1)}G >= ${SafetyConfig.CRASH_IMPACT_THRESHOLD_G}G)`,
          `Vehicle speed dropped from ${Math.round(preImpactSpeed)} km/h to ${Math.round(currentSpeed)} km/h`,
          gyroShock ? 'Gyroscope rotational shock corroborated impact' : 'Post-impact standstill confirmed',
        ],
        sourceSignals,
        extra: {
          peakImpactG: peakG,
          speedBefore: Math.round(preImpactSpeed),
          speedAfter: Math.round(currentSpeed),
          speedDrop: Math.round(speedDrop),
          gyroShock,
        },
      };
    }

    return {
      detected: false,
      status: 'POTENTIAL',
      type: 'CRASH_DETECTED',
      confidence: 0.6,
      severity: 'CRITICAL',
      magnitude: Math.round(this.activeImpact.peakG * 100) / 100,
      duration: Math.max(0, Math.round((currentTime - this.activeImpact.timestamp) / 1000)),
      evidence: [
        `High-G impact (${this.activeImpact.peakG.toFixed(1)}G) observed; monitoring post-impact deceleration`,
      ],
      sourceSignals,
      extra: {
        peakImpactG: Math.round(this.activeImpact.peakG * 100) / 100,
        speedBefore: Math.round(preImpactSpeed),
        speedAfter: Math.round(currentSpeed),
      },
    };
  }

  private getMaxRecentSpeed(now: number, windowMs: number): number {
    const cutoff = now - windowMs;
    let maxSpeed = 0;
    for (const s of this.speedHistory) {
      if (s.timestamp >= cutoff && s.speed > maxSpeed) {
        maxSpeed = s.speed;
      }
    }
    return maxSpeed;
  }

  private hadRecentVehicleContext(now: number, windowMs: number): boolean {
    const cutoff = now - windowMs;
    return this.speedHistory.some((s) => s.timestamp >= cutoff && s.isVehicle);
  }

  private noneResult(reason: string): DetectorResult {
    return {
      detected: false,
      status: 'NONE',
      type: 'CRASH_DETECTED',
      confidence: 0,
      severity: 'LOW',
      magnitude: 0,
      duration: 0,
      evidence: [reason],
      sourceSignals: ['ACCELEROMETER', 'GPS'],
    };
  }
}

