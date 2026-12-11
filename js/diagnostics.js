// LeafPulse v8.0 — Multi-ECU Diagnostics (7F 14 78 + 54 Erase Handling),
// Cross-VIN Reset, Odometer 0x5C5, VCM Charge Counters, TPMS 0x385, & Guarded Service Backup

import {
  LBC_RESP_ID,
  ECU_TARGETS,
  VIN_YEAR_MAP,
  LEAF_DTC_MAP,
  UDS_NRC_MAP,
  formatUdsFailureDiagnostic,
  state,
  uiHooks,
  storageSet,
  haptic,
  cToF,
  isBleConnected,
  resetStateDebounce,
  resetVehicleSession,
  persistLastSession
} from './state.js';

import {
  withBusLock,
  sendCmd,
  setCanTarget,
  waitForDelayedReply,
  restoreLbcBus,
  sniffCanFrame,
  parseHexBytes,
  queryLbc,
  pushRawCanLog
} from './ble-transport.js';

import {
  parseIsotp,
  decodeGroup61,
  computeVehiclePowerState
} from './decoders.js';

export async function pollVinOnce() {
  try {
    const lines = await queryLbc('2181', 5000);
    const p = parseIsotp(lines, LBC_RESP_ID);
    if (p.length >= 19 && p[0] === 0x61 && p[1] === 0x81) {
      let ascii = '';
      for (let i = 2; i < p.length; i++) {
        if (p[i] >= 48 && p[i] <= 90) ascii += String.fromCharCode(p[i]);
      }
      const m = ascii.match(/[A-HJ-NPR-Z0-9]{17}/);
      if (m) {
        const parsedVin = m[0];
        // Cross-vehicle state isolation: if a newly parsed VIN differs from cached VIN, flush session state
        if (state.vehicleVin && state.vehicleVin !== parsedVin) {
          const keepAdapter = Object.assign({}, state.adapterInfo);
          resetVehicleSession();
          state.adapterInfo = keepAdapter;
          uiHooks.renderTpms();
          uiHooks.renderDtcs();
          uiHooks.renderServicePanel();
          uiHooks.logNote(`New VIN detected (${parsedVin.slice(-6)}) — cleared prior vehicle session.`);
        }
        state.vehicleVin = parsedVin;
        const ch = state.vehicleVin.slice(3, 6);
        if (ch === 'AZ0' || ch === 'AZ1') state.vehicleChassis = ch;
        const yrChar = state.vehicleVin[9];
        if (VIN_YEAR_MAP[yrChar]) state.vehicleYear = VIN_YEAR_MAP[yrChar];
        uiHooks.setVinStatus(
          `VIN Verified: ${state.vehicleYear || ''} ${state.vehicleChassis || 'Leaf'} (${state.vehicleVin.slice(0, 6)}...${state.vehicleVin.slice(-4)})`
        );
      }
    }
  } catch (e) {}
}

export async function pollGroup61() {
  if (!state.cachedGroup61.supported) return;
  try {
    const lines = await queryLbc('2161', 5000);
    const p = parseIsotp(lines, LBC_RESP_ID);
    if (p.length >= 3 && p[0] === 0x7F && p[1] === 0x21) {
      state.cachedGroup61.supported = false;
      return;
    }
    const g61 = decodeGroup61(p);
    if (g61) {
      if (g61.hx !== null) state.cachedGroup61.hx = g61.hx;
      if (g61.soh !== null) state.cachedGroup61.soh = g61.soh;
      if (g61.ah !== null) state.cachedGroup61.ah = g61.ah;
    }
  } catch (e) {}
}

