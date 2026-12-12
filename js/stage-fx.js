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
    themeIdleColor: '#10e8b8',
    holidayPreset: 'none',
    holidayColor: '#e0f2fe',
    reducedMotion: false,
    particles: Array.from({ length: 18 }, (_, i) => ({
      t: (i / 18) % 1,
      lane: i % 3,
      speed: 0.24 + (i % 5) * 0.055
    })),
    ambientMotes: Array.from({ length: 14 }, (_, i) => ({
      x: ((i * 37) % 100) / 100,
      y: ((i * 53) % 100) / 100,
      phase: (i * 0.9) % (Math.PI * 2),
      speed: 0.07 + (i % 4) * 0.025,
      r: 1.3 + (i % 3) * 0.55
    }))
  };
}

export function setStageHolidayAmbience(ctrl, { preset = 'none', particleColor = '#e0f2fe', themeIdleColor = '#10e8b8', reducedMotion = false } = {}) {
  if (!ctrl) return;
  ctrl.reducedMotion = Boolean(reducedMotion);
  ctrl.holidayPreset = ctrl.reducedMotion ? 'none' : (preset || 'none');
  ctrl.holidayColor = particleColor || '#e0f2fe';
  ctrl.themeIdleColor = themeIdleColor || '#10e8b8';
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

export function drawStageParticlesFrame(ctrl, canvas, dtSec) {
  if (canvas.offsetParent === null) return;
  const ctx = ctrl._ctx || (ctrl._ctx = canvas.getContext('2d'));
  if (!ctx) return;
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(180, canvas.clientWidth || 300);
  const h = Math.max(90, canvas.clientHeight || 160);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const isRev = ctrl.mode === 'regen' || ctrl.mode === 'ac' || ctrl.mode === 'dcfc';
  const idleCol = ctrl.themeIdleColor || '#10e8b8';
  const color = ctrl.mode === 'dcfc' ? '#38bdf8' : (ctrl.mode === 'ac' ? '#24d2ff' : (ctrl.mode === 'regen' ? '#1fe886' : (ctrl.mode === 'discharge' ? '#ffb020' : idleCol)));
  const rateScale = ctrl.mode === 'idle' ? 0.25 : Math.min(2.2, 0.55 + Math.abs(ctrl.kw) / 28);
  const radius = ctrl.mode === 'dcfc' ? 2.4 : 1.9;
  const count = ctrl.mode === 'idle' ? 8 : 16;

  ctx.fillStyle = color;
  ctx.globalAlpha = ctrl.mode === 'idle' ? 0.38 : 0.72;
  ctx.beginPath();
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

    ctx.moveTo(px + radius, py);
    ctx.arc(px, py, radius, 0, Math.PI * 2);
  }
  ctx.fill();

  // Batched Holiday Pack Ambience Overlay (0 extra loops, 0 heap allocations, skipped under prefers-reduced-motion)
  const preset = ctrl.holidayPreset;
  if (preset && preset !== 'none' && !ctrl.reducedMotion) {
    const col = ctrl.holidayColor || '#e0f2fe';
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = preset === 'frost' ? 0.52 : 0.44;
    const motes = ctrl.ambientMotes;
    ctx.beginPath();
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.phase = (m.phase + dtSec * 1.35) % (Math.PI * 2);
      if (preset === 'frost') {
        m.y = (m.y + m.speed * dtSec) % 1;
        m.x = (m.x + Math.sin(m.phase) * 0.03 * dtSec + 1) % 1;
        const mx = m.x * w;
        const my = m.y * h;
        const arm = m.r * 1.9;
        // 6-point crystalline star flake
        ctx.moveTo(mx - arm, my);
        ctx.lineTo(mx + arm, my);
        ctx.moveTo(mx - arm * 0.5, my - arm * 0.866);
        ctx.lineTo(mx + arm * 0.5, my + arm * 0.866);
        ctx.moveTo(mx + arm * 0.5, my - arm * 0.866);
        ctx.lineTo(mx - arm * 0.5, my + arm * 0.866);
      } else if (preset === 'embers') {
        m.y = (m.y - m.speed * 1.15 * dtSec + 1) % 1;
        m.x = (m.x + Math.cos(m.phase) * 0.04 * dtSec + 1) % 1;
        const mx = m.x * w;
        const my = m.y * h;
        // Rising warm lantern spark with delicate trailing comet
        ctx.moveTo(mx, my - m.r);
        ctx.lineTo(mx, my + m.r * 3.1);
        ctx.moveTo(mx + m.r, my);
        ctx.arc(mx, my, m.r * 0.9, 0, Math.PI * 2);
      } else if (preset === 'petals') {
        m.y = (m.y + m.speed * 0.85 * dtSec) % 1;
        m.x = (m.x + m.speed * 0.65 * dtSec) % 1;
        const mx = m.x * w;
        const my = m.y * h;
        const rx = m.r * 1.9;
        const ry = Math.max(0.9, m.r * (0.65 + Math.abs(Math.sin(m.phase)) * 0.6));
        const tilt = m.phase * 0.5;
        if (typeof ctx.ellipse === 'function') {
          ctx.moveTo(mx + rx * Math.cos(tilt), my + rx * Math.sin(tilt));
          ctx.ellipse(mx, my, rx, ry, tilt, 0, Math.PI * 2);
        } else {
          ctx.moveTo(mx + m.r, my);
          ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        }
      } else if (preset === 'harvest') {
        m.y = (m.y + m.speed * 0.65 * dtSec) % 1;
        m.x = (m.x + Math.sin(m.phase) * 0.055 * dtSec + 1) % 1;
        const mx = m.x * w;
        const my = m.y * h;
        const d = m.r * 1.8;
        const c = Math.cos(m.phase);
        const s = Math.sin(m.phase);
        // Drifting rotated autumn leaf diamond
        ctx.moveTo(mx + d * c, my + d * s);
        ctx.lineTo(mx - d * 0.55 * s, my + d * 0.55 * c);
        ctx.lineTo(mx - d * c, my - d * s);
        ctx.lineTo(mx + d * 0.55 * s, my - d * 0.55 * c);
        ctx.closePath();
      } else {
        // solar shimmer glints
        m.x = (m.x + m.speed * 0.7 * dtSec) % 1;
        m.y = 0.16 + ((i % 5) * 0.13) + Math.sin(m.phase) * 0.018;
        const mx = m.x * w;
        const my = m.y * h;
        const len = m.r * (2.0 + Math.abs(Math.sin(m.phase)) * 1.4);
        ctx.moveTo(mx - len, my - len * 0.35);
        ctx.lineTo(mx + len, my + len * 0.35);
        ctx.moveTo(mx - len * 0.35, my + len);
        ctx.lineTo(mx + len * 0.35, my - len);
      }
    }
    if (preset === 'frost' || preset === 'solar') {
      ctx.stroke();
    } else if (preset === 'embers') {
      ctx.stroke();
      ctx.fill();
    } else {
      ctx.fill();
    }
  }

  ctx.restore();
}

