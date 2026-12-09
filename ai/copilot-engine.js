// LeafPulse v11.0 — LeafMind Local Co-Pilot Engine (Zero-Cloud, < 10 ms)
// Correlates live CAN telemetry, System 1 physics, Geo-Pin arrival forecasts, 6-ECU DTCs,
// BMS tamper audit, and the 312-card blink-8M Knowledge Vault into actionable answers.

import { evaluateCausalGraph } from './brain.js';
import { PACK_SPECS } from '../js/state.js';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'by', 'about', 'as', 'into', 'how', 'many', 'much', 'what', 'which', 'who', 'when', 'where', 'why',
  'can', 'could', 'would', 'should', 'will', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'been', 'have', 'has', 'had', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'it', 'its', 'this',
  'that', 'these', 'those', 'expect', 'get', 'got', 'give', 'tell', 'please', 'nissan', 'leaf', 'car', 'ev'
]);

function normalizeVoiceQuery(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/\bnissan\s+lethal\b/g, 'nissan leaf')
    .replace(/\blethal\b/g, 'leaf')
    .replace(/\bstate\s+of\s+help\b/g, 'state of health')
    .replace(/\bcha\s*demo\b/g, 'chademo')
    .replace(/\bleaf\s*spy\b/g, 'leafspy')
    .replace(/\b(\d+)\s+percent\b/g, '$1%')
    .trim();
}

