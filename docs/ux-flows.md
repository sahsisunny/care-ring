# CareRing Mobile App — Redesigned Navigation & UX Flows

## 1. Final Screen Map

```mermaid
flowchart TD
  Root["_layout.tsx (Auth & Theme Gate)"] --> Auth["AuthScreen (Onboarding Flow)"]
  Root --> Tabs["5-Tab Navigation Bar"]

  Tabs --> Map["Map (Home)"]
  Tabs --> Places["Places"]
  Tabs --> Drive["Drive"]
  Tabs --> Chat["Chat"]
  Tabs --> Circle["Circle & Profile"]

  Map --> MemberDetail["Member Detail Sheet (3-snap BottomSheet)"]
  Map --> SenderSOS["SenderSOSScreen (Hold 3s -> Full-screen SOS)"]
  Map --> ReceiverSOS["ReceiverSOSScreen (Incoming SOS Alert)"]
  MemberDetail --> Timeline["TimelineScreen (Day Scrubber + Replay)"]
  MemberDetail --> Chat
  Places --> PlaceWizard["3-Step Place Creator"]
  Drive --> TripDetail["Trip Detail -> Route Replay on Map"]
  Circle --> Features["FeaturesCatalogModal"]
```

---

## 2. Onboarding & Permission Priming Flow

```mermaid
flowchart LR
  S1["Intro Cards (<=3, Skippable)"] --> S2["Sign In (Google / Apple)"]
  S2 --> S3["Profile Setup (Name + Avatar)"]
  S3 --> S4["Create or Join Circle"]
  S4 --> P1["1. Location Always (Plain Reason)"]
  P1 --> P2["2. Motion & Activity (Plain Reason)"]
  P2 --> P3["3. Notifications (Plain Reason)"]
  P3 --> Home["Map (Home)"]
  P1 -. Denied .-> Settings["Fix in Settings / Continue"]
  P2 -. Denied .-> Settings
  P3 -. Denied .-> Settings
```

---

## 3. Accident-Proof Emergency SOS Flow

```mermaid
flowchart LR
  Hold["Press & Hold SOS (~3s)"] -->|Released early| Cancel["Cancelled safely"]
  Hold -->|3s reached| Sent["Alert sent to N members"]
  Sent --> FullSOS["Full-Screen Sender SOS"]
  FullSOS --> Siren["Toggle Loud Siren"]
  FullSOS --> Dial["Call Emergency (911)"]
  FullSOS --> Safe["I'm safe — end SOS"]
```

---

## 4. 3-Step Guided Place Creation Flow

```mermaid
flowchart LR
  Step1["Step 1: Pick Location (Search or Current)"] --> Step2["Step 2: Set Alert Radius (100m - 2km)"]
  Step2 --> Step3["Step 3: Name & Arrival/Departure Toggles"]
  Step3 --> Saved["Saved to Places List"]
```

