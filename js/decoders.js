// LeafPulse v10.0 — ISO-TP Parser, LBC Decoders, Unified Debounced State Machine & Snapshot Builder

import {
  LBC_RESP_ID,
  PACK_SPECS,
  GRAPH_WINDOW_SEC,
  state,
  uiHooks,
  resetStateDebounce,
  cToF,
  fmtSoh,
  fmtMins,
  isBleConnected,
  getActiveEff
} from './state.js';

import { tickAdaptiveTrip, computeSmartRange } from './trip.js';
import { createSystem1State, tickSystem1 } from '../ai/system1.js';

const COLON_RE_CACHE = new Map();
const THREE_HEX_RE = /^[0-9A-F]{3}$/;

function hexNibble(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function getColonRe(respId) {
  let re = COLON_RE_CACHE.get(respId);
  if (!re) {
    re = new RegExp(`^(?:${respId})?([0-9A-F]+):([0-9A-F]+)$`);
    if (COLON_RE_CACHE.size >= 32) COLON_RE_CACHE.clear();
    COLON_RE_CACHE.set(respId, re);
  }
  return re;
}

// --- Dual-Mode ISO-TP Parser (CAF1 Colon, CAF1 Direct, and Raw PCI) ---
export function pushHexBytes(hex, arr, maxLen = null) {
  const hlen = hex.length;
  for (let i = 0; i + 1 < hlen; i += 2) {
    if (maxLen !== null && arr.length >= maxLen) break;
    const hi = hexNibble(hex.charCodeAt(i));
    const lo = hexNibble(hex.charCodeAt(i + 1));
    if (hi >= 0 && lo >= 0) arr.push((hi << 4) | lo);
  }
}

export function parseIsotp(lines, respId = LBC_RESP_ID) {
  if (!Array.isArray(lines) || !lines.length) return [];

  let expectedLen = null;
  const colonChunks = [];
  const idLines = [];
  const colonRe = getColonRe(respId);

  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i] || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!line) continue;
    if (line.length === 3 && line !== respId && THREE_HEX_RE.test(line)) {
      expectedLen = parseInt(line, 16);
      continue;
    }
    const cm = colonRe.exec(line);
    if (cm) {
      colonChunks.push(cm[2]);
      continue;
    }
    if (line.startsWith(respId) && line.length > respId.length) {
      idLines.push(line.slice(respId.length));
    }
  }

  if (colonChunks.length) {
    const out = [];
    for (const hex of colonChunks) pushHexBytes(hex, out, expectedLen);
    return out;
  }

  if (!idLines.length) return [];

  const firstHex = idLines[0];
  const firstPci = parseInt(firstHex[0], 16);

  if (idLines.length === 1 && firstPci === 0 && firstHex.length >= 4) {
    const sfLen = parseInt(firstHex[1], 16);
    const svc = firstHex.slice(2, 4);
    const looksLikeUdsSvc = ['61', '62', '59', '58', '54', '50', '70', '6F', '71', '41', '7F'].includes(svc);
    if (!Number.isNaN(sfLen) && sfLen > 0 && sfLen <= 7 && firstHex.length >= 2 + sfLen * 2 && looksLikeUdsSvc) {
      const out = [];
      pushHexBytes(firstHex.slice(2), out, sfLen);
      return out;
    }
  }

  if (firstPci === 1 && firstHex.length >= 6 && (idLines.length === 1 || idLines[1][0] === '2')) {
    const rawLen = parseInt(firstHex.slice(1, 4), 16);
    const out = [];
    pushHexBytes(firstHex.slice(4), out, rawLen);
    for (let k = 1; k < idLines.length; k++) {
      if (idLines[k][0] === '2') pushHexBytes(idLines[k].slice(2), out, rawLen);
    }
    return out;
  }

  const out = [];
  for (const hex of idLines) pushHexBytes(hex, out, expectedLen);
  return out;
}

