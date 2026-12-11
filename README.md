# LeafPulse OBD

**Apple Liquid Glass cockpit ergonomics over deep obsidian OLED, Apple Control Center–inspired CAN vehicle studio, LeafSpy-deep 96-cell & 6-ECU diagnostics, 24/7 Strike-Force BLE continuity, and the hybrid offline/online LeafMind AI engineer — purpose-built for every Nissan Leaf (2011–2025 ZE0 / AZE0 / ZE1 — 24, 30, 40 & 62 kWh).**

LeafPulse OBD transforms an affordable OBD-II adapter into a flagship diagnostic cockpit and daily driving co-pilot. Engineered specifically around the Nissan Leaf's dual-bus CAN architecture (`CAR-CAN` & `EV-CAN`), LBC 96-cell telemetry, Body Control Module (`BCM 0x745 → 0x765`), and real-world cold/highway electrochemistry, it replaces cluttered legacy gauges with verified hardware truth.

---

## Download & Install

### 1. Android Native App (Direct APK — Recommended)
Full native capabilities including unrestricted Bluetooth, 24/7 foreground continuity, hardware O-Haptics, seamless obsidian splash launch, and native file sharing:
- **Direct 1-Tap Latest APK:** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest/download/LeafPulse-latest-android.apk
- **Releases & Build Notes:** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest
- **3 Native Transports Included:** High-priority **BLE 4.0+** (`CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`, `TCP_NODELAY`).

### 2. Instant Web App / PWA (Chrome on Android / Desktop)
- **Live Web App:** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/
- Tap **Install** in the top bar (or browser menu → *Add to Home screen*) for full offline caching via `sw.js`.

### 3. iPhone / iOS Native App (Capacitor Xcode Workspace Included)
```bash
npm install
npm run cap:ios
npx cap open ios
```
Sign with an Apple ID in Xcode to deploy directly to your iPhone or archive for App Store distribution.

---

## Flagship Capabilities & Current Specs

### 1. Liquid Glass OLED Cockpit & Seamless Obsidian Launch
- **Zero-Flash Seamless Boot Choreography:** Native Android 12+ splash screen (`styles.xml`), DecorView/WebView paint (`MainActivity.java`), Capacitor config, and PWA manifest are unified on deep obsidian `#04060A`, handing off cleanly into an animated **ECG Pulse Crest Launch Veil** and a staggered spring reveal of the cockpit with zero gray-screen flash.
- **Smoked Liquid Glass Surfaces:** Translucent obsidian squircles (`backdrop-filter: blur(26px) saturate(180%)`), hairline specular top rims, `tabular-nums` monospaced telemetry, and a 5-tab gliding bottom dock.

### 2. Watchface Studio — 4 Mode-Adaptive Faces & Swipeable Gallery
- **4 Distinct Cockpit Faces (`GLANCE` / `STUDIO` / `PRO` / `LAB`):**
  - **GLANCE:** Pure OLED driving face with bold SOC/range typography and auto-tucked tools (activates automatically above driving speed when **Auto Drive Morph** is on).
  - **STUDIO:** Balanced Liquid Glass cockpit with live energy flow, vehicle render, and quick telemetry tiles.
  - **PRO:** LeafSpy-parity 1px ruled telemetry matrix + 96-cell mini-chart and live adapter/CAN summary strip.
  - **LAB:** Full electrochemical oscilloscope view (`ECM R₀`, `dQ/dV`, System 1 latents) with **Diagnostics & CAN Lab** automatically expanded inline.
- **Buttery Switching Physics:** GPU-composited spring gliding pill inside `#facePillBar`, direction-aware cross-face morph transitions (`forward` / `backward`), horizontal swipe gestures across the hero stage, and an **Apple Watch–style Swipeable Face Gallery** (`#facePickerOverlay`) featuring bespoke studio face artwork (`assets/v21/face-*.jpg`), live vehicle telemetry badges, scroll-driven 3D depth tilt/scale, and interactive pagination dots.
- **Mode-Adaptive Decluttering:** Raw CAN Console, Service Utilities, CSV Logger, and Vehicle Profile live cleanly inside a mode-adaptive **Diagnostics & CAN Lab Drawer** (`#diagLabDrawer`) that minimizes in `GLANCE`, tucks neatly in `STUDIO`, surfaces a live cyan telemetry summary in `PRO`, and expands automatically in `LAB`.

### 3. Apple Control Center–Inspired Vehicle Control Center (`0x745 → 0x765`)
Located at the top of **Tools** (`js/vehicle-controls.js`):
- **Bespoke Obsidian Studio Stage:** Crisp 3/4 and Top-Down studio Leaf renders (`assets/v21/studio-leaf-3q.jpg` & `studio-leaf-top.jpg`) with interactive SVG beam cones, hazard amber pulses, glass aperture overlays, and tap-to-actuate body hotspots.
- **Liquid Glass Bento Controls:**
  - **2×2 Squircle Orb Cluster:** `Lock`, `Driver`, `All Open`, and `Horn` with active glass illumination.
  - **Wide Illuminated Status Pills:** `Headlights` (`Off → Low → High`) and `Hazards` (`4-way flashers`).
  - **5 Iconic Apple Control Center Vertical Fill-Bar Power Window Sliders (`FL`, `FR`, `RL`, `RR`, `ALL`):** Drag vertically on any glass bar with 10% haptic detents, tap to select a zone, or use instant presets (`Close 0%`, `Vent 15%`, `Half 50%`, `Full 100%`) and the synchronized fine-tune rail (`±5%`).
