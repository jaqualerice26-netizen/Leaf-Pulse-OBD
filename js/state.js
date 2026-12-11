// LeafPulse v11.0 — Constants, Reactive State, Native Semantic Haptics, Trip Intelligence & System 1

import { createSystem1State } from '../ai/system1.js';

export const APP_VERSION = 'v11.0';
export const LBC_REQ_ID = '79B';
export const LBC_RESP_ID = '7BB';
export const RAW_CAN_LOG_MAX = 120;
export const GRAPH_WINDOW_SEC = 120;

export const ECU_TARGETS = [
  { name: 'LBC', req: '79B', resp: '7BB' },
  { name: 'VCM', req: '797', resp: '79A' },
  { name: 'CHG', req: '792', resp: '793' },
  { name: 'INV', req: '784', resp: '78C' },
  { name: 'ABS', req: '740', resp: '760' },
  { name: 'BCM', req: '745', resp: '765' }
];

export const PACK_SPECS = {
  ze0_24:  { id: 'ze0_24',  label: '2011-12 ZE0 24 kWh',    ahMax: 66.0,  kwhUsable: 21.3, reserveKwh: 1.18, ecoEff: 3.5, drvEff: 3.1, l2NetKw: 3.3, ze1: false, yrMin: 2011, yrMax: 2012, abrpModel: 'nissan:leaf:11:24:other' },
  aze0_24: { id: 'aze0_24', label: '2013-17 AZE0 24 kWh',   ahMax: 66.0,  kwhUsable: 21.3, reserveKwh: 1.15, ecoEff: 3.7, drvEff: 3.3, l2NetKw: 6.0, ze1: false, yrMin: 2013, yrMax: 2017, abrpModel: 'nissan:leaf:13:24:other' },
  aze0_30: { id: 'aze0_30', label: '2016-17 AZE0 30 kWh',   ahMax: 80.0,  kwhUsable: 28.0, reserveKwh: 1.30, ecoEff: 3.6, drvEff: 3.2, l2NetKw: 6.0, ze1: false, yrMin: 2016, yrMax: 2017, abrpModel: 'nissan:leaf:16:30:other' },
  ze1_40:  { id: 'ze1_40',  label: '2018+ ZE1 40 kWh',      ahMax: 115.4, kwhUsable: 38.0, reserveKwh: 1.60, ecoEff: 3.7, drvEff: 3.3, l2NetKw: 6.0, ze1: true,  yrMin: 2018, yrMax: 2026, abrpModel: 'nissan:leaf:18:40:other' },
  ze1_62:  { id: 'ze1_62',  label: '2019+ ZE1 Plus 62 kWh', ahMax: 176.0, kwhUsable: 58.0, reserveKwh: 2.10, ecoEff: 3.4, drvEff: 3.0, l2NetKw: 6.0, ze1: true,  yrMin: 2019, yrMax: 2026, abrpModel: 'nissan:leaf:19:62:other' }
};

export const VIN_YEAR_MAP = {
  'B': 2011, 'C': 2012, 'D': 2013, 'E': 2014, 'F': 2015, 'G': 2016, 'H': 2017,
  'J': 2018, 'K': 2019, 'L': 2020, 'M': 2021, 'N': 2022, 'P': 2023, 'R': 2024, 'S': 2025, 'T': 2026
};

