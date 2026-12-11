// LeafPulse v10.2.0 — LeafMind Max Core: 512-Dim Prototype Intent Classifier + Numeric Slot Parser

import { PACK_SPECS } from '../js/state.js';
import { normalizeVoiceQuery, getPrecomputedIntentVectors } from './embedder.js';

const DTC_RE = /\b([PCBU][0-9A-F]{4})\b/gi;
const RECALL_RE = /\b(\d{2}V-\d{3}|R2[45][A-Z]\d|NTB\d{2}-\d{3})\b/gi;

export function barsToApproxSoh(bars) {
  const b = Math.max(1, Math.min(12, bars));
  if (b === 12) return 90;
  return Math.round((85 - (12 - b) * 6.25) * 10) / 10;
}

export function estimateLeafCapacityBars(soh) {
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

export function parseQuerySlots(rawText) {
  const ql = normalizeVoiceQuery(rawText);

  const yearMatch = ql.match(/\b(201[1-9]|202[0-6])\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

  const kwhMatch = ql.match(/\b(24|30|40|62)\s*(?:kwh|kw\b)/i);
  const packKwh = kwhMatch ? parseInt(kwhMatch[1], 10) : null;

  const sohMatch = ql.match(
    /(?:(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:soh|state of health|battery health|health))|(?:(?:soh|state of health|battery health)\s*(?:of|at|is|:)?\s*(\d{1,3}(?:\.\d+)?)\s*%?)/i
  );
  const barMatch = ql.match(/\b(\d{1,2})\s*(?:\/\s*12\s*)?(?:capacity\s*)?bars?\b/i);
  const bars = barMatch ? Math.max(1, Math.min(12, parseInt(barMatch[1], 10))) : null;

  let sohPct = sohMatch ? Math.min(105, Math.max(5, parseFloat(sohMatch[1] || sohMatch[2]))) : null;
  if (sohPct === null && bars !== null) sohPct = barsToApproxSoh(bars);
  // Bare "2012 37%" (year + percent, no SOC words) means SOH
  if (sohPct === null && year && !/(soc|state of charge|charged|charge to|grade|hill|incline)/i.test(ql)) {
    const bareMatch = ql.match(/\b(\d{1,3}(?:\.\d+)?)\s*%/);
    if (bareMatch) sohPct = Math.min(105, Math.max(5, parseFloat(bareMatch[1])));
  }

  const socMatch = ql.match(
    /(?:(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:soc|state of charge|charged))|(?:(?:soc|charged to|at)\s*(\d{1,3}(?:\.\d+)?)\s*%\s*(?:charge|battery)?)/i
  );
  const socPct = socMatch ? Math.min(100, Math.max(1, parseFloat(socMatch[1] || socMatch[2]))) : null;

  const milesMatch = ql.match(/\b(\d{1,3}(?:\.\d+)?)\s*(?:mi|miles)\b/i);
  const miles = milesMatch ? parseFloat(milesMatch[1]) : null;

  const mphMatch = ql.match(/\b(\d{2,3})\s*mph\b/i);
  const speedMph = mphMatch ? parseInt(mphMatch[1], 10) : null;

  const tempMatch = ql.match(/(-?\d{1,3})\s*°?\s*f\b|(-?\d{1,2})\s*(?:degrees|deg)\b/i);
  const tempF = tempMatch ? parseInt(tempMatch[1] || tempMatch[2], 10) : null;

  const gradeMatch = ql.match(/([+-]?\d{1,2}(?:\.\d+)?)\s*%\s*(?:grade|hill|incline|climb)/i);
  const gradePct = gradeMatch ? parseFloat(gradeMatch[1]) : null;

  const spreadMatch = ql.match(/\b(\d{2,3})\s*mv\b/i);
  const spreadMv = spreadMatch ? parseInt(spreadMatch[1], 10) : null;

  const hxMatch = ql.match(/(?:(\d{1,3}(?:\.\d+)?)\s*%?\s*hx\b|\bhx\s*(?:of|at|is|=|:)?\s*(\d{1,3}(?:\.\d+)?)\s*%?)/i);
  const hxPct = hxMatch ? Math.min(120, Math.max(5, parseFloat(hxMatch[1] || hxMatch[2]))) : null;

  const dtcCodes = [...new Set([...ql.matchAll(DTC_RE)].map(m => m[1].toUpperCase()))];
  const recallCodes = [...new Set([...ql.matchAll(RECALL_RE)].map(m => m[1].toUpperCase()))];

  let spec = null;
  if (packKwh === 62 || /\b(e\+|leaf plus|62\s*kwh)\b/.test(ql)) spec = PACK_SPECS.ze1_62;
  else if (packKwh === 40 || /\bze1\b/.test(ql)) spec = PACK_SPECS.ze1_40;
  else if (packKwh === 30) spec = PACK_SPECS.aze0_30;
  else if (packKwh === 24) spec = (year && year <= 2012) ? PACK_SPECS.ze0_24 : PACK_SPECS.aze0_24;
  else if (year) {
    if (year <= 2012) spec = PACK_SPECS.ze0_24;
    else if (year <= 2015) spec = PACK_SPECS.aze0_24;
    else if (year <= 2017) spec = PACK_SPECS.aze0_30;
    else spec = PACK_SPECS.ze1_40;
  } else if (sohPct !== null) {
    spec = PACK_SPECS.aze0_24;
  }

  return {
    normalizedQuery: ql,
    year,
    packKwh,
    spec,
    sohPct,
    hasExplicitSoh: sohPct !== null,
    hxPct,
    socPct,
    bars,
    miles,
    speedMph,
    tempF,
    gradePct,
    spreadMv,
    dtcCodes,
    recallCodes
  };
}

export function classifyIntent(rawText, queryVec512 = null, liveCtx = {}) {
  const slots = parseQuerySlots(rawText);
  const ql = slots.normalizedQuery;
  const familyScores = {};

  // 1. 512-dim Prototype Cosine Scoring across ~160 prototypes
  const { intentVecs, prototypes, dim } = getPrecomputedIntentVectors();
  if (queryVec512 && intentVecs && prototypes.length > 0 && queryVec512.length === dim) {
    const byFamily = {};
    for (let i = 0; i < prototypes.length; i++) {
      const fam = prototypes[i].intent;
      const base = i * dim;
      if (base + dim > intentVecs.length) break;
      let dot = 0;
      for (let d = 0; d < dim; d++) {
        dot += queryVec512[d] * (intentVecs[base + d] / 127.0);
      }
      if (!byFamily[fam]) byFamily[fam] = [];
      byFamily[fam].push(dot);
    }
    for (const [fam, arr] of Object.entries(byFamily)) {
      arr.sort((a, b) => b - a);
      const topMean = arr.length >= 2 ? (0.65 * arr[0] + 0.35 * arr[1]) : arr[0];
      familyScores[fam] = Math.max(0, topMean);
    }
  }

  let hasDomainAnchor = false;
  const boost = (fam, delta) => {
    hasDomainAnchor = true;
    familyScores[fam] = (familyScores[fam] || 0) + delta;
  };

  // 2. Deterministic Slot & Domain Pattern Anchors
  const pins = liveCtx.geoPins || [];
  const matchedPin = pins.find(p => ql.includes(p.name.toLowerCase())) || null;
  slots.matchedPin = matchedPin;

  if (slots.dtcCodes.length > 0) {
    const c0 = slots.dtcCodes[0];
    if (/^P30|^P31[0278E]|^P33E|^P0AA6/.test(c0)) boost('dtc_lbc_hv', 0.48);
    else boost('dtc_vcm_12v', 0.48);
  }
  if (slots.recallCodes.length > 0 || /\b(recall|tsb|nhtsa|ntb18|ntb12|24v|25v|26v|warranty)\b/.test(ql)) {
    boost('recalls_tsb', 0.42);
  }
  if ((slots.hasExplicitSoh || slots.year || slots.packKwh) && !matchedPin &&
      /\b(range|miles|how far|expect|soh|state of health|bars|worth|buy)\b/.test(ql)) {
    boost('hypothetical_spec', 0.45);
  }
  if (matchedPin || /\b(make it|reach|arrival|range|miles|how far|home|work|trip|highway|mph|climb)\b/.test(ql)) {
    boost('range_trip', 0.34);
  }
  if (/\b(tamper|fraud|reset|audit|used|inspect|report|hx|fake bar)\b/.test(ql)) {
    boost('bms_tamper_buyer', 0.38);
  }
  if (/\b(winter|cold|freeze|snow|ptc|heat pump|heater|preheat|seat heat)\b/.test(ql)) {
    boost('winter_thermal', 0.35);
  }
  if (/\b(turtle|sudden drop|soc drop|sags?|sagging|spread|weak|cells?|shunts?|imbalance|balanc\w*)\b/.test(ql)) {
    boost('cell_sag_turtle', 0.36);
  }
  if (/\b(degrad|fade|geotab|aging|calendar|symptom|easy fix|issue|problem|battery\s+health|pack\s+health|state\s+of\s+health|soh)\b/.test(ql)) {
    boost('degradation_health', 0.36);
  }
  if (/\b(rapidgate|chademo|fast charg|dcfc|115|overheat|throttle)\b/.test(ql)) {
    boost('chademo_rapidgate', 0.36);
  }
  if (/\b(l1|l2|120v|240v|trickle|obc|taper|80%|how long to charge|plug)\b/.test(ql)) {
    boost('charging_l1_l2', 0.34);
  }
  if (/\b(12v|12 volt|u1000|c1109|51r|agm|brownout|clear fault|clear code)\b/.test(ql)) {
    boost('dtc_vcm_12v', 0.36);
  }
  if (/\b(ev-can|car-can|pins 12|lelink|obdlink|vlinker|elm327|0x5c5|0x5bc)\b/.test(ql)) {
    boost('can_obd_hw', 0.36);
  }
  if (/\b(tpms|tire|psi|0x385|pressure)\b/.test(ql)) {
    boost('tpms_tires', 0.36);
  }
  if (/\b(pack swap|can bridge|muxsan|dala|second life|solar|48v)\b/.test(ql)) {
    boost('pack_swap_secondlife', 0.36);
  }

  const hasNumericSlot = Boolean(
    slots.year || slots.packKwh || slots.hasExplicitSoh || slots.socPct !== null ||
    slots.miles !== null || slots.speedMph !== null || slots.tempF !== null ||
    slots.gradePct !== null || slots.spreadMv !== null ||
    slots.dtcCodes.length > 0 || slots.recallCodes.length > 0 || matchedPin
  );

  // Care/detailing queries (carpets, upholstery, paint, wash, odors, floor mats, terminal corrosion cleaning) must never hijack into EV hardware/OBD intents
  const isCareDetailing = /\b(carpet|carpets|upholstery|floor\s*mat|floor\s*mats|mats|stain|stains|odor|deodoriz\w*|smoke|smell|leather|leatherette|vinyl|dashboard|dash\s*plastic|paint|wax|polish|clay\s*bar|shampoo|vacuum|detailing|pet\s*hair|dog\s*hair|headliner|seat\s*cover|car\s*wash|microfiber|scuff|scratch|corrod\w*|dielectric\s*grease|anti-?glare|wheel\s*cleaner|brake\s*dust|cowl\s*drain)\b/.test(ql);
  const hasExplicitTamperAnchor = /\b(tamper|fraud|reset|audit|buy|buying|buyer|used|inspect|inspection|report|recall|vin|scam|fake\s+bar|odo|odometer|hx)\b/.test(ql) && !isCareDetailing;
  const effectiveDomainAnchor = hasDomainAnchor && !(isCareDetailing && /\b(corrod\w*|dielectric\s*grease|terminal\s+posts?)\b/.test(ql) && !/\b(u1000|c1109|p3\w+|dtc|fault|code|brownout|dead|drain)\b/.test(ql));

  // Systemic minimum-confidence floor: never force weak cosine noise into a specialized EV hardware intent
  const MIN_SPECIALIZED_CONF = 0.34;
  const ranked = Object.entries(familyScores).sort((a, b) => b[1] - a[1]);
  let topFam = ranked[0]?.[0] || 'general_kb';
  let topScore = ranked[0]?.[1] || 0;

  // Never allow vague cosine similarity (e.g. "clean" + "Nissan Leaf") to route to BMS Tamper Audit
  if (topFam === 'bms_tamper_buyer' && !hasExplicitTamperAnchor) {
    const nextNonTamper = ranked.find(([fam]) => fam !== 'bms_tamper_buyer');
    topFam = nextNonTamper?.[0] || 'general_kb';
    topScore = nextNonTamper?.[1] || 0;
  }

  const passesGate = (!isCareDetailing || effectiveDomainAnchor) && (effectiveDomainAnchor || topScore >= MIN_SPECIALIZED_CONF);

  const primaryIntent = passesGate ? topFam : 'general_kb';
  const secondaryIntent = (passesGate && ranked[1]?.[1] >= 0.28 && (ranked[1][0] !== 'bms_tamper_buyer' || hasExplicitTamperAnchor)) ? ranked[1][0] : null;
  const confidence = Math.min(0.99, Math.round(topScore * 100) / 100);
  const inDomain = Boolean((!isCareDetailing && (effectiveDomainAnchor || hasNumericSlot || topScore >= MIN_SPECIALIZED_CONF)) || (isCareDetailing && effectiveDomainAnchor));

  return {
    primaryIntent,
    secondaryIntent,
    confidence,
    inDomain,
    hasDomainAnchor,
    familyScores,
    slots
  };
}
