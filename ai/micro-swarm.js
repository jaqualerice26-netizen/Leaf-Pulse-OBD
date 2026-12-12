// LeafPulse v16.0 — Kimi K2.5 Parallel Micro-Swarm Fact Gatherer (ai/micro-swarm.js)
// Enforces Typed Telemetry Provenance (simulated > live > last_session > missing),
// Chassis Hardware Truth, Query Speech-Act Alignment, and Learned-Memory Merging.

import { estimateLeafCapacityBars } from './intent-router.js';
import { extractHypotheticalScenario } from './psych-narrator.js';
import { retrieveLearnedFacts, isConversationalOrLowSignalQuery } from './gap-learner.js';
import { stitchSearchEvidence } from './search-stitcher.js';

export const CHASSIS_TRUTH = {
  ze0_24: {
    id: 'ze0_24',
    years: '2011–2012',
    label: '2011–2012 ZE0 24 kWh',
    cooling: 'passive air-cooled (no liquid chiller or battery cooling fan)',
    cabinHeater: 'resistive liquid-loop PTC heater (2–5 kW) — NO heat pump',
    hasHeatPump: false,
    hasEPedal: false,
    telematicsNote: '2G/3G NissanConnect EV phone app is discontinued; use the built-in in-dash Climate Control Timer while plugged in.',
    obcKw: 3.6,
    nominalUsableKwh: 21.3,
    reserveKwh: 1.3
  },
  aze0_24: {
    id: 'aze0_24',
    years: '2013–2017',
    label: '2013–2017 AZE0 24 kWh',
    cooling: 'passive air-cooled',
    cabinHeater: 'hybrid heat pump (SV/SL trims) or resistive PTC (S trim)',
    hasHeatPump: true,
    hasEPedal: false,
    telematicsNote: '2G/3G NissanConnect EV phone app is discontinued; use the in-dash Climate Control Timer while plugged in.',
    obcKw: 6.6,
    nominalUsableKwh: 21.3,
    reserveKwh: 1.3
  },
  aze0_30: {
    id: 'aze0_30',
    years: '2016–2017',
    label: '2016–2017 AZE0 30 kWh',
    cooling: 'passive air-cooled',
    cabinHeater: 'hybrid heat pump (SV/SL) or resistive PTC (S)',
    hasHeatPump: true,
    hasEPedal: false,
    telematicsNote: '3G telematics retired; use the in-dash Climate Control Timer while plugged in.',
    obcKw: 6.6,
    nominalUsableKwh: 27.5,
    reserveKwh: 1.5
  },
  ze1_40: {
    id: 'ze1_40',
    years: '2018+',
    label: '2018+ ZE1 40 kWh',
    cooling: 'passive air-cooled',
    cabinHeater: 'hybrid heat pump (SV/SL) or resistive PTC (S)',
    hasHeatPump: true,
    hasEPedal: true,
    telematicsNote: 'Supports in-dash Climate Control Timer (and 4G NissanConnect on SV/SL trims).',
    obcKw: 6.6,
    nominalUsableKwh: 36.0,
    reserveKwh: 2.0
  },
  ze1_62: {
    id: 'ze1_62',
    years: '2019+',
    label: '2019+ ZE1 Plus 62 kWh',
    cooling: 'passive air-cooled',
    cabinHeater: 'hybrid heat pump (SV/SL) or resistive PTC (S)',
    hasHeatPump: true,
    hasEPedal: true,
    telematicsNote: 'Supports in-dash Climate Control Timer (and 4G NissanConnect on SV/SL trims).',
    obcKw: 6.6,
    nominalUsableKwh: 56.0,
    reserveKwh: 2.5
  }
};