// --- Verified LBC Decoders ---
export function decodeGroup61(p) {
  // Capture: 61 61 2A F8 1C 6B -> Hx = 110.00 (bytes 2-3), SOH = 72.75 (bytes 4-5), Ah at bytes 14-17
  if (p.length < 4 || p[0] !== 0x61 || p[1] !== 0x61) return null;
  let hx = null;
  const candHx = Math.round((((p[2] << 8) | p[3]) / 100.0) * 100) / 100;
  if (candHx > 0 && candHx <= 130) hx = candHx;

  let soh = null;
  if (p.length >= 6) {
    const candSoh = Math.round((((p[4] << 8) | p[5]) / 100.0) * 100) / 100;
    if (candSoh > 0 && candSoh <= 105) soh = Math.min(100, candSoh);
  }

  let ah = null;
  if (p.length >= 18) {
    const rawAh = (((p[14] << 24) >>> 0) + ((p[15] << 16) | (p[16] << 8) | p[17])) / 10000.0;
    if (rawAh > 10 && rawAh < 220) ah = Math.round(rawAh * 100) / 100;
  }

  if (hx === null && soh === null && ah === null) return null;
  return { hx, soh, ah };
}

export function decodeShunts(p) {
  if (p.length < 14 || p[0] !== 0x61 || p[1] !== 0x06) return null;
  let allFf = true;
  for (let i = 2; i < 14; i++) {
    if (p[i] !== 0xFF) { allFf = false; break; }
  }
  if (allFf) return null;
  const active = new Set();
  for (let byteIdx = 0; byteIdx < 12; byteIdx++) {
    const val = p[2 + byteIdx];
    if (!val) continue;
    for (let bit = 0; bit < 8; bit++) {
      if (val & (1 << bit)) active.add(byteIdx * 8 + bit);
    }
  }
  return active;
}

