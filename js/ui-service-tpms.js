// LeafPulse — Visual Spatial TPMS Studio, Guided Relearn & BCM/VSP/EPB Service Controller (extracted from ui.js)
// @ts-check

import { ECU_TARGETS, state, haptic, isBleConnected } from './state.js';
import { scanDtcs, readServiceBackupSnapshot } from './diagnostics.js';
import { evaluateControlSafety } from './vehicle-controls.js';
import {
  DEFAULT_BCM_PREFS,
  loadServiceProPrefs,
  saveServiceProPrefs,
  applyTpmsWheelMap,
  rotateTpmsWheelMap,
  evaluateTpmsHealth,
  evaluateTpmsRelearnMatch,
  isVspWritableForModel,
  isEpbSupportedForModel,
  probeServiceCapabilities,
  startTpmsRelearnRoutine,
  applyBcmCustomization,
  applyVspCustomization,
  runEpbServiceMode,
  computeBrakeBlending
} from './service-pro.js';

/**
 * @typedef {Object} ServiceTpmsDeps
 * @property {(msg: string) => void} logNote
 * @property {(featureKey?: string) => boolean} requirePro
 * @property {(busyKey: string, btnIds: string | string[], fn: () => Promise<any>, onSettled?: (() => void) | null) => Promise<any>} runGuardedEcuAction
 * @property {() => any} getVcSafetyCtx
 * @property {() => void} renderVcStudioUI
 */

/**
 * Creates the TPMS Studio, Guided Relearn, Brake Blending, DTC, and Persistent ECU Service controller.
 * @param {ServiceTpmsDeps} deps
 */
