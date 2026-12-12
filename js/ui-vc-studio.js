// LeafPulse — Spatial 3D Vehicle Control Studio Controller (extracted from ui.js)
// @ts-check

import { state, haptic, isBleConnected } from './state.js';
import {
  WINDOW_CORNERS,
  createDefaultControlState,
  getLeafControlModelMeta,
  evaluateControlSafety,
  computeWindowActuationPlan,
  probeBcmCapabilities,
  executeVehicleControlCommand,
  executeWindowControlPlan,
  stopAllActiveVehicleTests,
  clampWindowPct
} from './vehicle-controls.js';

/**
 * @typedef {Object} VcStudioDeps
 * @property {(msg: string) => void} logNote
 * @property {(featureKey?: string) => boolean} requirePro
 * @property {(busyKey: string, btnIds: string | string[], fn: () => Promise<any>, onSettled?: (() => void) | null) => Promise<any>} runGuardedEcuAction
 * @property {() => void} renderServiceProStudioUI
 */

/**
 * Creates the Spatial Vehicle Control Studio controller.
 * @param {VcStudioDeps} deps
 */
export function createVcStudioController(deps) {
  const vcState = createDefaultControlState();
  let vcHornTimer = null;
  let vcHornLocateTimer = null;
  let vcLockPulseTimer = null;
  let vcMorphTimer = null;
  let vcWinRafId = null;
  let vcWinAbortCtrl = null;
  let vcWinGen = 0;
  let vcActivePopover = null;
  let lastVcRenderKey = '';

  function getVcSafetyCtx() {
    const speedFresh = state.canPower.lastSpeedMs > 0 && (Date.now() - state.canPower.lastSpeedMs) <= 5000;
    return {
      connected: isBleConnected(),
      speedKph: speedFresh ? (state.canPower.speedKph || 0) : 0,
      busDiagStatus: state.busDiagStatus,
      hasLiveCan: state.canPower.hasLiveCan,
      powerMode: state.vehiclePower?.mode || 'OFF'
    };
  }

  function getZoneDisplayPct() {
    if (vcState.selectedWindowZone === 'all') {
      const vals = WINDOW_CORNERS.map(c => vcState.windows[c] || 0);
      return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    return clampWindowPct(vcState.windows[vcState.selectedWindowZone] ?? 0);
  }

  function formatWinStatusLabel() {
    if (vcState.windowMoving) {
      const zLbl = vcState.selectedWindowZone === 'all' ? 'All' : vcState.selectedWindowZone.toUpperCase();
      return `Moving ${zLbl} -> ${vcState.windowTargetPct}%`;
    }
    const vals = WINDOW_CORNERS.map(c => vcState.windows[c] || 0);
    const allEqual = vals.every(v => v === vals[0]);
    if (allEqual) {
      if (vals[0] === 0) return 'All Closed · 0%';
      if (vals[0] === 100) return 'All Open · 100%';
      return `All · ${vals[0]}%`;
    }
    const openCount = vals.filter(v => v > 0).length;
    return `${openCount} Open · FL ${vals[0]}% / FR ${vals[1]}%`;
  }

  function renderVcStudioUI() {
    const stage = document.getElementById('vcStage');
    if (!stage) return;

    const meta = getLeafControlModelMeta(
      state.selectedProfile,
      state.vehicleYear,
      state.vehicleChassis,
      state.detectedSpec
    );
    const safety = evaluateControlSafety(getVcSafetyCtx());
    const bcmCap = state.ecuCapabilities?.bcm;
    const w = vcState.windows || {};
    const vcKey = [
      meta.id, safety.mode, safety.label, state.carCanStatus,
      bcmCap?.probed, bcmCap?.sessionOk, bcmCap?.winAllSupported,
      vcState.viewMode, vcState.locked, vcState.unlockMode, vcState.lights,
      vcState.hazards, vcState.hornActive, vcState.selectedWindowZone,
      vcState.windowMoving, vcState.windowTargetPct,
      w.fl, w.fr, w.rl, w.rr,
      safety.blockedReason || vcState.lastFeedback
    ].join('|');
    if (vcKey === lastVcRenderKey) return;
    lastVcRenderKey = vcKey;

    const badge = document.getElementById('vcModeBadge');
    if (badge) badge.textContent = safety.label;

    const statusLine = document.getElementById('vcStatusLine');
    if (statusLine) {
      const busSuffix = state.carCanStatus === 'ev_only'
        ? 'EV-CAN Only (Needs 6/14)'
        : (bcmCap?.probed ? (bcmCap.sessionOk ? 'BCM Probed' : 'BCM Silent/NRC') : meta.tierLabel);
      statusLine.textContent = `${meta.yearLabel} · ${safety.label} · ${busSuffix}`;
      statusLine.classList.remove('is-live', 'is-blocked', 'is-caution');
      if (safety.mode === 'live_parked') statusLine.classList.add('is-live');
      else if (safety.mode === 'blocked_moving') statusLine.classList.add('is-blocked');
      else if (safety.mode === 'caution_bus_asleep') statusLine.classList.add('is-caution');
    }

    const viewSeg = document.getElementById('vcViewSeg');
    if (viewSeg) viewSeg.setAttribute('data-active', vcState.viewMode);
    document.getElementById('vcView3qBtn')?.classList.toggle('active', vcState.viewMode === '3q');
    document.getElementById('vcView3qBtn')?.setAttribute('aria-selected', vcState.viewMode === '3q' ? 'true' : 'false');
    document.getElementById('vcViewTopBtn')?.classList.toggle('active', vcState.viewMode === 'top');
    document.getElementById('vcViewTopBtn')?.setAttribute('aria-selected', vcState.viewMode === 'top' ? 'true' : 'false');

    stage.setAttribute('data-view', vcState.viewMode);
    stage.classList.toggle('is-lights-low', vcState.lights === 'low');
    stage.classList.toggle('is-lights-high', vcState.lights === 'high');
    stage.classList.toggle('is-hazards', Boolean(vcState.hazards));
    stage.classList.toggle('is-horn', Boolean(vcState.hornActive));

    const scaleFor = (pct) => (1 - (clampWindowPct(pct) * 0.0085)).toFixed(3);
    const flTop = document.getElementById('vcFxWinFlTop');
    const frTop = document.getElementById('vcFxWinFrTop');
    const rlTop = document.getElementById('vcFxWinRlTop');
    const rrTop = document.getElementById('vcFxWinRrTop');
    const fl3q = document.getElementById('vcFxWinFl3q');
    const rl3q = document.getElementById('vcFxWinRl3q');
    if (flTop) flTop.style.transform = `scaleY(${scaleFor(vcState.windows.fl)})`;
    if (frTop) frTop.style.transform = `scaleY(${scaleFor(vcState.windows.fr)})`;
    if (rlTop) rlTop.style.transform = `scaleY(${scaleFor(vcState.windows.rl)})`;
    if (rrTop) rrTop.style.transform = `scaleY(${scaleFor(vcState.windows.rr)})`;
    if (fl3q) fl3q.style.transform = `scaleY(${scaleFor(vcState.windows.fl)})`;
    if (rl3q) rl3q.style.transform = `scaleY(${scaleFor(vcState.windows.rl)})`;

    const capMap = { fl: 'Fl', fr: 'Fr', rl: 'Rl', rr: 'Rr' };
    let sumPct = 0;
    for (const c of WINDOW_CORNERS) {
      sumPct += clampWindowPct(vcState.windows[c] ?? 0);
    }
    const allAvg = Math.round(sumPct / WINDOW_CORNERS.length);
    const anyWindowOpen = WINDOW_CORNERS.some(c => (vcState.windows[c] || 0) > 0);

    document.getElementById('vcHsLights')?.classList.toggle('active', vcState.lights !== 'off');
    document.getElementById('vcHsLocks')?.classList.toggle('active', !vcState.locked);
    document.getElementById('vcHsLocks')?.classList.toggle('is-green', !vcState.locked);
    document.getElementById('vcHsWindows')?.classList.toggle('active', anyWindowOpen || vcState.windowMoving);
    document.getElementById('vcHsHorn')?.classList.toggle('active', vcState.hornActive);
    document.getElementById('vcHsHazards')?.classList.toggle('active', vcState.hazards);
    document.getElementById('vcHsHazards')?.classList.toggle('is-amber', vcState.hazards);

    const tagLights = document.getElementById('vcTagLights');
    if (tagLights) tagLights.textContent = vcState.lights === 'high' ? 'High' : (vcState.lights === 'low' ? 'Low' : 'Off');
    const tagHorn = document.getElementById('vcTagHorn');
    if (tagHorn) tagHorn.textContent = vcState.hornActive ? 'Active' : 'Horn';
    const tagLocks = document.getElementById('vcTagLocks');
    if (tagLocks) tagLocks.textContent = vcState.unlockMode === 'locked' ? 'Locked' : (vcState.unlockMode === 'driver' ? 'Driver' : 'Open');
    const tagWindows = document.getElementById('vcTagWindows');
    if (tagWindows) tagWindows.textContent = anyWindowOpen || vcState.windowMoving ? `${allAvg}%` : 'Closed';
    const tagHazards = document.getElementById('vcTagHazards');
    if (tagHazards) tagHazards.textContent = vcState.hazards ? 'On' : '4-Way';

    const lightLevel = vcState.lights === 'high' ? '2' : (vcState.lights === 'low' ? '1' : '0');
    const lightTrack = document.getElementById('vcLightFluidTrack');
    if (lightTrack) {
      lightTrack.setAttribute('data-level', lightLevel);
      lightTrack.setAttribute('aria-valuenow', lightLevel);
      lightTrack.querySelectorAll('.vc-fluid-stop[data-lmode]').forEach((btn) => {
        btn.classList.toggle('active', /** @type {HTMLElement} */ (btn).dataset.lmode === vcState.lights);
      });
    }
    const popLightsVal = document.getElementById('vcPopLightsVal');
    if (popLightsVal) {
      popLightsVal.textContent = vcState.lights === 'high' ? 'High Beam' : (vcState.lights === 'low' ? 'Low Beam' : 'Off');
    }

    document.getElementById('vcActLock')?.classList.toggle('active', vcState.unlockMode === 'locked');
    document.getElementById('vcActUnlockDrv')?.classList.toggle('active', vcState.unlockMode === 'driver');
    document.getElementById('vcActUnlockAll')?.classList.toggle('active', vcState.unlockMode === 'all');
    const popLocksVal = document.getElementById('vcPopLocksVal');
    if (popLocksVal) {
      popLocksVal.textContent = vcState.unlockMode === 'locked' ? 'Locked' : (vcState.unlockMode === 'driver' ? 'Driver Open' : 'All Open');
    }

    document.getElementById('vcActHazards')?.classList.toggle('active-amber', vcState.hazards);
    document.getElementById('vcActHazardsOff')?.classList.toggle('active', !vcState.hazards);
    const popHazardsVal = document.getElementById('vcPopHazardsVal');
    if (popHazardsVal) popHazardsVal.textContent = vcState.hazards ? 'Flashing 4-Way' : 'Off';
    document.getElementById('vcActHorn')?.classList.toggle('active', vcState.hornActive);

    const moveBadge = document.getElementById('vcWinMoveBadge');
    if (moveBadge) moveBadge.textContent = formatWinStatusLabel();

    document.querySelectorAll('#vcZoneRow .vc-zone-btn').forEach((btn) => {
      btn.classList.toggle('active', /** @type {HTMLElement} */ (btn).dataset.wzone === vcState.selectedWindowZone);
    });

    for (const c of WINDOW_CORNERS) {
      const suf = capMap[c];
      const pct = clampWindowPct(vcState.windows[c] ?? 0);
      const pctEl = document.getElementById(`vcWinPct${suf}`);
      const fillEl = document.getElementById(`vcWinFill${suf}`);
      const cardEl = document.getElementById(`vcCorner${suf}`);
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (fillEl) fillEl.style.height = `${pct}%`;
      if (cardEl) {
        cardEl.classList.toggle('selected', vcState.selectedWindowZone === 'all' || vcState.selectedWindowZone === c);
        cardEl.classList.toggle('is-filled', pct >= 28);
        cardEl.setAttribute('aria-valuenow', String(pct));
      }
    }
    const allFillEl = document.getElementById('vcWinFillAll');
    const allPctEl = document.getElementById('vcWinPctAll');
    const allCardEl = document.getElementById('vcCornerAll');
    if (allFillEl) allFillEl.style.height = `${allAvg}%`;
    if (allPctEl) allPctEl.textContent = `${allAvg}%`;
    if (allCardEl) {
      allCardEl.classList.toggle('selected', vcState.selectedWindowZone === 'all');
      allCardEl.classList.toggle('is-filled', allAvg >= 28);
      allCardEl.setAttribute('aria-valuenow', String(allAvg));
    }

    const targetShown = vcState.windowMoving ? vcState.windowTargetPct : getZoneDisplayPct();
    const sliderEl = /** @type {HTMLInputElement | null} */ (document.getElementById('vcWinSlider'));
    if (sliderEl && document.activeElement !== sliderEl) {
      sliderEl.value = String(targetShown);
    }
    const targetLbl = document.getElementById('vcWinTargetLbl');
    if (targetLbl) targetLbl.textContent = `${sliderEl ? sliderEl.value : targetShown}%`;

    const shownNum = Number(sliderEl ? sliderEl.value : targetShown);
    document.querySelectorAll('.vc-preset-btn').forEach((btn) => {
      const m = (btn.textContent || '').match(/(\d+)%/);
      btn.classList.toggle('active', Boolean(m && Number(m[1]) === shownNum));
    });

    const fbEl = document.getElementById('vcFeedbackLine');
    if (fbEl) {
      fbEl.textContent = safety.blockedReason || vcState.lastFeedback;
    }
  }

  function bindVcVerticalSliders() {
    const rack = /** @type {any} */ (document.getElementById('vcCcWinRack'));
    if (!rack || rack.__lpSlidersBound) return;
    rack.__lpSlidersBound = true;
    const capMap = { fl: 'Fl', fr: 'Fr', rl: 'Rl', rr: 'Rr', all: 'All' };

    rack.querySelectorAll('.vc-vslider[data-vzone]').forEach((slider) => {
      const zone = slider.dataset.vzone;
      let dragging = false;
      let moved = false;
      let startY = 0;
      let lastPct = 0;
      let lastDetent = -1;

      const pctFromClientY = (clientY) => {
        const rect = slider.getBoundingClientRect();
        if (!rect.height) return 0;
        const ratio = (rect.bottom - clientY) / rect.height;
        return clampWindowPct(Math.round(ratio * 100));
      };

      const previewZoneFill = (pct) => {
        const targets = zone === 'all' ? [...WINDOW_CORNERS, 'all'] : [zone];
        for (const t of targets) {
          const suf = capMap[t];
          const f = document.getElementById(`vcWinFill${suf}`);
          const p = document.getElementById(`vcWinPct${suf}`);
          const c = document.getElementById(`vcCorner${suf}`);
          if (f) f.style.height = `${pct}%`;
          if (p) p.textContent = `${pct}%`;
          if (c) {
            c.classList.toggle('is-filled', pct >= 28);
            c.setAttribute('aria-valuenow', String(pct));
          }
        }
        const rangeEl = /** @type {HTMLInputElement | null} */ (document.getElementById('vcWinSlider'));
        if (rangeEl) rangeEl.value = String(pct);
        const targetLbl = document.getElementById('vcWinTargetLbl');
        if (targetLbl) targetLbl.textContent = `${pct}%`;
      };

      slider.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        dragging = true;
        moved = false;
        startY = e.clientY;
        vcState.selectedWindowZone = zone;
        lastPct = pctFromClientY(e.clientY);
        lastDetent = Math.floor(lastPct / 10);
        slider.classList.add('is-dragging');
        if (slider.setPointerCapture) {
          try { slider.setPointerCapture(e.pointerId); } catch (_) {}
        }
        document.querySelectorAll('#vcZoneRow .vc-zone-btn').forEach((btn) => {
          btn.classList.toggle('active', /** @type {HTMLElement} */ (btn).dataset.wzone === zone);
        });
      });

      slider.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (!moved && Math.abs(e.clientY - startY) < 6) return;
        moved = true;
        const pct = pctFromClientY(e.clientY);
        lastPct = pct;
        const detent = Math.floor(pct / 10);
        if (detent !== lastDetent) {
          lastDetent = detent;
          haptic('tick');
        }
        previewZoneFill(pct);
      });

      const finishDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        slider.classList.remove('is-dragging');
        if (slider.releasePointerCapture && e.pointerId !== undefined) {
          try { slider.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (moved) {
          commitVcWindowSlider(lastPct);
        } else {
          selectVcWindowZone(zone);
        }
      };
      slider.addEventListener('pointerup', finishDrag);
      slider.addEventListener('pointercancel', finishDrag);

      slider.addEventListener('keydown', (e) => {
        const cur = zone === 'all'
          ? Math.round(WINDOW_CORNERS.reduce((s, c) => s + (vcState.windows[c] || 0), 0) / WINDOW_CORNERS.length)
          : (vcState.windows[zone] || 0);
        let next = null;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = clampWindowPct(cur + 5);
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = clampWindowPct(cur - 5);
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = 100;
        if (next !== null) {
          e.preventDefault();
          vcState.selectedWindowZone = zone;
          commitVcWindowSlider(next);
        }
      });
    });
  }

  function triggerVcLockPulse() {
    const stage = document.getElementById('vcStage');
    if (!stage) return;
    stage.classList.remove('is-lock-pulse');
    void stage.offsetWidth;
    stage.classList.add('is-lock-pulse');
    clearTimeout(vcLockPulseTimer);
    vcLockPulseTimer = setTimeout(() => {
      stage.classList.remove('is-lock-pulse');
    }, 580);
  }

  function animateWindowsToTarget(plan, onComplete) {
    if (vcWinRafId) { cancelAnimationFrame(vcWinRafId); vcWinRafId = null; }
    const gen = ++vcWinGen;
    const startWindows = Object.assign({}, vcState.windows);
    const startTime = performance.now();
    const duration = Math.max(120, plan.durationMs);
    vcState.windowMoving = true;
    vcState.windowTargetPct = plan.targetPct;
    renderVcStudioUI();

    const step = (now) => {
      if (gen !== vcWinGen || !vcState.windowMoving) {
        vcWinRafId = null;
        return;
      }
      const progress = Math.min(1, (now - startTime) / duration);
      for (const c of plan.corners) {
        const from = startWindows[c] || 0;
        vcState.windows[c] = Math.round(from + (plan.targetPct - from) * progress);
      }
      renderVcStudioUI();
      if (progress < 1) {
        vcWinRafId = requestAnimationFrame(step);
      } else {
        vcWinRafId = null;
        vcState.windowMoving = false;
        for (const c of plan.corners) vcState.windows[c] = plan.targetPct;
        renderVcStudioUI();
        if (onComplete) onComplete();
      }
    };
    vcWinRafId = requestAnimationFrame(step);
  }

  function openVcDepthPopover(part, originEl = null) {
    const stage = document.getElementById('vcStage');
    const layer = document.getElementById('vcDepthLayer');
    if (!stage || !layer) return;

    const validParts = ['lights', 'locks', 'windows', 'horn', 'hazards'];
    if (!validParts.includes(part)) return;

    const targetNode = originEl || stage.querySelector(`.vc-hotspot[data-vc-node="${part}"]`);
    if (targetNode) {
      const sRect = stage.getBoundingClientRect();
      const nRect = targetNode.getBoundingClientRect();
      if (sRect.width > 0 && sRect.height > 0) {
        const px = Math.max(12, Math.min(88, ((nRect.left + nRect.width / 2 - sRect.left) / sRect.width) * 100));
        const py = Math.max(12, Math.min(88, ((nRect.top + nRect.height / 2 - sRect.top) / sRect.height) * 100));
        stage.style.setProperty('--vc-pop-x', `${px.toFixed(1)}%`);
        stage.style.setProperty('--vc-pop-y', `${py.toFixed(1)}%`);
      }
    }

    vcActivePopover = part;
    vcState.activeHotspot = part;
    layer.querySelectorAll('.vc-pop-pane[data-vc-pop]').forEach((pane) => {
      pane.classList.toggle('active', /** @type {HTMLElement} */ (pane).dataset.vcPop === part);
    });
    stage.classList.remove('is-pressing');
    stage.style.setProperty('--depth-p', '1');
    stage.classList.add('is-depth-open');
    layer.setAttribute('aria-hidden', 'false');
    haptic('select');
    renderVcStudioUI();
  }

  function closeVcDepthPopover(e) {
    if (e && typeof e === 'object' && e.target && e.currentTarget && e.target !== e.currentTarget) return;
    const stage = document.getElementById('vcStage');
    const layer = document.getElementById('vcDepthLayer');
    if (!stage) return;
    vcActivePopover = null;
    stage.classList.remove('is-depth-open', 'is-pressing');
    stage.style.setProperty('--depth-p', '0');
    if (layer) layer.setAttribute('aria-hidden', 'true');
    haptic('tick');
  }

  function runVcHornLocate() {
    if (isBleConnected() && !deps.requirePro('vc_live_write')) return;
    clearTimeout(vcHornLocateTimer);
    runVcAction('horn_pulse');
    vcHornLocateTimer = setTimeout(() => {
      runVcAction('horn_pulse');
    }, 480);
  }

  async function probeVcBcm() {
    return deps.runGuardedEcuAction('probeVcBcm', ['vcProbeBcmBtn'], async () => {
      haptic('select');
      vcState.lastFeedback = 'Probing BCM (0x745 → 0x765) extended session...';
      renderVcStudioUI();
      const res = await probeBcmCapabilities(getVcSafetyCtx());
      vcState.lastFeedback = res.message;
      haptic(res.ok ? 'success' : 'warn');
      deps.logNote(res.message);
      return res;
    }, () => {
      renderVcStudioUI();
      deps.renderServiceProStudioUI();
    });
  }

  function bindVcSpatialStage() {
    const stage = /** @type {any} */ (document.getElementById('vcStage'));
    if (!stage || stage.__lpSpatialBound) return;
    stage.__lpSpatialBound = true;

    const HOLD_MS = 260;
    stage.querySelectorAll('.vc-hotspot[data-vc-node]').forEach((node) => {
      const part = node.dataset.vcNode;
      let activePid = null;
      let startT = 0;
      let startX = 0;
      let startY = 0;
      let rafId = null;
      let popped = false;
      let canceled = false;

      const resetCharge = () => {
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        node.style.setProperty('--node-p', '0');
        node.classList.remove('is-charging');
        stage.classList.remove('is-pressing');
        if (!stage.classList.contains('is-depth-open')) {
          stage.style.setProperty('--depth-p', '0');
        }
      };

      const tickCharge = (now) => {
        if (activePid === null || popped || canceled) return;
        const p = Math.min(1, Math.max(0, (now - startT) / HOLD_MS));
        node.style.setProperty('--node-p', p.toFixed(3));
        stage.style.setProperty('--depth-p', (p * 0.72).toFixed(3));
        if (p >= 1) {
          popped = true;
          rafId = null;
          node.style.setProperty('--node-p', '0');
          node.classList.remove('is-charging');
          stage.classList.remove('is-pressing');
          haptic('medium');
          openVcDepthPopover(part, node);
          return;
        }
        rafId = requestAnimationFrame(tickCharge);
      };

      node.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.stopPropagation();
        activePid = e.pointerId;
        startT = performance.now();
        startX = e.clientX;
        startY = e.clientY;
        popped = false;
        canceled = false;
        node.classList.add('is-charging');
        stage.classList.add('is-pressing');
        haptic('light');
        if (node.setPointerCapture) {
          try { node.setPointerCapture(e.pointerId); } catch (_) {}
        }
        rafId = requestAnimationFrame(tickCharge);
      });

      node.addEventListener('pointermove', (e) => {
        if (activePid !== e.pointerId || popped || canceled) return;
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
          canceled = true;
          resetCharge();
        }
      });

      const endPress = (e) => {
        if (activePid !== e.pointerId) return;
        activePid = null;
        if (node.releasePointerCapture) {
          try { node.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        const wasPopped = popped;
        const wasCanceled = canceled;
        resetCharge();
        if (!wasPopped && !wasCanceled) {
          tapVcHotspot(part);
        }
      };

      node.addEventListener('pointerup', endPress);
      node.addEventListener('pointercancel', (e) => {
        canceled = true;
        endPress(e);
      });
      node.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openVcDepthPopover(part, node);
      });
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (e.shiftKey) openVcDepthPopover(part, node);
          else tapVcHotspot(part);
        }
      });
    });

    const world = document.getElementById('vcWorld');
    if (world) {
      let swiping = false;
      let sx = 0;
      let sy = 0;
      world.addEventListener('pointerdown', (e) => {
        if (/** @type {Element | null} */ (e.target)?.closest?.('.vc-hotspot') || stage.classList.contains('is-depth-open')) return;
        swiping = true;
        sx = e.clientX;
        sy = e.clientY;
      });
      world.addEventListener('pointerup', (e) => {
        if (!swiping) return;
        swiping = false;
        const dx = e.clientX - sx;
        const dy = e.clientY - sy;
        if (Math.abs(dy) >= 44 && Math.abs(dy) > Math.abs(dx) * 1.35) {
          if (dy < 0 && vcState.viewMode !== 'top') setVcViewMode('top');
          else if (dy > 0 && vcState.viewMode !== '3q') setVcViewMode('3q');
        }
      });
      world.addEventListener('pointercancel', () => { swiping = false; });
    }

    const lightTrack = /** @type {any} */ (document.getElementById('vcLightFluidTrack'));
    if (lightTrack && !lightTrack.__lpFluidBound) {
      lightTrack.__lpFluidBound = true;
      const modes = ['off', 'low', 'high'];
      const actions = ['lights_off', 'lights_low', 'lights_high'];
      let dragging = false;
      let moved = false;
      let startX = 0;
      let lastIdx = 0;

      const idxFromClientX = (clientX) => {
        const rect = lightTrack.getBoundingClientRect();
        if (!rect.width) return 0;
        const r = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width));
        return r < 0.333 ? 0 : (r < 0.666 ? 1 : 2);
      };

      lightTrack.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        lastIdx = idxFromClientX(e.clientX);
        if (lightTrack.setPointerCapture) {
          try { lightTrack.setPointerCapture(e.pointerId); } catch (_) {}
        }
      });
      lightTrack.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (!moved && Math.abs(e.clientX - startX) < 8) return;
        moved = true;
        const idx = idxFromClientX(e.clientX);
        if (idx !== lastIdx) {
          lastIdx = idx;
          haptic('tick');
          if (vcState.lights !== modes[idx]) {
            runVcAction(actions[idx]);
          }
        }
      });
      const finishLightDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        if (lightTrack.releasePointerCapture && e.pointerId !== undefined) {
          try { lightTrack.releasePointerCapture(e.pointerId); } catch (_) {}
        }
        if (moved && vcState.lights !== modes[lastIdx]) {
          runVcAction(actions[lastIdx]);
        }
      };
      lightTrack.addEventListener('pointerup', finishLightDrag);
      lightTrack.addEventListener('pointercancel', finishLightDrag);
      lightTrack.addEventListener('keydown', (e) => {
        const curIdx = modes.indexOf(vcState.lights);
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          runVcAction(actions[Math.min(2, Math.max(0, curIdx) + 1)]);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          runVcAction(actions[Math.max(0, (curIdx < 0 ? 0 : curIdx) - 1)]);
        }
      });
    }
  }

  function setVcViewMode(mode) {
    const next = mode === 'top' ? 'top' : '3q';
    const changed = vcState.viewMode !== next;
    vcState.viewMode = next;
    if (vcActivePopover) closeVcDepthPopover(true);
    if (changed) {
      const stage = document.getElementById('vcStage');
      if (stage) {
        stage.classList.remove('is-morphing');
        void stage.offsetWidth;
        stage.classList.add('is-morphing');
        clearTimeout(vcMorphTimer);
        vcMorphTimer = setTimeout(() => stage.classList.remove('is-morphing'), 540);
      }
    }
    haptic('select');
    renderVcStudioUI();
  }

  async function runVcAction(actionId) {
    if (isBleConnected() && !deps.requirePro('vc_live_write')) return;
    haptic('select');
    const safety = evaluateControlSafety(getVcSafetyCtx());
    if (safety.blockedReason) {
      haptic('warn');
      vcState.lastFeedback = safety.blockedReason;
      renderVcStudioUI();
      return;
    }

    if (actionId === 'lock') {
      vcState.locked = true;
      vcState.unlockMode = 'locked';
      triggerVcLockPulse();
    } else if (actionId === 'unlock_driver') {
      vcState.locked = false;
      vcState.unlockMode = 'driver';
      triggerVcLockPulse();
    } else if (actionId === 'unlock_all') {
      vcState.locked = false;
      vcState.unlockMode = 'all';
      triggerVcLockPulse();
    } else if (actionId === 'lights_off') {
      vcState.lights = 'off';
    } else if (actionId === 'lights_low') {
      vcState.lights = 'low';
    } else if (actionId === 'lights_high') {
      vcState.lights = 'high';
    } else if (actionId === 'hazards_on') {
      vcState.hazards = true;
    } else if (actionId === 'hazards_off') {
      vcState.hazards = false;
    } else if (actionId === 'horn_pulse') {
      vcState.hornActive = true;
      clearTimeout(vcHornTimer);
      vcHornTimer = setTimeout(() => {
        vcState.hornActive = false;
        renderVcStudioUI();
      }, 420);
    }
    renderVcStudioUI();

    const res = await executeVehicleControlCommand(actionId, getVcSafetyCtx());
    vcState.lastFeedback = res.message;
    if (!res.ok) haptic('warn');
    else if (!res.preview) haptic('success');
    renderVcStudioUI();
  }

  function cycleVcLights() {
    const nextAction = vcState.lights === 'off' ? 'lights_low' : (vcState.lights === 'low' ? 'lights_high' : 'lights_off');
    return runVcAction(nextAction);
  }

  function toggleVcHazards() {
    return runVcAction(vcState.hazards ? 'hazards_off' : 'hazards_on');
  }

  function tapVcHotspot(part) {
    vcState.activeHotspot = part;
    if (part === 'lights') return cycleVcLights();
    if (part === 'locks') return runVcAction(vcState.locked ? 'unlock_all' : 'lock');
    if (part === 'hazards') return toggleVcHazards();
    if (part === 'horn') return runVcAction('horn_pulse');
    if (part === 'windows') {
      openVcDepthPopover('windows', document.getElementById('vcHsWindows'));
      return;
    }
  }

  function selectVcWindowZone(zone) {
    vcState.selectedWindowZone = ['all', 'fl', 'fr', 'rl', 'rr'].includes(zone) ? zone : 'all';
    const curPct = getZoneDisplayPct();
    vcState.windowTargetPct = curPct;
    const sliderEl = /** @type {HTMLInputElement | null} */ (document.getElementById('vcWinSlider'));
    if (sliderEl) sliderEl.value = String(curPct);
    haptic('tick');
    renderVcStudioUI();
  }

  function previewVcWindowSlider(val) {
    const pct = clampWindowPct(val);
    vcState.windowTargetPct = pct;
    const targetLbl = document.getElementById('vcWinTargetLbl');
    if (targetLbl) targetLbl.textContent = `${pct}%`;
    haptic('tick');
  }

  async function commitVcWindowSlider(val) {
    if (isBleConnected() && !deps.requirePro('vc_live_write')) return;
    const targetPct = clampWindowPct(val);
    const plan = computeWindowActuationPlan(vcState.windows, vcState.selectedWindowZone, targetPct);
    if (!plan.maxDeltaPct) {
      vcState.lastFeedback = `${plan.zone.toUpperCase()} window already at ${targetPct}%.`;
      renderVcStudioUI();
      return;
    }

    const safety = evaluateControlSafety(getVcSafetyCtx());
    if (safety.blockedReason) {
      haptic('warn');
      vcState.lastFeedback = safety.blockedReason;
      renderVcStudioUI();
      return;
    }

    if (vcWinAbortCtrl) {
      vcWinAbortCtrl.abort();
    }
    vcWinAbortCtrl = new AbortController();
    const localAbort = vcWinAbortCtrl;

    animateWindowsToTarget(plan);

    const res = await executeWindowControlPlan(plan, getVcSafetyCtx(), localAbort.signal);
    if (localAbort.signal.aborted) {
      vcState.windowMoving = false;
      renderVcStudioUI();
      return;
    }

    if (res.ok && !res.preview) {
      haptic('success');
    } else if (!res.ok) {
      haptic('warn');
      vcWinGen++;
      vcState.windowMoving = false;
      if (vcWinRafId) { cancelAnimationFrame(vcWinRafId); vcWinRafId = null; }
    }
    vcState.lastFeedback = res.message;
    renderVcStudioUI();
  }

  function stepVcWindowPct(delta) {
    const sliderEl = /** @type {HTMLInputElement | null} */ (document.getElementById('vcWinSlider'));
    const base = sliderEl ? Number(sliderEl.value) : getZoneDisplayPct();
    const next = clampWindowPct(base + Number(delta || 0));
    if (sliderEl) sliderEl.value = String(next);
    return commitVcWindowSlider(next);
  }

  function setVcWindowPreset(pct) {
    const target = clampWindowPct(pct);
    const sliderEl = /** @type {HTMLInputElement | null} */ (document.getElementById('vcWinSlider'));
    if (sliderEl) sliderEl.value = String(target);
    return commitVcWindowSlider(target);
  }

  async function stopVcAllTests() {
    haptic('heavy');
    vcWinGen++;
    if (vcWinAbortCtrl) {
      vcWinAbortCtrl.abort();
      vcWinAbortCtrl = null;
    }
    if (vcWinRafId) {
      cancelAnimationFrame(vcWinRafId);
      vcWinRafId = null;
    }
    clearTimeout(vcHornTimer);
    clearTimeout(vcHornLocateTimer);
    vcState.windowMoving = false;
    vcState.hornActive = false;
    vcState.lights = 'off';
    vcState.hazards = false;
    renderVcStudioUI();

    const res = await stopAllActiveVehicleTests(getVcSafetyCtx());
    vcState.lastFeedback = res.message;
    renderVcStudioUI();
  }

  return {
    getVcSafetyCtx,
    renderVcStudioUI,
    bindVcVerticalSliders,
    bindVcSpatialStage,
    openVcDepthPopover,
    closeVcDepthPopover,
    runVcHornLocate,
    probeVcBcm,
    setVcViewMode,
    runVcAction,
    cycleVcLights,
    toggleVcHazards,
    tapVcHotspot,
    selectVcWindowZone,
    previewVcWindowSlider,
    commitVcWindowSlider,
    stepVcWindowPct,
    setVcWindowPreset,
    stopVcAllTests
  };
}