- **Real Safety & Gateway Interlocks:** Enforces a strict **Park (`0.0 mph`)** interlock before live CAN writes, restores the LBC `79B/7BB` bus filter automatically after every command, flags 2018+ ZE1 Central Gateway (`CGW`) limits transparently, includes an instant **Stop All** emergency abort (`30 09 00`), and supports full interactive preview offline.

### 4. LeafMind Hybrid AI Co-Pilot, Vault & Conscious Core
A dual-brain offline + online-verifiable Nissan Leaf AI engineer (`ai/`):
- **Structured Offline Knowledge Vault (434 Core + 550 Preloaded + 3,000 Learned Slots):** Combines 434 structured Leaf technical cards, 550 preloaded high-value verified answers, and up to **3,000 user learned cards** stored in IndexedDB (150 MB learned-cache cap within a 512 MB AI envelope), powered by **`blink-8M` 256-dim quantized embeddings**, BM25F++ keyword retrieval, and Knowledge Graph traversal.
- **Online AI Verification & Grounding (`/api/ask-gemini`):** When online, LeafMind can verify and enrich answers with live Google AI grounding, automatically logging verified answers cleanly into the Vault & Learned cards.
- **Continue & Finish Expansion (`/api/expand-answer`):** Long or cut-off responses expose a one-tap **Continue & Finish** action so LeafMind seamlessly extends and completes the exact answer in place.
- **Duplicate-Save Protection (`lp_verified_saved_v1`):** Internally fingerprints verified/learned answers so retries or re-verifications never create duplicate vault cards.
- **1 Hz System 1 Physics Neural Engine & 4-Tab Conscious Core Inspector:** Real-time `ECM R₀` resistance estimation, `CfC` liquid latent state, **3.05 V Sag Horizon** power ceiling, **Conformal CVaR** arrival-SOC risk bounds, **dQ/dV** knee tracking, **HDC** route memory, and **EWC-protected Sleep Consolidation** with holdout validation gates.

### 5. Strike-Force BLE Continuity, Anti-Freeze Wake & Odometer Trip Memory
- **3-Phase Strike-Force Watchdog (`js/ble-watchdog.js`):** **48s Strike Burst** (~1.05s cadence with LE scan cache priming), transitioning to **3.5s Cruise Watch** and **11s Passive Sentry** under a single-flight socket lock.
- **24/7 Foreground Service (`LeafKeepAliveService.java`):** Android `connectedDevice | location` foreground service with `PARTIAL_WAKE_LOCK` and battery optimization exemption prompts so background polling survives screen-off and navigation switching.
- **Anti-Freeze Resume & Zombie-Socket Recovery:** Immediate `AT` socket ping and bus-lock reset on `visibilitychange` / `pageshow` / native resume.
- **Odometer (`0x5C5`) Trip Gap Reconciliation (`js/trip-memory.js`):** Heals dropped BLE gaps using hardware odometer km deltas while guarding against mid-gap charging sessions and speed spikes.
- **Zero-GPS-Drain Step-Counter Auto-Park Pin (`SensorFusionPlugin.java`):** Uses Android's ultra-low-power hardware `TYPE_STEP_COUNTER` to drop a **Smart Parked Spot Pin** with final SOC/kWh automatically when you park and walk away (`≥ 8` steps).

### 6. Adaptive Geo-Pin Trips, BMS Tamper Audit & 6-ECU UDS Diagnostics
- **Weather-Banded Geo-Pin Range Forecast (`js/trip.js`):** Learns your Leaf's efficiency across **6 temperature bands** (`<35°F` to `>92°F`), speed regimes, regen %, elevation, and HVAC draw with live Open-Meteo ambient weather integration.
- **Used Leaf Buyer's Report, BMS Tamper Audit & Vector PDF (`js/reports.js`):** Cross-checks reported SOH vs `Hx` conductance, under-load voltage sag, VIN vs LBC frame byte length (`41B`/`43B`/`53B`), and `0x5C5` odometer vs VCM QC & L1/L2 charge counters (`221203`/`221205`). Exports **Dealership Buyer PDFs**, **96-Cell CSVs**, **GPS Trip CSVs**, and **Service Backups**.
- **6-ECU UDS/KWP Scanner & Safe Clearer (`js/diagnostics.js`):** Scans and safely clears LBC, VCM, Charger, Inverter, ABS, and BCM (`10C0 → 1003 → 1081`, `7F 14 78` pending handling), plus **Guarded `22C001` Service Backups**, **CAR-CAN `0x385` TPMS Pressures**, **ABRP Live Telemetry Bridge**, and an interactive **Raw CAN / ELM327 Console**.

---

## Official App Release — Paid vs. Free Feature Structure

