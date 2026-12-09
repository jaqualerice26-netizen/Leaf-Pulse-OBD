// LeafPulse v11.0-p2 — 16-Unit Closed-Form Continuous-Time (CfC) Liquid Cell
// Exact dtSec-aware continuous-time update (clamp(dt, 0.05, 30.0)), < 3 KB Float32Array, zero NaN.

const UNITS = 16;
const IN_DIM = 8;

export function createCfcState() {
  // Physics-grounded time constants: 4 fast (1-3s), 6 medium (8-25s), 6 slow (45-180s)
  const tau = new Float32Array([
    1.0, 1.5, 2.2, 3.0,
    8.0, 12.0, 16.0, 20.0, 24.0, 30.0,
    45.0, 60.0, 90.0, 120.0, 150.0, 180.0
  ]);
  const wIn = new Float32Array(UNITS * IN_DIM);
  for (let u = 0; u < UNITS; u++) {
    for (let j = 0; j < IN_DIM; j++) {
      // Deterministic orthogonal-like initialization
      wIn[u * IN_DIM + j] = ((u + j) % 3 === 0 ? 0.25 : ((u + j) % 3 === 1 ? -0.18 : 0.08));
    }
  }
  return {
    h: new Float32Array(UNITS),
    tau,
    wIn
  };
}

export function stepCfcLiquid(st, features8, dtSecRaw = 1.0) {
  const dt = Math.max(0.05, Math.min(30.0, Number.isFinite(dtSecRaw) ? dtSecRaw : 1.0));
  const h = st.h;
  const tau = st.tau;
  const wIn = st.wIn;

  for (let u = 0; u < UNITS; u++) {
    let z = 0;
    const base = u * IN_DIM;
    for (let j = 0; j < IN_DIM; j++) {
      const x = Number.isFinite(features8[j]) ? features8[j] : 0;
      z += wIn[base + j] * x;
    }
    const target = Math.tanh(z);
    // Closed-form continuous-time liquid gate: sigmoid(-dt / tau_eff)
    const decay = Math.exp(-dt / Math.max(0.5, tau[u]));
    const next = h[u] * decay + target * (1.0 - decay);
    h[u] = Number.isFinite(next) ? next : 0;
  }
  return h;
}
