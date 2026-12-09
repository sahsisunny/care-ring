import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import {
  ActivityHint,
  analyzeTrip,
  CompletedTripBuffer,
  DRIVE_CONFIG,
  GpsSample,
  ImuSample,
  PhoneSignalSample,
  TripLifecycleState,
  TripStateMachine,
  TripUploadPayload,
  VehicleProfile,
} from '@carering/drive-core';
import {
  drainNativeTelematicsBuffer,
  getCurrentAudioRouteAndCallState,
  getTelematicsCapabilities,
  startNativeTelematics,
  stopNativeTelematics,
} from '../../modules/care-ring-telematics/src';
import { driveService } from './DriveService';

const CHECKPOINT_KEY = '@carering_active_trip_checkpoint_v2';
const UPLOAD_QUEUE_KEY = '@carering_drive_upload_queue_v2';
const DEBUG_RECORDINGS_KEY = '@carering_debug_drive_recordings_v2';

interface QueuedTripUpload {
  payload: TripUploadPayload;
  attempts: number;
  nextAttemptAtMs: number;
}

export interface DebugLabel {
  timestampMs: number;
  label: 'hard_brake' | 'rapid_accel' | 'sharp_turn' | 'speeding' | 'phone_use' | 'note';
  note?: string;
}

export interface DebugDriveRecording {
  id: string;
  startedAtMs: number;
  endedAtMs?: number;
  vehicleProfile: VehicleProfile;
  mountType?: 'mount' | 'cup_holder' | 'pocket' | 'passenger';
  gpsTrack: GpsSample[];
  imuSamples: ImuSample[];
  phoneSignals: PhoneSignalSample[];
  labels: DebugLabel[];
}

/**
 * Manages the full mobile trip lifecycle:
 * - IDLE -> SUSPECTED -> DRIVING -> ENDING -> IDLE via TripStateMachine
 * - Native 25 Hz IMU + phone context capture (with JS fallback)
 * - 30s crash-safe checkpointing & startup recovery
 * - Offline upload queue with exponential backoff
 * - Developer Debug Drive Recorder for field validation
 */
class DriveTripRecorder {
  private sm = new TripStateMachine();
  private userId = '';
  private circleId = '';
  private vehicleProfile: VehicleProfile = 'car';
  private analyticsEnabled = false;
  private isSamplingImu = false;
  private checkpointTimer: any = null;
  private drainTimer: any = null;
  private flushInProgress = false;
  private activeClientTripId: string | null = null;
  private appStateSub: any = null;

  // JS fallback sensor subscriptions if native module is unavailable
  private jsAccelSub: any = null;
  private jsGyroSub: any = null;
  private lastJsGyro = { x: 0, y: 0, z: 0 };

  // Debug recording state
  private debugRecording: DebugDriveRecording | null = null;

  public async configure(opts: {
    userId: string;
    circleId?: string;
    vehicleProfile?: VehicleProfile;
    analyticsEnabled: boolean;
  }): Promise<void> {
    this.userId = opts.userId;
    this.circleId = opts.circleId || '';
    this.vehicleProfile = opts.vehicleProfile || 'car';
    this.analyticsEnabled = opts.analyticsEnabled;

    if (!this.appStateSub) {
      this.appStateSub = AppState.addEventListener('change', (state) => {
        if (this.sm.shouldSampleImu()) {
          this.sm.onPhoneSignal({
            timestampMs: Date.now(),
            screenOn: state === 'active',
            unlocked: state === 'active',
          });
        }
      });
    }

    await this.recoverInterruptedTrip();
    this.flushUploadQueue().catch(() => {});
  }

  public getState(): TripLifecycleState {
    return this.sm.getState();
  }

  public async onGpsAndActivity(gps: GpsSample, activity: ActivityHint): Promise<void> {
    if (!this.analyticsEnabled || !this.userId) return;

    if (this.debugRecording) {
      this.debugRecording.gpsTrack.push(gps);
    }

    const prevState = this.sm.getState();
    const completed = this.sm.onGps(gps, activity);
    const nextState = this.sm.getState();

    if (prevState !== 'DRIVING' && nextState === 'DRIVING') {
      this.activeClientTripId = `trip_${this.userId}_${Date.now()}`;
      await this.startImuAndCheckpointing();
    }

    if (completed) {
      await this.stopImuAndCheckpointing();
      await this.handleCompletedTrip(completed);
    }
  }

