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

export function switchCockpitFace(mState, nextFace, applyDomFn = () => {}) {
  if (!FACES.includes(nextFace) || mState.activeFace === nextFace) return mState.activeFace;
  const dirClass = `morph-to-${nextFace}`;
  const finish = () => {
    mState.activeFace = nextFace;
    if (!mState.autoMorphedToGlance) mState.parkedFace = nextFace;
    applyDomFn(nextFace);
  };

  if (typeof document !== 'undefined' && typeof document.startViewTransition === 'function' && !mState.reducedMotion) {
    try {
      document.documentElement.classList.add(dirClass);
      assignActiveVtNames();
      const vt = document.startViewTransition(() => {
        finish();
        assignActiveVtNames();
      });
      vt.finished.finally(() => {
        clearAllVtNames();
        document.documentElement.classList.remove(dirClass);
      });
    } catch (e) {
      clearAllVtNames();
      document.documentElement.classList.remove(dirClass);
      finish();
    }
  } else {
    finish();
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
