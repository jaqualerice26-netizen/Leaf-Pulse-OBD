# LeafPulse OBD

**Flagship Liquid Glass OLED cockpit, 4K Material Themes & Living Seasonal Wallpapers, Apple Control Center–inspired 3D Vehicle Control Studio, Dealership 6-ECU Service Bay, LeafSpy-deep 96-cell electrochemistry, 24/7 Strike-Force BLE continuity, and the offline-first LeafMind AI engineer — purpose-built for every Nissan Leaf (2011–2025 ZE0 / AZE0 / ZE1 — 24, 30, 40 & 62 kWh).**

LeafPulse OBD turns an affordable OBD-II adapter into a high-precision diagnostic studio and everyday driving co-pilot. Built from the ground up around the Nissan Leaf's dual-bus CAN architecture (`CAR-CAN` & `EV-CAN`), LBC 96-cell telemetry, Body Control Module (`BCM 0x745 → 0x765`), Pedestrian VSP (`0x73F`), and ZE1 Rear Electronic Parking Brake (`EPB 0x740`), it replaces dated legacy gauges with verified hardware truth.

---

## Download & Install

### 1. Android Native App (Google Play / Signed APK)
Full native Android capabilities: unrestricted Bluetooth LE + Bluetooth Classic RFCOMM SPP + Wi-Fi ELM327 TCP, 24/7 Foreground Continuity Service, hardware O-Haptics, zero-flash obsidian splash launch, Android 15 (API 35) edge-to-edge layout, and native FileProvider sharing:
- **Direct 1-Tap Latest APK:** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest/download/LeafPulse-latest-android.apk
- **Releases & Play Store Bundles (`.aab` / `.apk`):** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/releases/latest
- **3 Native OBD-II Transports Included:** High-priority **BLE 4.0+** (`CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, Konnwei, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`, `TCP_NODELAY`).

### 2. Instant Web App / PWA (Chrome on Android / Desktop)
- **Live Web App:** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/
- **Privacy Policy & Data Safety:** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/privacy.html
- Tap **Install** (or browser menu → *Add to Home screen*) for full offline caching via `sw.js`.

### 3. iPhone / iOS Native App (Capacitor Xcode Workspace Included)
```bash
npm install
npm run cap:ios
npx cap open ios
```
Sign with an Apple ID in Xcode to deploy directly to your iPhone or archive for TestFlight / App Store distribution.

---

## Flagship Capabilities

### 1. 4K Studio Material Themes & 5 Living Seasonal Wallpapers
- **6 Bespoke 4K Material Finishes (`assets/themes/*.webp`):** **Obsidian Pulse** *(Free)*, **Nismo Carbon** *(2×2 Dry Forged Carbon)*, **Midnight Cobalt** *(Diamond-Cut Sapphire Alloy)*, **Solar Desert** *(Basalt & Satin Bronze)*, **Sakura Neon** *(Yokohama Pearl Lacquer)*, and **Lab Monochrome** *(CNC Bead-Blasted Titanium)*.
- **5 Auto-Triggered Living Seasonal Packs:** **Winter Frost** *(icy crystalline borders + gentle snowfall)*, **Lunar Spark** *(urushi crimson-gold kintsugi + rising lantern embers)*, **Spring Sakura** *(Kyoto basalt + tumbling petals)*, **Summer Solstice** *(emerald greenery edge fronds with organic breeze twitches + dappled sunbeams)*, and **Harvest Ember** *(charred autumn slate + fluttering maple leaves)*.
- **Ultra-Lightweight Full-Screen Engine:** Fixed `576-byte` `Float32Array` particle buffer (`0` per-frame heap allocations), capped at `~24 fps` and `1.5×` DPR, auto-paused when backgrounded or under `prefers-reduced-motion`. Every equipped theme and seasonal finish carries seamlessly across all **5 screens** (`Overview`, `Trip`, `Power`, `Cells`, `Tools`) with zero-flash boot hydration.
- **12-Second Live Cockpit Previews:** Free users can preview any Pro material finish or seasonal pack live on their actual cockpit before upgrading.

### 2. Watchface Studio — 4 Mode-Adaptive Cockpit Faces
- **`GLANCE` *(Free)*:** Pure high-contrast OLED driving face with bold SOC/range typography (auto-activates above 10 mph when **Auto Drive Morph** is enabled).
- **`STUDIO` *(Free)*:** Balanced Liquid Glass cockpit with live GPU energy-flow particles, vehicle stage, and quick telemetry tiles.
- **`PRO` *(Pro)*:** LeafSpy-parity 1px ruled telemetry matrix with inline 96-cell voltage map, 4-sensor temps, and TPMS status.
- **`LAB` *(Pro)*:** Full neuro-physics electrochemistry oscilloscope (`ECM R₀` internal resistance, `3.05 V` sag ceiling, `I²R` copper loss, passive `dQ/dV` curve, 96-cell `σ` outlier scope) with **Diagnostics & CAN Lab** expanded inline.

