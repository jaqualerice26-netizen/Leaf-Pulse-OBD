# LeafPulse OBD (Private Source Repository)

**Flagship Liquid Glass OLED cockpit, 4K Material Themes & Living Seasonal Wallpapers, 3D Vehicle Control Studio, Dealership 6-ECU Service Bay, LeafSpy-deep 96-cell electrochemistry, 24/7 Strike-Force BLE continuity, and the offline-first LeafMind AI engineer — purpose-built for every Nissan Leaf (2011–2025 ZE0 / AZE0 / ZE1 — 24, 30, 40 & 62 kWh).**

> **Repository Privacy & Distribution Policy:** This repository holds proprietary application source code, LeafMind AI assets, billing logic, and Android/iOS build scripts and is intended to remain **Private**. For public marketing and Google Play Privacy Policy hosting, deploy only the standalone `public-site/` folder (zero app source code) or your hosted Cloud Run / AI Studio live URL (`/privacy.html`).

LeafPulse OBD turns an affordable OBD-II adapter into a high-precision diagnostic studio and everyday driving co-pilot. Built around the Nissan Leaf's dual-bus CAN architecture (`CAR-CAN` & `EV-CAN`), LBC 96-cell telemetry, Body Control Module (`BCM 0x745 → 0x765`), Pedestrian VSP (`0x73F`), and ZE1 Rear Electronic Parking Brake (`EPB 0x740`), it replaces dated legacy gauges with verified hardware truth.

---

## Distribution Targets

### 1. Android Native App (Google Play — `com.leafpulse.obd`)
Full native Android capabilities: unrestricted Bluetooth LE + Bluetooth Classic RFCOMM SPP + Wi-Fi ELM327 TCP, CompanionDeviceManager pairing, 24/7 Foreground Continuity Service, hardware O-Haptics, Jetpack Core SplashScreen, Android 15 (API 35) edge-to-edge layout, and native FileProvider sharing.
- **Play Store Builds:** Signed `.aab` release bundles are produced via `.github/workflows/android-release.yml` on version tags (`v*`) or locally via `npm run cap:android` + Android Studio.
- **3 Native OBD-II Transports Included:** High-priority **BLE 4.0+** (`CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, Konnwei, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`, `TCP_NODELAY`).

### 2. Live Hosted Web App, Showcase & Privacy Policy
- **Live Interactive Cockpit / Demo:** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/
- **Public Marketing Showcase:** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/showcase/
- **Privacy Policy & Data Safety (Google Play URL):** https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/privacy.html
- **Standalone Static Showcase Kit:** Also bundled in `public-site/` (zero app source code) if you ever want to host a separate static mirror on GitHub Pages.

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
- **5 Auto-Triggered Living Seasonal Packs:** **Winter Frost**, **Lunar Spark**, **Spring Sakura**, **Summer Solstice**, and **Harvest Ember**.
- **Ultra-Lightweight Full-Screen Engine:** Fixed `576-byte` `Float32Array` particle buffer (`0` per-frame heap allocations), capped at `~24 fps` and `1.5×` DPR, auto-paused when backgrounded or under `prefers-reduced-motion`. Every equipped theme and seasonal finish carries across all **5 screens** (`Overview`, `Trip`, `Power`, `Cells`, `Tools`) with zero-flash boot hydration.
- **12-Second Live Cockpit Previews:** Free users can preview any Pro material finish or seasonal pack live on their cockpit before upgrading.

### 2. Watchface Studio — 4 Mode-Adaptive Cockpit Faces
- **`GLANCE` *(Free)*:** High-contrast OLED driving face with bold SOC/range typography (auto-activates above 10 mph when **Auto Drive Morph** is enabled).
- **`STUDIO` *(Free)*:** Balanced Liquid Glass cockpit with live GPU energy-flow particles, vehicle stage, and quick telemetry tiles.
- **`PRO` *(Pro)*:** LeafSpy-parity 1px ruled telemetry matrix with inline 96-cell voltage map, 4-sensor temps, and TPMS status.
- **`LAB` *(Pro)*:** Full neuro-physics electrochemistry oscilloscope (`ECM R₀` internal resistance, `3.05 V` sag ceiling, `I²R` copper loss, passive `dQ/dV` curve, 96-cell `σ` outlier scope) with **Diagnostics & CAN Lab** expanded inline.

