// LeafPulse Pro — Verified Multi-Model Nissan Leaf Service Bay Engine
// Visual TPMS Studio + Guided Relearn (0x745/0x385), Persistent BCM (0x745/0x765) & VSP (0x73F/0x761),
// ZE1 EPB Pad-Service Mode (0x740/0x760), Read-First ECU Capability Probing & Brake Blending Math.

import { state, storageGet, storageSet, formatUdsFailureDiagnostic } from './state.js';
import { withBusLock, setCanTarget, queryLbc, restoreLbcBus, pushRawCanLog } from './ble-transport.js';
import { parseIsotp } from './decoders.js';
import { evaluateControlSafety, getLeafControlModelMeta } from './vehicle-controls.js';

export const BCM_REQ = '745';
export const BCM_RESP = '765';
export const VSP_REQ = '73F';
export const VSP_RESP = '761';
export const EPB_REQ = '740';
export const EPB_RESP = '760';

export const TPMS_RELEARN_TARGETS = [
  { key: 'fl', label: 'Front Left (FL)', psi: 35 },
  { key: 'fr', label: 'Front Right (FR)', psi: 32 },
  { key: 'rr', label: 'Rear Right (RR)', psi: 29 },
  { key: 'rl', label: 'Rear Left (RL)', psi: 26 }
];

export const DEFAULT_BCM_PREFS = {
  autoLock: 'speed',       // 'off' | 'speed' | 'shift'
  autoUnlock: 'park',      // 'off' | 'park' | 'ign_off'
  selectiveUnlock: 'driver', // 'driver' | 'all'
  lockHornChirp: true,
  headlightDelaySec: 45    // 0 | 30 | 45 | 60 | 90
};

export const DEFAULT_VSP_PREFS = {
  startupChime: true,
  forwardSound: true,
  reverseSound: true,
  chargeChime: true
};

export const DEFAULT_TPMS_WHEEL_MAP = {
  fl: 'fl',
  fr: 'fr',
  rl: 'rl',
  rr: 'rr'
};

function loadJsonPref(key, fallback) {
  try {
    const raw = storageGet(key);
    if (!raw) return Object.assign({}, fallback);
    return Object.assign({}, fallback, JSON.parse(raw));
  } catch (e) {
    return Object.assign({}, fallback);
  }
}

export function loadServiceProPrefs() {
  return {
    tpmsTargetPsi: Math.max(28, Math.min(44, parseFloat(storageGet('lp_tpms_target_psi', '36')) || 36)),
    tpmsWheelMap: loadJsonPref('lp_tpms_wheel_map', DEFAULT_TPMS_WHEEL_MAP),
    bcm: loadJsonPref('lp_bcm_prefs', DEFAULT_BCM_PREFS),
    vsp: loadJsonPref('lp_vsp_prefs', DEFAULT_VSP_PREFS)
  };
}

export function saveServiceProPrefs(prefs) {
  if (!prefs) return;
  if (prefs.tpmsTargetPsi !== undefined) {
    storageSet('lp_tpms_target_psi', String(Math.max(28, Math.min(44, Number(prefs.tpmsTargetPsi) || 36))));
  }
  if (prefs.tpmsWheelMap) storageSet('lp_tpms_wheel_map', JSON.stringify(prefs.tpmsWheelMap));
  if (prefs.bcm) storageSet('lp_bcm_prefs', JSON.stringify(prefs.bcm));
  if (prefs.vsp) storageSet('lp_vsp_prefs', JSON.stringify(prefs.vsp));
}

// --- 1. Visual TPMS Health, Axle Balance & Tire-Rotation Mapping ---
export function applyTpmsWheelMap(rawPsi = {}, wheelMap = DEFAULT_TPMS_WHEEL_MAP) {
  const m = Object.assign({}, DEFAULT_TPMS_WHEEL_MAP, wheelMap || {});
  return {
    fl: rawPsi[m.fl] ?? null,
    fr: rawPsi[m.fr] ?? null,
    rl: rawPsi[m.rl] ?? null,
    rr: rawPsi[m.rr] ?? null
  };
}

