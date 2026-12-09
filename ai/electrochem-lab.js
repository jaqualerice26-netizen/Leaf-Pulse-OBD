// LeafPulse v11.0-p2 — Head 4: Passive AC-Charge dQ/dV Electrochemistry Lab
// Activates during steady L1/L2 CC charging (-25 A <= amps <= -2.2 A), excludes CV taper (< 82% of CC plateau),
// bins dQ in monotonic 10 mV steps (3.40-4.12 V), applies 5-point quadratic Savitzky-Golay smoothing.

export function createElectrochemState() {
  return {
    active: false,
    ccPlateauAmps: 0,
    cumAh: 0,
    lastTs: 0,
    bins: new Map(), // binMv (10 mV step) -> { ahSum, count, firstAh, lastAh }
    lastPeak: null
  };
}

export function savitzkyGolay5(arr) {
  const n = arr.length;
  if (n < 5) return arr.slice();
  const out = new Array(n);
  out[0] = arr[0];
  out[1] = arr[1];
  out[n - 2] = arr[n - 2];
  out[n - 1] = arr[n - 1];
  for (let i = 2; i < n - 2; i++) {
    out[i] = (-3 * arr[i - 2] + 12 * arr[i - 1] + 17 * arr[i] + 12 * arr[i + 1] - 3 * arr[i + 2]) / 35.0;
  }
  return out;
}

export function tickElectrochemLab(st, { amps = 0, avgCellMv = null, isCharging = false }, now = Date.now()) {
  const inAcBand = isCharging && amps <= -2.2 && amps >= -25.0 && avgCellMv >= 3400 && avgCellMv <= 4120;
  if (!inAcBand) {
    st.active = false;
    st.lastTs = now;
    return st.lastPeak;
  }

  const absA = Math.abs(amps);
  if (!st.active) {
    st.active = true;
    st.ccPlateauAmps = absA;
    st.cumAh = 0;
    st.bins.clear();
    st.lastTs = now;
    return st.lastPeak;
  }

  // Track CC plateau and stop accepting points once CV taper drops < 82% of CC plateau
  if (absA > st.ccPlateauAmps) st.ccPlateauAmps = absA;
  if (st.ccPlateauAmps >= 3.0 && absA < st.ccPlateauAmps * 0.82) {
    return extractIcPeak(st);
  }

  const dtHr = st.lastTs > 0 ? Math.max(0, Math.min(120, (now - st.lastTs) / 1000)) / 3600.0 : 0;
  st.cumAh += absA * dtHr;
  st.lastTs = now;

  const binMv = Math.round(avgCellMv / 10) * 10;
  const rec = st.bins.get(binMv);
  if (!rec) {
    st.bins.set(binMv, { firstAh: st.cumAh, lastAh: st.cumAh, count: 1 });
  } else {
    rec.lastAh = st.cumAh;
    rec.count++;
  }

  if (st.bins.size >= 12) {
    st.lastPeak = extractIcPeak(st);
  }
  return st.lastPeak;
}

export function extractIcPeak(st) {
  const keys = Array.from(st.bins.keys()).sort((a, b) => a - b);
  if (keys.length < 12) return null;
  const spanMv = keys[keys.length - 1] - keys[0];
  if (spanMv < 180) return null;

  const rawDqDv = [];
  for (let i = 1; i < keys.length; i++) {
    const dv = (keys[i] - keys[i - 1]) / 1000.0;
    const dq = Math.max(0, st.bins.get(keys[i]).lastAh - st.bins.get(keys[i - 1]).lastAh);
    rawDqDv.push(dv > 0 ? dq / dv : 0);
  }
  const smooth = savitzkyGolay5(rawDqDv);

  let maxVal = -1, maxIdx = 0;
  for (let i = 0; i < smooth.length; i++) {
    if (smooth[i] > maxVal) { maxVal = smooth[i]; maxIdx = i; }
  }
  const peakMv = keys[maxIdx + 1];
  return {
    peakMv,
    peakAmpAhPerV: Math.round(maxVal * 100) / 100,
    binCount: keys.length,
    spanMv
  };
}
