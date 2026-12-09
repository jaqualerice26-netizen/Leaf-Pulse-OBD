// LeafPulse v11.0-p2 — Head 1: Physics-Guided Residual Micro-MLP (14 -> 32 -> 16 -> 1)
// 1,025 Float32Array weights; zero-initialized output layer so Trip 0 = 100% pure EV physics.

export const MLP_IN = 14;
export const MLP_H1 = 32;
export const MLP_H2 = 16;
export const MLP_WEIGHT_COUNT = MLP_IN * MLP_H1 + MLP_H1 + MLP_H1 * MLP_H2 + MLP_H2 + MLP_H2 + 1; // 1025

export function createPhysicsMlpWeights() {
  const w = new Float32Array(MLP_WEIGHT_COUNT);
  // Deterministic small He-like init for hidden layers; output layer strictly 0.0
  const outStart = MLP_IN * MLP_H1 + MLP_H1 + MLP_H1 * MLP_H2 + MLP_H2;
  for (let i = 0; i < outStart; i++) {
    w[i] = Math.sin(i * 12.9898) * 0.08;
  }
  // Output weights & bias remain 0 -> residual === 0 on Trip 0
  return w;
}

export function computePhysicsBaselineWhPerMi({ speedMph = 40, gradePct = 0, hvacKw = 0, tempF = 65, massKg = 1580 }) {
  const v = Math.max(5, speedMph) * 0.44704; // m/s
  const rho = 1.225 * (288.15 / Math.max(230, ((tempF - 32) * 5 / 9) + 273.15));
  const cdA = 0.65; // Nissan Leaf Cd ~0.285 * A 2.27 m^2
  const crr = 0.0085 * (tempF < 35 ? 1.12 : 1.0);
  const g = 9.81;
  const sinTheta = Math.max(-0.25, Math.min(0.25, gradePct / 100.0));

  const pAeroW = 0.5 * rho * cdA * v * v * v;
  const pRollW = crr * massKg * g * v;
  const pGradeW = massKg * g * sinTheta * v;
  const netTractionW = pGradeW >= 0
    ? (pAeroW + pRollW + pGradeW) / 0.89
    : (pAeroW + pRollW) / 0.89 + pGradeW * 0.62; // 62% downhill regen recovery

  const totalW = Math.max(180, netTractionW + Math.max(0, hvacKw) * 1000 + 220);
  const whPerMi = totalW / Math.max(5, speedMph);
  return Math.max(100, Math.min(750, whPerMi));
}

export function forwardPhysicsMlp(weights, features14) {
  let off = 0;
  const h1 = new Float32Array(MLP_H1);
  for (let j = 0; j < MLP_H1; j++) {
    let sum = 0;
    for (let i = 0; i < MLP_IN; i++) {
      sum += (features14[i] || 0) * weights[off++];
    }
    h1[j] = sum;
  }
  for (let j = 0; j < MLP_H1; j++) {
    const v = h1[j] + weights[off++];
    h1[j] = v > 0 ? v : 0.01 * v; // LeakyReLU
  }

  const h2 = new Float32Array(MLP_H2);
  for (let k = 0; k < MLP_H2; k++) {
    let sum = 0;
    for (let j = 0; j < MLP_H1; j++) {
      sum += h1[j] * weights[off++];
    }
    h2[k] = sum;
  }
  for (let k = 0; k < MLP_H2; k++) {
    const v = h2[k] + weights[off++];
    h2[k] = v > 0 ? v : 0.01 * v;
  }

  let out = 0;
  for (let k = 0; k < MLP_H2; k++) out += h2[k] * weights[off++];
  out += weights[off];
  return Math.max(-0.35, Math.min(0.35, Number.isFinite(out) ? out : 0));
}

export function predictPhysicsGuidedWhPerMi(weights, physInputs, features14) {
  const baseWh = computePhysicsBaselineWhPerMi(physInputs);
  const residual = forwardPhysicsMlp(weights, features14);
  const predWh = Math.round(baseWh * (1.0 + residual));
  return {
    baseWhPerMi: Math.round(baseWh),
    residual: Math.round(residual * 1000) / 1000,
    predWhPerMi: predWh,
    predMiPerKwh: Math.round((1000 / Math.max(100, predWh)) * 100) / 100
  };
}
