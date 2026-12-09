// LeafPulse v10.2.0 — LeafMind Max Core: 96-Cell Spatial Z-Score & Recurring Weak-Cell Drift Scorer

export function evaluateCellAnomalies(cells = [], spreadMv = null, historicalWeakCounts = {}) {
  if (!Array.isArray(cells) || cells.length === 0) {
    return {
      validCount: 0,
      meanMv: null,
      sigmaMv: null,
      spreadMv: spreadMv ?? 0,
      weakestCell: null,
      weakestMv: null,
      weakestZ: 0,
      outliers: [],
      persistentWeakCells: []
    };
  }

  const valid = [];
  let sum = 0;
  let minMv = Infinity;
  let maxMv = -Infinity;
  let weakIdx1 = 1;

  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (!Number.isFinite(v) || v < 1800 || v > 4500) continue;
    valid.push({ cell: i + 1, mv: v });
    sum += v;
    if (v < minMv) {
      minMv = v;
      weakIdx1 = i + 1;
    }
    if (v > maxMv) maxMv = v;
  }

  if (valid.length === 0) {
    return {
      validCount: 0,
      meanMv: null,
      sigmaMv: null,
      spreadMv: spreadMv ?? 0,
      weakestCell: null,
      weakestMv: null,
      weakestZ: 0,
      outliers: [],
      persistentWeakCells: []
    };
  }

  const mean = sum / valid.length;
  let varSum = 0;
  for (let i = 0; i < valid.length; i++) {
    const d = valid[i].mv - mean;
    varSum += d * d;
  }
  const rawSigma = Math.sqrt(varSum / Math.max(1, valid.length - 1));
  // Floor sigma at 3.5 mV so ultra-tight 2 mV balanced packs never false-flag noise
  const effSigma = Math.max(3.5, rawSigma);
  const computedSpread = spreadMv ?? Math.round(maxMv - minMv);

  const outliers = [];
  for (let i = 0; i < valid.length; i++) {
    const item = valid[i];
    const deltaMv = Math.round(item.mv - mean);
    const z = Math.round(((item.mv - mean) / effSigma) * 100) / 100;
    // Weak-cell outlier: > 2.8 sigma below pack mean AND at least 14 mV below mean
    if (z <= -2.8 && deltaMv <= -14) {
      const prevSessions = Number(historicalWeakCounts[item.cell] || 0);
      outliers.push({
        cell: item.cell,
        mv: Math.round(item.mv),
        deltaMv,
        zScore: z,
        sessionsFlagged: prevSessions + 1
      });
    }
  }

  outliers.sort((a, b) => a.zScore - b.zScore);
  const weakestZ = Math.round(((minMv - mean) / effSigma) * 100) / 100;

  const persistentWeakCells = [];
  const seen = new Set();
  for (const o of outliers) {
    if (o.sessionsFlagged >= 3) {
      persistentWeakCells.push(o);
      seen.add(o.cell);
    }
  }
  for (const [cellKey, cnt] of Object.entries(historicalWeakCounts || {})) {
    const cellNum = Number(cellKey);
    if (Number(cnt) >= 3 && !seen.has(cellNum)) {
      const curMv = cells[cellNum - 1];
      persistentWeakCells.push({
        cell: cellNum,
        mv: Number.isFinite(curMv) ? Math.round(curMv) : null,
        deltaMv: Number.isFinite(curMv) ? Math.round(curMv - mean) : null,
        zScore: Number.isFinite(curMv) ? Math.round(((curMv - mean) / effSigma) * 100) / 100 : null,
        sessionsFlagged: Number(cnt)
      });
    }
  }

  return {
    validCount: valid.length,
    meanMv: Math.round(mean),
    sigmaMv: Math.round(rawSigma * 10) / 10,
    spreadMv: computedSpread,
    weakestCell: weakIdx1,
    weakestMv: Math.round(minMv),
    weakestZ,
    outliers: outliers.slice(0, 6),
    persistentWeakCells: persistentWeakCells.slice(0, 4)
  };
}