function extractContentTokens(text) {
  const raw = normalizeVoiceQuery(text).replace(/[^a-z0-9./+-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const filtered = raw.filter(t => t.length >= 2 && !STOPWORDS.has(t));
  return filtered.length ? filtered : raw;
}

function barsToApproxSoh(bars) {
  const b = Math.max(1, Math.min(12, bars));
  if (b === 12) return 90;
  return Math.round((85 - (12 - b) * 6.25) * 10) / 10;
}

function parseHypotheticalLeafQuery(ql) {
  const yearMatch = ql.match(/\b(201[1-9]|202[0-6])\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : null;
  const kwhMatch = ql.match(/\b(24|30|40|62)\s*(?:kwh|kw\b)/i);
  const explicitKwh = kwhMatch ? parseInt(kwhMatch[1], 10) : null;
  const sohMatch = ql.match(/(?:(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:soh|state of health|battery health|health))|(?:(?:soh|state of health|battery health)\s*(?:of|at|is|:)?\s*(\d{1,3}(?:\.\d+)?)\s*%?)/i);
  const barMatch = ql.match(/\b(\d{1,2})\s*(?:\/\s*12\s*)?(?:capacity\s*)?bars?\b/i);
  let soh = sohMatch ? Math.min(105, Math.max(5, parseFloat(sohMatch[1] || sohMatch[2]))) : null;
  if (soh === null && barMatch) soh = barsToApproxSoh(parseInt(barMatch[1], 10));
  const socMatch = ql.match(/(?:(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:soc|charge|charged))|(?:(?:soc|charged to)\s*(?:of|at|is|:)?\s*(\d{1,3}(?:\.\d+)?)\s*%?)/i);
  const soc = socMatch ? Math.min(100, Math.max(1, parseFloat(socMatch[1] || socMatch[2]))) : 100;

  let spec = null;
  if (explicitKwh === 62 || /\bplus\b|\b62\b/.test(ql)) spec = PACK_SPECS.ze1_62;
  else if (explicitKwh === 40 || /\bze1\b/.test(ql)) spec = PACK_SPECS.ze1_40;
  else if (explicitKwh === 30) spec = PACK_SPECS.aze0_30;
  else if (explicitKwh === 24) spec = (year && year <= 2012) ? PACK_SPECS.ze0_24 : PACK_SPECS.aze0_24;
  else if (year) {
    if (year <= 2012) spec = PACK_SPECS.ze0_24;
    else if (year <= 2015) spec = PACK_SPECS.aze0_24;
    else if (year <= 2017) spec = PACK_SPECS.aze0_30;
    else spec = PACK_SPECS.ze1_40;
  } else if (soh !== null) {
    spec = PACK_SPECS.aze0_24;
  }
  if (!spec && soh === null && year === null && explicitKwh === null) return null;
  return { year, explicitKwh, soh: soh ?? 100, hasExplicitSoh: soh !== null, soc, spec: spec || PACK_SPECS.ze0_24 };
}

function estimateLeafCapacityBars(soh) {
  if (soh >= 85) return '12/12';
  if (soh >= 78.75) return '11/12';
  if (soh >= 72.5) return '10/12';
  if (soh >= 66.25) return '9/12';
  if (soh >= 60) return '8/12';
  if (soh >= 53.75) return '7/12';
  if (soh >= 47.5) return '6/12';
  if (soh >= 41.25) return '5/12';
  if (soh >= 35) return '4/12';
  if (soh >= 28.75) return '3/12';
  return '1–2/12';
}

const engine = {
  ready: false,
  loading: false,
  loadPromise: null,
  bundle: null,
  vocab: null,
  embI8: null,
  scales: null,
  kbVecs: null,
  dim: 256,
  lastHyp: null,
  lastTopic: null
};

const DEGRADATION_PLAYBOOK = [
  {
    id: 'soc_drop_turtle',
    re: /\b(turtle|sudden drop|soc drop|hill|climb|highway|cut out|power limit|accel|sag)\b/,
    title: 'Sudden SOC Drop & Early Turtle Mode',
    cause: 'High internal resistance (low Hx) makes weak cells sag below ~3.05 V under heavy amps even at 20–30% dash SOC.',
    fixes: [
      'Switch to ECO mode to smooth throttle amp spikes and keep highway speed at 55–60 mph.',
      'Keep a 10–15% SOC buffer before steep climbs; gentle acceleration prevents premature Turtle mode.'
    ]
  },
  {
    id: 'cold_regen_loss',
    re: /\b(cold|winter|freeze|regen|bubble|heater|ptc|snow)\b/,
    title: 'Cold-Weather Sag & Missing Regen Bubbles',
    cause: 'Below 45°F (7°C), aged cells double in resistance and the BMS caps regen + power to protect lithium plating.',
    fixes: [
      'Pre-heat the cabin while still plugged into L1/L2, and finish charging right before driving so the pack stays warm.',
      'Use seat & steering-wheel heaters instead of the 4–5 kW PTC cabin heater to recover ~15–20% winter range.'
    ]
  },
  {
    id: 'cell_imbalance_shunt',
    re: /\b(balance|imbalance|spread|shunt|weak cell|uneven|won\'t reach 100|stops early)\b/,
    title: 'Cell Imbalance & Early Charge Cutoff',
    cause: 'One weak cell pair hits full voltage (~4.18 V) or empty (~3.05 V) early while other cells lag behind.',
    fixes: [
      'Run a full 100% L1/L2 charge and leave the car plugged in 1–2 hours after 100% so passive shunts (2106) balance the pack.',
      'Repeat 2–3 full L2 top-off cycles if spread is >40 mV; avoid back-to-back DC fast charges.'
    ]
  },
  {
    id: 'rapidgate_heat',
    re: /\b(rapidgate|overheat|hot|temp bar|slow fast charge|chademo slow|heat)\b/,
    title: 'Rapidgate & Fast-Charge Thermal Throttling',
    cause: 'Aged high-resistance cells generate extra I²R heat during 50 kW CHAdeMO, triggering BMS charge-rate throttling above ~115°F.',
    fixes: [
      'Unplug CHAdeMO around 75–80% SOC (the final 20% creates the most heat) and avoid consecutive DC fast charges in hot weather.',
      'Park in shade or run L2 overnight so pack temperature drops below 95°F before the next trip.'
    ]
  },
  {
    id: 'bms_reset_gom',
    re: /\b(gom|guess|false bar|fake bar|reset|tamper|inflated|wrong miles)\b/,
    title: 'Inflated GOM / Fake Capacity Bars (BMS Reset)',
    cause: 'Clearing LBC history temporarily inflates dash bars and GOM miles while true Hx and cell resistance stay degraded.',
    fixes: [
      'Run LeafPulse BMS Tamper Audit: SOH > 85% with Hx < 65% or >60 mV load sag exposes a reset.',
      'Perform a 25 A+ acceleration pull in LeafPulse to reveal true Peak Load Sag before buying.'
    ]
  },
  {
    id: '30kwh_firmware',
    re: /\b(30\s*kwh|2016|2017|firmware|update|ntb18|recall|underreport)\b/,
    title: '2016–17 30 kWh False Degradation Bug (NTB18-039)',
    cause: 'Un-updated 30 kWh LBC firmware miscalculates capacity loss and drops 2–3 dash bars prematurely.',
    fixes: [
      'Check LBC firmware in LeafPulse Tools -> Service Backup; if un-updated, Nissan TSB NTB18-039 reprogram restores true SOH & bars.'
    ]
  },
  {
    id: '12v_brownout',
    re: /\b(12v|12 volt|u1000|c1109|won\'t start|ready light|brownout|ghost code|click)\b/,
    title: '12V Auxiliary Brownout & Ghost Fault Cascades',
    cause: 'Short degraded-pack trips starve the small Group 51R 12V battery (<12.1 V), causing U1000/C1109 CAN errors and no-READY lockouts.',
    fixes: [
      'Leave the Leaf in READY (not ACC) for 20 min to recharge 12V at ~14.4 V, or put it on a smart 12V maintainer.',
      'Upgrade an aging 12V battery to a fresh Group 51R AGM and clear stored U1000 codes in LeafPulse Tools.'
    ]
  }
];

function matchDegradationPlaybook(ql) {
  return DEGRADATION_PLAYBOOK.filter(item => item.re.test(ql));
}

export function isCopilotVectorReady() {
  return Boolean(engine.ready && engine.bundle && engine.embI8 && engine.kbVecs);
}

export async function initCopilotEngine(basePath = './ai/models') {
  if (engine.ready) return true;
  if (engine.loadPromise) return engine.loadPromise;
  engine.loading = true;
  engine.loadPromise = (async () => {
    try {
      const [bundleRes, vocabRes, embRes, scaleRes, kbVecRes] = await Promise.all([
        fetch(`${basePath}/kb-bundle.json`),
        fetch(`${basePath}/vocab.json`),
        fetch(`${basePath}/blink8m.int8.bin`),
        fetch(`${basePath}/blink8m_scales.f32.bin`),
        fetch(`${basePath}/kb-vectors.int8.bin`)
      ]);
      if (bundleRes.ok) engine.bundle = await bundleRes.json();
      if (vocabRes.ok) {
        const vObj = await vocabRes.json();
        engine.vocab = vObj.vocab || vObj;
      }
      if (embRes.ok) engine.embI8 = new Int8Array(await embRes.arrayBuffer());
      if (scaleRes.ok) engine.scales = new Float32Array(await scaleRes.arrayBuffer());
      if (kbVecRes.ok) engine.kbVecs = new Int8Array(await kbVecRes.arrayBuffer());
      engine.ready = Boolean(engine.bundle);
    } catch (e) {
      // Graceful fallback if offline before first cache
    } finally {
      engine.loading = false;
      if (!engine.ready) engine.loadPromise = null;
    }
    return engine.ready;
  })();
  return engine.loadPromise;
}

// Allow Node.js unit tests to inject preloaded bundle/vectors directly
export function hydrateCopilotForTest({ bundle, vocab, embI8, scales, kbVecs, dim = 256 }) {
  engine.loadPromise = null;
  engine.loading = false;
  engine.bundle = bundle;
  engine.vocab = vocab || null;
  engine.embI8 = embI8 || null;
  engine.scales = scales || null;
  engine.kbVecs = kbVecs || null;
  engine.dim = dim;
  engine.ready = Boolean(bundle);
}

export function encodeQueryVec(text) {
  if (!engine.vocab || !engine.embI8 || !engine.scales) return null;
  const words = extractContentTokens(text);
  const ids = [];
  const maxId = engine.scales.length;
  for (const w of words) {
    if (engine.vocab[w] !== undefined) { ids.push(engine.vocab[w]); continue; }
    if (engine.vocab['▁' + w] !== undefined) { ids.push(engine.vocab['▁' + w]); continue; }
    if (engine.vocab['Ġ' + w] !== undefined) { ids.push(engine.vocab['Ġ' + w]); continue; }
    let start = 0;
    while (start < w.length) {
      let end = w.length;
      let matched = null;
      while (end > start) {
        const sub = w.slice(start, end);
        const cand = start === 0 ? sub : ('##' + sub);
        if (engine.vocab[cand] !== undefined) { matched = engine.vocab[cand]; break; }
        if (engine.vocab[sub] !== undefined) { matched = engine.vocab[sub]; break; }
        end--;
      }
      if (matched !== null) {
        ids.push(matched);
        start = end;
      } else {
        start++;
      }
    }
  }
  const validIds = ids.filter(id => id >= 0 && id < maxId);
  if (!validIds.length) return null;
  const dim = engine.dim;
  const vec = new Float32Array(dim);
  for (const id of validIds) {
    const s = engine.scales[id];
    const base = id * dim;
    for (let d = 0; d < dim; d++) vec[d] += engine.embI8[base + d] * s;
  }
  let norm = 0;
  for (let d = 0; d < dim; d++) norm += vec[d] * vec[d];
  norm = Math.sqrt(norm) || 1;
  for (let d = 0; d < dim; d++) vec[d] /= norm;
  return vec;
}

function lexicalScore(queryTokens, card) {
  if (!queryTokens.length) return 0;
  const titleKw = `${card.title} ${(card.keywords || []).join(' ')}`.toLowerCase();
  const body = `${card.gist} ${(card.facts || []).join(' ')}`.toLowerCase();
  let scoreSum = 0;
  for (const t of queryTokens) {
    if (t.length < 2) continue;
    if (titleKw.includes(t)) scoreSum += 1.0;
    else if (body.includes(t)) scoreSum += 0.55;
  }
  return Math.min(1, scoreSum / queryTokens.length);
}

export function retrieveTopCards(query, topK = 3) {
  if (!engine.bundle || !Array.isArray(engine.bundle.cards)) return [];
  const cards = engine.bundle.cards;
  const qTokens = extractContentTokens(query);
  const qv = encodeQueryVec(query);
  const dim = engine.dim;

  const scored = [];
  for (let i = 0; i < cards.length; i++) {
    let sem = 0;
    if (qv && engine.kbVecs) {
      const base = i * dim;
      for (let d = 0; d < dim; d++) sem += qv[d] * (engine.kbVecs[base + d] / 127.0);
    }
    const lex = lexicalScore(qTokens, cards[i]);
    const score = qv ? (0.55 * sem + 0.45 * lex) : lex;
    scored.push({ card: cards[i], score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).filter(x => x.score > (qv ? 0.14 : 0.08));
}

export function getSuggestedPrompts(ctx = {}) {
  const prompts = [];
  const snap = ctx.snap || null;
  const dtcs = ctx.activeDtcs || [];
  const pins = ctx.geoPins || [];

  if (dtcs.length > 0) prompts.push(`Explain my ${dtcs[0].code} fault`);
  if (snap && snap.spread >= 45) prompts.push(`Why is cell #${snap.weakIdx} sagging?`);
  if (ctx.isCharging) prompts.push('How long to 80% & is heat safe?');
  if (pins.length > 0) prompts.push(`Can I make it to ${pins[0].name}?`);
  prompts.push('Audit this car for BMS tamper');
  prompts.push('How do I get max winter range?');
  prompts.push('Check my 12V & recall status');
  return prompts.slice(0, 4);
}

export function askLeafMind(rawQuery, ctx = {}) {
  const t0 = performance.now();
  const query = String(rawQuery || '').trim();
  const ql = normalizeVoiceQuery(query);
  const snap = ctx.snap || null;
  const s1 = ctx.system1 || snap?.system1 || null;
  const smart = ctx.smartRange || (snap && snap.smartRange) || null;
  const stats = ctx.vehicleStats || {};
  const dtcs = ctx.activeDtcs || [];
  const pins = ctx.geoPins || [];
  const v12 = ctx.volt12V ?? null;
  const explicitHyp = parseHypotheticalLeafQuery(ql);
  if (explicitHyp) engine.lastHyp = explicitHyp;
  const isFollowUp = !explicitHyp && !snap && engine.lastHyp && /\b(winter|cold|highway|freeway|worth|buy|price|cost|sell|charg|l1|l2|bars|that|it|same)\b/.test(ql);
  const hyp = explicitHyp || (isFollowUp ? engine.lastHyp : null);

  const causal = evaluateCausalGraph({
    soh: snap?.soh ?? null,
    hx: snap?.hx ?? null,
    peakSpread: stats.peakSpread || snap?.spread || 0,
    peakWeakIdx: stats.peakWeakIdx || snap?.weakIdx || null,
    volt12V: v12,
    vehicleYear: ctx.vehicleYear ?? null,
    avgF: snap?.avgF ?? null
  });

  const evidence = [];
  if (snap) {
    if (snap.soc !== null && snap.soc !== undefined) evidence.push(`SOC ${snap.soc}%`);
    if (snap.soh !== null && snap.soh !== undefined) evidence.push(`SOH ${snap.soh}%`);
    if (snap.hx !== null && snap.hx !== undefined) evidence.push(`Hx ${snap.hx}%`);
    if (snap.spread !== null && snap.spread !== undefined) evidence.push(`Δ ${snap.spread} mV`);
  } else if (hyp) {
    evidence.push(`${hyp.spec.kwhUsable} kWh Usable`);
    evidence.push(`SOH ${hyp.soh}%`);
    evidence.push(`${estimateLeafCapacityBars(hyp.soh)} Bars`);
  }
  if (s1?.ecm?.r0Mohm !== undefined && Number.isFinite(s1.ecm.r0Mohm)) {
    evidence.push(`R0 ${Math.round(s1.ecm.r0Mohm)} mΩ`);
  }
  if (s1?.sag?.safeMaxKw !== undefined && Number.isFinite(s1.sag.safeMaxKw)) {
    evidence.push(`Safe ${Math.round(s1.sag.safeMaxKw)} kW`);
  }
  if (v12 !== null) evidence.push(`12V ${v12.toFixed(1)}V`);
  if (dtcs.length) evidence.push(`${dtcs.length} DTCs`);

  const hits = retrieveTopCards(query, 3);
  const actions = [];
  let headline = '';
  const bullets = [];
  let skipFillerCards = false;

  // 0. Hypothetical / Specific Model + SOH Range, Winter, Buying & Health Math (works offline/disconnected!)
  const matchedPin = pins.find(p => ql.includes(p.name.toLowerCase()));
  if (hyp && (hyp.hasExplicitSoh || hyp.year || hyp.explicitKwh || isFollowUp) && /range|miles|how far|expect|soh|state of health|health|bars|worth|buy|winter|cold|highway|freeway/.test(ql) && !matchedPin) {
    const totalKwh = Math.round(hyp.spec.kwhUsable * (hyp.soh / 100) * 100) / 100;
    const availKwh = Math.round(totalKwh * (hyp.soc / 100) * 100) / 100;
    const drivableKwh = Math.max(0, availKwh - hyp.spec.reserveKwh);
    const miEco = Math.max(1, Math.round(drivableKwh * hyp.spec.ecoEff));
    const miDrive = Math.max(1, Math.round(drivableKwh * hyp.spec.drvEff));
    const miHwyWinter = Math.max(1, Math.round(drivableKwh * (hyp.spec.drvEff * 0.68)));
    const bars = estimateLeafCapacityBars(hyp.soh);
    const modelName = hyp.year ? `${hyp.year} ${hyp.spec.label.replace(/^\d{4}(?:-\d{2}|\+)?\s+/, '')}` : hyp.spec.label;

    if (/\b(worth|buy|price|cost|sell)\b/.test(ql) && !/miles|range|how far|expect/.test(ql)) {
      headline = `${modelName} at ${hyp.soh}% SOH (~${bars} bars) gives ~${miDrive}–${miEco} city miles (${miHwyWinter} mi winter/hwy).`;
      bullets.push(hyp.soh < 50
        ? 'Only buy if it fits a short local errand loop and is priced like a neighborhood commuter — battery replacement exceeds car value.'
        : 'Plug in LeafPulse before buying to verify Hx health, <40 mV cell spread under load, and zero BMS-reset tampering.');
      actions.push({ label: 'Download Buyer PDF', cmd: 'act:pdf' });
    } else if (/\b(winter|cold|freeze|snow)\b/.test(ql) && !/miles|range|how far|expect/.test(ql)) {
      headline = `In winter cold, that ${modelName} (${hyp.soh}% SOH) drops to ~${miHwyWinter}–${Math.round(miHwyWinter * 1.15)} miles.`;
      bullets.push('Cabin resistance heat (up to 4–5 kW on 2011–12 ZE0) + dense cold air cut usable range ~30–35%.');
      bullets.push('Pre-heat while plugged into 240V L2 and rely on seat/steering-wheel heaters to save ~15% range.');
    } else {
      headline = `${modelName} at ${hyp.soh}% SOH (${hyp.soc}% SOC): expect ~${miDrive}–${miEco} miles in mild city driving (~${miHwyWinter} mi highway/winter).`;
      bullets.push(`Usable Pack: ${totalKwh} kWh total (${Math.round(drivableKwh * 10) / 10} kWh drivable above ${hyp.spec.reserveKwh} kWh reserve) · ~${bars} dash capacity bars.`);
      if (hyp.soh < 50) {
        bullets.push('Degradation Watch: expect hill/highway voltage sag & early Turtle below 20% SOC — easy fix: drive in ECO at 55–60 mph and do a 100% L2 balance charge.');
      } else if (hyp.soh < 72) {
        bullets.push('Degradation Tip: avoid sustained 65+ mph climbs below 20% SOC, pre-heat on plug in winter, and top-off to 100% monthly to balance cells.');
      } else {
        bullets.push(`Efficiency model: ${hyp.spec.drvEff} mi/kWh Drive / ${hyp.spec.ecoEff} mi/kWh Eco (pre-reserve).`);
      }
    }
    skipFillerCards = true;
    actions.push({ label: 'Open Trip AI', cmd: 'tab:trip' });
  }
  // 0b. Pack Degradation Symptoms & Easy-Fix Playbook
  else if (/degrad|symptom|issue|problem|fix|turtle|sudden drop|cold|winter|regen|balance|rapidgate|gom|30\s*kwh|ntb18/.test(ql) && !matchedPin && !/dtc|fault|code/.test(ql)) {
    const matched = matchDegradationPlaybook(ql);
    if (matched.length > 0) {
      const top = matched[0];
      headline = `${top.title}: ${top.cause}`;
      bullets.push(...top.fixes);
      if (matched[1]) bullets.push(`${matched[1].title}: ${matched[1].fixes[0]}`);
    } else {
      headline = 'Common Degraded-Pack Issues & Easy Fixes:';
      bullets.push('Early Turtle / SOC Drop: drive in ECO at 55–60 mph and keep a 15% hill buffer.');
      bullets.push('Cell Imbalance (>40 mV): run a 100% L2 charge + 2 hr plug-in rest so shunts balance.');
      bullets.push('Cold Sag / Low Regen & 12V Ghosts: pre-heat on plug, use seat heaters, and keep 12V >12.4 V.');
    }
    skipFillerCards = true;
    actions.push({ label: 'Open 96-Cell Map', cmd: 'tab:cells' });
    actions.push({ label: 'Open Tools', cmd: 'tab:tools' });
  }
  // 1. Live Intent Correlation: Destination / Range / Arrival SOC
  else if (matchedPin || /make it|reach|range|miles|how far|home|work|trip/.test(ql)) {
    const pf = smart && Array.isArray(smart.pinForecasts)
      ? (matchedPin ? smart.pinForecasts.find(f => f.pin.id === matchedPin.id) : smart.pinForecasts[0])
      : null;
    if (pf && pf.arrivalSocPct !== null) {
      headline = pf.isHere
        ? `You are currently at ${pf.pin.name} (${snap ? snap.soc + '% SOC' : 'live'}).`
        : `Forecast to ${pf.pin.name}: ~${pf.arrivalSocPct}% arrival SOC (${pf.roadMiles} mi, ~${pf.estKwh} kWh).`;
      if (pf.arrivalSocPct < 15) bullets.push('Tight margin: slowing 65 -> 55 mph recovers ~18-22% range immediately.');
      if (smart) bullets.push(`Local SMART efficiency: ${smart.predictedEff} mi/kWh (${smart.whPerMi} Wh/mi) · ${smart.weatherTag}.`);
    } else if (snap && snap.milesSelected !== null) {
      headline = `True local range: ~${snap.milesSelected} mi (${snap.remainKwh} kWh remaining at ${snap.activeEff} mi/kWh).`;
      if (smart) bullets.push(`Condition model: ${smart.weatherTag} · ${smart.styleTag} · ${smart.terrainTag}.`);
    } else {
      headline = 'Connect to your Leaf for live Geo-Pin range — or ask with a model year & SOH (e.g. "2015 Leaf 68% SOH range").';
    }
    if (s1?.conformal?.arrivalSocBand) {
      bullets.push(`90% Arrival Band: ${s1.conformal.arrivalSocBand[0]}–${s1.conformal.arrivalSocBand[1]}% SOC (worst-5% CVaR floor ${s1.conformal.cvarTailSoc}%).`);
    }
    skipFillerCards = true;
    actions.push({ label: 'Open Trip AI', cmd: 'tab:trip' });
    actions.push({ label: 'Use SMART Range', cmd: 'act:smart_eff' });
  }
  // 2. Live Intent Correlation: BMS Tamper / Used-Car Audit
  else if (/tamper|fraud|reset|audit|buy|used|inspect|report/.test(ql)) {
    const tamper = causal.find(h => h.id === 'bms_reset_tamper');
    if (tamper) {
      headline = `WARNING: ${tamper.title} — ${tamper.evidence}`;
      bullets.push(...tamper.actions);
    } else if (snap) {
      headline = `Live Pack Audit: SOH ${snap.soh ?? '--'}%, Hx ${snap.hx ?? '--'}%, Spread ${snap.spread} mV, Peak Sag ${stats.peakSpread || 0} mV.`;
      bullets.push(snap.spread <= 30 ? 'Cells are balanced (<30 mV); do a 25 A pull to verify under-load sag.' : `Elevated spread (${snap.spread} mV, weakest #${snap.weakIdx}) — inspect before buying.`);
    } else {
      headline = 'Connect live or restore a cached session to run the BMS Tamper & Buyer Audit.';
    }
    actions.push({ label: 'Download Buyer PDF', cmd: 'act:pdf' });
    actions.push({ label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' });
  }
  // 3. Live Intent Correlation: Fault Codes / DTCs / 12V
  else if (/dtc|fault|code|check engine|warning|u1000|p3|b28|c11|12v/.test(ql)) {
    if (dtcs.length > 0) {
      const top = dtcs[0];
      headline = `Active Fault [${top.ecu}] ${top.code}: ${top.desc} (${top.status}).`;
      if (v12 !== null && v12 < 12.1) bullets.push(`12V is ${v12.toFixed(1)} V (<12.1 V) — test/replace Group 51R 12V before clearing U1000 cascades.`);
      bullets.push('To clear safely: unplug charger, press Start 2x without brake (IGN ON), then tap Clear Faults.');
    } else if (v12 !== null && v12 < 12.1) {
      headline = `12V battery is low at ${v12.toFixed(1)} V — high risk of U1000/C1109 brownout faults.`;
      bullets.push('Replace aging 12V battery with Group 51R AGM before diagnosing ECU errors.');
    } else {
      headline = 'No active DTCs cached. Run a 6-ECU scan (LBC, VCM, CHG, INV, ABS, BCM) to verify 0 faults.';
    }
    actions.push({ label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' });
    actions.push({ label: 'Open Tools', cmd: 'tab:tools' });
  }
  // 4. Live Intent Correlation: Weak Cells / Sag / Shunts
  else if (/cell|sag|spread|weak|turtle|balance|shunt/.test(ql)) {
    if (snap) {
      headline = `96-Cell Status: ${snap.spread} mV spread (Lowest #${snap.weakIdx} at ${snap.vMin} mV, Avg ${snap.vAvg} mV).`;
      if (stats.peakSpread > 0) bullets.push(`Peak Under-Load Sag: ${stats.peakSpread} mV at ${stats.peakSpreadAmps} A (Cell #${stats.peakWeakIdx}).`);
      if (s1?.sag && s1?.ecm) {
        bullets.push(`System 1 ECM: R0 ~${Math.round(s1.ecm.r0Mohm)} mΩ · Safe power ceiling ${Math.round(s1.sag.safeMaxKw)} kW before 3.05 V cell cutoff.`);
      }
    } else {
      headline = 'Connect to inspect all 96 cell voltages, weak-cell sag, and 2106 shunt balancing.';
    }
    actions.push({ label: 'Open 96-Cell Map', cmd: 'tab:cells' });
  }
  // 5. Live Intent Correlation: Charging / Heat / Rapidgate
  else if (/charg|l1|l2|chademo|rapidgate|80%|plug|how long/.test(ql)) {
    if (snap && snap.pwr && snap.pwr.isCharging) {
      headline = `Charging +${snap.kw} kW (${snap.chg.charge_type}): ~${snap.chg.curve_label} to 100%, +${snap.chargeAddedKwh || 0} kWh added.`;
      if (snap.avgF !== null) bullets.push(`Pack Temp: ${snap.avgF}°F${snap.avgF >= 115 ? ' (Rapidgate thermal throttling zone)' : ' (safe thermal band)'}.`);
    } else {
      headline = hits[0] ? hits[0].card.gist : 'Not currently charging. Plug into L1/L2 or CHAdeMO to track live +kWh and ETA.';
    }
    if (s1?.electrochem?.peakMv) {
      bullets.push(`Passive AC dQ/dV phase peak detected at ${s1.electrochem.peakMv} mV.`);
    }
    actions.push({ label: 'Open Power Flow', cmd: 'tab:power' });
  }
  // 6. General Knowledge Vault + Causal Correlation
  else if (hits.length > 0) {
    headline = hits[0].card.gist;
  } else {
    headline = 'Ask about any Leaf year/SOH range (e.g. "2012 Leaf 37% SOH"), weak cells, fault codes, recalls, winter heat, or BMS tamper checks.';
  }

  // Append top distilled Knowledge Vault facts (only high-confidence matches so irrelevant trivia never leaks in)
  if (!skipFillerCards) {
    for (const h of hits) {
      if (bullets.length >= 3) break;
      if (h.score >= 0.24 && h.card.facts && h.card.facts[0] && !bullets.includes(h.card.facts[0])) {
        bullets.push(h.card.facts[0]);
      }
    }
  }
  if (causal.length > 0 && bullets.length < 3 && !headline.includes(causal[0].title)) {
    bullets.push(`Live Alert: ${causal[0].title} — ${causal[0].evidence}`);
  }

  const sources = hits.map(h => ({
    id: h.card.id,
    title: h.card.title,
    gist: h.card.gist,
    facts: h.card.facts,
    sourceIds: h.card.sourceIds
  }));

  return {
    headline,
    bullets: bullets.slice(0, 3),
    evidence,
    actions: actions.slice(0, 3),
    sources,
    latencyMs: Math.round((performance.now() - t0) * 100) / 100,
    mode: isCopilotVectorReady() ? 'blink8m_local' : 'lexical_local'
  };
}