export const LEAF_DTC_MAP = {
  'P0A1F': 'Battery Energy Control Module (LBC) Internal Fault',
  'P0AA6': 'HV Battery Voltage System Isolation / Leakage Fault',
  'P3049': 'Cell Controller ASIC 1 Voltage Sense Fault',
  'P304A': 'Cell Controller ASIC 2 Voltage Sense Fault',
  'P304B': 'Cell Controller ASIC 3 Voltage Sense Fault',
  'P304C': 'Cell Controller ASIC 4 Voltage Sense Fault',
  'P304D': 'Cell Controller ASIC 5 Voltage Sense Fault',
  'P304E': 'Cell Controller ASIC 6 Voltage Sense Fault',
  'P304F': 'Cell Controller ASIC 7 Voltage Sense Fault',
  'P3050': 'Cell Controller ASIC 8 Voltage Sense Fault',
  'P3051': 'Cell Controller ASIC 9 Voltage Sense Fault',
  'P3052': 'Cell Controller ASIC 10 Voltage Sense Fault',
  'P3053': 'Cell Controller ASIC 11 Voltage Sense Fault',
  'P3054': 'Cell Controller ASIC 12 Voltage Sense Fault',
  'P3055': 'Cell Controller ASIC 1 Communication / Mux Fault',
  'P3056': 'Cell Controller ASIC 2 Communication / Mux Fault',
  'P3057': 'Cell Controller ASIC 3 Communication / Mux Fault',
  'P3058': 'Cell Controller ASIC 4 Communication / Mux Fault',
  'P3059': 'Cell Controller ASIC 5 Communication / Mux Fault',
  'P305A': 'Cell Controller ASIC 6 Communication / Mux Fault',
  'P305B': 'Cell Controller ASIC 7 Communication / Mux Fault',
  'P305C': 'Cell Controller ASIC 8 Communication / Mux Fault',
  'P305D': 'Cell Controller ASIC 9 Communication / Mux Fault',
  'P305E': 'Cell Controller ASIC 10 Communication / Mux Fault',
  'P305F': 'Cell Controller ASIC 11 Communication / Mux Fault',
  'P3060': 'Cell Controller ASIC 12 Communication / Mux Fault',
  'P3061': 'LBC Cell Voltage Sensor Open / Short Circuit',
  'P3062': 'LBC Cell Voltage / Temperature Sense Circuit',
  'P30FD': 'LBC HV Contactor / Precharge Status Fault',
  'P3102': 'Li-Ion Battery Controller (LBC) Comm Fault',
  'P312F': 'HV Battery Pack Isolation / Leakage Fault',
  'P3170': 'On-Board Charger Internal Circuit Fault',
  'P3171': 'On-Board Charger High-Voltage / Thermal Fault',
  'P3173': 'On-Board Charger AC Input / Rectifier Fault',
  'P3176': 'Inverter / VCM Discharge Fault',
  'P31E7': 'HV System Interlock / Service Plug Open',
  'P33D5': 'LBC Current Sensor / Shunt Calibration Fault',
  'P33DF': 'LBC Cell Balancing Circuit Fault',
  'P33E0': 'LBC Cell Over-Voltage Protection Fault',
  'P33E1': 'LBC Cell Under-Voltage Protection Fault',
  'P33E6': 'LBC Battery Module Temperature Sensor Fault',
  'P33E7': 'LBC Weak / Imbalanced Cell Module Detected',
  'P33ED': 'LBC Internal Memory / Checksum Fault',
  'P33EE': 'LBC Sub-CPU / Watchdog Fault',
  'B2801': 'On-Board Charger Internal Power Supply Fault',
  'B2802': 'On-Board Charger AC Input Voltage Sensor Fault',
  'B2803': 'On-Board Charger DC Output Voltage Sensor Fault',
  'B2813': 'On-Board Charger Cooling / Thermal Sensor Fault',
  'B2814': 'On-Board Charger Power Stage Over-Temp Fault',
  'B2820': 'On-Board Charger Relay / Contactor Control Fault',
  'B2821': 'On-Board Charger Precharge / Inrush Circuit Fault',
  'B2827': 'On-Board Charger PFC Converter Fault',
  'B2830': 'On-Board Charger DC-DC Stage Fault',
  'B2840': 'On-Board Charger / PDM AC Charge Interrupt Fault',
  'B2850': 'Power Delivery Module (PDM) / Charger Circuit Fault',
  'B2880': 'On-Board Charger Control Pilot / Proximity Fault',
  'B28A0': 'On-Board Charger Internal Comm / Gate Driver Fault',
  'B28B0': 'On-Board Charger HV Output Isolation / Relay Fault',
  'B2900': 'Quick Charge (CHAdeMO) Contactor / Relay Fault',
  'B2902': 'Quick Charge (CHAdeMO) CAN / Handshake Fault',
  'B2980': 'Charge Port Lock / Proximity Detection Fault',
  'B29A0': 'On-Board Charger HV Interlock / Cover Switch Fault',
  'B29C1': 'EVSE / Charge Port Pilot Signal Circuit Fault',
  'C1109': 'Battery Voltage / ABS Supply Fault',
  'C1711': 'BCM Missing TPMS Wheel Sensor Signal',
  'U1000': 'CAN Communication Circuit Fault (Often Low 12V Battery)',
  'U1908': 'Charger EV-CAN Communication Timeout',
  'U190A': 'Charger VCM Message Timeout',
  'U190B': 'Charger LBC Message Timeout',
  'U1910': 'Charger CAN Bus Off / Lost Comm'
};

