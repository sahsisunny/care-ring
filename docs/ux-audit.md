# CareRing Mobile App — UX & Architecture Audit

## 1. Current Screens & Navigation Structure

### Route & Tab Architecture
- **Root (`mobile/app/_layout.tsx`)**: Initializes `ServerConfigService`, `AuthService`, `ThemeProvider`, and `AnimatedSplashScreen`, then routes to `/(auth)` or `/(protected)/(tabs)`.
- **Auth (`mobile/app/(auth)/index.tsx` -> `AuthScreen.tsx`)**: Single 1,643-line screen handling Google/Apple OAuth, account merge prompts, and profile setup. Lacks dedicated intro/onboarding cards, circle creation/join during onboarding, and step-by-step permission priming.
- **Protected Tabs (`mobile/app/(protected)/(tabs)/_layout.tsx`)**:
  - Uses Expo Router `<Tabs>` with a custom `UnifiedTabBar` (`Location`, `Driving`, `Safety`, `Settings`), while `driving`, `safety`, and `settings` routes have `href: null` and are rendered conditionally inside `MapScreen.tsx` (4,864 lines).
  - **Missing top-level destinations**: **Places** and **Chat** are not top-level tabs; they are hidden behind floating buttons, header icons, or nested inside `SafetyTabScreen`.

### Current Screens
| Screen | Lines | Responsibility |
|---|---|---|
| `MapScreen.tsx` | 4,864 | Map, WebSocket, LocationEngine, MarkerInterpolator, plus 20+ modals and tab switching |
| `SettingsTabScreen.tsx` | 4,652 | Profile, Circle settings, Notifications, Distance, Offline Cache, Theme, Server, Permissions, Debug, Legal, Features |
| `AuthScreen.tsx` | 1,643 | Sign-in, account merge, profile setup |
| `DrivingTabScreen.tsx` | 1,454 | Weekly score, leaderboard, safety events, trip list |
| `SafetyTabScreen.tsx` | 866 | SOS trigger, siren test, crash detection toggle, saved places list |
| `FeaturesCatalogModal.tsx` | 846 | Feature catalog modal |

### Current Modals (24 files in `mobile/src/components/modals/`)
`AlertsInboxModal`, `AppUpdateModal`, `CheckInModal`, `CircleSettingsModal`, `CrashCountdownModal`, `CreateBubbleModal`, `CreateCircleModal`, `DirectChatModal`, `DriverSafetyEventModal`, `EmergencySOSModal`, `GhostModeExplainerModal`, `GroupChatModal`, `InviteMemberModal`, `JoinCircleModal`, `ManageCirclesModal`, `MapStylePickerModal`, `MemberTimelineModal`, `PermissionsModal`, `ProfilePhotoModal`, `SafetyDebugModal`, `SavePlaceModal`, `ServerConfigModal`, `SetNicknameModal`, `SpeedingModal`, `WeeklyDriveReportModal`.

---

## 2. Current User Flows & Friction Points

1. **Onboarding & Permissions**:
   - New users land directly on sign-in with no brief value/privacy intro.
   - After sign-in, users are dropped onto the map without guided circle creation/joining or plain-language permission priming (Location Always, Motion/Activity, Notifications).
2. **Map & Member Inspection**:
   - `BottomDraggableSheet.tsx` (4,799 lines) combines member list, member detail, check-in, and quick actions in one massive component.
   - Top header (`TopFloatingHeader.tsx`), `FloatingMapActionsRow.tsx`, `DynamicMemberRadar.tsx`, and `BottomDraggableSheet` compete for screen space.
3. **Places (Geofencing)**:
   - Buried inside `SafetyTabScreen` and `SavePlaceModal` (1,603 lines), using technical terms like "Geofenced Places".
4. **Chat & Check-ins**:
   - Fragmented across `GroupChatModal`, `DirectChatModal`, and `CheckInModal` with no unified Inbox tab.
5. **Driving & Timeline**:
   - Trip history and movement timeline are split between `DrivingTabScreen`, `WeeklyDriveReportModal`, and `MemberTimelineModal` (2,151 lines).
6. **Emergency SOS**:
   - Triggered via a button/modal (`EmergencySOSModal.tsx`, 1,278 lines) rather than a persistent, accident-proof press-and-hold control on the Map with a dedicated full-screen SOS & Receiver Alert view.

---

## 3. Core UX & Engineering Problems Identified

- **Modal Overload**: 24+ modals create disorienting context switches, back-button edge cases, and duplicated headers/close buttons.
- **Hidden Features**: Chat, Places, Timeline, and Ghost Mode are difficult for parents or grandparents to discover.
- **Inconsistent Design Tokens & Icons**: Mixes `Ionicons`, `Feather`, `MaterialIcons`, `FontAwesome5`, and emoji strings (`🪫`, `🚗`, `👨‍👩‍👧‍👦`) as UI icons; inconsistent radii, shadows, and spacing.
- **Technical Jargon**: Copy exposes terms like *"telemetry"*, *"geofence"*, *"spatiotemporal"*, and *"PostGIS"* to end users.
- **Small Tap Targets & Font Scaling**: Many pills/buttons are below `48dp` height, and fixed container heights risk clipping at 200% OS font scaling.
- **Missing Standard States**: Several views lack unified empty states, loading skeletons, offline banners, and error + retry states.
- **Accessibility & Simplicity**: No "Simple Mode" for elderly or less tech-savvy family members, no Reduce Motion preference handling, and inconsistent `accessibilityRole` / `accessibilityLabel` coverage.
- **Hardcoded Strings**: UI copy is inline across components rather than centralized in an i18n-ready translation layer.

