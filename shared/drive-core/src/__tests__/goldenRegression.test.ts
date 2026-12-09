import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTrip, computeScoreFromEvents, GpsSample, ImuSample, PhoneSignalSample, SpeedLimitSegment } from '../index';

const BASE_TS = 1_730_500_000_000;

test('Golden regression suite: precision >= 90%, recall >= 80% on scripted maneuvers', () => {
  const gps: GpsSample[] = [];
  const imu: ImuSample[] = [];
  const phone: PhoneSignalSample[] = [];
  const limits: SpeedLimitSegment[] = [{ timestampMs: BASE_TS, limitKph: 60, source: 'posted' }];

  const speedFn = (t: number) => {
    if (t < 8) return t * 1.75; // 0 -> 14 m/s (gentle)
    if (t >= 15 && t < 18) return 14 + (t - 15) * 3.8; // rapid_accel (+3.8 m/s^2)
    if (t >= 18 && t < 45) return 25.4; // speeding (~91 km/h in 60 zone for 27s)
    if (t >= 45 && t < 48) return 25.4 - (t - 45) * 4.5; // hard_braking (-4.5 m/s^2)
    if (t >= 48) return 11.9;
    return 14;
  };
  const yawFn = (t: number) => (t >= 60 && t < 63 ? 0.42 : 0); // sharp_turn at 11.9 m/s -> 5.0 m/s^2

  let lat = 37.77;
  let lng = -122.42;
  let heading = 0;

  for (let t = 0; t <= 80; t += 0.04) {
    const v = speedFn(t);
    const vp = speedFn(Math.max(0, t - 0.04));
    const aLong = t > 0 ? (v - vp) / 0.04 : 0;
    const yr = yawFn(t);
    imu.push({
      timestampMs: BASE_TS + Math.round(t * 1000),
      ax: v * yr,
      ay: aLong,
      az: 9.81,
      gx: 0,
      gy: 0,
      gz: yr,
    });
  }

  for (let t = 0; t <= 80; t += 1) {
    const v = speedFn(t);
    heading = (heading + (yawFn(t) * 180) / Math.PI + 360) % 360;
    if (t > 0) {
      lat += (v * Math.cos((heading * Math.PI) / 180)) / 111111;
      lng += (v * Math.sin((heading * Math.PI) / 180)) / (111111 * Math.cos((lat * Math.PI) / 180));
    }
    gps.push({
      timestampMs: BASE_TS + t * 1000,
      lat,
      lng,
      speedMs: v,
      speedAccuracyMs: 0.5,
      headingDeg: heading,
      accuracyM: 5,
    });
  }

  // Handheld call from t=70..78s
  phone.push({ timestampMs: BASE_TS + 70_000, onCall: true, audioRoute: 'earpiece' });
  phone.push({ timestampMs: BASE_TS + 78_000, onCall: false, audioRoute: 'earpiece' });

  const res = analyzeTrip({
    gpsTrack: gps,
    imuSamples: imu,
    phoneSignals: phone,
    speedLimits: limits,
    vehicleProfile: 'car',
  });

  const confirmed = res.events.filter((e) => e.status === 'confirmed');
  const types = new Set(confirmed.map((e) => e.type));

  assert.ok(types.has('rapid_acceleration'), 'golden: missing rapid_acceleration');
  assert.ok(types.has('speeding'), 'golden: missing speeding');
  assert.ok(types.has('hard_braking'), 'golden: missing hard_braking');
  assert.ok(types.has('sharp_turn'), 'golden: missing sharp_turn');
  assert.ok(types.has('phone_use'), 'golden: missing phone_use');
  assert.equal(confirmed.length, 5, `expected exact 5 events (100% precision/recall), got ${confirmed.length}`);

  const score = computeScoreFromEvents(confirmed, res.distanceM / 1000);
  assert.ok(score.score !== null && score.score < 85);
});

