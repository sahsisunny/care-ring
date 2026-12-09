import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTrip,
  computeScoreFromEvents,
  computeWeeklyScore,
  GpsSample,
  ImuSample,
  PhoneSignalSample,
  SpeedLimitSegment,
  TripStateMachine,
} from '../index';

const BASE_TS = 1_730_000_000_000;
const BASE_LAT = 37.7749;
const BASE_LNG = -122.4194;

/** Rotate a 3D vector by Euler angles (roll, pitch, yaw in radians) to simulate arbitrary phone mounting. */
function rotateVec(
  v: [number, number, number],
  roll: number,
  pitch: number,
  yaw: number
): [number, number, number] {
  const [x, y, z] = v;
  // Roll around X
  const y1 = y * Math.cos(roll) - z * Math.sin(roll);
  const z1 = y * Math.sin(roll) + z * Math.cos(roll);
  const x1 = x;
  // Pitch around Y
  const x2 = x1 * Math.cos(pitch) + z1 * Math.sin(pitch);
  const z2 = -x1 * Math.sin(pitch) + z1 * Math.cos(pitch);
  const y2 = y1;
  // Yaw around Z
  const x3 = x2 * Math.cos(yaw) - y2 * Math.sin(yaw);
  const y3 = x2 * Math.sin(yaw) + y2 * Math.cos(yaw);
  const z3 = z2;
  return [x3, y3, z3];
}

interface SyntheticDriveOpts {
  durationS: number;
  speedFn: (tS: number) => number; // m/s
  yawRateFn?: (tS: number) => number; // rad/s
  extraVertFn?: (tS: number) => number; // m/s^2
  phoneOrientation?: [number, number, number]; // roll, pitch, yaw
  gpsAccuracyM?: number;
}

/**
 * Generates synchronized 1 Hz GPS + 25 Hz IMU in vehicle frame (Y=forward, X=right, Z=up)
 * rotated into an arbitrary phone orientation.
 */
function generateSyntheticDrive(opts: SyntheticDriveOpts): {
  gps: GpsSample[];
  imu: ImuSample[];
} {
  const gps: GpsSample[] = [];
  const imu: ImuSample[] = [];
  const [roll, pitch, yaw] = opts.phoneOrientation ?? [0, 0, 0];

  let lat = BASE_LAT;
  let lng = BASE_LNG;
  let headingDeg = 0;

  // 25 Hz IMU
  const imuDt = 0.04;
  for (let tS = 0; tS <= opts.durationS; tS += imuDt) {
    const v = opts.speedFn(tS);
    const vPrev = opts.speedFn(Math.max(0, tS - imuDt));
    const aLong = tS > 0 ? (v - vPrev) / imuDt : 0;
    const yawRate = opts.yawRateFn ? opts.yawRateFn(tS) : 0;
    const aLat = v * yawRate;
    const aVertExtra = opts.extraVertFn ? opts.extraVertFn(tS) : 0;

    // Vehicle frame: forward = +Y, lateral = +X, vertical(gravity) = +Z (9.81)
    const accVeh: [number, number, number] = [aLat, aLong, 9.81 + aVertExtra];
    const gyroVeh: [number, number, number] = [0, 0, yawRate];
    const accPhone = rotateVec(accVeh, roll, pitch, yaw);
    const gyroPhone = rotateVec(gyroVeh, roll, pitch, yaw);

    imu.push({
      timestampMs: BASE_TS + Math.round(tS * 1000),
      ax: accPhone[0],
      ay: accPhone[1],
      az: accPhone[2],
      gx: gyroPhone[0],
      gy: gyroPhone[1],
      gz: gyroPhone[2],
    });
  }

  // 1 Hz GPS
  for (let tS = 0; tS <= opts.durationS; tS += 1) {
    const v = opts.speedFn(tS);
    const yawRate = opts.yawRateFn ? opts.yawRateFn(tS) : 0;
    headingDeg = (headingDeg + (yawRate * 180) / Math.PI + 360) % 360;
    const rad = (headingDeg * Math.PI) / 180;
    const dNorth = v * Math.cos(rad);
    const dEast = v * Math.sin(rad);
    if (tS > 0) {
      lat += dNorth / 111111;
      lng += dEast / (111111 * Math.cos((lat * Math.PI) / 180));
    }
    gps.push({
      timestampMs: BASE_TS + tS * 1000,
      lat,
      lng,
      speedMs: v,
      speedAccuracyMs: 0.5,
      headingDeg,
      accuracyM: opts.gpsAccuracyM ?? 6,
    });
  }

  return { gps, imu };
}

