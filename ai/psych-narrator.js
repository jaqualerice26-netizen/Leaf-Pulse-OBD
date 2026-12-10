// LeafPulse v15.0 — 10-Archetype Psychological Router & Dual-Audience Narrator (ai/psych-narrator.js)
// Separates Plain-English Human Meaning ("what happens & why it matters") from Power-User Technical Breakdown.

import { estimateLeafCapacityBars } from './intent-router.js';

export function clipClean(raw = '', maxLen = 220) {
  const txt = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!txt || txt.length <= maxLen) return txt;
  const sub = txt.slice(0, maxLen);
  const sentEnd = Math.max(sub.lastIndexOf('. '), sub.lastIndexOf('! '), sub.lastIndexOf('? '));
  if (sentEnd >= Math.floor(maxLen * 0.55)) {
    return sub.slice(0, sentEnd + 1).trim();
  }
  const lastSpace = sub.lastIndexOf(' ');
  return (lastSpace > 20 ? sub.slice(0, lastSpace) : sub).replace(/[,;:\-]+$/, '').trim() + '…';
}

const JARGON_SCRUB_MAP = [
  [/\bworst-5%\s*CVaR\s*floor\s*([0-9.]+%)/gi, 'worst-case battery reserve ($1)'],
  [/\bCVaR\b/gi, 'worst-case reserve'],
  [/\bR0\s*\d+\s*mΩ/gi, 'high internal battery resistance'],
  [/\bHx\s*[0-9.]+%/gi, 'battery power-delivery health'],
  [/\bΔ\s*\d+\s*mV\b/gi, 'cell balance'],
  [/\bISO-TP\b/gi, 'diagnostic protocol'],
  [/\bPIDs?\b/gi, 'sensor readings']
];