### 3. 3D Spatial Vehicle Control Center (`BCM 0x745 → 0x765`)
- Interactive obsidian 3/4 and top-down Leaf studio stages (`assets/v21/studio-leaf-*.jpg`) with animated headlight cones, hazard amber pulses, and glass aperture overlays.
- **Bento Quick Controls:** Door Locks (`Lock`, `Driver`, `All Open`), `Horn Locate`, `Headlights`, `Hazards`, and **5 vertical fill-bar power window sliders** (`FL`, `FR`, `RL`, `RR`, `ALL`) with 10% haptic detents and `±5%` fine-tune rail.
- **Hardware Safety First:** Enforces a strict **Park (`0.0 mph`)** interlock before transmitting live CAN commands, automatically restores the LBC `79B/7BB` bus filter after every write, transparently flags 2018+ ZE1 Central Gateway (`CGW`) constraints, and provides an instant **Stop All** abort (`30 09 00`).

### 4. Dealership 6-ECU Service Bay (`js/service-pro.js` & `js/diagnostics.js`)
- **ZE1 (2018–2025) Rear EPB Brake Pad Service (`0x740`):** Safely retract and recalibrate rear electronic parking brake calipers for DIY brake pad changes.
- **Guided BCM TPMS Wheel Registration (`0x745`):** Interactive `35 / 32 / 29 / 26 PSI` wheel-position registration wizard after tire rotations.
- **Read-First Persistent BCM Coding (`0x745`) & VSP Sound Studio (`0x73F`):** Customize auto-lock, auto-unlock, selective key unlock, horn chirp, headlight delay, and 2011–2019 pedestrian VSP chimes with safety probes before writing.
- **6-ECU UDS/KWP Scanner & Safe Clearer:** Scans LBC, VCM, Charger, Inverter, ABS, and BCM (reading DTCs is free forever; safe IGN-ON fault erase + VIN-stamped JSON firmware/TPMS backups unlock with Pro).

### 5. LeafMind Hybrid AI Co-Pilot & Offline Knowledge Vault
- **Offline-First Knowledge Vault:** `434` core Nissan Leaf diagnostic cards + `550` preloaded verified Q&As + `3,000` user learned slots in IndexedDB (`blink-8M` quantized embeddings + BM25F++ + causal graph).
- **Online Google AI Verification & Continue-to-Finish:** Fact-checks answers online when connected (`/api/verify-answer`, `/api/expand-answer`) using Gemini with Google Search grounding and logs verified corrections back into offline memory.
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
| **Pro Lifetime** *(Own Forever)* | **$34.99 one-time** | Never expires offline; includes every future 4K theme, seasonal pack, and service tool. |

---

## Architecture & Key Modules

