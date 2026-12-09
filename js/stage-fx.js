// LeafPulse v11.0 — Live GPU Particle, Energy-Flow, Hill Pitch & Wheel Spin FX Engine
// Auto-pauses rAF on document.visibilitychange (hidden) and auto-throttles if frame time > 24 ms.

export function createStageFxController() {
  return {
    running: false,
    pausedHidden: false,
    throttledCssOnly: false,
    wheelAngleRad: 0,
    gradeDeg: 0,
    rafId: null,
    lastTs: 0,
    slowFrameStreak: 0,
    mode: 'idle',
    kw: 0,
    canvas: null,
    particles: Array.from({ length: 18 }, (_, i) => ({
      t: (i / 18) % 1,
      lane: i % 3,
      speed: 0.24 + (i % 5) * 0.055
    }))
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
  } else if (!ctrl.pausedHidden && ctrl.canvas && !ctrl.throttledCssOnly && !ctrl.running) {
    startStageCanvasLoop(ctrl);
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

export function updateStageParticleMode(ctrl, { isCharging = false, isDcfc = false, isRegen = false, kw = 0 } = {}) {
  ctrl.kw = Number(kw) || 0;
  if (isDcfc) ctrl.mode = 'dcfc';
  else if (isCharging) ctrl.mode = 'ac';
  else if (isRegen) ctrl.mode = 'regen';
  else if (Math.abs(ctrl.kw) >= 1.2) ctrl.mode = 'discharge';
  else ctrl.mode = 'idle';
  return ctrl.mode;
}

function drawStageParticlesFrame(ctrl, canvas, dtSec) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(180, canvas.clientWidth || 300);
  const h = Math.max(90, canvas.clientHeight || 160);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const isRev = ctrl.mode === 'regen' || ctrl.mode === 'ac' || ctrl.mode === 'dcfc';
  const color = ctrl.mode === 'dcfc' ? '#38bdf8' : (ctrl.mode === 'ac' ? '#24d2ff' : (ctrl.mode === 'regen' ? '#1fe886' : (ctrl.mode === 'discharge' ? '#ffb020' : '#10e8b8')));
  const rateScale = ctrl.mode === 'idle' ? 0.25 : Math.min(2.2, 0.55 + Math.abs(ctrl.kw) / 28);

  const count = ctrl.mode === 'idle' ? 8 : 16;
  for (let i = 0; i < count; i++) {
    const p = ctrl.particles[i];
    p.t = (p.t + (isRev ? -1 : 1) * p.speed * rateScale * dtSec + 1) % 1;
    const t = p.t;
    const yOff = (p.lane - 1) * 14;
    // Quadratic Bezier along floor pack centerline -> front inverter
    const x0 = w * 0.22, y0 = h * 0.72 + yOff * 0.4;
    const cx = w * 0.50, cy = h * 0.58 + yOff;
    const x1 = w * 0.78, y1 = h * 0.52 + yOff * 0.35;
    const inv = 1 - t;
    const px = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const py = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;

    ctx.beginPath();
    ctx.arc(px, py, ctrl.mode === 'dcfc' ? 2.4 : 1.9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = ctrl.mode === 'idle' ? 0.35 : 0.72;
    ctx.fill();
  }
  ctx.restore();
}

export function startStageCanvasLoop(ctrl) {
  if (typeof requestAnimationFrame !== 'function' || !ctrl.canvas || ctrl.pausedHidden || ctrl.throttledCssOnly || ctrl.running) return;
  ctrl.running = true;
  ctrl.lastTs = performance.now();
  const tick = (now) => {
    if (ctrl.pausedHidden || ctrl.throttledCssOnly || !ctrl.canvas) {
      ctrl.running = false;
      ctrl.rafId = null;
      return;
    }
    const frameMs = Math.max(1, now - (ctrl.lastTs || now));
    ctrl.lastTs = now;
    if (frameMs > 24.0) {
      ctrl.slowFrameStreak += 1;
      if (ctrl.slowFrameStreak >= 6) {
        ctrl.throttledCssOnly = true;
        ctrl.running = false;
        ctrl.rafId = null;
        return;
      }
    } else {
      ctrl.slowFrameStreak = 0;
    }
    drawStageParticlesFrame(ctrl, ctrl.canvas, Math.min(0.05, frameMs / 1000));
    ctrl.rafId = requestAnimationFrame(tick);
  };
  ctrl.rafId = requestAnimationFrame(tick);
}

export function attachStageCanvas(ctrl, canvasEl) {
  ctrl.canvas = canvasEl || null;
  if (ctrl.canvas) startStageCanvasLoop(ctrl);
}

