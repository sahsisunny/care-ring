/**
 * Core types for @carering/drive-core (Pure TypeScript, zero platform imports).
 */

export type VehicleProfile = 'car' | 'two_wheeler';

export type TripLifecycleState = 'IDLE' | 'SUSPECTED' | 'DRIVING' | 'ENDING';

export type TripStatus =
  | 'recording'
  | 'processing'
  | 'complete'
  | 'discarded'
  | 'needs_confirmation';

export type TripMode = 'driving' | 'two_wheeler' | 'cycling' | 'public_transit' | 'walking' | 'unknown';

export type TripRole = 'driver' | 'passenger' | 'unknown';

export type DriveEventType =
  | 'rapid_acceleration'
  | 'hard_braking'
  | 'sharp_turn'
  | 'speeding'
  | 'phone_use';

export type EventSeverity = 'mild' | 'moderate' | 'severe';

export type EventStatus = 'confirmed' | 'uncertain' | 'disputed';

export type SpeedLimitSource = 'posted' | 'inferred' | 'none';

export type AudioRoute =
  | 'bluetooth'
  | 'wired'
  | 'car_audio'
  | 'speaker'
  | 'earpiece'
  | 'unknown';

export type ActivityHint = 'stationary' | 'walking' | 'running' | 'cycling' | 'driving' | 'unknown';

export interface GpsSample {
  timestampMs: number;
  lat: number;
  lng: number;
  /** Doppler speed in m/s (>= 0). Primary speed source. */
  speedMs: number;
  /** Speed accuracy in m/s (if available). */
  speedAccuracyMs?: number | null;
  /** Heading in degrees [0, 360). */
  headingDeg?: number | null;
  /** Horizontal accuracy in meters. */
  accuracyM?: number | null;
  /** Altitude in meters. */
  altitudeM?: number | null;
}

export interface ImuSample {
  /** Monotonic timestamp aligned to GPS epoch (ms). */
  timestampMs: number;
  /** Raw accelerometer in m/s^2 (includes gravity). */
  ax: number;
  ay: number;
  az: number;
  /** Gyroscope angular velocity in rad/s. */
  gx: number;
  gy: number;
  gz: number;
}

export interface PhoneSignalSample {
  timestampMs: number;
  screenOn?: boolean;
  unlocked?: boolean;
  onCall?: boolean;
  audioRoute?: AudioRoute;
  /** True when CarPlay or Android Auto is connected. */
  carConnected?: boolean;
}

export interface ActivitySample {
  timestampMs: number;
  activity: ActivityHint;
  confidence?: number;
}

export interface ProcessedSample10Hz {
  timestampMs: number;
  lat: number;
  lng: number;
  speedMs: number;
  speedKmh: number;
  headingDeg: number;
  /** Smoothed longitudinal acceleration along vehicle forward axis (m/s^2). */
  aLong: number;
  /** Smoothed lateral acceleration along vehicle left/right axis (m/s^2). */
  aLat: number;
  /** Vertical dynamic acceleration (m/s^2, gravity removed). */
  aVert: number;
  /** Gyroscope yaw rate about vertical axis (rad/s). */
  yawRateRad: number;
  /** Longitudinal jerk d(aLong)/dt (m/s^3). */
  jerk: number;
  /** True if this sample is inside or adjacent to a GPS gap > 5s. */
  gpsGap: boolean;
  /** True if phone orientation alignment is valid. */
  alignmentValid: boolean;
  /** Horizontal GPS accuracy in meters. */
  accuracyM: number;
}

export interface EvidencePoint {
  timestampMs: number;
  speedKmh: number;
  aLong: number;
  aLat: number;
  headingDeg: number;
  screenOn?: boolean;
  onCall?: boolean;
  audioRoute?: AudioRoute;
}

export interface SpeedLimitSegment {
  /** Start timestamp of sample or segment index */
  timestampMs: number;
  limitKph: number | null;
  source: SpeedLimitSource;
  segmentId?: string;
}

export interface DetectedEvent {
  clientEventId: string;
  type: DriveEventType;
  severity: EventSeverity;
  status: EventStatus;
  startedAtMs: number;
  endedAtMs: number;
  peakValue: number;
  meanValue: number;
  speedStartKmh: number;
  speedEndKmh: number;
  lat: number;
  lng: number;
  roadSpeedLimitKmh?: number | null;
  limitSource?: SpeedLimitSource;
  confidence: number;
  signals: Record<string, unknown>;
  evidence: EvidencePoint[];
  detectorVersion: string;
}

export interface DataQualityMetrics {
  gpsCoveragePct: number;
  avgAccuracyM: number;
  imuCoveragePct: number;
  alignmentQuality: number;
  gpsGapCount: number;
  potholeSuppressedCount: number;
}

export interface ModeClassification {
  mode: TripMode;
  role: TripRole;
  roleConfidence: number;
  reason: string;
}

export interface TripAnalysisResult {
  samples10Hz: ProcessedSample10Hz[];
  events: DetectedEvent[];
  discardedLowConfidenceCount: number;
  dataQuality: DataQualityMetrics;
  distanceM: number;
  durationS: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  modeClassification: ModeClassification;
  detectorVersion: string;
}

export interface EventPenaltyContribution {
  clientEventId: string;
  type: DriveEventType;
  severity: EventSeverity;
  weight: number;
  durationS: number;
}

export interface ScoreBreakdown {
  score: number | null;
  penaltyPer100Km: number;
  totalPenaltyWeight: number;
  totalDistanceKm: number;
  countedEventCount: number;
  scoreVersion: string;
  contributions: EventPenaltyContribution[];
}

export interface TripUploadPayload {
  clientTripId: string;
  userId: string;
  circleId?: string | null;
  startedAtMs: number;
  endedAtMs: number;
  vehicleProfile: VehicleProfile;
  mode?: TripMode;
  role?: TripRole;
  roleConfidence?: number;
  carBluetoothConnected?: boolean;
  carPlayOrAndroidAuto?: boolean;
  gpsTrack: GpsSample[];
  phoneSignals: PhoneSignalSample[];
  candidateEvents: DetectedEvent[];
  /** +-5s 10Hz evidence windows keyed by clientEventId or embedded in candidateEvents */
  imuSummaryHz?: number;
  imuSamples?: ImuSample[];
  detectorVersion: string;
}

