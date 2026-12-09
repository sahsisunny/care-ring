# CareRing Drive Telematics Field Validation Protocol

This protocol defines how to collect labeled real-world driving recordings, replay them through `tools/drive-replay`, and tune `shared/drive-core/src/driveConfig.ts` to hit commercial-grade accuracy targets:

- **Hard braking, Rapid acceleration, Sharp turns:** Precision ≥ 90%, Recall ≥ 80%
- **Phone use (distraction):** Precision ≥ 85%
- **Speeding:** Accurate to map-matched road speed limit

---

## 1. Scripted Field-Test Route

Drive the same ~5–8 km safe loop (mix of residential streets, arterial roads with known speed limits, and at least 3 intersections/corners) under **two vehicle profiles** (`Car` and `Two-wheeler`) and **four phone placements**:
1. Dashboard/windshield **mount**
2. Center **cup holder**
3. Driver **pocket**
4. **Passenger** seat (to verify co-travel / passenger handling)

On each scripted run, perform and tap the **Developer Drive Recorder** label button immediately after each maneuver:
- **3 × Hard brakes** (from ≥ 30 km/h, dropping ≥ 15 km/h in ≤ 3 s)
- **3 × Rapid accelerations** (from stop or 15 km/h, rising ≥ 15 km/h briskly)
- **3 × Sharp turns** (≥ 25 km/h around a ≥ 45° corner)
- **1 × Speeding stretch** (sustained ≥ 25 s above `limit + max(10%, 6 km/h)`)
- **1 × Handheld phone pickup** (pick up phone from mount/cup holder for ≥ 8 s while moving ≥ 20 km/h)
- **Negative controls (must produce 0 false positives):**
  - Drive over 2–3 speed bumps / potholes
  - Wait at 2+ red lights (30–90 s each) without ending the trip
  - Walk ≥ 2 minutes after parking to verify trip termination and trailing-stop trimming

---

## 2. How to Record & Label

1. Open **Drive** tab → tap **Settings (gear)** → **Start Debug Recording**.
2. Tap the quick label button (`+ hard brake`, `+ rapid accel`, `+ sharp turn`, `+ speeding`, `+ phone use`) as each scripted maneuver occurs.
3. Tap **Stop & Save Recording** at the end of the loop.
4. Export the saved JSON recording (`@carering_debug_drive_recordings_v2`).

---

## 3. Replaying & Tuning Thresholds

Run the replay CLI on one or more exported JSON files:

```bash
node tools/drive-replay/index.js path/to/recording.json --profile=car --sweep
```

1. Inspect per-event-type **Precision, Recall, and F1**.
2. Use `--sweep` to review the ROC threshold sweep and adjust `DRIVE_CONFIG.detectors.profiles` in `shared/drive-core/src/driveConfig.ts`.
3. Bump `DRIVE_CONFIG.detectorVersion` (e.g. `2.0.1`), rebuild `shared/drive-core`, and run `npm test --prefix shared/drive-core` to verify all golden regression tests pass.
4. Trigger server reprocessing on historical trips if needed:
   ```bash
   curl -X POST http://localhost:4000/api/admin/drive/reprocess \
     -H "Content-Type: application/json" \
     -H "x-admin-key: $ADMIN_API_KEY" \
     -d '{"limit": 100}'
   ```