Planned release packaging for Google Play & App Store distribution (all features remain unlocked in local development builds):

| Tier | Pricing | Included Capabilities |
| --- | --- | --- |
| **Free Core** | **$0** | Multi-transport OBD-II (`BLE`, `BT Classic SPP`, `Wi-Fi TCP`), `GLANCE` & `STUDIO` Liquid Glass watchfaces, live SOC / SOH / Hx / GIDs / 12V telemetry, 96-cell voltage chart, basic DTC reading, TPMS readout, offline LeafMind Core Vault (434 cards), and Vehicle Control Center offline preview. |
| **Pro Lifetime** | **$24.99 – $29.99** *(one-time)* | Unlocks `PRO` Matrix & `LAB` Oscilloscope watchfaces, **Live CAN Vehicle Control Center** (`BCM 0x745` locks, lights, hazards, horn & precision vertical window sliders), **6-ECU Safe DTC Clearing**, **BMS Tamper Audit + Unlimited Buyer PDF Exports**, **24/7 Strike-Force Continuity & Auto-Park Pin**, **ABRP Live Telemetry Bridge**, **Guarded `22C001` Service Backups**, and **1 Hz GPS + CAN CSV Logging**. |
| **LeafMind AI+** | **$4.99/mo** or **$39.99/yr** *(optional add-on)* | Cloud-verified **Google AI Grounding**, unlimited **Continue & Finish** deep expansions, expanded **3,000-slot Learned Knowledge Vault** sync, cross-device trip/VIN ledger backup, and priority seasonal electrochemistry updates. *(Offline 434-card + 550-preloaded AI remains usable without a subscription.)* |
| **14-Day Buyer Pass** | **$9.99** *(one-time pass)* | Full temporary unlock of **BMS Tamper & Pack-Fraud Audit**, **Unlimited Dealership Buyer PDF Reports**, **96-Cell Load-Sag CSV**, and **6-ECU Fault Scans** tailored for shoppers inspecting used Nissan Leafs before purchase. |

---

## Architecture & Key Modules

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `styles-motion.css` | Liquid Glass OLED cockpit markup, seamless Launch Veil, Watchface Studio carousel, Apple Control Center CAN UI, mode-adaptive Diagnostics Drawer |
| `assets/v21/` & `assets/v11/` | Bespoke obsidian Leaf 3/4 & Top-Down studio renders, 4 Watchface Studio preview artworks, hardware badges & component graphics |
| `js/ui.js` & `js/motion-engine.js` | Cockpit controller, spring face pill glider, horizontal hero swipe, carousel depth physics, vertical window drag sliders, adaptive drawer, anti-freeze resume |
| `js/vehicle-controls.js` | 2011–2025 Leaf generation & CGW compatibility resolver, Park (`0.0 mph`) safety interlock, timed BCM `0x745 → 0x765` UDS window/body actuation |
| `js/ble-transport.js` & `js/ble-watchdog.js` | Multi-transport OBD-II driver (`Capacitor BLE`, `BT Classic SPP`, `Wi-Fi TCP`, `Web Bluetooth`) + 3-phase Strike-Force reconnect watchdog |
| `js/decoders.js` & `js/diagnostics.js` | Dual-bus CAN decoders (96-cell LBC, `0x5C5` odometer, VCM/BCM/TPMS, BMS tamper audit), 6-ECU UDS DTC scanner/clearer, `22C001` service backup |
| `js/trip.js`, `js/trip-memory.js`, `js/abrp.js`, `js/reports.js` | Weather-banded Geo-Pin range AI, odometer gap reconciliation, ABRP bridge, vector Buyer PDF & CSV exporters |
| `ai/` | LeafMind hybrid engine (`copilot-engine.js`, `system1.js`, `consciousness.js`, `sleep-consolidator.js`, `embedder.js`, `memory-store.js`, `models/`) |
| `server.js` | Express server serving static app & Gemini proxy routes (`/api/ask-gemini`, `/api/expand-answer`) using server-side environment credentials |
| `android/app/src/main/...` | Seamless `#04060A` splash theme (`styles.xml`, `MainActivity.java`), `LeafKeepAliveService.java`, `SensorFusionPlugin.java`, `LeafNativeTransportPlugin.java` |

---

## Development & Verification

```bash
# Install dependencies
npm install

# Sync web assets (js, assets/v11, assets/v21, ai, sw.js) into www/ & verify imports/precache
npm run sync:www

# Run full automated test suites (LeafPulse UI/SW/DOM, Vehicle Controls, Continuity, LeafMind AI)
npm test

# Run codebase linter
npm run lint

# Start local Express server on port 3000
npm start

# Sync native Capacitor projects (Android / iOS)
npm run cap:android
npm run cap:ios
```

---

## Safety & Privacy Notice
- Live CAN actuation (door locks, headlights, hazards, horn, and precision power windows) requires **Park (`0.0 mph`)** telemetry before transmitting frames and always releases BCM actuators back to ECU control on completion or **Stop All**.
- Telemetry logs, BMS tamper audits, odometer continuity history, and local Learned Vault cards remain **on-device** unless you explicitly enable optional ABRP upload or online AI verification.