export const UDS_NRC_MAP = {
  0x10: 'General reject from ECU',
  0x11: 'Service not supported on this ECU firmware',
  0x12: 'Sub-function or local identifier not supported',
  0x13: 'Incorrect message length or payload format',
  0x22: 'Conditions not correct (shift to Park 0 mph, unplug charger, use IGN ON)',
  0x24: 'Request sequence error (re-open ECU extended session)',
  0x31: 'Request out of range (PID/DID unavailable on this trim)',
  0x33: 'Security access denied (ECU locked with seed-key 0x27)',
  0x35: 'Security key rejected by ECU',
  0x36: 'Exceeded security attempts — cycle IGN OFF/ON',
  0x37: 'Required time delay not expired — wait 10s',
  0x72: 'General programming / EEPROM write failure',
  0x78: 'Response pending (ECU still processing)',
  0x7E: 'Sub-function not supported in active diagnostic session',
  0x7F: 'Service not supported in active diagnostic session'
};

export function formatUdsFailureDiagnostic(svc = 0x30, nrc = 0x10, ecuLabel = 'ECU') {
  const svcHex = (Number(svc) & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  const nrcHex = (Number(nrc) & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  const detail = UDS_NRC_MAP[nrc] || `Negative response code 0x${nrcHex}`;
  return `${ecuLabel} rejected (7F ${svcHex} ${nrcHex}): ${detail}`;
}

export const KNOWN_PROFILES = [
  { name: 'LELink (FFE0)', service: 0xffe0, rx: 0xffe1, tx: 0xffe1 },
  { name: 'OBD BLE (FFF0)', service: 0xfff0, rx: 0xfff1, tx: 0xfff2 },
  { name: 'Vgate (18F0)',   service: 0x18f0, rx: 0x2af0, tx: 0x2af1 },
  { name: 'Nordic UART',    service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', rx: '6e400003-b5a3-f393-e0a9-e50e24dcca9e', tx: '6e400002-b5a3-f393-e0a9-e50e24dcca9e' },
  { name: 'Custom UART',    service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', rx: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', tx: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  { name: 'ISSC / Vgate / vLinker', service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', rx: '49535343-1e4d-4bd9-ba61-23c647249616', tx: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
  { name: 'OBD BLE Alt (FFF0)', service: 0xfff0, rx: 0xfff2, tx: 0xfff1 }
];
export const OBD_BLE_SERVICES = [...new Set(KNOWN_PROFILES.map(p => p.service))];

export const WIDGET_CATALOG = {
  power_split:   { title: 'POWER SPLIT',   label: 'Live Amp Breakdown' },
  pack_outlook:  { title: 'PACK OUTLOOK',  label: 'Degradation & Realistic Verdict' },
  cell_summary:  { title: 'CELL BALANCE',  label: '96-Cell Spread & Balance Status' },
  charge_timers: { title: 'CHARGE TIMERS', label: '80% / 100% & Onboard Charger Curve' },
  smart_trip:    { title: 'SMART RANGE',   label: 'Local Weather, Terrain & Pin Forecast' }
};

export const TILE_CATALOG = {
  soh:     { label: 'Battery Health' },
  spread:  { label: 'Cell Spread' },
  v12:     { label: '12V Aux' },
  gids:    { label: 'Energy GIDs' },
  hx:      { label: 'Conductance Hx' },
  temp:    { label: 'Pack Temp' },
  dashMi:  { label: 'Trip Average' },
  localMi: { label: 'True Local Range' },
  whMi:    { label: 'Consumption Wh/mi' },
  odo:     { label: 'Odometer' },
  qc:      { label: 'Quick Charges' },
  l1l2:    { label: 'L1/L2 Charges' },
  sag:     { label: 'Peak Load Sag' }
};

export const DEFAULT_LAYOUT = {
  slotA: 'power_split',
  slotB: 'pack_outlook',
  tile1: 'soh',
  tile2: 'spread',
  tile3: 'v12'
};

export function storageGet(key, fallback = null) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const v = localStorage.getItem(key);
    return v !== null ? v : fallback;
  } catch (e) {
    return fallback;
  }
}

export function storageSet(key, val) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, val);
  } catch (e) {}
}

export function storageRemove(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch (e) {}
}