export function rotateTpmsWheelMap(currentMap = DEFAULT_TPMS_WHEEL_MAP, pattern = 'front_rear') {
  const cur = Object.assign({}, DEFAULT_TPMS_WHEEL_MAP, currentMap || {});
  if (pattern === 'reset') return Object.assign({}, DEFAULT_TPMS_WHEEL_MAP);
  if (pattern === 'cross') {
    return { fl: cur.rr, fr: cur.rl, rl: cur.fl, rr: cur.fr };
  }
  // Default: Front-to-Rear rotation (FL <-> RL, FR <-> RR)
  return { fl: cur.rl, fr: cur.rr, rl: cur.fl, rr: cur.fr };
}

export function evaluateTpmsHealth(mappedPsi = {}, targetPsi = 36) {
  const target = Math.max(28, Math.min(44, Number(targetPsi) || 36));
  const corners = {};
  let lowCount = 0;
  let highCount = 0;
  let validCount = 0;

  for (const k of ['fl', 'fr', 'rl', 'rr']) {
    const val = mappedPsi[k];
    if (val === null || val === undefined || val < 15) {
      corners[k] = { psi: null, delta: null, status: 'stale', label: '--' };
      continue;
    }
    validCount++;
    const delta = Math.round((val - target) * 10) / 10;
    let status = 'ok';
    if (delta <= -3.0) { status = 'low'; lowCount++; }
    else if (delta >= 4.0) { status = 'high'; highCount++; }
    else if (Math.abs(delta) >= 2.0) { status = 'warn'; }
    corners[k] = {
      psi: Math.round(val * 10) / 10,
      delta,
      status,
      label: delta === 0 ? 'Target' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)} PSI`
    };
  }

  const frontDiff = (corners.fl.psi !== null && corners.fr.psi !== null)
    ? Math.round(Math.abs(corners.fl.psi - corners.fr.psi) * 10) / 10
    : null;
  const rearDiff = (corners.rl.psi !== null && corners.rr.psi !== null)
    ? Math.round(Math.abs(corners.rl.psi - corners.rr.psi) * 10) / 10
    : null;
  const maxAxleImbalance = Math.max(frontDiff || 0, rearDiff || 0);
  const axleImbalance = maxAxleImbalance >= 3.5;

  let summary = 'Awaiting 0x385 wheel telemetry';
  let severity = 'muted';
  if (validCount > 0) {
    if (lowCount > 0) {
      summary = `${lowCount} tire${lowCount > 1 ? 's' : ''} low (>3 PSI below ${target} PSI target)`;
      severity = 'danger';
    } else if (axleImbalance) {
      summary = `Axle L/R split ${maxAxleImbalance.toFixed(1)} PSI — equalize pressures`;
      severity = 'warn';
    } else if (highCount > 0) {
      summary = `${highCount} tire${highCount > 1 ? 's' : ''} over-inflated (+4 PSI above target)`;
      severity = 'warn';
    } else {
      summary = `All ${validCount} active tires balanced near ${target} PSI`;
      severity = 'ok';
    }
  }

  return { target, corners, validCount, lowCount, highCount, frontDiff, rearDiff, axleImbalance, summary, severity };
}

export function evaluateTpmsRelearnMatch(rawPsi = {}) {
  const results = TPMS_RELEARN_TARGETS.map((t) => {
    const cur = rawPsi[t.key];
    const matched = cur !== null && cur !== undefined && Math.abs(cur - t.psi) <= 1.5;
    return { ...t, currentPsi: cur ?? null, matched };
  });
  const matchedCount = results.filter(r => r.matched).length;
  return { steps: results, matchedCount, allMatched: matchedCount === 4 };
}

// --- 2. Persistent BCM & VSP Frame Builders (UDS 0x745 & VSP 0x789) ---
export function buildBcmCustomizationFrames(prefs = DEFAULT_BCM_PREFS) {
  const p = Object.assign({}, DEFAULT_BCM_PREFS, prefs || {});
  const autoLockCode = p.autoLock === 'speed' ? 0x01 : (p.autoLock === 'shift' ? 0x02 : 0x00);
  const autoUnlockCode = p.autoUnlock === 'park' ? 0x01 : (p.autoUnlock === 'ign_off' ? 0x02 : 0x00);
  const selectiveCode = p.selectiveUnlock === 'all' ? 0x01 : 0x00;
  const chirpCode = p.lockHornChirp ? 0x01 : 0x00;
  const delayMap = { 0: 0x00, 30: 0x01, 45: 0x02, 60: 0x03, 90: 0x04 };
  const delayCode = delayMap[Number(p.headlightDelaySec)] ?? 0x02;

  const hex2 = (n) => (n & 0xFF).toString(16).toUpperCase().padStart(2, '0');
  return [
    { key: 'autoLock', label: 'Auto Door Lock', payload: `3B11${hex2(autoLockCode)}` },
    { key: 'autoUnlock', label: 'Auto Door Unlock', payload: `3B12${hex2(autoUnlockCode)}` },
    { key: 'selectiveUnlock', label: 'Selective Unlock', payload: `3B13${hex2(selectiveCode)}` },
    { key: 'lockHornChirp', label: 'Lock Horn Chirp', payload: `3B14${hex2(chirpCode)}` },
    { key: 'headlightDelaySec', label: 'Headlight Auto-Off Delay', payload: `3B15${hex2(delayCode)}` }
  ];
}

export function buildVspSoundMask(prefs = DEFAULT_VSP_PREFS) {
  const p = Object.assign({}, DEFAULT_VSP_PREFS, prefs || {});
  let mask = 0;
  if (p.startupChime) mask |= 0x01;
  if (p.forwardSound) mask |= 0x02;
  if (p.reverseSound) mask |= 0x04;
  if (p.chargeChime) mask |= 0x08;
  return mask;
}

export function buildVspWritePayload(prefs = DEFAULT_VSP_PREFS) {
  const mask = buildVspSoundMask(prefs);
  return `3B01${mask.toString(16).toUpperCase().padStart(2, '0')}`;
}

export function isVspWritableForModel(packProfileId, vehicleYear, vehicleChassis, detectedSpec) {
  const meta = getLeafControlModelMeta(packProfileId, vehicleYear, vehicleChassis, detectedSpec);
  const yr = Number(vehicleYear) || null;
  if (meta.gen === 'ZE1') {
    if (yr && yr <= 2019) {
      return {
        writable: true,
        gen: meta.gen,
        reason: `${yr} early ZE1 supports VSP probing on EV-CAN (0x73F → 0x761) in Park; some firmware locks channels under UNECE/FMVSS rules.`
      };
    }
    return {
      writable: false,
      gen: meta.gen,
      reason: '2020–2025 ZE1 locks VSP pedestrian sound in hardware under FMVSS-141 & Central Gateway (CGW).'
    };
  }
  return {
    writable: true,
    gen: meta.gen,
    reason: `${meta.yearLabel} supports VSP ECU (0x73F → 0x761) channel customization in Park.`
  };
}

export function isEpbSupportedForModel(packProfileId, vehicleYear, vehicleChassis, detectedSpec) {
  const meta = getLeafControlModelMeta(packProfileId, vehicleYear, vehicleChassis, detectedSpec);
  if (meta.gen === 'ZE1') {
    return {
      supported: true,
      gen: meta.gen,
      reason: `${meta.yearLabel} uses rear caliper EPB motors via ABS/VDC ECU (0x740 → 0x760). Chock wheels in Park (IGN ON).`
    };
  }
  return {
    supported: false,
    gen: meta.gen,
    reason: `N/A on ${meta.yearLabel} — 2011–2017 ZE0/AZE0 Leafs use a mechanical parking brake (no rear EPB motors on 0x740).`
  };
}

async function runSingleEcuRoutine({ reqId, respId, payloads, safetyCtx, label, ecuName = 'ECU', capKey = null, previewNote }) {
  const safety = evaluateControlSafety(safetyCtx);
  if (safety.blockedReason) {
    return { ok: false, blocked: true, preview: false, message: safety.blockedReason };
  }
  if (!safety.allowedLive) {
    return {
      ok: true,
      blocked: false,
      preview: true,
      frames: payloads,
      message: previewNote || `${label} saved in Interactive Preview (${payloads.join(', ')}). Connect scanner in Park (0.0 mph) to write to ECU.`
    };
  }

  let accepted = 0;
  let lastSvc = null;
  let lastNrc = null;
  state.pausedForTask = true;
  try {
    await withBusLock(async () => {
      try {
        await setCanTarget(reqId, respId);

        // Unlock extended diagnostic session
        let sessOk = false;
        for (const sess of ['10C0', '1003']) {
          const s = parseIsotp(await queryLbc(sess, 1200), respId);
          if (s.length >= 2 && s[0] === 0x50) { sessOk = true; break; }
          if (s.length >= 3 && s[0] === 0x7F) { lastSvc = s[1]; lastNrc = s[2]; }
        }
        if (!sessOk) {
          pushRawCanLog('NOTE', `${label}: no 0x50 session reply on ${reqId}/${respId}, attempting direct frame`);
        }

        for (const frame of payloads) {
          const reply = parseIsotp(await queryLbc(frame, 1800), respId);
          if (reply.length && (reply[0] === 0x7B || reply[0] === 0x71 || reply[0] === 0x6E || reply[0] === 0x62)) {
            accepted++;
          } else if (reply.length >= 3 && reply[0] === 0x7F) {
            lastSvc = reply[1];
            lastNrc = reply[2];
          }
        }
      } finally {
        try { await restoreLbcBus(); } catch (e) {}
      }
    });
  } finally {
    state.pausedForTask = false;
  }

  const capObj = capKey && state.ecuCapabilities ? state.ecuCapabilities[capKey] : null;
  if (accepted > 0) {
    const msg = `${label} applied (${accepted}/${payloads.length} ECU frames confirmed on ${reqId}→${respId}).`;
    if (capObj) {
      capObj.probed = true;
      capObj.lastNrc = null;
      capObj.lastDiag = msg;
    }
    return {
      ok: true,
      blocked: false,
      preview: false,
      accepted,
      total: payloads.length,
      message: msg
    };
  }

  const diagMsg = lastNrc !== null
    ? formatUdsFailureDiagnostic(lastSvc ?? 0x31, lastNrc, ecuName)
    : `No reply from ${ecuName} (${reqId}→${respId}) — verify IGN ON & correct CAN pins.`;
  if (capObj) {
    capObj.probed = true;
    capObj.lastNrc = lastNrc;
    capObj.lastDiag = diagMsg;
    if (capKey === 'epb' && lastNrc === 0x33) capObj.securityRequired = true;
  }
  return {
    ok: false,
    blocked: false,
    preview: false,
    nrc: lastNrc,
    svc: lastSvc,
    diag: diagMsg,
    message: `${label} not confirmed: ${diagMsg}`
  };
}

export async function probeServiceCapabilities(safetyCtx = {}, modelArgs = {}) {
  const packId = modelArgs.packProfileId ?? state.selectedProfile;
  const yr = modelArgs.vehicleYear ?? state.vehicleYear;
  const ch = modelArgs.vehicleChassis ?? state.vehicleChassis;
  const spec = modelArgs.detectedSpec ?? state.detectedSpec;

  const vspCompat = isVspWritableForModel(packId, yr, ch, spec);
  const epbCompat = isEpbSupportedForModel(packId, yr, ch, spec);
  const safety = evaluateControlSafety(safetyCtx);

  if (!safety.allowedLive) {
    state.ecuCapabilities = {
      bcm: { ...state.ecuCapabilities.bcm, probed: false, lastDiag: 'Preview mode — connect scanner in Park (IGN ON) to probe BCM 0x745.' },
      vsp: { ...state.ecuCapabilities.vsp, probed: false, writable: vspCompat.writable, lastDiag: vspCompat.reason },
      epb: { ...state.ecuCapabilities.epb, probed: false, supported: epbCompat.supported, lastDiag: epbCompat.reason }
    };
    return {
      ok: true,
      preview: true,
      capabilities: state.ecuCapabilities,
      message: `Model matrix ready (${vspCompat.gen}): VSP ${vspCompat.writable ? 'Probed/Ready' : 'FMVSS-141 Locked'} · EPB ${epbCompat.supported ? 'ZE1 Ready' : 'N/A (Mech Brake)'}.`
    };
  }

  state.pausedForTask = true;
  try {
    await withBusLock(async () => {
      try {
        // 1. Probe BCM (0x745 -> 0x765) non-destructively
        await setCanTarget(BCM_REQ, BCM_RESP);
        let bcmSessOk = false;
        let bcmNrc = null;
        for (const sess of ['10C0', '1003']) {
          const s = parseIsotp(await queryLbc(sess, 1200), BCM_RESP);
          if (s.length >= 2 && s[0] === 0x50) { bcmSessOk = true; break; }
          if (s.length >= 3 && s[0] === 0x7F) bcmNrc = s[2];
        }
        const bcmRead = parseIsotp(await queryLbc('22C001', 1200), BCM_RESP);
        const bcmAlive = bcmSessOk || (bcmRead.length > 0 && bcmRead[0] === 0x62);
        if (bcmAlive) {
          state.carCanStatus = 'live';
          state.carCanMissStreak = 0;
        }
        state.ecuCapabilities.bcm = {
          ...state.ecuCapabilities.bcm,
          probed: true,
          sessionOk: bcmSessOk,
          customSupported: bcmAlive,
          tpmsSupported: bcmAlive,
          lastNrc: bcmAlive ? null : bcmNrc,
          lastDiag: bcmAlive
            ? 'BCM 0x745 online (extended diagnostic session verified).'
            : (bcmNrc !== null ? formatUdsFailureDiagnostic(0x10, bcmNrc, 'BCM') : 'BCM 0x745 silent — requires CAR-CAN pins 6/14 & IGN ON.')
        };

        // 2. Probe VSP (0x73F -> 0x761) if model allows customization
        if (vspCompat.writable) {
          await setCanTarget(VSP_REQ, VSP_RESP);
          let vspSessOk = false;
          let vspNrc = null;
          for (const sess of ['10C0', '1003']) {
            const s = parseIsotp(await queryLbc(sess, 1200), VSP_RESP);
            if (s.length >= 2 && s[0] === 0x50) { vspSessOk = true; break; }
            if (s.length >= 3 && s[0] === 0x7F) vspNrc = s[2];
          }
          state.ecuCapabilities.vsp = {
            probed: true,
            writable: vspSessOk,
            lastNrc: vspSessOk ? null : vspNrc,
            lastDiag: vspSessOk
              ? 'VSP 0x73F online & session unlocked.'
              : (vspNrc !== null ? formatUdsFailureDiagnostic(0x10, vspNrc, 'VSP') : 'VSP 0x73F silent (requires EV-CAN pins 12/13 & IGN ON).')
          };
        } else {
          state.ecuCapabilities.vsp = {
            probed: true,
            writable: false,
            lastNrc: null,
            lastDiag: vspCompat.reason
          };
        }

        // 3. Probe EPB (0x740 -> 0x760) ONLY on 2018+ ZE1
        if (epbCompat.supported) {
          await setCanTarget(EPB_REQ, EPB_RESP);
          const s = parseIsotp(await queryLbc('1003', 1200), EPB_RESP);
          const epbOk = s.length >= 2 && s[0] === 0x50;
          const epbNrc = (s.length >= 3 && s[0] === 0x7F) ? s[2] : null;
          state.ecuCapabilities.epb = {
            probed: true,
            supported: true,
            securityRequired: epbNrc === 0x33,
            lastNrc: epbOk ? null : epbNrc,
            lastDiag: epbOk
              ? 'ZE1 ABS/EPB 0x740 extended session ready.'
              : (epbNrc !== null ? formatUdsFailureDiagnostic(0x10, epbNrc, 'ABS/EPB') : 'ABS/EPB 0x740 silent — verify IGN ON & CAR-CAN.')
          };
        } else {
          state.ecuCapabilities.epb = {
            probed: true,
            supported: false,
            securityRequired: false,
            lastNrc: null,
            lastDiag: epbCompat.reason
          };
        }
      } finally {
        try { await restoreLbcBus(); } catch (e) {}
      }
    });
  } finally {
    state.pausedForTask = false;
  }

  return {
    ok: true,
    preview: false,
    capabilities: state.ecuCapabilities,
    message: `ECU Probe Complete — BCM: ${state.ecuCapabilities.bcm.sessionOk ? 'Ready' : 'Check Bus'} · VSP: ${state.ecuCapabilities.vsp.writable ? 'Ready' : 'Locked/Silent'} · EPB: ${state.ecuCapabilities.epb.supported ? 'ZE1 Ready' : 'N/A'}`
  };
}

export async function startTpmsRelearnRoutine(safetyCtx = {}) {
  const relearnMatch = evaluateTpmsRelearnMatch(state.tpmsPsi || {});
  const modelMeta = getLeafControlModelMeta(state.selectedProfile, state.vehicleYear, state.vehicleChassis, state.detectedSpec);
  const ze1Note = modelMeta.gen === 'ZE1'
    ? ' Note: 2018+ ZE1 trims often require an LF sensor activation tool in addition to pressure-drop mode.'
    : '';
  const pressureHint = relearnMatch.allMatched
    ? 'All 4 target pressures (35/32/29/26 PSI) detected!'
    : 'Set tires to 35/32/29/26 PSI, connect in Park to send BCM 31 01 01 01, then drive >15 mph.';

  return runSingleEcuRoutine({
    reqId: BCM_REQ,
    respId: BCM_RESP,
    payloads: ['31010101'],
    safetyCtx,
    ecuName: 'BCM',
    capKey: 'bcm',
    label: 'TPMS Registration Mode',
    previewNote: `TPMS Relearn Wizard armed (Preview). ${pressureHint}${ze1Note}`
  });
}

export async function applyBcmCustomization(prefs, safetyCtx = {}) {
  const frames = buildBcmCustomizationFrames(prefs);
  return runSingleEcuRoutine({
    reqId: BCM_REQ,
    respId: BCM_RESP,
    payloads: frames.map(f => f.payload),
    safetyCtx,
    ecuName: 'BCM',
    capKey: 'bcm',
    label: 'BCM Settings Write',
    previewNote: `BCM settings staged (${frames.length} rules). Connect scanner in Park (0.0 mph) to flash BCM 0x745.`
  });
}

export async function applyVspCustomization(prefs, safetyCtx = {}, modelArgs = {}) {
  const compat = isVspWritableForModel(
    modelArgs.packProfileId ?? state.selectedProfile,
    modelArgs.vehicleYear ?? state.vehicleYear,
    modelArgs.vehicleChassis ?? state.vehicleChassis,
    modelArgs.detectedSpec ?? state.detectedSpec
  );
  if (!compat.writable) {
    return { ok: false, blocked: true, preview: false, message: compat.reason };
  }
  const payload = buildVspWritePayload(prefs);
  return runSingleEcuRoutine({
    reqId: VSP_REQ,
    respId: VSP_RESP,
    payloads: [payload],
    safetyCtx,
    ecuName: 'VSP',
    capKey: 'vsp',
    label: 'VSP Pedestrian Sound Write',
    previewNote: `VSP sound profile staged (${payload}). Connect scanner in Park (0.0 mph) on ZE0/AZE0 to apply to ECU 0x73F.`
  });
}

export async function runEpbServiceMode(action = 'retract', safetyCtx = {}, modelArgs = {}) {
  const isRetract = action === 'retract';
  const payload = isRetract ? '31010201' : '31010202';
  const safety = evaluateControlSafety(safetyCtx);
  const compat = isEpbSupportedForModel(
    modelArgs.packProfileId ?? state.selectedProfile,
    modelArgs.vehicleYear ?? state.vehicleYear,
    modelArgs.vehicleChassis ?? state.vehicleChassis,
    modelArgs.detectedSpec ?? state.detectedSpec
  );

  // Enforce strict model gate whenever connected live, VIN-identified as ZE0/AZE0, or explicitly requested
  if (!compat.supported && (safety.allowedLive || modelArgs.forceModelGate || state.vehicleVin)) {
    return { ok: false, blocked: true, preview: false, message: compat.reason };
  }

  return runSingleEcuRoutine({
    reqId: EPB_REQ,
    respId: EPB_RESP,
    payloads: [payload],
    safetyCtx,
    ecuName: 'ABS/EPB',
    capKey: 'epb',
    label: isRetract ? 'EPB Pad-Change Retract' : 'EPB Recalibrate & Clamp',
    previewNote: `${isRetract ? 'EPB Retract' : 'EPB Recalibrate'} staged (${payload}). Chock wheels, keep IGN ON at 0.0 mph, and connect scanner on 2018+ ZE1 to execute.`
  });
}

// --- 3. Live Hydraulic vs. Electric Regen Brake Blending Physics ---
// Nissan Leaf CAR-CAN 0x292 byte 6: brake hydraulic pressure (~0–200 raw counts; ~0.4 bar/count)
export function decodeBrakePressure292(bytes) {
  if (!Array.isArray(bytes) || bytes.length < 7) return null;
  const raw = bytes[6];
  if (raw === 0xFF) return null;
  // Deadband < 2 counts is resting sensor offset
  const cleanRaw = raw <= 2 ? 0 : (raw - 2);
  const bar = Math.round(cleanRaw * 0.4 * 10) / 10;
  return { raw: cleanRaw, bar, psi: Math.round(bar * 14.5038) };
}

export function computeBrakeBlending({ kw = 0, speedKph = 0, brakeBar = 0, isCharging = false, hasBrakeTelemetry = true } = {}) {
  const spd = Math.max(0, Number(speedKph) || 0);
  const bar = Math.max(0, Number(brakeBar) || 0);
  const regenKw = (!isCharging && Number(kw) < -0.25) ? Math.abs(Number(kw)) : 0;

  if (!hasBrakeTelemetry) {
    const activeRegen = regenKw >= 0.4;
    return {
      active: activeRegen,
      telemetryAvailable: false,
      regenKw: Math.round(regenKw * 10) / 10,
      frictionKw: 0,
      brakeBar: 0,
      barLabel: '-- bar (Needs 0x292)',
      regenSharePct: 100,
      frictionSharePct: 0,
      grade: activeRegen ? 'Regen Est. (No 0x292)' : (spd > 2 ? 'Driving (No 0x292)' : 'EV-CAN Only')
    };
  }

  // Approximate hydraulic friction thermal power: proportional to rotor clamping pressure (bar) × wheel speed (m/s)
  // Calibrated for ~1,580 kg Leaf dual-piston front + rear discs (~0.038 kW per bar·(km/h) effective)
  const frictionKw = spd > 1.5 && bar > 0.5
    ? Math.round(Math.min(180, bar * spd * 0.038) * 10) / 10
    : 0;

  const totalStopKw = regenKw + frictionKw;
  const isBraking = totalStopKw >= 0.4 || bar >= 1.5;

  if (!isBraking) {
    return {
      active: false,
      telemetryAvailable: true,
      regenKw: 0,
      frictionKw: 0,
      brakeBar: Math.round(bar * 10) / 10,
      barLabel: `${(Math.round(bar * 10) / 10).toFixed(1)} bar`,
      regenSharePct: 100,
      frictionSharePct: 0,
      grade: spd > 2 ? (Number(kw) > 0.5 ? 'Driving' : 'Coasting') : 'Standstill'
    };
  }

  const regenSharePct = totalStopKw > 0.1
    ? Math.max(0, Math.min(100, Math.round((regenKw / totalStopKw) * 100)))
    : (bar > 1.5 ? 0 : 100);
  const frictionSharePct = 100 - regenSharePct;

  let grade = 'Pure Regen';
  if (regenSharePct < 35) grade = 'Friction Heavy';
  else if (regenSharePct < 88) grade = 'Blended';

  return {
    active: true,
    telemetryAvailable: true,
    regenKw: Math.round(regenKw * 10) / 10,
    frictionKw: Math.round(frictionKw * 10) / 10,
    brakeBar: Math.round(bar * 10) / 10,
    barLabel: `${(Math.round(bar * 10) / 10).toFixed(1)} bar`,
    regenSharePct,
    frictionSharePct,
    grade
  };
}

// --- 4. 96-Cell Shunt Balancing Convergence Estimator ---
export function summarizeCellShunts(cells = [], shuntSet = new Set()) {
  const activeIndices = Array.from(shuntSet || [])
    .filter(i => Number.isInteger(i) && i >= 0 && i < 96)
    .sort((a, b) => a - b);
  const count = activeIndices.length;

  let spread = null;
  const valid = Array.isArray(cells) ? cells.filter(v => typeof v === 'number' && v > 2000 && v < 4500) : [];
  if (valid.length >= 2) {
    spread = Math.max(...valid) - Math.min(...valid);
  }

  let status = 'Idle (pack settled)';
  if (count > 0) {
    status = spread !== null && spread <= 18
      ? `Fine-trimming ${count} high cells`
      : `Active balancing ${count} cells`;
  } else if (spread !== null && spread > 35) {
    status = 'Spread >35 mV — plug in to 100% to trigger shunts';
  }

  const previewIds = activeIndices.slice(0, 6).map(i => `#${i + 1}`).join(', ');
  const suffix = activeIndices.length > 6 ? ` +${activeIndices.length - 6}` : '';
  return {
    count,
    activeIndices,
    listLabel: count > 0 ? `${previewIds}${suffix}` : 'None active',
    status
  };
}