export const DIAGNOSTIC_PREREQUISITES = [
  {
    id: 'cell_module_health',
    re: /\b(dead cell|bad cell|bad module|dead module|ruining my pack|weak cell|swollen|imbalance|spread)\b/i,
    requiredMetric: 'spread',
    metricLabel: '96-cell voltage spread (mV)',
    differential: {
      headline: 'Low battery health (SOH) alone does not mean you have a dead cell module — I need your live cell voltage spread to tell the difference.',
      causes: [
        'Even pack aging: all 96 cells lose capacity together over time, giving low SOH but a tight cell balance (usually under 30–40 mV). Those packs stay reliable for short trips.',
        'Single weak or failing module: one cell pair drops way below the others (often 80–100+ mV spread, especially accelerating uphill), which triggers sudden percentage drops and early Turtle Mode.'
      ],
      measurementAsk: 'Connect your OBD adapter (or tell me your mV spread from the 96-Cell Map) and I can tell you immediately whether your cells are aging evenly or if one module is dragging the pack down.'
    }
  },
  {
    id: 'aux_12v_health',
    re: /\b(12v|12 volt|won'?t start|won'?t turn on|clicking|ghost code|u1000|c1109)\b/i,
    requiredMetric: 'v12',
    metricLabel: '12V auxiliary battery voltage',
    differential: {
      headline: 'To tell whether your 12V battery is causing the problem, I need a live 12V voltage reading.',
      causes: [
        'Weak 12V battery (under 12.1 V resting): causes clicking relays, failure to enter READY mode, and false brake/ABS/CAN warning cascades.',
        'Healthy 12V (12.4–12.7 V resting, 13.4–14.4 V in READY): points away from the 12V battery toward a specific ECU fault or interlock issue.'
      ],
      measurementAsk: 'Connect your OBD scanner (or measure the 12V posts with a multimeter) so I can check your exact resting and READY voltages.'
    }
  },
  {
    id: 'thermal_throttling',
    re: /\b(overheat|rapidgate|slow fast charge|throttl\w*|too hot)\b/i,
    requiredMetric: 'packTemp',
    metricLabel: 'live battery pack temperature (°F)',
    differential: {
      headline: 'Slow fast-charging can come from pack heat or from the charger itself — I need your live pack temperature to confirm which.',
      causes: [
        'Heat throttling (Rapidgate): above ~115°F pack temperature, the battery computer slows CHAdeMO down to ~18–22 kW to protect the cells.',
        'Cold pack or station limit: below ~45°F, or on a shared/derated charger, speeds also drop even when the pack is not overheating.'
      ],
      measurementAsk: 'Connect OBD so I can read your 4 pack temperature sensors and verify whether heat is actually limiting charge speed.'
    }
  },
  {
    id: 'fault_code_cause',
    re: /\b(check engine|warning light|service ev|yellow triangle|red triangle|fault code|dtc)\b/i,
    requiredMetric: 'activeDtcs',
    metricLabel: '6-ECU fault code scan (DTCs)',
    differential: {
      headline: 'Dashboard warning lights on a Leaf can come from several systems — I need a 6-ECU fault scan to pinpoint the real cause.',
      causes: [
        'Low 12V brownout ghosts (U1000 / C1109): very common on Leafs when the 12V battery dips during startup.',
        'True high-voltage, isolation, or charger faults (P3xxx / B2xxx): require reading the exact stored code before clearing anything.'
      ],
      measurementAsk: 'Connect your OBD adapter and tap Scan 6 ECUs in the Tools tab so I can decode the exact stored codes.'
    }
  }
];

export function resolveChassisTruth(liveCtx = {}, slots = {}, vinLedger = null) {
  const snap = liveCtx.snap || null;
  const specId = slots?.spec?.id || snap?.spec?.id || liveCtx.packId || vinLedger?.packId || null;
  if (specId && CHASSIS_TRUTH[specId]) return CHASSIS_TRUTH[specId];
  const yr = slots?.year || liveCtx.vehicleYear || vinLedger?.vehicleYear || null;
  if (yr) {
    if (yr <= 2012) return CHASSIS_TRUTH.ze0_24;
    if (yr <= 2015) return CHASSIS_TRUTH.aze0_24;
    if (yr <= 2017) return CHASSIS_TRUTH.aze0_30;
    return CHASSIS_TRUTH.ze1_40;
  }
  return CHASSIS_TRUTH.ze0_24;
}

