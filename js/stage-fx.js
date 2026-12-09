// LeafPulse v11.0-p5 — Live GPU Particle, Energy-Flow, Hill Pitch & Wheel Spin FX Engine
// Auto-pauses rAF on document.visibilitychange (hidden) and auto-throttles if frame time > 24 ms.

export function createStageFxController() {
  return {
    running: false,
    pausedHidden: false,
    throttledCssOnly: false,
    wheelAngleRad: 0,
    gradeDeg: 0,
    rafId: null,
    lastTs: 0
  };
}

export function computeWheelOmegaRadPerSec(speedKph = 0) {
  const speedMs = Math.max(0, Number(speedKph) || 0) / 3.6;
  return speedMs / 0.316; // Nissan Leaf ~0.316 m rolling radius
}

export function clampHillPitchDeg(gradePct = 0) {
  const deg = Math.atan((Number(gradePct) || 0) / 100.0) * (180 / Math.PI);
  return Math.max(-14, Math.min(14, Math.round(deg * 10) / 10));
}

export function handleStageVisibility(ctrl, hidden) {
  ctrl.pausedHidden = Boolean(hidden);
  if (ctrl.pausedHidden && ctrl.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(ctrl.rafId);
    ctrl.rafId = null;
    ctrl.running = false;
  }
  return ctrl.pausedHidden;
}

export function stepStageFx(ctrl, { speedKph = 0, gradePct = 0, frameMs = 16.6, dtSec = 0.016 }) {
  if (ctrl.pausedHidden) return ctrl;
  if (frameMs > 24.0) ctrl.throttledCssOnly = true;
  const omega = computeWheelOmegaRadPerSec(speedKph);
  ctrl.wheelAngleRad = (ctrl.wheelAngleRad + omega * dtSec) % (Math.PI * 2);
  ctrl.gradeDeg = clampHillPitchDeg(gradePct);
  return ctrl;
}