function parseJsonSafe(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function defaultCanPower() {
  return {
    heaterW: 0, acW: 0, auxW: 0,
    outTempF: null, cabinTempF: null,
    speedKph: 0, lastSpeedMs: 0,
    brakeBar: 0, lastBrakeMs: 0,
    hasLiveBrakePressure: false,
    isReady11A: false, last11AMs: 0, shifter11A: null,
    gids5BC: null, last5BCMs: 0,
    hasLiveCan: false
  };
}

function defaultEcuCapabilities() {
  return {
    bcm: {
      probed: false,
      sessionOk: false,
      ioMode: null, // 'kwp30' | 'uds2f' | null
      winAllSupported: null,
      customSupported: null,
      tpmsSupported: null,
      lastNrc: null,
      lastDiag: ''
    },
    vsp: {
      probed: false,
      writable: null,
      lastNrc: null,
      lastDiag: ''
    },
    epb: {
      probed: false,
      supported: null,
      securityRequired: false,
      lastNrc: null,
      lastDiag: ''
    }
  };
}

function defaultVehicleStats() {
  return {
    odo: null,
    qc: null,
    l1l2: null,
    peakSpread: 0,
    peakSpreadAmps: 0,
    peakWeakIdx: 0
  };
}

function defaultAdapterInfo() {
  return {
    chip: 'standard',
    label: 'ELM327 / Standard',
    isFastStn: false,
    downgraded: false,
    fcStMin: '20',
    cmdDelayMs: 30,
    pollTargetMs: 400,
    rawAti: '',
    rawSti: ''
  };
}

export const state = {
  activeTab: 'overview',
  sagScrubIdx: -1,
  instFlip: { kwh: 0, volt: 0, amps: 0 },
  tileFlip: { tile1: 0, tile2: 0, tile3: 0 },

  layout: Object.assign({}, DEFAULT_LAYOUT, parseJsonSafe(storageGet('lp_v5_layout'), {})),
  heroUnit: storageGet('lp_hero_unit', 'pct'),
  bleMode: storageGet('lp_ble_mode', 'auto'),
  transportMode: storageGet('lp_transport_mode', 'ble'), // 'ble' | 'classic' | 'wifi'
  wifiHost: storageGet('lp_wifi_host', '192.168.0.10'),
  wifiPort: parseInt(storageGet('lp_wifi_port', '35000'), 10) || 35000,
  chargeTargetPct: parseInt(storageGet('lp_charge_target', '0'), 10) || 0, // 0=Off | 80 | 90
  chargeAlertFired: false,
  chargeSession: { active: false, startKwh: null, addedKwh: 0 },
  effMode: storageGet('lp_eff_mode', 'eco'),
  odoUnit: storageGet('lp_odo_unit', 'auto'), // 'auto' | 'km' | 'mi'
  customEff: parseFloat(storageGet('lp_custom_eff', '3.5')),
  learnedEff: parseFloat(storageGet('lp_learned_eff', '3.5')),
  selectedProfile: storageGet('lp_profile', 'auto'),

  detectedSpec: PACK_SPECS.ze0_24,
  vehicleVin: null,
  vehicleYear: null,
  vehicleChassis: null,
  lastFrameLen: null, // 41 | 43 | 53

  tripData: Object.assign(
    { miles: 0, netKwhUsed: 0, lastTickMs: null, lastSpeedKph: 0 },
    parseJsonSafe(storageGet('lp_trip_v52'), {})
  ),

  // Adaptive Trip, Local Weather & Geo-Pin Intelligence (v10.0)
  localWeather: { tempF: null, windMph: null, fetchedAt: 0, lat: null, lon: null },
  geoPins: parseJsonSafe(storageGet('lp_geo_pins_v10'), []),
  tripIntelStore: parseJsonSafe(storageGet('lp_trip_intel_v10'), { profiles: {}, history: [] }),
  activeTrip: parseJsonSafe(storageGet('lp_active_trip_v10'), null),
  smartRange: null,

  // Link Continuity, Aggressive Reconnect & Odometer Memory (v20.1)
  reconnectMode: storageGet('lp_reconnect_mode', 'aggressive'), // 'aggressive' | 'standard'
  bgServiceEnabled: storageGet('lp_bg_service', '1') !== '0',
  lastPollOkMs: 0,
  lastRxMs: 0,
  odometerAnchor: parseJsonSafe(storageGet('lp_odo_anchor_v1'), null),
  autoParkPin: parseJsonSafe(storageGet('lp_auto_park_pin_v1'), null),
  sensorMotion: {
    motionClass: 'UNKNOWN', // 'STATIONARY' | 'VEHICLE' | 'WALKING' | 'UNKNOWN'
    stepCount: 0,
    recentSteps: 0,
    rmsVerticalG: 0,
    ts: 0
  },
  watchdogStatus: {
    phase: 'IDLE',
    attempts: 0,
    lastAttemptMs: 0,
    lastError: null
  },

  latestSnap: null,
  latestCells: [],
  shuntCells: new Set(),
  lastScrubIdx: -1,
  peakAmps: 0,
  volt12V: null,
  activeDtcs: [],
  dtcScanState: { scanned: false, respondedEcus: [], silentEcus: [] },
  clearArmTime: 0,
  tpmsPsi: { fl: null, fr: null, rl: null, rr: null },
  loggingActive: false,
  telemetryRows: [],
  lastLogRowMs: 0,
  lastPersistMs: 0,
  latestCoords: null,
  gpsWatchId: null,

  canPower: defaultCanPower(),

  // Real vehicle power / HV contactor state (never derived from 12V voltage)
  vehiclePower: {
    mode: 'OFF',      // 'OFF' | 'IGN_ON' | 'READY' | 'CHARGING'
    source: 'none',   // '11A' | 'speed' | 'hv_current' | 'none'
    contactorsClosed: false,
    note: 'Waiting for live CAN (0x11A + HV current)...'
  },

  // Consecutive-frame hysteresis counters for HV current state machine
  stateDebounce: { charge: 0, ready: 0 },

  // Expanded telemetry stats (CAR-CAN 0x5C5, VCM 797->79A, peak load sag)
  vehicleStats: defaultVehicleStats(),

  // Adapter silicon classification (STN1110/2120/vLinker/OBDLink vs LELink/ELM327)
  adapterInfo: defaultAdapterInfo(),
  stnCellDropStreak: 0,

  // ABRP live telemetry bridge state (requires both user token and Iternio api_key)
  abrp: {
    enabled: storageGet('lp_abrp_enabled', '0') === '1',
    token: storageGet('lp_abrp_token', ''),
    apiKey: storageGet('lp_abrp_api_key', ''),
    status: 'Idle',
    sentCount: 0,
    lastSentMs: 0,
    backoffMs: 6000,
    nextAllowedMs: 0,
    lastError: null
  },

  // Guarded Service Utilities (Read-First, Backup-Before-Write)
  ecuFirmware: {},
  tpmsSensorIds: null,
  tpmsRawHex: null,
  serviceBackup: parseJsonSafe(storageGet('lp_service_backup_v80'), null),
  ecuCapabilities: defaultEcuCapabilities(),

  // Adaptive Bus Topology & Cached AT Header State (cuts single-bus ZE0 timeouts & duplicate AT writes)
  carCanStatus: 'unknown', // 'unknown' | 'live' | 'ev_only'
  carCanMissStreak: 0,
  lastCarCanProbeMs: 0,
  activeCanHeader: { sh: null, cra: null, fcSh: null },

  // Live 120-second driving telemetry buffer for Voltage-Sag / kW sparkline
  graphHistory: [], // [{ t, kw, volts, spread, amps }]

  cachedGroup61: { soh: null, hx: null, ah: null, supported: true },
  lbcFailStreak: 0,
  busDiagStatus: null, // null | 'CAR_OFF' | 'NO_LBC'

  // BLE transport runtime handles
  bleDevice: null,
  bleServer: null,
  txChar: null,
  rxChar: null,
  rxBuffer: '',
  pendingResolve: null,
  pendingReject: null,
  pendingTimer: null,
  sniffTargetId: null,
  sniffResolve: null,
  pollingActive: false,
  pausedForTask: false,
  forceResetFlag: false,
  userManuallyDisconnected: false,
  isResetting: false,
  recoveries: 0,
  cachedTemps: [],
  wakeLock: null,

  // Raw CAN / ELM327 diagnostic ring buffer (max 120 entries)
  rawCanLog: [],

  // System 1 1-Hz neuro-physics state (ECM R0, CfC liquid latent, Sag Horizon, Conformal CVaR, dQ/dV, HDC)
  system1: createSystem1State(),
  liveSensorFusion: null
};

// Decoupled UI callbacks registered by js/ui.js so lower layers stay DOM-free & testable
export const uiHooks = {
  logNote: () => {},
  setStatus: () => {},
  setDotColor: () => {},
  setWakeBadge: () => {},
  setV12Pill: () => {},
  setVinStatus: () => {},
  renderVehiclePower: () => {},
  renderHUD: () => {},
  renderTpms: () => {},
  setTpmsHeader: () => {},
  renderDtcs: () => {},
  setDtcHeader: () => {},
  setDtcListHtml: () => {},
  setClearDtcBtnText: () => {},
  updateBuyerVerdict: () => {},
  syncControls: () => {},
  onRawCanLog: () => {},
  setGpsStatus: () => {},
  setLogCount: () => {},
  setRecLogBtn: () => {},
  renderAbrpStatus: () => {},
  renderAdapterInfo: () => {},
  renderServicePanel: () => {},
  renderLiveGraph: () => {},
  renderTripIntel: () => {},
  onTripCompleted: () => {},
  renderContinuityStatus: () => {}
};

export function resetStateDebounce() {
  state.stateDebounce.charge = 0;
  state.stateDebounce.ready = 0;
}

// Clear all per-vehicle state so Car A never bleeds into Car B during back-to-back inspections
export function resetVehicleSession() {
  state.vehicleStats = defaultVehicleStats();
  state.vehicleVin = null;
  state.vehicleYear = null;
  state.vehicleChassis = null;
  state.lastFrameLen = null;
  state.tpmsPsi = { fl: null, fr: null, rl: null, rr: null };
  state.activeDtcs = [];
  state.dtcScanState = { scanned: false, respondedEcus: [], silentEcus: [] };
  state.cachedGroup61 = { soh: null, hx: null, ah: null, supported: true };
  state.cachedTemps = [];
  state.shuntCells = new Set();
  state.canPower = defaultCanPower();
  state.lbcFailStreak = 0;
  state.busDiagStatus = null;
  state.peakAmps = 0;
  state.ecuFirmware = {};
  state.tpmsSensorIds = null;
  state.tpmsRawHex = null;
  state.ecuCapabilities = defaultEcuCapabilities();
  state.carCanStatus = 'unknown';
  state.carCanMissStreak = 0;
  state.lastCarCanProbeMs = 0;
  state.activeCanHeader = { sh: null, cra: null, fcSh: null };
  state.graphHistory = [];
  state.sagScrubIdx = -1;
  state.smartRange = null;
  state.adapterInfo = defaultAdapterInfo();
  state.stnCellDropStreak = 0;
  state.chargeSession = { active: false, startKwh: null, addedKwh: 0 };
  state.chargeAlertFired = false;
  state.system1 = createSystem1State();
  state.liveSensorFusion = null;
  resetStateDebounce();
}

const VALID_HAPTICS = new Set(['tick', 'light', 'select', 'heavy', 'success', 'warn']);
const WEB_HAPTIC_PATTERNS = {
  tick: 5,
  light: 8,
  select: 12,
  heavy: 20,
  success: [10, 40, 14],
  warn: [16, 38, 16, 38, 22]
};
let lastTickHapticMs = 0;

export function normalizeHapticStyle(input = 'light') {
  if (typeof input === 'string' && VALID_HAPTICS.has(input)) return input;
  if (Array.isArray(input)) return 'warn';
  if (typeof input === 'number') {
    if (input <= 9) return 'tick';
    if (input <= 13) return 'light';
    if (input <= 19) return 'select';
    return 'heavy';
  }
  return 'light';
}

export function haptic(input = 'light') {
  const style = normalizeHapticStyle(input);
  if (style === 'tick') {
    const now = Date.now();
    if (now - lastTickHapticMs < 16) return;
    lastTickHapticMs = now;
  }

  try {
    if (
      typeof window !== 'undefined' &&
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform() &&
      window.Capacitor.Plugins
    ) {
      if (
        window.Capacitor.Plugins.LeafNativeTransport &&
        typeof window.Capacitor.Plugins.LeafNativeTransport.haptic === 'function'
      ) {
        window.Capacitor.Plugins.LeafNativeTransport.haptic({ style }).catch(() => {});
        return;
      }
      const capHaptics = window.Capacitor.Plugins.Haptics;
      if (capHaptics) {
        if (style === 'tick' && typeof capHaptics.selectionChanged === 'function') {
          capHaptics.selectionChanged().catch(() => {});
          return;
        }
        if ((style === 'success' || style === 'warn') && typeof capHaptics.notification === 'function') {
          capHaptics.notification({ type: style === 'success' ? 'SUCCESS' : 'WARNING' }).catch(() => {});
          return;
        }
        if (typeof capHaptics.impact === 'function') {
          capHaptics.impact({ style: style === 'heavy' ? 'HEAVY' : (style === 'select' ? 'MEDIUM' : 'LIGHT') }).catch(() => {});
          return;
        }
      }
    }
  } catch (e) {}

  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    if (typeof navigator.userActivation === 'object' && !navigator.userActivation.hasBeenActive) return;
    try { navigator.vibrate(WEB_HAPTIC_PATTERNS[style] || 10); } catch (e) {}
  }
}

