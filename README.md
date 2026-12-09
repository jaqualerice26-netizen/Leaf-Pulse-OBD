# LeafPulse OBD (v11.0 — Autonomous EV Platform, LeafMind Co-Pilot & Native Tactile Motion)

A Tesla-clean, LeafSpy-depth battery diagnostics, BMS tamper audit, offline LeafMind AI co-pilot, and live multi-transport telemetry app for every Nissan Leaf (**2011–2025 ZE0 / AZE0 / ZE1 24, 30, 40 & 62 kWh**).

---

## Download & Install (Free — Zero Store Fees)

### 1. Android Native App (Direct APK — Recommended, Zero Chrome Limits)
Download the compiled native Android APK directly (signed, ready to install):
- **Direct 1-Tap Download (GitHub Pages):** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/downloads/LeafPulse-v11.0-android.apk
- **Mirror (GitHub Raw):** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/raw/main/downloads/LeafPulse-v11.0-android.apk
- **3 Native Transports Built In:** BLE 4.0+ (with `CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`).
- **Native O-Haptics & Gesture UX:** Hardware Android LRA haptics (`CLOCK_TICK`, `CONTEXT_CLICK`, `CONFIRM`, `REJECT`) backed by `VIBRATE` permission, transparent edge-to-edge status/navigation bar fade, gliding 5-tab dock pill, horizontal tab swipe, hold-to-scrub gesture arbiter across the 120s Voltage-Sag chart and 96-cell HiDPI Pack chart, swipe-to-dismiss sheets, and Android back-gesture stack.
- **LeafMind Local Co-Pilot & Knowledge Vault:** Offline `blink-8M` int8 engine over 312 zero-fluff Nissan Leaf cards fused with live CAN telemetry, voice input/readout, and 1-tap actions.
- **Adaptive Trip & Geo-Pin Range Intelligence:** Signed energy integration (counts regenerative braking), Home / Work / Charger / Custom Geo-Pins with false-stop-immune completion & elevation-adjusted Arrival SOC % forecasts, 5-band weather learning, and automatic EV-CAN GPS fallback.
- Simply download `LeafPulse-v11.0-android.apk` on your Android phone and tap to install.

### 2. Instant Web App / PWA (Browser Fallback)
Open directly in Chrome on Android:
- **Live URL:** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/
- Tap the green **Install** button in the top bar (or Chrome menu → *Add to Home screen*).

### 3. iPhone / iOS Native App (Capacitor Xcode Project Included)
The native iOS Capacitor project is already scaffolded in `ios/` with Bluetooth LE & GPS permissions configured:
```bash
npm install
npm run cap:ios
npx cap open ios
```
Sign with a free Apple ID in Xcode to install directly on your own iPhone (\$0), or archive for App Store distribution later.

---

## Key Capabilities (v11.0)
- **LeafMind Chat & Voice Co-Pilot (`ai/copilot-engine.js`)**: Ask by text or voice about true range, Geo-Pin arrivals, BMS tampering, active DTCs, recalls, or winter efficiency with live telemetry correlation and 1-tap actions.
- **Apple / OnePlus Tactile Cockpit & Scrubbers:** Tap instrument cards to cycle secondary telemetry, short-tap tiles for quick insights or long-press for live-value widget pickers, hold-and-scrub the 120s Voltage-Sag sparkline or 96-cell chart/map with crisp LRA tick haptics, and swipe between tabs.
- **Adaptive Trip & Geo-Pin Range Forecast (`js/trip.js`)**: Learns your specific Leaf per weather band (`<35°F` to `>92°F`), city/highway speed mix, regen recovery %, and hills — predicting true local miles and exact Arrival SOC % for saved **Home**, **Work**, and custom Geo-Pins.
- **Native Multi-Transport Connection Hub (`LeafNativeTransportPlugin.java` + `js/ble-transport.js`)**: Connect via BLE 4.0+ (live RSSI scan + Android high-priority 11–15 ms link), Bluetooth Classic RFCOMM SPP (paired ELM327/OBDLink LX/MX), or Wi-Fi TCP (`TCP_NODELAY`), with direct saved-device reconnect.
- **Native Android Export & Cockpit Ergonomics**: Native Android `FileProvider` Share/Save sheet for Dealership PDF Reports, 96-cell CSVs, GPS Trip CSVs, and Service Backups; native `FLAG_KEEP_SCREEN_ON` wake lock; configurable **80% / 90% Charge Target Chime** + live `+kWh added` charge tracker.
- **Automated BMS-Reset & Pack-Fraud Detector + Vector PDF**: Cross-checks SOH vs Hx conductance, peak under-load voltage sag, VIN vs LBC frame length (`41B`/`43B`/`53B`), and `0x5C5` odometer (`km`/`mi`) vs VCM charge counts (`221203`/`221205`).
- **6-ECU Fault Scanner & Safe Clearer**: Scans and clears LBC, VCM, Charger, Inverter, ABS, and BCM with UDS deduplication, `10C0 → 1003 → 1081` session unlock, and inline `7F 14 78` + delayed `54` confirmation handling.
- **ABRP Live Telemetry Bridge (`js/abrp.js`)** + **Adapter Silicon Detection & Auto-Fallback** + **120s Voltage-Sag Graph + 96-Cell Touch-Scrubber + Raw CAN Console**.
