// LeafPulse v10.2.0 — LeafMind Max Core: Per-VIN IndexedDB Longitudinal Ledger & Bounded Vault
// Tracks SOH/Hx linear regression slope vs Geotab 2026 fleet curves, recurring weak cells, MLP weights & trips.

import { createPhysicsMlpWeights, MLP_WEIGHT_COUNT } from './physics-net.js';

// --- Bounded Compartment Vault (Phase 3 Compatibility) ---
export const COMPARTMENT_CAPS = {
  backlog: 2 * 1024 * 1024,
  reflections: 2 * 1024 * 1024,
  state: 5 * 1024 * 1024,
  history: 15 * 1024 * 1024
};

export function createBoundedVault() {
  return {
    compartments: { backlog: [], reflections: [], state: [], history: [] },
    bytes: { backlog: 0, reflections: 0, state: 0, history: 0 }
  };
}

function approxBytes(obj) {
  return JSON.stringify(obj).length * 2;
}

export function vaultPut(vault, comp, key, payload, valueScore = 1.0) {
  if (!COMPARTMENT_CAPS[comp]) throw new Error(`Unknown vault compartment: ${comp}`);
  const list = vault.compartments[comp];
  const sz = approxBytes(payload);
  const cap = COMPARTMENT_CAPS[comp];
  if (sz > cap) return false;

  const existingIdx = list.findIndex(e => e.key === key);
  if (existingIdx >= 0) {
    vault.bytes[comp] -= list[existingIdx].bytes;
    list.splice(existingIdx, 1);
  }

  while (vault.bytes[comp] + sz > cap && list.length > 0) {
    let worstIdx = 0;
    let worstDensity = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = list[i].valueScore / Math.max(1, list[i].bytes);
      if (d < worstDensity) { worstDensity = d; worstIdx = i; }
    }
    vault.bytes[comp] -= list[worstIdx].bytes;
    list.splice(worstIdx, 1);
  }

  list.push({ key, payload, bytes: sz, valueScore, ts: Date.now() });
  vault.bytes[comp] += sz;
  return true;
}

export function vaultGet(vault, comp, key) {
  const list = vault.compartments[comp] || [];
  const hit = list.find(e => e.key === key);
  return hit ? hit.payload : null;
}

// --- Per-VIN IndexedDB + Synchronous In-Memory Longitudinal Ledger ---
const DB_NAME = 'LeafMindMaxLedgerDB';
const STORE_NAME = 'vin_ledgers';
const LS_PREFIX = 'lp_vin_ledger_v102_';
const MS_PER_YEAR = 365.25 * 24 * 3600 * 1000;

const memLedgers = new Map();
let dbPromise = null;

function openIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'vin' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
  return dbPromise;
}

export function normalizeVinKey(vin) {
  const clean = String(vin || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 8 ? clean : 'DEFAULT_LEAF';
}

export function createEmptyVinLedger(vin = 'DEFAULT_LEAF') {
  const weights = createPhysicsMlpWeights();
  return {
    vin: normalizeVinKey(vin),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    vehicleYear: null,
    packId: null,
    sessionCount: 0,
    lastSessionRecordedMs: 0,
    sohHistory: [],       // [{ ts, soh, hx, ah, odoKm }]
    weakCellCounts: {},   // { [cellIdx1]: count }
    mlpWeights: Array.from(weights),
    mlpStats: {
      tripsTrained: 0,
      rollingMaePct: null,
      lastResidualPct: 0
    },
    recentTrips: []       // [{ ts, miles, kwh, actualWhPerMi, predWhPerMi, tempF, speedMph }]
  };
}

export function getVinLedgerSync(vin = 'DEFAULT_LEAF') {
  const key = normalizeVinKey(vin);
  if (memLedgers.has(key)) return memLedgers.get(key);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_PREFIX + key);
      if (raw) {
        const parsed = Object.assign(createEmptyVinLedger(key), JSON.parse(raw));
        memLedgers.set(key, parsed);
        return parsed;
      }
    }
  } catch (e) {}
  const fresh = createEmptyVinLedger(key);
  memLedgers.set(key, fresh);
  return fresh;
}

export async function loadVinLedger(vin = 'DEFAULT_LEAF') {
  const key = normalizeVinKey(vin);
  const db = await openIdb();
  if (db) {
    const fromDb = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    if (fromDb) {
      const merged = Object.assign(createEmptyVinLedger(key), fromDb);
      memLedgers.set(key, merged);
      return merged;
    }
  }
  return getVinLedgerSync(key);
}

export async function saveVinLedger(ledger) {
  if (!ledger || !ledger.vin) return;
  const key = normalizeVinKey(ledger.vin);
  ledger.vin = key;
  ledger.updatedAt = Date.now();
  memLedgers.set(key, ledger);

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_PREFIX + key, JSON.stringify(ledger));
    }
  } catch (e) {}

  const db = await openIdb();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(ledger);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }
}

export function getLedgerMlpWeights(ledger) {
  if (ledger && Array.isArray(ledger.mlpWeights) && ledger.mlpWeights.length === MLP_WEIGHT_COUNT) {
    return Float32Array.from(ledger.mlpWeights);
  }
  return createPhysicsMlpWeights();
}

