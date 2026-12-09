// LeafPulse v11.0-p5 — Native CSS View Transitions Face Morphing & Auto-Drive Morph Engine
// Manages 4 OLED-native watch faces (glance | studio | pro | lab) with unique view-transition-name anchors.

export const FACES = ['glance', 'studio', 'pro', 'lab'];
export const VT_ANCHORS = [
  'vt-hero-primary', 'vt-hero-unit', 'vt-kwh', 'vt-power-bar',
  'vt-spread', 'vt-soh', 'vt-v12', 'vt-cells-chart',
  'vt-horizon-bar', 'vt-ready-pill', 'vt-arrival-chip', 'vt-vehicle-stage'
];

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
    document.documentElement.classList.add(dirClass);
    const vt = document.startViewTransition(() => finish());
    vt.finished.finally(() => document.documentElement.classList.remove(dirClass));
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
