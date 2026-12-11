// LeafPulse v13.0 — Experiential Perception, User Teaching & Entity Memory ("Seeing & Learning")
// Stores real lived vehicle observations + facts taught directly by the driver within the 200 MB envelope.

import { ingestQuote, runRepetitiveReplay } from './hallucination-engine.js';

const EXP_STORAGE_KEY = 'lp_experiential_memory_v13';
const MAX_OBSERVATIONS = 40;

let memFallbackStore = { facts: [], observations: [] };

function readMemoryStore() {
  try {
    if (typeof localStorage === 'undefined') {
      return {
        facts: [...memFallbackStore.facts],
        observations: [...memFallbackStore.observations]
      };
    }
    const raw = localStorage.getItem(EXP_STORAGE_KEY);
    if (!raw) return { facts: [], observations: [] };
    const parsed = JSON.parse(raw);
    return {
      facts: Array.isArray(parsed?.facts) ? parsed.facts : [],
      observations: Array.isArray(parsed?.observations) ? parsed.observations : []
    };
  } catch (e) {
    return { facts: [], observations: [] };
  }
}

function writeMemoryStore(store) {
  try {
    memFallbackStore = {
      facts: Array.isArray(store?.facts) ? [...store.facts] : [],
      observations: Array.isArray(store?.observations) ? [...store.observations] : []
    };
    if (typeof localStorage === 'undefined') return;
    const json = JSON.stringify(store);
    localStorage.setItem(EXP_STORAGE_KEY, json);
    const vault = (typeof window !== 'undefined' && window.Capacitor?.Plugins?.VaultStorage) || null;
    if (vault && typeof vault.put === 'function') {
      vault.put({ compartment: 'history', key: 'experiential_memory', value: json }).catch(() => {});
    }
  } catch (e) {}
}

// Observe live CAN snapshots passively and turn noteworthy physics into named lived experiences
export function observeLiveExperience(liveCtx = {}) {
  const snap = liveCtx.snap || null;
  if (!snap) return null;
  const store = readMemoryStore();
  const now = Date.now();
  const recentSame = (kind) => store.observations.some(o => o.kind === kind && (now - o.ts) < 6 * 3600 * 1000);

  let recorded = null;
  if (snap.spread !== null && snap.spread <= 20 && snap.soh !== null && snap.soh < 50 && !recentSame('aged_but_balanced')) {
    recorded = {
      kind: 'aged_but_balanced',
      text: `Observed your ${snap.packLabel || 'Leaf'} holding an impressive ${snap.spread} mV balance despite ${snap.soh}% SOH (cells aging evenly together).`,
      ts: now
    };
  } else if (Math.abs(snap.amps || 0) >= 35 && snap.spread !== null && !recentSame('high_load_pull')) {
    recorded = {
      kind: 'high_load_pull',
      text: `Saw a ${Math.round(Math.abs(snap.amps))} A load pull where cell #${snap.weakIdx || '?'} dipped only ${snap.spread} mV below pack average.`,
      ts: now
    };
  } else if (liveCtx.volt12V !== null && liveCtx.volt12V >= 13.4 && !recentSame('dcdc_alive')) {
    recorded = {
      kind: 'dcdc_alive',
      text: `Saw your DC-DC converter step the 12V bus cleanly up to ${liveCtx.volt12V.toFixed(1)} V while READY.`,
      ts: now
    };
  }

  if (recorded) {
    store.observations.unshift(recorded);
    if (store.observations.length > MAX_OBSERVATIONS) store.observations.length = MAX_OBSERVATIONS;
    writeMemoryStore(store);
    try {
      const n = ingestQuote(recorded.text, { role: 'experience', domain: 'live_car', sourceId: recorded.kind, title: 'Live Car Observation' });
      if (n) runRepetitiveReplay(8, { focusNodes: [n], persist: true });
    } catch (e) {}
  }
  return recorded;
}

export function getRecentExperiences(limit = 3) {
  const store = readMemoryStore();
  return store.observations.slice(0, limit);
}

export function getTaughtUserFacts() {
  return readMemoryStore().facts;
}

// Learn directly when the user teaches LeafMind a personal fact or preference in chat
export function tryLearnFromUserStatement(rawQuery = '') {
  const q = String(rawQuery || '').trim();
  const m = q.match(/^(?:remember(?:\s+that)?|note\s+that|keep\s+in\s+mind(?:\s+that)?|for\s+future\s+reference[,:\s]+)\s+(.{6,200})$/i) ||
            q.match(/^(?:my\s+commute\s+is|i\s+park\s+(?:in|at|outside|inside)|call\s+my\s+car)\s+(.{3,120})$/i);
  if (!m) return null;

  const store = readMemoryStore();
  const factText = q.replace(/^(?:remember(?:\s+that)?|note\s+that|keep\s+in\s+mind(?:\s+that)?|for\s+future\s+reference[,:\s]+)\s+/i, '').trim();
  if (!store.facts.some(f => f.text.toLowerCase() === factText.toLowerCase())) {
    store.facts.unshift({ text: factText, ts: Date.now() });
    if (store.facts.length > 30) store.facts.length = 30;
    writeMemoryStore(store);
  }
  try {
    const n = ingestQuote(factText, { role: 'user_fact', domain: 'user_taught', sourceId: 'user_teaching', title: 'Driver Note' });
    if (n) runRepetitiveReplay(10, { focusNodes: [n], persist: true });
  } catch (e) {}

  return {
    headline: `Got it — I’ll remember that: "${factText}".`,
    bullets: [
      `Stored locally in your personal LeafMind memory (${store.facts.length} saved fact${store.facts.length === 1 ? '' : 's'}).`,
      'I’ll factor that into future range, cold-weather, and driving advice automatically.'
    ],
    tool: 'Experiential Memory'
  };
}

