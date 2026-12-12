// LeafPulse v10.2.0 — LeafMind Max Core: Base EV Physics + Online Residual Micro-MLP (14 -> 32 -> 16 -> 1)
// 1,025 Float32Array weights; zero-initialized output layer; tanh(out) * 0.35 clamp; Huber SGD & 45/55/65 mph simulator.

export const MLP_IN = 14;
export const MLP_H1 = 32;
export const MLP_H2 = 16;
export const MLP_WEIGHT_COUNT = MLP_IN * MLP_H1 + MLP_H1 + MLP_H1 * MLP_H2 + MLP_H2 + MLP_H2 + 1; // 1025

const W1_OFF = 0;
const B1_OFF = MLP_IN * MLP_H1; // 448
const W2_OFF = B1_OFF + MLP_H1; // 480
const B2_OFF = W2_OFF + MLP_H1 * MLP_H2; // 992
const W3_OFF = B2_OFF + MLP_H2; // 1008
const B3_OFF = W3_OFF + MLP_H2; // 1024

export function createPhysicsMlpWeights() {
  const w = new Float32Array(MLP_WEIGHT_COUNT);
  // Deterministic He-scaled hidden weights; output layer strictly 0.0 -> Trip 0 = 100% pure EV physics
  for (let i = 0; i < W3_OFF; i++) {
    w[i] = Math.sin((i + 1) * 12.9898) * 0.14;
  }
  return w;
}

export function buildMlpFeatures14({
  speedMph = 45,
  gradePct = 0,
  tempF = 65,
  hvacKw = 0,
  socPct = 70,
  r0Mohm = 85,
  regenRatio = 0.18,
  spreadMv = 18,
  tirePsi = 36,
  wetRoad = 0
} = {}) {
  const f = new Float32Array(MLP_IN);
  const vNorm = speedMph / 75;
  const tNorm = (tempF - 65) / 45;
  const gNorm = gradePct / 12;
  f[0] = vNorm;
  f[1] = gNorm;
  f[2] = tNorm;
  f[3] = hvacKw / 5;
  f[4] = socPct / 100;
  f[5] = r0Mohm / 200;
  f[6] = vNorm * vNorm;
  f[7] = Math.max(0, -tNorm); // cold-soak indicator
  f[8] = Math.max(0, gNorm);  // uphill indicator
  f[9] = regenRatio;
  f[10] = spreadMv / 120;
  f[11] = (38 - tirePsi) / 12;
  f[12] = wetRoad;
  f[13] = 1.0;
  return f;
}

export function computePhysicsBaselineWhPerMi({
  speedMph = 40,
  gradePct = 0,
  hvacKw = 0,
  tempF = 65,
  massKg = 1580,
  headwindMph = 0,
  wetRoad = 0,
  tirePsi = 36
} = {}) {
  const v = Math.max(5, speedMph) * 0.44704; // m/s ground speed
  const vAir = Math.max(0, v + (Number(headwindMph) || 0) * 0.44704); // true airspeed (headwind positive)
  const rho = 1.225 * (288.15 / Math.max(230, ((tempF - 32) * 5 / 9) + 273.15));
  const cdA = 0.65; // Nissan Leaf Cd ~0.285 * A 2.27 m^2
  const wetMult = 1.0 + 0.14 * Math.max(0, Math.min(1.5, Number(wetRoad) || 0));
  const psiVal = Number.isFinite(Number(tirePsi)) ? Number(tirePsi) : 36;
  const psiMult = psiVal < 35 ? (1.0 + Math.min(0.25, (35 - psiVal) * 0.012)) : 1.0;
  const crr = 0.0085 * (tempF < 35 ? 1.12 : 1.0) * wetMult * psiMult;
  const g = 9.81;
  const sinTheta = Math.max(-0.25, Math.min(0.25, gradePct / 100.0));

  const pAeroW = 0.5 * rho * cdA * vAir * vAir * v;
  const pRollW = crr * massKg * g * v;
  const pGradeW = massKg * g * sinTheta * v;
  const regenEff = tempF < 38 ? 0.44 : 0.62;
  const netTractionW = pGradeW >= 0
    ? (pAeroW + pRollW + pGradeW) / 0.89
    : (pAeroW + pRollW) / 0.89 + pGradeW * regenEff;

  const totalW = Math.max(180, netTractionW + Math.max(0, hvacKw) * 1000 + 220);
  const whPerMi = totalW / Math.max(5, speedMph);
  return Math.max(100, Math.min(750, whPerMi));
}

const INF_H1 = new Float32Array(MLP_H1);
const INF_H2 = new Float32Array(MLP_H2);