export function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

export function cToF(c) {
  return Math.round((c * 9 / 5) + 32);
}

export function fmtHx(hx) {
  return (hx !== null && hx !== undefined) ? `${hx}%` : '--%';
}

export function fmtSoh(soh, src) {
  if (soh === null || soh === undefined) return '--%';
  return src === 'ah_fallback' ? `~${soh}%` : `${soh}%`;
}

export function fmtMins(m) {
  if (m === null || m === undefined) return '--';
  if (m <= 0) return 'Done';
  const h = Math.floor(m / 60), r = m % 60;
  return h > 0 ? `${h}h ${r}m` : `${r}m`;
}

export function isBleConnected() {
  return Boolean(state.bleDevice && state.bleDevice.gatt && state.bleDevice.gatt.connected);
}

export function getCurrentModelSpec() {
  if (state.selectedProfile !== 'auto' && PACK_SPECS[state.selectedProfile]) {
    return PACK_SPECS[state.selectedProfile];
  }
  return state.detectedSpec || PACK_SPECS.ze0_24;
}

// 0x5C5 Odometer Unit Resolver:
// - 2011–2017 ZE0/AZE0 (and Canadian 2018+ ZE1) transmit km
// - US 2018+ ZE1 (isZe1Frame + 1N4... VIN) transmit mi
export function getEffectiveOdoUnit() {
  if (state.odoUnit === 'km' || state.odoUnit === 'mi') return state.odoUnit;
  const isZe1 = state.lastFrameLen === 53 || Boolean(state.detectedSpec && state.detectedSpec.ze1);
  const isUsVin = Boolean(state.vehicleVin && state.vehicleVin.toUpperCase().startsWith('1N4'));
  return (isZe1 && isUsVin) ? 'mi' : 'km';
}

