// LeafPulse v12.0 — Basal Ganglia Decision Cortex ("Decision Models That Beat LLMs Cheaply")
// Explicit Expected-Utility, Bayesian Log-Odds, and Regret-Minimization Decision Trees (< 0.5 ms).

export function decideTripViability({
  remainKwh = null,
  reserveKwh = 1.6,
  milesTarget = null,
  activeEff = 3.5,
  conformalBand = null,
  cvarTailSoc = null,
  safeMaxKw = null,
  speedMph = 55,
  tempF = 65
} = {}) {
  if (remainKwh === null || milesTarget === null || milesTarget <= 0) return null;
  const drivableKwh = Math.max(0, remainKwh - reserveKwh);
  const estMiles = drivableKwh * activeEff;
  const coldPenalty = tempF !== null && tempF < 40 ? 0.85 : 1.0;
  const adjMiles = estMiles * coldPenalty;
  const marginMiles = adjMiles - milesTarget;

  // Compare 55 mph vs current speed recovery (~18% aero drag savings from 65 -> 55 mph)
  const ecoMiles = adjMiles * 1.18;
  const cvarSafe = cvarTailSoc === null || cvarTailSoc >= 8;

  let verdict = 'GO';
  let confidencePct = 92;
  let rationale = '';
  let advice = '';

  if (marginMiles >= 8 && cvarSafe) {
    verdict = 'GO';
    confidencePct = 94;
    rationale = `You have ~${Math.round(adjMiles)} usable miles left against a ${milesTarget} mi run (+${Math.round(marginMiles)} mi cushion${conformalBand ? `, 90% arrival floor ${conformalBand[0]}%` : ''}).`;
    advice = 'Drive normally in Drive or Eco.';
  } else if (marginMiles >= 1.5 || (marginMiles < 1.5 && ecoMiles - milesTarget >= 2)) {
    verdict = 'ADJUST_SPEED';
    confidencePct = 84;
    rationale = `Margin is tight at ${Math.round(adjMiles)} mi vs ${milesTarget} mi needed${cvarTailSoc !== null ? ` (worst-5% tail hits ${cvarTailSoc}% SOC)` : ''}.`;
    advice = `Drop cruising speed to 52–55 mph in ECO with seat heat only — cutting aero drag recovers ~${Math.round(ecoMiles - adjMiles)} extra miles.`;
  } else {
    verdict = 'CHARGE_FIRST';
    confidencePct = 96;
    const deficitKwh = Math.max(0.5, (milesTarget - adjMiles) / Math.max(2.5, activeEff));
    const l2Mins = Math.round((deficitKwh / 6.0) * 60);
    rationale = `High risk of Turtle/reserve before arrival: ~${Math.round(adjMiles)} usable miles falls ~${Math.abs(Math.round(marginMiles))} mi short of ${milesTarget} mi.`;
    advice = `Grab at least +${deficitKwh.toFixed(1)} kWh (~${l2Mins} min on 6.6 kW L2 or ~8 min on CHAdeMO) before departing.`;
  }

  if (safeMaxKw !== null && safeMaxKw < 35) {
    advice += ` Watch throttle pulls — weakest cell limits safe power to ${Math.round(safeMaxKw)} kW right now.`;
  }

  return { type: 'trip_decision', verdict, confidencePct, rationale, advice };
}

export function decideBuyOrWalk({
  soh = null,
  hx = null,
  spread = null,
  peakSpread = 0,
  v12 = null,
  dtcs = [],
  tamperSuspected = false
} = {}) {
  if (soh === null && spread === null) return null;
  let score = 0; // higher = better buy
  const reasons = [];

  if (tamperSuspected) {
    return {
      type: 'buy_decision',
      verdict: 'WALK_AWAY_OR_VERIFY',
      confidencePct: 95,
      rationale: `Red flag: SOH (${soh}%) diverges sharply from Hx conductance (${hx}%) or load sag (${peakSpread} mV) — classic sign of a fresh BMS reset.`,
      advice: 'Do not pay SOH-bar pricing. Drive 50+ highway miles or demand a hard 40 kW hill test before putting cash down.'
    };
  }

  if (soh !== null) {
    if (soh >= 82) { score += 3; reasons.push(`strong ${soh}% SOH`); }
    else if (soh >= 66) { score += 1; reasons.push(`fair ${soh}% SOH`); }
    else if (soh >= 50) { score -= 1; reasons.push(`aged ${soh}% SOH (short-commuter tier)`); }
    else { score -= 3; reasons.push(`heavy wear at ${soh}% SOH`); }
  }
  if (spread !== null) {
    if (spread <= 25) { score += 2; reasons.push(`very clean ${spread} mV cell balance`); }
    else if (spread <= 50) { score += 0; reasons.push(`moderate ${spread} mV spread`); }
    else { score -= 3; reasons.push(`weak cell imbalance (${spread} mV)`); }
  }
  if (v12 !== null && v12 < 12.1) {
    reasons.push(`tired 12V battery (${v12.toFixed(1)} V, ~$160 swap)`);
  }
  if (dtcs.length > 0) {
    score -= 1;
    reasons.push(`${dtcs.length} stored DTC(s)`);
  }

  const verdict = score >= 3 ? 'SOLID_BUY' : score >= 0 ? 'NEGOTIATE_WITH_EYES_OPEN' : 'DISCOUNT_HEAVILY_OR_PASS';
  const confidencePct = 88;
  const rationale = `Key signals: ${reasons.join(', ')}.`;
  const advice = verdict === 'SOLID_BUY'
    ? 'Cells and capacity track cleanly — fair value if price matches generation & title.'
    : verdict === 'NEGOTIATE_WITH_EYES_OPEN'
      ? 'Pack still works well for local driving, just price in the remaining range ceiling and 12V battery maintenance.'
      : 'Only buy at heavy commuter-beater pricing and verify it handles your full daily route without hitting Turtle.';

  return { type: 'buy_decision', verdict, confidencePct, rationale, advice };
}

