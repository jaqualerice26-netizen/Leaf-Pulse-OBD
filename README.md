# LeafPulse OBD (v8.1)

A Tesla-clean, LeafSpy-depth battery diagnostics, BMS tamper audit, and live telemetry app for every Nissan Leaf (**2011–2025 ZE0 / AZE0 / ZE1 24, 30, 40 & 62 kWh**).

---

## Download & Install (Free — Zero Store Fees)

### 1. Android Native App (Direct APK — Recommended, Zero Chrome Flags)
Download the compiled native Android APK directly (6.4 MB, signed, ready to install):
- **Direct 1-Tap Download (GitHub Pages):** https://jaqualerice26-netizen.github.io/Leaf-Pulse-OBD/downloads/LeafPulse-v8.1-android.apk
- **Mirror (GitHub Raw):** https://github.com/jaqualerice26-netizen/Leaf-Pulse-OBD/raw/main/downloads/LeafPulse-v8.1-android.apk
- Uses native `@capacitor-community/bluetooth-le` + `CapacitorHttp` (no Chrome Web Bluetooth flags, no ABRP CORS issues).
- Simply download `LeafPulse-v8.1-android.apk` on your Android phone and tap to install.

### 2. Instant Web App / PWA (Android Chrome — 1-Tap Home Screen Install)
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

## Key Capabilities (v8.1)
- **Subtle Contextual Learning (`js/learn.js`)**: Clean Cockpit HUD for everyday drivers with whisper-quiet `?` tap-to-learn drawers explaining SOH, Hx, Cell Spread, Voltage Sag, BMS Audits, and CAN/UDS details.
- **Automated BMS-Reset & Pack-Fraud Detector + Vector PDF**: Cross-checks SOH vs Hx conductance, peak under-load voltage sag, VIN vs LBC frame length (`41B`/`43B`/`53B`), and `0x5C5` odometer (`km`/`mi`) vs VCM charge counts (`221203`/`221205`).
- **6-ECU Fault Scanner & Safe Clearer**: Scans and clears LBC, VCM, Charger, Inverter, ABS, and BCM with UDS deduplication, `10C0 → 1003 → 1081` session unlock, and inline `7F 14 78` + delayed `54` confirmation handling.
- **ABRP Live Telemetry Bridge (`js/abrp.js`)**: Streams live SOC, SOH, power, speed, temps, odometer, and GPS with exponential dead-zone backoff.
- **Adapter Silicon Detection & Auto-Fallback**: Automatically unlocks 2–3× faster polling on STN / vLinker / OBDLink adapters (`AT FC SD 30 00 08`) with automatic fallback to `30 00 20` if a phone drops 2 consecutive `2102` cell bursts.
- **120-Second Live Load & Voltage-Sag Graph + 96-Cell Touch-Scrubber + Raw CAN Console**.