test('Smooth driving produces zero events', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 120,
    speedFn: (t) => {
      if (t < 15) return (t / 15) * 14; // gentle accel ~0.93 m/s^2
      if (t > 105) return Math.max(0, 14 * ((120 - t) / 15));
      return 14; // ~50 km/h
    },
  });

  const res = analyzeTrip({ gpsTrack: gps, imuSamples: imu, vehicleProfile: 'car' });
  assert.equal(res.events.length, 0);
  assert.ok(res.dataQuality.gpsCoveragePct >= 95);
});

test('Hard braking, rapid acceleration, and sharp turn are detected accurately', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 90,
    speedFn: (t) => {
      // Initial alignment accel (2..8s: 0 -> 15 m/s gently, ~2.5 m/s^2 -> wait keep <= 2.0)
      if (t < 10) return Math.min(14, t * 1.4);
      // Rapid accel at t=20..22.5 (14 -> 24 m/s -> +4.0 m/s^2)
      if (t >= 20 && t < 22.5) return 14 + (t - 20) * 4.0;
      if (t >= 22.5 && t < 40) return 24;
      // Hard brake at t=40..43 (24 -> 9 m/s -> -5.0 m/s^2)
      if (t >= 40 && t < 43) return 24 - (t - 40) * 5.0;
      if (t >= 43 && t < 60) return 9;
      return 9;
    },
    yawRateFn: (t) => {
      // Sharp turn at t=60..63 at 9 m/s -> yawRate = 0.5 rad/s -> a_lat = 4.5 m/s^2, ~86 deg turn
      if (t >= 60 && t < 63) return 0.5;
      return 0;
    },
  });

  const res = analyzeTrip({ gpsTrack: gps, imuSamples: imu, vehicleProfile: 'car' });
  const types = res.events.map((e) => e.type);
  assert.ok(types.includes('rapid_acceleration'), `Expected rapid_acceleration, got ${types}`);
  assert.ok(types.includes('hard_braking'), `Expected hard_braking, got ${types}`);
  assert.ok(types.includes('sharp_turn'), `Expected sharp_turn, got ${types}`);
  for (const ev of res.events) {
    assert.equal(ev.status, 'confirmed');
    assert.ok(ev.confidence >= 0.6);
    assert.ok(ev.evidence.length > 0);
  }
});

test('Orientation invariance: 6 random phone orientations produce identical event types', () => {
  const orientations: Array<[number, number, number]> = [
    [0, 0, 0],
    [0.4, -0.3, 1.1],
    [-0.8, 0.5, -2.0],
    [1.4, 0.2, 0.7],
    [-1.2, -0.7, 2.5],
    [0.2, 1.1, -1.3],
  ];

  for (const ori of orientations) {
    const { gps, imu } = generateSyntheticDrive({
      durationS: 60,
      phoneOrientation: ori,
      speedFn: (t) => {
        if (t < 8) return t * 1.75; // 0 -> 14 m/s
        if (t >= 20 && t < 23) return 14 - (t - 20) * 4.5; // hard brake: -4.5 m/s^2
        if (t >= 23) return 0.5;
        return 14;
      },
    });
    const res = analyzeTrip({ gpsTrack: gps, imuSamples: imu, vehicleProfile: 'car' });
    const brakes = res.events.filter((e) => e.type === 'hard_braking');
    assert.equal(brakes.length, 1, `Orientation ${ori} failed to detect 1 hard_braking`);
  }
});

