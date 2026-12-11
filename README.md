# LeafPulse OBD

**Tesla-grade cockpit ergonomics, LeafSpy-deep CAN diagnostics, active body & window studio controls, 24/7 aggressive BLE continuity, and an autonomous offline AI engineer — purpose-built for every Nissan Leaf (2011–2025 ZE0 / AZE0 / ZE1 — 24, 30, 40 & 62 kWh).**

LeafPulse OBD turns an inexpensive OBD-II adapter into a high-precision diagnostic studio and daily driving co-pilot. Engineered specifically around the Leaf's dual-bus CAN architecture (`CAR-CAN` & `EV-CAN`), LBC cell telemetry, Body Control Module (`BCM 0x745`), and real-world cold/highway electrochemistry, it replaces fragile dashboards and surface-level gauges with verified hardware truth.

---

## Download & Install (Free — Zero Store Fees)

### 1. Android Native App (Direct APK — Recommended)
Get the full native experience with unrestricted Bluetooth, 24/7 background foreground continuity, hardware O-Haptics, and native file sharing:
- **Direct 1-Tap Latest APK:** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest/download/LeafPulse-latest-android.apk
- **Releases & Build Notes:** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest
- **3 Native Transports Included:** High-priority **BLE 4.0+** (`CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`, `TCP_NODELAY`).

### 2. Instant Web App / PWA (Chrome on Android / Desktop)
- **Live Web App:** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/
- Tap **Install** in the top bar (or Chrome menu → *Add to Home screen*) for full offline caching.

### 3. iPhone / iOS Native App (Capacitor Xcode Project Included)
An iOS Capacitor workspace is ready in `ios/` with Bluetooth LE & CoreLocation permissions configured:
```bash
npm install
npm run cap:ios
npx cap open ios
```
Sign with a free Apple ID in Xcode to deploy directly to your own iPhone ($0), or archive for App Store distribution.

---

## What Makes LeafPulse OBD Different

### 1. Tesla-Style Interactive Vehicle Control Studio & Precision Power Windows
Located at the top of **Tools** (`js/vehicle-controls.js`), LeafPulse includes an animated **Top-Down & 3/4 Vehicle Control Studio** tailored dynamically to your detected Leaf generation (`ZE0`, `AZE0`, `ZE1 40/62 kWh`):
- **Tap-to-Actuate Body Hotspots:** Interactive animated controls for **Door Locks** (Lock All / Driver Unlock / Unlock All), **Headlights** (`OFF → LOW → HIGH`), **Hazards**, and **Horn Pulse** directly over the UDS Body Control Module (`0x745` / `0x765`).
- **Calibrated Precision Power Windows (`0–100%`):** Select **All**, **FL**, **FR**, **RL**, or **RR** zones and scrub the continuous slider, nudge `±10%`, or hit instant presets (`0% Closed`, `15% Vent`, `50% Half`, `100% Open`) backed by timed UDS IO-Control bursts and an instant emergency **Stop All Tests** abort lever (`30 09 00`).
- **Real Safety & Gateway Interlocks:** Enforces a strict **Park (`0.0 mph`)** hardware interlock before transmitting live CAN writes, restores the LBC `79B/7BB` bus filter automatically after every command, flags 2018+ ZE1 Central Gateway (`CGW`) restrictions transparently, and allows full **Interactive Offline Preview** when disconnected.

