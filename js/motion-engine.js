// LeafPulse v11.0-p5 — Native CSS View Transitions Face Morphing & Auto-Drive Morph Engine
// Manages 4 OLED-native watch faces (glance | studio | pro | lab) with unique view-transition-name anchors.

export const FACES = ['glance', 'studio', 'pro', 'lab'];
export const VT_ANCHORS = [
  'vt-hero-primary', 'vt-hero-unit', 'vt-kwh', 'vt-power-bar',
  'vt-spread', 'vt-soh', 'vt-v12', 'vt-cells-chart',
  'vt-horizon-bar', 'vt-ready-pill', 'vt-arrival-chip', 'vt-vehicle-stage'
];

const VT_ANCHOR_SELECTORS = [
  ['#heroPrimary', 'vt-hero-primary'],
  ['#heroSecondary', 'vt-hero-unit'],
  ['#instKwh', 'vt-kwh'],
  ['#instAmps', 'vt-power-bar'],
  ['#instVolt', 'vt-spread'],
  ['#heroTag', 'vt-soh'],
  ['#v12HdrPill', 'vt-v12'],
  ['#cellsChartCanvas', 'vt-cells-chart'],
  ['#socBarFill', 'vt-horizon-bar'],
  ['#readyPill', 'vt-ready-pill'],
  ['#heroOpinion', 'vt-arrival-chip'],
  ['#heroCarImg', 'vt-vehicle-stage']
];

export function assignActiveVtNames() {
  if (typeof document === 'undefined') return;
  const seen = new Set();
  for (const [sel, name] of VT_ANCHOR_SELECTORS) {
    const el = document.querySelector(sel);
    if (!el || seen.has(name)) continue;
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    const hidden = style && (style.display === 'none' || style.visibility === 'hidden');
    if (!hidden) {
      el.style.viewTransitionName = name;
      seen.add(name);
    } else {
      el.style.viewTransitionName = 'none';
    }
  }
}

export function clearAllVtNames() {
  if (typeof document === 'undefined') return;
  for (const [sel] of VT_ANCHOR_SELECTORS) {
    const el = document.querySelector(sel);
    if (el) el.style.viewTransitionName = '';
  }
}

export function createMotionState() {
  return {
    activeFace: 'studio',
    parkedFace: 'studio',
    autoDriveMorph: true,
    highSpeedSec: 0,
    stoppedSec: 0,
    autoMorphedToGlance: false,
    reducedMotion: typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  };
}

let activeVtHandle = null;
let fallbackMorphTimer = null;

export function updateFacePillGlider(face) {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('facePillBar');
  const glider = document.getElementById('facePillGlider');
  if (!bar || !glider) return;
  const btn = bar.querySelector(`.face-pill-btn[data-face="${face}"]`);
  if (!btn) return;
  const x = btn.offsetLeft;
  const w = btn.offsetWidth;
  if (w <= 0) return;
  glider.style.width = `${w}px`;
  glider.style.transform = `translate3d(${x}px, 0, 0)`;
  glider.classList.add('ready');
}

export function switchCockpitFace(mState, nextFace, applyDomFn = () => {}) {
  if (!FACES.includes(nextFace) || mState.activeFace === nextFace) return mState.activeFace;
  const prevIdx = FACES.indexOf(mState.activeFace);
  const nextIdx = FACES.indexOf(nextFace);
  const dirClass = `morph-to-${nextFace}`;
  const slideDirClass = nextIdx >= prevIdx ? 'morph-dir-forward' : 'morph-dir-backward';

  const triggerCardSettle = () => {
    if (typeof document === 'undefined' || mState.reducedMotion) return;
    document.body.classList.remove('face-morphing', 'morph-dir-forward', 'morph-dir-backward');
    void document.body.offsetWidth;
    document.body.classList.add('face-morphing', slideDirClass);
    clearTimeout(fallbackMorphTimer);
    fallbackMorphTimer = setTimeout(() => {
      document.body.classList.remove('face-morphing', 'morph-dir-forward', 'morph-dir-backward');
    }, 420);
  };

  const finish = () => {
    mState.activeFace = nextFace;
    if (!mState.autoMorphedToGlance) mState.parkedFace = nextFace;
    applyDomFn(nextFace);
    updateFacePillGlider(nextFace);
  };

  if (typeof document !== 'undefined' && typeof document.startViewTransition === 'function' && !mState.reducedMotion) {
    try {
      if (activeVtHandle && typeof activeVtHandle.skipTransition === 'function') {
        activeVtHandle.skipTransition();
      }
      document.documentElement.classList.remove('morph-dir-forward', 'morph-dir-backward');
      document.documentElement.classList.add(dirClass, slideDirClass);
      assignActiveVtNames();
      const vt = document.startViewTransition(() => {
        finish();
        assignActiveVtNames();
      });
      activeVtHandle = vt;
      vt.finished.finally(() => {
        if (activeVtHandle === vt) activeVtHandle = null;
        clearAllVtNames();
        document.documentElement.classList.remove(dirClass, slideDirClass);
      });
    } catch (e) {
      clearAllVtNames();
      document.documentElement.classList.remove(dirClass, slideDirClass);
      finish();
      triggerCardSettle();
    }
  } else {
    finish();
    triggerCardSettle();
  }
  return nextFace;
}

// Auto-Drive Morph: engages GLANCE when speed > 10 mph for 4 consecutive seconds;
// restores parked face after 10 consecutive seconds at 0 mph / Park.
export function tickAutoDriveMorph(mState, { speedMph = 0, dtSec = 1.0, isParked = false }, applyDomFn = () => {}) {
  if (!mState.autoDriveMorph) return mState.activeFace;
  const dt = Math.max(0.05, Math.min(5.0, dtSec));

  if (speedMph > 10) {
    mState.highSpeedSec += dt;
    mState.stoppedSec = 0;
    if (mState.highSpeedSec >= 4.0 && mState.activeFace !== 'glance') {
      mState.parkedFace = mState.activeFace;
      mState.autoMorphedToGlance = true;
      switchCockpitFace(mState, 'glance', applyDomFn);
    }
  } else if (speedMph <= 0.5 || isParked) {
    mState.stoppedSec += dt;
    mState.highSpeedSec = 0;
    if (mState.autoMorphedToGlance && mState.stoppedSec >= 10.0) {
      mState.autoMorphedToGlance = false;
      switchCockpitFace(mState, mState.parkedFace || 'studio', applyDomFn);
    }
  } else {
    mState.highSpeedSec = 0;
    mState.stoppedSec = 0;
  }
  return mState.activeFace;
}