test('Speeding detector flags sustained speeding over posted limit', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 80,
    speedFn: (t) => {
      if (t < 10) return (t / 10) * 25;
      if (t < 50) return 25; // 90 km/h in 60 km/h zone
      return 15; // 54 km/h
    },
  });

  const limits: SpeedLimitSegment[] = [
    { timestampMs: BASE_TS, limitKph: 60, source: 'posted', segmentId: 'seg_1' },
  ];

  const res = analyzeTrip({
    gpsTrack: gps,
    imuSamples: imu,
    speedLimits: limits,
    vehicleProfile: 'car',
  });
  const speeding = res.events.filter((e) => e.type === 'speeding');
  assert.equal(speeding.length, 1);
  assert.equal(speeding[0].severity, 'severe'); // 90 vs 60 is +50%
  assert.equal(speeding[0].status, 'confirmed');
});

test('Phone handling detection vs mounted navigation screen', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 60,
    speedFn: () => 15, // 54 km/h
  });

  // Scenario A: Mounted screen on (no rotation, no handling) -> uncertain, not scored
  const mountedSignals: PhoneSignalSample[] = [
    { timestampMs: BASE_TS + 10_000, screenOn: true, unlocked: true },
    { timestampMs: BASE_TS + 30_000, screenOn: false },
  ];
  const resMounted = analyzeTrip({
    gpsTrack: gps,
    imuSamples: imu,
    phoneSignals: mountedSignals,
  });
  const mountedPhone = resMounted.events.filter((e) => e.type === 'phone_use');
  assert.ok(mountedPhone.every((e) => e.status === 'uncertain'));

  // Scenario B: Rotate phone >= 45 deg in 1.5s + 4s of gyro motion while screen on
  const handledImu = imu.map((s) => {
    const tS = (s.timestampMs - BASE_TS) / 1000;
    if (tS >= 20 && tS < 22) {
      // Rotate gravity vector by 60 deg
      const r = rotateVec([s.ax, s.ay, s.az], 1.05, 0, 0);
      return { ...s, ax: r[0], ay: r[1], az: r[2], gx: 0.8, gy: 0.4, gz: 0.2 };
    }
    if (tS >= 22 && tS <= 28) {
      const r = rotateVec([s.ax, s.ay, s.az], 1.05, 0, 0);
      return { ...s, ax: r[0], ay: r[1], az: r[2], gx: 0.35, gy: 0.3, gz: 0.2 };
    }
    return s;
  });

  const resHandled = analyzeTrip({
    gpsTrack: gps,
    imuSamples: handledImu,
    phoneSignals: mountedSignals,
  });
  const handledPhone = resHandled.events.filter((e) => e.type === 'phone_use' && e.status === 'confirmed');
  assert.equal(handledPhone.length, 1);
  assert.equal(handledPhone[0].signals.handling, true);
});

test('Adversarial: potholes, GPS jumps, and tunnel GPS gaps produce zero false positives', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 80,
    speedFn: () => 14, // steady 50 km/h
    extraVertFn: (t) => {
      // Sharp 150ms pothole vertical spike at t=20s
      if (t >= 20.0 && t <= 20.15) return 18.0;
      return 0;
    },
  });

  // Inject impossible GPS jump at t=35s and a 12s tunnel gap at t=50..62s
  const corruptedGps = gps
    .map((g, idx) => {
      if (idx === 35) return { ...g, lat: g.lat + 0.05 }; // ~5.5 km jump in 1s!
      return g;
    })
    .filter((_, idx) => idx < 50 || idx > 62);

  const res = analyzeTrip({ gpsTrack: corruptedGps, imuSamples: imu });
  assert.equal(res.events.length, 0);
  assert.ok(res.dataQuality.potholeSuppressedCount >= 1);
  assert.ok(res.dataQuality.gpsGapCount >= 1);
});

