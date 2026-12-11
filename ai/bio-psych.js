// LeafPulse v13.0 — Psychological & Physiological Awareness Engine
// Understands human stress, cognitive load, fatigue, hydration, thermal comfort, and maps battery physics to intuitive physiology.

export function evaluateBioPsychState({ query = '', ql = '', conscious = {}, liveCtx = {} } = {}) {
  const hour = new Date().getHours();
  const lateNight = hour >= 23 || hour < 5;
  const speedMph = conscious.motion?.speedMph || 0;
  const tempF = conscious.physiology?.tempF ?? liveCtx.ambientF ?? null;
  const hasExplicitCalmWords = /\b(panic|panicking|worried|scared|anxious|stress|stressed|freaking out|overwhelmed|calm me|nervous|afraid)\b/i.test(ql);
  const hasTechFault = /\b(turtle|dtc|code|fault|sag|soc drop|won't start|contactor|obc|pdm|chademo|rapidgate|heater|ptc|regen|hill|fire|hazard|thermal|runaway|chemistry|explode|smoke|burn|lmo|nca|dead cell|bad cell|cell module|weak module|soh|hx|12v)\b/i.test(ql);
  const isGlossaryAsk = /^(?:what\s+(?:does|do|is|are)\s+|define\s+|meaning\s+of\s+)/i.test(ql) && /\b(mean|stand\s+for|versus|vs\.?|define|meaning|slang|term)\b/i.test(ql);
  const isAnxious = !isGlossaryAsk && ((hasExplicitCalmWords && !hasTechFault) || (conscious.affect?.mood === 'anxious_urgent' && !hasTechFault && !/\?$/.test(ql)));
  const isFatigueTopic = !isGlossaryAsk && /\b(tired|exhausted|sleepy|drowsy|fatigue|focus|alert|hydrate|dehydrat|headache|night drive|stay awake)\b/i.test(ql);
  const isRangeAnxiety = !isGlossaryAsk && /\b(range anxiety|worried about making it|run(?:ning)? out of battery|stranded)\b/i.test(ql);

  const physiologicalWatch = [];
  if (lateNight && (speedMph >= 25 || /\b(trip|drive|miles|home)\b/i.test(ql))) {
    physiologicalWatch.push('Late-night circadian window: human vigilance & microsleep reaction speed dip sharply after midnight — plan a quick stretch/water stop if eyes feel heavy.');
  }
  if (tempF !== null && tempF <= 32) {
    physiologicalWatch.push('Subfreezing physiology: just like shivering muscles burn energy fast, cold lithium electrolyte moves slower — preheating cabin + seats on plug protects both your focus and battery.');
  }

  // Direct psychological / physiological query handling
  if (isFatigueTopic) {
    return {
      handled: true,
      headline: 'Your brain and reaction time are the most critical system in the car — fatigue slows reflexes more than you feel in the moment.',
      bullets: [
        'Physiological Reality (Sleep & Circadian Biology): Driving after 17+ hours awake or during midnight–5 AM drops hazard-scanning speed similarly to mild alcohol impairment; rolling windows down or loud music only masks fatigue for minutes.',
        'Body Care Check: Hydrate with water, drop cabin heat slightly from over-warm (~66–68°F stays alert without drowsiness), or take a 15–20 minute rest stop rather than pushing through.',
        ...(conscious.motion?.isMoving ? [`Live posture: you’re currently moving at ${speedMph} mph — choose safety over schedule if eyelids feel heavy.`] : [])
      ].slice(0, 3),
      tool: 'Physio-Psych Care',
      physiologicalWatch
    };
  }

  if (isRangeAnxiety || isAnxious) {
    const snap = liveCtx.snap || null;
    const rangeLine = (snap && snap.milesSelected !== null)
      ? `Right now you actually have ~${snap.milesSelected} usable miles (${snap.soc}% SOC) with a ${snap.spread} mV balanced pack — breathe easy and let’s work cleanly off real numbers.`
      : 'Range anxiety usually comes from guessing off the dashboard Guess-O-Meter; let’s ground decisions on actual kWh, speed (55 mph cuts drag ~28% vs 65), and elevation.';
    return {
      handled: true,
      headline: 'Take a breath — clarity beats worry every time when you replace guesswork with one clear plan.',
      bullets: [
        `Psychological Calm: Stress narrows your field of view and pushes hasty decisions. One steady rule: drop 5–10 mph (65 → 55 mph), flip to ECO, and use seat heat instead of cabin air.`,
        `Real Situation: ${rangeLine}`,
        'Actionable Anchor: Pick the nearest safe Level 2/CHAdeMO buffer well before 15% SOC so you always stay in control.'
      ],
      tool: 'Psych & Calm Co-Pilot',
      physiologicalWatch
    };
  }

  return {
    handled: false,
    physiologicalWatch
  };
}

export function getBatteryPhysiologyAnalogy(topic = '') {
  const t = String(topic || '').toLowerCase();
  if (/cold|winter|resistance|sag/.test(t)) {
    return 'Think of cold cells like stiff cold muscles: the energy is still inside, but sluggish internal ions cause sharper temporary tension drops until they warm up.';
  }
  if (/12v|aux|starter/.test(t)) {
    return 'Your 12V battery acts like the car’s pacemaker spark — even with plenty of main pack charge, high-voltage contactors won’t wake without a healthy 12V pulse.';
  }
  if (/balance|spread|shunt/.test(t)) {
    return 'Cell balancing works like keeping hikers paced together: passive shunts let higher cells pause at the top so the slowest cell catches up evenly.';
  }
  return null;
}