  private async startImuAndCheckpointing(): Promise<void> {
    if (this.isSamplingImu) return;
    this.isSamplingImu = true;

    const caps = getTelematicsCapabilities();
    if (caps.nativeModuleAvailable) {
      await startNativeTelematics(25).catch(() => false);
      this.drainTimer = setInterval(() => {
        this.drainNative().catch(() => {});
      }, 2000);
    } else {
      // JS fallback (Expo Go / Web)
      try {
        const Sensors = require('expo-sensors');
        Sensors.Accelerometer.setUpdateInterval(40);
        Sensors.Gyroscope.setUpdateInterval(40);
        this.jsGyroSub = Sensors.Gyroscope.addListener((g: any) => {
          this.lastJsGyro = { x: g.x || 0, y: g.y || 0, z: g.z || 0 };
        });
        this.jsAccelSub = Sensors.Accelerometer.addListener((a: any) => {
          const sample: ImuSample = {
            timestampMs: Date.now(),
            ax: (a.x || 0) * 9.81,
            ay: (a.y || 0) * 9.81,
            az: (a.z || 0) * 9.81,
            gx: this.lastJsGyro.x,
            gy: this.lastJsGyro.y,
            gz: this.lastJsGyro.z,
          };
          this.sm.onImu(sample);
          if (this.debugRecording) this.debugRecording.imuSamples.push(sample);
        });
      } catch {
        // Sensors unavailable in headless env
      }
    }

    this.checkpointTimer = setInterval(() => {
      this.persistCheckpoint().catch(() => {});
    }, DRIVE_CONFIG.tripLifecycle.persistChunkIntervalS * 1000);
  }

  private async stopImuAndCheckpointing(): Promise<void> {
    this.isSamplingImu = false;
    if (this.drainTimer) {
      clearInterval(this.drainTimer);
      this.drainTimer = null;
    }
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
    await this.drainNative().catch(() => {});
    await stopNativeTelematics().catch(() => {});

    if (this.jsAccelSub) {
      this.jsAccelSub.remove();
      this.jsAccelSub = null;
    }
    if (this.jsGyroSub) {
      this.jsGyroSub.remove();
      this.jsGyroSub = null;
    }
    await AsyncStorage.removeItem(CHECKPOINT_KEY).catch(() => {});
  }

  private async drainNative(): Promise<void> {
    const batch = await drainNativeTelematicsBuffer();
    for (const s of batch.imuSamples) {
      this.sm.onImu(s);
      if (this.debugRecording) this.debugRecording.imuSamples.push(s);
    }
    for (const p of batch.phoneSignals) {
      this.sm.onPhoneSignal(p);
      if (this.debugRecording) this.debugRecording.phoneSignals.push(p);
    }
  }

  private async persistCheckpoint(): Promise<void> {
    const snap = this.sm.getSnapshot();
    if (!this.activeClientTripId || (snap.state !== 'DRIVING' && snap.state !== 'ENDING')) return;
    await AsyncStorage.setItem(
      CHECKPOINT_KEY,
      JSON.stringify({
        clientTripId: this.activeClientTripId,
        userId: this.userId,
        circleId: this.circleId,
        vehicleProfile: this.vehicleProfile,
        savedAtMs: Date.now(),
        snapshot: snap,
      })
    );
  }

