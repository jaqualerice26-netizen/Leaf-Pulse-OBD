// LeafPulse — Tesla-Style Visual Vehicle Control Engine (BCM 0x745 -> 0x765 UDS Active Tests)
// Strictly Park-interlocked (0 mph) for live CAN writes with smooth interactive offline preview.

import { UDS_NRC_MAP, PACK_SPECS, formatUdsFailureDiagnostic, state, sleep, isBleConnected } from './state.js';
import { withBusLock, sendCmd, setCanTarget, queryLbc, restoreLbcBus, pushRawCanLog } from './ble-transport.js';
import { parseIsotp } from './decoders.js';

export const BCM_REQ_ID = '745';
export const BCM_RESP_ID = '765';
export const BCM_EXTENDED_NRCS = {
  ...UDS_NRC_MAP,
  0x10: 'General reject from BCM',
  0x24: 'Request sequence error (re-open BCM diagnostic session)',
  0x35: 'Security key rejected by BCM',
  0x7F: 'Service not supported in current diagnostic session'
};

export const WINDOW_STROKE_MS_FULL = 3800; // Calibrated ~3.8s full travel => ~38ms per 1%
export const WINDOW_CORNERS = ['fl', 'fr', 'rl', 'rr'];
export const WINDOW_LOCAL_IDS = {
  fl: 0x05,
  fr: 0x06,
  rl: 0x07,
  rr: 0x08,
  all: 0x09
};

export const BCM_COMMANDS = {
  lock: {
    id: 'lock',
    label: 'Lock Doors',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30010701',
    releasePayload: '300100',
    momentaryMs: 420
  },
  unlock_driver: {
    id: 'unlock_driver',
    label: 'Unlock Driver Door',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30010702',
    releasePayload: '300100',
    momentaryMs: 420
  },
  unlock_all: {
    id: 'unlock_all',
    label: 'Unlock All Doors',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30010703',
    releasePayload: '300100',
    momentaryMs: 420
  },
  lights_off: {
    id: 'lights_off',
    label: 'Headlights Off',
    session: '10C0',
    fallbackSession: '1003',
    payload: '300200',
    releasePayload: '300200',
    momentaryMs: 0
  },
  lights_low: {
    id: 'lights_low',
    label: 'Low Beams On',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30020701',
    releasePayload: '300200',
    momentaryMs: 0
  },
  lights_high: {
    id: 'lights_high',
    label: 'High Beams On',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30020702',
    releasePayload: '300200',
    momentaryMs: 0
  },
  hazards_on: {
    id: 'hazards_on',
    label: 'Hazard Flashers On',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30030703',
    releasePayload: '300300',
    momentaryMs: 0
  },
  hazards_off: {
    id: 'hazards_off',
    label: 'Hazard Flashers Off',
    session: '10C0',
    fallbackSession: '1003',
    payload: '300300',
    releasePayload: '300300',
    momentaryMs: 0
  },
  horn_pulse: {
    id: 'horn_pulse',
    label: 'Horn Pulse',
    session: '10C0',
    fallbackSession: '1003',
    payload: '30040701',
    releasePayload: '300400',
    momentaryMs: 360
  }
};

export function createDefaultControlState() {
  return {
    viewMode: '3q', // 'top' | '3q'
    locked: true,
    unlockMode: 'locked', // 'locked' | 'driver' | 'all'
    lights: 'off', // 'off' | 'low' | 'high'
    hazards: false,
    hornActive: false,
    activeHotspot: null,
    selectedWindowZone: 'all', // 'all' | 'fl' | 'fr' | 'rl' | 'rr'
    windows: { fl: 0, fr: 0, rl: 0, rr: 0 }, // 0 = closed, 100 = full down
    windowTargetPct: 0,
    windowMoving: false,
    busy: false,
    lastFeedback: 'Interactive preview ready. Connect scanner in Park (0 mph) for live BCM actuation.'
  };
}