export function startStageCanvasLoop(ctrl) {
  if (typeof requestAnimationFrame !== 'function' || !ctrl.canvas || ctrl.pausedHidden || ctrl.throttledCssOnly || ctrl.running) return;
  ctrl.running = true;
  ctrl.lastTs = performance.now();
  let lastDrawTs = ctrl.lastTs;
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
    // In idle mode draw at ~20 fps instead of 60 fps to slash WebView battery overhead while keeping active motion silky
    const minInterval = ctrl.mode === 'idle' ? 46 : 0;
    if ((now - lastDrawTs) >= minInterval) {
      const dtDraw = Math.min(0.08, Math.max(0.008, (now - lastDrawTs) / 1000));
      lastDrawTs = now;
      drawStageParticlesFrame(ctrl, ctrl.canvas, dtDraw);
    }
    ctrl.rafId = requestAnimationFrame(tick);
  };
  ctrl.rafId = requestAnimationFrame(tick);
}

export function attachStageCanvas(ctrl, canvasEl) {
  ctrl.canvas = canvasEl || null;
  if (ctrl.canvas) startStageCanvasLoop(ctrl);
}

// ---------- ULTRA-LIGHTWEIGHT SEASONAL LIVE WALLPAPER ENGINE ----------
// Pre-allocated Float32Array (18 elements × 8 floats = 576 bytes total RAM, 0 heap allocations/frame).
// Throttled to ~24 fps, DPR capped at 1.5, and completely stopped (0 rAF callbacks) when inactive, hidden, or reduced-motion.
export const SEASONAL_WALLPAPER_SLOTS = 18;
const WP_STRIDE = 8; // [x, y, vx, vy, phase, size, edgeBias, twitchPhase]