export function formatOdo(odoVal = state.vehicleStats.odo) {
  if (odoVal === null || odoVal === undefined) {
    const u = getEffectiveOdoUnit();
    return { text: '--', unit: u, km: null, miles: null, naText: '--' };
  }
  const unit = getEffectiveOdoUnit();
  const km = unit === 'mi' ? Math.round(odoVal * 1.60934) : odoVal;
  const miles = unit === 'mi' ? odoVal : Math.round(odoVal * 0.621371);
  return {
    text: `${odoVal.toLocaleString()} ${unit}`,
    naText: `${miles.toLocaleString()} mi`,
    unit,
    km,
    miles
  };
}

export function getOdoKm() {
  return formatOdo(state.vehicleStats.odo).km;
}

export function getActiveEff() {
  const spec = getCurrentModelSpec();
  if (state.effMode === 'eco') return spec.ecoEff;
  if (state.effMode === 'drv') return spec.drvEff;
  if (state.effMode === 'auto') {
    if (state.smartRange && state.smartRange.predictedEff > 0) return state.smartRange.predictedEff;
    return state.tripData.miles >= 0.15 && state.tripData.netKwhUsed > 0.01 ? state.learnedEff : spec.ecoEff;
  }
  return state.customEff;
}

export function recalcSnapEfficiency(d) {
  if (!d) return;
  if (d.ze1HoldAmbiguous || d.remainKwh === null || d.remainKwh === undefined || d.healthCapKwh === null || d.healthCapKwh === undefined) {
    d.activeEff = getActiveEff();
    d.milesSelected = null;
    d.fullSelectedMiles = null;
    return;
  }
  const spec = (d.spec && PACK_SPECS[d.spec.id]) ? PACK_SPECS[d.spec.id] : getCurrentModelSpec();
  const activeEff = getActiveEff();
  const drivableKwh = Math.max(0, d.remainKwh - spec.reserveKwh);
  const fullDrivableKwh = Math.max(0, d.healthCapKwh - spec.reserveKwh);
  d.activeEff = activeEff;
  d.milesSelected = Math.round(drivableKwh * activeEff * 10) / 10;
  d.fullSelectedMiles = Math.round(fullDrivableKwh * activeEff);
}