export function getLeafControlModelMeta(packProfileId = 'auto', vehicleYear = null, vehicleChassis = null, detectedSpec = null) {
  let resolvedId = (packProfileId && packProfileId !== 'auto' && PACK_SPECS[packProfileId])
    ? packProfileId
    : (detectedSpec?.id || null);

  if (!resolvedId) {
    if (vehicleChassis === 'AZ1' || (vehicleYear && vehicleYear >= 2018)) {
      resolvedId = 'ze1_40';
    } else if (vehicleYear && vehicleYear >= 2013) {
      resolvedId = 'aze0_24';
    } else {
      resolvedId = 'ze0_24';
    }
  }

  const isZe1 = resolvedId.startsWith('ze1');
  const isAze0 = resolvedId.startsWith('aze0');
  const is62 = resolvedId === 'ze1_62';

  const img3q = is62
    ? 'assets/v11/leaf-ze1-62-3q.webp'
    : (isZe1 ? 'assets/v11/leaf-ze1-40-3q.webp' : (isAze0 ? 'assets/v11/leaf-aze0-3q.webp' : 'assets/v11/leaf-ze0-3q.webp'));
  const imgTop = isZe1 ? 'assets/v11/chassis-top-ze1.webp' : 'assets/v11/chassis-top-ze0.webp';

  if (isZe1) {
    return {
      id: resolvedId,
      gen: 'ZE1',
      yearLabel: is62 ? '2019–2025 ZE1 Plus' : '2018–2025 ZE1',
      img3q,
      imgTop,
      cgwRestricted: true,
      tierLabel: 'CGW Isolated · IGN ON',
      summary: '2018+ ZE1 routes OBD through a Central Gateway (CGW). Turn Ignition ON (or READY in Park) so the gateway forwards BCM 0x745 active tests.',
      matrix: [
        { gen: '2011–2012 ZE0', bus: 'CAR-CAN pins 6/14', status: 'Supported (dual-bus / pin 6-14 adapter)' },
        { gen: '2013–2017 AZE0', bus: 'Direct CAR-CAN', status: 'Best BCM UDS active-test support' },
        { gen: '2018–2025 ZE1', bus: 'Gateway (CGW)', status: 'Requires IGN ON / READY; blocks sleep wakes' }
      ]
    };
  }

  if (isAze0) {
    return {
      id: resolvedId,
      gen: 'AZE0',
      yearLabel: '2013–2017 AZE0',
      img3q,
      imgTop,
      cgwRestricted: false,
      tierLabel: 'Direct CAR-CAN · Full BCM',
      summary: '2013–2017 AZE0 offers direct CAR-CAN access to BCM (0x745/0x765) without a Central Gateway firewall. Requires Park (0 mph) and CAR-CAN pins 6/14.',
      matrix: [
        { gen: '2011–2012 ZE0', bus: 'CAR-CAN pins 6/14', status: 'Supported (dual-bus / pin 6-14 adapter)' },
        { gen: '2013–2017 AZE0', bus: 'Direct CAR-CAN', status: 'Best BCM UDS active-test support' },
        { gen: '2018–2025 ZE1', bus: 'Gateway (CGW)', status: 'Requires IGN ON / READY; blocks sleep wakes' }
      ]
    };
  }

  return {
    id: resolvedId,
    gen: 'ZE0',
    yearLabel: '2011–2012 ZE0',
    img3q,
    imgTop,
    cgwRestricted: false,
    tierLabel: 'CAR-CAN Pins 6/14',
    summary: '2011–2012 ZE0 separates EV-CAN (12/13) and CAR-CAN (6/14). Door, light, horn, and window UDS tests require a CAR-CAN pins 6/14 adapter.',
    matrix: [
      { gen: '2011–2012 ZE0', bus: 'CAR-CAN pins 6/14', status: 'Supported (dual-bus / pin 6-14 adapter)' },
      { gen: '2013–2017 AZE0', bus: 'Direct CAR-CAN', status: 'Best BCM UDS active-test support' },
      { gen: '2018–2025 ZE1', bus: 'Gateway (CGW)', status: 'Requires IGN ON / READY; blocks sleep wakes' }
    ]
  };
}

