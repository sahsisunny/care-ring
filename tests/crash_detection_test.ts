/**
 * Comprehensive Verification Test Suite for Multi-Sensor Crash Detection System
 * Tests true collisions, phone-drop rejection, pothole cancellation, cooldowns, toggles, and NaN safety.
 */

import { CrashDetector } from '../mobile/src/safety/CrashDetector';
import { SafetyConfig } from '../mobile/src/safety/SafetyConfig';
import { SafetyDetectionEngine } from '../mobile/src/safety/SafetyDetectionEngine';
import { SafetyEventScorer } from '../mobile/src/safety/SafetyEventScorer';
import { SafetyEvent } from '../mobile/src/safety/types';

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, detail: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ [PASS] ${name}: ${detail}`);
  } else {
    failed++;
    console.error(`  ❌ [FAIL] ${name}: ${detail}`);
  }
}

function runCrashTests() {
  console.log('\n================================================================================');
  console.log('🚨 MULTI-SENSOR CRASH DETECTION TEST SUITE');
  console.log('================================================================================\n');

  const engine = SafetyDetectionEngine.getInstance();

  // Test 1: Severe Highway Collision (4.8G impact + gyro shock + 65 -> 0 km/h)
  {
    engine.reset();
    engine.setEnabled(true);
    engine.setCrashDetectionEnabled(true);
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 1_000_000;
    engine.feedGpsLocation({ latitude: 12.9716, longitude: 77.5946, speed: 65, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.9718, longitude: 77.5946, speed: 62, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 300;
    engine.feedMotion({ x: 3.1, y: -3.5, z: 1.2, magnitude: 4.8, gyroX: 2.5, gyroY: 1.2, gyroZ: 3.1, timestamp: t });
    t += 1200;
    engine.feedGpsLocation({ latitude: 12.9719, longitude: 77.5946, speed: 0, accuracy: 6, timestamp: t }, 'DRIVING', 0.95);
    unsub();

    const crash = events.find((e) => e.type === 'CRASH_DETECTED');
    assert(
      Boolean(crash && crash.severity === 'CRITICAL' && crash.confidence >= 0.85 && crash.metadata?.peakImpactG === 4.8),
      'Test 1 — Severe Highway Collision (4.8G + 65->0 km/h)',
      crash ? `Detected CRASH_DETECTED (${crash.metadata?.peakImpactG}G, conf=${crash.confidence})` : 'Missed real crash'
    );
  }

  // Test 2: Moderate Urban Collision (3.6G impact + 45 -> 4 km/h standstill)
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 2_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 45, accuracy: 8, timestamp: t }, 'DRIVING', 0.9);
    t += 500;
    engine.feedMotion({ x: 2.0, y: -2.8, z: 1.0, magnitude: 3.6, timestamp: t });
    t += 1500;
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 4, accuracy: 8, timestamp: t }, 'DRIVING', 0.9);
    unsub();

    const crash = events.find((e) => e.type === 'CRASH_DETECTED');
    assert(
      Boolean(crash && crash.severity === 'CRITICAL'),
      'Test 2 — Moderate Urban Collision (3.6G + 45->4 km/h)',
      crash ? `Detected CRASH_DETECTED (${crash.metadata?.peakImpactG}G)` : 'Missed urban collision'
    );
  }

  // Test 3: Phone Drop at Home (5.5G spike while STATIONARY at 0 km/h) -> MUST REJECT
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 3_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'STATIONARY', 0.98);
    t += 200;
    engine.feedMotion({ x: 3.0, y: 4.0, z: 2.3, magnitude: 5.5, timestamp: t });
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'STATIONARY', 0.98);
    unsub();

    assert(
      !events.some((e) => e.type === 'CRASH_DETECTED'),
      'Test 3 — Stationary Phone Drop False-Positive Guard (5.5G at 0 km/h)',
      'Correctly rejected phone drop while stationary'
    );
  }

  // Test 4: Phone Drop While Walking (4.8G spike while WALKING at 5 km/h) -> MUST REJECT
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 4_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 5, accuracy: 5, timestamp: t }, 'WALKING', 0.92);
    t += 300;
    engine.feedMotion({ x: 2.5, y: 3.5, z: 2.1, magnitude: 4.8, timestamp: t });
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.97002, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'STATIONARY', 0.92);
    unsub();

    assert(
      !events.some((e) => e.type === 'CRASH_DETECTED'),
      'Test 4 — Walking Phone Drop False-Positive Guard (4.8G at 5 km/h)',
      'Correctly rejected phone drop while walking'
    );
  }

  // Test 5: Pothole / Speed Bump in Moving Car (3.9G spike, car keeps driving at 48 km/h for 5s)
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 5_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 50, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 500;
    engine.feedMotion({ x: 0.5, y: 0.6, z: 3.8, magnitude: 3.9, timestamp: t });
    for (let i = 1; i <= 5; i++) {
      t += 1000;
      engine.feedGpsLocation({ latitude: 12.97 + i * 0.0001, longitude: 77.59, speed: 48, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    }
    unsub();

    assert(
      !events.some((e) => e.type === 'CRASH_DETECTED'),
      'Test 5 — Pothole / Continuous Driving Cancellation Guard',
      'Correctly cancelled impact when vehicle continued driving normally'
    );
  }

  // Test 6: Normal Hard Braking Without High-G Impact (1.4G peak) -> No Crash
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 6_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 65, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 1000;
    engine.feedMotion({ x: 0.1, y: -0.9, z: 1.0, magnitude: 1.4, timestamp: t });
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 35, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.9702, longitude: 77.59, speed: 5, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    unsub();

    assert(
      !events.some((e) => e.type === 'CRASH_DETECTED') && events.some((e) => e.type === 'HARD_BRAKING'),
      'Test 6 — Normal Hard Braking vs Crash Separation',
      'Triggered HARD_BRAKING without false CRASH_DETECTED'
    );
  }

  // Test 7: 2-Minute Crash Cooldown Deduplication
  {
    engine.reset();
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 7_000_000;
    // Crash 1
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 55, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 500;
    engine.feedMotion({ x: 3.0, y: -3.0, z: 1.0, magnitude: 4.35, timestamp: t });
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);

    // Duplicate Crash 2 within 30s -> should be suppressed
    t += 20000;
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 40, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 500;
    engine.feedMotion({ x: 3.0, y: -3.0, z: 1.0, magnitude: 4.5, timestamp: t });
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);

    unsub();
    const crashCount = events.filter((e) => e.type === 'CRASH_DETECTED').length;
    assert(
      crashCount === 1,
      'Test 7 — Crash Cooldown Deduplication (120s)',
      `Expected 1 crash event within cooldown window, got ${crashCount}`
    );
  }

  // Test 8: Crash Detection Toggle Guard
  {
    engine.reset();
    engine.setCrashDetectionEnabled(false);
    const events: SafetyEvent[] = [];
    const unsub = engine.subscribeEvents((e) => events.push(e));

    let t = 8_000_000;
    engine.feedGpsLocation({ latitude: 12.97, longitude: 77.59, speed: 60, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    t += 500;
    engine.feedMotion({ x: 4.0, y: -4.0, z: 1.0, magnitude: 5.7, timestamp: t });
    t += 1000;
    engine.feedGpsLocation({ latitude: 12.9701, longitude: 77.59, speed: 0, accuracy: 5, timestamp: t }, 'DRIVING', 0.95);
    unsub();
    engine.setCrashDetectionEnabled(true);

    assert(
      !events.some((e) => e.type === 'CRASH_DETECTED'),
      'Test 8 — Crash Detection User Toggle Guard',
      'Suppressed crash detection when disabled by user'
    );
  }

  // Test 9: Malformed / NaN Sensor Inputs
  {
    const detector = new CrashDetector();
    detector.feedMotion({ x: NaN, y: NaN, z: NaN, magnitude: NaN, timestamp: NaN });
    const res = detector.evaluate(
      { latitude: 12.97, longitude: 77.59, speed: NaN, accuracy: NaN, timestamp: NaN },
      null,
      true,
      'DRIVING'
    );
    assert(
      !res.detected && Number.isFinite(detector.getPeakImpactG()),
      'Test 9 — Malformed / NaN Sensor Input Guard',
      'Safely ignored NaN motion and GPS inputs without throwing or poisoning state'
    );
  }

  // Test 10: SafetyEventScorer Crash Penalty
  {
    const summary = SafetyEventScorer.buildSummary([
      {
        id: 'evt_crash_1',
        type: 'CRASH_DETECTED',
        severity: 'CRITICAL',
        confidence: 0.95,
        timestamp: Date.now(),
        duration: 2,
        evidence: ['4.8G impact'],
        sourceSignals: ['ACCELEROMETER', 'GPS'],
      },
    ]);
    assert(
      summary.eventsCount.CRASH_DETECTED === 1 &&
        summary.safetyScore === SafetyConfig.BASE_SCORE - SafetyConfig.PENALTY_CRASH,
      'Test 10 — SafetyEventScorer Crash Penalty',
      `Score=${summary.safetyScore}, CrashCount=${summary.eventsCount.CRASH_DETECTED}`
    );
  }

  console.log('\n================================================================================');
  console.log(`📊 CRASH DETECTION TEST RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('================================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runCrashTests();