export function computeSohSlopeVsGeotab(sohHistory = [], vehicleYear = null, packId = null, currentSoh = null) {
  // Geotab 2026 fleet curve: 2.3%/yr overall EV avg; ~1.4%/yr stabilized Lizard/ZE1; ~3.8%/yr early 2011-13 LMO
  const fleetBaselinePctPerYr = (packId === 'ze0_24' || (vehicleYear && vehicleYear <= 2013))
    ? 3.4
    : (packId === 'ze1_40' || packId === 'ze1_62' ? 1.6 : 2.3);

  const valid = (sohHistory || []).filter(p => Number.isFinite(p.soh) && Number.isFinite(p.ts));
  if (valid.length >= 2) {
    const spanMs = valid[valid.length - 1].ts - valid[0].ts;
    if (spanMs >= 14 * 24 * 3600 * 1000) {
      // Ordinary Least Squares linear regression of SOH vs years elapsed
      const t0 = valid[0].ts;
      let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
      const n = valid.length;
      for (let i = 0; i < n; i++) {
        const x = (valid[i].ts - t0) / MS_PER_YEAR;
        const y = valid[i].soh;
        sumX += x;
        sumY += y;
        sumXY += x * y;
        sumXX += x * x;
      }
      const denom = n * sumXX - sumX * sumX;
      if (Math.abs(denom) > 1e-9) {
        const slope = (n * sumXY - sumX * sumY) / denom; // negative when degrading
        const lossPerYr = Math.round(Math.max(0, -slope) * 100) / 100;
        const deltaVsFleet = Math.round((lossPerYr - fleetBaselinePctPerYr) * 100) / 100;
        return {
          method: 'linear_regression',
          samples: n,
          lossPctPerYr: lossPerYr,
          fleetBaselinePctPerYr,
          deltaVsFleet,
          status: lossPerYr > fleetBaselinePctPerYr + 1.0 ? 'FASTER_THAN_FLEET' : (lossPerYr < fleetBaselinePctPerYr - 0.4 ? 'BETTER_THAN_FLEET' : 'ON_FLEET_CURVE')
        };
      }
    }
  }

  // Fallback age-implied annual fade when vehicleYear + current SOH are known
  const sohVal = Number.isFinite(currentSoh) ? currentSoh : (valid[valid.length - 1]?.soh ?? null);
  if (vehicleYear && Number.isFinite(sohVal)) {
    const currentYear = Math.max(vehicleYear + 1, new Date().getFullYear());
    const ageYrs = Math.max(1, currentYear - vehicleYear);
    const lossPerYr = Math.round((Math.max(0, 100 - sohVal) / ageYrs) * 100) / 100;
    const deltaVsFleet = Math.round((lossPerYr - fleetBaselinePctPerYr) * 100) / 100;
    return {
      method: 'age_implied',
      samples: valid.length || 1,
      lossPctPerYr: lossPerYr,
      fleetBaselinePctPerYr,
      deltaVsFleet,
      status: lossPerYr > fleetBaselinePctPerYr + 1.0 ? 'FASTER_THAN_FLEET' : (lossPerYr < fleetBaselinePctPerYr - 0.4 ? 'BETTER_THAN_FLEET' : 'ON_FLEET_CURVE')
    };
  }

  return {
    method: 'insufficient_data',
    samples: valid.length,
    lossPctPerYr: null,
    fleetBaselinePctPerYr,
    deltaVsFleet: null,
    status: 'AWAITING_HISTORY'
  };
}

export function recordSessionSnapshotToLedger(
  vin,
  { soh = null, hx = null, ah = null, odoKm = null, outlierCells = [], vehicleYear = null, packId = null, now = Date.now(), forceNewSession = false } = {}
) {
  const ledger = getVinLedgerSync(vin);
  if (vehicleYear) ledger.vehicleYear = vehicleYear;
  if (packId) ledger.packId = packId;

  // Throttle session logging to once per 20 minutes unless forceNewSession is true
  if (!forceNewSession && ledger.lastSessionRecordedMs > 0 && (now - ledger.lastSessionRecordedMs) < 20 * 60 * 1000) {
    return ledger;
  }

  ledger.lastSessionRecordedMs = now;
  ledger.sessionCount = (ledger.sessionCount || 0) + 1;

  if (Number.isFinite(soh)) {
    ledger.sohHistory.push({ ts: now, soh, hx: hx ?? null, ah: ah ?? null, odoKm: odoKm ?? null });
    if (ledger.sohHistory.length > 120) ledger.sohHistory.shift();
  }

  if (Array.isArray(outlierCells)) {
    for (const o of outlierCells) {
      const c = Number(typeof o === 'object' ? o.cell : o);
      if (c >= 1 && c <= 96) {
        ledger.weakCellCounts[c] = (ledger.weakCellCounts[c] || 0) + 1;
      }
    }
  }

  saveVinLedger(ledger).catch(() => {});
  return ledger;
}

export function clearMemoryLedgersForTest() {
  memLedgers.clear();
}