export function decodeGroup01(p, cells) {
  if ((p.length !== 41 && p.length !== 43 && p.length !== 53) || p[0] !== 0x61 || p[1] !== 0x01) return null;
  state.lastFrameLen = p.length;
  const rawI = (p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5];
  const amps = (Math.round((-rawI / 1024.0) * 10) / 10) || 0;

  const isZe1Frame = p.length === 53;
  const is30Frame = p.length === 43;

  let cellSum = 0;
  let validCellCount = 0;
  if (Array.isArray(cells)) {
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i];
      if (v !== null && v !== undefined) {
        cellSum += v;
        validCellCount++;
      }
    }
  }
  const fallbackRawV = isZe1Frame ? ((p[22] << 8) | p[23]) : ((p[20] << 8) | p[21]);
  const cellSumV = validCellCount >= 90
    ? (cellSum / validCellCount) * 0.096
    : (fallbackRawV * 0.01);
  const volts = Math.round(cellSumV * 10) / 10;

  let hx = null;
  let rawSoc, ah01;
  if (isZe1Frame) {
    rawSoc = ((p[33] << 16) | (p[34] << 8) | p[35]) / 10000.0;
    ah01 = Math.round((((p[37] << 16) | (p[38] << 8) | p[39]) / 10000.0) * 100) / 100;
    hx = state.cachedGroup61.hx;
  } else {
    hx = state.cachedGroup61.hx !== null ? state.cachedGroup61.hx : Math.round((((p[28] << 8) | p[29]) / 100.0) * 100) / 100;
    rawSoc = ((p[31] << 16) | (p[32] << 8) | p[33]) / 10000.0;
    ah01 = Math.round((((p[35] << 16) | (p[36] << 8) | p[37]) / 10000.0) * 100) / 100;
  }

  const ah = (state.cachedGroup61.ah !== null) ? state.cachedGroup61.ah : ah01;

  let hwSpec;
  let ze1HoldAmbiguous = false;
  if (isZe1Frame) {
    if (ah > 122) {
      hwSpec = PACK_SPECS.ze1_62;
    } else if (state.cachedGroup61.soh !== null && state.cachedGroup61.soh > 10) {
      const impliedAhMax = ah / (state.cachedGroup61.soh / 100.0);
      hwSpec = impliedAhMax > 140 ? PACK_SPECS.ze1_62 : PACK_SPECS.ze1_40;
    } else if (state.selectedProfile === 'ze1_62' || state.selectedProfile === 'ze1_40') {
      hwSpec = PACK_SPECS[state.selectedProfile];
    } else if (ah >= 88 && ah <= 122) {
      hwSpec = PACK_SPECS.ze1_40;
      ze1HoldAmbiguous = true;
    } else {
      hwSpec = PACK_SPECS.ze1_40;
    }
  } else if (is30Frame) {
    hwSpec = PACK_SPECS.aze0_30;
  } else if (state.vehicleYear && state.vehicleYear >= 2013 && state.vehicleYear <= 2017) {
    hwSpec = PACK_SPECS.aze0_24;
  } else {
    hwSpec = PACK_SPECS.ze0_24;
  }
  state.detectedSpec = hwSpec;

  if (!state.vehicleVin) {
    uiHooks.setVinStatus(
      `Hardware Detected: ${isZe1Frame ? 'ZE1 (2018+)' : (is30Frame ? 'AZE0 30 kWh' : 'ZE0/AZE0 24 kWh')} · ${ah} Ah · ${p.length}B`
    );
  }

  let activeSpec = hwSpec;
  let mismatchReason = null;
  if (state.selectedProfile !== 'auto' && PACK_SPECS[state.selectedProfile]) {
    const manualSpec = PACK_SPECS[state.selectedProfile];
    if (manualSpec.ze1 !== isZe1Frame) {
      mismatchReason = `You selected ${manualSpec.label}, but this car's battery controller is ${isZe1Frame ? '2018+ ZE1' : '2011–2017 ZE0/AZE0'} (${ah} Ah). Keeping true hardware readings so SOH isn't faked.`;
      activeSpec = hwSpec;
      ze1HoldAmbiguous = isZe1Frame && ah >= 88 && ah <= 122 && state.cachedGroup61.soh === null;
    } else if (!isZe1Frame && (manualSpec.id === 'aze0_30') !== is30Frame) {
      mismatchReason = `You selected ${manualSpec.label}, but this frame is ${is30Frame ? '30 kWh (43B)' : '24 kWh (41B)'}.`;
      activeSpec = hwSpec;
    } else if (state.vehicleYear && (state.vehicleYear < manualSpec.yrMin || state.vehicleYear > manualSpec.yrMax)) {
      mismatchReason = `VIN reports a ${state.vehicleYear} Leaf, which conflicts with ${manualSpec.label}.`;
      activeSpec = manualSpec;
    } else if (ah > manualSpec.ahMax * 1.08) {
      mismatchReason = `Measured pack capacity (${ah} Ah) exceeds ${manualSpec.label}'s max (${manualSpec.ahMax} Ah).`;
      activeSpec = hwSpec;
    } else {
      activeSpec = manualSpec;
      ze1HoldAmbiguous = false;
    }
  }

  const soc = Math.max(0, Math.min(100, Math.round(rawSoc * 10) / 10));

  let soh = null;
  let sohSource = 'pending';
  if (state.cachedGroup61.soh !== null) {
    soh = state.cachedGroup61.soh;
    sohSource = '2161';
  } else if (!state.cachedGroup61.supported && !ze1HoldAmbiguous) {
    soh = Math.max(0, Math.min(100, Math.round(((ah / activeSpec.ahMax) * 100.0) * 10) / 10));
    sohSource = 'ah_fallback';
  }

  const kw = Math.round(((volts * Math.abs(amps)) / 1000.0) * 100) / 100;
  return { volts, amps, kw, soc, soh, sohSource, hx, ah, frameLen: p.length, spec: activeSpec, mismatchReason, ze1HoldAmbiguous };
}

export function decodeCells(p) {
  if (p.length < 194 || p[0] !== 0x61 || p[1] !== 0x02) return [];
  const cells = new Array(96);
  let validCount = 0;
  for (let idx = 0, i = 2; idx < 96; idx++, i += 2) {
    const mv = (p[i] << 8) | p[i + 1];
    if (mv === 0xFFFF || mv < 2000 || mv > 4500) {
      cells[idx] = null;
    } else {
      cells[idx] = mv;
      validCount++;
    }
  }
  return validCount >= 90 ? cells : [];
}