### 3. 3D Spatial Vehicle Control Center (`BCM 0x745 → 0x765`)
- Interactive obsidian 3/4 and top-down Leaf studio stages (`assets/v21/studio-leaf-*.jpg`) with animated headlight cones, hazard amber pulses, and glass aperture overlays.
- **Bento Quick Controls:** Door Locks (`Lock`, `Driver`, `All Open`), `Horn Locate`, `Headlights`, `Hazards`, and **5 Apple Control Center–style vertical fill-bar power window sliders** (`FL`, `FR`, `RL`, `RR`, `ALL`) with 10% haptic detents and `±5%` fine-tune rail.
- **Hardware Safety First:** Enforces a strict **Park (`0.0 mph`)** interlock before transmitting live CAN commands, automatically restores the LBC `79B/7BB` bus filter after every write, transparently flags 2018+ ZE1 Central Gateway (`CGW`) constraints, and provides an instant **Stop All** abort (`30 09 00`). Full interactive preview works offline for free.

### 4. Dealership 6-ECU Service Bay (`js/service-pro.js` & `js/diagnostics.js`)
- **ZE1 (2018–2025) Rear EPB Brake Pad Service (`0x740`):** Safely retract and recalibrate rear electronic parking brake calipers for DIY brake pad changes.
- **Guided BCM TPMS Wheel Registration (`0x745`):** Interactive `35 / 32 / 29 / 26 PSI` wheel-position registration wizard after tire rotations.
- **Read-First Persistent BCM Coding (`0x745`) & VSP Sound Studio (`0x73F`):** Customize auto-lock, auto-unlock, selective key unlock, horn chirp, headlight delay, and 2011–2019 pedestrian VSP chimes with safety probes before writing.
- **6-ECU UDS/KWP Scanner & Safe Clearer:** Scans LBC, VCM, Charger, Inverter, ABS, and BCM (reading DTCs is free forever; safe IGN-ON fault erase + VIN-stamped JSON firmware/TPMS backups unlock with Pro).

### 5. LeafMind Hybrid AI Co-Pilot & Offline Knowledge Vault
- **Offline-First Knowledge Vault:** `434` core Nissan Leaf diagnostic cards + `550` preloaded verified Q&As + `3,000` user learned slots in IndexedDB (`blink-8M` quantized embeddings + BM25F++ + causal graph).
- **Online Google AI Verification & Continue-to-Finish:** Fact-checks answers online when connected (`/api/ask-gemini`, `/api/expand-answer`) and logs only verified, deduplicated corrections back into offline memory.
- **Pro AI Depth (`Master Tech` & `dQ/dV Lab`):** Unlocks factory CAN/UDS Master Tech coaching depth, the `dQ/dV` electrochemistry inspector tab, and EWC-protected Sleep Consolidation replay.

### 6. Continuity, Powertrain X-Ray, BMS Fraud Audit & Longevity Tools
- **Live Powertrain X-Ray *(Free Forever)*:** Real-time Motor, PTC Heater, A/C, and 12V Aux watts alongside hydraulic friction vs. regenerative braking blend (`0x292`).
- **Used-Leaf BMS Tamper Audit & Vector Buyer PDF *(Pro)*:** Cross-checks SOH vs. `Hx` conductance, under-load cell sag, VIN vs. LBC byte length, and `0x5C5` odometer vs. QC/L2 charge counters to catch reset-pack scams before buying.
- **80% / 90% Battery-Longevity Charge Chime *(Pro)*:** Brings back battery-saver charge target alerts on 2014+ Leafs.
- **24/7 Strike-Force Continuity, Auto-Park Pin & ABRP 6s Bridge *(Pro)*:** Keeps OBD polling, odometer gap reconciliation, step-counter Auto-Park Pin, 1 Hz GPS/cell CSV exports, and live ABRP uploads running smoothly in the background.

---

## Free Core vs. LeafPulse Pro (Google Play Billing via RevenueCat)

Core OBD-II diagnostics, live telemetry, 96-cell chart, powertrain X-Ray, DTC scanning, `GLANCE` & `STUDIO` faces, and offline LeafMind Co-Pilot stay **free forever**.

| Plan | Price | Highlights |
| --- | --- | --- |
| **Free Core** | **$0 forever** | BLE / BT Classic / Wi-Fi OBD-II, `GLANCE` & `STUDIO` watchfaces, Obsidian Pulse theme, live SOC/SOH/Hx/GIDs/TPMS, 96-cell voltage chart, Powertrain X-Ray, 6-ECU DTC scan, offline LeafMind Co-Pilot, and 3D Vehicle Controls offline preview. |
| **Pro Monthly** | **$2.99 / mo** | Full access to all **18 Pro features**, 6 × 4K Material Themes, 5 Living Seasonal Wallpapers, 6-ECU Service Bay, Buyer PDFs, and 24/7 ABRP Bridge. Cancel in 1 tap on Google Play. |
| **Pro Annual** *(Best Value)* | **$17.99 / yr** | Includes a **7-day free trial** (`$1.50/mo`, save 50%) + 14-day offline garage grace window. |
| **Pro Lifetime** *(Own Forever)* | **$34.99 one-time** | One-fifth the cost of a single dealer scan. Never expires offline; includes every future 4K theme, seasonal pack, and service tool. |

