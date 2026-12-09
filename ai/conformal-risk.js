// LeafPulse v11.0-p2 — Head 3: Adaptive Conformal Inference (ACI) + CVaR Tail Risk
// Rolling W = 40 normalized Shadow errors; alpha = 0.10, gamma = 0.05, alpha_t clamped [0.01, 0.35].

export function createConformalState() {
  return {
    windowSize: 40,
    alphaTarget: 0.10,
    gamma: 0.05,
    alphaT: 0.10,
    scores: [] // normalized absolute errors |y_true - y_hat| / max(1, scale)
  };
}

export function getConformalQuantile(st) {
  if (!st.scores.length) return 0.12; // 12% default conservative half-width before data
  const sorted = st.scores.slice().sort((a, b) => a - b);
  const q = Math.max(0.5, Math.min(0.99, 1.0 - st.alphaT));
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx];
}

export function updateConformalAci(st, predVal, trueVal, scale = 1.0) {
  const s = Math.max(0.01, Math.abs(scale));
  const nonconformity = Math.abs(trueVal - predVal) / s;
  const qBefore = getConformalQuantile(st);
  const err = nonconformity > qBefore ? 1 : 0;

  // ACI online update: tighten alphaT when miscoverage occurs, relax when covered
  st.alphaT = Math.max(0.01, Math.min(0.35, st.alphaT + st.gamma * (st.alphaTarget - err)));

  st.scores.push(nonconformity);
  if (st.scores.length > st.windowSize) st.scores.shift();
  return { covered: err === 0, qBefore, alphaT: st.alphaT };
}

export function predictArrivalBandAndCvar(st, curSocPct, estTripSocPct, noveltyBoost = 0) {
  const q = getConformalQuantile(st) * (1.0 + Math.max(0, Math.min(0.5, noveltyBoost)));
  const halfWidthPct = Math.max(1.5, Math.abs(estTripSocPct) * q);
  const meanArrival = curSocPct - estTripSocPct;

  const low = Math.round(Math.max(0, Math.min(100, meanArrival - halfWidthPct)) * 10) / 10;
  const high = Math.round(Math.max(0, Math.min(100, meanArrival + halfWidthPct)) * 10) / 10;

  // Worst-5% Tail (CVaR): mean of upper 5% nonconformity tail, strictly <= band[0]
  let tailQ = q * 1.25;
  if (st.scores.length >= 5) {
    const sorted = st.scores.slice().sort((a, b) => a - b);
    const tailCount = Math.max(1, Math.ceil(sorted.length * 0.05));
    const tailSlice = sorted.slice(sorted.length - tailCount);
    const tailAvg = tailSlice.reduce((a, b) => a + b, 0) / tailSlice.length;
    tailQ = Math.max(q * 1.08, tailAvg * (1.0 + Math.max(0, Math.min(0.5, noveltyBoost))));
  }
  const cvarHalfWidth = Math.max(halfWidthPct + 0.5, Math.abs(estTripSocPct) * tailQ);
  const cvarTailSoc = Math.round(Math.max(0, Math.min(low, meanArrival - cvarHalfWidth)) * 10) / 10;

  return {
    arrivalSocBand: [low, high],
    cvarTailSoc,
    alphaT: Math.round(st.alphaT * 1000) / 1000
  };
}