export function decodeTemps(p) {
  if (p.length < 14 || p[0] !== 0x61 || p[1] !== 0x04) return [];
  const d = p.slice(2);
  const res = [];
  for (const idx of [2, 5, 8, 11]) {
    if (idx >= d.length) continue;
    const raw = d[idx];
    if (raw === 0xFF || raw === 0x7F) continue;
    const c = raw > 127 ? raw - 256 : raw;
    if (c >= -40 && c <= 85) res.push(c);
  }
  return res;
}

export function updateTripRecorder(stats) {
  tickAdaptiveTrip(stats, null, null, Date.now());
}

// --- Real Vehicle Power State Evaluator (Hysteresis & 3-Frame Debounce) ---
// Never infers READY or contactor closure from 12V battery voltage (AT RV).
export function computeVehiclePowerState(amps, isCharging, isCached, now = Date.now()) {
  if (isCached || !isBleConnected() || state.busDiagStatus === 'CAR_OFF') {
    resetStateDebounce();
    return {
      mode: 'OFF',
      source: 'none',
      contactorsClosed: false,
      note: 'Offline / Cached — connect live with Leaf in IGN ON (unplugged) to clear faults.'
    };
  }

  const hasFresh11A = state.canPower.last11AMs > 0 && (now - state.canPower.last11AMs) <= 6000;
  const hasFreshSpeed = state.canPower.lastSpeedMs > 0 && (now - state.canPower.lastSpeedMs) <= 5000;
  const isMoving = hasFreshSpeed && state.canPower.speedKph > 1.5;

  // 1. Stopped-charging debounce predicate: !isMoving && (isCharging || amps <= -2.2)
  //    120V L1 draws -2.8 to -3.8 A HV, leaving clean margin above ±0.4..±1.4 A Hall-effect drift.
  if (!isMoving && (isCharging || amps <= -2.2)) {
    state.stateDebounce.charge = Math.min(5, state.stateDebounce.charge + 1);
  } else {
    state.stateDebounce.charge = 0;
  }

  if (state.stateDebounce.charge >= 3) {
    state.stateDebounce.ready = 0;
    return {
      mode: 'CHARGING',
      source: 'hv_current',
      contactorsClosed: true,
      note: `CHARGING (${amps.toFixed(1)} A) — HV contactors are closed while plugged in. Unplug charger, then press Start 2× without brake (IGN ON) to clear faults.`
    };
  }

  // 2. Authoritative READY via vehicle movement (0x284 > 1.5 km/h within 5 s) or CAR-CAN 0x11A (b[1] & 0x40 within 6 s)
  if (isMoving || (hasFresh11A && state.canPower.isReady11A)) {
    state.stateDebounce.ready = 0;
    return {
      mode: 'READY',
      source: isMoving ? 'speed' : '11A',
      contactorsClosed: true,
      note: `READY MODE (${isMoving ? 'moving' : 'CAR-CAN 0x11A'}) — HV contactors are closed. Turn OFF, then press Start 2× without brake (IGN ON) to clear faults.`
    };
  }

  // 3. Authoritative IGN_ON via CAR-CAN 0x11A (frame present, READY bit = 0, not debounced into CHARGING)
  if (hasFresh11A && !state.canPower.isReady11A) {
    state.stateDebounce.ready = 0;
    return {
      mode: 'IGN_ON',
      source: '11A',
      contactorsClosed: false,
      note: 'IGN ON (CAR-CAN 0x11A · READY off) — HV contactors open. Safe to scan and clear faults.'
    };
  }

  // 4. EV-CAN-only fallback (pins 12/13, no 0x11A): require >= 3 consecutive frames of !isMoving && amps >= 1.4
  if (!isMoving && amps >= 1.4) {
    state.stateDebounce.ready = Math.min(5, state.stateDebounce.ready + 1);
  } else {
    state.stateDebounce.ready = 0;
  }

  if (state.stateDebounce.ready >= 3) {
    return {
      mode: 'READY',
      source: 'hv_current',
      contactorsClosed: true,
      note: `READY / HV ACTIVE (+${amps.toFixed(1)} A HV draw) — HV contactors appear closed. Turn OFF, unplug charger, then press Start 2× without brake (IGN ON) to clear faults.`
    };
  }

  return {
    mode: 'IGN_ON',
    source: 'hv_current',
    contactorsClosed: false,
    note: `IGN ON (HV idle ${amps.toFixed(1)} A) — HV contactors appear open. If plugged in, unplug EVSE before clearing faults.`
  };
}

