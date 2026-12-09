// LeafPulse v12.0 — Thalamus & Limbic Appraisal ("Consciousness & Situational Awareness Engine")
// Fuses live CAN telemetry, phone IMU/baro motion, thermal/weather environment, and human affective tone.

export function appraiseUserAffect(rawQuery = '', history = []) {
  const q = String(rawQuery || '').trim();
  const ql = q.toLowerCase();

  if (/^(hey|hi|hello|yo|sup|good morning|good evening|morning|how are you|how's it going|what's up)\b/i.test(ql) ||
      /\b(how are we (doing|looking)|everything (good|ok|okay)|check on (the |my )?(car|leaf|pack)|status check)\b/i.test(ql)) {
    return { mood: 'social_checkin', register: 'warm_partner', frustration: false, urgency: false };
  }
  if (/\b(cool|awesome|love|fun|favorite|why do people|why is the leaf|why are .* leafs|special|interesting|weird|quirky)\b/i.test(ql) &&
      !/\b(coolant|cool[\s-]?climate|cooling|overheat|temp|temperature)\b/i.test(ql)) {
    return { mood: 'curious_enthusiast', register: 'warm_enthusiastic', frustration: false, urgency: false };
  }
  if (/\b(turtle|stranded|stuck|won'?t start|dead|smoke|fire|red triangle|breakdown|emergency|limp|urgent)\b/i.test(ql)) {
    return { mood: 'anxious_urgent', register: 'urgent_protective', frustration: false, urgency: true };
  }
  if (/\b(pathetic|garbage|stupid|sucks|broken|useless|wrong|doesn'?t work|retarded|dumb|wtf|crap|terrible)\b/i.test(ql)) {
    return { mood: 'frustrated', register: 'calm_direct', frustration: true, urgency: false };
  }
  if (/\b(should i|worth it|buy|walk away|make it|can i reach|safe to|risk|recommend|decide|better to|which should)\b/i.test(ql)) {
    return { mood: 'decision_seeking', register: 'decisive_advisor', frustration: false, urgency: false };
  }
  if (/\b(feel|sluggish|slow|heavy|noise|shake|vibrate|weird|strange|why does my)\b/i.test(ql)) {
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

  const v12 = liveCtx.volt12V ?? null;
  const spread = snap?.spread ?? null;
  const soh = snap?.soh ?? null;
  const soc = snap?.soc ?? null;
  const dtcs = liveCtx.activeDtcs || [];
  const tempF = snap?.avgF ?? liveCtx.ambientF ?? null;

  // Determine genuine background watches (only surfaced when appropriate, never hijacking unrelated topics)
  const watches = [];
  if (v12 !== null && Number.isFinite(v12) && v12 < 12.1 && !isCharging && !isMoving) {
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
    : 'OBD offline (ready for hypothetical analysis or online help)';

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
      soc, soh, hx: snap?.hx ?? null, spread, weakIdx: snap?.weakIdx ?? null,
      safeMaxKw: s1?.sag?.safeMaxKw ?? null, v12, tempF, dtcCount: dtcs.length
    },
    watches,
    timeOfDay,
    summary
  };
}
