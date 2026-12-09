# CareRing Drive System Audit

**Date:** 2026-12-09  
**Scope:** Mobile Drive UI (`DrivingTabScreen.tsx`, `MapTabView.tsx`), Location & Safety Engines (`AdaptiveLocationEngine.ts`, `ActivityDetectionEngine.ts`, `SafetyDetectionEngine.ts`, `SafetyService.ts`), WebSocket & REST clients (`WebSocketClient.ts`, `AuthService.ts`), Server routes (`circleRoutes.ts`), and Database schema (`database/schema.sql`).

---

## 1. Executive Summary

The Drive tab currently displays **98** for the weekly safety score, **0** for all five event categories, and **100 / "0 trips"** for every member on the circle leaderboard. Investigation of the codebase shows that **no `/api/seed` endpoint exists**; instead, the broken numbers are caused by **API response shape mismatches combined with optimistic hardcoded fallback defaults**, alongside **fundamental architectural flaws** in how trips, events, and scores are captured and computed.

---

## 2. How Events & Scores Are Produced Today

1. **Mobile Capture (`AdaptiveLocationEngine.ts` -> `ActivityDetectionEngine.ts` -> `SafetyDetectionEngine.ts`)**:
   - `AdaptiveLocationEngine` polls GPS via `expo-location` (`watchPositionAsync`) with intervals: `stationary` (4s, High accuracy), `walking` (2.5s, High), `moving` (1.5s, Highest).
   - `ActivityDetectionEngine` samples `expo-sensors` (Accelerometer/Gyroscope) on the JS thread at 1–15 Hz.
   - Each GPS fix is passed to `safetyDetectionEngine.feedGpsLocation(...)`, which runs 6 detectors (`AccelerationDetector`, `BrakingDetector`, `CorneringDetector`, `OverspeedDetector`, `DistractionDetector`, `CrashDetector`) using `SafetyConfig.ts` thresholds.
   - Confirmed events are sent individually to `POST /api/safety/events` via `SafetyService.ts` (with a 25-item AsyncStorage retry queue) and stored in `safety_events`.
   - Meanwhile, raw GPS pings are sent over WebSocket (`TELEMETRY_PING`) and persisted to `location_history`.

2. **Server Aggregation (`server/src/routes/circleRoutes.ts`)**:
   - `GET /api/circles/:circleId/members/:userId/driver-report` and `GET /api/circles/:circleId/driver-leaderboard` both call `computeMemberDriverReport(userId)` (lines 2867–3231).
   - `computeMemberDriverReport` queries `location_history` for the last 7 days and **re-runs naive GPS-only trip segmentation and event detection** (hardcoded `60 km/h` limit, `Δv/Δt` over 0.5–6s gaps), then **also** queries `safety_events` and merges them.
   - It computes `weeklyScore = clamp(50, 100, 100 - 5*hb - 3*ra - 4*hc - 4*sp - 10*di - 25*crash)` and returns:
     - `weeklyScore`, `totalTrips`, `totalDistanceKm`
     - `speeding: { count, events }`, `distracted: { count, events }`, `rapidAccel: { count, events }`, `hardBraking: { count, events }`, `harshCornering: { count, events }`
   - `driver-leaderboard` returns `{ leaderboard: [{ userId, fullName, weeklyScore, tripsCount, eventsCount, ... }] }`.

3. **Mobile Rendering (`DrivingTabScreen.tsx` & `MapTabView.tsx`)**:
   - `DrivingTabScreen.tsx` reads `activeReport?.safetyScore ?? activeReport?.score ?? 98`, `activeReport?.eventCounts || activeReport?.events || {}`, `entry.safetyScore ?? entry.score ?? 100`, and `entry.tripCount || 0`.

---

## 3. Root Causes & Bugs Found

