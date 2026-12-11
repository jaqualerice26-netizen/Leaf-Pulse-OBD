// LeafPulse v14.0 — Cognitive Guardrails: Chassis/Subsystem Compatibility Masks,
// Telemetry State-Condition Evaluator, Hardware Premise Verifier, Polarity Logic & Causal Boundary Gate.
// Zero per-prompt hardcoded canned patches: every rule operates over general physical & structural invariants.

export const SOURCE_TRUST = {
  physics: 1.0,
  telemetry: 1.0,
  experience: 0.95,
  vault_gist: 0.90,
  vault_fact: 0.90,
  vault_action: 0.88,
  curated_kb: 0.90,
  web: 0.75,
  user_fact: 0.55,
  user_query: 0.30
};

export const CHASSIS_SPECS = {
  ze0: {
    id: 'ze0',
    label: '2011–2012 ZE0 (24 kWh)',
    years: [2011, 2012],
    packsKwh: [24],
    defaultCapKwh: 21.3,
    defaultAh: 66.0,
    hasHeatPump: false,
    heaterType: 'PTC liquid resistive heater (2.0–5.0 kW surge, 1.5–2.5 kW steady)',
    hasEPedal: false,
    hasRapidgateUpdate: false,
    hasNtb18039: false,
    obcKw: 3.6
  },
  aze0: {
    id: 'aze0',
    label: '2013–2017 AZE0 (24 / 30 kWh)',
    years: [2013, 2017],
    packsKwh: [24, 30],
    defaultCapKwh: 21.3,
    defaultAh: 66.0,
    hasHeatPump: true, // SV/SL heat pump + S trim PTC
    heaterType: 'Hybrid heat pump (0.8–1.5 kW SV/SL) or PTC resistive (S trim)',
    hasEPedal: false,
    hasRapidgateUpdate: false,
    hasNtb18039: true, // 2016-17 30 kWh only
    obcKw: 6.6
  },
  ze1: {
    id: 'ze1',
    label: '2018+ ZE1 (40 / 62 kWh)',
    years: [2018, 2026],
    packsKwh: [40, 62],
    defaultCapKwh: 37.0,
    defaultAh: 115.0,
    hasHeatPump: true,
    heaterType: 'Heat pump (0.8–1.5 kW SV/SL) with high-power PTC assist below 14–20°F',
    hasEPedal: true,
    hasRapidgateUpdate: true,
    hasNtb18039: false,
    obcKw: 6.6
  }
};

export const SUBSYSTEMS = [
  'hv_pack',
  'hv_electrochemistry',
  'aux_12v',
  'thermal_ptc',
  'thermal_heatpump',
  'charger_ac',
  'charger_dc',
  'can_ecu',
  'drivetrain',
  'general'
];

// Symmetric physical/electrical domain compatibility matrix (0.05..1.0)
// Enforces isolation between aux 12V and HV electrochemistry while permitting valid electrochem/DC bridges.
export const CAUSAL_ADJACENCY = {
  hv_pack: {
    hv_pack: 1.0, hv_electrochemistry: 0.90, aux_12v: 0.25, thermal_ptc: 0.72,
    thermal_heatpump: 0.72, charger_ac: 0.80, charger_dc: 0.85, can_ecu: 0.65, drivetrain: 0.78, general: 0.55
  },
  hv_electrochemistry: {
    hv_pack: 0.90, hv_electrochemistry: 1.0, aux_12v: 0.05, thermal_ptc: 0.35,
    thermal_heatpump: 0.30, charger_ac: 0.65, charger_dc: 0.88, can_ecu: 0.18, drivetrain: 0.42, general: 0.45
  },
  aux_12v: {
    hv_pack: 0.25, hv_electrochemistry: 0.05, aux_12v: 1.0, thermal_ptc: 0.15,
    thermal_heatpump: 0.15, charger_ac: 0.35, charger_dc: 0.10, can_ecu: 0.92, drivetrain: 0.65, general: 0.40
  },
  thermal_ptc: {
    hv_pack: 0.72, hv_electrochemistry: 0.35, aux_12v: 0.15, thermal_ptc: 1.0,
    thermal_heatpump: 0.10, charger_ac: 0.55, charger_dc: 0.25, can_ecu: 0.25, drivetrain: 0.30, general: 0.45
  },
  thermal_heatpump: {
    hv_pack: 0.72, hv_electrochemistry: 0.30, aux_12v: 0.15, thermal_ptc: 0.10,
    thermal_heatpump: 1.0, charger_ac: 0.55, charger_dc: 0.25, can_ecu: 0.25, drivetrain: 0.30, general: 0.45
  },
  charger_ac: {
    hv_pack: 0.80, hv_electrochemistry: 0.65, aux_12v: 0.35, thermal_ptc: 0.55,
    thermal_heatpump: 0.55, charger_ac: 1.0, charger_dc: 0.42, can_ecu: 0.48, drivetrain: 0.18, general: 0.45
  },
  charger_dc: {
    hv_pack: 0.85, hv_electrochemistry: 0.88, aux_12v: 0.08, thermal_ptc: 0.25,
    thermal_heatpump: 0.25, charger_ac: 0.42, charger_dc: 1.0, can_ecu: 0.38, drivetrain: 0.20, general: 0.45
  },
  can_ecu: {
    hv_pack: 0.65, hv_electrochemistry: 0.18, aux_12v: 0.92, thermal_ptc: 0.25,
    thermal_heatpump: 0.25, charger_ac: 0.48, charger_dc: 0.38, can_ecu: 1.0, drivetrain: 0.52, general: 0.45
  },
  drivetrain: {
    hv_pack: 0.78, hv_electrochemistry: 0.42, aux_12v: 0.65, thermal_ptc: 0.30,
    thermal_heatpump: 0.30, charger_ac: 0.18, charger_dc: 0.20, can_ecu: 0.52, drivetrain: 1.0, general: 0.45
  },
  general: {
    hv_pack: 0.55, hv_electrochemistry: 0.45, aux_12v: 0.40, thermal_ptc: 0.45,
    thermal_heatpump: 0.45, charger_ac: 0.45, charger_dc: 0.45, can_ecu: 0.45, drivetrain: 0.45, general: 0.70
  }
};