export function createServiceTpmsController(deps) {
  const serviceProPrefs = loadServiceProPrefs();
  let lastTpmsRenderKey = '';
  let lastBrakeRenderKey = '';

  function renderTpmsUI() {
    const mapped = applyTpmsWheelMap(state.tpmsPsi || {}, serviceProPrefs.tpmsWheelMap);
    const renderKey = `${mapped.fl}|${mapped.fr}|${mapped.rl}|${mapped.rr}|${serviceProPrefs.tpmsTargetPsi}|${state.carCanStatus}`;
    if (renderKey === lastTpmsRenderKey) return;
    lastTpmsRenderKey = renderKey;

    const health = evaluateTpmsHealth(mapped, serviceProPrefs.tpmsTargetPsi);
    const fmt = (x) => (x !== null && x !== undefined && x >= 15) ? `${x.toFixed(1)} PSI` : '-- PSI';

    const posMap = [
      ['fl', 'FL'],
      ['fr', 'FR'],
      ['rl', 'RL'],
      ['rr', 'RR']
    ];
    for (const [key, suf] of posMap) {
      const c = health.corners[key];
      const psiEl = document.getElementById(`psi${suf}`);
      if (psiEl) psiEl.textContent = fmt(c.psi);
      const deltaEl = document.getElementById(`tpmsDelta${suf}`);
      if (deltaEl) deltaEl.textContent = c.label;
      const podEl = document.getElementById(`tpmsPod${suf}`);
      if (podEl) {
        podEl.classList.remove('is-ok', 'is-warn', 'is-low', 'is-high');
        if (c.status !== 'stale') podEl.classList.add(`is-${c.status}`);
      }
    }

    const hdr = document.getElementById('tpmsHdrVal');
    if (hdr) hdr.textContent = `${mapped.fl ?? '--'}/${mapped.fr ?? '--'}/${mapped.rl ?? '--'}/${mapped.rr ?? '--'}`;

    const targetEl = document.getElementById('tpmsTargetVal');
    if (targetEl) targetEl.textContent = `${health.target} PSI`;

    const healthEl = document.getElementById('tpmsHealthLine');
    if (healthEl) {
      const evOnlyHint = (health.validCount === 0 && state.carCanStatus === 'ev_only')
        ? 'CAR-CAN pins 6/14 silent — 0x385 TPMS requires CAR-CAN'
        : health.summary;
      healthEl.textContent = evOnlyHint;
      healthEl.classList.remove('is-ok', 'is-warn', 'is-danger');
      if (health.severity !== 'muted') healthEl.classList.add(`is-${health.severity}`);
    }

    const relearn = evaluateTpmsRelearnMatch(state.tpmsPsi || {});
    const stepIdMap = { fl: 'tpmsStepFl', fr: 'tpmsStepFr', rr: 'tpmsStepRr', rl: 'tpmsStepRl' };
    for (const s of relearn.steps) {
      const el = document.getElementById(stepIdMap[s.key]);
      if (el) el.classList.toggle('matched', s.matched);
    }
  }

  function stepTpmsTarget(delta) {
    serviceProPrefs.tpmsTargetPsi = Math.max(28, Math.min(44, (serviceProPrefs.tpmsTargetPsi || 36) + Number(delta || 0)));
    saveServiceProPrefs({ tpmsTargetPsi: serviceProPrefs.tpmsTargetPsi });
    haptic('tick');
    renderTpmsUI();
  }

  function rotateTpmsMap(pattern) {
    serviceProPrefs.tpmsWheelMap = rotateTpmsWheelMap(serviceProPrefs.tpmsWheelMap, pattern);
    saveServiceProPrefs({ tpmsWheelMap: serviceProPrefs.tpmsWheelMap });
    haptic('select');
    renderTpmsUI();
    deps.logNote(pattern === 'reset'
      ? 'TPMS wheel corner mapping reset to factory FL/FR/RL/RR.'
      : `TPMS wheel labels rotated (${pattern === 'cross' ? 'Cross' : 'Front ↔ Rear'}) cleanly.`);
  }

  async function startTpmsRelearn() {
    if (!deps.requirePro('tpms_relearn')) return;
    return deps.runGuardedEcuAction('tpmsRelearn', ['tpmsRelearnBtn'], async () => {
      haptic('select');
      const noteEl = document.getElementById('tpmsRelearnNote');
      if (noteEl) noteEl.textContent = 'Sending BCM 0x745 TPMS Registration Routine (31 01 01 01)...';
      const res = await startTpmsRelearnRoutine(deps.getVcSafetyCtx());
      if (noteEl) noteEl.textContent = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    });
  }

  function renderServiceProStudioUI() {
    const bcm = serviceProPrefs.bcm;
    document.querySelectorAll('#acc-bcm-pro .svc-seg[data-bcm-group]').forEach((seg) => {
      const key = /** @type {HTMLElement} */ (seg).dataset.bcmGroup;
      const curVal = String(bcm[key]);
      seg.querySelectorAll('.svc-seg-btn').forEach((btn) => {
        btn.classList.toggle('active', String(/** @type {HTMLElement} */ (btn).dataset.val) === curVal);
      });
    });

    const chirpBtn = document.getElementById('bcmChirpToggle');
    if (chirpBtn) {
      chirpBtn.classList.toggle('active', Boolean(bcm.lockHornChirp));
      chirpBtn.setAttribute('aria-pressed', bcm.lockHornChirp ? 'true' : 'false');
      chirpBtn.textContent = bcm.lockHornChirp ? 'On' : 'Off';
    }

    const vsp = serviceProPrefs.vsp;
    const vspIds = [
      ['vspStartupBtn', 'startupChime'],
      ['vspForwardBtn', 'forwardSound'],
      ['vspReverseBtn', 'reverseSound'],
      ['vspChargeBtn', 'chargeChime']
    ];
    for (const [id, key] of vspIds) {
      document.getElementById(id)?.classList.toggle('active', Boolean(vsp[key]));
    }

    const vspCompat = isVspWritableForModel(
      state.selectedProfile,
      state.vehicleYear,
      state.vehicleChassis,
      state.detectedSpec
    );
    const vspNote = document.getElementById('vspCompatNote');
    const capVsp = state.ecuCapabilities?.vsp;
    if (vspNote) {
      vspNote.textContent = (capVsp && capVsp.probed && capVsp.lastDiag) ? capVsp.lastDiag : vspCompat.reason;
    }
    const vspSaveBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('vspSaveBtn'));
    if (vspSaveBtn) vspSaveBtn.disabled = !vspCompat.writable;

    const epbCompat = isEpbSupportedForModel(
      state.selectedProfile,
      state.vehicleYear,
      state.vehicleChassis,
      state.detectedSpec
    );
    const epbNote = document.getElementById('epbCompatNote');
    const capEpb = state.ecuCapabilities?.epb;
    if (epbNote) {
      epbNote.textContent = (capEpb && capEpb.probed && capEpb.lastDiag) ? capEpb.lastDiag : epbCompat.reason;
    }
    const epbLockLive = !epbCompat.supported && (isBleConnected() || Boolean(state.vehicleVin));
    const epbRetractBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('epbRetractBtn'));
    const epbClampBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('epbClampBtn'));
    if (epbRetractBtn) epbRetractBtn.disabled = epbLockLive;
    if (epbClampBtn) epbClampBtn.disabled = epbLockLive;

    const probeEl = document.getElementById('svcProbeSummary');
    if (probeEl) {
      const capBcm = state.ecuCapabilities?.bcm;
      const busTxt = state.carCanStatus === 'ev_only' ? 'EV-CAN Only' : (state.carCanStatus === 'live' ? 'CAR-CAN Live' : 'Not Probed');
      const bcmTxt = capBcm?.probed ? (capBcm.sessionOk ? 'BCM Ready' : 'BCM Silent/NRC') : 'BCM Unprobed';
      const vspTxt = !vspCompat.writable ? 'VSP Locked' : (capVsp?.probed ? (capVsp.writable ? 'VSP Ready' : 'VSP Check') : 'VSP Probeable');
      const epbTxt = epbCompat.supported ? (capEpb?.probed ? (capEpb.securityRequired ? 'EPB 0x27 Lock' : 'EPB Ready') : 'ZE1 EPB') : 'EPB N/A';
      probeEl.textContent = `${busTxt} · ${bcmTxt} · ${vspTxt} · ${epbTxt}`;
      probeEl.classList.toggle('is-ready', Boolean(capBcm?.sessionOk));
      probeEl.classList.toggle('is-warn', Boolean(capBcm?.probed && !capBcm.sessionOk));
    }

    const safety = evaluateControlSafety(deps.getVcSafetyCtx());
    const badge = document.getElementById('bcmProBadge');
    if (badge) badge.textContent = safety.label;
  }

  async function probeServiceEcus() {
    return deps.runGuardedEcuAction('probeServiceEcus', ['svcProbeBtn'], async () => {
      haptic('select');
      const fb = document.getElementById('svcProFeedback');
      if (fb) fb.textContent = 'Probing BCM (0x745), VSP (0x73F), and ABS/EPB (0x740) sessions...';
      const res = await probeServiceCapabilities(deps.getVcSafetyCtx());
      if (fb) fb.textContent = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    }, () => {
      renderServiceProStudioUI();
      deps.renderVcStudioUI();
    });
  }

  function setBcmPref(key, val) {
    serviceProPrefs.bcm[key] = val;
    saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
    haptic('tick');
    renderServiceProStudioUI();
  }

  function toggleBcmBool(key) {
    serviceProPrefs.bcm[key] = !serviceProPrefs.bcm[key];
    saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
    haptic('tick');
    renderServiceProStudioUI();
  }

  async function saveBcmProSettings() {
    if (!deps.requirePro('bcm_coding')) return;
    return deps.runGuardedEcuAction('saveBcmProSettings', ['bcmSaveBtn'], async () => {
      haptic('select');
      const fb = document.getElementById('svcProFeedback');
      if (fb) fb.textContent = 'Writing BCM customization rules to 0x745...';
      const res = await applyBcmCustomization(serviceProPrefs.bcm, deps.getVcSafetyCtx());
      if (fb) fb.textContent = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    }, renderServiceProStudioUI);
  }

  function resetBcmProDefaults() {
    serviceProPrefs.bcm = Object.assign({}, DEFAULT_BCM_PREFS);
    saveServiceProPrefs({ bcm: serviceProPrefs.bcm });
    haptic('select');
    renderServiceProStudioUI();
    const fb = document.getElementById('svcProFeedback');
    if (fb) fb.textContent = 'BCM preferences reset to Nissan factory defaults. Tap Write BCM Settings to apply.';
  }

  function toggleVspPref(key) {
    serviceProPrefs.vsp[key] = !serviceProPrefs.vsp[key];
    saveServiceProPrefs({ vsp: serviceProPrefs.vsp });
    haptic('tick');
    renderServiceProStudioUI();
  }

  async function saveVspProSettings() {
    if (!deps.requirePro('vsp_coding')) return;
    return deps.runGuardedEcuAction('saveVspProSettings', ['vspSaveBtn'], async () => {
      haptic('select');
      const fb = document.getElementById('svcProFeedback');
      if (fb) fb.textContent = 'Sending VSP sound mask to ECU 0x73F...';
      const res = await applyVspCustomization(serviceProPrefs.vsp, deps.getVcSafetyCtx());
      if (fb) fb.textContent = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    }, renderServiceProStudioUI);
  }

  async function triggerEpbService(action) {
    if (!deps.requirePro('epb_service')) return;
    return deps.runGuardedEcuAction('triggerEpbService', ['epbRetractBtn', 'epbClampBtn'], async () => {
      haptic('medium');
      const fb = document.getElementById('svcProFeedback');
      if (fb) fb.textContent = `Sending ZE1 EPB ${action === 'retract' ? 'retract' : 'recalibrate'} routine to 0x740...`;
      const res = await runEpbServiceMode(action, deps.getVcSafetyCtx());
      if (fb) fb.textContent = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    }, renderServiceProStudioUI);
  }

  function runDtcScanGuarded() {
    return deps.runGuardedEcuAction('scanDtcs', ['scanDtcBtn', 'clearDtcBtn'], () => scanDtcs());
  }

  function runServiceBackupGuarded() {
    if (!deps.requirePro('ecu_backup')) return;
    return deps.runGuardedEcuAction('readServiceBackup', ['svcBackupReadBtn'], () => readServiceBackupSnapshot());
  }

  function renderBrakeBlendingUI(d) {
    const hasBrakeTelemetry = Boolean(state.canPower?.hasLiveBrakePressure);
    const b = computeBrakeBlending({
      kw: d?.kw ?? 0,
      speedKph: state.canPower?.speedKph ?? 0,
      brakeBar: state.canPower?.brakeBar ?? 0,
      isCharging: Boolean(d?.pwr?.isCharging),
      hasBrakeTelemetry
    });
    const key = `${b.grade}|${b.regenKw}|${b.frictionKw}|${b.barLabel}|${b.regenSharePct}`;
    if (key === lastBrakeRenderKey) return;
    lastBrakeRenderKey = key;

    const gradeEl = document.getElementById('brakeGradeBadge');
    if (gradeEl) gradeEl.textContent = b.grade;
    const rFill = document.getElementById('brakeRegenFill');
    const fFill = document.getElementById('brakeFrictionFill');
    if (rFill) rFill.style.width = `${b.regenSharePct}%`;
    if (fFill) fFill.style.width = `${b.frictionSharePct}%`;
    const rVal = document.getElementById('brakeRegenVal');
    if (rVal) rVal.textContent = `${b.regenKw.toFixed(1)} kW (${b.regenSharePct}%)`;
    const fVal = document.getElementById('brakeFrictionVal');
    if (fVal) fVal.textContent = b.telemetryAvailable ? `${b.frictionKw.toFixed(1)} kW (${b.frictionSharePct}%)` : 'Unmeasured';
    const barVal = document.getElementById('brakeBarVal');
    if (barVal) barVal.textContent = b.barLabel;
  }

  function renderDtcs() {
    const listEl = document.getElementById('dtcList');
    const cntEl = document.getElementById('dtcCountLbl');
    if (!listEl || !cntEl) return;
    const total = ECU_TARGETS.length;
    const respCount = state.dtcScanState.respondedEcus.length;

    if (!state.dtcScanState.scanned) {
      cntEl.textContent = 'Ready';
      cntEl.style.color = 'var(--cyan)';
      listEl.textContent = 'Scans LBC (Battery), VCM (Vehicle), Charger, Inverter (784), ABS (740), and BCM modules. Unplug charger and use Ignition ON (2 presses without brake) to clear codes.';
      return;
    }
    if (respCount === 0) {
      cntEl.textContent = `0/${total} ECUs`;
      cntEl.style.color = 'var(--red)';
      listEl.innerHTML = '<span style="color:var(--red);font-weight:600;">No ECUs responded to UDS or KWP fault queries. Ensure car is ON and check bus connection—cannot verify 0 faults.</span>';
      return;
    }
    if (!state.activeDtcs.length) {
      const partial = state.dtcScanState.silentEcus.length > 0;
      cntEl.textContent = partial ? `0 Faults (${respCount}/${total})` : '0 Faults (Verified)';
      cntEl.style.color = partial ? 'var(--amber)' : 'var(--green)';
      listEl.innerHTML = partial
        ? `<span style="color:var(--amber);font-weight:600;">0 faults in ${state.dtcScanState.respondedEcus.join(', ')}.</span> <span style="color:var(--muted);">No reply from: ${state.dtcScanState.silentEcus.join(', ')} (opposite CAN pin pair on 2011–12 Leaf).</span>`
        : `<span style="color:var(--green);font-weight:600;">Verified 0 active fault codes across all ${total} ECUs (${state.dtcScanState.respondedEcus.join(', ')}).</span>`;
    } else {
      cntEl.textContent = `${state.activeDtcs.length} Faults`;
      cntEl.style.color = 'var(--red)';
      const silentNote = state.dtcScanState.silentEcus.length
        ? `<div class="safe-note">No reply from: ${state.dtcScanState.silentEcus.join(', ')} (on 2011–12 Leaf, LBC/CHG are on EV-CAN pins 12/13 and VCM/ABS/BCM are on CAR-CAN pins 6/14).</div>` : '';
      listEl.innerHTML = state.activeDtcs.map(d =>
        `<div class="dtc-item ${d.isHard ? '' : 'pending'}">
          <div class="dtc-top"><span class="dtc-code">[${d.ecu}] ${d.code}</span><span class="dtc-tag">${d.status || 'STORED'}</span></div>
          <div>${d.desc}</div>
        </div>`
      ).join('') + silentNote;
    }
  }

  return {
    renderTpmsUI,
    stepTpmsTarget,
    rotateTpmsMap,
    startTpmsRelearn,
    renderServiceProStudioUI,
    probeServiceEcus,
    setBcmPref,
    toggleBcmBool,
    saveBcmProSettings,
    resetBcmProDefaults,
    toggleVspPref,
    saveVspProSettings,
    triggerEpbService,
    runDtcScanGuarded,
    runServiceBackupGuarded,
    renderBrakeBlendingUI,
    renderDtcs
  };
}