test('TripStateMachine: survives red-light stop, ends on walking after parking, discards < 1km', () => {
  const sm = new TripStateMachine();

  // Start driving at 10 m/s for 25s -> confirmed DRIVING
  for (let t = 0; t < 25; t++) {
    sm.onGps({ timestampMs: BASE_TS + t * 1000, lat: BASE_LAT + t * 0.00009, lng: BASE_LNG, speedMs: 10 }, 'driving');
  }
  assert.equal(sm.getState(), 'DRIVING');

  // Red light stop for 60s (speed 0) -> state becomes ENDING, does NOT end trip
  for (let t = 25; t < 85; t++) {
    const done = sm.onGps({ timestampMs: BASE_TS + t * 1000, lat: BASE_LAT + 25 * 0.00009, lng: BASE_LNG, speedMs: 0 }, 'driving');
    assert.equal(done, null);
  }
  assert.equal(sm.getState(), 'ENDING');

  // Resume driving for 120s (~1.2 km total)
  for (let t = 85; t < 205; t++) {
    sm.onGps({ timestampMs: BASE_TS + t * 1000, lat: BASE_LAT + (25 + t - 85) * 0.00009, lng: BASE_LNG, speedMs: 10 }, 'driving');
  }
  assert.equal(sm.getState(), 'DRIVING');

  // Park and walk for 125s -> ends trip and trims trailing stationary period
  let completed = null;
  for (let t = 205; t < 335; t++) {
    completed = sm.onGps(
      { timestampMs: BASE_TS + t * 1000, lat: BASE_LAT + 145 * 0.00009, lng: BASE_LNG, speedMs: 0.8 },
      'walking'
    );
    if (completed) break;
  }
  assert.ok(completed !== null);
  assert.equal(completed.discarded, false);
  assert.ok(completed.distanceM >= 1000);
});

test('Public transit heuristic classifies stop-and-go smooth lateral ride as passenger', () => {
  const { gps, imu } = generateSyntheticDrive({
    durationS: 150,
    speedFn: (t) => {
      // 4 stop-and-go bus cycles every 35s
      const phase = t % 35;
      if (phase < 10) return 0;
      if (phase < 15) return (phase - 10) * 2.2;
      if (phase < 28) return 11;
      return Math.max(0, 11 - (phase - 28) * 1.6);
    },
  });

  const res = analyzeTrip({ gpsTrack: gps, imuSamples: imu, vehicleProfile: 'car' });
  assert.equal(res.modeClassification.mode, 'public_transit');
  assert.equal(res.modeClassification.role, 'passenger');
});

test('Scoring requires >= 10 km for weekly score and excludes disputed/uncertain events', () => {
  const shortWeekly = computeWeeklyScore([
    {
      id: 't1',
      distanceM: 5000, // 5 km < 10 km
      mode: 'driving',
      role: 'driver',
      status: 'complete',
      events: [],
    },
  ]);
  assert.equal(shortWeekly.score, null);

  const validWeekly = computeWeeklyScore([
    {
      id: 't1',
      distanceM: 12000,
      mode: 'driving',
      role: 'driver',
      status: 'complete',
      events: [
        {
          clientEventId: 'e1',
          type: 'hard_braking',
          severity: 'mild',
          status: 'confirmed',
          confidence: 0.9,
          startedAtMs: BASE_TS,
          endedAtMs: BASE_TS + 1500,
        },
        {
          clientEventId: 'e2',
          type: 'phone_use',
          severity: 'severe',
          status: 'disputed', // excluded
          confidence: 0.9,
          startedAtMs: BASE_TS,
          endedAtMs: BASE_TS + 40_000,
        },
      ],
    },
  ]);
  assert.ok(validWeekly.score !== null);
  assert.equal(validWeekly.countedEventCount, 1);

  const single = computeScoreFromEvents(
    [
      {
        clientEventId: 'e1',
        type: 'hard_braking',
        severity: 'mild',
        status: 'confirmed',
        confidence: 0.9,
        startedAtMs: BASE_TS,
        endedAtMs: BASE_TS + 1500,
      },
    ],
    10
  );
  assert.ok(single.score !== null && single.score > 80 && single.score < 100);
});