### 2. Aggressive Strike-Force BLE Continuity, Anti-Freeze Wake & Odometer Trip Memory
Designed from the ground up so short stops and background Android pauses never lose your trip:
- **Strike-Force Onboarding Reconnect (`js/ble-watchdog.js`):** Features a three-phase escalation watchdog — a **48-second Strike Burst** (~1.05s retry cadence with alternating low-latency LE scan cache priming to flush stale Android GATT caches fast when you hop in the car), transitioning to **3.5s Cruise Watch** and **11s Passive Sentry**, with a single-flight lock to prevent socket collisions.
- **24/7 Native Background Continuity (`LeafKeepAliveService.java`):** Dedicated Android foreground service (`connectedDevice | location`) holding a `PARTIAL_WAKE_LOCK` plus **Battery Optimization Exemption** prompts so the OS never freezes polling when your screen locks or you switch to navigation.
- **Anti-Freeze Resume & Zombie-Socket Recovery (`js/ui.js`):** Unified `visibilitychange`, `pageshow`, and native resume hooks immediately test stale ELM327 sockets with a live `AT` ping, clear hung bus locks, refresh the service notification, and re-synchronize telemetry within milliseconds.
- **Odometer-Based Trip Memory (`js/trip-memory.js`):** Anchors `0x5C5` hardware odometer km, SOC, remaining kWh, elevation, and GPS coordinates to persistent storage. If Bluetooth drops or Android sleeps mid-drive, reconnecting reconciles the missing `deltaKm`, calculates physically clamped kWh consumption, guards against mid-gap charging sessions (`SOC jump` / `QC` / `L1-L2` count increments) and impossible speed spikes, and heals your active trip automatically.
- **Zero-GPS-Drain Sensor Auto-Park Pin (`SensorFusionPlugin.java`):** Monitors Android's ultra-low-power hardware `TYPE_STEP_COUNTER` while driving/parked. When the Leaf stops (`≤ 0.8 km/h` or BLE disconnects) and you walk away (`≥ 8` steps), LeafPulse silently drops a **Smart Parked Spot Pin** with final SOC/kWh, finalizes the trip log, and lets you promote the spot into your saved Geo-Pins in one tap.

### 3. Autonomous Dual-Brain LeafMind v20.0 Co-Pilot & Conscious Core Inspector
A 100% offline, domain-specialized Nissan Leaf AI engineer and driving coach (`ai/`):
- **Sub-5 ms Offline Hybrid Knowledge Engine:** Combines a ~3 MB structured pure-text Leaf encyclopedia across 15+ domains (Owner Manuals, Factory Service Manuals, DTC fault trees, NHTSA recalls, wiring pinouts, electrochemistry, and coaching playbooks) with **`blink-8M` 256-dimensional quantized vector embeddings** + BM25F++ keyword retrieval + Knowledge Graph traversal.
- **Live Streaming Co-Pilot & Voice Coach (`ai/copilot-engine.js`):** Real-time thinking/answering stream indicators with an instant **Stop** abort button, live `tok/s` & KV-cache hit telemetry, voice input/speech synthesis, context-aware 1-tap diagnostic actions, and optional web grounding when online.
- **System 1 Real-Time Physics Neural Engine (`ai/system1.js`):** Runs at **1 Hz** inside the telemetry loop with an Equivalent Circuit Model (`ECM R₀` internal resistance), Closed-form Continuous-time (`CfC`) liquid latent state, **3.05 V Sag Horizon** power-ceiling predictor, **Conformal CVaR** arrival-SOC risk bounds, **dQ/dV** electrochemical knee/degradation tracking, and **HDC** hyperdimensional route memory.
- **4-Tab Conscious Core Inspector & Sleep Consolidation (`ai/consciousness.js`, `ai/sleep-consolidator.js`):** Inspect live internal physics latents, affective/bio-psych coaching state, memory vault recall, and **EWC-protected Sleep Consolidation** with an automated holdout validation gate that promotes calibrated Micro-MLP adaptations only when error strictly improves.

### 4. 4-Face Tactile Cockpit, HiDPI Visualizers & Native O-Haptics
- **4 Adaptive Cockpit Faces (`GLANCE` / `STUDIO` / `PRO` / `LAB`):** Tap, swipe between tabs, enable **Auto Drive Morph** to simplify cleanly above driving speed, cycle instrument cards for secondary metrics, or long-press tiles for custom live-value pickers.
- **Interactive Canvas Scrubbers + Hardware LRA Haptics:** Hold-and-scrub across the **120-second Voltage-Sag Sparkline** and **96-Cell HiDPI Pack Bar Chart / Thermal Heatmap** with crisp `CLOCK_TICK` haptic clicks and automatic weakest/delta cell pinning.
- **Native Edge-to-Edge Polish:** Transparent status/navigation bar blend, gliding 5-tab dock pill, swipe-to-dismiss sheets, Android back-gesture navigation stack, wake lock (`FLAG_KEEP_SCREEN_ON`), and configurable **80% / 90% Charge Target Chime** with live `+kWh added` charge session tracking.

