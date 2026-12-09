#!/usr/bin/env node
/**
 * CareRing Drive Replay & Threshold Sweep CLI
 * Replays recorded JSON drives (from Drive Recorder) through @carering/drive-core
 * and reports Precision / Recall / F1 per event type + threshold sweep (ROC).
 *
 * Usage:
 *   node tools/drive-replay/index.js <recording.json> [--profile=car|two_wheeler] [--sweep]
 */

const fs = require('fs');
const path = require('path');
const { analyzeTrip, DRIVE_CONFIG } = require('../../shared/drive-core/dist');

const LABEL_TO_EVENT = {
  hard_brake: 'hard_braking',
  rapid_accel: 'rapid_acceleration',
  sharp_turn: 'sharp_turn',
  speeding: 'speeding',
  phone_use: 'phone_use',
};

function evaluateRecording(rec, profileOverride, toleranceMs = 6000) {
  const profile = profileOverride || rec.vehicleProfile || 'car';
  const result = analyzeTrip({
    gpsTrack: rec.gpsTrack || [],
    imuSamples: rec.imuSamples || [],
    phoneSignals: rec.phoneSignals || [],
    speedLimits: rec.speedLimits || [],
    vehicleProfile: profile,
  });

  const confirmed = result.events.filter((e) => e.status === 'confirmed');
  const labels = (rec.labels || []).filter((l) => LABEL_TO_EVENT[l.label]);

  const metrics = {};
  for (const evType of Object.values(LABEL_TO_EVENT)) {
    const gt = labels.filter((l) => LABEL_TO_EVENT[l.label] === evType);
    const pred = confirmed.filter((e) => e.type === evType);

    let tp = 0;
    const matchedPred = new Set();
    for (const g of gt) {
      const idx = pred.findIndex(
        (p, i) =>
          !matchedPred.has(i) &&
          g.timestampMs >= p.startedAtMs - toleranceMs &&
          g.timestampMs <= p.endedAtMs + toleranceMs
      );
      if (idx !== -1) {
        tp++;
        matchedPred.add(idx);
      }
    }
    const fp = pred.length - tp;
    const fn = gt.length - tp;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    metrics[evType] = { tp, fp, fn, precision, recall, f1 };
  }

  return { profile, result, metrics };
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.log('Usage: node tools/drive-replay/index.js <recording.json> [--profile=car|two_wheeler] [--sweep]');
    process.exit(0);
  }

  const filePath = path.resolve(args[0]);
  const profileArg = args.find((a) => a.startsWith('--profile='));
  const profile = profileArg ? profileArg.split('=')[1] : undefined;
  const doSweep = args.includes('--sweep');

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const recordings = Array.isArray(raw) ? raw : [raw];

  console.log(`\n🚗 CareRing Drive Replay | detectorVersion=${DRIVE_CONFIG.detectorVersion} | files=${recordings.length}`);

  const agg = {};
  for (const evType of Object.values(LABEL_TO_EVENT)) {
    agg[evType] = { tp: 0, fp: 0, fn: 0 };
  }

  for (const rec of recordings) {
    const { profile: p, result, metrics } = evaluateRecording(rec, profile);
    console.log(
      `\nRecording ${rec.id || 'unnamed'} | profile=${p} | dist=${(result.distanceM / 1000).toFixed(2)}km | dur=${result.durationS}s | gpsCov=${result.dataQuality.gpsCoveragePct}%`
    );
    for (const [evType, m] of Object.entries(metrics)) {
      agg[evType].tp += m.tp;
      agg[evType].fp += m.fp;
      agg[evType].fn += m.fn;
      if (m.tp + m.fp + m.fn > 0) {
        console.log(
          `  ${evType.padEnd(20)} TP=${m.tp} FP=${m.fp} FN=${m.fn} | P=${(m.precision * 100).toFixed(1)}% R=${(m.recall * 100).toFixed(1)}% F1=${(m.f1 * 100).toFixed(1)}%`
        );
      }
    }
  }

  console.log('\n=== Aggregate Precision / Recall / F1 ===');
  for (const [evType, c] of Object.entries(agg)) {
    const p = c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 1;
    const r = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : 1;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
    console.log(
      `  ${evType.padEnd(20)} TP=${c.tp} FP=${c.fp} FN=${c.fn} | P=${(p * 100).toFixed(1)}% R=${(r * 100).toFixed(1)}% F1=${(f1 * 100).toFixed(1)}%`
    );
  }

  if (doSweep) {
    console.log('\n=== Threshold Sweep (Hard Braking mildMs2) ===');
    const orig = DRIVE_CONFIG.detectors.profiles.car.hardBraking.mildMs2;
    for (const thr of [-2.4, -2.7, -3.0, -3.3, -3.6, -4.0]) {
      DRIVE_CONFIG.detectors.profiles.car.hardBraking.mildMs2 = thr;
      let tp = 0, fp = 0, fn = 0;
      for (const rec of recordings) {
        const { metrics } = evaluateRecording(rec, 'car');
        tp += metrics.hard_braking.tp;
        fp += metrics.hard_braking.fp;
        fn += metrics.hard_braking.fn;
      }
      const p = tp + fp > 0 ? tp / (tp + fp) : 1;
      const r = tp + fn > 0 ? tp / (tp + fn) : 1;
      console.log(`  mildMs2=${thr.toFixed(1)} -> P=${(p * 100).toFixed(1)}% R=${(r * 100).toFixed(1)}% (TP=${tp} FP=${fp} FN=${fn})`);
    }
    DRIVE_CONFIG.detectors.profiles.car.hardBraking.mildMs2 = orig;
  }
}

main();

