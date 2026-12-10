// LeafPulse v11.0-p2 — Head 2: Dynamic Sag Horizon & 96-Cell Anomaly Net ("Cell EKG")
// Computes safeMaxKw ceiling before weakest cell hits 3.05 V Turtle cutoff + 96-cell Z-scores & skewness.

export function createSagHorizonState() {
  return {
    weakSessionCounts: new Uint16Array(96),
    lastSessionWeakIdx: -1
  };
}

export function evaluateSagHorizon(st, { cells = [], volts = 360, amps = 0, r0Mohm = 85, vPolTotal = 0, specMaxKw = 160, sohPct = null }) {
  const valid = [];
  let maskedCount = 0;
  let minMv = 9999, maxMv = 0, sum = 0, weakIdx0 = 0;
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (v < 1800 || v > 4500) {
      maskedCount++;
      continue;
    }
    valid.push(v);
    sum += v;
    if (v < minMv) { minMv = v; weakIdx0 = i; }
    if (v > maxMv) maxMv = v;
  }
  const n = valid.length;
  if (n < 90) {
    return {
      safeMaxKw: null,
      weakCellIdx: null,
      outlierCells: [],
      skewness: 0,
      kurtosis: 0,
      persistentWeak: false,
      maskedCount,
      spreadMv: null,
      headroomMv: null,
      turtleImminent: false
    };
  }

  const mean = sum / n;
  let m2 = 0, m3 = 0, m4 = 0;
  for (const v of valid) {
    const d = v - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const variance = Math.max(1e-6, m2 / n);
  const std = Math.sqrt(variance);
  const skewness = Math.round(((m3 / n) / Math.pow(std, 3)) * 100) / 100;
  const kurtosis = Math.round(((m4 / n) / (variance * variance) - 3) * 100) / 100;

  const outlierCells = [];
  const effStd = Math.max(3.5, std);
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v === null || v === undefined || !Number.isFinite(v) || v < 1800 || v > 4500) continue;
    const z = (mean - v) / effStd;
    if (z > 2.8 && (mean - v) >= 14) outlierCells.push({ cell: i + 1, mv: v, z: Math.round(z * 10) / 10 });
  }

  // Estimate per-cell R0 (pack R0 / 96, scaled slightly upward for weakest cell if spread > 30 mV)
  const spreadMv = Math.round(maxMv - minMv);
  const headroomMv = Math.round(minMv - 3050);
  const baseCellR0 = Math.max(0.0004, (r0Mohm / 1000.0) / 96.0);
  const weakCellR0 = baseCellR0 * (1.0 + Math.min(2.5, spreadMv / 80.0));
  const cellOcvEstV = (minMv / 1000.0) + Math.max(0, amps) * weakCellR0 + (vPolTotal / 96.0);
  const marginV = Math.max(0, cellOcvEstV - 3.05);
  const maxSafeAmps = Math.min(450, marginV / weakCellR0);
  const sohFactor = (Number.isFinite(sohPct) && sohPct > 0) ? Math.max(0.45, Math.min(1.0, sohPct / 75.0)) : 1.0;
  const maxCeilingKw = Math.max(10, (Number(specMaxKw) || 160) * sohFactor);
  const safeMaxKw = Math.round(Math.max(5, Math.min(maxCeilingKw, (maxSafeAmps * volts) / 1000.0)) * 10) / 10;

  if (spreadMv >= 40 && Math.abs(amps) >= 15 && st.lastSessionWeakIdx !== weakIdx0) {
    st.weakSessionCounts[weakIdx0] = Math.min(65535, st.weakSessionCounts[weakIdx0] + 1);
    st.lastSessionWeakIdx = weakIdx0;
  }

  return {
    safeMaxKw,
    weakCellIdx: weakIdx0 + 1,
    outlierCells,
    skewness,
    kurtosis,
    persistentWeak: st.weakSessionCounts[weakIdx0] >= 3,
    maskedCount,
    spreadMv,
    headroomMv,
    turtleImminent: minMv <= 3180
  };
}
