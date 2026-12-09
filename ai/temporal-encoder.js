// LeafPulse v11.0-p2 — 60-Second Temporal Encoder + 2-RC Thevenin Online RLS Estimator
// Separates instantaneous ohmic drop R0_mohm from slow polarization (tau ~ 15s, 90s) to estimate live vOcvEst.

export function createTemporalState() {
  return {
    ring: [],
    maxLen: 60,
    r0Ohm: 0.085,       // ~85 mOhm nominal pack R0
    r1Ohm: 0.025,
    r2Ohm: 0.015,
    vPol1: 0,           // fast RC polarization (tau1 = 15s)
    vPol2: 0,           // slow RC polarization (tau2 = 90s)
    vOcvEst: 360.0,
    rlsP: 0.05,         // scalar RLS covariance for R0
    lastVolts: null,
    lastAmps: null,
    lastTs: 0
  };
}

export function updateTemporalAndEcm(st, { volts, amps, speedKph = 0, avgF = 65, relElevFt = 0, spread = 15 }, now = Date.now()) {
  const dtSec = st.lastTs > 0 ? Math.max(0.05, Math.min(30.0, (now - st.lastTs) / 1000)) : 1.0;
  const v = Number.isFinite(volts) ? volts : st.vOcvEst;
  const i = Number.isFinite(amps) ? amps : 0;

  // Update 2-RC polarization voltages with exact exponential decay (NaN-proof across irregular gaps)
  const a1 = Math.exp(-dtSec / 15.0);
  const a2 = Math.exp(-dtSec / 90.0);
  st.vPol1 = st.vPol1 * a1 + (1 - a1) * (i * st.r1Ohm);
  st.vPol2 = st.vPol2 * a2 + (1 - a2) * (i * st.r2Ohm);

  // Online RLS update for R0 when current changes noticeably (|dI| >= 5 A)
  if (st.lastVolts !== null && st.lastAmps !== null) {
    const dI = i - st.lastAmps;
    const dV = st.lastVolts - v; // positive dI (more discharge) causes positive dV drop
    if (Math.abs(dI) >= 5.0 && Math.abs(dI) < 400 && dtSec <= 5.0) {
      const lam = 0.985;
      const err = dV - st.r0Ohm * dI;
      const denom = lam + st.rlsP * dI * dI;
      const k = (st.rlsP * dI) / denom;
      st.r0Ohm = Math.max(0.02, Math.min(0.45, st.r0Ohm + k * err));
      st.rlsP = Math.max(1e-5, Math.min(1.0, (st.rlsP - k * dI * st.rlsP) / lam));
    }
  }

  // Live resting OCV estimate while moving
  const rawOcv = v + i * st.r0Ohm + st.vPol1 + st.vPol2;
  if (Number.isFinite(rawOcv) && rawOcv > 240 && rawOcv < 430) {
    st.vOcvEst = st.lastTs > 0 ? (st.vOcvEst * 0.85 + rawOcv * 0.15) : rawOcv;
  }

  st.lastVolts = v;
  st.lastAmps = i;
  st.lastTs = now;

  // Push into 60-sample ring buffer
  const kw = (v * i) / 1000.0;
  st.ring.push({ t: now, kw, v, i, speedKph, avgF, relElevFt, spread });
  if (st.ring.length > st.maxLen) st.ring.shift();

  // Compute rolling summaries
  let sumKw = 0, sumSpd = 0;
  for (const r of st.ring) { sumKw += r.kw; sumSpd += r.speedKph; }
  const n = st.ring.length || 1;
  const avgKw = sumKw / n;
  const avgMph = (sumSpd / n) * 0.621371;
  const rollingWhPerMi = avgMph > 3 ? Math.max(80, Math.min(800, (avgKw * 1000) / avgMph)) : 260;

  const first = st.ring[0];
  const last = st.ring[st.ring.length - 1];
  const spanMin = Math.max(0.05, (last.t - first.t) / 60000);
  const elevRateFtPerMin = (last.relElevFt - first.relElevFt) / spanMin;
  const thermalSlopeFPerMin = (last.avgF - first.avgF) / spanMin;

  return {
    r0Mohm: Math.round(st.r0Ohm * 1000 * 10) / 10,
    vOcvEst: Math.round(st.vOcvEst * 10) / 10,
    vPolTotal: Math.round((st.vPol1 + st.vPol2) * 100) / 100,
    rollingWhPerMi: Math.round(rollingWhPerMi),
    elevRateFtPerMin: Math.round(elevRateFtPerMin * 10) / 10,
    thermalSlopeFPerMin: Math.round(thermalSlopeFPerMin * 100) / 100,
    dtSec
  };
}
