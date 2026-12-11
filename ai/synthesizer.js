// LeafPulse v10.2.0 — LeafMind Max Core: Zero-Fluff Telegraphic Response & Proof Synthesizer
// Surface: 1-2 sentence verdict + exact numeric deltas + imperative actions (zero greetings/filler/echoed questions).
// Proof: physics/MLP math delta, causal log-odds/confidence, hybrid retrieval scores, KB facts & primary citations.

import { estimateLeafCapacityBars } from './intent-router.js';
import { stitchSearchEvidence, cleanPassageText } from './search-stitcher.js';
import { measureConstraintCoverage } from './gap-learner.js';

const DEGRADATION_PLAYBOOK = [
  {
    id: 'soc_drop_turtle',
    re: /\b(turtle|sudden drop|soc drop|hill|climb|highway|cut out|power limit|accel|sag)\b/,
    title: 'Sudden SOC Drop & Early Turtle Mode',
    cause: 'High internal resistance (low Hx) sags weak cells below ~3.05 V under load even at 20–30% dash SOC.',
    fixes: [
      'Engage ECO mode to smooth throttle amp spikes and cruise at 55–60 mph.',
      'Hold a 10–15% SOC buffer before steep climbs to avoid premature 3.05 V Turtle cutoff.'
    ],
    sourceIds: ['nissan_ze0_fsm', 'leafspy_pro_can']
  },
  {
    id: 'cold_regen_loss',
    re: /\b(cold|winter|freeze|regen|bubble|heater|ptc|snow)\b/,
    title: 'Cold-Weather Sag & Missing Regen Bubbles',
    cause: 'Below 45°F (7°C), aged cell impedance doubles and LBC clamps regen kW to prevent anode lithium plating.',
    fixes: [
      'Preheat cabin 15–20 min while plugged into L1/L2 and time charge completion near departure.',
      'Use seat + steering-wheel heaters (80–150 W) instead of 2–5 kW PTC cabin heat to save 15–20% range.'
    ],
    sourceIds: ['nissan_aze0_fsm', 'recurrent_winter_ev']
  },
  {
    id: 'cell_imbalance_shunt',
    re: /\b(balance|imbalance|spread|shunt|weak cell|uneven|won\'t reach 100|stops early)\b/,
    title: 'Cell Imbalance & Early Charge Cutoff',
    cause: 'Weakest cell pair hits ~4.18 V top or ~3.05 V bottom early while stronger cells still hold capacity.',
    fixes: [
      'Charge to 100% on L1/L2 and leave plugged in 1–2 hr past completion so 2106 passive shunts (~15 mA) bleed high cells.',
      'Repeat 2–3 full L2 top-balance cycles when spread exceeds 40 mV.'
    ],
    sourceIds: ['nissan_aze0_fsm', 'leafspy_pro_can']
  },
  {
    id: 'rapidgate_heat',
    re: /\b(rapidgate|overheat|hot|temp bar|slow fast charge|chademo slow|heat)\b/,
    title: 'Rapidgate & Fast-Charge Thermal Throttling',
    cause: 'Passive air-cooled pack retains I²R fast-charge heat (1.2–1.8°F/hr cooldown), throttling CHAdeMO to ~18–22 kW above 115°F.',
    fixes: [
      'Unplug CHAdeMO at 75–80% SOC and cruise 55–60 mph between summer fast-charge stops.',
      'Park in shade over concrete and cool overnight on L2.'
    ],
    sourceIds: ['sae_j1772_chademo', 'nissan_ze1_fsm']
  },
  {
    id: 'bms_reset_gom',
    re: /\b(gom|guess|false bar|fake bar|reset|tamper|inflated|wrong miles)\b/,
    title: 'Inflated GOM / Fake Capacity Bars (BMS Reset)',
    cause: 'Cleared LBC memory temporarily displays 12 bars and high SOH while true Hx conductance and load sag stay degraded.',
    fixes: [
      'Run LeafPulse BMS Tamper Audit: SOH >85% with Hx <65% exposes a reset.',
      'Perform a 25–30 A acceleration pull to check for >=80 mV Peak Load Sag before buying.'
    ],
    sourceIds: ['leafspy_pro_can', 'geotab_2026_ev']
  },
  {
    id: '30kwh_firmware',
    re: /\b(30\s*kwh|2016|2017|firmware|update|ntb18|underreport)\b/,
    title: '2016–17 30 kWh False Degradation Bug (NTB18-039)',
    cause: 'Unpatched 30 kWh LBC firmware (pre-4NP4C) miscalculates capacity fade and drops 2–3 dash bars prematurely.',
    fixes: [
      'Check LBC firmware ID in LeafPulse Tools -> Service Backup; apply dealer TSB NTB18-039 to restore true SOH.'
    ],
    sourceIds: ['nissan_ntb18_039']
  },
  {
    id: '12v_brownout',
    re: /\b(12v|12 volt|u1000|c1109|won\'t start|ready light|brownout|ghost code|click)\b/,
    title: '12V Auxiliary Brownout & Ghost Fault Cascades',
    cause: 'Short degraded-pack trips starve the Group 51R 12V battery (<12.1 V), triggering U1000/C1109 CAN boot cascades.',
    fixes: [
      'Hold Leaf in READY (not ACC) for 20 min to charge 12V at ~14.4 V, or upgrade to Group 51R AGM and clear 6 ECUs.'
    ],
    sourceIds: ['nissan_aze0_fsm', 'leafspy_pro_can']
  }
];

function resolveCitations(sourceIds = [], sourcesMap = {}) {
  const out = [];
  const seen = new Set();
  for (const sid of sourceIds) {
    if (!sid || seen.has(sid) || !sourcesMap[sid]) continue;
    seen.add(sid);
    const meta = sourcesMap[sid];
    out.push({
      id: sid,
      org: meta.org,
      title: meta.title,
      year: meta.year,
      docRef: meta.doc_ref || sid,
      url: meta.url || null,
      type: meta.type || 'reference'
    });
  }
  return out;
}

export function composeZeroFluffResponse({
  query,
  intentResult,
  slots,
  hyp,
  isFollowUp = false,
  hits = [],
  hypotheses = [],
  cellAnom = null,
  speedTable = null,
  physicsMath = null,
  sohSlope = null,
  liveCtx = {},
  sourcesMap = {},
  latencyMs = 0,
  mode = 'leafmind_v20',
  coachingMode = 'coach'
}) {
  const ql = slots.normalizedQuery;
  const snap = liveCtx.snap || null;
  const s1 = liveCtx.system1 || snap?.system1 || null;
  const smart = liveCtx.smartRange || snap?.smartRange || null;
  const stats = liveCtx.vehicleStats || {};
  const dtcs = liveCtx.activeDtcs || [];
  const v12 = liveCtx.volt12V ?? null;
  const matchedPin = slots.matchedPin || null;

  // Build authentic numeric delta / evidence pills (never fabricate missing live values)
  const evidence = [];
  if (snap) {
    evidence.push(snap.soc !== null && snap.soc !== undefined ? `SOC ${snap.soc}%` : 'SOC N/A');
    evidence.push(snap.soh !== null && snap.soh !== undefined ? `SOH ${snap.soh}%` : 'SOH N/A');
    if (snap.hx !== null && snap.hx !== undefined) evidence.push(`Hx ${snap.hx}%`);
    if (snap.spread !== null && snap.spread !== undefined) evidence.push(`Δ ${snap.spread} mV`);
  } else if (hyp) {
    evidence.push(`${hyp.spec.kwhUsable} kWh Usable`);
    evidence.push(`SOH ${hyp.sohPct}%`);
    evidence.push(`${estimateLeafCapacityBars(hyp.sohPct)} Bars`);
  } else {
    evidence.push('OBD Offline');
  }
  if (s1?.ecm?.r0Mohm !== undefined && Number.isFinite(s1.ecm.r0Mohm)) {
    evidence.push(`R0 ${Math.round(s1.ecm.r0Mohm)} mΩ`);
  }
  if (s1?.sag?.safeMaxKw !== undefined && Number.isFinite(s1.sag.safeMaxKw)) {
    evidence.push(`Safe ${Math.round(s1.sag.safeMaxKw)} kW`);
  }
  if (v12 !== null && Number.isFinite(v12)) evidence.push(`12V ${v12.toFixed(1)}V`);
  if (dtcs.length > 0) evidence.push(`${dtcs.length} DTCs`);
  if (sohSlope && sohSlope.lossPctPerYr !== null) {
    evidence.push(`Fade -${sohSlope.lossPctPerYr}%/yr`);
  }

  let headline = '';
  const bullets = [];
  const actions = [];
  let skipKbAppend = false;
  let lowConfidence = false;
  let needsWebGrounding = false;
  const extraSourceIds = [];
  const activeChassis = snap?.spec?.id || hyp?.spec?.id || liveCtx?.packId || null;
  const targetBullets = coachingMode === 'quick' ? 2 : (coachingMode === 'master' ? 4 : 3);
  const stitched = stitchSearchEvidence(query, hits, {
    maxNuggets: coachingMode === 'master' ? 8 : 6,
    maxBullets: targetBullets,
    chassis: activeChassis,
    dtcCodes: slots.dtcCodes || [],
    coachingMode
  });
  const strongIntent = (name) => intentResult.primaryIntent === name &&
    (intentResult.hasDomainAnchor || (intentResult.confidence || 0) >= 0.36);

  // Branch A: Specific / Hypothetical Model + SOH Math (or follow-up memory)
  if (
    hyp &&
    (hyp.hasExplicitSoh || hyp.year || hyp.packKwh || isFollowUp) &&
    !matchedPin &&
    /\b(range|miles|how far|expect|soh|state of health|health|bars|worth|buy|winter|cold|highway|freeway)\b/.test(ql)
  ) {
    const soh = hyp.sohPct ?? 100;
    const soc = hyp.socPct ?? 100;
    const totalKwh = Math.round(hyp.spec.kwhUsable * (soh / 100) * 100) / 100;
    const availKwh = Math.round(totalKwh * (soc / 100) * 100) / 100;
    const drivableKwh = Math.max(0, availKwh - hyp.spec.reserveKwh);
    const miEco = Math.max(1, Math.round(drivableKwh * hyp.spec.ecoEff));
    const miDrive = Math.max(1, Math.round(drivableKwh * hyp.spec.drvEff));
    const miHwyWinter = Math.max(1, Math.round(drivableKwh * (hyp.spec.drvEff * 0.68)));
    const bars = estimateLeafCapacityBars(soh);
    const modelName = hyp.year ? `${hyp.year} ${hyp.spec.label.replace(/^\d{4}(?:-\d{2}|\+)?\s+/, '')}` : hyp.spec.label;

    if (/\b(worth|buy|price|cost|sell)\b/.test(ql) && !/\b(miles|range|how far|expect)\b/.test(ql)) {
      headline = `${modelName} at ${soh}% SOH (~${bars} bars) delivers ~${miDrive}–${miEco} city miles (${miHwyWinter} mi winter/hwy).`;
      bullets.push(soh < 50
        ? 'Buy only for short local errands at commuter pricing — pack replacement exceeds vehicle value.'
        : 'Connect LeafPulse before purchase to verify Hx conductance, <40 mV load spread, and zero BMS-reset spoofing.');
      actions.push({ label: 'Download Buyer PDF', cmd: 'act:pdf' });
    } else if (/\b(winter|cold|freeze|snow)\b/.test(ql) && !/\b(miles|range|how far|expect)\b/.test(ql)) {
      headline = `In subfreezing winter conditions, that ${modelName} (${soh}% SOH) yields ~${miHwyWinter}–${Math.round(miHwyWinter * 1.15)} miles.`;
      bullets.push('2–5 kW PTC cabin heating + cold cell impedance cut usable winter distance 30–35%.');
      bullets.push('Preheat on 240V L2 and use seat/wheel heaters (80–150 W) to recover ~15% range.');
      extraSourceIds.push('recurrent_winter_ev');
    } else {
      headline = `${modelName} at ${soh}% SOH (${soc}% SOC): expect ~${miDrive}–${miEco} miles in mild city driving (~${miHwyWinter} mi highway/winter).`;
      bullets.push(`Usable Pack: ${totalKwh} kWh total (${Math.round(drivableKwh * 10) / 10} kWh drivable above ${hyp.spec.reserveKwh} kWh reserve) · ~${bars} dash capacity bars.`);
      if (soh < 50) {
        bullets.push('Degradation Watch: expect hill/highway voltage sag & early Turtle below 20% SOC — easy fix: drive in ECO at 55–60 mph and run a 100% L2 balance soak.');
      } else if (soh < 72) {
        bullets.push('Degradation Tip: hold 55–60 mph on highway climbs below 20% SOC, preheat on plug in winter, and top-balance to 100% monthly.');
      } else {
        bullets.push(`Baseline rate: ${hyp.spec.drvEff} mi/kWh Drive / ${hyp.spec.ecoEff} mi/kWh Eco.`);
      }
    }
    extraSourceIds.push('geotab_2026_ev', 'leafspy_pro_can');
    skipKbAppend = true;
    actions.push({ label: 'Open Trip AI', cmd: 'tab:trip' });
  }
  // Branch B: Pack Degradation Symptoms & Easy-Fix Playbook
  else if (
    /\b(degrad\w*|symptoms?|issues?|problems?|easy fix|fixes?|fix|turtle|sudden drop|cold|winter|regen|balanc\w*|rapidgate|gom|30\s*kwh|ntb18)\b/.test(ql) &&
    !(/\b(heater|heating|lukewarm|no heat|blowing cold)\b/.test(ql) && !/\b(regen|bubble|winter range)\b/.test(ql)) &&
    !matchedPin &&
    !/\b(dtc|faults?|codes?|audit|tamper|fraud)\b/.test(ql) &&
    !(snap && /\b(cells?|sags?|sagging|spread)\b/.test(ql))
  ) {
    const matched = DEGRADATION_PLAYBOOK.filter(item => item.re.test(ql));
    if (matched.length > 0 && !/\b(common|every|all)\s+(issue|problem|symptom)/.test(ql)) {
      const top = matched[0];
      headline = `${top.title}: ${top.cause}`;
      bullets.push(...top.fixes);
      if (matched[1]) bullets.push(`${matched[1].title}: ${matched[1].fixes[0]}`);
      extraSourceIds.push(...top.sourceIds);
    } else {
      headline = 'Common Degraded-Pack Issues & Easy Fixes:';
      bullets.push('Early Turtle / SOC Drop: drive in ECO at 55–60 mph and keep a 15% hill buffer.');
      bullets.push('Cell Imbalance (>40 mV): run a 100% L2 charge + 2 hr plug-in rest so 2106 shunts balance.');
      bullets.push('Cold Sag / Low Regen & 12V Ghosts: preheat on plug, use seat heaters, and keep 12V >12.4 V.');
      extraSourceIds.push('geotab_2026_ev', 'nissan_aze0_fsm');
    }
    skipKbAppend = true;
    actions.push({ label: 'Open 96-Cell Map', cmd: 'tab:cells' });
    actions.push({ label: 'Open Tools', cmd: 'tab:tools' });
  }
  // Branch C: Destination / Range / 45-55-65 mph Trip Forecast
  else if (matchedPin || slots.miles || /\b(make it|reach|arrival|how far|home|work|commute|destination)\b/.test(ql)) {
    const pf = smart && Array.isArray(smart.pinForecasts)
      ? (matchedPin ? smart.pinForecasts.find(f => f.pin.id === matchedPin.id) : smart.pinForecasts[0])
      : null;
    if (pf && pf.arrivalSocPct !== null) {
      headline = pf.isHere
        ? `At ${pf.pin.name} (${snap ? snap.soc + '% SOC' : 'live'}).`
        : `${pf.pin.name} (${pf.roadMiles} mi): ~${pf.arrivalSocPct}% arrival SOC (~${pf.estKwh} kWh burn).`;
      if (pf.arrivalSocPct < 15) bullets.push('Low arrival buffer (<15%): dropping 65 -> 55 mph cuts aero drag ~28% and recovers ~18–22% range.');
      if (smart) bullets.push(`Calibrated rate: ${smart.predictedEff} mi/kWh (${smart.whPerMi} Wh/mi) · ${smart.weatherTag}.`);
    } else if (snap && snap.milesSelected !== null) {
      headline = `True usable range: ~${snap.milesSelected} mi (${snap.remainKwh} kWh above reserve at ${snap.activeEff} mi/kWh).`;
      if (speedTable && speedTable.length === 3) {
        bullets.push(`Speed step (${speedTable[0].tripKwh ? Math.round((speedTable[0].tripKwh * 1000) / speedTable[0].whPerMi) : 25} mi): 45 mph -> ${speedTable[0].arrivalSocPct}% SOC · 55 mph -> ${speedTable[1].arrivalSocPct}% · 65 mph -> ${speedTable[2].arrivalSocPct}%.`);
      }
    } else {
      headline = 'OBD telemetry offline — connect scanner for live Geo-Pin arrival SOC, or specify year & SOH (e.g. "2015 Leaf 68% SOH range").';
    }
    if (!pf?.isHere && s1?.conformal?.arrivalSocBand) {
      bullets.push(`Expected arrival range: ${s1.conformal.arrivalSocBand[0]}–${s1.conformal.arrivalSocBand[1]}% SOC (worst-case reserve floor ${s1.conformal.cvarTailSoc}%).`);
    }
    skipKbAppend = true;
    actions.push({ label: 'Open Trip AI', cmd: 'tab:trip' });
    actions.push({ label: 'Use SMART Range', cmd: 'act:smart_eff' });
  }
  // Branch D: BMS Tamper & Used-Car Fraud Audit (skip casual favorite/best-year opinion or care/detailing questions)
  else if (
    !/\b(fav|favorite|favourite|best|cool|prefer|carpet|carpets|upholstery|floor\s*mat|stain|odor|deodoriz\w*|smoke|smell|leather|wax|polish|shampoo|vacuum|detailing)\b/.test(ql) &&
    (
      /\b(tamper|fraud|reset|audit|buy|buying|buyer|used|inspect|inspection|report|scam|fake\s+bar)\b/.test(ql) ||
      (strongIntent('bms_tamper_buyer') && intentResult.hasDomainAnchor)
    )
  ) {
    const tamper = hypotheses.find(h => h.id === 'bms_reset_tamper' || h.id === 'bms_reset_load_sag');
    if (tamper) {
      headline = `WARNING: ${tamper.title} (${tamper.confidencePct}% conf) — ${tamper.gist}`;
      bullets.push(...tamper.actions);
    } else if (snap) {
      headline = `Pack Integrity Pass: SOH ${snap.soh ?? 'N/A'}%, Hx ${snap.hx ?? 'N/A'}%, Spread ${snap.spread} mV, Peak Load Sag ${stats.peakSpread || 0} mV.`;
      bullets.push(snap.spread <= 30
        ? 'Resting balance clean (<=30 mV); execute a 25–30 A throttle pull to verify dynamic sag <80 mV.'
        : `Spread elevated (${snap.spread} mV, lowest Cell #${snap.weakIdx}) — load-test before purchase.`);
      if (cellAnom?.persistentWeakCells?.length > 0) {
        const pw = cellAnom.persistentWeakCells[0];
        bullets.push(`Longitudinal Alert: Cell #${pw.cell} flagged weak (>2.8σ) across ${pw.sessionsFlagged} sessions.`);
      }
    } else {
      headline = 'OBD offline — connect live or restore last cached session to run BMS Tamper & VIN Recall Audit.';
    }
    actions.push({ label: 'Download Buyer PDF', cmd: 'act:pdf' });
    actions.push({ label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' });
  }
  // Branch D2: Overall Pack Evaluation / Opinion Reasoner ("what do you think about my pack", "how is my battery", "what is my battery health")
  else if (
    (
      /\b(what do you think|think (of|about)|how('?s| is) (my |the )?(pack|battery|leaf|car|health)|what('?s| is) (my |the )?(?:battery\s+health|pack\s+health|state\s+of\s+health|soh|health)|check (my )?(?:battery|pack|soh)|rate (my |the )?(pack|battery)|opinion|thoughts on|overall (health|status|condition)|pack (health|condition|status)|tell me about (my |the )?(pack|battery))\b/.test(ql) ||
      (snap && strongIntent('degradation_health') && /\b(my|right now|current|live)\b/.test(ql))
    ) &&
    !/\b(dtc|u1000|p3|b28|c11|stand for|mean\b)\b/.test(ql)
  ) {
    if (snap && snap.soh !== null && snap.soh !== undefined) {
      const bars = estimateLeafCapacityBars(snap.soh);
      const tierTxt = snap.soh < 50
        ? 'heavily degraded (local commuter range)'
        : snap.soh < 68
          ? 'significantly aged'
          : snap.soh < 82
            ? 'moderately worn'
            : 'healthy';
      const milesTxt = snap.milesSelected !== null && snap.milesSelected !== undefined ? `~${snap.milesSelected} mi usable` : 'usable range calibrating';
      headline = `${snap.packLabel || 'Pack'} is ${tierTxt}: ${snap.soh}% SOH (${bars} bars) at ${snap.soc !== null ? snap.soc + '% SOC' : '--'} (${milesTxt}).`;
      if (snap.spread !== null && snap.spread !== undefined) {
        bullets.push(snap.spread <= 30
          ? `Cell balance looks clean (${snap.spread} mV spread; #${snap.weakIdx} lowest at ${snap.vMin} mV).`
          : `Weak-cell watch: ${snap.spread} mV spread (#${snap.weakIdx} at ${snap.vMin} mV) — load-test above 25 A for sag.`);
      }
      if (v12 !== null && Number.isFinite(v12) && v12 < 12.1) {
        bullets.push(`URGENT 12V: Auxiliary battery is ${v12.toFixed(1)} V (<12.1 V) — charge or replace Group 51R 12V to prevent U1000/contactor faults.`);
      } else if (snap.hx !== null && snap.hx !== undefined) {
        bullets.push(`Conductance Hx ${snap.hx}%${snap.avgF !== null ? ` · Pack ${snap.avgF}°F` : ''}${s1?.sag?.safeMaxKw ? ` · Safe ceiling ${Math.round(s1.sag.safeMaxKw)} kW` : ''}.`);
      }
      if (dtcs.length > 0) {
        bullets.push(`${dtcs.length} active DTC(s) led by ${dtcs[0].code} (${dtcs[0].ecu}) — scan & address before clearing.`);
      }
      extraSourceIds.push('geotab_2026_ev', 'leafspy_pro_can');
    } else if (snap) {
      headline = `Live link active (${snap.packLabel || 'Leaf'}), awaiting Group 2161 SOH/Hx frame to grade overall pack health.`;
      if (v12 !== null && Number.isFinite(v12) && v12 < 12.1) {
        bullets.push(`URGENT 12V: Auxiliary bus is ${v12.toFixed(1)} V (<12.1 V) — service 12V before diagnosing HV faults.`);
      }
    } else {
      headline = 'OBD offline — connect to your Leaf so I can grade live SOH, cell spread, Hx, and 12V health (or ask with year & SOH, e.g. "2012 Leaf 38% SOH").';
    }
    skipKbAppend = true;
    intentResult.primaryIntent = 'degradation_health';
    actions.push({ label: 'Open 96-Cell Map', cmd: 'tab:cells' });
    actions.push({ label: 'Download Buyer PDF', cmd: 'act:pdf' });
  }
  // Branch E: DTCs / 12V / Service Fault Trees (never hijack "HV or 12v" accessory power or 12V post cleaning/grease care questions)
  else if (
    !/\b(from .*12v|12v or (?:the )?(?:hv|high)|(?:hv|high[\s-]?volt\w*) or (?:the )?12v|clean\w*\s+corrod|corrod\w*.*12v|dielectric\s+grease|terminal\s+posts?\s+after\s+cleaning)\b/.test(ql) && (
      strongIntent('dtc_lbc_hv') ||
      strongIntent('dtc_vcm_12v') ||
      /\b(dtc|fault|code|check engine|warning|u1000|p3|b28|c11|12v\s*(?:low|dead|bad|health|voltage|replace|drain|test|check|status)|check\s+12v|aux(?:iliary)?\s+battery|low\s+12v|group\s*51r)\b/.test(ql)
    )
  ) {
    if (dtcs.length > 0) {
      const top = dtcs[0];
      headline = `[${top.ecu}] ${top.code}: ${top.desc} (${top.status}).`;
      if (v12 !== null && v12 < 12.1) bullets.push(`12V bus at ${v12.toFixed(1)} V (<12.1 V) — install Group 51R AGM before clearing U1000 cascades.`);
      bullets.push('Safe erase: unplug EVSE, press Start 2x brake-off (IGN ON), then tap Clear Faults.');
    } else if (v12 !== null && v12 < 12.1) {
      headline = `12V auxiliary bus low at ${v12.toFixed(1)} V — high risk of U1000/C1109 brownout faults.`;
      bullets.push('Load-test or replace Group 51R 12V battery before diagnosing HV/ABS modules.');
    } else if (slots.dtcCodes.length > 0 && stitched.stitchedHeadline) {
      headline = stitched.stitchedHeadline;
      bullets.push(...stitched.stitchedBullets.slice(0, 2));
      skipKbAppend = true;
    } else {
      headline = '0 active DTCs cached. Run 6-ECU scan (LBC, VCM, CHG, INV, ABS, BCM) to confirm clean bus.';
    }
    actions.push({ label: 'Scan 6 ECUs', cmd: 'act:scan_dtcs' });
    actions.push({ label: 'Open Tools', cmd: 'tab:tools' });
  }
  // Branch F: 96-Cell Sag / Z-Score Outliers / Shunts
  else if (strongIntent('cell_sag_turtle') || /\b(cells?|sags?|sagging|spread|weak|turtle|balanc\w*|shunts?)\b/.test(ql)) {
    if (snap) {
      headline = `96-Cell Pack: ${snap.spread} mV spread (Weakest #${snap.weakIdx} @ ${snap.vMin} mV, Mean ${snap.vAvg} mV).`;
      if (stats.peakSpread > 0) bullets.push(`Peak Load Sag: ${stats.peakSpread} mV @ ${stats.peakSpreadAmps} A (Cell #${stats.peakWeakIdx}).`);
      if (s1?.sag && s1?.ecm) {
        bullets.push(`System 1 ECM: R0 ~${Math.round(s1.ecm.r0Mohm)} mΩ · Safe power ceiling ${Math.round(s1.sag.safeMaxKw)} kW before 3.05 V cell cutoff.`);
      }
      if (cellAnom?.outliers?.length > 0) {
        const o0 = cellAnom.outliers[0];
        bullets.push(`Z-Score Outlier: Cell #${o0.cell} at ${o0.zScore}σ (${o0.deltaMv} mV vs mean).`);
      }
    } else {
      headline = stitched.stitchedHeadline || 'OBD offline — connect scanner to inspect 96 cell voltages, Z-score outliers, and 2106 shunts.';
      if (stitched.stitchedBullets.length) {
        bullets.push(...stitched.stitchedBullets.slice(0, 2));
        skipKbAppend = true;
      }
    }
    actions.push({ label: 'Open 96-Cell Map', cmd: 'tab:cells' });
  }
  // Branch G: Charging / CHAdeMO / Rapidgate / How Long To Charge
  else if (
    strongIntent('charging_l1_l2') ||
    strongIntent('chademo_rapidgate') ||
    /\b(charg\w*|l1|l2|chademo|rapidgate|80%|plug|evse|j1772|nacs|ccs)\b/.test(ql)
  ) {
    const asksChargeTime = /\b(how long|charge time|charging time|takes? to charge|hours? to charge|minutes? to charge)\b/.test(ql) && !/\b(storage|store|month|months|year|years|80%\s*mode|timer)\b/.test(ql);
    if (snap && snap.pwr && snap.pwr.isCharging) {
      headline = `Charging +${snap.kw} kW (${snap.chg.charge_type}): ~${snap.chg.curve_label} to 100%, +${snap.chargeAddedKwh || 0} kWh added.`;
      if (snap.avgF !== null) bullets.push(`Pack Temp: ${snap.avgF}°F${snap.avgF >= 115 ? ' (Rapidgate throttling active >=115°F)' : ' (nominal thermal band)'}.`);
    } else if (asksChargeTime) {
      const kwhCap = hyp?.spec?.kwhUsable || snap?.healthCapKwh || null;
      if (kwhCap) {
        const l1Hrs = Math.round((kwhCap * 0.8 / 1.25) * 10) / 10;
        const obcKw = (hyp?.spec?.id === 'ze0_24') ? 3.3 : 6.0;
        const l2Hrs = Math.round((kwhCap * 0.8 / obcKw) * 10) / 10;
        const label = hyp?.spec?.label || snap?.packLabel || `${Math.round(kwhCap)} kWh Leaf`;
        headline = `${label} (20% to 100%): ~${l2Hrs} hrs on 240V L2 (${obcKw >= 5 ? '6.6 kW' : '3.6 kW'}), ~${l1Hrs} hrs on a 120V wall outlet, or ~30–45 min to 80% on CHAdeMO.`;
        bullets.push(`Daily top-ups from 40% to 80% take half that time (~${Math.round(l2Hrs * 0.5 * 10) / 10} hrs on L2).`);
        bullets.push('CHAdeMO fast charging runs full speed up to ~55–65% SOC then tapers above 80% (and slows to ~18–22 kW if pack heat exceeds 115°F).');
      } else {
        headline = 'Nissan Leaf charging takes ~4–10 hrs on Level 2 (240V), ~14–40 hrs on a standard 120V wall outlet, or ~30–45 min to 80% on CHAdeMO DC fast charge.';
        bullets.push('240V Level 2 (6.6 kW charger): ~3.5–4.5 hrs (24 kWh), ~6–7.5 hrs (40 kWh), or ~9–11 hrs (62 kWh Plus); early 2011–12 3.6 kW models take ~7 hrs.');
        bullets.push('120V Level 1 wall plug (~4–5 miles/hr): great for overnight daily commutes up to ~35–40 miles (~12–18 hrs for 24 kWh, 24–32 hrs for 40 kWh).');
        bullets.push('CHAdeMO DC Fast Charge: 20% to 80% in ~30–45 min (unplug near 80% since charging speed drops steeply past 80%).');
      }
      extraSourceIds.push('sae_j1772_chademo');
      skipKbAppend = true;
    } else {
      headline = cleanPassageText(stitched.stitchedHeadline) || 'Not actively charging. Plug into L1/L2 or CHAdeMO for live +kWh and taper ETA.';
      if (stitched.stitchedBullets.length) {
        bullets.push(...stitched.stitchedBullets.slice(0, targetBullets).map(b => cleanPassageText(b)));
        skipKbAppend = true;
      }
    }
    if (s1?.electrochem?.peakMv && bullets.length < targetBullets) {
      bullets.push(`Passive AC dQ/dV phase peak: ${s1.electrochem.peakMv} mV.`);
    }
    actions.push({ label: 'Open Power Flow', cmd: 'tab:power' });
  }
  // Branch H: Google-Style Stitched Multi-Source Knowledge Synthesis (434-card Vault + Pure-Text Leaf Encyclopedia)
  else if (hits.length > 0 || stitched.nuggets.length > 0) {
    const STOP_OR_GENERIC = new Set([
      'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'with', 'this', 'that', 'from',
      'they', 'have', 'has', 'had', 'what', 'when', 'where', 'which', 'who', 'why', 'how',
      'can', 'could', 'would', 'should', 'will', 'does', 'did', 'about', 'into', 'like', 'just',
      'very', 'much', 'many', 'more', 'most', 'some', 'any', 'think', 'tell', 'know',
      'good', 'bad', 'cool', 'nice', 'great', 'awesome', 'love', 'mine', 'mean',
      'take', 'takes', 'taking', 'lot', 'lots', 'big', 'come', 'comes', 'doing', 'right', 'now',
      'suck', 'sucks', 'sucking', 'trash', 'garbage', 'awful', 'terrible', 'stuff', 'thing'
    ]);
    const LEAF_TECH_TERM_RE = /\b(soh|hx|ah|ahr|gid|gids|bms|lbc|vcm|pdm|obc|obd|elm327|chademo|ccs|nacs|supercharger|adapter|rapidgate|turtle|regen|epedal|e-pedal|ptc|heat pump|heater|heating|heat|hvac|climate|defrost|ze0|aze0|ze1|lizard|dtc|p3\w+|u1\w+|b2\w+|c1\w+|24v-700|25v-655|26v-188|ntb\d+|recall|shunt|spread|12v|51r|tpms|evse|charge|charging|charger|kwh|degrad\w*|bar|bars|tire|tires|spare|tools|jack|lug|wrench|inflator|compressor|sealant|psi|axle|fuse|relay|gearbox|reduction|fluid|coolant|brake|torque|wiper|filter|tow|towing|flatbed|fob|vsp|abs|bcm|inverter|contactor|pyrofuse|can\s*bus)\b/i;
    const contentTokens = (ql.match(/[a-z0-9]{3,}/g) || []).filter(t => !STOP_OR_GENERIC.has(t));
    const topCard = hits[0]?.card || null;
    const cardBlob = topCard
      ? `${topCard.title || ''} ${(topCard.keywords || []).join(' ')} ${topCard.gist || ''} ${(topCard.facts || []).join(' ')}`.toLowerCase()
      : '';
    const tokenMatches = topCard
      ? contentTokens.filter(t => cardBlob.includes(t) || (t.endsWith('s') && cardBlob.includes(t.slice(0, -1)))).length
      : 0;
    const topNugget = stitched.nuggets[0] || null;
    const topNuggetBlob = topNugget
      ? `${topNugget.cardTitle || ''} ${topNugget.text || ''}`.toLowerCase()
      : '';
    const corpusTokenMatches = topNugget
      ? contentTokens.filter(
          t => topNuggetBlob.includes(t) || (t.endsWith('s') && topNuggetBlob.includes(t.slice(0, -1)))
        ).length
      : 0;
    const hasTechTerm = LEAF_TECH_TERM_RE.test(ql);
    const isTerminalCleaningCare = /\b(corrod\w*|buildup|dielectric\s*grease|terminal\s*posts?\s+after\s+cleaning)\b/.test(ql);
    const isCareDetailing = (/\b(carpet|carpets|upholstery|floor\s*mat|floor\s*mats|mats|stain|stains|odor|deodoriz\w*|smoke|smell|leather|leatherette|vinyl|dashboard|dash\s*plastic|paint|wax|polish|clay\s*bar|shampoo|vacuum|detailing|pet\s*hair|dog\s*hair|headliner|seat\s*cover|car\s*wash|microfiber|scuff|scratch|anti-?glare|wheel\s*cleaner|brake\s*dust|cowl\s*drain)\b/.test(ql) && !hasTechTerm) || isTerminalCleaningCare;
    const isExplicitWorldQ = /\b(who invented|who created|who discovered|who was|what is the capital|why is the sky|how tall is|when was .* born|explain quantum|define |what is (?:a |an |the )?solid[\s-]?state)\b/.test(ql) && !hasTechTerm;
    const candidateBlob = `${cardBlob} ${topNuggetBlob} ${stitched.stitchedHeadline || ''} ${(stitched.stitchedBullets || []).join(' ')}`.toLowerCase();
    const subjectCov = measureConstraintCoverage(query, candidateBlob);
    const missedDistinctiveSubject = subjectCov.subjectTokens.length >= 1 &&
      subjectCov.missingSubjectTokens.length === subjectCov.subjectTokens.length;
    const missesCoreNoun = missedDistinctiveSubject || (/\bsolid[\s-]?state\b/.test(ql) && !cardBlob.includes('solid') && !topNuggetBlob.includes('solid'));
    const cardStrong = !missesCoreNoun && Boolean(topCard) && (
      tokenMatches >= 2 ||
      (hasTechTerm && (tokenMatches >= 1 || hits[0].bm25 >= 0.22) && hits[0].score >= 0.28)
    );
    const tokenCoverage = contentTokens.length > 0 ? (corpusTokenMatches / contentTokens.length) : 0;
    const corpusStrong = !missesCoreNoun && stitched.nuggets.length > 0 && (
      (corpusTokenMatches >= 2 && tokenCoverage >= 0.55 && stitched.topPassageScore >= 0.40) ||
      (hasTechTerm && corpusTokenMatches >= 1 && stitched.topPassageScore >= 0.34)
    );
    const isConfident = !isExplicitWorldQ && !isCareDetailing && !missesCoreNoun && (cardStrong || corpusStrong);

    if (isConfident && stitched.stitchedHeadline) {
      headline = cleanPassageText(stitched.stitchedHeadline);
      bullets.push(...stitched.stitchedBullets.slice(0, targetBullets).map(b => cleanPassageText(b)));
      skipKbAppend = true;
    } else {
      lowConfidence = true;
      needsWebGrounding = true;
      skipKbAppend = true;
      const clipped = String(query || '').trim().slice(0, 64);
      headline = `I don't want to guess or throw an unrelated stat at "${clipped}".`;
      bullets.push('Rephrase slightly or ask about any Nissan Leaf year, chemistry, charging, range, upgrades, or fault codes — I handle all of that offline.');
    }
  } else {
    lowConfidence = true;
    needsWebGrounding = true;
    skipKbAppend = true;
    headline = 'Ask me anything about your Leaf, a driving decision, or a real-world check.';
  }

  // Append only deduplicated atomic nuggets (never dump raw card blocks)
  if (!skipKbAppend && stitched.stitchedBullets.length > 0) {
    for (const nugget of stitched.stitchedBullets) {
      if (bullets.length >= targetBullets) break;
      if (!bullets.includes(nugget)) bullets.push(nugget);
    }
  }
  const isHealthOrDiagQuery = /\b(health|status|pack|fault|dtc|code|tamper|buy|inspect|safe|12v|cell|spread|sag|turtle|error|issue|problem|diagnos|check)\b/.test(ql);
  if (!lowConfidence && isHealthOrDiagQuery && hypotheses.length > 0 && bullets.length < 3 && !headline.includes(hypotheses[0].title)) {
    bullets.push(`${hypotheses[0].title} (${hypotheses[0].confidencePct}%): ${hypotheses[0].evidence[0] || hypotheses[0].gist}`);
  }

  // Collect primary citations from retrieved cards + active causal hypotheses
  const allSourceIds = [...extraSourceIds];
  if (!lowConfidence) {
    for (const h of hits) {
      for (const sid of (h.card.sourceIds || [])) allSourceIds.push(sid);
    }
  }
  const citations = resolveCitations(allSourceIds, sourcesMap);

  const cardSources = lowConfidence ? [] : hits.map(h => ({
    id: h.card.id,
    title: h.card.title,
    category: h.card.category,
    gist: h.card.gist,
    facts: h.card.facts,
    actions: h.card.actions,
    sourceIds: h.card.sourceIds,
    score: Math.round(h.score * 1000) / 1000,
    cosine: h.cosine,
    bm25: h.bm25,
    triggerBoost: h.triggerBoost
  }));

  // Surface contributing Pure-Text Encyclopedia passages in sources when they answered the query
  const seenSrcIds = new Set(cardSources.map(s => s.id));
  const corpusSources = lowConfidence ? [] : stitched.nuggets
    .filter(n => n.cardId && String(n.cardId).startsWith('txt_') && !seenSrcIds.has(n.cardId))
    .reduce((acc, n) => {
      if (!seenSrcIds.has(n.cardId)) {
        seenSrcIds.add(n.cardId);
        acc.push({
          id: n.cardId,
          title: n.cardTitle,
          category: n.sourceBadge || 'Leaf Encyclopedia',
          gist: n.text,
          facts: [],
          actions: [],
          sourceIds: [],
          score: n.score
        });
      }
      return acc;
    }, [])
    .slice(0, 4);

  const sources = [...cardSources, ...corpusSources];
  const resolvedInDomain = Boolean(intentResult.inDomain || !lowConfidence);

  return {
    headline,
    bullets: bullets.slice(0, targetBullets),
    evidence,
    actions: (lowConfidence || !resolvedInDomain) ? [] : actions.slice(0, 3),
    speedTable: (lowConfidence || !resolvedInDomain) ? null : (speedTable || null),
    citations,
    sources,
    lowConfidence,
    needsWebGrounding,
    proof: {
      intent: intentResult.primaryIntent,
      intentConfidence: intentResult.confidence,
      inDomain: resolvedInDomain,
      physicsMath,
      hypotheses: hypotheses.slice(0, 3),
      cellOutliers: cellAnom?.outliers || [],
      sohSlope,
      citations
    },
    latencyMs,
    mode
  };
}