export function evaluateControlSafety(ctx = {}) {
  const connected = ctx.connected !== undefined ? Boolean(ctx.connected) : isBleConnected();
  const speedKph = Number.isFinite(Number(ctx.speedKph)) ? Math.max(0, Number(ctx.speedKph)) : 0;
  const mph = Math.round(speedKph * 0.621371 * 10) / 10;

  if (!connected) {
    return {
      mode: 'preview',
      allowedLive: false,
      blockedReason: null,
      caution: null,
      label: 'Preview Mode',
      mph: 0,
      speedKph: 0
    };
  }

  if (speedKph > 0.8) {
    return {
      mode: 'blocked_moving',
      allowedLive: false,
      blockedReason: `Safety Interlock: Vehicle moving at ${mph.toFixed(1)} mph. Shift to Park (0.0 mph) before sending live BCM commands.`,
      caution: null,
      label: `Blocked · ${mph.toFixed(1)} mph`,
      mph,
      speedKph
    };
  }

  const busAsleep = ctx.busDiagStatus === 'CAR_OFF' || (!ctx.hasLiveCan && ctx.powerMode === 'OFF');
  if (busAsleep) {
    return {
      mode: 'caution_bus_asleep',
      allowedLive: true,
      blockedReason: null,
      caution: 'CAN bus idle/asleep — turn Leaf to IGN ON (2 presses without brake) if BCM returns no response.',
      label: 'Live · Wake IGN',
      mph,
      speedKph
    };
  }

  return {
    mode: 'live_parked',
    allowedLive: true,
    blockedReason: null,
    caution: null,
    label: 'Live · Park 0.0 mph',
    mph,
    speedKph
  };
}

export function parseBcmIoControlReply(lines, respId = BCM_RESP_ID) {
  if (!Array.isArray(lines) || !lines.length) {
    return { ok: false, noData: true, nrc: null, message: 'No response from BCM (0x765) — verify IGN ON & CAR-CAN pins 6/14.' };
  }

  const joined = lines.join(' ').toUpperCase();
  if (/NO DATA|CAN ERROR|STOPPED/.test(joined) && !joined.includes(respId)) {
    return { ok: false, noData: true, nrc: null, message: 'BCM timed out (NO DATA). Ensure IGN ON and CAR-CAN access.' };
  }

  let bytes = parseIsotp(lines, respId);
  if (!bytes.length) {
    // Fallback parse for unspaced raw ELM lines without standard ISO-TP length match
    for (const raw of lines) {
      const clean = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
      const body = clean.startsWith(respId) ? clean.slice(respId.length) : clean;
      if (/^[0-9A-F]{4,}$/.test(body)) {
        const tmp = [];
        for (let i = 0; i + 1 < body.length; i += 2) {
          tmp.push(parseInt(body.slice(i, i + 2), 16));
        }
        // Strip single-frame PCI length byte if present (02..07)
        if (tmp.length >= 2 && tmp[0] >= 1 && tmp[0] <= 7 && [0x50, 0x70, 0x6F, 0x71, 0x7F].includes(tmp[1])) {
          bytes = tmp.slice(1, 1 + tmp[0]);
        } else {
          bytes = tmp;
        }
        break;
      }
    }
  }

  if (!bytes.length) {
    return { ok: false, noData: true, nrc: null, message: 'Unrecognized BCM response frame.' };
  }

  if (bytes[0] === 0x7F) {
    const svc = bytes[1] ?? 0x30;
    const nrc = bytes[2] ?? 0x10;
    const customDetail = BCM_EXTENDED_NRCS[nrc];
    const message = customDetail
      ? `BCM rejected (7F ${svc.toString(16).toUpperCase().padStart(2, '0')} ${nrc.toString(16).toUpperCase().padStart(2, '0')}): ${customDetail}`
      : formatUdsFailureDiagnostic(svc, nrc, 'BCM');
    return {
      ok: false,
      noData: false,
      service: svc,
      nrc,
      message
    };
  }

  if ([0x50, 0x70, 0x6F, 0x71, 0x61, 0x62].includes(bytes[0])) {
    return {
      ok: true,
      noData: false,
      service: bytes[0],
      bytes,
      message: 'BCM acknowledged active test.'
    };
  }

  return {
    ok: false,
    noData: false,
    nrc: null,
    bytes,
    message: `Unexpected BCM reply: ${bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')}`
  };
}