function forwardInternal(weights, features14) {
  const z1 = new Float32Array(MLP_H1);
  const h1 = new Float32Array(MLP_H1);
  let off = W1_OFF;
  for (let j = 0; j < MLP_H1; j++) {
    let sum = 0;
    for (let i = 0; i < MLP_IN; i++) sum += (features14[i] || 0) * weights[off++];
    const v = sum + weights[B1_OFF + j];
    z1[j] = v;
    h1[j] = v > 0 ? v : 0.01 * v;
  }

  const z2 = new Float32Array(MLP_H2);
  const h2 = new Float32Array(MLP_H2);
  off = W2_OFF;
  for (let k = 0; k < MLP_H2; k++) {
    let sum = 0;
    for (let j = 0; j < MLP_H1; j++) sum += h1[j] * weights[off++];
    const v = sum + weights[B2_OFF + k];
    z2[k] = v;
    h2[k] = v > 0 ? v : 0.01 * v;
  }

  let rawOut = weights[B3_OFF] || 0;
  for (let k = 0; k < MLP_H2; k++) rawOut += h2[k] * weights[W3_OFF + k];
  const th = Math.tanh(Number.isFinite(rawOut) ? rawOut : 0);
  const residual = Math.max(-0.35, Math.min(0.35, th * 0.35));
  return { z1, h1, z2, h2, th, residual };
}

export function forwardPhysicsMlp(weights, features14) {
  let off = W1_OFF;
  for (let j = 0; j < MLP_H1; j++) {
    let sum = weights[B1_OFF + j];
    for (let i = 0; i < MLP_IN; i++) sum += (features14[i] || 0) * weights[off++];
    INF_H1[j] = sum > 0 ? sum : 0.01 * sum;
  }

  off = W2_OFF;
  for (let k = 0; k < MLP_H2; k++) {
    let sum = weights[B2_OFF + k];
    for (let j = 0; j < MLP_H1; j++) sum += INF_H1[j] * weights[off++];
    INF_H2[k] = sum > 0 ? sum : 0.01 * sum;
  }

  let rawOut = weights[B3_OFF] || 0;
  for (let k = 0; k < MLP_H2; k++) rawOut += INF_H2[k] * weights[W3_OFF + k];
  const th = Math.tanh(Number.isFinite(rawOut) ? rawOut : 0);
  return Math.max(-0.35, Math.min(0.35, th * 0.35));
}

export function predictPhysicsGuidedWhPerMi(weights, physInputs, features14 = null) {
  const baseWh = computePhysicsBaselineWhPerMi(physInputs);
  const f14 = features14 || buildMlpFeatures14(physInputs);
  const residual = weights ? forwardPhysicsMlp(weights, f14) : 0;
  const predWh = Math.round(baseWh * (1.0 + residual));
  return {
    baseWhPerMi: Math.round(baseWh),
    residual: Math.round(residual * 1000) / 1000,
    predWhPerMi: predWh,
    predMiPerKwh: Math.round((1000 / Math.max(100, predWh)) * 100) / 100
  };
}