export function createSeasonalWallpaperEngine() {
  const buf = new Float32Array(SEASONAL_WALLPAPER_SLOTS * WP_STRIDE);
  for (let i = 0; i < SEASONAL_WALLPAPER_SLOTS; i++) {
    const o = i * WP_STRIDE;
    const isLeft = (i % 2) === 0;
    const isCornerBand = i < 14; // 78% hug left/right/top margins so center telemetry stays razor-sharp
    const edgeBand = isCornerBand
      ? (isLeft ? 0.02 + ((i * 19) % 15) / 100 : 0.83 + ((i * 23) % 15) / 100)
      : (0.20 + ((i * 31) % 60) / 100);
    buf[o] = edgeBand;
    buf[o + 1] = ((i * 37 + 11) % 100) / 100;
    buf[o + 2] = (isLeft ? 1 : -1) * (0.008 + (i % 4) * 0.004);
    buf[o + 3] = 0.024 + (i % 5) * 0.009;
    buf[o + 4] = (i * 1.13) % (Math.PI * 2);
    buf[o + 5] = 3.2 + (i % 4) * 1.35;
    buf[o + 6] = isLeft ? -1 : 1;
    buf[o + 7] = (i * 1.71) % (Math.PI * 2);
  }
  return {
    slots: SEASONAL_WALLPAPER_SLOTS,
    buf,
    timeSec: 0,
    preset: 'none',
    color: '#e0f2fe',
    reducedMotion: false,
    pausedHidden: false,
    running: false,
    rafId: null,
    lastDrawTs: 0,
    canvas: null,
    _ctx: null
  };
}

export function stepSeasonalWallpaper(engine, dtSec = 0.042) {
  if (!engine || !engine.buf || engine.preset === 'none' || engine.reducedMotion || engine.pausedHidden) {
    return engine;
  }
  const dt = Math.min(0.085, Math.max(0.008, Number(dtSec) || 0.042));
  engine.timeSec += dt;
  const t = engine.timeSec;
  const b = engine.buf;
  const preset = engine.preset;

  for (let i = 0; i < engine.slots; i++) {
    const o = i * WP_STRIDE;
    const phase = (b[o + 4] + dt * (1.05 + (i % 3) * 0.3)) % (Math.PI * 2);
    b[o + 4] = phase;
    // Organic breeze micro-twitch: calm drift punctuated by brief soft gusts
    const rawPulse = Math.sin(t * 0.95 + b[o + 7]);
    const twitch = rawPulse > 0.72 ? (rawPulse - 0.72) * 2.8 : 0;

    if (preset === 'frost') {
      b[o + 1] = (b[o + 1] + b[o + 3] * 0.92 * dt) % 1;
      b[o] = (b[o] + (Math.sin(phase) * 0.012 + twitch * 0.018 * b[o + 6]) * dt + 1) % 1;
    } else if (preset === 'harvest') {
      b[o + 1] = (b[o + 1] + b[o + 3] * 1.05 * dt) % 1;
      b[o] = (b[o] + (Math.sin(phase * 1.4) * 0.022 + twitch * 0.03 * b[o + 6]) * dt + 1) % 1;
    } else if (preset === 'petals') {
      b[o + 1] = (b[o + 1] + b[o + 3] * 0.85 * dt) % 1;
      b[o] = (b[o] + (0.016 + Math.sin(phase) * 0.014 + twitch * 0.024) * dt) % 1;
    } else if (preset === 'embers') {
      b[o + 1] = (b[o + 1] - b[o + 3] * 1.1 * dt + 1) % 1;
      b[o] = (b[o] + (Math.cos(phase) * 0.014 + twitch * 0.016 * b[o + 6]) * dt + 1) % 1;
    } else if (preset === 'solar') {
      // Slots 0..11 are subtle edge foliage fronds anchored along left/right/top margins that twitch in a soft breeze;
      // Slots 12..17 are slow warm sunbeam motes drifting gently
      if (i >= 12) {
        b[o] = (b[o] + (0.011 + Math.sin(phase) * 0.008) * dt) % 1;
        b[o + 1] = (b[o + 1] + Math.cos(phase * 0.7) * 0.006 * dt + 1) % 1;
      }
    }
  }
  return engine;
}