| Path | Responsibility |
| --- | --- |
| `index.html`, `privacy.html`, `styles.css`, `styles-motion.css` | Liquid Glass OLED cockpit, zero-flash theme/holiday hydration, Watchface Studio, Theme Studio, Pro Paywall, and Play-compliant Privacy Policy |
| `public-site/` | Standalone, zero-source-code public marketing showcase & Privacy Policy kit ready for a separate public GitHub Pages repo |
| `js/types.js`, `jsconfig.json` | Shared JSDoc domain `@typedef` contracts, runtime telemetry/entitlement schema validators, and static `checkJs` configuration |
| `js/ui.js`, `js/ui-vc-studio.js`, `js/ui-themes-pro.js`, `js/ui-service-tpms.js`, `js/ui-trip.js` | Modular cockpit UI shell and 4 single-responsibility feature controllers |
| `js/themes.js`, `js/pro-billing.js`, `js/stage-fx.js` | 6 material themes, 5 calendar-aware seasonal packs, 576-byte Float32Array live wallpaper engine, and RevenueCat / Play Billing client |
| `js/vehicle-controls.js`, `js/service-pro.js`, `js/diagnostics.js`, `js/decoders.js` | Park (`0.0 mph`) safety interlock, BCM `0x745` actuation, ZE1 EPB `0x740`, TPMS `35/32/29/26` relearn, 6-ECU DTC scanner, and dual-bus CAN decoders |
| `js/ble-transport.js`, `js/ble-watchdog.js`, `js/trip.js`, `js/reports.js` | Multi-transport OBD driver, 3-phase Strike-Force watchdog, weather-banded Geo-Pin forecast, ABRP bridge, and Buyer PDF / CSV exporters |
| `ai/` | LeafMind offline/online engine (`copilot-engine.js`, `system1.js`, `consciousness.js`, `sleep-consolidator.js`, `embedder.js`, `models/`) |
| `server.js`, `server-billing.js` | Express server hosting static PWA, `/showcase/`, Gemini verification proxy, and rate-limited HMAC/RevenueCat billing routes |
| `android/app/src/main/...` | Android 15 (`targetSdk 35`) Capacitor host, `network_security_config.xml`, `LeafKeepAliveService.java`, `LeafNativeTransportPlugin.java`, `SensorFusionPlugin.java`, `VaultStoragePlugin.java` |

---

## Development, Testing & Android Play Store Build

```bash
# Install dependencies
npm install

# Sync web assets (including privacy.html, assets/themes, ai/models) into www/
npm run sync:www

# Run syntax + static ES module import/export graph linter
npm run lint

# Run all 15+ automated test suites
npm test

# Run Google Play & real-hardware release pre-flight audit
npm run preflight

# Start local Express server on port 3000 (app at /, showcase at /showcase/)
npm start

# Sync native Android project before building a Play Store App Bundle (.aab)
npm run cap:android
```

### Android Play Store Release Checklist
- **Target API & Google Platform Protocols:** `compileSdkVersion = 35` / `targetSdkVersion = 35` (Android 15) with AGP `8.5.2`, Gradle `8.7`, **16 KB page-size alignment** (`useLegacyPackaging = false`), Google Play App Bundle dynamic splits, **Jetpack Core SplashScreen**, **Android 14/15 Predictive Back** (`OnBackPressedCallback`), **Android 15 Edge-to-Edge (`LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS`)**, **WebView Renderer Priority Protection**, **CompanionDeviceManager** Bluetooth pairing (`associateObdCompanion`), **Native Android & Chrome PWA App Shortcuts**, W3C **Screen Wake Lock** auto-reacquire, and **Google Gemini 4 (`gemini-4-hydrogen`)** with live **Google Search Grounding**.
- **Signing:** Configure `android/keystore.properties` locally (gitignored) or GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) and push a tag (`git tag v21.0.0 && git push origin v21.0.0`) to build a signed **Play Store `.aab`** automatically via `.github/workflows/android-release.yml`.
- **Google Play Billing:** Install `@revenuecat/purchases-capacitor`, set `REVENUECAT_PUBLIC_ANDROID_KEY`, `REVENUECAT_SECRET_KEY`, and `REVENUECAT_WEBHOOK_AUTH_SECRET` on your cloud backend, and create `leafpulse_pro_monthly`, `leafpulse_pro_annual`, and `leafpulse_pro_lifetime` products in Google Play Console.
- **Privacy Policy URL:** Point Google Play Console's Privacy Policy field to `https://ais-pre-wuiq4b4drtln5lvydn5jul-747009300878.us-west2.run.app/privacy.html` (or your custom domain `/privacy.html`).