export function buildSnapshot(stats, cells, tempsC, hzVal) {
  const now = Date.now();
  const { spec } = stats;
  let vMin = 9999, vMax = 0, sum = 0, validCount = 0, weakIdx = 1;
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v === null || v === undefined) continue;
    sum += v;
    validCount++;
    if (v < vMin) { vMin = v; weakIdx = i + 1; }
    if (v > vMax) vMax = v;
  }
  if (validCount === 0) { vMin = 0; vMax = 0; }
  const vAvg = validCount ? Math.round(sum / validCount) : 0;
  const spread = validCount ? (vMax - vMin) : 0;
  if (stats.amps > state.peakAmps) state.peakAmps = stats.amps;

  // Automatic Peak Under-Load Cell Sag
  if (validCount >= 90 && Math.abs(stats.amps) >= 15 && spread > state.vehicleStats.peakSpread) {
    state.vehicleStats.peakSpread = spread;
    state.vehicleStats.peakSpreadAmps = Math.round(Math.abs(stats.amps));
    state.vehicleStats.peakWeakIdx = weakIdx;
  }

  let avgC = null;
  if (tempsC.length) {
    let tSum = 0;
    for (let i = 0; i < tempsC.length; i++) tSum += tempsC[i];
    avgC = tSum / tempsC.length;
  }
  const avgF = avgC !== null ? cToF(avgC) : null;

  let healthCapKwh = null;
  let remainKwh = null;
  let gids = null;
  if (!stats.ze1HoldAmbiguous) {
    const capRatio = stats.soh !== null ? (stats.soh / 100) : Math.min(1, stats.ah / spec.ahMax);
    healthCapKwh = Math.round(spec.kwhUsable * capRatio * 100) / 100;
    remainKwh = Math.round(healthCapKwh * (stats.soc / 100) * 100) / 100;
    const hasFresh5BC = state.canPower.gids5BC !== null && (now - state.canPower.last5BCMs) <= 15000;
    gids = hasFresh5BC ? state.canPower.gids5BC : Math.round((remainKwh * 1000) / 77.5);
  }

  const totalW = Math.round(stats.volts * stats.amps);
  const safeV = Math.max(stats.volts, 280);
  const heaterW = state.canPower.heaterW;
  const acW = state.canPower.acW;
  const auxActive = (state.volt12V !== null && state.volt12V >= 12.5) || state.canPower.auxW > 0;
  let auxW = state.canPower.auxW > 0 ? state.canPower.auxW : (auxActive ? 180 : 0);

  let motorW = 0, isRegen = false;
  const hasFreshSpeed = state.canPower.lastSpeedMs > 0 && (now - state.canPower.lastSpeedMs) <= 5000;
  const isMoving = hasFreshSpeed && state.canPower.speedKph > 1.5;

  // Compute unified debounced VehiclePower ONCE per frame so single transient spikes
  // never flash body.charging, #chargeCard, #flowCharge, or charge_timers while #readyPill stays IGN ON.
  const rawCharging = !isMoving && stats.amps <= -2.2;
  const vehiclePower = computeVehiclePowerState(stats.amps, rawCharging, false, now);
  state.vehiclePower = vehiclePower;
  const isCharging = vehiclePower.mode === 'CHARGING';

  if (isMoving && stats.amps < -1.0) {
    isRegen = true;
    motorW = totalW;
  } else if (isCharging) {
    motorW = 0;
  } else if (totalW > 0) {
    auxW = Math.min(auxW, Math.max(0, totalW - heaterW - acW));
    motorW = Math.max(0, totalW - heaterW - acW - auxW);
  }

  // Adaptive Trip Physics, Geo-Pin Completion & Local Weather/Terrain Range Forecast
  tickAdaptiveTrip(stats, remainKwh, avgF, now);
  const smartRange = computeSmartRange(stats, remainKwh, healthCapKwh, avgF, now);
  uiHooks.syncControls();

  const activeEff = getActiveEff();
  let milesSelected = null;
  let milesEcoModel = null;
  let milesDrvModel = null;
  let fullSelectedMiles = null;
  if (!stats.ze1HoldAmbiguous && remainKwh !== null && healthCapKwh !== null) {
    const drivableKwh = Math.max(0, remainKwh - spec.reserveKwh);
    const fullDrivableKwh = Math.max(0, healthCapKwh - spec.reserveKwh);
    milesSelected = Math.round(drivableKwh * activeEff * 10) / 10;
    milesEcoModel = Math.round(drivableKwh * spec.ecoEff * 10) / 10;
    milesDrvModel = Math.round(drivableKwh * spec.drvEff * 10) / 10;
    fullSelectedMiles = Math.round(fullDrivableKwh * activeEff);
  }

  const pwr = {
    totalW, motorW, heaterW, acW, auxW,
    motorA: Math.round((motorW / safeV) * 100) / 100,
    heaterA: Math.round((heaterW / safeV) * 100) / 100,
    acA: Math.round((acW / safeV) * 100) / 100,
    auxA: Math.round((auxW / safeV) * 100) / 100,
    isRegen, isCharging
  };

  // Record 120-second rolling telemetry point for live voltage-sag & kW sparkline
  const signedKw = Math.round((totalW / 1000) * 100) / 100;
  state.graphHistory.push({ t: now, kw: signedKw, volts: stats.volts, spread, amps: stats.amps });
  const cutoff = now - GRAPH_WINDOW_SEC * 1000;
  const gh = state.graphHistory;
  let trimCount = 0;
  while (trimCount < gh.length && (gh[trimCount].t < cutoff || (gh.length - trimCount) > 360)) {
    trimCount++;
  }
  if (trimCount > 0) gh.splice(0, trimCount);

  const isBalanced = spread <= 30;
  const sohLabel = stats.soh !== null ? `${fmtSoh(stats.soh, stats.sohSource)} SOH` : `${stats.ah} Ah (awaiting 2161 SOH)`;
  const balanceText = isBalanced
    ? `All ${validCount} valid cells are well balanced (${spread} mV spread)—no weak cell issue (${sohLabel}).`
    : `Cell spread is ${spread} mV (lowest #${weakIdx} at ${vMin} mV). Combine with ${sohLabel} to judge usable range.`;

  let practicalOutlook;
  if (stats.ze1HoldAmbiguous) {
    practicalOutlook = isCharging
      ? `Charging +${stats.kw} kW · ${stats.ah} Ah (confirm 40 vs 62 kWh for kWh & range).`
      : `${stats.ah} Ah · ${spread} mV spread — confirm 40 vs 62 kWh or await 2161 SOH for kWh & range.`;
  } else {
    practicalOutlook = isCharging
      ? `Charging +${stats.kw} kW · Full pack holds ${healthCapKwh} kWh (~${fullSelectedMiles} mi).`
      : `${sohLabel} (${remainKwh} kWh · ${gids} GIDs) · ECO ${milesEcoModel} mi / Drive ${milesDrvModel} mi.`;
  }

  const chargerKwLabel = spec.l2NetKw <= 3.5 ? '3.6kW Curve' : '6.6kW Curve';
  let chg = {
    charge_type: 'Driving',
    min_to_80: null,
    min_to_100: null,
    curve_label: '--',
    charger_title: chargerKwLabel,
    verdict: practicalOutlook
  };
  if (isCharging) {
    if (stats.ze1HoldAmbiguous || healthCapKwh === null || remainKwh === null) {
      chg = {
        charge_type: stats.kw >= 10 ? 'DC Fast' : (stats.kw >= 2.2 ? 'Level 2 (240V)' : 'Level 1 (120V)'),
        min_to_80: null,
        min_to_100: null,
        curve_label: '--',
        charger_title: chargerKwLabel,
        verdict: `${chargerKwLabel}: Charging +${stats.kw} kW — confirm 40 vs 62 kWh for time-to-full estimate. ${balanceText}`
      };
    } else {
      const kwhNeeded = Math.max(0, healthCapKwh - remainKwh);
      const kwhTo80 = Math.max(0, healthCapKwh * (Math.max(0, 80 - stats.soc) / 100));
      const netRateKw = stats.kw >= 10 ? Math.min(stats.kw, 44) : (stats.kw >= 2.2 ? spec.l2NetKw : 1.15);
      const min80 = Math.round((kwhTo80 / netRateKw) * 60);
      const taperAdd = stats.soc < 92 ? 12 : Math.round(((100 - stats.soc) / 8) * 12);
      const min100 = Math.round((kwhNeeded / netRateKw) * 60) + taperAdd;
      chg = {
        charge_type: stats.kw >= 10 ? 'DC Fast' : (stats.kw >= 2.2 ? 'Level 2 (240V)' : 'Level 1 (120V)'),
        min_to_80: min80,
        min_to_100: min100,
        curve_label: fmtMins(min100),
        charger_title: chargerKwLabel,
        verdict: `${chargerKwLabel}: ~${fmtMins(min100)} to 100% (~${fmtMins(min80)} to 80%). ${balanceText}`
      };
    }
  }

  // Charge session +kWh added tracking & Wh/mi efficiency
  if (isCharging && remainKwh !== null) {
    if (!state.chargeSession.active || state.chargeSession.startKwh === null) {
      state.chargeSession.active = true;
      state.chargeSession.startKwh = remainKwh;
      state.chargeSession.addedKwh = 0;
    } else {
      state.chargeSession.addedKwh = Math.max(0, Math.round((remainKwh - state.chargeSession.startKwh) * 100) / 100);
    }
  } else if (!isCharging && state.chargeSession.active) {
    state.chargeSession.active = false;
    state.chargeSession.startKwh = null;
    state.chargeSession.addedKwh = 0;
    state.chargeAlertFired = false;
  }
  const effForWh = (state.effMode === 'auto' || smartRange.learnedMiles > 0)
    ? smartRange.predictedEff
    : (state.learnedEff > 0 ? state.learnedEff : activeEff);
  const whPerMi = effForWh > 0 ? Math.round(1000 / effForWh) : null;

  if (!state.system1) state.system1 = createSystem1State();
  const firstForecast = smartRange?.pinForecasts?.[0];
  const estTripSocPct = (firstForecast?.estKwh && healthCapKwh && healthCapKwh > 0)
    ? Math.min(95, Math.max(2, (firstForecast.estKwh / healthCapKwh) * 100))
    : 15;
  const rawAlt = state.latestCoords && state.latestCoords.alt !== null && state.latestCoords.alt !== undefined
    ? Number(state.latestCoords.alt)
    : null;
  const liveSensor = (state.liveSensorFusion && (now - state.liveSensorFusion.ts) <= 8000)
    ? state.liveSensorFusion
    : {};
  const specMaxKw = spec.id === 'ze1_62' ? 160 : (spec.ze1 ? 110 : 80);
  const system1 = tickSystem1(state.system1, {
    speedKph: hasFreshSpeed ? state.canPower.speedKph : 0,
    volts: stats.volts,
    amps: stats.amps,
    soc: stats.soc,
    soh: stats.soh,
    specMaxKw,
    avgF,
    heaterW,
    acW,
    spread,
    vAvg,
    cells,
    isCharging,
    gpsAltM: Number.isFinite(rawAlt) ? rawAlt : null,
    estTripSocPct
  }, liveSensor, now);

  return {
    hz: hzVal, ...stats, gids,
    packLabel: stats.ze1HoldAmbiguous ? 'ZE1 40/62 kWh (Hold)' : spec.label,
    kwhUsable: spec.kwhUsable,
    healthCapKwh, remainKwh, milesSelected, milesEcoModel, milesDrvModel, fullSelectedMiles, activeEff, whPerMi,
    chargeAddedKwh: state.chargeSession.addedKwh,
    smartRange,
    isBalanced, balanceText, practicalOutlook, avgF, cells, vMin, vMax, vAvg, spread, weakIdx,
    pwr, chg, vehiclePower, system1
  };
}
