import { DRIVE_CONFIG } from './driveConfig';
import { haversineMeters } from './geo';
import { ActivityHint, GpsSample, ImuSample, PhoneSignalSample, TripLifecycleState } from './types';

export interface PreRollFrame {
  gps?: GpsSample;
  imu: ImuSample[];
  phone: PhoneSignalSample[];
  timestampMs: number;
}

export interface CompletedTripBuffer {
  startedAtMs: number;
  endedAtMs: number;
  gpsSamples: GpsSample[];
  imuSamples: ImuSample[];
  phoneSignals: PhoneSignalSample[];
  distanceM: number;
  durationS: number;
  discarded: boolean;
  discardReason?: string;
}

export interface TripStateMachineSnapshot {
  state: TripLifecycleState;
  tripStartedAtMs: number | null;
  lastMovingAtMs: number | null;
  gpsCount: number;
  imuCount: number;
  distanceM: number;
}

/**
 * Pure trip lifecycle state machine:
 *   IDLE -> SUSPECTED -> DRIVING -> ENDING -> IDLE
 *
 * - Keeps a rolling 60s pre-roll buffer in SUSPECTED so trip start is backdated
 *   to the first sustained movement.
 * - Does NOT end at traffic lights; ends after >= 5 min stationary, or >= 2 min
 *   when automotive ended and walking is detected.
 * - Trims trailing stationary period and marks trips < 1 km or < 3 min as discarded.
 */
export class TripStateMachine {
  private state: TripLifecycleState = 'IDLE';
  private preRollGps: GpsSample[] = [];
  private preRollImu: ImuSample[] = [];
  private preRollPhone: PhoneSignalSample[] = [];

  private tripGps: GpsSample[] = [];
  private tripImu: ImuSample[] = [];
  private tripPhone: PhoneSignalSample[] = [];

  private suspectedSinceMs: number | null = null;
  private suspectedDistanceM = 0;
  private lastSuspectedGps: GpsSample | null = null;

  private tripStartedAtMs: number | null = null;
  private lastMovingAtMs: number | null = null;
  private stationarySinceMs: number | null = null;
  private walkingSinceMs: number | null = null;
  private lastActivity: ActivityHint = 'stationary';
  private tripDistanceM = 0;

  private readonly cfg = DRIVE_CONFIG.tripLifecycle;

  public getState(): TripLifecycleState {
    return this.state;
  }

  public getSnapshot(): TripStateMachineSnapshot {
    return {
      state: this.state,
      tripStartedAtMs: this.tripStartedAtMs,
      lastMovingAtMs: this.lastMovingAtMs,
      gpsCount: this.tripGps.length,
      imuCount: this.tripImu.length,
      distanceM: this.tripDistanceM,
    };
  }

  public shouldSampleHighRateGps(): boolean {
    return this.state === 'SUSPECTED' || this.state === 'DRIVING' || this.state === 'ENDING';
  }

  public shouldSampleImu(): boolean {
    return this.state === 'DRIVING' || this.state === 'ENDING';
  }

  public reset(): void {
    this.state = 'IDLE';
    this.preRollGps = [];
    this.preRollImu = [];
    this.preRollPhone = [];
    this.tripGps = [];
    this.tripImu = [];
    this.tripPhone = [];
    this.suspectedSinceMs = null;
    this.suspectedDistanceM = 0;
    this.lastSuspectedGps = null;
    this.tripStartedAtMs = null;
    this.lastMovingAtMs = null;
    this.stationarySinceMs = null;
    this.walkingSinceMs = null;
    this.tripDistanceM = 0;
  }

  public onActivity(activity: ActivityHint, timestampMs: number): CompletedTripBuffer | null {
    this.lastActivity = activity;
    if (activity === 'walking' || activity === 'running') {
      if (this.walkingSinceMs === null) this.walkingSinceMs = timestampMs;
    } else {
      this.walkingSinceMs = null;
    }

    if (this.state === 'IDLE' && activity === 'driving') {
      this.enterSuspected(timestampMs);
      return null;
    }

    return this.checkEndingTimeout(timestampMs);
  }

  public onImu(sample: ImuSample): void {
    if (this.state === 'SUSPECTED') {
      this.preRollImu.push(sample);
      this.prunePreRoll(sample.timestampMs);
    } else if (this.state === 'DRIVING' || this.state === 'ENDING') {
      this.tripImu.push(sample);
    }
  }