### 5. Adaptive Geo-Pin Trip Intelligence, BMS Tamper Audit & 6-ECU UDS Suite
- **Adaptive Trip & Geo-Pin Range Forecast (`js/trip.js`):** Learns your specific Leaf's efficiency across **6 weather bands** (`<35°F` to `>92°F`), city/mixed/highway speed splits, regen recovery %, elevation climb/descent, and HVAC draw — predicting true local miles and exact **Arrival SOC %** for **Home**, **Work**, and custom Geo-Pins with live Open-Meteo ambient weather integration.
- **Automated BMS-Reset & Pack-Fraud Detector + Vector PDF:** Cross-checks reported SOH vs `Hx` pack conductance, peak under-load voltage sag, VIN vs LBC frame byte length (`41B`/`43B`/`53B`), and `0x5C5` odometer (`km`/`mi`) vs VCM QC & L1/L2 charge counters (`221203`/`221205`). Export **Dealership Buyer PDF Reports**, **96-Cell CSVs**, **GPS Trip CSVs**, and **Service Backups** natively via Android `FileProvider`.
- **6-ECU UDS/KWP Scanner & Safe Clearer (`js/diagnostics.js`):** Scans and safely clears LBC, VCM, Charger, Inverter, ABS, and BCM (`10C0 → 1003 → 1081` session unlock, UDS deduplication, `7F 14 78` pending wait + delayed `54` confirmation), plus **Guarded Service Backup (`22C001`)** and **TPMS Tire Pressure Polling (`745 → 765`)**.
- **ABRP Live Telemetry Bridge & Raw CAN Console:** Streams live encrypted telemetry to *A Better Routeplanner* (`js/abrp.js`), detects adapter clone silicon (`STN`/`ELM327 v1.5` vs `v2.1`) with automatic flow-control fallback, and exposes an interactive Raw CAN terminal.

---

## Architecture & Key Modules

| Directory / Module | Responsibility |
| --- | --- |
| `js/state.js` | Central persisted telemetry state, Leaf pack specs (ZE0/AZE0/ZE1), watchdog & continuity config |
| `js/ble-transport.js` | Multi-transport abstraction (Capacitor BLE, Native BT Classic SPP, Wi-Fi TCP, Web Bluetooth) + LE scan cache priming |
| `js/ble-watchdog.js` | Phased Strike-Force BLE reconnect watchdog (`STRIKE_BURST` / `CRUISE_WATCH` / `PASSIVE_SENTRY`) |
| `js/decoders.js` | Dual-bus Nissan Leaf CAN frame decoders (LBC 96-cell groups, `0x5C5` odometer, VCM/BCM/TPMS, BMS tamper checks) |
| `js/diagnostics.js` | 6-ECU UDS DTC scanner/clearer, guarded `22C001` service backup, TPMS & single-shot odometer polling |
| `js/vehicle-controls.js` | Tesla-style interactive studio, 2011–2025 model/CGW resolver, Park safety interlock, precision BCM `0x745` UDS actuation |
| `js/trip.js` & `js/trip-memory.js` | Weather-banded Geo-Pin range prediction, `0x5C5` odometer gap reconciliation & walk-away sensor auto-park pins |
| `js/ui.js` & `js/motion-engine.js` | Tactile cockpit HUD, scrubbers, anti-freeze resume hooks, continuity UI, edge-to-edge sheets |
| `ai/` | Offline LeafMind v20.0 (`copilot-engine.js`, `system1.js`, `consciousness.js`, `sleep-consolidator.js`, `embedder.js`, `models/`) |
| `android/.../LeafKeepAliveService.java` | 24/7 Android Foreground Service with `PARTIAL_WAKE_LOCK` & live telemetry notification |
| `android/.../SensorFusionPlugin.java` | Low-energy hardware `TYPE_STEP_COUNTER` walk-away detector & motion-wake bridge |
| `android/.../LeafNativeTransportPlugin.java` | Native Android BLE (`CONNECTION_PRIORITY_HIGH`), BT Classic RFCOMM SPP, and Wi-Fi TCP socket engine |

---

## Development & Verification

```bash
# Install dependencies
npm install

# Sync root web bundle into Android/iOS www/ directory
npm run sync:www

# Run automated unit & integration test suites (continuity, vehicle controls, LeafMind AI, decoders)
npm test

# Lint codebase & start local Express server on port 3000
npm run lint
npm start

# Sync native Capacitor projects
npm run cap:android
npm run cap:ios
```

---

## Safety & Transparency Notice
- All live vehicle commands (door locks, lights, horn, precision windows) require **Park (`0.0 mph`)** telemetry before CAN transmission and automatically release BCM actuators back to ECU control on completion or emergency stop.
- Telemetry logging, BMS fraud scoring, AI vector retrieval, and odometer continuity history stay **100% on-device** unless you explicitly enable optional ABRP upload or online web grounding.