### Bug 1: Client/Server DTO Property Mismatch -> Hardcoded `98`, `100`, and `0`
- **Where:** `mobile/src/screens/DrivingTabScreen.tsx:117,128,380,388` and `mobile/src/screens/MapTabView.tsx:219-229`.
- **Cause:** Server returns `weeklyScore`, `tripsCount`, and nested `{ speeding: { count }, ... }`. Mobile reads `safetyScore`/`score` (falling back to `98` or `100`), `tripCount` (falling back to `0`), and `eventCounts`/`events` (falling back to `{}` -> all `0`).
- **Impact:** Even when real events exist in Postgres, the Drive tab displays `98`, `0` events, and `100 / 0 trips` on the leaderboard.

### Bug 2: No Minimum Data Gate (100 Score With 0 km Driven)
- **Where:** `server/src/routes/circleRoutes.ts:3179-3186, 3285, 3301`.
- **Cause:** `weeklyScore` starts at `100` regardless of `totalDistanceKm` or `trips.length`, and errors in leaderboard computation also default to `weeklyScore: 100`.
- **Impact:** Users who have never driven (or have < 10 km) receive a `100` score instead of `"No score yet"` / `"—"`.

### Bug 3: Naive Server Trip Segmentation Breaks at Traffic Lights
- **Where:** `server/src/routes/circleRoutes.ts:3028-3072`.
- **Cause:** A trip is active only while `spd > 3.0` km/h. Any stop at a red light or traffic jam (`spd <= 3.0`) immediately terminates the trip if `distance >= 0.2 km`.
- **Impact:** Single drives are fragmented into many short segments; short walks/GPS drift >= 200 m become "trips"; there is no 3-minute / 1-km minimum trip filter or trailing-stop trimming.

### Bug 4: Inconsistent, Unnormalized Scoring Models
- **Where:** `server/src/routes/circleRoutes.ts:3047` vs `3179` vs `mobile/src/safety/SafetyConfig.ts:70-77`.
- **Cause:** Per-trip scores use `max(70, 100 - 5*sp - 3*hb)`, weekly score uses `max(50, 100 - 5*hb - 3*ra - 4*hc - 4*sp - 10*di - 25*crash)`, and neither normalizes by distance driven (10 km vs 500 km). Week boundaries use rolling `NOW() - INTERVAL '7 days'` rather than Monday-start weeks in the user's timezone.

### Bug 5: Hardcoded Speed Limit & No Map Matching
- **Where:** `server/src/routes/circleRoutes.ts:2994,3010` and `mobile/src/safety/SafetyConfig.ts:36`.
- **Cause:** Both mobile and server assume every road has a `60 km/h` speed limit. Highway driving at 80–100 km/h is falsely flagged as speeding.

### Bug 6: JS-Thread Sensor Sampling & No Orientation Alignment
- **Where:** `mobile/src/activity/ActivityDetectionEngine.ts` and `mobile/src/safety/`.
- **Cause:** `expo-sensors` runs on the JS thread, which is suspended or throttled in the background on iOS/Android. There is no native FIFO batching, no gravity/forward-axis orientation alignment (phone in pocket/cup-holder/mount produces wrong longitudinal/lateral axes), no pothole/speed-bump rejection, and no GPS-IMU sensor fusion.

### Bug 7: Excessive Idle Battery Drain
- **Where:** `mobile/src/services/AdaptiveLocationEngine.ts:122-126`.
- **Cause:** Even in `stationary` profile, `AdaptiveLocationEngine` keeps `Location.Accuracy.High` polling every `4000 ms` (`5 m`), preventing the device from entering low-power idle (< 1%/hr target).

### Bug 8: No Passenger / Mode / Co-Travel / Dispute Handling
- **Where:** Entire stack.
- **Cause:** No distinction between driver and passenger, no two-wheeler vs car profile, no public transit heuristic, no co-travel overlap check, no user `"I was a passenger"` or `"Not me / wrong"` dispute flow, and no privacy consent/visibility controls per circle.

### Bug 9: No Authoritative Reprocessing or Evidence Windows
- **Where:** `database/schema.sql`, `server/src/routes/circleRoutes.ts`.
- **Cause:** `safety_events` has no `trip_id`, no `detector_version`, no `status` (`confirmed | uncertain | disputed`), and no `+-5s` 10 Hz evidence window for server-side authoritative recomputation or threshold tuning.

