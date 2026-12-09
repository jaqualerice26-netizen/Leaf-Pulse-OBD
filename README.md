# LeafPulse OBD (v9.0 — Native Liberation)

A Tesla-clean, LeafSpy-depth battery diagnostics, BMS tamper audit, and live multi-transport telemetry app for every Nissan Leaf (**2011–2025 ZE0 / AZE0 / ZE1 24, 30, 40 & 62 kWh**).

---

## Download & Install (Free — Zero Store Fees)

### 1. Android Native App (Direct APK — Recommended, Zero Chrome Limits)
Download the compiled native Android APK directly (signed, ready to install):
- **Direct 1-Tap Download (GitHub Pages):** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/downloads/LeafPulse-v9.0-android.apk
- **Mirror (GitHub Raw):** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/raw/main/downloads/LeafPulse-v9.0-android.apk
- **3 Native Transports Built In:** BLE 4.0+ (with `CONNECTION_PRIORITY_HIGH` + live RSSI scanner), **Bluetooth Classic RFCOMM SPP** (OBDLink LX/MX, Veepeak, BAFX, ELM327 v1.5), and **Wi-Fi ELM327 TCP** (`192.168.0.10:35000`).
- **True Native Android Integration:** Native `FileProvider` Share/Save for PDF Reports & CSVs, native `FLAG_KEEP_SCREEN_ON`, zero-CORS `CapacitorHttp` for ABRP, and direct saved-device auto-reconnect with zero Chrome flags.
- Simply download `LeafPulse-v9.0-android.apk` on your Android phone and tap to install.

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

## Key Capabilities (v9.0)
- **Native Multi-Transport Connection Hub (`LeafNativeTransportPlugin.java` + `js/ble-transport.js`)**: Connect via BLE 4.0+ (live RSSI scan + Android high-priority 11–15 ms link), Bluetooth Classic RFCOMM SPP (paired ELM327/OBDLink LX/MX), or Wi-Fi TCP (`TCP_NODELAY`), with direct saved-device reconnect.
- **Native Android Export & Cockpit Ergonomics**: Native Android `FileProvider` Share/Save sheet for Dealership PDF Reports, 96-cell CSVs, GPS Trip CSVs, and Service Backups; native `FLAG_KEEP_SCREEN_ON` wake lock; configurable **80% / 90% Charge Target Chime** + live `+kWh added` charge tracker; live `Wh/mi` efficiency & GPS elevation (`ft` + `Alt_m` CSV).
- **Subtle Contextual Learning (`js/learn.js`)**: Clean Cockpit HUD for everyday drivers with whisper-quiet `?` tap-to-learn drawers explaining SOH, Hx, Cell Spread, Voltage Sag, BMS Audits, Multi-Transport Adapters, and CAN/UDS details.
- **Automated BMS-Reset & Pack-Fraud Detector + Vector PDF**: Cross-checks SOH vs Hx conductance, peak under-load voltage sag, VIN vs LBC frame length (`41B`/`43B`/`53B`), and `0x5C5` odometer (`km`/`mi`) vs VCM charge counts (`221203`/`221205`).
- **6-ECU Fault Scanner & Safe Clearer**: Scans and clears LBC, VCM, Charger, Inverter, ABS, and BCM with UDS deduplication, `10C0 → 1003 → 1081` session unlock, and inline `7F 14 78` + delayed `54` confirmation handling.
- **ABRP Live Telemetry Bridge (`js/abrp.js`)**: Streams live SOC, SOH, power, speed, temps, odometer, and GPS elevation via native `CapacitorHttp` with exponential dead-zone backoff.
- **Adapter Silicon Detection & Auto-Fallback**: Automatically unlocks 2–3× faster polling on STN / vLinker / OBDLink adapters (`AT FC SD 30 00 08`) with automatic fallback to `30 00 20` if a phone drops 2 consecutive `2102` cell bursts.
- **120-Second Live Load & Voltage-Sag Graph + 96-Cell Touch-Scrubber + Raw CAN Console**.
