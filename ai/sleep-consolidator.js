// LeafPulse v11.0-p3 — Zero-Drain Charge-Gated Sleep Consolidation
// EWC (Elastic Weight Consolidation, lambda_ewc = 0.4) + 20% Holdout Verification Gate (Monotonic Safety).

import { MLP_IN, MLP_H1, MLP_H2, forwardPhysicsMlp } from './physics-net.js';

export function computeHoldoutMae(weights, holdoutSet) {
  if (!holdoutSet || !holdoutSet.length) return 0;
  let sumErr = 0;
  for (const s of holdoutSet) {
    const pred = forwardPhysicsMlp(weights, s.features14);
    sumErr += Math.abs(pred - s.targetResidual);
  }
  return sumErr / holdoutSet.length;
}

// Compute diagonal Fisher importance on the anchor weights over cross-season reservoir samples
export function computeEwcFisher(anchorWeights, reservoir) {
  const fisher = new Float32Array(anchorWeights.length);
  if (!reservoir || !reservoir.length) return fisher;
  const outBiasIdx = anchorWeights.length - 1;
  const outWStart = outBiasIdx - MLP_H2;
  for (const s of reservoir) {
    const pred = forwardPhysicsMlp(anchorWeights, s.features14);
    const err = pred - s.targetResidual;
    const g2 = err * err;
    for (let i = outWStart; i <= outBiasIdx; i++) {
      fisher[i] += g2 / reservoir.length;
    }
  }
  return fisher;
}

// Huber-loss SGD on the output layer with EWC Fisher penalty + 20% Holdout Verification Gate
export function runSleepConsolidation({
  activeWeights,
  anchorWeights,
  fisherDiag,
  newClips = [],
  reservoir = [],
  holdoutSet = [],
  isCharging = true,
  thermalOk = true,
  lambdaEwc = 0.4,
  lr = 0.04,
  epochs = 8
}) {
  // Thermal & Unplug Guard: never mutate weights unless charging & cool
  if (!isCharging || !thermalOk) {
    return { promoted: false, reason: !isCharging ? 'unplugged' : 'thermal_limit', weights: activeWeights };
  }
  if (!newClips.length) {
    return { promoted: false, reason: 'empty_backlog', weights: activeWeights };
  }

  const activeMae = computeHoldoutMae(activeWeights, holdoutSet);
  const candidate = new Float32Array(activeWeights);
  const outBiasIdx = candidate.length - 1;
  const outWStart = outBiasIdx - MLP_H2;

  // Stratified replay: 50% new clips + 50% cross-season reservoir
  const batch = [];
  const half = Math.max(newClips.length, Math.min(reservoir.length, newClips.length));
  for (let i = 0; i < newClips.length; i++) batch.push(newClips[i]);
  for (let i = 0; i < Math.min(half, reservoir.length); i++) batch.push(reservoir[i]);

  for (let ep = 0; ep < epochs; ep++) {
    for (const s of batch) {
      // Forward pass to h2
      let off = 0;
      const h1 = new Float32Array(MLP_H1);
      for (let j = 0; j < MLP_H1; j++) {
        let sum = 0;
        for (let i = 0; i < MLP_IN; i++) sum += (s.features14[i] || 0) * candidate[off++];
        h1[j] = sum;
      }
      for (let j = 0; j < MLP_H1; j++) {
        const v = h1[j] + candidate[off++];
        h1[j] = v > 0 ? v : 0.01 * v;
      }
      const h2 = new Float32Array(MLP_H2);
      for (let k = 0; k < MLP_H2; k++) {
        let sum = 0;
        for (let j = 0; j < MLP_H1; j++) sum += h1[j] * candidate[off++];
        h2[k] = sum;
      }
      for (let k = 0; k < MLP_H2; k++) {
        const v = h2[k] + candidate[off++];
        h2[k] = v > 0 ? v : 0.01 * v;
      }

      const pred = forwardPhysicsMlp(candidate, s.features14);
      const err = pred - Math.max(-0.35, Math.min(0.35, s.targetResidual));
      // Huber gradient (delta = 0.08)
      const grad = Math.abs(err) <= 0.08 ? err : 0.08 * Math.sign(err);

      for (let k = 0; k < MLP_H2; k++) {
        const idx = outWStart + k;
        const ewcGrad = (fisherDiag && anchorWeights) ? lambdaEwc * fisherDiag[idx] * (candidate[idx] - anchorWeights[idx]) : 0;
        candidate[idx] -= lr * (grad * h2[k] + ewcGrad);
      }
      const ewcBias = (fisherDiag && anchorWeights) ? lambdaEwc * fisherDiag[outBiasIdx] * (candidate[outBiasIdx] - anchorWeights[outBiasIdx]) : 0;
      candidate[outBiasIdx] -= lr * (grad + ewcBias);
    }
  }

  const candidateMae = computeHoldoutMae(candidate, holdoutSet);
  // Monotonic Safety Gate: promote iff candidateHoldoutMAE <= activeHoldoutMAE * 1.01
  if (holdoutSet.length > 0 && candidateMae > activeMae * 1.01 + 1e-6) {
    return {
      promoted: false,
      reason: 'holdout_rejected',
      activeMae: Math.round(activeMae * 10000) / 10000,
      candidateMae: Math.round(candidateMae * 10000) / 10000,
      weights: activeWeights
    };
  }

  return {
    promoted: true,
    reason: 'promoted',
    activeMae: Math.round(activeMae * 10000) / 10000,
    candidateMae: Math.round(candidateMae * 10000) / 10000,
    weights: candidate
  };
}