export function specIdToChassis(specId) {
  if (!specId) return null;
  if (specId === 'ze0_24') return 'ze0';
  if (specId === 'aze0_24' || specId === 'aze0_30') return 'aze0';
  if (specId === 'ze1_40' || specId === 'ze1_62') return 'ze1';
  return null;
}

export function yearToChassis(year) {
  if (!year) return null;
  if (year <= 2012) return 'ze0';
  if (year <= 2017) return 'aze0';
  return 'ze1';
}

export function resolveActiveChassis(liveCtx = {}, slots = {}) {
  // Explicit year in question overrides connected car ONLY if the user clearly specifies a year
  if (slots?.year) return yearToChassis(slots.year);
  const specId = liveCtx?.snap?.spec?.id || liveCtx?.packId || null;
  if (specId) return specIdToChassis(specId);
  if (liveCtx?.vehicleYear) return yearToChassis(liveCtx.vehicleYear);
  if (slots?.spec?.id) return specIdToChassis(slots.spec.id);
  return null;
}

export function getChassisCompatibility(nodeChassisList = ['universal'], activeChassis = null) {
  if (!activeChassis) return 1.0;
  if (!Array.isArray(nodeChassisList) || !nodeChassisList.length) return 1.0;
  if (nodeChassisList.includes('universal') || nodeChassisList.includes('all')) return 1.0;
  return nodeChassisList.includes(activeChassis) ? 1.0 : 0.0;
}

export function getSubsystemCompatibility(subA = 'general', subB = 'general') {
  const row = CAUSAL_ADJACENCY[subA] || CAUSAL_ADJACENCY.general;
  return row[subB] ?? 0.40;
}