*Billing Architecture:* Native Android purchases run strictly through **Google Play Billing** via RevenueCat (`@revenuecat/purchases-capacitor`), backed by server-verified HMAC entitlement tokens (`server-billing.js`) with a 14-day offline garage grace window and optional email-hashed cross-device restore.

---

## Architecture & Key Modules

| Path | Responsibility |
| --- | --- |
| `index.html`, `privacy.html`, `styles.css`, `styles-motion.css` | Liquid Glass OLED cockpit, zero-flash theme/holiday hydration, Watchface Studio, Theme Studio, Pro Paywall, and Play-compliant Privacy Policy |
| `assets/themes/`, `assets/v21/`, `assets/v11/` | 11 × 4K WebP material & seasonal textures, studio Leaf renders, watchface artwork, and component graphics |
| `js/themes.js`, `js/pro-billing.js`, `js/stage-fx.js` | 6 material themes, 5 calendar-aware seasonal packs, 576-byte Float32Array live wallpaper engine, and RevenueCat / Play Billing client |
| `js/ui.js`, `js/motion-engine.js`, `js/vehicle-controls.js` | Cockpit controller, spring watchface transitions, vertical window sliders, Park (`0.0 mph`) safety interlock, and BCM `0x745` actuation |
| `js/service-pro.js`, `js/diagnostics.js`, `js/decoders.js` | ZE1 EPB `0x740`, TPMS `35/32/29/26` relearn, BCM/VSP coding, 6-ECU DTC scanner/clearer, and dual-bus Leaf CAN decoders |
| `js/ble-transport.js`, `js/ble-watchdog.js`, `js/trip.js`, `js/reports.js` | Multi-transport OBD driver, 3-phase Strike-Force watchdog, weather-banded Geo-Pin forecast, ABRP bridge, and Buyer PDF / CSV exporters |
| `ai/` | LeafMind offline/online engine (`copilot-engine.js`, `system1.js`, `consciousness.js`, `sleep-consolidator.js`, `embedder.js`, `models/`) |
| `server.js`, `server-billing.js` | Express server hosting static PWA, Gemini verification proxy (`/api/ask-gemini`, `/api/expand-answer`), and rate-limited HMAC/RevenueCat billing routes (`/api/billing/*`) |
| `android/app/src/main/...` | Android 15 (`targetSdk 35`) Capacitor host, `network_security_config.xml`, `LeafKeepAliveService.java`, `LeafNativeTransportPlugin.java`, `SensorFusionPlugin.java`, `VaultStoragePlugin.java` |

---

## Development, Testing & Android Play Store Build

```bash
# Install dependencies
npm install

# Sync web assets (including privacy.html, assets/themes, ai/models) into www/ & verify imports/precache
npm run sync:www

# Run all automated test suites (CAN math, Service Bay, Vehicle Controls, Themes/Billing, LeafMind AI)
npm test

# Lint codebase
npm run lint

# Start local Express server on port 3000
npm start

# Sync native Android project before building a Play Store App Bundle (.aab)
npm run cap:android
```

### Android Play Store Release Checklist
- **Target API & Google Platform Protocols:** `compileSdkVersion = 35` / `targetSdkVersion = 35` (Android 15) with AGP `8.5.2`, Gradle `8.7`, **16 KB page-size alignment** (`useLegacyPackaging = false`), Google Play App Bundle dynamic splits, **Jetpack Core SplashScreen**, **Android 14/15 Predictive Back** (`OnBackPressedCallback`), **Android 15 Edge-to-Edge (`LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS`)**, **WebView Renderer Priority Protection**, **CompanionDeviceManager** Bluetooth pairing (`associateObdCompanion`), **Native Android & Chrome PWA App Shortcuts**, W3C **Screen Wake Lock** auto-reacquire, and **Google Gemini 4 (`gemini-4-hydrogen`)** with live **Google Search Grounding**.
- **Signing:** Configure `android/keystore.properties` locally (gitignored) or GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) and push a tag (`git tag v21.0.0 && git push origin v21.0.0`) to build a signed **Play Store `.aab`** automatically via `.github/workflows/android-release.yml`.
- **Google Play Billing:** Install `@revenuecat/purchases-capacitor`, set `REVENUECAT_PUBLIC_ANDROID_KEY`, `REVENUECAT_SECRET_KEY`, and `REVENUECAT_WEBHOOK_AUTH_SECRET` on your cloud backend, and create `leafpulse_pro_monthly`, `leafpulse_pro_annual`, and `leafpulse_pro_lifetime` products in Google Play Console.
- **Privacy Policy URL:** Point Google Play Console's Privacy Policy field to `https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/privacy.html` (or your custom domain `/privacy.html`).