// Huber-loss online SGD on trips >= 1.0 mi and >= 0.25 kWh (mutates weights in place & returns diagnostics)
export function trainPhysicsMlpHuber(
  weights,
  physInputs,
  actualWhPerMi,
  { features14 = null, miles = 5.0, kwh = 1.0, lr = 0.08, delta = 0.12, steps = 2 } = {}
) {
  if (miles < 1.0 || Math.abs(kwh) < 0.25 || !Number.isFinite(actualWhPerMi) || actualWhPerMi <= 50) {
    return { updated: false, reason: 'trip_below_threshold' };
  }

  const baseWh = computePhysicsBaselineWhPerMi(physInputs);
  const targetResidual = Math.max(-0.35, Math.min(0.35, (actualWhPerMi / baseWh) - 1.0));
  const f14 = features14 || buildMlpFeatures14(physInputs);
  const beforePredWh = baseWh * (1.0 + forwardPhysicsMlp(weights, f14));

  for (let s = 0; s < steps; s++) {
    const { z1, h1, z2, h2, th, residual } = forwardInternal(weights, f14);
    const err = residual - targetResidual;
    const dHuber = Math.abs(err) <= delta ? err : delta * Math.sign(err);
    // d(0.35 * tanh(rawOut)) / d(rawOut) = 0.35 * (1 - th^2)
    // Scale output gradient by 1 / 0.35 so effective learning rate matches linear scale smoothly
    const dRawOut = dHuber * Math.max(0.08, 1.0 - th * th);

    const dH2 = new Float32Array(MLP_H2);
    for (let k = 0; k < MLP_H2; k++) {
      dH2[k] = dRawOut * weights[W3_OFF + k] * (z2[k] > 0 ? 1.0 : 0.01);
      weights[W3_OFF + k] -= lr * dRawOut * h2[k];
    }
    weights[B3_OFF] -= lr * dRawOut;

    const dH1 = new Float32Array(MLP_H1);
    let off2 = W2_OFF;
    for (let k = 0; k < MLP_H2; k++) {
      const gk = dH2[k];
      for (let j = 0; j < MLP_H1; j++) {
        dH1[j] += gk * weights[off2];
        weights[off2] -= lr * 0.5 * gk * h1[j];
        off2++;
      }
      weights[B2_OFF + k] -= lr * 0.5 * gk;
    }

    let off1 = W1_OFF;
    for (let j = 0; j < MLP_H1; j++) {
      const gj = dH1[j] * (z1[j] > 0 ? 1.0 : 0.01);
      for (let i = 0; i < MLP_IN; i++) {
        weights[off1] -= lr * 0.25 * gj * (f14[i] || 0);
        off1++;
      }
      weights[B1_OFF + j] -= lr * 0.25 * gj;
    }
  }

  const afterRes = forwardPhysicsMlp(weights, f14);
  const afterPredWh = baseWh * (1.0 + afterRes);
  return {
    updated: true,
    baseWhPerMi: Math.round(baseWh),
    beforeErrorWh: Math.round(Math.abs(beforePredWh - actualWhPerMi) * 10) / 10,
    afterErrorWh: Math.round(Math.abs(afterPredWh - actualWhPerMi) * 10) / 10,
    residual: Math.round(afterRes * 1000) / 1000
  };
}

// Auto-simulates 45 / 55 / 65 mph arrival SOC and Turtle buffer for trip & range queries
export function simulateSpeedStepTable({
  distanceMi = 25,
  remainKwh = 14.0,
  healthCapKwh = 20.0,
  reserveKwh = 1.3,
  socPct = 70,
  gradePct = 0,
  elevationGainFt = 0,
  hvacKw = 0.4,
  tempF = 65,
  headwindMph = 0,
  wetRoad = 0,
  tirePsi = 36,
  spreadMv = 15,
  r0Mohm = 85,
  weights = null
} = {}) {
  const cap = Math.max(4.0, Number(healthCapKwh) || 20.0);
  const rem = Number.isFinite(remainKwh) ? remainKwh : cap * (socPct / 100);
  const dist = Math.max(1, Number(distanceMi) || 25);
  const elevGradePct = Number.isFinite(Number(elevationGainFt)) && Number(elevationGainFt) !== 0
    ? (Number(elevationGainFt) / (dist * 5280)) * 100
    : 0;
  const effectiveGradePct = Math.max(-15, Math.min(15, (Number(gradePct) || 0) + elevGradePct));
  // High cell voltage spread reduces usable bottom energy before weakest cell hits 3.05 V Turtle floor
  const sagPenaltyKwh = Number(spreadMv) >= 65
    ? Math.round(Math.min(1.8, ((Number(spreadMv) - 55) / 100) * 1.1) * 100) / 100
    : 0;
  const effectiveReserveKwh = Math.round((Number(reserveKwh || 1.3) + sagPenaltyKwh) * 100) / 100;

  return [45, 55, 65].map((mph) => {
    const physIn = {
      speedMph: mph,
      gradePct: effectiveGradePct,
      hvacKw,
      tempF,
      headwindMph,
      wetRoad,
      tirePsi
    };
    const f14 = buildMlpFeatures14({
      speedMph: mph,
      gradePct: effectiveGradePct,
      tempF,
      hvacKw,
      socPct,
      r0Mohm,
      spreadMv,
      tirePsi,
      wetRoad
    });
    const pred = predictPhysicsGuidedWhPerMi(weights, physIn, f14);
    const tripKwh = Math.round(((pred.predWhPerMi * dist) / 1000) * 100) / 100;
    const endKwh = rem - tripKwh;
    const arrivalSocPct = Math.max(-25, Math.min(100, Math.round((endKwh / cap) * 100)));
    const turtleBufferKwh = Math.round((endKwh - effectiveReserveKwh) * 100) / 100;
    return {
      speedMph: mph,
      whPerMi: pred.predWhPerMi,
      miPerKwh: pred.predMiPerKwh,
      tripKwh,
      arrivalSocPct,
      turtleBufferKwh,
      effectiveReserveKwh,
      reachable: turtleBufferKwh >= 0
    };
  });
}