export function detectPremiseMismatch(ql = '', chassis = CHASSIS_TRUTH.ze0_24) {
  const q = String(ql || '').toLowerCase();
  if (!chassis.hasHeatPump && /\bheat\s*pump\b/.test(q)) {
    return {
      type: 'no_heat_pump',
      assumedFeature: 'heat pump',
      correction: `Quick heads-up: your ${chassis.label} does not have a heat pump (Nissan added heat pumps starting in 2013 SV/SL trims). It uses a resistive PTC liquid cabin heater drawing 2–5 kW straight from the main battery.`
    };
  }
  if (!chassis.hasEPedal && /\be[\s-]?pedal\b/.test(q)) {
    return {
      type: 'no_epedal',
      assumedFeature: 'e-Pedal',
      correction: `Quick heads-up: your ${chassis.label} does not have e-Pedal (one-pedal driving started on the 2018+ ZE1 Leaf). You do have ECO mode for stronger regenerative braking.`
    };
  }
  if (chassis.id === 'ze0_24' && /\b(62\s*kwh|40\s*kwh|rapidgate\s+update)\b/.test(q)) {
    return {
      type: 'wrong_generation_pack',
      assumedFeature: 'ZE1 40/62 kWh update',
      correction: `Quick heads-up: that applies to 2018+ ZE1 (40/62 kWh) Leafs, not your ${chassis.label}.`
    };
  }
  if (/\b(liquid\s+cool(?:ed|ing)|battery\s+radiator|coolant\s+for\s+(?:the\s+)?battery)\b/.test(q)) {
    return {
      type: 'no_liquid_battery_cooling',
      assumedFeature: 'liquid battery cooling',
      correction: 'Quick heads-up: no Nissan Leaf has liquid cooling for the traction battery pack — all Leaf packs are passively air-cooled (the coolant loop cools only the motor, inverter, charger, and PTC heater).'
    };
  }
  if (/\balternator\b/.test(q) && !/\bno\s+alternator|instead\s+of\b/.test(q)) {
    return {
      type: 'no_alternator',
      assumedFeature: 'alternator',
      correction: 'Quick heads-up: the Nissan Leaf has no belt alternator — an electronic DC-DC converter steps ~360V from the main battery down to ~13.4–14.4V to charge the 12V battery while in READY mode.'
    };
  }
  return null;
}

function numOrNull(v) {
  return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Number(v) : null;
}

// Generalized Typed Telemetry Provenance Resolver (simulated > live > last_session > missing)
// Never fabricates 100% SOH, 75% SOC, or "low" 12V on disconnected sensors.
export function resolveTelemetryState(liveCtx = {}, slots = {}, vinLedger = null, scenario = null) {
  const snap = liveCtx.snap || null;
  const s1 = liveCtx.system1 || snap?.system1 || null;
  const ledger = vinLedger || liveCtx.vinLedger || null;
  const isLiveObd = liveCtx.obdConnected !== undefined ? Boolean(liveCtx.obdConnected) : Boolean(snap);

  const pick = (simVal, liveOrCachedVal, ledgerVal) => {
    const sv = numOrNull(simVal);
    if (sv !== null) return { value: sv, source: 'simulated' };
    const lv = numOrNull(liveOrCachedVal);
    if (lv !== null) return { value: lv, source: isLiveObd ? 'live' : 'last_session' };
    const pv = numOrNull(ledgerVal);
    if (pv !== null) return { value: pv, source: 'last_session' };
    return { value: null, source: 'missing' };
  };

  const ledgerSoh = ledger?.lastSoh ?? ledger?.soh ?? (Array.isArray(ledger?.sohHistory) && ledger.sohHistory.length ? ledger.sohHistory[ledger.sohHistory.length - 1]?.soh : null);
  const ledgerHx = ledger?.lastHx ?? ledger?.hx ?? null;

  return {
    soh: pick(slots.hasExplicitSoh ? slots.sohPct : null, snap?.soh, ledgerSoh),
    soc: pick(slots.socPct, isLiveObd ? snap?.soc : snap?.soc, null),
    hx: pick(null, snap?.hx, ledgerHx),
    r0: pick(null, s1?.ecm?.r0Mohm ? Math.round(s1.ecm.r0Mohm) : null, null),
    spread: pick(slots.spreadMv, snap?.spread, null),
    v12: pick(null, liveCtx.volt12V, null),
    packTemp: pick(null, snap?.avgF, null),
    ambientF: pick(scenario?.simulatedTempF ?? slots.tempF, liveCtx.ambientF ?? snap?.avgF, null),
    activeDtcs: Array.isArray(liveCtx.activeDtcs) && snap && isLiveObd
      ? { value: liveCtx.activeDtcs, source: 'live' }
      : { value: null, source: 'missing' }
  };
}