export function clampWindowPct(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function getTargetCorners(zone = 'all') {
  return zone === 'all' ? [...WINDOW_CORNERS] : (WINDOW_CORNERS.includes(zone) ? [zone] : ['fl']);
}

export function computeWindowActuationPlan(currentWindows = { fl: 0, fr: 0, rl: 0, rr: 0 }, zone = 'all', targetPct = 0) {
  const target = clampWindowPct(targetPct);
  const corners = getTargetCorners(zone);
  const deltas = {};
  let maxDeltaPct = 0;
  let sumSignedDelta = 0;

  for (const c of corners) {
    const cur = clampWindowPct(currentWindows[c] ?? 0);
    const delta = target - cur;
    deltas[c] = delta;
    maxDeltaPct = Math.max(maxDeltaPct, Math.abs(delta));
    sumSignedDelta += delta;
  }

  const direction = maxDeltaPct === 0 ? 'none' : (sumSignedDelta >= 0 ? 'down' : 'up');
  const durationMs = maxDeltaPct === 0
    ? 0
    : Math.max(120, Math.min(4200, Math.round((maxDeltaPct / 100) * WINDOW_STROKE_MS_FULL)));

  return {
    zone: WINDOW_CORNERS.includes(zone) ? zone : 'all',
    corners,
    targetPct: target,
    deltas,
    maxDeltaPct,
    durationMs,
    direction,
    localId: WINDOW_LOCAL_IDS[zone] ?? WINDOW_LOCAL_IDS.all
  };
}

function formatWinCmd(localId, ctrlStateByte) {
  const lid = localId.toString(16).toUpperCase().padStart(2, '0');
  const cs = ctrlStateByte.toString(16).toUpperCase().padStart(2, '0');
  return ctrlStateByte === 0x00 ? `30${lid}00` : `30${lid}07${cs}`;
}

async function openBcmSession(cmdSpec = {}) {
  await setCanTarget(BCM_REQ_ID, BCM_RESP_ID);

  let ses = parseBcmIoControlReply(await queryLbc(cmdSpec.session || '10C0', 1800));
  if (!ses.ok && (cmdSpec.fallbackSession || '1003')) {
    ses = parseBcmIoControlReply(await queryLbc(cmdSpec.fallbackSession || '1003', 1800));
  }
  if (state.ecuCapabilities && state.ecuCapabilities.bcm) {
    state.ecuCapabilities.bcm.probed = true;
    state.ecuCapabilities.bcm.sessionOk = Boolean(ses.ok);
    if (!ses.ok && ses.nrc) {
      state.ecuCapabilities.bcm.lastNrc = ses.nrc;
      state.ecuCapabilities.bcm.lastDiag = ses.message;
    }
  }
  return ses;
}

export async function probeBcmCapabilities(safetyCtx = {}) {
  const safety = evaluateControlSafety(safetyCtx);
  if (!safety.allowedLive) {
    const meta = getLeafControlModelMeta(state.selectedProfile, state.vehicleYear, state.vehicleChassis, state.detectedSpec);
    return {
      ok: true,
      preview: true,
      gen: meta.gen,
      message: `${meta.yearLabel} BCM probe simulated (Preview). Connect scanner with IGN ON in Park to verify live 0x745 responses.`
    };
  }
  return withBusLock(async () => {
    const prevPaused = state.pausedForTask;
    state.pausedForTask = true;
    try {
      const ses = await openBcmSession({ session: '10C0', fallbackSession: '1003' });
      const bcmCap = state.ecuCapabilities?.bcm;
      if (ses.ok) {
        state.carCanStatus = 'live';
        state.carCanMissStreak = 0;
        if (bcmCap) {
          bcmCap.ioMode = 'kwp30';
          bcmCap.lastNrc = null;
          bcmCap.lastDiag = 'Extended diagnostic session confirmed on BCM 0x745.';
        }
        return { ok: true, preview: false, sessionOk: true, message: 'BCM (0x745 → 0x765) responded cleanly to extended session probe.' };
      }
      if (bcmCap) {
        bcmCap.lastNrc = ses.nrc ?? null;
        bcmCap.lastDiag = ses.message;
      }
      return { ok: false, preview: false, sessionOk: false, nrc: ses.nrc, message: ses.message };
    } finally {
      try { await restoreLbcBus(); } catch (e) {}
      state.pausedForTask = prevPaused;
    }
  });
}

export async function executeVehicleControlCommand(actionId, safetyCtx = {}) {
  const cmd = BCM_COMMANDS[actionId];
  if (!cmd) throw new Error(`Unknown BCM command: ${actionId}`);

  const safety = evaluateControlSafety(safetyCtx);
  if (!safety.allowedLive) {
    if (safety.mode === 'preview') {
      return { ok: true, preview: true, actionId, message: `${cmd.label} (Interactive Preview)` };
    }
    return { ok: false, preview: false, blocked: true, actionId, message: safety.blockedReason };
  }

  return withBusLock(async () => {
    const prevPaused = state.pausedForTask;
    state.pausedForTask = true;
    try {
      pushRawCanLog('TX', `BCM ACTIVE TEST [${cmd.label}]`);
      const ses = await openBcmSession(cmd);
      if (!ses.ok && !ses.noData) {
        return { ok: false, preview: false, actionId, message: ses.message, nrc: ses.nrc };
      }

      const reply = parseBcmIoControlReply(await queryLbc(cmd.payload, 2000));
      if (!reply.ok) {
        if (state.ecuCapabilities?.bcm) {
          state.ecuCapabilities.bcm.lastNrc = reply.nrc ?? null;
          state.ecuCapabilities.bcm.lastDiag = reply.message;
          if (reply.nrc === 0x11) state.ecuCapabilities.bcm.ioMode = 'uds2f_needed';
        }
        return { ok: false, preview: false, actionId, message: reply.message, nrc: reply.nrc };
      }

      if (state.ecuCapabilities?.bcm) {
        state.ecuCapabilities.bcm.ioMode = 'kwp30';
        state.ecuCapabilities.bcm.lastNrc = null;
        state.ecuCapabilities.bcm.lastDiag = `${cmd.label} confirmed on 0x745.`;
      }

      if (cmd.momentaryMs > 0 && cmd.releasePayload) {
        await sleep(cmd.momentaryMs);
        await queryLbc(cmd.releasePayload, 1400).catch(() => []);
      }

      return { ok: true, preview: false, actionId, message: `${cmd.label} sent cleanly on 0x${BCM_REQ_ID}.` };
    } finally {
      try { await restoreLbcBus(); } catch (e) {}
      state.pausedForTask = prevPaused;
    }
  });
}

export async function executeWindowControlPlan(plan, safetyCtx = {}, abortSignal = null) {
  if (!plan || !plan.maxDeltaPct) {
    return { ok: true, preview: !isBleConnected(), noop: true, message: 'Window already at target position.' };
  }

  const safety = evaluateControlSafety(safetyCtx);
  if (!safety.allowedLive) {
    if (safety.mode === 'preview') {
      return {
        ok: true,
        preview: true,
        plan,
        message: `${plan.zone.toUpperCase()} window -> ${plan.targetPct}% (~${plan.durationMs} ms preview)`
      };
    }
    return { ok: false, preview: false, blocked: true, message: safety.blockedReason };
  }

  return withBusLock(async () => {
    const prevPaused = state.pausedForTask;
    state.pausedForTask = true;
    const activeLocalIds = [];
    let usedCornerFallback = false;
    let windowsReleased = false;
    try {
      const ses = await openBcmSession({ session: '10C0', fallbackSession: '1003' });
      if (!ses.ok && !ses.noData) {
        return { ok: false, preview: false, message: ses.message, nrc: ses.nrc };
      }

      const csByte = plan.direction === 'down' ? 0x01 : 0x02;
      const bcmCap = state.ecuCapabilities?.bcm;
      let targets = plan.zone === 'all'
        ? (bcmCap && bcmCap.winAllSupported === false
          ? [WINDOW_LOCAL_IDS.fl, WINDOW_LOCAL_IDS.fr, WINDOW_LOCAL_IDS.rl, WINDOW_LOCAL_IDS.rr]
          : [WINDOW_LOCAL_IDS.all])
        : [plan.localId];

      for (let i = 0; i < targets.length; i++) {
        const lid = targets[i];
        const startFrame = formatWinCmd(lid, csByte);
        const res = parseBcmIoControlReply(await queryLbc(startFrame, 1800));
        if (res.ok) {
          activeLocalIds.push(lid);
          if (lid === WINDOW_LOCAL_IDS.all && bcmCap) bcmCap.winAllSupported = true;
          continue;
        }

        // Real multi-firmware fallback: if "all windows" (0x09) returns NRC 0x12 / 0x31,
        // automatically fan out to individual window LIDs 0x05..0x08 (FL, FR, RL, RR).
        if (lid === WINDOW_LOCAL_IDS.all && (res.nrc === 0x12 || res.nrc === 0x31)) {
          if (bcmCap) bcmCap.winAllSupported = false;
          usedCornerFallback = true;
          const individualLids = [WINDOW_LOCAL_IDS.fl, WINDOW_LOCAL_IDS.fr, WINDOW_LOCAL_IDS.rl, WINDOW_LOCAL_IDS.rr];
          for (const subLid of individualLids) {
            const subRes = parseBcmIoControlReply(await queryLbc(formatWinCmd(subLid, csByte), 1600));
            if (subRes.ok) {
              activeLocalIds.push(subLid);
            }
          }
          if (activeLocalIds.length > 0) break;
        }

        if (bcmCap) {
          bcmCap.lastNrc = res.nrc ?? null;
          bcmCap.lastDiag = res.message;
        }
        return { ok: false, preview: false, message: res.message, nrc: res.nrc };
      }

      // Calibrated timed motor burst in 60ms slices so Stop All aborts immediately
      const tEnd = Date.now() + plan.durationMs;
      while (Date.now() < tEnd) {
        if (abortSignal && abortSignal.aborted) break;
        await sleep(Math.min(60, Math.max(10, tEnd - Date.now())));
      }

      for (const lid of activeLocalIds) {
        await queryLbc(formatWinCmd(lid, 0x00), 1400).catch(() => []);
      }
      windowsReleased = true;

      return {
        ok: true,
        preview: false,
        usedCornerFallback,
        aborted: Boolean(abortSignal && abortSignal.aborted),
        plan,
        message: abortSignal && abortSignal.aborted
          ? `Window stopped & ECU control returned.`
          : `${plan.zone.toUpperCase()} -> ${plan.targetPct}% timed burst (${plan.durationMs} ms${usedCornerFallback ? ', corner 0x05–08 fallback' : ''}) complete.`
      };
    } finally {
      if (!windowsReleased && activeLocalIds.length > 0) {
        for (const lid of activeLocalIds) {
          try { await queryLbc(formatWinCmd(lid, 0x00), 1000); } catch (e) {}
        }
      }
      try { await restoreLbcBus(); } catch (e) {}
      state.pausedForTask = prevPaused;
    }
  });
}

export async function stopAllActiveVehicleTests(safetyCtx = {}) {
  const safety = evaluateControlSafety(safetyCtx);
  if (!safety.allowedLive) {
    return {
      ok: true,
      preview: safety.mode === 'preview',
      message: safety.mode === 'preview' ? 'All preview tests reset.' : 'Live actuators idle.'
    };
  }

  return withBusLock(async () => {
    const prevPaused = state.pausedForTask;
    state.pausedForTask = true;
    try {
      await setCanTarget(BCM_REQ_ID, BCM_RESP_ID);

      const releaseFrames = ['300100', '300200', '300300', '300400', '300500', '300600', '300700', '300800', '300900'];
      for (const f of releaseFrames) {
        await queryLbc(f, 900).catch(() => []);
      }
      return { ok: true, preview: false, message: 'Returned all BCM actuators to ECU control.' };
    } finally {
      try { await restoreLbcBus(); } catch (e) {}
      state.pausedForTask = prevPaused;
    }
  });
}
