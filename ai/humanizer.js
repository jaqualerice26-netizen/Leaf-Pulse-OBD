// LeafPulse v12.0 — Human Conversational Cortex ("Broca/Wernicke Natural Partner Voice")
// Replaces robotic flashcard dumping with grounded, empathetic, situationally aware human speech.

export function composeHumanDecisionResponse(decision, conscious, liveCtx = {}) {
  if (!decision) return null;
  const labels = {
    GO: 'You’re good to go',
    ADJUST_SPEED: 'Makeable, just ease off the speed',
    CHARGE_FIRST: 'Plug in first — don’t gamble this one',
    WALK_AWAY_OR_VERIFY: 'Hold on — suspect BMS numbers',
    SOLID_BUY: 'Looks like an honest, clean pack',
    NEGOTIATE_WITH_EYES_OPEN: 'Driveable local Leaf — negotiate the price',
    DISCOUNT_HEAVILY_OR_PASS: 'Heavy wear — only worth commuter-beater money',
    CHARGE_OR_SWAP_12V_SOON: 'Pack cells look fine, but tend to that 12V battery',
    WEAK_MODULE_LOAD_CARE: 'Take it gentle — one cell group is lagging',
    ALL_SYSTEMS_STEADY: 'Everything looks calm and healthy'
  };
  const headline = `${labels[decision.verdict] || decision.verdict} (${decision.confidencePct}% confidence).`;
  const bullets = [decision.rationale, decision.advice].filter(Boolean);
  return {
    headline,
    bullets,
    tool: 'Decision Cortex',
    isHumanized: true
  };
}

export function composeHumanConversationalResponse({ query = '', ql = '', conscious, liveCtx = {}, convState = {} } = {}) {
  const snap = liveCtx.snap || null;
  const affect = conscious.affect;
  const v12 = conscious.physiology.v12;
  const spread = conscious.physiology.spread;
  const soh = conscious.physiology.soh;
  const soc = conscious.physiology.soc;

  // 1) Enthusiast / Cultural / "Why are Nissan Leafs cool?" conversations (NEVER match "cool-climate" thermal fade!)
  if (affect.mood === 'curious_enthusiast' && /\b(leaf|leafs|leaves|ev|electric car)\b/.test(ql)) {
    const bullets = [
      'Instant, silent electric torque off the line with no transmission shifting, no oil changes, no timing belts, and regenerative braking that saves brake pads for 100k+ miles.',
      'It was the world’s first affordable mass-market EV (2010), proving simple air-cooled simplicity can outlast expectations — and old packs even power second-life solar storage.'
    ];
    if (snap && spread !== null) {
      bullets.push(
        `Yours is proof sitting right here: your ${snap.packLabel || 'Leaf'} is holding ${spread <= 25 ? `a super tidy ${spread} mV cell balance` : `${spread} mV spread`} at ${soc ?? '--'}% SOC${soh !== null ? ` (${soh}% SOH)` : ''}.`
      );
    }
    return {
      headline: 'Honestly, the Nissan Leaf is cool because it proved an everyday electric car doesn’t need to be complicated to be brilliant.',
      bullets,
      actions: [{ label: 'Open Power Flow', cmd: 'tab:power' }],
      tool: 'Human Partner Voice',
      isHumanized: true
    };
  }

  // 2) Social Check-In / "How are we doing" / "What's up" / Casual pulse check
  if (affect.mood === 'social_checkin') {
    if (!snap) {
      return {
        headline: `Good ${conscious.timeOfDay} — I’m here and ready whenever you plug in or connect the OBD adapter.`,
        bullets: [
          'Once connected, I track live motion, grade, 96-cell voltage balance, and predict your real arrival SOC without guessing.',
          'You can still ask me about any Leaf year, cold-weather physics, battery swaps, or general questions anytime.'
        ],
        actions: [],
        tool: 'Situational Check-In',
        isHumanized: true
      };
    }

    const motionWord = conscious.motion.isCharging
      ? 'plugged in and charging'
      : conscious.motion.isMoving
        ? `cruising at ${conscious.motion.speedMph} mph`
        : 'parked calmly';
    const balanceNote = spread !== null
      ? (spread <= 25 ? `your 96 cells are tightly balanced at ${spread} mV` : `cell spread is ${spread} mV (weakest #${snap.weakIdx})`)
      : 'cells look stable';
    const urgent12V = (v12 !== null && v12 < 12.1 && !conscious.motion.isCharging && !conscious.motion.isMoving)
      ? `One heads-up: the 12V battery is resting low at ${v12.toFixed(1)} V, so I’d toss a trickle charger on it tonight before it struggles to close the contactors.`
      : null;

    const headline = `Doing steady right now — we’re ${motionWord} in your ${snap.packLabel || 'Leaf'} at ${soc ?? '--'}% SOC${snap.milesSelected ? ` (~${snap.milesSelected} mi usable)` : ''}.`;
    const bullets = [
      `Pack check: ${soh ?? '--'}% SOH and ${balanceNote}.`,
      urgent12V || `Thermal & readiness look clean${conscious.physiology.tempF !== null ? ` (pack at ${conscious.physiology.tempF}°F)` : ''}.`
    ].filter(Boolean);

    return {
      headline,
      bullets,
      actions: [{ label: 'Open 96-Cell Map', cmd: 'tab:cells' }],
      tool: 'Situational Check-In',
      isHumanized: true
    };
  }

  // 3) Frustrated challenge ("this sucks", "why did you say that", etc.)
  if (affect.frustration) {
    return {
      headline: 'Fair call — when my old search matcher guessed by keywords instead of listening to context, it sounded robotic.',
      bullets: [
        `I’m tracking your actual live context (${conscious.summary}) and separating math/decisions from plain conversation.`,
        'Ask me straight what you want to check — range, chemistry, a sound or symptom, or whether to charge/buy — and I’ll answer directly without fluff.'
      ],
      actions: [],
      tool: 'Conscious Reset',
      isHumanized: true
    };
  }

  return null;
}

export function buildGgfSystemPrompt(conscious, decision = null) {
  const decTxt = decision ? `Decision verdict: ${decision.verdict} (${decision.rationale} ${decision.advice})` : 'No active decision override.';
  return [
    'You are LeafMind, a sharp, warm, human EV master technician and driving co-pilot inside the car.',
    `Situational context: ${conscious.summary}.`,
    `User emotional tone: ${conscious.affect.mood} (${conscious.affect.register}).`,
    decTxt,
    'Never invent live numbers or contradict the decision verdict. Respond in 2-4 crisp, natural human sentences.'
  ].join(' ');
}