// VCM QC & L1/L2 Charge Counters (797 -> 79A).
// Executed once on attachAndStart() and resetLink() under withBusLock after pollGroup61().
// On 2011–12 ZE0 adapters wired to EV-CAN pins 12/13, VCM times out cleanly leaving qc/l1l2 null.
export async function pollChargeCountsOnce() {
  try {
    await setCanTarget('797', '79A');

    const qcLines = await queryLbc('221203', 1600);
    const qcP = parseIsotp(qcLines, '79A');
    if (qcP.length >= 5 && qcP[0] === 0x62 && qcP[1] === 0x12 && qcP[2] === 0x03) {
      const val = (qcP[3] << 8) | qcP[4];
      if (val < 65000) state.vehicleStats.qc = val;
    }

    const l1l2Lines = await queryLbc('221205', 1600);
    const l1l2P = parseIsotp(l1l2Lines, '79A');
    if (l1l2P.length >= 5 && l1l2P[0] === 0x62 && l1l2P[1] === 0x12 && l1l2P[2] === 0x05) {
      const val = (l1l2P[3] << 8) | l1l2P[4];
      if (val < 65000) state.vehicleStats.l1l2 = val;
    }
  } catch (e) {
    // Cleanly ignore VCM timeout on EV-CAN-only adapters
  } finally {
    try { await restoreLbcBus(); } catch (e) {}
  }
}