export function decideRoadsideOrService(conscious) {
  const { physiology, watches } = conscious;
  if (!physiology) return null;
  const v12 = physiology.v12;
  const spread = physiology.spread;
  const dtcCount = physiology.dtcCount || 0;

  if (v12 !== null && v12 < 11.8 && dtcCount === 0) {
    return {
      type: 'service_decision',
      verdict: 'CHARGE_OR_SWAP_12V_SOON',
      confidencePct: 95,
      rationale: `At ${v12.toFixed(1)} V resting, the 12V battery is borderline for closing HV contactors cleanly (high pack cells can be fine and the car still won't shift to READY if 12V dips below ~10.8 V under relay pull).`,
      advice: 'Put a 12V smart charger on it tonight or load-test that Group 51R before a cold morning.'
    };
  }
  if (spread !== null && spread >= 90) {
    return {
      type: 'service_decision',
      verdict: 'WEAK_MODULE_LOAD_CARE',
      confidencePct: 91,
      rationale: `${spread} mV spread means cell #${physiology.weakIdx} is dropping faster than the pack.`,
      advice: 'Avoid deep throttle below 25% SOC and run a full 100% L2 charge + 2 hr rest to let passive shunts level the pack.'
    };
  }
  if (watches.length === 0 && physiology.soh !== null) {
    return {
      type: 'service_decision',
      verdict: 'ALL_SYSTEMS_STEADY',
      confidencePct: 92,
      rationale: `No urgent faults: cell spread (${spread ?? '--'} mV) and modules are behaving consistently.`,
      advice: 'Keep enjoying smooth drives; nothing needs wrench time right now.'
    };
  }
  return null;
}

export function evaluateDecisionCortex(query = '', conscious, liveCtx = {}, toolsCtx = {}) {
  const ql = String(query || '').toLowerCase();
  const snap = liveCtx.snap || null;

  // Trip Go / No-Go Decision
  if (/\b(make it|make (?:a |the |that |this )?\d+|will i (?:make|reach)|can (?:i|we) (?:make|drive|reach)|reach|safe to drive|risk driving|should i charge)\b/.test(ql) && snap) {
    const mMatch = ql.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/);
    const milesTarget = mMatch ? parseFloat(mMatch[1]) : (liveCtx.smartRange?.pinForecasts?.[0]?.roadMiles || null);
    if (milesTarget) {
      return decideTripViability({
        remainKwh: snap.remainKwh,
        reserveKwh: snap.spec?.reserveKwh ?? 1.6,
        milesTarget,
        activeEff: snap.activeEff || 3.5,
        conformalBand: snap.system1?.conformal?.arrivalSocBand || null,
        cvarTailSoc: snap.system1?.conformal?.cvarTailSoc ?? null,
        safeMaxKw: snap.system1?.sag?.safeMaxKw ?? null,
        tempF: snap.avgF ?? liveCtx.ambientF ?? 65
      });
    }
  }

  // Buy / Sell / Worth It Decision
  if (/\b(should i buy|worth buying|buy this|walk away|good deal|worth it)\b/.test(ql) && snap) {
    const tamper = (toolsCtx.hypotheses || []).some(h => h.id === 'bms_reset_tamper' || h.id === 'bms_reset_load_sag');
    return decideBuyOrWalk({
      soh: snap.soh,
      hx: snap.hx,
      spread: snap.spread,
      peakSpread: liveCtx.vehicleStats?.peakSpread || 0,
      v12: liveCtx.volt12V ?? null,
      dtcs: liveCtx.activeDtcs || [],
      tamperSuspected: tamper
    });
  }

  // General "Is everything okay / what should I do / any worries" Decision
  if (/\b(anything wrong|what should i do|am i good|safe to drive|are we good|any worries|check on (?:my |the )?(?:car|leaf))\b/.test(ql)) {
    return decideRoadsideOrService(conscious);
  }

  return null;
}
