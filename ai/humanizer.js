// LeafPulse v16.1 — Human Conversational Cortex ("Broca/Wernicke Natural Partner Voice")
// Gives LeafMind a grounded, warm Leaf-enthusiast personality & cleanly handles meta-clarifications
// without ever hijacking broken-car questions into Conscious Reset apologies.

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

  // 0) Favorite / Best Nissan Leaf Year Personality Answer (stops BMS Tamper hijack!)
  if (
    /\b(fav|favorite|favourite|best|prefer|pick)\b/i.test(ql) &&
    /\b(year|years|gen|generation|model)\b/i.test(ql) &&
    /\b(leaf|nissan|pack|ev)\b/i.test(ql)
  ) {
    const ownNote = snap
      ? `Right now you’re riding with a ${snap.packLabel || 'Nissan Leaf'}${soh !== null ? ` holding ${soh}% SOH` : ''}.`
      : '';
    return {
      headline: 'If I had to pick one favorite Nissan Leaf year, I’d take the 2015 AZE0 SV/SL "Lizard Pack" for pure bulletproof reliability — or a 2019+ 62 kWh Plus for real highway legs.',
      bullets: [
        '2015 AZE0 (24 kWh Lizard chemistry): tough-as-nails cells, heat-pump cabin warmth (SV/SL), 6.6 kW charger, and dead-simple air cooling.',
        '2018+ ZE1 40 kWh & 2019+ 62 kWh Plus: sharp styling, e-Pedal one-pedal driving, and 150–215+ miles of real-world range.',
        ownNote || '2011–2012 ZE0 originals get endless respect though — simple pioneer EVs that keep running happily around town well past a decade.'
      ].filter(Boolean),
      actions: [{ label: 'Compare Chemistry', cmd: 'ask:How do ZE0, Lizard, 40 kWh, and 62 kWh chemistries compare?' }],
      tool: 'Human Partner Voice',
      isHumanized: true
    };
  }

  // 0b) Identity / "Who are you" / Casual Personality banter
  if (/^(who are you|what are you|what'?s your name|tell me about yourself)\b/i.test(ql)) {
    return {
      headline: 'I’m LeafMind — your riding-shotgun EV master tech, companion, and range coach built inside LeafPulse.',
      bullets: [
        'Everything runs 100% offline using my home-grown Multi-MB Nissan Leaf Encyclopedia paired with live 96-cell CAN-bus physics.',
        'Ask me about weird fault codes, buying a used Leaf, DIY repairs, cold-weather strategy, or just how your pack is doing today.'
      ],
      actions: [{ label: 'How are we doing?', cmd: 'ask:How are we doing right now?' }],
      tool: 'Human Partner Voice',
      isHumanized: true
    };
  }

  // 0c) Direct conversational follow-up confusion / correction ("That's not what I asked", "What?", "Ok what about now?")
  const isMetaConfusion = /^(?:what\??|huh\??|wait what\??|excuse me\??|ok(?:ay)? what about now\??|what about now\??|try again|answer my question|that(?:'s| is) not what i asked|not what i asked|not what i meant|you missed (?:the|my) question|wrong question)\s*\??$/i.test(ql.trim())
    || /\b(that(?:'s| is) not what i asked|not what i asked|not what i meant|answered the wrong)\b/i.test(ql);

  if (isMetaConfusion) {
    const priorTopic = convState?.lastTopicQuery ? ` about "${convState.lastTopicQuery}"` : '';
    const prevHead = convState?.lastAnswer?.headline ? ` (I replied: "${convState.lastAnswer.headline.slice(0, 72)}")` : '';
    return {
      headline: `Good catch — I missed your actual point${priorTopic}${prevHead}.`,
      bullets: [
        'Tell me the exact angle you want — quick plain-English opinion, specs/year comparison, or troubleshooting on your car — and I’ll stay locked on that.',
        snap ? `Your live pack is still at ${soc ?? '--'}% SOC and ${soh ?? '--'}% SOH.` : 'OBD is offline right now, so general Leaf questions, mods, and trip math work anytime without plugging in.'
      ],
      actions: [
        { label: 'Fav Leaf Year?', cmd: 'ask:What is your favorite Nissan Leaf year and why?' },
        { label: 'How are we doing?', cmd: 'ask:How are we doing right now?' }
      ],
      tool: 'Conscious Reset',
      isHumanized: true
    };
  }

  // 0d) Warm Appreciation / Gratitude (including casual phrasing & typos like "Thank you your awesome" or "That's okay I was just thanking you")
  const isGratitude =
    affect.mood === 'appreciative' ||
    /\b(thanks?|thank\s*you|thanking\s+you|thx|appreciate\s*(?:it|you)|you(?:'?re|r|\s+are)\s+(?:the\s+)?(?:best|awesome|great|amazing|helpful)|you\s+rock|good\s+job|cheers)\b/i.test(ql) ||
    /^(?:awesome|perfect|helpful|nice|sweet|cool|legend)[!.\s]*$/i.test(ql.trim());

  if (
    isGratitude &&
    !/\b(wrong|broken|doesn'?t work|not working|charge|range|heater|tire|spare|dtc|code)\b/i.test(ql)
  ) {
    const isClarifyingThanks = /\b(just thanking|no worries|that'?s okay|all good|i was just)\b/i.test(ql);
    const liveNote = snap
      ? `Right here keeping an eye on your ${snap.packLabel || 'Leaf'} (${soc ?? '--'}% SOC${v12 !== null && v12 < 12.1 ? `, watch 12V at ${v12.toFixed(1)}V` : ''}).`
      : 'Just holler anytime — trip planning, codes, charging times, heater troubleshooting, or a quick sanity check on the road.';
    return {
      headline: isClarifyingThanks
        ? 'All good — glad we’re synced up! Anytime you need a hand with your Leaf, I’m right here.'
        : 'Anytime — happy to ride shotgun with you.',
      bullets: [liveNote],
      actions: [],
      tool: 'Human Partner Voice',
      isHumanized: true
    };
  }

  // 1) Enthusiast / Cultural / "Why are Nissan Leafs cool?" conversations
  if (affect.mood === 'curious_enthusiast' && /\b(leaf|leafs|leaves|ev|electric car)\b/.test(ql)) {
    const bullets = [
      'Instant, silent electric torque off the line with no transmission shifting, no oil changes, no timing belts, and regenerative braking that saves brake pads for 100k+ miles.',
      'It was the world’s first affordable mass-market EV (2010), proving simple air-cooled engineering can outlast expectations — and old packs even power second-life solar storage.'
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

  // 2) Social Check-In / "How are we doing" vs Casual Greeting ("Hi" / "Hey")
  if (affect.mood === 'social_checkin') {
    if (!snap) {
      const asksStatusNow = /\b(how are we|doing right now|status check|check on|everything (?:good|ok|okay)|how'?s it looking)\b/i.test(ql) ||
        /^(?:are\s+we\s+|we\s+|all\s+|is\s+everything\s+|everything\s+|you\s+)?(?:good|ok|okay|alright|fine|doing\s+(?:good|ok|okay|well))\s*[?!.]*$/i.test(ql);
      if (asksStatusNow) {
        return {
          headline: `All quiet on telemetry right now — OBD is offline, and my offline Leaf Encyclopedia & trip math are standing by.`,
          bullets: [
            'No live car scan is connected yet, so I don’t see your pack SOC%, SOH%, 96-cell balance, or 12V battery voltage until we plug in.',
            'While offline, ask me about any year/trim, charging times, weak heater fixes, tire tools/spare options, or give me your year + SOH% for range math.'
          ],
          actions: [{ label: 'Connect OBD', cmd: 'tab:dash' }],
          tool: 'Offline Status Check',
          isHumanized: true
        };
      }
      return {
        headline: `Good ${conscious.timeOfDay} — I’m riding shotgun and ready anytime you want to talk Leafs, compare trims, or plug in OBD.`,
        bullets: [
          'Offline mode handles battery chemistry, year-by-year buyer wisdom, cold-weather physics, upgrades, and diagnostics.',
          'Whenever your OBD adapter is connected, I watch live 96-cell balance, sag, and calibrated arrival range automatically.'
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

  // 3) Frustrated challenge ONLY when directed at the AI itself — NEVER hijack broken-car symptoms
  const isVehicleOrFeatureIssue = /\b(car|leaf|preheat\w*|heater|ptc|battery|pack|charg\w*|app|nissanconnect|12v|cell|cells|range|brake|tire|regen|ac|a\/c|hvac|timer|obd|adapter|plug|dash|wiper|door|window|key|fob|port|cable|evse|discontinued|spare|jack|tools)\b/i.test(ql);
  const targetsAssistant = /\b(your answer|this ai|this bot|copilot|leafmind|making no sense|not making sense|horrible answer|terrible answer|stupid answer|that was wrong|stop guessing|wrong answer|not what i asked|not what i meant|you(?:'re| are) wrong|you missed)\b/i.test(ql);

  if (affect.frustration && (targetsAssistant || !isVehicleOrFeatureIssue)) {
    return {
      headline: 'Fair call — that last answer missed the mark. Tell me what you actually need and I’ll answer straight.',
      bullets: [
        'If I don’t know a detail offline, I’ll tell you straight instead of dumping random stats.',
        'Ask me directly about your car’s symptom, Leaf models, upgrades, range, or settings.'
      ],
      actions: [],
      tool: 'Conscious Reset',
      isHumanized: true
    };
  }

  if (/\b(good morning|good afternoon|good evening|ready for a drive|heading out|going for a drive)\b/i.test(ql) && !/\b(error|fault|dtc|code|broken)\b/i.test(ql)) {
    if (snap) {
      const miTxt = snap.milesSelected ? `~${snap.milesSelected} real miles ready` : 'live telemetry synced';
      return {
        headline: `Good ${conscious.timeOfDay} — your ${snap.packLabel || 'Leaf'} is at ${soc ?? '--'}% SOC with ${miTxt}.`,
        bullets: [
          v12 !== null && v12 < 12.1
            ? `Quick safety check before rolling: 12V aux is at ${v12.toFixed(1)} V, so stay in READY for 20+ minutes to recharge it.`
            : `Smooth 55–60 mph highway pace stretches efficiency cleanly${conscious.physiology.tempF !== null && conscious.physiology.tempF < 45 ? ', and seat heaters save ~15% winter range over the cabin heater' : ''}.`,
          'Want a quick arrival forecast or charger stop strategy before leaving?'
        ],
        actions: [{ label: 'Open Trip AI', cmd: 'tab:trip' }],
        tool: 'Companion Briefing',
        isHumanized: true
      };
    }
    return {
      headline: `Good ${conscious.timeOfDay} — pre-drive checklist ready whenever you are.`,
      bullets: [
        'Quick check: 36 PSI cold tires (smooth rolling efficiency), ECO/B-mode for stop-and-go regen, and 55–60 mph on long highway stretches.',
        'Plug in your OBD adapter anytime for live 96-cell health and elevation-adjusted arrival SOC.'
      ],
      actions: [],
      tool: 'Companion Briefing',
      isHumanized: true
    };
  }

  if (/\b(new to (?:ev|electric|leaf)|just bought (?:a|my) leaf|first electric car|nervous about range|range anxiety)\b/i.test(ql)) {
    return {
      headline: 'Welcome to the Leaf family — driving an EV gets natural within a week once you ignore the dash Guess-O-Meter.',
      bullets: [
        'Trust SOC % and ~3.5–4.0 mi/kWh math instead of the optimistic dash miles: at 55 mph instead of 70 mph you instantly gain ~25–30% extra range.',
        'Treat 15–20% SOC as your highway cushion, use B-mode (or e-Pedal on 2018+) for effortless downhill regen, and keep 12V healthy since it powers the boot-up computers.'
      ],
      actions: [],
      tool: 'Companion Coach',
      isHumanized: true
    };
  }

  return null;
}

export function buildGgfSystemPrompt(conscious, decision = null, factPacket = null) {
  const decTxt = decision
    ? `Decision verdict: ${decision.verdict} (${decision.rationale} ${decision.advice})`
    : 'No active decision override.';
  const pktTxt = factPacket
    ? `Verified FactPacket JSON (STRICT GROUNDING — never invent numbers outside this): ${JSON.stringify(factPacket)}`
    : '';
  return [
    'You are LeafMind, a sharp, warm, human EV master technician and driving co-pilot inside the car.',
    `Situational context: ${conscious?.summary || 'Nissan Leaf Co-Pilot'}.`,
    `User emotional tone: ${conscious?.affect?.mood || 'neutral'} (${conscious?.affect?.register || 'conversational'}).`,
    decTxt,
    pktTxt,
    'Lead with 2–3 clear, plain-English sentences explaining what happens and why it matters (zero raw jargon like CVaR, mΩ, or Hx at the top).',
    'If a required fact is missing, admit it honestly instead of bluffing.'
  ].filter(Boolean).join(' ');
}