export function drawSeasonalWallpaperFrame(engine, canvas, dtSec = 0.042) {
  if (!engine || !canvas) return false;
  const ctx = engine._ctx || (engine._ctx = canvas.getContext('2d'));
  if (!ctx) return false;

  const dpr = Math.min(1.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(320, canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 390) || 390);
  const h = Math.max(480, canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 844) || 844);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const preset = engine.preset;
  if (!preset || preset === 'none' || engine.reducedMotion || engine.pausedHidden) {
    ctx.restore();
    return false;
  }

  stepSeasonalWallpaper(engine, dtSec);
  const b = engine.buf;
  const t = engine.timeSec;

  if (preset === 'frost') {
    ctx.strokeStyle = engine.color || '#e0f2fe';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.05;
    ctx.globalAlpha = 0.44;
    ctx.beginPath();
    for (let i = 0; i < engine.slots; i++) {
      const o = i * WP_STRIDE;
      const mx = b[o] * w;
      const my = b[o + 1] * h;
      const arm = b[o + 5] * 1.35;
      const rot = b[o + 4] * 0.35;
      for (let k = 0; k < 3; k++) {
        const a = rot + k * (Math.PI / 3);
        const dx = Math.cos(a) * arm;
        const dy = Math.sin(a) * arm;
        ctx.moveTo(mx - dx, my - dy);
        ctx.lineTo(mx + dx, my + dy);
      }
      // Delicate inner frost tick on primary axis for crisp crystalline silhouette
      const bx = Math.cos(rot) * arm * 0.58;
      const by = Math.sin(rot) * arm * 0.58;
      const px = -Math.sin(rot) * arm * 0.24;
      const py = Math.cos(rot) * arm * 0.24;
      ctx.moveTo(mx + bx - px, my + by - py);
      ctx.lineTo(mx + bx + px, my + by + py);
    }
    ctx.stroke();
  } else if (preset === 'harvest') {
    ctx.fillStyle = engine.color || '#fb923c';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 0.7;
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    for (let i = 0; i < engine.slots; i++) {
      const o = i * WP_STRIDE;
      const mx = b[o] * w;
      const my = b[o + 1] * h;
      const s = b[o + 5] * 1.55;
      const rot = b[o + 4];
      const flutter = 0.55 + Math.abs(Math.sin(rot * 1.3)) * 0.45;
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      // 3-lobe pointed autumn maple silhouette
      const tx = mx + c * s;
      const ty = my + sn * s;
      const lx = mx + (c * 0.12 - sn * 0.72 * flutter) * s;
      const ly = my + (sn * 0.12 + c * 0.72 * flutter) * s;
      const rx = mx + (c * 0.12 + sn * 0.72 * flutter) * s;
      const ry = my + (sn * 0.12 - c * 0.72 * flutter) * s;
      const bx = mx - c * s * 0.65;
      const by = my - sn * s * 0.65;
      ctx.moveTo(tx, ty);
      ctx.lineTo(lx, ly);
      ctx.lineTo(bx, by);
      ctx.lineTo(rx, ry);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
  } else if (preset === 'petals') {
    ctx.fillStyle = engine.color || '#fbcfe8';
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    for (let i = 0; i < engine.slots; i++) {
      const o = i * WP_STRIDE;
      const mx = b[o] * w;
      const my = b[o + 1] * h;
      const rx = b[o + 5] * 1.4;
      const ry = Math.max(1.2, b[o + 5] * (0.45 + Math.abs(Math.sin(b[o + 4])) * 0.45));
      const tilt = b[o + 4] * 0.65;
      if (typeof ctx.ellipse === 'function') {
        ctx.moveTo(mx + rx * Math.cos(tilt), my + rx * Math.sin(tilt));
        ctx.ellipse(mx, my, rx, ry, tilt, 0, Math.PI * 2);
      } else {
        ctx.moveTo(mx + rx * 0.6, my);
        ctx.arc(mx, my, rx * 0.6, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else if (preset === 'embers') {
    ctx.fillStyle = engine.color || '#fcd34d';
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.52)';
    ctx.lineWidth = 1.0;
    ctx.globalAlpha = 0.46;
    ctx.beginPath();
    for (let i = 0; i < engine.slots; i++) {
      const o = i * WP_STRIDE;
      const mx = b[o] * w;
      const my = b[o + 1] * h;
      const r = b[o + 5] * 0.42;
      ctx.moveTo(mx, my - r);
      ctx.lineTo(mx, my + r * 5.2);
      ctx.moveTo(mx + r, my);
      ctx.arc(mx, my, r, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.fill();
  } else if (preset === 'solar') {
    // Living summer greenery: subtle botanical leaf fronds anchored along outer borders that gently twitch in the breeze
    ctx.fillStyle = 'rgba(52, 211, 153, 0.24)';
    ctx.strokeStyle = 'rgba(134, 239, 172, 0.34)';
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const o = i * WP_STRIDE;
      const side = (i % 2 === 0) ? -1 : 1; // left vs right edge
      const anchorX = side < 0 ? -4 : w + 4;
      const anchorY = (0.06 + (i / 12) * 0.84) * h;
      const rawPulse = Math.sin(t * 0.85 + b[o + 7]);
      const breezeTwitch = Math.sin(t * 0.45 + b[o + 4]) * 0.09 + (rawPulse > 0.78 ? (rawPulse - 0.78) * 0.42 : 0);
      const baseAngle = side < 0 ? (0.35 + (i % 3) * 0.22) : (Math.PI - 0.35 - (i % 3) * 0.22);
      const ang = baseAngle + breezeTwitch * side;
      const len = 18 + (i % 4) * 7;
      const wid = len * 0.32;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const tipX = anchorX + c * len;
      const tipY = anchorY + sn * len;
      const ctrl1X = anchorX + c * len * 0.52 - sn * wid;
      const ctrl1Y = anchorY + sn * len * 0.52 + c * wid;
      const ctrl2X = anchorX + c * len * 0.52 + sn * wid;
      const ctrl2Y = anchorY + sn * len * 0.52 - c * wid;
      ctx.moveTo(anchorX, anchorY);
      ctx.quadraticCurveTo(ctrl1X, ctrl1Y, tipX, tipY);
      ctx.quadraticCurveTo(ctrl2X, ctrl2Y, anchorX, anchorY);
    }
    ctx.fill();
    ctx.stroke();

    // Warm dappled golden solstice sun motes drifting softly
    ctx.fillStyle = '#fde047';
    ctx.globalAlpha = 0.34;
    ctx.beginPath();
    for (let i = 12; i < engine.slots; i++) {
      const o = i * WP_STRIDE;
      const mx = b[o] * w;
      const my = b[o + 1] * h;
      const r = 1.6 + Math.abs(Math.sin(b[o + 4])) * 1.4;
      ctx.moveTo(mx + r, my);
      ctx.arc(mx, my, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  ctx.restore();
  return true;
}

export function stopSeasonalWallpaper(engine) {
  if (!engine) return;
  if (engine.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(engine.rafId);
  }
  engine.rafId = null;
  engine.running = false;
  if (engine.canvas && engine._ctx) {
    engine._ctx.clearRect(0, 0, engine.canvas.width, engine.canvas.height);
  }
}

export function syncSeasonalWallpaper(engine, { canvas = null, preset = 'none', color = '#e0f2fe', reducedMotion = false, hidden = false } = {}) {
  if (!engine) return;
  if (canvas) engine.canvas = canvas;
  const prevPreset = engine.preset;
  const prevColor = engine.color;
  engine.reducedMotion = Boolean(reducedMotion);
  engine.pausedHidden = Boolean(hidden);
  engine.preset = engine.reducedMotion ? 'none' : (preset || 'none');
  engine.color = color || '#e0f2fe';

  if (!engine.canvas || engine.preset === 'none' || engine.reducedMotion || engine.pausedHidden) {
    stopSeasonalWallpaper(engine);
    return;
  }

  if (engine.running) {
    if (prevPreset !== engine.preset || prevColor !== engine.color) {
      engine.lastDrawTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      drawSeasonalWallpaperFrame(engine, engine.canvas, 0.016);
    }
    return;
  }
  if (typeof requestAnimationFrame !== 'function') return;
  engine.running = true;
  engine.lastDrawTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  drawSeasonalWallpaperFrame(engine, engine.canvas, 0.042);

  const tick = (now) => {
    if (!engine.running || engine.pausedHidden || engine.reducedMotion || engine.preset === 'none' || !engine.canvas) {
      stopSeasonalWallpaper(engine);
      return;
    }
    // Hard cap at ~24 fps (42ms interval) to keep CPU & battery whisper-quiet
    if ((now - engine.lastDrawTs) >= 42) {
      const dtSec = Math.min(0.085, Math.max(0.016, (now - engine.lastDrawTs) / 1000));
      engine.lastDrawTs = now;
      drawSeasonalWallpaperFrame(engine, engine.canvas, dtSec);
    }
    engine.rafId = requestAnimationFrame(tick);
  };
  engine.rafId = requestAnimationFrame(tick);
}


