import { DriveEventType, EventSeverity, VehicleProfile } from './types';

/**
 * Single versioned source of truth for all thresholds, weights, and lifecycle parameters.
 * Nothing should be hardcoded elsewhere.
 */
export const DRIVE_CONFIG = {
  detectorVersion: '2.0.0',
  scoreVersion: '2.0.0',

  tripLifecycle: {
    suspectedSpeedMs: 4.5, // ~16.2 km/h
    confirmedSpeedMs: 4.5,
    confirmedSustainedS: 20,
    confirmedDistanceM: 300,
    preRollBufferS: 60,
    endingSpeedMs: 1.5, // ~5.4 km/h
    endingStationaryS: 300, // 5 min
    endingWalkingStationaryS: 120, // 2 min when walking detected & !automotive
    minTripDistanceM: 1000, // 1 km
    minTripDurationS: 180, // 3 min
    persistChunkIntervalS: 30,
  },

  gpsCleaning: {
    maxHorizontalAccuracyM: 25,
    maxSpeedAccuracyMs: 6.0,
    maxImpliedSpeedMs: 70, // 252 km/h
    maxImpliedAccelMs2: 15,
    gpsGapThresholdS: 5,
  },

  signalProcessing: {
    gravityLpfAlpha: 0.1,
    gravityRealignDeg: 20,
    alignmentUnreliableWindowS: 3.0,
    minGpsAccelForAlignmentMs2: 0.8,
    resampleHz: 10,
    butterworthCutoffHz: 2.5,
    kalmanProcessNoise: 0.5,
    kalmanDefaultMeasNoise: 1.2,
    potholeMaxDurationMs: 300,
    potholeMinVerticalSpikeMs2: 6.0,
    evidenceWindowHalfS: 5,
  },

  detectors: {
    common: {
      minSustainedS: 0.7,
      mergeGapS: 3.0,
      cooldownS: 2.0,
      minConfidenceToScore: 0.6,
      minConfidenceToStore: 0.4,
      uncorroboratedConfidenceCap: 0.4,
    },
    profiles: {
      car: {
        rapidAccel: {
          mildMs2: 2.5,
          moderateMs2: 3.5,
          severeMs2: 4.5,
          minSpeedRiseKmh: 8,
        },
        hardBraking: {
          mildMs2: -3.0,
          moderateMs2: -4.0,
          severeMs2: -5.5,
          minSpeedBeforeKmh: 15,
          minSpeedDropKmh: 10,
          maxDropWindowS: 4,
        },
        sharpTurn: {
          mildMs2: 3.0,
          moderateMs2: 4.0,
          severeMs2: 5.0,
          minSpeedKmh: 15,
          minHeadingChangeDeg: 15,
          maxGyroGpsDisagreementRatio: 0.55,
        },
      },
      two_wheeler: {
        rapidAccel: {
          mildMs2: 2.8,
          moderateMs2: 3.8,
          severeMs2: 5.0,
          minSpeedRiseKmh: 8,
        },
        hardBraking: {
          mildMs2: -3.5,
          moderateMs2: -4.5,
          severeMs2: -6.0,
          minSpeedBeforeKmh: 15,
          minSpeedDropKmh: 10,
          maxDropWindowS: 4,
        },
        sharpTurn: {
          mildMs2: 3.2,
          moderateMs2: 4.2,
          severeMs2: 5.5,
          minSpeedKmh: 15,
          minHeadingChangeDeg: 15,
          maxGyroGpsDisagreementRatio: 0.6,
        },
      },
    } satisfies Record<
      VehicleProfile,
      {
        rapidAccel: {
          mildMs2: number;
          moderateMs2: number;
          severeMs2: number;
          minSpeedRiseKmh: number;
        };
        hardBraking: {
          mildMs2: number;
          moderateMs2: number;
          severeMs2: number;
          minSpeedBeforeKmh: number;
          minSpeedDropKmh: number;
          maxDropWindowS: number;
        };
        sharpTurn: {
          mildMs2: number;
          moderateMs2: number;
          severeMs2: number;
          minSpeedKmh: number;
          minHeadingChangeDeg: number;
          maxGyroGpsDisagreementRatio: number;
        };
      }
    >,
    speeding: {
      tolerancePct: 0.1,
      toleranceMinKmh: 6,
      moderateOverPct: 0.2,
      severeOverPct: 0.4,
      severeOverKmh: 30,
      minSustainedS: 20,
      maxDipS: 3,
      minDistanceM: 250,
      dopplerWindowS: 5,
      dopplerPercentile: 0.9,
      absoluteCapNoLimitKmh: 120,
      noLimitConfidence: 0.45,
    },
    phoneUse: {
      minSpeedKmh: 16,
      minSpeedSustainedS: 5,
      handlingRotationDeg: 35,
      handlingRotationWindowS: 2,
      handlingPostMotionS: 3,
      handlingGyroEnergyMin: 0.18, // rad/s RMS
      maxVehicleTurnGyroForHandling: 0.22,
      mergeGapS: 5,
      moderateDurationS: 10,
      severeDurationS: 30,
      mountedScreenConfidence: 0.45,
    },
  },

  modeAndRole: {
    publicTransitMaxLateralStdMs2: 0.45,
    publicTransitMinStopCycles: 3,
    coTravelMinOverlapRatio: 0.8,
    coTravelMinDistanceM: 1000,
    coTravelTimeToleranceS: 60,
    coTravelSpatialToleranceM: 150,
  },

  scoring: {
    severityWeights: {
      mild: 1,
      moderate: 3,
      severe: 6,
    } satisfies Record<EventSeverity, number>,
    typeFactors: {
      hard_braking: 1.0,
      sharp_turn: 0.8,
      rapid_acceleration: 0.6,
      phone_use: 1.5,
      speeding: 1.2,
    } satisfies Record<DriveEventType, number>,
    speedingDurationDivisorS: 60,
    speedingDurationMaxMultiplierBonus: 2,
    distancePriorKm: 20,
    scoreDecayK: 0.04,
    minWeeklyDistanceKm: 10,
  },

  retention: {
    evidenceDays: 30,
    tracksDays: 90,
  },
} as const;

export type DriveConfig = typeof DRIVE_CONFIG;

