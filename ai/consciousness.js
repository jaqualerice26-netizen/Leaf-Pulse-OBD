// LeafPulse v16.0 — Thalamus & Limbic Appraisal ("Consciousness & Situational Awareness Engine")
// Separates real vehicle/feature malfunctions ("preheater doesn't work") from frustration directed at the AI.

const VEHICLE_OR_FEATURE_RE = /\b(car|leaf|preheat\w*|heater|ptc|battery|pack|charg\w*|app|nissanconnect|12v|cell|cells|range|brake|tire|regen|ac|a\/c|hvac|timer|obd|adapter|plug|dash|wiper|door|window|key|fob|port|cable|evse|discontinued|fan|screen|button|mirror|light|motor|inverter|coolant|spare|jack|tools)\b/i;
const ASSISTANT_TARGET_RE = /\b(your answer|this ai|this bot|copilot|leafmind|making no sense|not making sense|horrible answer|terrible answer|stupid answer|wrong answer|stop guessing|useless answer|you(?:'re| are) wrong|you(?:'re| are) guessing|you missed|you didn'?t answer)\b/i;
const GRATITUDE_RE = /\b(thanks?|thank\s*you|thanking\s+you|thx|ty|appreciate\s*(?:it|you)|you(?:'?re|r|\s+are)\s+(?:the\s+)?(?:best|awesome|great|amazing|helpful)|you\s+rock|good\s+job|cheers|much\s+obliged)\b/i;

export function appraiseUserAffect(rawQuery = '', history = []) {
  const q = String(rawQuery || '').trim();
  const ql = q.toLowerCase();

  if (
    GRATITUDE_RE.test(ql) &&
    !/\b(wrong|broken|doesn'?t work|not working|help|code|dtc|charge|range|heater|tire|spare)\b/i.test(ql)
  ) {
    return { mood: 'appreciative', register: 'warm_partner', frustration: false, urgency: false };
  }

  if (
    /^(hey|hi|hello|yo|sup|good morning|good afternoon|good evening|morning|how are you|how's it going|what's up)\b/i.test(ql) ||
    /\b(how are we (doing|looking)|everything (good|ok|okay)|check on (the |my )?(car|leaf|pack)|status check)\b/i.test(ql) ||
    /^(?:are\s+we\s+|we\s+|is\s+everything\s+|everything\s+|all\s+|you\s+)?(?:good|ok|okay|alright|fine|doing\s+(?:good|ok|okay|well))\s*[?!.]*$/i.test(ql)
  ) {
    return { mood: 'social_checkin', register: 'warm_partner', frustration: false, urgency: false };
  }

  if (
    /\b(cool|awesome|love|fun|favorite|why do people|why is the leaf|why are .* leafs|special|interesting|weird|quirky)\b/i.test(ql) &&
    !/\b(coolant|cool[\s-]?climate|cooling|overheat|temp|temperature)\b/i.test(ql)
  ) {
    return { mood: 'curious_enthusiast', register: 'warm_enthusiastic', frustration: false, urgency: false };
  }
  const isComponentDeadQ = /\bdead\s+(?:cell|cells|module|modules|pack|12v|aux|battery)\b/i.test(ql);
  if (!isComponentDeadQ && /\b(turtle|stranded|stuck|won'?t start|dead|smoke|fire|red triangle|breakdown|emergency|limp|urgent)\b/i.test(ql)) {
    return { mood: 'anxious_urgent', register: 'urgent_protective', frustration: false, urgency: true };
  }

  const mentionsVehicleFeature = VEHICLE_OR_FEATURE_RE.test(ql);
  const targetsAssistant = ASSISTANT_TARGET_RE.test(ql);

  // Only flag AI frustration when the user is actually upset with the assistant — never on car malfunctions
  const strongFrustration = /\b(pathetic|garbage|stupid|sucks?|useless|dumb|wtf|crap|terrible)\b/i.test(ql);
  const softNegation = /\b(broken|wrong|doesn'?t work|won'?t work|stopped working|not working|discontinued)\b/i.test(ql);

  if (targetsAssistant || (strongFrustration && !mentionsVehicleFeature)) {
    return { mood: 'frustrated', register: 'calm_direct', frustration: true, urgency: false };
  }

  if (softNegation && mentionsVehicleFeature) {
    return { mood: 'observant_concern', register: 'empathetic_diagnostic', frustration: false, urgency: false };
  }

  if (/\b(should i|worth it|buy|walk away|make it|can i reach|safe to|risk|recommend|decide|better to|which should)\b/i.test(ql)) {
    return { mood: 'decision_seeking', register: 'decisive_advisor', frustration: false, urgency: false };
  }

  if (/\b(feel|sluggish|slow|heavy|noise|shake|vibrate|weird|strange|why does my|dead cell|bad module)\b/i.test(ql)) {
    return { mood: 'observant_concern', register: 'empathetic_diagnostic', frustration: false, urgency: false };
  }

  return { mood: 'curious_analytical', register: 'clear_human', frustration: false, urgency: false };
}

export function buildConsciousState({ query = '', liveCtx = {}, history = [], now = Date.now() } = {}) {
  const snap = liveCtx.snap || null;
  const s1 = liveCtx.system1 || snap?.system1 || null;
  const affect = appraiseUserAffect(query, history);

  const speedKph = Number(liveCtx.speedKph ?? snap?.speedKph ?? 0);
  const speedMph = Math.round(speedKph * 0.621371);
  const gradePct = Number(s1?.grade?.gradePct ?? 0);
  const rmsG = Number(s1?.grade?.roadRoughnessRms ?? 0);
  const isCharging = Boolean(liveCtx.isCharging || snap?.pwr?.isCharging);
  const isRegen = Boolean(snap?.pwr?.isRegen);
  const isMoving = speedKph > 1.5;

  let motionState = 'parked';
  if (isCharging) motionState = Number(snap?.kw) >= 12 ? 'fast_charging' : 'ac_charging';
  else if (isMoving && Math.abs(gradePct) >= 3.5) motionState = gradePct > 0 ? 'climbing_grade' : 'descending_regen';
  else if (isMoving && (snap?.amps || 0) >= 40) motionState = 'hard_acceleration';
  else if (isMoving && isRegen) motionState = 'braking_regen';
  else if (isMoving) motionState = speedMph >= 55 ? 'highway_cruise' : 'city_driving';

  const v12 = (liveCtx.volt12V !== null && liveCtx.volt12V !== undefined && Number.isFinite(Number(liveCtx.volt12V)))
    ? Number(liveCtx.volt12V)
    : null;
  const spread = snap?.spread ?? null;
  const soh = snap?.soh ?? null;
  const soc = snap?.soc ?? null;
  const dtcs = liveCtx.activeDtcs || [];
  const tempF = snap?.avgF ?? liveCtx.ambientF ?? null;

  // Genuine background watches strictly from LIVE telemetry (never from missing/null sensors)
  const watches = [];
  if (v12 !== null && v12 < 12.1 && !isCharging && !isMoving) {
    watches.push({
      id: 'low_12v',
      severity: 'high',
      msg: `12V auxiliary battery is sitting low at ${v12.toFixed(1)} V (risk of sluggish boot or false U1000 codes)`
    });
  }
  if (spread !== null && spread >= 60) {
    watches.push({
      id: 'cell_imbalance',
      severity: spread >= 100 ? 'high' : 'medium',
      msg: `cell spread is ${spread} mV with #${snap?.weakIdx || '?'} pulling lowest`
    });
  }
  if (soh !== null && soh < 50) {
    watches.push({
      id: 'aged_pack',
      severity: 'info',
      msg: `pack is well-worn at ${soh.toFixed(1)}% SOH (best suited for local trips with buffer)`
    });
  }
  if (dtcs.length > 0) {
    watches.push({
      id: 'active_dtcs',
      severity: 'medium',
      msg: `${dtcs.length} active fault code${dtcs.length > 1 ? 's' : ''} (${dtcs[0].code})`
    });
  }

  const hour = new Date(now).getHours();
  const timeOfDay = hour < 6 ? 'late night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'night';
  const summary = snap
    ? `${motionState.replace(/_/g, ' ')} in your ${snap.packLabel || 'Leaf'} (${soc ?? '--'}% SOC, ${soh ?? '--'}% SOH, ${spread ?? '--'} mV spread${v12 !== null ? `, 12V ${v12.toFixed(1)}V` : ''})`
    : 'OBD offline (Dual-Brain offline knowledge and scenario physics ready)';

  return {
    affect,
    motion: {
      state: motionState,
      isMoving,
      isCharging,
      isRegen,
      speedMph,
      gradePct: Math.round(gradePct * 10) / 10,
      roadRoughnessRms: rmsG
    },
    physiology: {
      soc,
      soh,
      hx: snap?.hx ?? null,
      spread,
      weakIdx: snap?.weakIdx ?? null,
      safeMaxKw: s1?.sag?.safeMaxKw ?? null,
      v12,
      tempF,
      dtcCount: dtcs.length
    },
    watches,
    timeOfDay,
    summary
  };
}