  public onPhoneSignal(sample: PhoneSignalSample): void {
    if (this.state === 'SUSPECTED') {
      this.preRollPhone.push(sample);
      this.prunePreRoll(sample.timestampMs);
    } else if (this.state === 'DRIVING' || this.state === 'ENDING') {
      this.tripPhone.push(sample);
    }
  }

  public onGps(gps: GpsSample, activity?: ActivityHint): CompletedTripBuffer | null {
    if (activity) {
      this.lastActivity = activity;
      if (activity === 'walking' || activity === 'running') {
        if (this.walkingSinceMs === null) this.walkingSinceMs = gps.timestampMs;
      } else {
        this.walkingSinceMs = null;
      }
    }

    const speedMs = Math.max(0, gps.speedMs);

    if (this.state === 'IDLE') {
      this.preRollGps.push(gps);
      this.prunePreRoll(gps.timestampMs);
      if (this.lastActivity === 'driving' || speedMs >= this.cfg.suspectedSpeedMs) {
        this.enterSuspected(gps.timestampMs);
        this.lastSuspectedGps = gps;
      }
      return null;
    }

    if (this.state === 'SUSPECTED') {
      this.preRollGps.push(gps);
      this.prunePreRoll(gps.timestampMs);

      if (this.lastSuspectedGps) {
        const d = haversineMeters(
          this.lastSuspectedGps.lat,
          this.lastSuspectedGps.lng,
          gps.lat,
          gps.lng
        );
        if (d < 500) this.suspectedDistanceM += d;
      }
      this.lastSuspectedGps = gps;

      if (speedMs >= this.cfg.confirmedSpeedMs) {
        if (this.suspectedSinceMs === null) {
          this.suspectedSinceMs = gps.timestampMs;
        }
        const sustainedS = (gps.timestampMs - this.suspectedSinceMs) / 1000;
        if (
          sustainedS >= this.cfg.confirmedSustainedS ||
          this.suspectedDistanceM >= this.cfg.confirmedDistanceM
        ) {
          this.confirmDriving(gps.timestampMs);
        }
      } else {
        // If speed drops and activity is not driving for > 60s, return to IDLE
        this.suspectedSinceMs = null;
        if (
          this.lastActivity !== 'driving' &&
          this.preRollGps.length >= 2 &&
          gps.timestampMs - this.preRollGps[0].timestampMs > this.cfg.preRollBufferS * 1000 &&
          this.suspectedDistanceM < 50
        ) {
          this.reset();
        }
      }
      return null;
    }

    // DRIVING or ENDING
    const prevGps = this.tripGps[this.tripGps.length - 1];
    if (prevGps) {
      const segM = haversineMeters(prevGps.lat, prevGps.lng, gps.lat, gps.lng);
      const dtS = (gps.timestampMs - prevGps.timestampMs) / 1000;
      if (dtS > 0 && segM / dtS <= DRIVE_CONFIG.gpsCleaning.maxImpliedSpeedMs) {
        this.tripDistanceM += segM;
      }
    }
    this.tripGps.push(gps);

    if (speedMs >= this.cfg.endingSpeedMs) {
      this.lastMovingAtMs = gps.timestampMs;
      this.stationarySinceMs = null;
      if (this.state === 'ENDING') {
        this.state = 'DRIVING';
      }
      return null;
    }

    // speed < endingSpeedMs
    if (this.state === 'DRIVING') {
      this.state = 'ENDING';
      this.stationarySinceMs = gps.timestampMs;
    } else if (this.stationarySinceMs === null) {
      this.stationarySinceMs = gps.timestampMs;
    }

    return this.checkEndingTimeout(gps.timestampMs);
  }

  private enterSuspected(timestampMs: number): void {
    this.state = 'SUSPECTED';
    this.suspectedSinceMs = timestampMs;
    this.suspectedDistanceM = 0;
  }