// Odometer (CAR-CAN 0x5C5): 24-bit unsigned int at b[1..3] (km on ZE0/AZE0/CA ZE1, mi on US ZE1)
export async function pollOdometerOnce(restoreBus = true) {
  try {
    const f5c5 = await sniffCanFrame('5C5', 240);
    if (f5c5) {
      const b = parseHexBytes(f5c5);
      if (b.length >= 4) {
        const val = ((b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
        if (val > 0 && val < 999999) {
          state.vehicleStats.odo = val;
          state.canPower.hasLiveCan = true;
          return val;
        }
      }
    }
    return null;
  } finally {
    if (restoreBus) {
      try { await restoreLbcBus(); } catch (e) {}
    }
  }
}

// CAR-CAN only (pins 6/14): 11A (READY state), 284 (wheel speed), 292 (brake pressure), 54F (A/C & cabin temp), 54C (ambient temp), 5BC (GIDs), 5C5 (odometer)
// Adaptive bus-skip: if 3 sweeps confirm EV-CAN-only (2011-12 ZE0 pins 12/13), skip blocking sniffs & re-probe every 30s.
export async function pollClimateAndAux(fullClimate = true) {
  const now = Date.now();
  if (state.carCanStatus === 'ev_only' && (now - (state.lastCarCanProbeMs || 0)) < 30000) {
    return false;
  }

  let gotCarCanFrame = false;
  let abortedEarlyOnEvOnly = false;
  try {
    const f11a = await sniffCanFrame('11A', 220);
    if (f11a) {
      gotCarCanFrame = true;
      const b = parseHexBytes(f11a);
      if (b.length >= 2) {
        state.canPower.shifter11A = (b[0] >> 4) & 0x0F;
        // Nissan Leaf 0x11A byte 1 bit 6 (0x40) = Vehicle READY (Drive-Ready / HV contactors closed for driving)
        state.canPower.isReady11A = (b[1] & 0x40) !== 0;
        state.canPower.last11AMs = Date.now();
        state.canPower.hasLiveCan = true;
      }
    }

    const f284 = await sniffCanFrame('284', 240);
    if (f284) {
      gotCarCanFrame = true;
      const b = parseHexBytes(f284);
      if (b.length >= 6) {
        // Nissan Leaf 0x284 bytes 4..5: 16-bit unsigned vehicle speed at 0.01 km/h per bit
        const kph = ((b[4] << 8) | b[5]) * 0.01;
        if (kph >= 0 && kph < 240) {
          state.canPower.speedKph = Math.round(kph * 10) / 10;
          state.canPower.lastSpeedMs = Date.now();
          state.canPower.hasLiveCan = true;
        }
      }
    } else if (Date.now() - state.canPower.lastSpeedMs > 4500) {
      state.canPower.speedKph = 0;
    }

    if (state.carCanStatus === 'ev_only' && !f11a && !f284) {
      state.lastCarCanProbeMs = Date.now();
      abortedEarlyOnEvOnly = true;
      return false;
    }

    // Nissan Leaf CAR-CAN 0x292 byte 6: hydraulic brake master-cylinder pressure (~0.4 bar/count)
    const f292 = await sniffCanFrame('292', 180);
    if (f292) {
      gotCarCanFrame = true;
      const b = parseHexBytes(f292);
      if (b.length >= 7 && b[6] !== 0xFF) {
        const cleanRaw = b[6] <= 2 ? 0 : (b[6] - 2);
        state.canPower.brakeBar = Math.round(cleanRaw * 0.4 * 10) / 10;
        state.canPower.lastBrakeMs = Date.now();
        state.canPower.hasLiveBrakePressure = true;
        state.canPower.hasLiveCan = true;
      }
    } else if (Date.now() - state.canPower.lastBrakeMs > 3000) {
      state.canPower.brakeBar = 0;
      if (state.canPower.lastBrakeMs === 0 || (Date.now() - state.canPower.lastBrakeMs) > 15000) {
        state.canPower.hasLiveBrakePressure = false;
      }
    }

    if (fullClimate) {
      const f54f = await sniffCanFrame('54F', 240);
      if (f54f) {
        gotCarCanFrame = true;
        const b = parseHexBytes(f54f);
        if (b.length >= 8) {
          if (b[0] > 0 && b[0] < 0xFE) state.canPower.cabinTempF = cToF((b[0] * 0.5) - 14);
          if (b[1] < 0xFE) state.canPower.acW = b[1] * 50;
          // Nissan Leaf 0x54F byte 5 low 6 bits: PTC / cabin heater power in 300 W steps
          if (b[5] < 0xFE) state.canPower.heaterW = Math.min(6000, (b[5] & 0x3F) * 300);
          state.canPower.hasLiveCan = true;
        }
      }

      // If 11A, 284, 292, and 54F are all silent on an unconfirmed link, stop burning timeouts on remaining frames
      if (!gotCarCanFrame && state.carCanStatus !== 'live') {
        abortedEarlyOnEvOnly = true;
      } else {
        const f54c = await sniffCanFrame('54C', 240);
        if (f54c) {
          gotCarCanFrame = true;
          const b = parseHexBytes(f54c);
          if (b.length >= 7 && b[6] > 0 && b[6] < 0xFE) {
            state.canPower.outTempF = cToF((b[6] * 0.5) - 40);
            state.canPower.hasLiveCan = true;
          }
        }

        // Real LBC GIDs (0x5BC): 10-bit unsigned integer at b[0]<<2 | b[1]>>6
        const f5bc = await sniffCanFrame('5BC', 220);
        if (f5bc) {
          gotCarCanFrame = true;
          const b = parseHexBytes(f5bc);
          if (b.length >= 2 && b[0] !== 0xFF) {
            const rawGids = (b[0] << 2) | ((b[1] >> 6) & 0x03);
            if (rawGids > 0 && rawGids <= 820) {
              state.canPower.gids5BC = rawGids;
              state.canPower.last5BCMs = Date.now();
              state.canPower.hasLiveCan = true;
            }
          }
        }

        const odoVal = await pollOdometerOnce(false);
        if (odoVal !== null) gotCarCanFrame = true;
      }
    }

    state.lastCarCanProbeMs = Date.now();
    if (gotCarCanFrame) {
      state.carCanStatus = 'live';
      state.carCanMissStreak = 0;
    } else {
      state.carCanMissStreak = (state.carCanMissStreak || 0) + 1;
      if (state.carCanMissStreak >= 3 && state.carCanStatus !== 'ev_only') {
        state.carCanStatus = 'ev_only';
        uiHooks.logNote('CAR-CAN pins 6/14 silent — switched to fast EV-CAN polling (re-probing CAR-CAN every 30s).');
      }
    }
    return gotCarCanFrame;
  } finally {
    if (!abortedEarlyOnEvOnly || state.activeCanHeader?.cra !== '7BB') {
      try { await restoreLbcBus(); } catch (e) {}
    }
  }
}

export async function poll12V() {
  try {
    const r = await sendCmd('AT RV', 1000);
    const m = r.match(/(\d+\.\d+)/);
    if (m) {
      state.volt12V = parseFloat(m[1]);
      const color = state.volt12V >= 12.6 ? 'var(--green)' : (state.volt12V >= 12.1 ? 'var(--amber)' : 'var(--red)');
      uiHooks.setV12Pill(state.volt12V.toFixed(1) + 'V', color);
    }
  } catch (e) {}
}

export async function diagnoseBusFailure() {
  await poll12V();
  let carCanAlive = false;
  try {
    const f11a = await sniffCanFrame('11A', 240);
    if (f11a) {
      const b = parseHexBytes(f11a);
      if (b.length >= 2) {
        state.canPower.isReady11A = (b[1] & 0x40) !== 0;
        state.canPower.last11AMs = Date.now();
      }
    }
    const f284 = f11a ? null : await sniffCanFrame('284', 280);
    const f54f = (f11a || f284) ? null : await sniffCanFrame('54F', 280);
    carCanAlive = Boolean(f11a || f284 || f54f);
  } finally {
    try { await restoreLbcBus(); } catch (e) {}
  }

  const vStr = state.volt12V !== null ? `${state.volt12V.toFixed(1)}V` : 'unknown 12V';
  if (carCanAlive) {
    state.busDiagStatus = 'NO_LBC';
    uiHooks.setStatus('NO LBC');
    uiHooks.logNote(`LBC (79B) silent while CAR-CAN is active (${vStr}). On 2011–12 ZE0, LBC requires EV-CAN (pins 12/13); on 2018+ ZE1, ensure car is ON.`);
    uiHooks.renderVehiclePower(computeVehiclePowerState(0, false, false));
  } else {
    state.busDiagStatus = 'CAR_OFF';
    resetStateDebounce();
    uiHooks.setStatus('CAR OFF');
    uiHooks.logNote(`No CAN traffic (${vStr}) — car is OFF/asleep. Turn Leaf ON to stream live telemetry.`);
    uiHooks.renderVehiclePower(computeVehiclePowerState(0, false, true));
  }
  uiHooks.setDotColor('var(--amber)');
  if (state.latestSnap) uiHooks.renderHUD(state.latestSnap, true);
}

// --- TPMS Readout (CAR-CAN 0x385 Only, Nissan Wheel Order FL / FR / RR / RL) ---
export async function readTpmsPressures() {
  haptic(18);
  if (!isBleConnected()) {
    uiHooks.logNote('Connect scanner first to read TPMS.');
    return;
  }
  state.pausedForTask = true;
  uiHooks.setTpmsHeader('Reading...');
  try {
    await withBusLock(async () => {
      const rawToPsi = (v) => (v >= 60 && v <= 248) ? Math.round(v * 0.25 * 10) / 10 : null;
      let gotAny = false;

      const f385 = await sniffCanFrame('385', 1400);
      if (f385) {
        const b = parseHexBytes(f385);
        if (b.length >= 6) {
          // Nissan Leaf 0x385 bytes 2..5 order is FL, FR, RR, RL
          const cand = {
            fl: rawToPsi(b[2]),
            fr: rawToPsi(b[3]),
            rr: rawToPsi(b[4]),
            rl: rawToPsi(b[5])
          };
          if (cand.fl || cand.fr || cand.rl || cand.rr) {
            state.tpmsPsi = cand;
            gotAny = true;
          }
        }
      }

      if (gotAny) {
        uiHooks.renderTpms();
        if (state.latestSnap) persistLastSession(state.latestSnap, true);
        uiHooks.logNote('TPMS wheel pressures updated from CAR-CAN 0x385.');
      } else {
        uiHooks.setTpmsHeader('Asleep / CAR-CAN');
        uiHooks.logNote('No active TPMS frame on 0x385 — drive >15 mph to wake sensors, or switch adapter to CAR-CAN (pins 6/14).');
      }
      await restoreLbcBus();
    });
  } catch (e) {
    uiHooks.setTpmsHeader('Timeout');
  } finally {
    state.pausedForTask = false;
  }
}

// --- Multi-ECU Fault Scanner & Session-Unlocked Clearer ---
export function decodeUdsDtc(b1, b2) {
  const prefixes = ['P', 'C', 'B', 'U'];
  return `${prefixes[(b1 >> 6) & 0x03]}${(b1 >> 4) & 0x03}${(b1 & 0x0F).toString(16).toUpperCase()}${((b2 >> 4) & 0x0F).toString(16).toUpperCase()}${(b2 & 0x0F).toString(16).toUpperCase()}`;
}

export function classifyUdsStatus(st) {
  if (st & 0x01) return { label: 'ACTIVE', isHard: true, priority: 4 };
  if (st & 0x08) return { label: 'CONFIRMED', isHard: true, priority: 3 };
  if (st & 0x04) return { label: 'PENDING', isHard: false, priority: 2 };
  if (st & 0x22) return { label: 'STORED', isHard: false, priority: 1 };
  return { label: 'SHADOW', isHard: false, priority: 0 };
}

// Scan all returned lines for positive 0x54 confirmation BEFORE classifying 7F 14 XX rejections,
// so inline 7F 14 78 (Response Pending) followed by 54 in the same reply is recognized as cleared.
export function evaluateEraseReply(lines, respId) {
  const cleaned = (Array.isArray(lines) ? lines : [])
    .map(l => String(l || '').trim().toUpperCase().replace(/\s+/g, ''))
    .filter(Boolean);

  const posRe = new RegExp(`^${respId}(?:0[1-7])?54`);
  for (const line of cleaned) {
    if (posRe.test(line)) {
      return { cleared: true, pending: false, nrc: null, empty: false };
    }
  }

  const parsed = parseIsotp(cleaned, respId);
  if (parsed.length >= 1 && parsed[0] === 0x54) {
    return { cleared: true, pending: false, nrc: null, empty: false };
  }

  const nrcRe = new RegExp(`^${respId}(?:03)?7F14([0-9A-F]{2})`);
  let lastNrc = null;
  for (const line of cleaned) {
    const m = line.match(nrcRe);
    if (m) lastNrc = parseInt(m[1], 16);
  }
  if (lastNrc === null && parsed.length >= 3 && parsed[0] === 0x7F && parsed[1] === 0x14) {
    lastNrc = parsed[2];
  }

  return {
    cleared: false,
    pending: lastNrc === 0x78,
    nrc: lastNrc,
    empty: cleaned.length === 0
  };
}

export async function scanDtcs() {
  haptic(20);
  if (!isBleConnected()) {
    uiHooks.setDtcListHtml('Connect your BLE adapter first.');
    return;
  }
  state.pausedForTask = true;
  uiHooks.setDtcHeader('Scanning...');
  const dedupMap = new Map();
  const respondedEcus = [];
  const silentEcus = [];

  try {
    await withBusLock(async () => {
      for (const ecu of ECU_TARGETS) {
        await setCanTarget(ecu.req, ecu.resp);

        let ecuOk = false;
        let udsLines = await queryLbc('1902FF', 2400);
        let uds = parseIsotp(udsLines, ecu.resp);

        if (!uds.length) {
          for (const sess of ['10C0', '1081']) {
            const s = parseIsotp(await queryLbc(sess, 1200), ecu.resp);
            if (s.length >= 2 && s[0] === 0x50) {
              udsLines = await queryLbc('1902FF', 2400);
              uds = parseIsotp(udsLines, ecu.resp);
              break;
            }
          }
        }

        if (uds.length >= 3 && uds[0] === 0x59 && uds[1] === 0x02) {
          ecuOk = true;
          for (let i = 3; i + 3 < uds.length; i += 4) {
            const code = decodeUdsDtc(uds[i], uds[i + 1]);
            const subByte = uds[i + 2];
            const statusByte = uds[i + 3];
            if (code === 'P0000' || code === 'U3FFF') continue;

            const stInfo = classifyUdsStatus(statusByte);
            if (stInfo.priority === 0) continue; // Drop untested shadow records

            const subHex = subByte.toString(16).toUpperCase().padStart(2, '0');
            const fullCode = subByte > 0 ? `${code}-${subHex}` : code;
            const key = `${ecu.name}:${fullCode}`;
            const prev = dedupMap.get(key);
            if (!prev || stInfo.priority > prev.priority) {
              dedupMap.set(key, {
                ecu: ecu.name,
                code: fullCode,
                baseCode: code,
                status: stInfo.label,
                isHard: stInfo.isHard,
                priority: stInfo.priority,
                desc: LEAF_DTC_MAP[code] || `${ecu.name} Controller Fault Code`
              });
            }
          }
        }

        if (!ecuOk) {
          const kwpLines = await queryLbc('1800FF00', 2400);
          const kwp = parseIsotp(kwpLines, ecu.resp);
          if (kwp.length >= 2 && kwp[0] === 0x58) {
            ecuOk = true;
            const count = kwp[1];
            for (let i = 2, n = 0; n < count && i + 2 < kwp.length; i += 3, n++) {
              const code = decodeUdsDtc(kwp[i], kwp[i + 1]);
              const statusByte = kwp[i + 2];
              if (code === 'P0000' || code === 'U3FFF') continue;
              const key = `${ecu.name}:${code}`;
              if (!dedupMap.has(key)) {
                dedupMap.set(key, {
                  ecu: ecu.name,
                  code,
                  baseCode: code,
                  status: (statusByte & 0x20) ? 'ACTIVE' : 'STORED',
                  isHard: Boolean(statusByte & 0x20),
                  priority: (statusByte & 0x20) ? 4 : 2,
                  desc: LEAF_DTC_MAP[code] || `${ecu.name} Controller Fault Code`
                });
              }
            }
          }
        }

        if (ecuOk) respondedEcus.push(ecu.name);
        else silentEcus.push(ecu.name);
      }
      await restoreLbcBus();
    });

    state.activeDtcs = Array.from(dedupMap.values()).sort((a, b) => b.priority - a.priority);
    state.dtcScanState = { scanned: true, respondedEcus, silentEcus };
    uiHooks.renderDtcs();
    if (state.latestSnap) {
      uiHooks.updateBuyerVerdict(state.latestSnap);
      persistLastSession(state.latestSnap, true);
    }
  } catch (e) {
    uiHooks.setDtcHeader('Scan Interrupted');
  } finally {
    state.pausedForTask = false;
  }
}

async function sendEraseAndEvaluate(cmd, respId) {
  const lines = await queryLbc(cmd, 4200);
  let res = evaluateEraseReply(lines, respId);
  // If ECU ended on 7F 14 78 (Response Pending) without 54 yet, wait one extra 2500 ms window
  if (!res.cleared && res.pending) {
    const delayed = await waitForDelayedReply(2500);
    if (delayed.length) {
      const delayedRes = evaluateEraseReply(delayed, respId);
      if (delayedRes.cleared || delayedRes.nrc !== null) res = delayedRes;
    }
  }
  return res;
}

export async function clearDtcs() {
  haptic(30);
  if (!isBleConnected()) return;
  if (Date.now() - state.clearArmTime > 4000) {
    state.clearArmTime = Date.now();
    uiHooks.setClearDtcBtnText(state.vehiclePower.contactorsClosed ? 'HV Active — Tap Again to Force' : 'Tap Again to Clear');
    setTimeout(() => { uiHooks.setClearDtcBtnText('Clear Faults'); }, 4000);
    return;
  }
  uiHooks.setClearDtcBtnText('Clearing...');
  uiHooks.setDtcHeader('Unlocking...');
  state.pausedForTask = true;

  const clearedEcus = [];
  const rejectedEcus = [];
  const silentEcus = [];
  let sawConditionsReject = false;

  try {
    await withBusLock(async () => {
      for (const ecu of ECU_TARGETS) {
        await setCanTarget(ecu.req, ecu.resp);

        // 1. Unlock Diagnostic Session (Nissan 10 C0 -> UDS 10 03 -> KWP 10 81)
        let sessionType = 'none';
        for (const [cmd, tag] of [['10C0', 'nissan'], ['1003', 'uds'], ['1081', 'kwp']]) {
          const sLines = await queryLbc(cmd, 1500);
          const s = parseIsotp(sLines, ecu.resp);
          if (s.length >= 2 && s[0] === 0x50) {
            sessionType = tag;
            break;
          }
        }

        // 2. Send ClearDiagnosticInformation (4.2s wait + inline 7F 14 78 / delayed 54 handling)
        let cleared = false;
        let lastNrc = null;

        const udsRes = await sendEraseAndEvaluate('14FFFFFF', ecu.resp);
        if (udsRes.cleared) {
          cleared = true;
        } else if (udsRes.nrc !== null) {
          lastNrc = udsRes.nrc;
        }

        // 3. KWP2000 14FF00 fallback if 14FFFFFF was silent or unsupported
        if (!cleared && (udsRes.empty || lastNrc === 0x11 || lastNrc === 0x12 || sessionType === 'kwp')) {
          const kwpRes = await sendEraseAndEvaluate('14FF00', ecu.resp);
          if (kwpRes.cleared) {
            cleared = true;
            lastNrc = null;
          } else if (kwpRes.nrc !== null) {
            lastNrc = kwpRes.nrc;
          }
        }

        if (cleared) {
          clearedEcus.push(ecu.name);
        } else if (lastNrc !== null) {
          if (lastNrc === 0x22) sawConditionsReject = true;
          rejectedEcus.push(formatUdsFailureDiagnostic(0x14, lastNrc, ecu.name));
        } else {
          silentEcus.push(ecu.name);
        }
      }
      await restoreLbcBus();
    });

    if (clearedEcus.length) {
      const clearedSet = new Set(clearedEcus);
      state.activeDtcs = state.activeDtcs.filter(d => !clearedSet.has(d.ecu));
    }
    state.dtcScanState = { scanned: false, respondedEcus: clearedEcus, silentEcus };

    const parts = [];
    if (clearedEcus.length) {
      uiHooks.setDtcHeader(`Cleared (${clearedEcus.length}/${ECU_TARGETS.length})`, 'var(--amber)');
      parts.push(`<div style="color:var(--green);font-weight:600;">Confirmed 0x54 erase on: ${clearedEcus.join(', ')}.</div>`);
    } else if (rejectedEcus.length) {
      uiHooks.setDtcHeader('Rejected', 'var(--red)');
    } else {
      uiHooks.setDtcHeader('0/6 ECUs', 'var(--red)');
    }

    if (rejectedEcus.length) {
      parts.push(`<div style="color:#ff7b86;font-weight:600;margin-top:4px;">Rejected by: ${rejectedEcus.join('; ')}.</div>`);
    }
    if (sawConditionsReject || (state.vehiclePower.contactorsClosed && !clearedEcus.length)) {
      const modeMsg = state.vehiclePower.mode === 'CHARGING'
        ? 'Vehicle is CHARGING (HV contactors closed). Unplug the charger, turn OFF, then press Start 2× without the brake (IGN ON) and clear again.'
        : 'HV contactors are closed (READY mode). Turn Leaf OFF, ensure charger is unplugged, then press Start 2× without the brake (IGN ON) and clear again.';
      parts.push(`<div style="color:var(--amber);font-weight:600;margin-top:4px;">${modeMsg}</div>`);
    }
    if (silentEcus.length) {
      parts.push(`<div class="safe-note">No reply from: ${silentEcus.join(', ')} (on 2011–12 ZE0, LBC/CHG are on EV-CAN pins 12/13 and VCM/ABS/BCM are on CAR-CAN pins 6/14).</div>`);
    }
    parts.push(`<div class="safe-note">Tap <b>Scan All 6 ECUs</b> to verify fault memory after erase.</div>`);
    uiHooks.setDtcListHtml(parts.join(''));

    if (state.latestSnap) {
      uiHooks.updateBuyerVerdict(state.latestSnap);
      persistLastSession(state.latestSnap, true);
    }
    uiHooks.logNote(clearedEcus.length
      ? `Confirmed 0x54 DTC erase on ${clearedEcus.join(', ')}. Tap Scan All 6 ECUs to verify.`
      : 'No ECU confirmed 0x54 erase — unplug charger, use IGN ON (2× without brake), and retry.');
  } catch (e) {
    uiHooks.logNote('Clear DTC command did not complete.');
  } finally {
    uiHooks.setClearDtcBtnText('Clear Faults');
    state.pausedForTask = false;
  }
}

// --- Guarded Service Utilities: Read-First ECU Firmware IDs & Backup-Gated TPMS IDs ---
function extractAsciiId(bytes, skip = 2) {
  let out = '';
  for (let i = skip; i < bytes.length; i++) {
    const c = bytes[i];
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 46) {
      out += String.fromCharCode(c);
    }
  }
  return out.length >= 5 ? out.slice(0, 24) : null;
}

export async function readServiceBackupSnapshot() {
  haptic(18);
  if (!isBleConnected()) {
    uiHooks.logNote('Connect scanner first to read ECU firmware & TPMS IDs.');
    return null;
  }
  state.pausedForTask = true;
  uiHooks.logNote('Reading ECU firmware IDs & BCM TPMS sensor IDs (read-only)...');

  const fwMap = {};
  let tpmsIds = null;
  let tpmsRawHex = null;

  try {
    await withBusLock(async () => {
      try {
        for (const ecu of ECU_TARGETS) {
          await setCanTarget(ecu.req, ecu.resp);

          let idStr = null;
          for (const [pid, expect0, skip] of [['2183', 0x61, 2], ['22F187', 0x62, 3], ['22F194', 0x62, 3]]) {
            const p = parseIsotp(await queryLbc(pid, 1600), ecu.resp);
            if (p.length > skip + 3 && p[0] === expect0) {
              idStr = extractAsciiId(p, skip);
              if (idStr) break;
            }
          }
          if (idStr) fwMap[ecu.name] = idStr;
        }

        // Read BCM stored TPMS sensor IDs strictly via UDS 22C001 (never 2102, which returns body-switch bytes).
        // Captures raw hex for live Raw CAN Console verification before any future write routine is unlocked.
        await setCanTarget('745', '765');
        const p = parseIsotp(await queryLbc('22C001', 1600), '765');
        if (p.length) {
          tpmsRawHex = p.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
        }
        if (p.length >= 19 && p[0] === 0x62 && p[1] === 0xC0 && p[2] === 0x01) {
          const ids = [];
          for (let w = 0; w < 4; w++) {
            const base = 3 + w * 4;
            const hex = [p[base], p[base + 1], p[base + 2], p[base + 3]]
              .map(x => x.toString(16).toUpperCase().padStart(2, '0'))
              .join('');
            if (hex !== '00000000' && hex !== 'FFFFFFFF') ids.push(hex);
          }
          if (ids.length === 4 && new Set(ids).size === 4) {
            tpmsIds = { w1: ids[0], w2: ids[1], w3: ids[2], w4: ids[3] };
          }
        }
      } finally {
        try { await restoreLbcBus(); } catch (e) {}
      }
    });

    state.ecuFirmware = fwMap;
    state.tpmsSensorIds = tpmsIds;
    state.tpmsRawHex = tpmsRawHex;

    const backup = {
      schema: 'leafpulse_service_backup_v81',
      savedAt: new Date().toISOString(),
      vin: state.vehicleVin,
      year: state.vehicleYear,
      chassis: state.vehicleChassis,
      ecuFirmware: fwMap,
      tpmsSensorIds: tpmsIds,
      tpmsRawHex,
      tpmsVerifiedOnHardware: false,
      writeProtected: true
    };
    state.serviceBackup = backup;
    storageSet('lp_service_backup_v80', JSON.stringify(backup));
    if (state.latestSnap) persistLastSession(state.latestSnap, true);
    uiHooks.renderServicePanel();
    const fwCount = Object.keys(fwMap).length;
    uiHooks.logNote(`Service backup saved: ${fwCount} ECU firmware ID${fwCount === 1 ? '' : 's'}${tpmsIds ? ' + 4 TPMS IDs (verify raw 745/765 in Console)' : ''}.`);
    return backup;
  } catch (e) {
    uiHooks.logNote(`Service read interrupted: ${e.message}`);
    return null;
  } finally {
    state.pausedForTask = false;
  }
}

// --- Manual ELM327 / CAN Console Command Runner ---
export async function executeManualCanCmd(rawInput) {
  const cmd = String(rawInput || '').trim();
  if (!cmd) return false;
  if (!isBleConnected()) {
    pushRawCanLog('ERR', 'Not connected — connect BLE scanner first.');
    uiHooks.logNote('Connect scanner first to send manual ELM/CAN commands.');
    return false;
  }
  state.pausedForTask = true;
  try {
    await withBusLock(async () => {
      try {
        await sendCmd(cmd, 3500);
      } finally {
        if (/^AT\s*(SH|CRA|FC)/i.test(cmd)) {
          try { await restoreLbcBus(); } catch (e) {}
        }
      }
    });
    return true;
  } catch (e) {
    uiHooks.logNote(`Manual CAN error: ${e.message}`);
    return false;
  } finally {
    state.pausedForTask = false;
    uiHooks.onRawCanLog();
  }
}