// --- Offline Last-Session Cache (v10.0 with backward fallback) ---
export function persistLastSession(snap, force = false) {
  const now = Date.now();
  if (!force && now - state.lastPersistMs < 5000) return;
  state.lastPersistMs = now;
  try {
    storageSet('lp_last_snap_v100', JSON.stringify({
      snap,
      volt12V: state.volt12V,
      tpmsPsi: state.tpmsPsi,
      activeDtcs: state.activeDtcs,
      dtcScanState: state.dtcScanState,
      vehicleVin: state.vehicleVin,
      vehicleYear: state.vehicleYear,
      vehicleChassis: state.vehicleChassis,
      lastFrameLen: state.lastFrameLen,
      vehicleStats: state.vehicleStats,
      ecuFirmware: state.ecuFirmware,
      savedAt: now
    }));
  } catch (e) {}
}

export function restoreLastSessionData() {
  resetStateDebounce();
  try {
    const raw = storageGet('lp_last_snap_v100')
      || storageGet('lp_last_snap_v90')
      || storageGet('lp_last_snap_v81')
      || storageGet('lp_last_snap_v80')
      || storageGet('lp_last_snap_v71')
      || storageGet('lp_last_snap_v70')
      || storageGet('lp_last_snap_v69')
      || storageGet('lp_last_snap_v68');
    if (!raw) return { restored: false };
    const saved = JSON.parse(raw);
    if (!saved || !saved.snap) return { restored: false };

    state.latestSnap = saved.snap;
    if (saved.volt12V !== undefined && saved.volt12V !== null) {
      state.volt12V = saved.volt12V;
    }
    if (saved.tpmsPsi && (saved.tpmsPsi.fl >= 15 || saved.tpmsPsi.fr >= 15 || saved.tpmsPsi.rl >= 15 || saved.tpmsPsi.rr >= 15)) {
      state.tpmsPsi = saved.tpmsPsi;
    }
    if (saved.dtcScanState) state.dtcScanState = saved.dtcScanState;
    if (Array.isArray(saved.activeDtcs)) state.activeDtcs = saved.activeDtcs;
    if (saved.vehicleVin) state.vehicleVin = saved.vehicleVin;
    if (saved.vehicleYear) state.vehicleYear = saved.vehicleYear;
    if (saved.vehicleChassis) state.vehicleChassis = saved.vehicleChassis;
    if (saved.lastFrameLen) state.lastFrameLen = saved.lastFrameLen;
    if (saved.ecuFirmware && typeof saved.ecuFirmware === 'object') state.ecuFirmware = saved.ecuFirmware;

    if (saved.vehicleStats && typeof saved.vehicleStats === 'object') {
      state.vehicleStats = {
        odo: typeof saved.vehicleStats.odo === 'number' ? saved.vehicleStats.odo : null,
        qc: typeof saved.vehicleStats.qc === 'number' ? saved.vehicleStats.qc : null,
        l1l2: typeof saved.vehicleStats.l1l2 === 'number' ? saved.vehicleStats.l1l2 : null,
        peakSpread: typeof saved.vehicleStats.peakSpread === 'number' ? saved.vehicleStats.peakSpread : 0,
        peakSpreadAmps: typeof saved.vehicleStats.peakSpreadAmps === 'number' ? saved.vehicleStats.peakSpreadAmps : 0,
        peakWeakIdx: typeof saved.vehicleStats.peakWeakIdx === 'number' ? saved.vehicleStats.peakWeakIdx : 0
      };
    }

    if (saved.snap.spec && PACK_SPECS[saved.snap.spec.id]) {
      state.detectedSpec = PACK_SPECS[saved.snap.spec.id];
    }
    if (state.latestSnap?.system1?.sag && Number.isFinite(state.latestSnap.system1.sag.safeMaxKw)) {
      const sp = state.latestSnap.spec || state.detectedSpec || PACK_SPECS.ze0_24;
      const specMaxKw = sp.id === 'ze1_62' ? 160 : (sp.ze1 ? 110 : 80);
      const sohVal = Number(state.latestSnap.soh);
      const sohFactor = (Number.isFinite(sohVal) && sohVal > 0) ? Math.max(0.45, Math.min(1.0, sohVal / 75.0)) : 1.0;
      const maxCap = Math.round(Math.max(10, specMaxKw * sohFactor) * 10) / 10;
      if (state.latestSnap.system1.sag.safeMaxKw > maxCap) {
        state.latestSnap.system1.sag.safeMaxKw = maxCap;
      }
    }
    if (saved.snap.smartRange) state.smartRange = saved.snap.smartRange;
    recalcSnapEfficiency(state.latestSnap);
    const minsAgo = Math.max(1, Math.round((Date.now() - (saved.savedAt || Date.now())) / 60000));
    return { restored: true, minsAgo };
  } catch (e) {
    return { restored: false };
  }
}