  private confirmDriving(nowMs: number): void {
    this.state = 'DRIVING';
    // Backdate trip start to the first sustained movement in pre-roll buffer
    const firstMovement =
      this.preRollGps.find((p) => p.speedMs >= 1.5) || this.preRollGps[0];
    this.tripStartedAtMs = firstMovement ? firstMovement.timestampMs : nowMs;
    this.lastMovingAtMs = nowMs;
    this.stationarySinceMs = null;

    this.tripGps = this.preRollGps.filter((p) => p.timestampMs >= this.tripStartedAtMs!);
    this.tripImu = this.preRollImu.filter((p) => p.timestampMs >= this.tripStartedAtMs!);
    this.tripPhone = this.preRollPhone.filter((p) => p.timestampMs >= this.tripStartedAtMs!);

    this.tripDistanceM = 0;
    for (let i = 1; i < this.tripGps.length; i++) {
      this.tripDistanceM += haversineMeters(
        this.tripGps[i - 1].lat,
        this.tripGps[i - 1].lng,
        this.tripGps[i].lat,
        this.tripGps[i].lng
      );
    }
    this.preRollGps = [];
    this.preRollImu = [];
    this.preRollPhone = [];
  }

  private checkEndingTimeout(nowMs: number): CompletedTripBuffer | null {
    if (this.state !== 'ENDING' || this.stationarySinceMs === null) return null;

    const stationaryS = (nowMs - this.stationarySinceMs) / 1000;
    const isWalkingAfterDrive =
      this.lastActivity !== 'driving' &&
      (this.lastActivity === 'walking' || this.lastActivity === 'running') &&
      stationaryS >= this.cfg.endingWalkingStationaryS;

    if (stationaryS >= this.cfg.endingStationaryS || isWalkingAfterDrive) {
      return this.finalizeTrip();
    }
    return null;
  }

  /** Force-complete an in-progress trip (e.g. on manual stop or app shutdown). */
  public finalizeTrip(): CompletedTripBuffer | null {
    if (this.state !== 'DRIVING' && this.state !== 'ENDING') {
      this.reset();
      return null;
    }

    // Trim trailing stationary period
    const trimEndMs = this.lastMovingAtMs ?? (this.tripGps[this.tripGps.length - 1]?.timestampMs || 0);
    const trimmedGps = this.tripGps.filter((g) => g.timestampMs <= trimEndMs + 2000);
    const gpsOut = trimmedGps.length >= 2 ? trimmedGps : this.tripGps;

    const startedAtMs = this.tripStartedAtMs ?? (gpsOut[0]?.timestampMs || 0);
    const endedAtMs = gpsOut[gpsOut.length - 1]?.timestampMs || trimEndMs;
    const durationS = Math.max(0, (endedAtMs - startedAtMs) / 1000);

    let distanceM = 0;
    for (let i = 1; i < gpsOut.length; i++) {
      distanceM += haversineMeters(
        gpsOut[i - 1].lat,
        gpsOut[i - 1].lng,
        gpsOut[i].lat,
        gpsOut[i].lng
      );
    }

    const imuOut = this.tripImu.filter(
      (s) => s.timestampMs >= startedAtMs && s.timestampMs <= endedAtMs + 2000
    );
    const phoneOut = this.tripPhone.filter(
      (s) => s.timestampMs >= startedAtMs && s.timestampMs <= endedAtMs + 2000
    );

    let discarded = false;
    let discardReason: string | undefined;
    if (distanceM < this.cfg.minTripDistanceM) {
      discarded = true;
      discardReason = `distance_below_min (${Math.round(distanceM)}m < ${this.cfg.minTripDistanceM}m)`;
    } else if (durationS < this.cfg.minTripDurationS) {
      discarded = true;
      discardReason = `duration_below_min (${Math.round(durationS)}s < ${this.cfg.minTripDurationS}s)`;
    }

    const result: CompletedTripBuffer = {
      startedAtMs,
      endedAtMs,
      gpsSamples: gpsOut,
      imuSamples: imuOut,
      phoneSignals: phoneOut,
      distanceM,
      durationS,
      discarded,
      discardReason,
    };

    this.reset();
    return result;
  }

  private prunePreRoll(nowMs: number): void {
    const cutoff = nowMs - this.cfg.preRollBufferS * 1000;
    while (this.preRollGps.length > 0 && this.preRollGps[0].timestampMs < cutoff) {
      this.preRollGps.shift();
    }
    while (this.preRollImu.length > 0 && this.preRollImu[0].timestampMs < cutoff) {
      this.preRollImu.shift();
    }
    while (this.preRollPhone.length > 0 && this.preRollPhone[0].timestampMs < cutoff) {
      this.preRollPhone.shift();
    }
  }
}

