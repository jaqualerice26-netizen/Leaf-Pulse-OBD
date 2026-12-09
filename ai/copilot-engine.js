// LeafPulse v11.0 — LeafMind Local Co-Pilot Engine (Zero-Cloud, < 10 ms)
// Correlates live CAN telemetry, System 1 physics, Geo-Pin arrival forecasts, 6-ECU DTCs,
// BMS tamper audit, and the 312-card blink-8M Knowledge Vault into actionable answers.

import { evaluateCausalGraph } from './brain.js';

const engine = {
  ready: false,
  loading: false,
  loadPromise: null,
  bundle: null,
  vocab: null,
  embI8: null,
  scales: null,
  kbVecs: null,
  dim: 256
};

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
  const words = text.toLowerCase().replace(/[^a-z0-9./+-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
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
  const hay = `${card.title} ${(card.keywords || []).join(' ')} ${card.gist} ${(card.facts || []).join(' ')}`.toLowerCase();
  let hits = 0;
  for (const t of queryTokens) {
    if (t.length >= 2 && hay.includes(t)) hits++;
  }
  return queryTokens.length ? hits / queryTokens.length : 0;
}

export function retrieveTopCards(query, topK = 3) {
  if (!engine.bundle || !Array.isArray(engine.bundle.cards)) return [];
  const cards = engine.bundle.cards;
  const qTokens = query.toLowerCase().replace(/[^a-z0-9./+-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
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
    const score = qv ? (0.60 * sem + 0.40 * lex) : lex;
    scored.push({ card: cards[i], score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).filter(x => x.score > 0.08);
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
  const ql = query.toLowerCase();
  const snap = ctx.snap || null;
  const s1 = ctx.system1 || snap?.system1 || null;
  const smart = ctx.smartRange || (snap && snap.smartRange) || null;
  const stats = ctx.vehicleStats || {};
  const dtcs = ctx.activeDtcs || [];
  const pins = ctx.geoPins || [];
  const v12 = ctx.volt12V ?? null;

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

  // 1. Live Intent Correlation: Destination / Range / Arrival SOC
  const matchedPin = pins.find(p => ql.includes(p.name.toLowerCase()));
  if (matchedPin || /make it|reach|range|miles|how far|home|work|trip/.test(ql)) {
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
      headline = 'Connect to your Leaf to compute live local range and Geo-Pin arrival SOC.';
    }
    if (s1?.conformal?.arrivalSocBand) {
      bullets.push(`90% Arrival Band: ${s1.conformal.arrivalSocBand[0]}–${s1.conformal.arrivalSocBand[1]}% SOC (worst-5% CVaR floor ${s1.conformal.cvarTailSoc}%).`);
    }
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
    headline = 'Ask about range, your pinned destinations, weak cells, fault codes, recalls, winter heat, or BMS tamper checks.';
  }

  // Append top distilled Knowledge Vault facts (zero-fluff, max 3 total bullets)
  for (const h of hits) {
    if (bullets.length >= 3) break;
    if (h.card.facts && h.card.facts[0] && !bullets.includes(h.card.facts[0])) {
      bullets.push(h.card.facts[0]);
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