export function classifyQuerySpeechAct(ql = '', slots = {}) {
  const q = String(ql || '').toLowerCase().trim();
  if (/\b(do i have|is my .* (?:bad|dead|failing|ruining|broken|fried|dying)|why (?:is|won'?t|isn'?t|does|did) my|what'?s wrong with|diagnose)\b/.test(q)) {
    return 'diagnose_cause';
  }
  if (/\b(doesn'?t work|won'?t work|stopped working|discontinued|workaround|without the app|without app|alternative|instead of)\b/.test(q)) {
    return 'workaround_problem';
  }
  if (/\b(how (?:do i|to) (?:replace|swap|install|unbolt|clear|reset|bleed|change|fix))\b/.test(q)) {
    return 'repair_procedure';
  }
  if (/^(should i|is it worth|better to|worth buying|buy or pass)\b/.test(q)) {
    return 'decision';
  }
  if (/\b(what happens if|what if|suppose|if i (?:drive|highway|park|leave|charge))\b/.test(q)) {
    return 'what_if';
  }
  if (/\b(how are we doing|status check|quick check|health check|hi|hello|hey)\b/.test(q)) {
    return 'status_check';
  }
  return 'explain_concept';
}

export function classifyCardRole(card = null) {
  const gist = String(card?.gist || '').trim();
  if (/^(match|replace|unbolt|install|remove|disconnect|torque|bleed|swap|clear|reset|splice)\b/i.test(gist)) {
    return 'repair_procedure';
  }
  if (/\b(symptom|cause|indicates|triggers|flags|exposes)\b/i.test(gist)) {
    return 'diagnostic';
  }
  return 'explanation';
}

export function detectMissingDiagnosticPrerequisite(ql = '', speechAct = 'explain_concept', telemetry = {}) {
  if (speechAct !== 'diagnose_cause') return null;
  for (const rule of DIAGNOSTIC_PREREQUISITES) {
    if (rule.re.test(ql)) {
      const m = telemetry[rule.requiredMetric];
      if (!m || m.source === 'missing') {
        return rule;
      }
    }
  }
  return null;
}

// Kimi K2.5 Dynamic Budget Toggle
export function computeToggleBudget(psychState = 'standard') {
  const fastStates = new Set(['crisis', 'repair', 'checkin', 'memory_log']);
  if (fastStates.has(psychState)) {
    return { mode: 'fast', maxTokens: 110, maxChars: 420, noThink: true };
  }
  return { mode: 'deep', maxTokens: 260, maxChars: 780, noThink: true };
}

export function gatherDistilledFactPacket({
  query = '',
  ql = '',
  slots = {},
  liveCtx = {},
  convMemory = {},
  weights = null,
  hits = [],
  psychState = 'standard',
  vinLedger = null,
  liveAnalysis = null,
  simulateSpeedFn = null
} = {}) {
  const cleanQl = String(ql || query || '').toLowerCase().trim();
  const snap = liveCtx.snap || null;

  // Slice 1: Hardware Truth & Premise Gate
  const chassis = resolveChassisTruth(liveCtx, slots, vinLedger);
  const premiseMismatch = detectPremiseMismatch(cleanQl, chassis);

  // Slice 2: Typed Telemetry Provenance + Scenario Override
  const scenario = extractHypotheticalScenario(cleanQl, slots, liveCtx);
  const telemetry = resolveTelemetryState(liveCtx, slots, vinLedger, scenario);

  // Slice 3: Speech-Act & Missing-Prerequisite Diagnostic Check
  const speechAct = classifyQuerySpeechAct(cleanQl, slots);
  const missingPrerequisite = detectMissingDiagnosticPrerequisite(cleanQl, speechAct, telemetry);

  // Slice 4: Unified Physics Speed Curve (honestly tracks whether SOH/SOC are live, saved, simulated, or assumed for example math)
  const calcSoh = telemetry.soh.value ?? 85;
  const calcSoc = telemetry.soc.value ?? 75;
  const mathAssumed = telemetry.soh.source === 'missing' || telemetry.soc.source === 'missing';
  const healthCapKwh = snap?.healthCapKwh ?? Math.round(chassis.nominalUsableKwh * (calcSoh / 100) * 100) / 100;
  const remainKwh = snap?.remainKwh ?? Math.max(0, Math.round((healthCapKwh * (calcSoc / 100) - chassis.reserveKwh) * 100) / 100);
  const effectiveTempF = scenario.simulatedTempF ?? telemetry.ambientF.value ?? 70;
  const hvacKw = effectiveTempF >= 85 ? 1.2 : (effectiveTempF <= 35 ? 2.6 : 0.3);

  let speedRows = null;
  if (typeof simulateSpeedFn === 'function') {
    try {
      const tbl = simulateSpeedFn({
        distanceMi: slots.miles || 25,
        remainKwh,
        healthCapKwh,
        reserveKwh: chassis.reserveKwh,
        socPct: calcSoc,
        gradePct: slots.gradePct ?? snap?.system1?.grade?.gradePct ?? 0,
        hvacKw,
        tempF: effectiveTempF,
        wetRoad: liveCtx.weather?.precipMm > 0.2 ? Math.min(1.5, 0.6 + liveCtx.weather.precipMm * 0.2) : 0,
        headwindMph: Number(liveCtx.weather?.windMph || 0) > 8 ? Math.round(Number(liveCtx.weather.windMph) * 0.5) : 0,
        spreadMv: telemetry.spread.value ?? 15,
        weights
      });
      if (Array.isArray(tbl) && tbl.length === 3 && tbl[0].whPerMi < tbl[1].whPerMi && tbl[1].whPerMi < tbl[2].whPerMi) {
        speedRows = tbl.map(r => ({
          mph: r.speedMph,
          whPerMi: Math.round(r.whPerMi),
          miPerKwh: Math.round((1000 / Math.max(100, r.whPerMi)) * 100) / 100,
          estMiles: Math.max(0, Math.round(((remainKwh * 1000) / Math.max(100, r.whPerMi)) * 10) / 10),
          arrivalSocPct: r.arrivalSocPct
        }));
      }
    } catch (e) {}
  }

  if (!speedRows) {
    const hvacWhPerMi = effectiveTempF >= 85 ? 24 : (effectiveTempF <= 35 ? 65 : 8);
    const baseWh = { 45: 205, 55: 255, 65: 320 };
    speedRows = [45, 55, 65].map(mph => {
      const whPerMi = Math.round(baseWh[mph] + hvacWhPerMi * (55 / mph));
      const miPerKwh = Math.round((1000 / whPerMi) * 100) / 100;
      const estMiles = Math.max(0, Math.round(remainKwh * miPerKwh * 10) / 10);
      return { mph, whPerMi, miPerKwh, estMiles };
    });
  }

  // Strictly LIVE safety interrupts only (never fire on missing sensors)
  const safetyInterrupts = [];
  if (telemetry.v12.source === 'live' && telemetry.v12.value <= 11.8) {
    safetyInterrupts.push(`Heads-up: Your 12V starter/computer battery is low at ${telemetry.v12.value.toFixed(1)}V. Charge or replace it soon so the car starts reliably.`);
  }
  if (telemetry.soc.source === 'live' && telemetry.soc.value <= 12) {
    safetyInterrupts.push(`Heads-up: Your main battery is very low (${telemetry.soc.value}%). Ease off the pedal and plug in soon.`);
  }
  if (telemetry.spread.source === 'live' && telemetry.spread.value >= 80) {
    safetyInterrupts.push(`Heads-up: One battery cell group is lagging (${telemetry.spread.value} mV spread) — avoid hard highway acceleration.`);
  }

  // Slice 5: Google-Style Stitched Atomic Evidence + Learned Real-World Facts + Toggle Budget
  const topVaultHits = (hits || [])
    .filter(h => h && h.score >= 0.26 && h.card)
    .slice(0, 6)
    .map(h => ({
      id: h.card.id,
      title: h.card.title,
      gist: h.card.gist,
      role: classifyCardRole(h.card),
      score: Math.round(h.score * 100) / 100
    }));

  const activeDtcCodes = Array.isArray(liveCtx.activeDtcs)
    ? liveCtx.activeDtcs.map(d => String(d?.code || d || '').toUpperCase()).filter(Boolean)
    : [];
  const searchEvidence = stitchSearchEvidence(query, (hits || []).filter(h => h && h.score >= 0.22), {
    maxNuggets: 7,
    maxBullets: 3,
    chassis: chassis.id,
    dtcCodes: activeDtcCodes
  });

  const skipLearned =
    isConversationalOrLowSignalQuery(query) ||
    ['repair', 'deep_dive', 'checkin', 'memory_log', 'frustration'].includes(psychState);
  const learnedMatches = skipLearned ? [] : retrieveLearnedFacts(query, chassis.id);
  const toggleBudget = computeToggleBudget(psychState);

  const vehicle = {
    year: slots.year || liveCtx.vehicleYear || (chassis.id === 'ze0_24' ? 2012 : 2015),
    packId: chassis.id,
    packLabel: snap?.packLabel || chassis.label,
    coolingType: chassis.cooling,
    cabinHeater: chassis.cabinHeater,
    soh: telemetry.soh.value,
    sohSource: telemetry.soh.source,
    bars: telemetry.soh.value !== null ? estimateLeafCapacityBars(telemetry.soh.value) : null,
    soc: telemetry.soc.value,
    socSource: telemetry.soc.source,
    hx: telemetry.hx.value,
    r0: telemetry.r0.value,
    spread: telemetry.spread.value,
    spreadSource: telemetry.spread.source,
    v12: telemetry.v12.value,
    v12Source: telemetry.v12.source,
    liveTempF: telemetry.packTemp.value,
    healthCapKwh,
    remainKwh,
    mathAssumed
  };

  const liveDiagnostics = {
    cellAnom: liveAnalysis?.cellAnom?.validCount > 0 ? liveAnalysis.cellAnom : null,
    dtcTriage: liveAnalysis?.dtcTriage?.totalCount > 0 ? liveAnalysis.dtcTriage : null,
    fraudAudit: (snap || (liveAnalysis?.fraudAudit?.riskScore >= 20)) ? (liveAnalysis?.fraudAudit || null) : null,
    sagHorizon: liveCtx.system1?.sag || snap?.system1?.sag || null,
    topHypotheses: Array.isArray(liveAnalysis?.hypotheses) ? liveAnalysis.hypotheses.slice(0, 3) : []
  };

  return {
    type: scenario.isHypothetical ? 'scenario_simulation' : 'general_grounded',
    psychState,
    speechAct,
    toggleBudget,
    hardwareTruth: { chassis, premiseMismatch },
    telemetry,
    missingPrerequisite,
    scenario: { ...scenario, effectiveTempF },
    vehicle,
    speedRows,
    safetyInterrupts,
    liveDiagnostics,
    memoryAndVault: {
      hasPreviousTurn: Boolean(convMemory?.lastFactPacket || convMemory?.lastAnswer),
      lastFactPacket: convMemory?.lastFactPacket || null,
      lastTopicQuery: convMemory?.lastTopicQuery || '',
      topVaultHits,
      searchEvidence,
      learnedMatches
    }
  };
}