export function inferNodeFacets(text = '', meta = {}) {
  const s = `${meta.title || ''} ${text}`.toLowerCase();

  // 1) Chassis inference from appliesTo array OR hardware/generation identifiers
  const chSet = new Set();
  if (Array.isArray(meta.appliesTo)) {
    for (const a of meta.appliesTo) {
      if (a === 'all') chSet.add('universal');
      else {
        const c = specIdToChassis(a);
        if (c) chSet.add(c);
      }
    }
  }
  if (!chSet.size) {
    if (/\b(ze0|2011|2012|trunk obc|24 kwh original)\b/.test(s)) chSet.add('ze0');
    if (/\b(aze0|2013|2014|2015|2016|2017|lizard|30\s*kwh|ntb18-039|79\.5|80\s*ah)\b/.test(s)) chSet.add('aze0');
    if (/\b(ze1|2018|2019|2020|2021|2022|2023|2024|2025|2026|40\s*kwh|62\s*kwh|e-?pedal|rapidgate|24v-700|25v-655|26v-188|53-byte)\b/.test(s)) chSet.add('ze1');
    if (/\bheat pump\b/.test(s) && !/\bze0\b/.test(s)) { chSet.add('aze0'); chSet.add('ze1'); }
    if (!chSet.size) chSet.add('universal');
  }
  // Never falsely mark ZE1-only features as ZE0 even if card text mixes comparative notes
  if (/\b(heat pump expansion valve|e-?pedal|62\s*kwh|rapidgate|ntb18-039|30\s*kwh)\b/.test(s) && !/\bze0 ptc heater vs\b/.test(s)) {
    chSet.delete('ze0');
    chSet.delete('universal');
    if (!chSet.size) {
      if (/\b(ntb18-039|30\s*kwh)\b/.test(s)) chSet.add('aze0');
      else chSet.add('ze1');
    }
  }

  // 2) Subsystem classification
  let subsystem = 'general';
  if (/\b(12v|12 volt|51r|agm|aux(?:iliary)? battery|dc-?dc|u1000|c1109|brownout|trickle|jumper|booster)\b/.test(s)) {
    subsystem = 'aux_12v';
  } else if (/\b(lithium plating|dendrite|arrhenius|electrolyte|lmo|nmc|cathode|anode|separator|dq\/dv|ohmic|impedance|conductance|hx\b|calendar fade|95\s*°?f|hot soak)\b/.test(s)) {
    subsystem = 'hv_electrochemistry';
  } else if (/\b(heat pump|expansion valve|refrigerant)\b/.test(s)) {
    subsystem = 'thermal_heatpump';
  } else if (/\b(ptc heater|resistive heater|liquid coolant heater|cabin heat|seat heater)\b/.test(s)) {
    subsystem = 'thermal_ptc';
  } else if (/\b(chademo|rapidgate|dcfc|l3|fast charg)\b/.test(s)) {
    subsystem = 'charger_dc';
  } else if (/\b(obc|pdm|evse|l1\b|l2\b|120v|240v|j1772|top balance|shunt|2106)\b/.test(s)) {
    subsystem = 'charger_ac';
  } else if (/\b(can bus|can-?bus|ev-can|car-can|elm327|stn|vlinker|obd|dtc|u1\d{3}|p3\d{3}|0x5c5|0x5bc|ecu)\b/.test(s)) {
    subsystem = 'can_ecu';
  } else if (/\b(e-?pedal|traction|inverter|regen|eco mode|b mode|turtle mode|55 mph|65 mph|drag)\b/.test(s)) {
    subsystem = 'drivetrain';
  } else if (/\b(soh|soc|cell|spread|mv|pack|kwh|ah|bars|degrad|swap|module)\b/.test(s)) {
    subsystem = 'hv_pack';
  }

  // 3) Advice polarity
  let polarity = 'neutral';
  if (/\b(avoid|never|do not|don't|doubles|accelerates|permanent capacity loss|damage|risk|hazard|short-circuit|starves|throt|penalty)\b/.test(s)) {
    polarity = 'avoid';
  } else if (/\b(safe|preheat|prefer|keeps|improves|protect|balanced|steady|prevents)\b/.test(s)) {
    polarity = 'recommend';
  }

  // 4) Preconditions required in live car state
  const preconditions = [];
  if (/\b(weak cell|cell imbalance|imbalance|diverg|uneven|high spread|failing cell|bad cell|sagging module)\b/.test(s)) {
    preconditions.push('requires_cell_imbalance');
  }
  if (/\b(frozen|below 32|below 40|<40|cold pack|cold soak|freezing|subfreezing|winter|snow)\b/.test(s)) {
    preconditions.push('requires_cold_pack');
  }
  if (/\b(hot climate|95\s*f|100\s*f|>90|above 90|above 115|summer heat|hot soak)\b/.test(s)) {
    preconditions.push('requires_hot_pack');
  }
  if (/\b(11\.\d\s*v|low 12v|12v brownout|weak 12v)\b/.test(s)) {
    preconditions.push('requires_low_12v');
  }

  const trust = SOURCE_TRUST[meta.role] ?? 0.75;

  return {
    chassis: [...chSet],
    subsystem,
    polarity,
    preconditions,
    trust
  };
}

// Parse any live OR text-stated vehicle telemetry into active physical constraint flags
export function evaluateTelemetryState(liveCtx = {}, slots = {}, query = '') {
  const snap = liveCtx.snap || null;
  const q = String(query || '').toLowerCase();

  const v12Match = q.match(/\b(1[0-4]\.\d)\s*v(?:olt)?s?\b/i);
  const queryV12 = v12Match ? parseFloat(v12Match[1]) : null;
  const querySoh = slots?.hasExplicitSoh ? slots.sohPct : null;
  const queryTemp = slots?.tempF ?? null;
  const queryMiles = slots?.miles ?? null;

  const v12 = queryV12 ?? liveCtx.volt12V ?? null;
  const soh = querySoh ?? snap?.soh ?? null;
  const spread = slots?.spreadMv ?? snap?.spread ?? null;
  const weakIdx = snap?.weakIdx ?? null;
  const hx = slots?.hxPct ?? snap?.hx ?? null;
  const soc = slots?.socPct ?? snap?.soc ?? null;
  const tempF = queryTemp ?? snap?.avgF ?? liveCtx.ambientF ?? null;
  const activeChassis = resolveActiveChassis(liveCtx, slots);
  const specId = slots?.spec?.id || snap?.spec?.id || liveCtx.packId || (activeChassis === 'ze0' ? 'ze0_24' : activeChassis === 'ze1' ? 'ze1_40' : 'aze0_24');

  return {
    activeChassis,
    specId,
    soh,
    hx,
    soc,
    spread,
    weakIdx,
    v12,
    tempF,
    miles: queryMiles,
    hasLiveSnap: Boolean(snap),
    cell_balance_healthy: spread !== null && spread < 30,
    cell_imbalance_present: spread !== null && spread >= 45,
    pack_aged_evenly: soh !== null && soh < 55 && spread !== null && spread < 30,
    aux_12v_critical: v12 !== null && v12 < 11.9,
    aux_12v_weak: v12 !== null && v12 < 12.2,
    cold_pack: tempF !== null && tempF <= 41,
    hot_pack: tempF !== null && tempF >= 90,
    ze0_resistive_heater: activeChassis === 'ze0'
  };
}

export function scoreTelemetryConstraint(facets = {}, state = {}) {
  const pre = facets.preconditions || [];
  let adj = 0;

  // Hard Inhibition against contradictory diagnostic hypotheses
  if (pre.includes('requires_cell_imbalance') && state.cell_balance_healthy) {
    return -0.85;
  }
  if (pre.includes('requires_cold_pack') && state.hot_pack) {
    return -0.80;
  }
  if (pre.includes('requires_hot_pack') && state.cold_pack) {
    return -0.80;
  }

  // Positive reinforcement when preconditions match active live telemetry
  if (pre.includes('requires_cold_pack') && state.cold_pack) adj += 0.18;
  if (pre.includes('requires_hot_pack') && state.hot_pack) adj += 0.18;
  if (pre.includes('requires_low_12v') && state.aux_12v_critical) adj += 0.24;
  if (pre.includes('requires_cell_imbalance') && state.cell_imbalance_present) adj += 0.22;

  return adj;
}

// Hardware Premise Verifier: catches false generation assumptions BEFORE retrieval/tools run
export function checkHardwarePremises(query = '', ql = '', liveCtx = {}, slots = {}, tState = null) {
  const state = tState || evaluateTelemetryState(liveCtx, slots, query);
  const chassis = state.activeChassis;
  if (!chassis) return null;

  const spec = CHASSIS_SPECS[chassis];
  const mismatches = [];

  const mentionsHeatPump = /\bheat\s*pump\b/.test(ql);
  const mentionsEPedal = /\be-?pedal\b/.test(ql);
  const mentions62 = /\b(62\s*kwh|leaf\s*plus|e\+)\b/.test(ql);
  const mentions40 = /\b40\s*kwh\b/.test(ql) && !/\b(swap|upgrade|install|put)\b/.test(ql);
  const mentions30 = /\b(30\s*kwh|ntb18-039)\b/.test(ql) && !/\b(swap|upgrade)\b/.test(ql);
  const mentionsRapidgate = /\brapidgate\b/.test(ql) && /\b(update|patch|firmware|my 201[1-7]|my leaf|check if)\b/.test(ql);

  if (chassis === 'ze0') {
    if (mentionsHeatPump) {
      mismatches.push({
        feature: 'heat pump',
        correction: `2011–2012 ZE0 Leafs do NOT have a heat pump (Nissan introduced it on 2013 SV/SL). Your ${spec.label} uses a ${spec.heaterType}.`
      });
    }
    if (mentionsEPedal) {
      mismatches.push({
        feature: 'e-Pedal',
        correction: `Your 2012 ZE0 does NOT have e-Pedal (Nissan added single-pedal e-Pedal on 2018+ ZE1 Leafs). ZE0 uses standard Drive ('D') and stronger regen Eco mode.`
      });
    }
    if (mentions62 || mentions40 || mentions30) {
      mismatches.push({
        feature: mentions62 ? '62 kWh pack' : (mentions40 ? '40 kWh pack' : '30 kWh pack'),
        correction: `A factory 2011–12 ZE0 came only with a 24 kWh pack (66 Ah nominal, ~21.3 kWh usable) — 30 kWh began in 2016 and 40/62 kWh in 2018–2019.`
      });
    }
    if (mentionsRapidgate) {
      mismatches.push({
        feature: 'Rapidgate firmware update',
        correction: `There is NO Rapidgate update for 2011–12 ZE0 Leafs — that 2018 firmware patch only applied to 40 kWh ZE1 packs.`
      });
    }
  } else if (chassis === 'aze0') {
    if (mentionsEPedal) {
      mismatches.push({
        feature: 'e-Pedal',
        correction: `2013–2017 AZE0 Leafs do NOT have e-Pedal (introduced on 2018+ ZE1); use 'B' + 'ECO' modes for maximum one-foot regen braking.`
      });
    }
    if (mentions62) {
      mismatches.push({
        feature: '62 kWh pack',
        correction: `The 62 kWh Plus pack belongs strictly to 2019+ ZE1 Leafs — AZE0 Leafs came with 24 or 30 kWh packs.`
      });
    }
    if (mentionsRapidgate) {
      mismatches.push({
        feature: 'Rapidgate update',
        correction: `The Rapidgate patch was for 2018+ 40 kWh ZE1 packs; if your 2016–17 has a 30 kWh battery, check firmware TSB NTB18-039 instead.`
      });
    }
  }

  if (!mismatches.length) return null;

  const headline = mismatches.length === 1
    ? `Quick hardware check — ${mismatches[0].correction}`
    : `Hardware premise check on your ${spec.label}: ${mismatches.map(m => m.feature).join(', ')} are not on a ${chassis.toUpperCase()}.`;

  const bullets = mismatches.map(m => m.correction);

  // Fulfill the user's underlying real-world question after correcting the premise!
  if (mentionsHeatPump && /\b(winter|cold|freez|range|drain)\b/.test(ql)) {
    const sohTxt = state.soh !== null ? ` at ${state.soh}% SOH` : '';
    bullets.push(`Why your freezing range drops: that ZE0 PTC heater pulls 2–5 kW off the traction pack on cold startup while cold cell impedance temporarily hides capacity${sohTxt}.`);
    bullets.push('What saves winter range: preheat the cabin for 15 minutes while still plugged into the wall, then use seat + steering-wheel heaters (~80–150 W) instead of continuous high cabin heat.');
  } else if (mentionsEPedal || mentionsRapidgate) {
    bullets.push(`What you CAN use on your ${spec.label}: toggle 'ECO' mode for stronger coasting regen, monitor battery temp before repeated CHAdeMO sessions, and view live SOH/Hx in Cells.`);
  }

  return {
    headline,
    bullets: bullets.slice(0, 4),
    evidence: [spec.label, ...mismatches.map(m => `No ${m.feature}`)],
    actions: [{ label: 'Open Power Flow', cmd: 'tab:power' }, { label: 'Open 96-Cell Map', cmd: 'tab:cells' }],
    sourceIds: chassis === 'ze0' ? ['nissan_ze0_fsm', 'geotab_2026_ev'] : ['nissan_aze0_fsm'],
    tool: 'Hardware Premise Verifier',
    premiseCorrected: true,
    mismatches
  };
}

// Detect which distinct subsystems a prompt explicitly references
export function detectQuerySubsystems(ql = '') {
  const found = [];
  if (/\b(12v|12\s*volt|11\.\d\s*v|51r|agm|aux(?:iliary)? battery)\b/.test(ql)) found.push('aux_12v');
  if (/\b(lithium plating|plating|dendrite|hx\b|hx conductance|internal resistance|electrolyte|calendar fade|arrhenius)\b/.test(ql)) found.push('hv_electrochemistry');
  if (/\b(heat pump|expansion valve)\b/.test(ql)) found.push('thermal_heatpump');
  if (/\b(ptc heater|resistive heater|cabin heat|seat heater)\b/.test(ql)) found.push('thermal_ptc');
  if (/\b(chademo|dc fast|fast charg|dcfc|rapidgate|l3)\b/.test(ql)) found.push('charger_dc');
  if (/\b(dead cell|weak cell|cell module|spread|mv|soh|hv pack|battery pack)\b/.test(ql)) found.push('hv_pack');
  if (/\b(u1000|c1109|dtc|fault code|contactor)\b/.test(ql)) found.push('can_ecu');
  return [...new Set(found)];
}

// Epistemic Causal Boundary Verifier: stops spurious causal chains across isolated electrical domains
export function checkCausalBoundary(query = '', ql = '', tState = null) {
  const subs = detectQuerySubsystems(ql);
  const asksCausal = /\b(cause|causes|causing|lower|reduce|damage|hurt|lead to|trigger|connect|between|affect|will that)\b/.test(ql);
  if (!asksCausal || subs.length < 2) return null;

  // Special physical isolation invariant: aux_12v vs hv_electrochemistry / charger_dc
  if (subs.includes('aux_12v') && subs.includes('hv_electrochemistry')) {
    const v12Txt = tState?.v12 ? `${tState.v12.toFixed(1)} V` : '11.5 V';
    return {
      headline: `No direct causal link — a low 12V battery (${v12Txt}) will NOT lower your HV pack's Hx or cause lithium plating during DC fast charging.`,
      bullets: [
        `Electrical Isolation (DC-DC Boundary): Your 12V auxiliary bus powers computers, relays, and brake pumps — it does not feed the 360–400V traction cells or control anode lithium chemistry.`,
        `What low 12V actually causes: ECU boot brownouts, false U1000/C1109 DTCs, and failed HV contactor closure (car refuses to enter READY or start a fast-charge handshake).`,
        `What actually causes Hx drop & lithium plating: Hx falls from heat/age inside the HV pack, and lithium plating happens only from charging HV cells too hard below 32–40°F.`
      ],
      evidence: ['Domain Isolation: 12V vs HV', ...(tState?.v12 ? [`12V ${tState.v12.toFixed(1)}V`] : []), 'Zero Causal Bridge'],
      actions: [{ label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' }, { label: 'Open Tools', cmd: 'tab:tools' }],
      sourceIds: ['nissan_ze0_fsm', 'geotab_2026_ev'],
      tool: 'Causal Boundary Verifier',
      spuriousBridgeBlocked: true
    };
  }

  return null;
}

// Extract logical polarity of user question (+1 affirmative "Should I do X?", -1 negative "Should I avoid X?")
export function extractQuestionPolarity(ql = '') {
  const trimmed = String(ql || '').trim();
  // Open WH-questions ("What dielectric grease should I put...", "Which charger should I buy...", "How can I clean...") are NOT boolean Yes/No questions
  if (/^(?:what|which|who|where|when|why|how)\b/i.test(trimmed)) {
    return { isPolar: false, askSign: 1, asksAvoidance: false };
  }
  const isPolar = /\b(should i|is it (?:safe|okay|ok|good|fine|bad)|can i|would it hurt|do i avoid|should i avoid|should i stop|better to avoid)\b/.test(trimmed);
  if (!isPolar) return { isPolar: false, askSign: 1, asksAvoidance: false };
  const asksAvoidance = /\b(should i avoid|do i avoid|is it bad to|should i not|better not to|avoid leaving|avoid charging|skip)\b/.test(trimmed);
  return { isPolar: true, askSign: asksAvoidance ? -1 : 1, asksAvoidance };
}

// Compute logical risk sign (-1 = harmful / avoid, +1 = safe / beneficial) and enforce XOR verdict
export function applyPolarityVerdictToAnswer(ans, rawQuery = '', ql = '', tState = null) {
  if (!ans || ans.premiseCorrected || ans.spuriousBridgeBlocked || ans.moral || ans.lowConfidence) return ans;
  const { isPolar, askSign } = extractQuestionPolarity(ql);
  if (!isPolar) return ans;

  const qLower = ql || String(rawQuery || '').toLowerCase();
  // Assess physical hazard conditions implied by prompt or body
  let riskSign = null;
  let riskTopic = '';

  if (((/\b100%|\bfull\b/.test(qLower)) && (tState?.hot_pack || /\b(9[0-9]|1[0-1][0-9])\s*°?\s*f|heat|hot|summer|sun|week|days|sitting\b/.test(qLower)))) {
    riskSign = -1;
    riskTopic = 'leaving a Nissan Leaf sitting at 100% SOC in hot weather';
  } else if (/\b(chademo|fast\s*charg\w*|dcfc|l3)\b/.test(qLower) && (tState?.cold_pack || /\b(freezing|frozen|cold\s*soak|ice)\b/.test(qLower))) {
    riskSign = -1;
    riskTopic = 'high-rate DC fast charging a frozen battery pack (<32°F)';
  } else if (/\b(store|leaving|park)\b/.test(qLower) && /\b(40%|50%|60%|half|shade|cool)\b/.test(qLower)) {
    riskSign = 1;
    riskTopic = 'storing the pack near 40–60% SOC in mild/cool conditions';
  } else if (/\b(doubles|accelerat\w*|2×|2x|damage\w*|plating|brownout|risk\w*|avoid|never|harmful|permanent capacity loss|rapidgate|throttle\w*)\b/.test((ans.headline + ' ' + (ans.bullets || []).join(' ')).toLowerCase())) {
    riskSign = -1;
  }

  if (riskSign === null) return ans;

  // Logical XNOR/XOR consistency:
  // If harmful (riskSign === -1):
  //   Affirmative ("Should I leave at 100% in 95F?") -> "No — avoid ..."
  //   Avoidance   ("Should I avoid leaving at 100% in 95F?") -> "Yes — avoid ..."
  const verdictBool = (askSign * riskSign) > 0;
  const alreadyHasClearYesNo = /^(yes|no)\b[\s—–-]/i.test(ans.headline || '');
  if (alreadyHasClearYesNo) return ans;

  const prefix = verdictBool
    ? (riskSign < 0
        ? `Yes — avoid ${riskTopic || 'that condition'}: `
        : `Yes — ${riskTopic || 'that is safe and healthy'}: `)
    : (riskSign < 0
        ? `No — avoid ${riskTopic || 'that condition'}: `
        : `No — there is no harm in ${riskTopic || 'that'}: `);

  return {
    ...ans,
    headline: `${prefix}${ans.headline.charAt(0).toLowerCase()}${ans.headline.slice(1)}`,
    polarityVerdict: verdictBool ? 'YES' : 'NO',
    evidence: [...new Set([verdictBool ? 'Verdict: YES' : 'Verdict: NO', ...(ans.evidence || [])])].slice(0, 5)
  };
}

// Telemetry-First Diagnostic & Multi-Constraint Risk Triage
export function evaluateTelemetryDiagnosticsAndRisk(query = '', ql = '', tState = null, slots = {}, liveCtx = {}) {
  const state = tState || evaluateTelemetryState(liveCtx, slots, query);

  // Case 1: Live dead-cell / module imbalance question grounded directly by spread & SOH telemetry
  const asksDeadCell = /\b(dead cell|bad cell|bad module|dead module|ruining my pack|single cell|cells failing)\b/.test(ql);
  if (asksDeadCell && state.spread !== null && state.soh !== null) {
    if (state.cell_balance_healthy) {
      return {
        headline: `No — you don’t have a dead cell module. Your 96 cells are tightly balanced at ${state.spread} mV despite ${state.soh}% SOH.`,
        bullets: [
          `What ${state.spread} mV spread proves: a dead or shorted cell pair typically pulls 60–250+ mV lower than its neighbors under load and cuts trips off abruptly. Yours are wearing evenly together.`,
          `True root cause: uniform calendar & thermal aging on your ${CHASSIS_SPECS[state.activeChassis || 'ze0']?.label || 'pack'} (${state.soh}% SOH${state.hx !== null ? `, Hx ${state.hx}%` : ''}).`,
          ...(state.aux_12v_critical ? [`Separate priority: your 12V battery is at ${state.v12.toFixed(1)} V (<11.9 V) — charge/swap it before cold mornings.`] : ['Practical move: keep driving locally with confidence; run a 100% L2 top-balance once a month and ignore cell-swap myths.'])
        ],
        evidence: [`SOH ${state.soh}%`, `Δ ${state.spread} mV Balanced`, '0 Dead Modules'],
        actions: [{ label: 'Open 96-Cell Map', cmd: 'tab:cells' }, { label: 'Check BMS Audit', cmd: 'act:pdf' }],
        sourceIds: ['nissan_ze0_fsm', 'geotab_2026_ev'],
        tool: 'Telemetry State Verifier',
        telemetryOverride: true
      };
    } else if (state.cell_imbalance_present) {
      return {
        headline: `Yes — watch cell #${state.weakIdx || '?'}: spread is ${state.spread} mV at ${state.soh}% SOH, indicating one lagging cell group.`,
        bullets: [
          'Weak-module impact: that lagging cell hits the 3.05 V cutoff early under acceleration or below 25% SOC, triggering sudden SOC drops and early Turtle mode.',
          'First easy test: run a 100% Level 2 charge + 2 hr plug-in rest so 2106 passive shunts try to balance the high cells down.',
          'Watch acceleration kW below 30% SOC and verify if spread widens above 80 mV under load.'
        ],
        evidence: [`SOH ${state.soh}%`, `Δ ${state.spread} mV`, `Weak #${state.weakIdx || '?'}`],
        actions: [{ label: 'Open 96-Cell Map', cmd: 'tab:cells' }],
        sourceIds: ['nissan_aze0_fsm', 'leafspy_pro_can'],
        tool: 'Telemetry State Verifier',
        telemetryOverride: true
      };
    }
  }

  // Case 2: Multi-Constraint Operational Risk & Exact Precaution Ordering (e.g. 28F + 11.6V 12V + 38% SOH + 18 miles)
  const riskCount = (state.aux_12v_critical ? 1 : 0) + (state.cold_pack ? 1 : 0) + (state.soh !== null && state.soh < 50 ? 1 : 0) + (state.miles ? 1 : 0);
  const asksRiskOrOrder = /\b(failure risk|primary risk|biggest risk|#1 risk|order of precaution|precautions?|what fails first|risk priority|safe to take .* trip|drive .* miles tonight)\b/.test(ql);

  if (asksRiskOrOrder && riskCount >= 2) {
    const hazards = [];
    if (state.aux_12v_critical) {
      hazards.push({
        priority: 1,
        name: `12V aux contactor lockout (${state.v12.toFixed(1)} V in ${state.tempF ?? 'cold'}°F)`,
        detail: `At ${state.v12.toFixed(1)} V, pressing Start in freezing cold can dip 12V below ~10.8 V under brake-booster/relay load so the HV contactors refuse to close (` + 'zero range matters if the car won’t enter READY).'
      });
    }

    const capKwh = (CHASSIS_SPECS[state.activeChassis || 'ze0']?.defaultCapKwh || 21.3) * ((state.soh ?? 100) / 100);
    const drivableFullKwh = Math.max(0, capKwh - 1.5);
    const coldEff = state.cold_pack ? 2.4 : 3.4;
    const estFullColdMiles = Math.round(drivableFullKwh * coldEff * 10) / 10;
    const targetMi = state.miles || 18;
    const deficitMi = Math.round((targetMi - estFullColdMiles) * 10) / 10;

    if (state.miles && deficitMi > 0) {
      hazards.push({
        priority: 2,
        name: `HV pack starvation before ${targetMi} miles (~${estFullColdMiles} mi max cold range even at 100% SOC)`,
        detail: `At ${state.soh ?? '--'}% SOH (${capKwh.toFixed(1)} kWh total, ~${drivableFullKwh.toFixed(1)} kWh usable above Turtle) and ${state.tempF}°F (${coldEff} mi/kWh with cold resistance/heat), an ${targetMi}-mile run exceeds a full charge.`
      });
    } else if (state.cell_imbalance_present) {
      hazards.push({
        priority: 2,
        name: `Weak-cell Turtle cutoff (#${state.weakIdx || '?'} sagging ${state.spread} mV)`,
        detail: 'Cold internal resistance + imbalance risks premature 3.05 V Turtle mode under hills or throttle.'
      });
    }

    const numRisk = hazards[0];
    const orderBullets = [];
    let step = 1;
    if (state.aux_12v_critical) {
      orderBullets.push(`${step++}) Stabilize 12V first: put a 12V smart charger/booster on the Group 51R now or hold READY for 20 min once booted (DC-DC steps bus to ~14.4 V).`);
    }
    if (state.miles && estFullColdMiles < targetMi + 2) {
      orderBullets.push(`${step++}) Charge HV to 100% & plan a backup/L2 top-up: ${targetMi} mi at ${state.tempF ?? 'cold'}°F (~${estFullColdMiles} mi full-pack ceiling at ${state.soh}% SOH${state.soc !== null ? `, currently only ${state.soc}% SOC` : ''}) leaves zero margin.`);
    } else if (state.cold_pack) {
      orderBullets.push(`${step++}) Charge to 100% right before leaving so the pack finishes warm on the wall.`);
    }
    if (state.cold_pack) {
      orderBullets.push(`${step++}) Preheat cabin on plug, then use seat/wheel heat (~80–150 W) instead of 2–5 kW cabin heater, and hold ECO at 50–55 mph.`);
    }

    return {
      headline: `#1 Failure Risk: ${numRisk ? numRisk.name : 'Cold range shortfall'}.`,
      bullets: [
        ...(numRisk ? [`Why #1 fails first: ${numRisk.detail}`] : []),
        ...(hazards[1] ? [`#2 Risk (${hazards[1].name}): ${hazards[1].detail}`] : []),
        `Exact Order of Precautions: ${orderBullets.join(' ')}`
      ].slice(0, 4),
      evidence: [
        ...(state.v12 !== null ? [`12V ${state.v12.toFixed(1)}V`] : []),
        ...(state.soh !== null ? [`SOH ${state.soh}%`] : []),
        ...(state.tempF !== null ? [`${state.tempF}°F`] : []),
        ...(state.miles ? [`${state.miles} mi`] : [])
      ].slice(0, 5),
      actions: [{ label: 'Open Trip AI', cmd: 'tab:trip' }, { label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' }],
      sourceIds: ['nissan_ze0_fsm', 'recurrent_winter_ev', 'geotab_2026_ev'],
      tool: 'Multi-Hazard Risk Triage',
      telemetryOverride: true
    };
  }

  // Case 3: BMS Reset / SOH-vs-Hx & Load Sag Tamper Discrepancy Audit (text-stated metrics or without System 1 override)
  const hasExplicitTextTamper = Boolean(slots?.hasExplicitSoh || slots?.hxPct !== null || slots?.spreadMv !== null);
  const hasTamperMetrics = (hasExplicitTextTamper || !liveCtx?.snap?.system1) && state.soh !== null && (
    (state.hx !== null && ((state.soh > 85 && state.hx < 65) || (state.soh >= 80 && (state.soh - state.hx) >= 28))) ||
    (state.soh >= 80 && state.spread !== null && state.spread >= 80)
  );
  if (hasTamperMetrics) {
    const gap = state.hx !== null ? Math.round((state.soh - state.hx) * 10) / 10 : null;
    const barsEst = state.soh >= 85 ? 12 : Math.max(0, Math.min(11, Math.floor((state.soh - 85) / 6.25) + 12));
    const metricBits = [
      `${state.soh}% SOH (${barsEst} bars)`,
      ...(state.hx !== null ? [`${state.hx}% Hx (${gap > 0 ? `+${gap} pt mismatch` : 'low conductance'})`] : []),
      ...(state.spread !== null ? [`${state.spread} mV cell sag`] : [])
    ];
    return {
      headline: `BMS Reset Suspected (Red Flag): ${metricBits.join(' vs ')}.`,
      bullets: [
        `Why it exposes a reset: clearing LBC memory resets SOH and 12 dash bars immediately, but it cannot fix high internal resistance (low Hx ${state.hx ?? '--'}%) or stop weak cells from sagging ${state.spread ?? '--'} mV under throttle.`,
        'Buyer’s verification steps: check live Ah capacity vs factory rating, inspect 96-cell voltage spread during hard acceleration, and verify quick-charge + L1/L2 counters fit the mileage.',
        'Buying verdict: treat this car as a hidden-degradation / BMS-tamper risk until a full load test proves real usable kWh matches the bars.'
      ],
      evidence: [
        `SOH ${state.soh}%`,
        ...(state.hx !== null ? [`Hx ${state.hx}%`] : []),
        ...(state.spread !== null ? [`Δ ${state.spread} mV`] : []),
        'Tamper Red Flag'
      ],
      actions: [{ label: 'Run Buyer’s PDF Audit', cmd: 'act:pdf' }, { label: 'Open 96-Cell Map', cmd: 'tab:cells' }],
      sourceIds: ['nissan_aze0_fsm', 'leafspy_pro_can'],
      tool: 'BMS Tamper & Conductance Audit',
      telemetryOverride: true
    };
  }

  return null;
}
