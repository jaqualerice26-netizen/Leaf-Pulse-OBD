// LeafPulse v10.0 — Subtle Contextual Learning Glossary
// Plain-English explanations on tap, with optional Power-User CAN/UDS details tucked underneath.

export const LEARN_TOPICS = {
  soh: {
    title: 'Battery Health (SOH & Ah)',
    subtitle: 'How much original energy capacity your battery still holds',
    plain: 'State of Health (SOH) compares your battery\'s current usable capacity (Amp-hours) to when it rolled out of the factory. Think of it as the size of your fuel tank today versus brand new.',
    guide: '80%+ is strong. 65–79% is typical mid-life wear for older Leafs. Under 60% means short local range — check Cell Spread and Peak Load Sag to see if one weak cell is dragging the whole pack down.',
    tech: 'Read directly from LBC (79B → 7BB) PID 2161 bytes 4–5 (SOH / 100) and bytes 14–17 (Ah / 10000). Falls back to 2101 Ah ÷ nominal Ah (66.0 Ah 24 kWh, 80.0 Ah 30 kWh) only if the LBC rejects 2161 with NRC 7F 21.'
  },
  hx: {
    title: 'Conductance (Hx)',
    subtitle: 'Internal resistance & how easily the battery delivers power',
    plain: 'Hx measures how freely electricity flows inside the pack. As cells age, internal resistance rises and Hx drops — causing more heat, slower fast-charging, and steeper range drop in winter or highway driving.',
    guide: 'Healthy packs track near their SOH (70–100%+). If SOH reads 90%+ while Hx is below 65%, the battery computer (BMS) may have been recently reset to hide degradation.',
    tech: 'LBC PID 2161 bytes 2–3 ÷ 100 (or 2101 d[26..27] ÷ 100 on ZE0/AZE0). Used alongside SOH and Peak Load Sag in LeafPulse\'s BMS Tamper & Integrity Audit.'
  },
  spread: {
    title: '96-Cell Spread & Pack Map',
    subtitle: 'Difference between the strongest and weakest cell pair',
    plain: 'Your Leaf pack is built from 96 cell pairs wired in series. Like links in a chain, the lowest cell decides when the car hits Turtle Mode. Cell Spread is simply (Highest cell − Lowest cell) in millivolts.',
    guide: 'Under 30 mV at rest is healthy and balanced. 30–60 mV is mild wear. Over 80–100 mV under acceleration (or at low SOC) points to one or more weak modules.',
    tech: 'LBC PID 2102 returns 96 big-endian 16-bit mV readings (194 bytes). LeafPulse masks 0xFFFF/invalid slots rather than dropping the frame and maps cells into physical Left (1–24), Right (25–48), and Rear (49–96) stacks.'
  },
  shunts: {
    title: 'Active Balancing Shunts',
    subtitle: 'Purple bars showing cells being gently bled down to match',
    plain: 'When one cell sits slightly higher than its neighbors, the battery computer turns on a tiny resistor ("shunt") across that cell to bleed off a trickle of energy so all 96 cells stay even.',
    guide: 'Seeing purple bars near full charge or after parking is completely normal — it means the Leaf\'s BMS is actively caring for the pack.',
    tech: 'LBC PID 2106 returns 12 bytes (96 bits, LSB of byte 0 = Cell #1). All-FF responses are discarded as unsupported/invalid.'
  },
  sag: {
    title: 'Peak Load Sag & Live Graph',
    subtitle: 'How weak cells reveal themselves under throttle',
    plain: 'A failing cell can look totally normal while parked, then suddenly plunge when you accelerate onto a highway. LeafPulse automatically latches your worst cell spread whenever pack draw reaches 15 A or more.',
    guide: 'Under 45 mV sag at 60+ A is rock solid. 80+ mV sag at moderate load (<80 A) warns of high-resistance weak cells that can trigger sudden range drops in cold weather.',
    tech: 'Latched inside buildSnapshot() when validCount ≥ 90 and |amps| ≥ 15 A. The 120-second sparkline overlays kW load, Pack Voltage, and live Cell Spread (mV) at full poll cadence.'
  },
  ready_state: {
    title: 'Vehicle Power States',
    subtitle: 'OFF · IGN ON · READY · CHARGING',
    plain: 'Leafs have two "ON" modes. Pressing Start WITH the brake closes the high-voltage contactors (READY to drive). Pressing Start TWICE without the brake turns computers ON while keeping the high-voltage pack disconnected (IGN ON).',
    guide: 'To clear fault codes safely, unplug the charger and use IGN ON (amber pill). LeafPulse debounces HV current for 3 consecutive frames so sensor drift never falsely triggers CHARGING.',
    tech: 'Authoritative READY/IGN_ON comes from CAR-CAN 0x11A (byte 1 bit 6 = 0x40) and wheel speed 0x284 (>1.5 km/h). EV-CAN-only adapters use 3-frame debounced HV amps (≤ −2.2 A charging, ≥ +1.4 A ready). Never inferred from 12V AT RV.'
  },
  adaptive_trip: {
    title: 'Adaptive Trip & Geo-Pin Range Intelligence',
    subtitle: 'Real-world local range learned from your weather, hills & driving style',
    plain: 'Nissan\'s dashboard "Guess-O-Meter" wildly over-promises in winter or uphill commutes. LeafPulse quietly watches net battery energy (including regenerative braking recovery), outdoor temperature, your speed mix, and elevation changes across every completed drive to predict true local miles — and predicts your exact arrival % at Home or Work.',
    guide: 'Pin your Home and Work once using 1-tap pins. LeafPulse ignores brief traffic lights so stop-and-go errands count as one real drive, then auto-finishes and learns the route the moment you arrive at a saved pin (or plug in to charge). Tap "Use Smart Range on Cockpit" to make the main hero range match your real local conditions.',
    tech: 'Integrates signed pack power (discharge − regen) via 0x284 wheel speed or EV-CAN GPS fallback, samples 0x54C ambient temp (or silent Open-Meteo weather when unavailable), smooths GPS altitude with a 2.5 m hysteresis deadband, and maintains per-VIN EWMA buckets across 5 temperature bands (<35°F to >92°F), city/mixed/highway regimes, and directional pin corridors (e.g. home→work).'
  },
  bms_audit: {
    title: 'BMS-Reset & Pack Integrity Audit',
    subtitle: 'Automated pre-purchase tamper detection',
    plain: 'Some sellers reset a Leaf\'s battery computer before selling so the dashboard temporarily shows 12 bars and 95%+ health — even though the physical cells are worn out. LeafPulse cross-checks hidden physics signals that a reset cannot fake.',
    guide: 'CLEAN means SOH, internal resistance (Hx), load sag, VIN year, and charge history all agree. TAMPER ALERT flags impossible gaps (like 90% SOH with 55% Hx, or heavy load sag on a "like-new" pack).',
    tech: 'Audits: (1) SOH vs Hx divergence (SOH > 85% & Hx < 65% or gap ≥ 28 pts), (2) Peak Load Sag ≥ 80 mV at ≤ 80 A despite SOH ≥ 80%, (3) VIN model year vs 2101 frame length (41B/43B/53B), and (4) 0x5C5 odometer vs VCM 221203/221205 charge totals.'
  },
  dtc_clear: {
    title: 'Multi-ECU Fault Codes & Clearing',
    subtitle: 'Scanning and safely clearing all 6 Nissan Leaf computers',
    plain: 'Your Leaf runs six separate modules (Battery, Vehicle Controller, Charger, Inverter, ABS, and Body Computer). Many codes are harmless "low 12V battery" hiccups that stay stored until cleared.',
    guide: 'Unplug the charger, put the car in IGN ON (Start 2× without brake), tap Scan All 6 ECUs, then tap Clear Faults twice to confirm. Always re-scan afterward to confirm the code did not return.',
    tech: 'Targets 79B/7BB (LBC), 797/79A (VCM), 792/793 (CHG), 784/78C (INV), 740/760 (ABS), 745/765 (BCM). Drops priority-0 shadow DTCs, unlocks via 10C0 → 1003 → 1081, handles inline 7F 14 78 Response Pending + delayed 0x54 confirmation, and only purges ECUs returning 0x54.'
  },
  abrp: {
    title: 'ABRP Live Telemetry Bridge',
    subtitle: 'Real-time range & charger routing in A Better Route Planner',
    plain: 'ABRP uses your live battery %, health, speed, and temperature to predict arrival charge down to 1% on road trips — updating automatically if headwinds, hills, or heater use change your consumption.',
    guide: 'You need two free keys: (1) your personal ABRP User Token (ABRP → Settings → Car → Live Data → Link Generic) and (2) an Iternio Telemetry API Key (free via contact@iternio.com). Paste both and tap Enable.',
    tech: 'Sends URL-encoded api_key + token + tlm JSON (no custom Authorization header, avoiding CORS preflights in browser PWA mode; routes via native CapacitorHttp on Android/iOS) every 6 s with exponential backoff (6 s → 120 s).'
  },
  adapter: {
    title: 'Multi-Transport Adapters & Fast Polling',
    subtitle: 'Native BLE 4.0+, Bluetooth Classic SPP, Wi-Fi TCP & STN auto-fallback',
    plain: 'LeafPulse Native connects directly to BLE 4.0+ dongles (LELink², vLinker, OBDLink CX), classic Bluetooth 2.0/3.0 ELM327/OBDLink LX/MX adapters, and Wi-Fi ELM327 dongles — with zero Chrome flags. High-speed STN adapters automatically poll 2–3× faster, and step back to safe timing if a phone drops bursts.',
    guide: '2018+ ZE1 owners using LELink²: never enable LELink² "Zero Power Mode" — it can lock the dongle off until plugged into an older 2011–2017 Leaf. Open Switch Adapter in Tools to pick BLE (with live RSSI), BT Classic, or Wi-Fi.',
    tech: 'Android requests BLE CONNECTION_PRIORITY_HIGH (11.25–15 ms interval), native RFCOMM SPP (00001101) with insecure fallback, or raw TCP_NODELAY (192.168.0.10:35000). Queries AT I + clone-safe ST I during initCan(); STN1110/2120/2255 uses AT FC SD 30 00 08 with auto-fallback to 30 00 20 on 2 dropped 2102 bursts.'
  },
  service_backup: {
    title: 'Read-First Service Utilities & Backups',
    subtitle: 'Hardware-verified backup before any future write routine',
    plain: 'Before ever re-learning TPMS sensors or changing car settings, pros always save a backup copy of your car\'s module IDs and firmware. LeafPulse stores raw hex alongside decoded IDs so you can verify everything on real hardware first.',
    guide: 'Tap Read Firmware & TPMS IDs, inspect the 745/765 exchange in Raw CAN Console, and tap Export JSON Backup to archive a copy for this VIN.',
    tech: 'Reads UDS/Nissan identification (2183 / 22F187 / 22F194) across all 6 ECUs and strict BCM UDS 22C001 (62 C0 01, never BCM 2102). Backups are flagged writeProtected until verified against live 745/765 frames. Live tire pressure polling remains strictly CAR-CAN 0x385.'
  }
};
