// LeafPulse v17.1 — LeafMind Max Core: 96-Cell Robust MAD + Spatial Z-Score, Module Clustering & Weak-Cell Drift Scorer

function computeMedian(sorted = []) {
  const n = sorted.length;
  if (!n) return null;
  const mid = n >> 1;
  return (n & 1) ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function evaluateCellAnomalies(cells = [], spreadMv = null, historicalWeakCounts = {}) {
  const emptyResult = {
    validCount: 0,
    maskedCount: 0,
    maskedCells: [],
    meanMv: null,
    medianMv: null,
    sigmaMv: null,
    madMv: null,
    spreadMv: spreadMv ?? 0,
    weakestCell: null,
    weakestMv: null,
    weakestZ: 0,
    headroomMv: null,
    severity: 'UNKNOWN',
    outliers: [],
    moduleClusters: [],
    persistentWeakCells: [],
    summary: ''
  };

  if (!Array.isArray(cells) || cells.length === 0) {
    return emptyResult;
  }

  const valid = [];
  const maskedCells = [];
  let sum = 0;
  let minMv = Infinity;
  let maxMv = -Infinity;
  let weakIdx1 = 1;

  for (let i = 0; i < cells.length; i++) {
    const v = cells[i];
    if (v === null || v === undefined) continue;
    if (!Number.isFinite(v) || v < 1800 || v > 4500) {
      maskedCells.push({ cell: i + 1, rawMv: Number.isFinite(v) ? Math.round(v) : null });
      continue;
    }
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
      ...emptyResult,
      maskedCount: maskedCells.length,
      maskedCells: maskedCells.slice(0, 8),
      severity: maskedCells.length > 0 ? 'SENSE_FAULT' : 'UNKNOWN',
      summary: maskedCells.length > 0 ? `${maskedCells.length} invalid/masked cell voltage taps detected.` : ''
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

  // Robust Median + MAD (1.4826 * MAD) eliminates multi-outlier masking when 2-5 cells sag simultaneously
  const sortedMv = valid.map(x => x.mv).sort((a, b) => a - b);
  const median = computeMedian(sortedMv);
  const absDevs = sortedMv.map(v => Math.abs(v - median)).sort((a, b) => a - b);
  const rawMad = computeMedian(absDevs) || 0;
  const robustSigma = Math.max(3.5, rawMad * 1.4826);

  const computedSpread = spreadMv ?? Math.round(maxMv - minMv);
  const headroomMv = Math.round(minMv - 3050);

  const outliers = [];
  for (let i = 0; i < valid.length; i++) {
    const item = valid[i];
    const deltaMv = Math.round(item.mv - mean);
    const deltaMedianMv = Math.round(item.mv - median);
    const z = Math.round(((item.mv - mean) / effSigma) * 100) / 100;
    const robustZ = Math.round(((item.mv - median) / robustSigma) * 100) / 100;
    // Flag outlier if EITHER classical z <= -2.8 OR robust MAD z <= -3.2 (and >= 14 mV below pack median/mean)
    if ((z <= -2.8 && deltaMv <= -14) || (robustZ <= -3.2 && deltaMedianMv <= -14)) {
      const prevSessions = Number(historicalWeakCounts[item.cell] || 0);
      outliers.push({
        cell: item.cell,
        moduleNum: Math.ceil(item.cell / 2),
        mv: Math.round(item.mv),
        deltaMv,
        deltaMedianMv,
        zScore: Math.min(z, robustZ),
        classicalZ: z,
        robustZ,
        sessionsFlagged: prevSessions + 1
      });
    }
  }

  outliers.sort((a, b) => a.deltaMedianMv - b.deltaMedianMv || a.zScore - b.zScore);
  const weakestZ = Math.round(((minMv - mean) / effSigma) * 100) / 100;
  const weakestRobustZ = Math.round(((minMv - median) / robustSigma) * 100) / 100;

  // Group weak outliers into physical 2S Leaf modules (cells 2m-1 & 2m live in Module #m on 48-module packs)
  const modMap = new Map();
  for (const o of outliers) {
    const m = o.moduleNum;
    if (!modMap.has(m)) {
      modMap.set(m, { moduleNum: m, cells: [], worstDeltaMv: o.deltaMedianMv, minMv: o.mv });
    }
    const entry = modMap.get(m);
    entry.cells.push(o.cell);
    entry.worstDeltaMv = Math.min(entry.worstDeltaMv, o.deltaMedianMv);
    entry.minMv = Math.min(entry.minMv, o.mv);
  }
  const moduleClusters = Array.from(modMap.values())
    .sort((a, b) => b.cells.length - a.cells.length || a.worstDeltaMv - b.worstDeltaMv)
    .slice(0, 4);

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
        moduleNum: Math.ceil(cellNum / 2),
        mv: Number.isFinite(curMv) ? Math.round(curMv) : null,
        deltaMv: Number.isFinite(curMv) ? Math.round(curMv - mean) : null,
        zScore: Number.isFinite(curMv) ? Math.round(((curMv - mean) / effSigma) * 100) / 100 : null,
        sessionsFlagged: Number(cnt)
      });
    }
  }

  let severity = 'HEALTHY';
  if (maskedCells.length > 0) severity = 'SENSE_FAULT';
  else if (minMv <= 3180 || computedSpread >= 100) severity = 'CRITICAL_SAG';
  else if (outliers.length > 0 && (computedSpread >= 45 || persistentWeakCells.length > 0)) severity = 'WEAK_MODULE';
  else if (computedSpread >= 35 || outliers.length > 0) severity = 'WATCH';

  const summaryParts = [];
  if (maskedCells.length > 0) {
    summaryParts.push(`${maskedCells.length} masked/open sense tap(s) (Cell #${maskedCells.map(c => c.cell).slice(0, 4).join(', #')})`);
  }
  if (outliers.length > 0) {
    const pairedMod = moduleClusters.find(mc => mc.cells.length >= 2);
    if (pairedMod) {
      summaryParts.push(`Localized Module #${pairedMod.moduleNum} sag (Cells #${pairedMod.cells.join(' & #')}, ${pairedMod.worstDeltaMv} mV vs median)`);
    } else {
      const top = outliers.slice(0, 2).map(o => `#${o.cell} (${o.deltaMedianMv} mV, z=${o.robustZ})`).join(', ');
      summaryParts.push(`Weak outlier cell(s) ${top}`);
    }
  }
  if (headroomMv <= 250) {
    summaryParts.push(`only ${Math.max(0, headroomMv)} mV above 3.05V Turtle floor`);
  }

  return {
    validCount: valid.length,
    maskedCount: maskedCells.length,
    maskedCells: maskedCells.slice(0, 8),
    meanMv: Math.round(mean),
    medianMv: Math.round(median),
    sigmaMv: Math.round(rawSigma * 10) / 10,
    madMv: Math.round(rawMad * 10) / 10,
    spreadMv: computedSpread,
    weakestCell: weakIdx1,
    weakestMv: Math.round(minMv),
    weakestZ,
    weakestRobustZ,
    headroomMv,
    severity,
    outliers: outliers.slice(0, 6),
    moduleClusters,
    persistentWeakCells: persistentWeakCells.slice(0, 4),
    summary: summaryParts.join('; ')
  };
}
