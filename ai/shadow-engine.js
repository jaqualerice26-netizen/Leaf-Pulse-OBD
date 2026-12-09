// LeafPulse v11.0-p2 — Shadow Mode Divergence Logger (Wake-only observation, zero weight updates)

export function createShadowState() {
  return {
    clips: [],
    maxClips: 120,
    totalEvaluated: 0
  };
}

export function evaluateShadowClip(st, { predKwh, trueKwh, predSpreadMv = 20, trueSpreadMv = 20, predSoc = 50, trueSoc = 50, context = {} }, now = Date.now()) {
  st.totalEvaluated++;
  const kwhMissRatio = trueKwh > 0.05 ? Math.abs(trueKwh - predKwh) / trueKwh : 0;
  const spreadMiss = Math.abs(trueSpreadMv - predSpreadMv);
  const socMiss = Math.abs(trueSoc - predSoc);

  const isDivergent = kwhMissRatio >= 0.15 || spreadMiss >= 25 || socMiss >= 4.0;
  if (isDivergent) {
    const clip = {
      ts: now,
      kwhMissRatio: Math.round(kwhMissRatio * 1000) / 1000,
      spreadMiss: Math.round(spreadMiss),
      socMiss: Math.round(socMiss * 10) / 10,
      predKwh,
      trueKwh,
      context
    };
    st.clips.push(clip);
    if (st.clips.length > st.maxClips) st.clips.shift();
    return clip;
  }
  return null;
}
