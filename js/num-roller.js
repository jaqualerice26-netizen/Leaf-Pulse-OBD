// LeafPulse v11.0-p5 — Smooth Tabular Numeral Roller (instant snap on critical faults)

export function interpolateNumericDisplay(currentVal, targetVal, alpha = 0.28, instantSnap = false) {
  if (!Number.isFinite(targetVal)) return targetVal;
  if (instantSnap || !Number.isFinite(currentVal) || Math.abs(targetVal - currentVal) < 0.05) {
    return targetVal;
  }
  return currentVal + (targetVal - currentVal) * alpha;
}