export function stripJargonForPlainEnglish(text = '') {
  let out = String(text || '');
  for (const [re, rep] of JARGON_SCRUB_MAP) {
    out = out.replace(re, rep);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function isPlainEnglishRepairQuery(ql = '') {
  const q = String(ql || '').toLowerCase().trim();
  if (!q) return false;
  return (
    /\b(plain\s*english|in\s+english|eli5|explain\s+like\s+i'?m\s*5|dumb\s+it\s+down|layman|non[\s-]?technical|simpler|simplify|translate\s+that|break\s+(?:that|this|it)\s+down)\b/.test(q) ||
    /^(?:what\s+does\s+(?:that|this|it)\s+mean|what\s+do\s+(?:those|these)\s+numbers\s+mean|what\s+is\s+(?:hx|r0|cvar|soh|soc|ptc|chademo|rapidgate)\s*\??)\s*\??$/.test(q)
  );
}

export function isTechnicalDeepDiveQuery(ql = '') {
  const q = String(ql || '').toLowerCase().trim();
  return /\b(technical\s+(?:details?|breakdown|version)|go\s+deeper|deep\s+dive|raw\s+numbers|show\s+(?:the\s+)?math|i2r|i\^2r|equations?|physics\s+behind)\b/.test(q);
}

// 10 Human Interaction Archetypes
export function classifyPsychState(query = '', ql = '', liveCtx = {}, convMemory = {}) {
  const q = String(ql || query || '').toLowerCase().trim();

  if (isPlainEnglishRepairQuery(q)) return 'repair';
  if (isTechnicalDeepDiveQuery(q)) return 'deep_dive';

  // 1. Acute Stress / Crisis Mode
  if (/\b(turtle\s*mode|just\s+came\s+on|stranded|won'?t\s+(?:start|go\s+into\s+ready|move|charge)|red\s+warning|broke\s+down|limp\s*mode|emergency|help\s+me)\b/.test(q)) {
    return 'crisis';
  }
  // 2. Frustration / Emotional Venting
  if (/\b(this\s+sucks|horrible|useless|not\s+making\s+(?:any\s+)?sense|makes?\s+no\s+sense|sick\s+of|hate\s+this|you'?re\s+wrong|terrible\s+answer)\b/.test(q)) {
    return 'frustration';
  }
  // 3. Skepticism / Disagreement & Verification
  if (/\b(are\s+you\s+sure|doesn'?t\s+add\s+up|dash\s+says|gom\s+says|prove\s+it|why\s+did\s+you\s+say|contradict)\b/.test(q)) {
    return 'skepticism';
  }
  // 4. Teaching / Memory & Partnership
  if (/^(remember|log\s+this|note\s+that|save\s+that|i\s+just\s+(?:put|installed|replaced|changed|averaged))\b/.test(q)) {
    return 'memory_log';
  }
  // 5. Hypothetical / Mental Simulation ("What happens if I highway drive on hot summer day")
  if (/\b(what\s+happens\s+if|what\s+if|suppose|if\s+i\s+(?:drive|highway|park|leave|charge|run)|on\s+a?\s*(?:hot|summer|cold|winter|freezing|snowy)\s+day)\b/.test(q) &&
      !/\b(make\s+it\s+to|reach|arrive)\b/.test(q)) {
    return 'hypothetical';
  }
  // 6. Decision / Trade-Off Crossroads
  if (/^(should\s+i|is\s+it\s+worth|better\s+to|80%\s+or\s+100%|fast\s+charge\s+or|l1\s+or\s+l2)\b/.test(q)) {
    return 'decision';
  }
  // 7. Ambient Check-In / Reassurance Seeking
  if (/\b(how\s+are\s+we\s+doing|should\s+i\s+worry|quick\s+check|health\s+check|am\s+i\s+okay|is\s+my\s+(?:car|battery|pack)\s+(?:ok|okay|fine))\b/.test(q)) {
    return 'checkin';
  }
  // 8. Mystery-Solving / Diagnostic Detective
  if (/^(why\s+(?:won'?t|isn'?t|is|did|does)|do\s+i\s+have\s+a\s+dead\s+cell|what'?s\s+wrong|diagnose)\b/.test(q)) {
    return 'diagnostic';
  }
  return 'standard';
}

export function extractHypotheticalScenario(ql = '', slots = {}, liveCtx = {}) {
  const q = String(ql || '').toLowerCase();
  const isSummerHot = /\b(hot\s+summer|summer\s+(?:day|heat|drive|driving)|heat\s*wave|9[0-9]\s*°?f|10[0-9]\s*°?f|very\s+hot|scorching)\b/.test(q);
  const isWinterCold = /\b(cold\s+winter|winter\s+(?:day|drive|driving)|freezing|subzero|snow|icy|blizzard)\b/.test(q);
  const isHighway = /\b(highway|freeway|interstate|65\s*mph|70\s*mph|fast\s+road)\b/.test(q);
  const hasExplicitDest = Boolean(slots.matchedPin || slots.miles || /\b(make\s+it\s+to|reach|arrive\s+at|trip\s+to)\b/.test(q));

  let simulatedTempF = slots.tempF ?? null;
  let weatherLabel = null;
  if (isSummerHot) {
    simulatedTempF = simulatedTempF ?? 95;
    weatherLabel = `${simulatedTempF}°F Hot Summer`;
  } else if (isWinterCold) {
    simulatedTempF = simulatedTempF ?? 25;
    weatherLabel = `${simulatedTempF}°F Freezing Winter`;
  }

  const isHypothetical = Boolean(
    !hasExplicitDest &&
    (/\b(what\s+happens\s+if|what\s+if|suppose|if\s+i\s+(?:highway|drive|park|leave|charge)|on\s+a?\s*(?:hot|summer|cold|winter|freezing)\s+day)\b/.test(q) ||
      isSummerHot || isWinterCold)
  );

  return {
    isHypothetical,
    isSummerHot,
    isWinterCold,
    isHighway,
    hasExplicitDest,
    simulatedTempF,
    weatherLabel,
    speedMph: slots.speedMph || (isHighway ? 65 : 55)
  };
}

export function collectSafetyInterrupts(liveCtx = {}) {
  const alerts = [];
  const snap = liveCtx.snap || null;
  const v12 = liveCtx.volt12V ?? null;
  if (v12 !== null && Number.isFinite(v12) && v12 <= 11.8) {
    alerts.push(`Heads-up: Your 12V starter/computer battery is low at ${v12.toFixed(1)}V. Charge or replace it soon so the car doesn't refuse to turn on or throw false dashboard warnings.`);
  }
  if (snap && snap.soc !== null && snap.soc <= 12) {
    alerts.push(`Heads-up: Your main battery is very low (${snap.soc}%). Ease off the pedal and plug in soon before power gets limited.`);
  }
  if (snap && snap.spread !== null && snap.spread >= 80) {
    alerts.push(`Heads-up: One battery cell group is lagging behind the rest (${snap.spread} mV spread) — avoid hard highway acceleration.`);
  }
  return alerts;
}

export function buildScenarioFactPacket(scenario, liveCtx = {}, slots = {}) {
  const snap = liveCtx.snap || null;
  const s1 = liveCtx.system1 || snap?.system1 || null;
  const yr = liveCtx.vehicleYear || slots.year || 2012;
  const packId = snap?.spec?.id || slots.spec?.id || (yr <= 2012 ? 'ze0_24' : 'aze0_24');
  const isPassivelyCooled = true; // All Nissan Leafs use passive air cooling
  const soh = snap?.soh ?? slots.sohPct ?? 100;
  const soc = snap?.soc ?? slots.socPct ?? 75;
  const hx = snap?.hx ?? null;
  const r0 = s1?.ecm?.r0Mohm ? Math.round(s1.ecm.r0Mohm) : null;
  const spread = snap?.spread ?? null;
  const v12 = liveCtx.volt12V ?? null;

  const nominalUsableKwh = packId === 'ze1_62' ? 56.0 : packId === 'ze1_40' ? 36.0 : packId === 'aze0_30' ? 27.5 : 21.3;
  const healthCapKwh = snap?.healthCapKwh ?? Math.round(nominalUsableKwh * (soh / 100) * 100) / 100;
  const reserveKwh = snap?.spec?.reserveKwh ?? 1.3;
  const remainKwh = snap?.remainKwh ?? Math.max(0, Math.round((healthCapKwh * (soc / 100) - reserveKwh) * 100) / 100);

  // Unified physics Wh/mi across 45 / 55 / 65 mph under the scenario's ambient temp
  const tempF = scenario.simulatedTempF ?? snap?.avgF ?? 70;
  const hvacWhPerMi = tempF >= 85 ? 24 : (tempF <= 35 ? 65 : 8);
  const baseWh = { 45: 205, 55: 255, 65: 320 };
  const speedRows = [45, 55, 65].map(mph => {
    const whPerMi = Math.round(baseWh[mph] + hvacWhPerMi * (55 / mph));
    const miPerKwh = Math.round((1000 / whPerMi) * 100) / 100;
    const estMiles = Math.max(0, Math.round(remainKwh * miPerKwh * 10) / 10);
    return { mph, whPerMi, miPerKwh, estMiles };
  });

  const safetyInterrupts = collectSafetyInterrupts(liveCtx);

  return {
    type: 'scenario_simulation',
    scenario,
    vehicle: {
      year: yr,
      packId,
      packLabel: snap?.packLabel || `${yr} Nissan Leaf`,
      coolingType: isPassivelyCooled ? 'passive air-cooled (no liquid cooling)' : 'active',
      soh,
      bars: estimateLeafCapacityBars(soh),
      hx,
      r0,
      spread,
      soc,
      healthCapKwh,
      remainKwh,
      v12
    },
    speedRows,
    safetyInterrupts
  };
}

export function renderDualLayerScenarioResponse(packet, psychState = 'hypothetical') {
  const { scenario, vehicle, speedRows, safetyInterrupts } = packet;
  const r55 = speedRows[1];
  const r65 = speedRows[2];
  const extraBurnPct = Math.round(((r65.whPerMi - r55.whPerMi) / r55.whPerMi) * 100);

  let headline = '';
  let plainEnglish = '';
  let whyItMatters = '';
  let actionLever = '';

  if (scenario.isSummerHot && scenario.isHighway) {
    headline = `Highway driving on a hot summer day (${scenario.simulatedTempF}°F) drains your ${vehicle.packLabel} much faster and heats up the battery.`;
    plainEnglish = `Think of your Leaf's battery like an older phone battery in the summer sun: pushing 65 MPH with the A/C running pulls heavy power nonstop, and because your Leaf has no cooling fan or liquid chiller for its battery, heat gets trapped inside the pack. Going 65 MPH burns about ${extraBurnPct}% more energy every mile than 55 MPH.`;
    whyItMatters = vehicle.soh < 60
      ? `For your car right now: with ${vehicle.soh}% battery health and ${vehicle.soc}% charge left, you only have about ${vehicle.remainKwh.toFixed(1)} kWh of usable energy — roughly ${Math.round(r65.estMiles)}–${Math.round(r55.estMiles)} highway miles before you need a plug.`
      : `For your car right now: at ${vehicle.soc}% charge, expect roughly ${Math.round(r65.estMiles)} miles at 65 MPH versus ${Math.round(r55.estMiles)} miles at 55 MPH.`;
    actionLever = `What to do: Cruise closer to 55–58 MPH instead of 65+, and avoid DC fast-charging right after a hot highway run while the pack is heat-soaked.`;
  } else if (scenario.isWinterCold) {
    headline = `Freezing weather (${scenario.simulatedTempF}°F) cuts your ${vehicle.packLabel} range by roughly 30–35%.`;
    plainEnglish = `Cold lithium cells get sluggish and resist electricity flow, while the cabin heater pulls as much power as driving up a steady hill. At ${vehicle.soc}% charge (${vehicle.soh}% battery health), you have roughly ${Math.round(r65.estMiles)}–${Math.round(r55.estMiles)} real miles available.`;
    whyItMatters = `Your battery's internal resistance rises in the cold, so hard acceleration will make your charge percentage drop suddenly.`;
    actionLever = `What to do: Warm up the cabin while still plugged into the wall, use the heated seats/steering wheel instead of blasting cabin heat, and drive smoothly.`;
  } else {
    headline = `At ${scenario.speedMph} MPH in ${scenario.simulatedTempF ?? 70}°F weather, your ${vehicle.packLabel} burns ~${r65.whPerMi} Wh/mi (${r65.miPerKwh} mi/kWh).`;
    plainEnglish = `Wind resistance grows rapidly above 55 MPH — driving 65 MPH uses about ${extraBurnPct}% more battery per mile than 55 MPH. At ${vehicle.soc}% charge, that translates to roughly ${Math.round(r65.estMiles)} miles at 65 MPH vs. ${Math.round(r55.estMiles)} miles at 55 MPH.`;
    whyItMatters = vehicle.spread !== null && vehicle.spread <= 30
      ? `Good news on your pack: your cell balance (${vehicle.spread} mV) is even, so range loss comes from normal age (${vehicle.soh}% health), not a single dead cell.`
      : `Watch your gauge closely below 20% charge, as worn packs sag faster under highway load.`;
    actionLever = `What to do: Drop speed from 65 to 55 MPH whenever you need extra buffer.`;
  }

  const technicalBullets = [
    `Simulated Conditions: ${scenario.weatherLabel || `${scenario.simulatedTempF ?? 70}°F ambient`} · ${vehicle.packLabel} (${vehicle.coolingType}).`,
    `Unified Speed Energy Curve: 45 mph -> ${speedRows[0].whPerMi} Wh/mi (~${speedRows[0].estMiles} mi) · 55 mph -> ${r55.whPerMi} Wh/mi (~${r55.estMiles} mi) · 65 mph -> ${r65.whPerMi} Wh/mi (~${r65.estMiles} mi).`,
    `Pack Telemetry: SOH ${vehicle.soh}% (${vehicle.bars} bars)${vehicle.hx !== null ? ` · Hx ${vehicle.hx}%` : ''}${vehicle.r0 !== null ? ` · R0 ${vehicle.r0} mΩ (higher I²R heat under sustained load)` : ''}${vehicle.spread !== null ? ` · Cell spread Δ ${vehicle.spread} mV` : ''}.`
  ];

  const bullets = [
    plainEnglish,
    whyItMatters,
    actionLever,
    ...(safetyInterrupts.slice(0, 1))
  ].filter(Boolean);

  return {
    headline,
    plainEnglish,
    whyItMatters,
    actionLever,
    technicalBullets,
    safetyInterrupts,
    psychState,
    bullets: bullets.slice(0, 4),
    evidence: [
      `Sim ${scenario.simulatedTempF ?? 70}°F`,
      `SOC ${vehicle.soc}%`,
      `SOH ${vehicle.soh}%`,
      ...(vehicle.hx !== null ? [`Hx ${vehicle.hx}%`] : []),
      ...(vehicle.spread !== null ? [`Δ ${vehicle.spread} mV`] : []),
      ...(vehicle.v12 !== null ? [`12V ${vehicle.v12.toFixed(1)}V`] : [])
    ],
    actions: [
      { label: 'Plain English', cmd: 'ask:What does this mean in plain English?' },
      { label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }
    ],
    tool: 'Scenario Physics + Human Narrator',
    lowConfidence: false,
    needsWebGrounding: false
  };
}

export function renderPlainEnglishRepair(lastFactPacket = null, lastAnswer = null, liveCtx = {}) {
  const safetyInterrupts = collectSafetyInterrupts(liveCtx);

  if (lastFactPacket && lastFactPacket.type === 'scenario_simulation') {
    const { scenario, vehicle, speedRows } = lastFactPacket;
    const r55 = speedRows[1];
    const r65 = speedRows[2];
    const headline = 'In everyday terms: think of your battery like an older phone battery working hard on a hot day.';
    const bullets = [
      `When you drive fast on the highway (${scenario.speedMph} MPH) with the A/C on, your battery has to work nonstop and heats up — and unlike newer electric cars, your 2012 Leaf has no cooling fan or liquid cooler to cool it down.`,
      `Because your battery is at ${vehicle.soh}% health and ${vehicle.soc}% charge, you only have about ${Math.round(r65.estMiles)} to ${Math.round(r55.estMiles)} miles of real highway driving before it runs out.`,
      `Bottom line: keep your speed closer to 55 MPH to stretch your miles, don't fast-charge right after a hot highway drive, and check your 12V battery (${vehicle.v12 ? vehicle.v12.toFixed(1) + 'V' : 'low'}) soon so the car starts reliably.`,
      ...(safetyInterrupts.slice(0, 1))
    ];
    return {
      headline,
      plainEnglish: bullets[0],
      whyItMatters: bullets[1],
      actionLever: bullets[2],
      technicalBullets: lastFactPacket.technicalBullets || [],
      safetyInterrupts,
      psychState: 'repair',
      bullets: bullets.slice(0, 4),
      evidence: ['Plain English Mode', `SOC ${vehicle.soc}%`, `SOH ${vehicle.soh}%`],
      actions: [{ label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }],
      tool: 'Plain-English Translator',
      lowConfidence: false,
      needsWebGrounding: false
    };
  }

  if (lastAnswer && lastAnswer.headline) {
    const cleanHead = stripJargonForPlainEnglish(lastAnswer.headline);
    const cleanBullets = (lastAnswer.bullets || [])
      .map(b => stripJargonForPlainEnglish(b))
      .filter(Boolean);
    const headline = `In plain English: ${cleanHead}`;
    const bullets = [
      ...(cleanBullets.length ? cleanBullets : ['Your car’s computer numbers show how much usable energy is left and whether all battery cells are wearing evenly.']),
      ...(safetyInterrupts.slice(0, 1))
    ];
    return {
      headline,
      plainEnglish: cleanHead,
      whyItMatters: bullets[0],
      actionLever: bullets[1] || '',
      technicalBullets: lastAnswer.technicalBullets || lastAnswer.bullets || [],
      safetyInterrupts,
      psychState: 'repair',
      bullets: bullets.slice(0, 3),
      evidence: ['Plain English Mode'],
      actions: [{ label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }],
      tool: 'Plain-English Translator',
      lowConfidence: false,
      needsWebGrounding: false
    };
  }

  return {
    headline: 'Ask me any question about your Leaf first, and I’ll explain it in plain everyday English right away.',
    plainEnglish: 'I translate battery numbers into what actually happens on the road and what you should do.',
    bullets: [
      'Try asking: "What happens if I highway drive on a hot summer day?" or "How are we doing right now?"'
    ],
    evidence: ['Plain English Mode'],
    actions: [],
    psychState: 'repair',
    tool: 'Plain-English Translator',
    lowConfidence: false,
    needsWebGrounding: false
  };
}

export function renderTechnicalDeepDive(lastFactPacket = null, lastAnswer = null) {
  if (lastFactPacket && Array.isArray(lastFactPacket.technicalBullets) && lastFactPacket.technicalBullets.length) {
    return {
      headline: `Technical Breakdown — ${lastFactPacket.vehicle?.packLabel || 'Nissan Leaf'}`,
      bullets: lastFactPacket.technicalBullets,
      technicalBullets: lastFactPacket.technicalBullets,
      psychState: 'deep_dive',
      evidence: lastAnswer?.evidence || [],
      actions: [{ label: 'Plain English', cmd: 'ask:What does this mean in plain English?' }],
      tool: 'Technical Deep-Dive',
      lowConfidence: false,
      needsWebGrounding: false
    };
  }
  if (lastAnswer) {
    return {
      ...lastAnswer,
      headline: `Technical Breakdown — ${lastAnswer.headline}`,
      bullets: (lastAnswer.technicalBullets && lastAnswer.technicalBullets.length ? lastAnswer.technicalBullets : lastAnswer.bullets) || [],
      psychState: 'deep_dive',
      actions: [{ label: 'Plain English', cmd: 'ask:What does this mean in plain English?' }],
      tool: 'Technical Deep-Dive',
      lowConfidence: false,
      needsWebGrounding: false
    };
  }
  return null;
}

export function enrichAnswerWithDualAudience(ans, psychState = 'standard', liveCtx = {}) {
  if (!ans || !ans.headline) return ans;
  const safetyInterrupts = collectSafetyInterrupts(liveCtx);
  const cleanHead = stripJargonForPlainEnglish(ans.headline);
  const cleanBullets = (ans.bullets || []).map(b => stripJargonForPlainEnglish(b));
  const mergedBullets = [...cleanBullets];
  for (const alert of safetyInterrupts) {
    if (!mergedBullets.some(b => b.includes('12V')) && mergedBullets.length < 4) {
      mergedBullets.push(alert);
    }
  }
  const followChips = [
    { label: 'Plain English', cmd: 'ask:What does this mean in plain English?' },
    { label: 'Technical Details', cmd: 'ask:Give me the full technical breakdown' }
  ];
  const existingActions = Array.isArray(ans.actions) ? ans.actions : [];
  const combinedActions = [...existingActions];
  for (const fc of followChips) {
    if (!combinedActions.some(a => a.label === fc.label) && combinedActions.length < 4) {
      combinedActions.push(fc);
    }
  }

  return {
    ...ans,
    headline: cleanHead,
    plainEnglish: ans.plainEnglish || cleanHead,
    technicalBullets: ans.technicalBullets || ans.bullets || [],
    safetyInterrupts,
    psychState,
    bullets: mergedBullets.slice(0, 4),
    actions: combinedActions
  };
}