  private async recoverInterruptedTrip(): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(CHECKPOINT_KEY);
      if (!raw) return;
      await AsyncStorage.removeItem(CHECKPOINT_KEY);
    } catch {
      // Ignore corrupt checkpoint
    }
  }

  private async handleCompletedTrip(buf: CompletedTripBuffer): Promise<void> {
    const clientTripId = this.activeClientTripId || `trip_${this.userId}_${buf.startedAtMs}`;
    this.activeClientTripId = null;

    if (buf.discarded) {
      console.log(`[DriveTripRecorder] Trip discarded (${buf.discardReason})`);
      return;
    }

    const phoneCtx = await getCurrentAudioRouteAndCallState().catch(() => ({
      onCall: false,
      audioRoute: 'unknown' as const,
      carConnected: false,
    }));

    // Run pure drive-core analysis locally for provisional events + +-5s evidence windows
    const analysis = analyzeTrip({
      gpsTrack: buf.gpsSamples,
      imuSamples: buf.imuSamples,
      phoneSignals: buf.phoneSignals,
      vehicleProfile: this.vehicleProfile,
      carPlayOrAndroidAuto: phoneCtx.carConnected,
    });

    const payload: TripUploadPayload = {
      clientTripId,
      userId: this.userId,
      circleId: this.circleId || null,
      startedAtMs: buf.startedAtMs,
      endedAtMs: buf.endedAtMs,
      vehicleProfile: this.vehicleProfile,
      mode: analysis.modeClassification.mode,
      role: analysis.modeClassification.role,
      roleConfidence: analysis.modeClassification.roleConfidence,
      carPlayOrAndroidAuto: phoneCtx.carConnected,
      gpsTrack: buf.gpsSamples,
      phoneSignals: buf.phoneSignals,
      candidateEvents: analysis.events,
      detectorVersion: DRIVE_CONFIG.detectorVersion,
    };

    await this.enqueueAndFlush(payload);
  }

  public async enqueueAndFlush(payload: TripUploadPayload): Promise<void> {
    const raw = await AsyncStorage.getItem(UPLOAD_QUEUE_KEY);
    const queue: QueuedTripUpload[] = raw ? JSON.parse(raw) : [];
    queue.push({ payload, attempts: 0, nextAttemptAtMs: Date.now() });
    await AsyncStorage.setItem(UPLOAD_QUEUE_KEY, JSON.stringify(queue));
    await this.flushUploadQueue();
  }

  public async flushUploadQueue(): Promise<number> {
    if (this.flushInProgress) return 0;
    this.flushInProgress = true;
    let uploaded = 0;

    try {
      const raw = await AsyncStorage.getItem(UPLOAD_QUEUE_KEY);
      if (!raw) return 0;
      const queue: QueuedTripUpload[] = JSON.parse(raw);
      if (!Array.isArray(queue) || queue.length === 0) return 0;

      const remaining: QueuedTripUpload[] = [];
      const now = Date.now();

      for (const item of queue) {
        if (item.nextAttemptAtMs > now) {
          remaining.push(item);
          continue;
        }
        try {
          const tripId = await driveService.uploadTripChunk(item.payload);
          if (tripId) {
            await driveService.completeTrip(tripId, item.payload.userId, item.payload.endedAtMs);
            uploaded++;
          } else {
            throw new Error('No tripId returned');
          }
        } catch {
          const attempts = item.attempts + 1;
          if (attempts <= 8) {
            const backoffMs = Math.min(3600_000, Math.pow(2, attempts) * 5000);
            remaining.push({
              payload: item.payload,
              attempts,
              nextAttemptAtMs: now + backoffMs,
            });
          }
        }
      }

      await AsyncStorage.setItem(UPLOAD_QUEUE_KEY, JSON.stringify(remaining));
    } finally {
      this.flushInProgress = false;
    }

    return uploaded;
  }

  // ── Debug Drive Recorder for field validation ────────────────────────────
  public startDebugRecording(mountType: DebugDriveRecording['mountType'] = 'mount'): string {
    const id = `rec_${Date.now()}`;
    this.debugRecording = {
      id,
      startedAtMs: Date.now(),
      vehicleProfile: this.vehicleProfile,
      mountType,
      gpsTrack: [],
      imuSamples: [],
      phoneSignals: [],
      labels: [],
    };
    this.startImuAndCheckpointing().catch(() => {});
    return id;
  }

  public addDebugLabel(label: DebugLabel['label'], note?: string): void {
    if (!this.debugRecording) return;
    this.debugRecording.labels.push({
      timestampMs: Date.now(),
      label,
      note,
    });
  }

  public async stopDebugRecording(): Promise<DebugDriveRecording | null> {
    if (!this.debugRecording) return null;
    await this.stopImuAndCheckpointing();
    this.debugRecording.endedAtMs = Date.now();
    const finished = this.debugRecording;
    this.debugRecording = null;

    const raw = await AsyncStorage.getItem(DEBUG_RECORDINGS_KEY);
    const list: DebugDriveRecording[] = raw ? JSON.parse(raw) : [];
    list.unshift(finished);
    await AsyncStorage.setItem(DEBUG_RECORDINGS_KEY, JSON.stringify(list.slice(0, 10)));
    return finished;
  }

  public async getSavedDebugRecordings(): Promise<DebugDriveRecording[]> {
    const raw = await AsyncStorage.getItem(DEBUG_RECORDINGS_KEY);
    return raw ? JSON.parse(raw) : [];
  }
}

export const driveTripRecorder = new DriveTripRecorder();

