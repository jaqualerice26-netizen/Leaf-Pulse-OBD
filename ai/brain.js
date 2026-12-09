// LeafPulse v11.0-p3 — System 2 Causal Diagnostic Graph, Zero-Fluff Synthesizer & Co-Pilot Brain
// Fuses live CAN, System 1 VehicleLatentState, VIN recalls, and Knowledge Vault into telegraphic grounded packets.

export function evaluateCausalGraph(ctx = {}) {
  const hyps = [];
  const add = (id, title, logOdds, evidence, actions) => hyps.push({ id, title, score: Math.round(logOdds * 100) / 100, evidence, actions });

  if (ctx.soh !== null && ctx.soh > 85 && ctx.hx !== null && ctx.hx < 65) {
    add('bms_reset_tamper', 'BMS Reset Suspected', 4.5,
      `SOH ${ctx.soh}% vs Hx ${ctx.hx}% divergence (>20 pts).`,
      ['Run 25 A load pull to verify Peak Load Sag.', 'Do not buy without pack health discount.']);
  }
  if (ctx.peakSpread >= 80) {
    add('weak_cell_sag', 'High-IR Weak Cell Module', 3.8,
      `Peak load sag ${ctx.peakSpread} mV (Cell #${ctx.peakWeakIdx || '?'}).`,
      ['Keep throttle below safeMaxKw below 25% SOC.', 'Inspect weak cell # in Cells tab.']);
  }
  if (ctx.volt12V !== null && ctx.volt12V < 12.1) {
    add('12v_brownout', '12V Auxiliary Battery Brownout Risk', 3.5,
      `12V resting at ${ctx.volt12V} V (<12.1 V threshold).`,
      ['Load-test Group 51R 12V battery.', 'Replace with 51R AGM before clearing U1000 codes.']);
  }
  if (ctx.vehicleYear >= 2019 && ctx.vehicleYear <= 2020) {
    add('recall_24v700', 'NHTSA Recall 24V-700 (MY 2019-2020 L3)', 3.0,
      `VIN year ${ctx.vehicleYear} falls in 24V-700 / R24B2 L3 DCFC recall.`,
      ['Verify R24B2 completion on nhtsa.gov/recalls.', 'Avoid CHAdeMO DCFC until remedied.']);
  }
  if (ctx.vehicleYear >= 2021 && ctx.vehicleYear <= 2022) {
    add('recall_25v655', 'NHTSA Recall 25V-655 (MY 2021-2022 L3)', 3.2,
      `VIN year ${ctx.vehicleYear} falls in 25V-655 / R25C8 L3 DCFC recall.`,
      ['Verify R25C8 completion on nhtsa.gov/recalls.', 'Do not clear P4A38/P5A22 before dealer visit.']);
  }
  if (ctx.vehicleYear === 2026) {
    add('recall_26v188', 'NHTSA Recall 26V-188 (MY 2026 Safety)', 4.0,
      'MY 2026 carries 26V-188 (51 units) park-outside/no-charge recall.',
      ['Check 17-char VIN on nhtsa.gov/recalls immediately.']);
  }
  if (ctx.avgF !== null && ctx.avgF < 35) {
    add('cold_impedance', 'Cold-Soak Impedance & HVAC Load', 2.4,
      `Pack at ${ctx.avgF} F (<35 F freezing band).`,
      ['Expect 20-30% temporary winter range dip.', 'Preheat cabin on 240V L2 before departure.']);
  }
  hyps.sort((a, b) => b.score - a.score);
  return hyps;
}

export function exportGroundedContextPacket(snap = {}, s1Out = null, extra = {}) {
  const causal = evaluateCausalGraph({
    soh: snap.soh ?? null,
    hx: snap.hx ?? null,
    peakSpread: extra.peakSpread || snap.spread || 0,
    peakWeakIdx: extra.peakWeakIdx || snap.weakIdx || null,
    volt12V: extra.volt12V ?? null,
    vehicleYear: extra.vehicleYear ?? null,
    avgF: snap.avgF ?? null
  });
  return {
    version: '11.0-p3',
    telemetry: {
      socPct: snap.soc ?? null,
      sohPct: snap.soh ?? null,
      hxPct: snap.hx ?? null,
      ah: snap.ah ?? null,
      remainKwh: snap.remainKwh ?? null,
      spreadMv: snap.spread ?? null,
      avgF: snap.avgF ?? null,
      safeMaxKw: s1Out?.sag?.safeMaxKw ?? null,
      r0Mohm: s1Out?.ecm?.r0Mohm ?? null,
      arrivalSocBand: s1Out?.conformal?.arrivalSocBand ?? null,
      cvarTailSoc: s1Out?.conformal?.cvarTailSoc ?? null
    },
    topHypotheses: causal.slice(0, 3)
  };
}