// Resolve entity-specific follow-ups like Screenshot 164429: "And is it a fire hazard" after chemistry!
export function evaluateEntityFollowUp({ query = '', ql = '', convState = {}, liveCtx = {} } = {}) {
  const snap = liveCtx.snap || null;
  const recentExps = getRecentExperiences(2);

  // Fire hazard / Thermal runaway question (context-aware on Leaf / car / conversational follow-up, NOT standalone physics definitions)
  const isStandaloneScienceDef = /^(?:what\s+(?:is|are)|define|explain|meaning\s+of)\b/i.test(ql)
    && !/\b(leaf|nissan|my\s+car|my\s+pack|ze0|aze0|ze1|recall|chademo|it)\b/i.test(ql);
  const hasCarOrFollowUp = /\b(leaf|nissan|my\s+car|my\s+pack|ze0|aze0|ze1|recall|chademo|does\s+it|is\s+it|that|this)\b/i.test(ql)
    || Boolean(convState.lastTopicQuery && /\b(fire hazard|catch fire|recall|hazard)\b/i.test(ql));
  if (!isStandaloneScienceDef && hasCarOrFollowUp && /\b(fire hazard|catch fire|thermal runaway|explode|explosion|combustible|battery fire)\b/i.test(ql)) {
    const convMentionsPack = convState.lastPackId && convState.lastTopicQuery && /\b(62|40|30|24)\s*kwh|\b(ze0|aze0|ze1|201\d|202\d)\b/i.test(convState.lastTopicQuery);
    const yrSpec = liveCtx.vehicleYear >= 2018 ? 'ze1_62' : (liveCtx.vehicleYear >= 2013 ? 'aze0_24' : null);
    const specId = (convMentionsPack ? convState.lastPackId : null) || yrSpec || snap?.spec?.id || liveCtx.packId || convState.lastPackId || 'ze0_24';
    const isZe1 = specId === 'ze1_40' || specId === 'ze1_62';
    const isZe0 = specId === 'ze0_24' || specId === 'aze0_24';

    const expLine = recentExps[0]?.text
      ? `Real-World Experience on Yours: ${recentExps[0].text}`
      : `Real-World Field Example: Gen-1/Gen-2 24 kWh Nissan Leaf packs have one of the lowest spontaneous fire rates in automotive history across hundreds of thousands of cars built since 2010.`;

    if (isZe0) {
      return {
        headline: `On your ${snap?.packLabel || '2011–17 24 kWh Leaf'} (LMO/NCA), spontaneous fire risk in normal driving is extremely low — far lower per mile than a gasoline tank.`,
        bullets: [
          'Definition (Thermal Runaway): Uncontrolled self-heating inside a cell only if crushed in a severe collision, punctured, flood-shorted, or charged while visibly swollen/damaged.',
          expLine,
          'Practical Stewardship: Unlike some MY 2019–22 ZE1 packs recalled under NHTSA 24V-700/25V-655 for L3 fast-charge lithium deposits, 24 kWh packs avoid that defect — just never charge a flooded or impact-damaged pack.'
        ],
        sourceIds: ['nissan_ze0_fsm', 'geotab_2026_ev'],
        tool: 'Safety & Experience Cortex'
      };
    }
    if (isZe1) {
      return {
        headline: 'On 2018+ ZE1 (40/62 kWh NMC) Leafs, normal L1/L2 charging is very safe, though MY 2019–22 cars have specific Level-3 fast-charge fire recalls (24V-700 / 25V-655).',
        bullets: [
          'Definition (Lithium Plating Hazard): During high-amp CHAdeMO fast charging on affected 2019–22 cells, metallic lithium deposits can bridge separators and overheat.',
          expLine,
          'Right Action: Run your VIN for NHTSA 24V-700 / 25V-655 software remediation; use home Level 2 charging if a recall fix has not been applied yet.'
        ],
        sourceIds: ['nhtsa_24v700', 'nhtsa_25v655'],
        tool: 'Safety & Experience Cortex'
      };
    }
  }

  // What have you learned / seen about my car?
  if (/\b(what have you learned|what do you remember|memories|experiences?|seen on my car)\b/i.test(ql)) {
    const facts = getTaughtUserFacts();
    const bullets = [
      ...(recentExps.length ? recentExps.map(e => `Observed: ${e.text}`) : ['No driving/CAN milestones recorded yet — keep me connected during a drive or hill pull so I can learn your pack in action.']),
      ...(facts.length ? [`You taught me: "${facts[0].text}"`] : ['You can teach me anytime — e.g. say "Remember I park inside" or "My commute is 30 miles".'])
    ];
    return {
      headline: `Here is what I’ve seen and remembered so far (${recentExps.length} car observations, ${facts.length} saved notes):`,
      bullets: bullets.slice(0, 3),
      tool: 'Experiential Memory'
    };
  }

  return null;
}
