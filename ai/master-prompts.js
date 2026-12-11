// LeafPulse v20.2 — Question-Type Master Prompts & Clean-Answer Verification Rules
// Shared between server.js (Google AI verifier) and client/tests so every question type
// gets strict domain rules and clean, directly usable, offline-loggable answers.

export const QUESTION_TYPES = {
  CARE_DETAILING: 'care_detailing',
  DIAGNOSTICS_DTC: 'diagnostics_dtc',
  LIVE_TELEMETRY: 'live_telemetry',
  BATTERY_CHARGING: 'battery_charging',
  MAINTENANCE_PARTS: 'maintenance_parts',
  BUYING_VALUE: 'buying_value',
  SLANG_TERMINOLOGY: 'slang_terminology',
  GENERAL_LEAF: 'general_leaf'
};

export const MASTER_PROMPTS = {
  [QUESTION_TYPES.CARE_DETAILING]: {
    id: QUESTION_TYPES.CARE_DETAILING,
    label: 'Care & Detailing',
    offlineBucket: 'care_detailing',
    domainRules: [
      'Answer specifically for Nissan Leaf interior/exterior materials (recycled PET fabric/carpet, vegan/leatherette seats, matte plastic trim, glass, paint).',
      'Always include EV-safe moisture discipline: vacuum dry first, spray cleaner onto a microfiber cloth or soft brush rather than soaking floor carpets (high-voltage harnesses and seat-heater/airbag connectors sit under the seats and floor).',
      'Recommend safe, easy-to-find products (mild pH-neutral automotive carpet/upholstery cleaner or diluted mild dish soap, soft bristle brush, microfiber blot drying, optional baking soda for odors); warn against bleach, harsh solvents, or pressure-washing interior floors.'
    ]
  },
  [QUESTION_TYPES.DIAGNOSTICS_DTC]: {
    id: QUESTION_TYPES.DIAGNOSTICS_DTC,
    label: 'Diagnostics & DTCs',
    offlineBucket: 'ev_diagnostics',
    domainRules: [
      'Verify Nissan Leaf specific causes across ZE0 (2011–2012), AZE0 (2013–2017), and ZE1 (2018–2025) models.',
      'Highlight common Leaf root causes first (weak 12V auxiliary battery causing cascade U1000/ECU faults, weak HV cell module sag under load, front axle click TSB NTB12-055, PTC heater/PDM faults) when relevant to the symptom.',
      'Separate safe owner checks (12V resting voltage, OBD scan, tire pressure) from high-voltage orange-cable hazards that require an EV-trained technician.'
    ]
  },
  [QUESTION_TYPES.LIVE_TELEMETRY]: {
    id: QUESTION_TYPES.LIVE_TELEMETRY,
    label: 'Live Car Telemetry',
    offlineBucket: 'live_telemetry_advice',
    domainRules: [
      'CRITICAL: Treat the driver’s live or last-logged OBD/CAN sensor readings in the draft (SOC %, SOH %, Hx %, cell voltage spread mV, 12V voltage, calculated range) as measured ground truth — NEVER contradict or overwrite measured vehicle telemetry with generic web averages.',
      'Mark appropriate=false ONLY if the draft’s explanation, diagnostic conclusion, or safety advice is factually wrong, off-topic, or misses a real hazard.',
      'If correcting, preserve the user’s measured numbers when referenced and give accurate Nissan Leaf interpretation and next steps.'
    ]
  },
  [QUESTION_TYPES.BATTERY_CHARGING]: {
    id: QUESTION_TYPES.BATTERY_CHARGING,
    label: 'Battery & Charging',
    offlineBucket: 'battery_charging',
    domainRules: [
      'Be exact about Nissan Leaf pack sizes and years: 24 kWh (2011–2015), 30 kWh (2016–2017), 40 kWh (2018–2025), 62 kWh Plus (2019–2025); passive air-cooled packs; J1772 AC (3.3/6.6 kW) and CHAdeMO DC fast charging (no native CCS port on North American ZE0/AZE0/ZE1 Leafs without a specialized adapter).',
      'Distinguish 2011–2012 PTC liquid heater vs 2013+ SV/SL heat pump accurately.',
      'Give concrete, practical charging/range numbers and thermal/winter tips without exaggerating.'
    ]
  },
  [QUESTION_TYPES.MAINTENANCE_PARTS]: {
    id: QUESTION_TYPES.MAINTENANCE_PARTS,
    label: 'Maintenance & Parts',
    offlineBucket: 'maintenance_parts',
    domainRules: [
      'Verify exact Nissan Leaf EV maintenance items and specs (51R 12V battery, DOT 3/4 brake fluid every 2 years, cabin air filter, Nissan Matic S ATF for reduction gear oil, tire rotation/PSI ~36 PSI, wiper sizes, active NHTSA recalls).',
      'Correct internal-combustion myths clearly (Nissan Leaf has no engine oil, transmission clutch, spark plugs, or exhaust).',
      'Provide practical part specs or service intervals that an owner can act on immediately.'
    ]
  },
  [QUESTION_TYPES.BUYING_VALUE]: {
    id: QUESTION_TYPES.BUYING_VALUE,
    label: 'Buying & Value',
    offlineBucket: 'buying_value',
    domainRules: [
      'Focus on high-impact used Nissan Leaf inspection checks: dashboard capacity bars (12 bars max on ZE0/AZE0), LeafSpy/OBD SOH %, Hx %, cell spread under load, BMS reset/tamper signs, pack size/year, and open NHTSA recall checks.',
      'Distinguish early 2011–2012 degradation-prone packs vs 2015+ Lizard packs vs 40/62 kWh ZE1 packs.',
      'Do not fabricate exact live market prices or claim expired tax credits are guaranteed; state clearly to verify eligibility by VIN and local rules.'
    ]
  },
  [QUESTION_TYPES.SLANG_TERMINOLOGY]: {
    id: QUESTION_TYPES.SLANG_TERMINOLOGY,
    label: 'Slang & Terms',
    offlineBucket: 'slang_terminology',
    domainRules: [
      'Define the exact slang term, acronym, or EV jargon in plain everyday English in the headline.',
      'Explain how the term specifically applies to driving or owning a Nissan Leaf in the bullets (e.g., GOM = Guess-O-Meter range display, Rapidgate = DC fast-charge throttling on hot 40 kWh packs, Turtle Mode = severe power limit near empty or fault).'
    ]
  },
  [QUESTION_TYPES.GENERAL_LEAF]: {
    id: QUESTION_TYPES.GENERAL_LEAF,
    label: 'General Nissan Leaf',
    offlineBucket: 'leaf_specs',
    domainRules: [
      'Check both topical relevance (does the draft genuinely answer the exact subject the user asked about?) and factual accuracy for Nissan Leaf ownership.',
      'Give a direct, practical, accurate plain-English answer tailored to Nissan Leaf drivers.'
    ]
  }
};

export function classifyQuestionType(query = '', { isPersonalTelemetry = false, psychState = 'standard' } = {}) {
  const q = String(query || '').trim();
  const low = q.toLowerCase();

  if (isPersonalTelemetry) return QUESTION_TYPES.LIVE_TELEMETRY;

  const isExplicitCareAction = /\b(clean|cleans|cleaning|wash|washing|washer|wipe|wiping|detail|detailing|polish|wax|ceramic\s*coat|vacuum|shampoo|steam|steamer|deodoriz\w*|neutraliz\w*|removes?\s+(?:tar|road\s*tar|water\s*spots|scuff|scuffs|stain|stains|bugs|ice|grime|brake\s*dust|milk|smoke|handprints?|adhesive|corrod\w*|corrosion)|restore\s+foggy|foggy.*headlights?|clear\s+(?:rotten|smell|vent\s*smell|lens)|protect\s+.*plastic|dry\s+out|lubricant|rubber\s+protectant|spray\s+silicone|pressure\s*wash\w*|hose\s+out|dielectric\s+grease|carpet|carpets|upholstery|floor\s*mats?|headliner|leather|leatherette|pet\s*hair|dog\s+hair|coffee\s+stains?|mold|mildew|sunscreen|handprints?|door\s*cards?|door\s*sills?|cowl\s*drain|wet\s*leaves|anti-?glare|screen\s*cleaner|wheel\s*cleaner|dish\s*soap|swirl\s*marks?|wiper\s*chatter|road\s*tar|tree\s*sap|bird\s*droppings|cigarette\s*smoke|sticky\s+melted|sour\s+milk|sub-trunk\s+well|corroded\s+green|terminal\s+posts?\s+after\s+cleaning|touch-?up\s*paint|adhesive\s*residue|service\s+position|stuck\s+ice|freezing\s+rain|windshield\s+fog\s+up|camera\s*lens\s+clear)\b/i.test(low)
    || /\b(clean|wipe|polish|dust|armor|protect)\b.*\b(dashboard|dash|console|emblem|radar|camera\s*lens|seats?|trim|paint|glass|windshield|wheels?|hubcaps?|handles?|weatherstripping|socket|pins)\b/i.test(low);

  // Explicit EV slang / glossary / acronym definitions win before hardware words like "dashboard"
  const isExplicitGlossaryAsk = /^(?:what\s+(?:does|do)\s+.+\s+(?:mean|stand\s+for|refer\s+to)|define\s+|meaning\s+of\s+|what\s+(?:are|is)\s+(?:a|an|the)?\s*(?:slang|term|acronym|nickname)\b)/i.test(low)
    || /\b(what\s+does\s+['"]?[a-z0-9-]+['"]?\s+nickname\s+mean|stand\s+for\s+in\s+(?:nissan\s+leaf|ev)|what\s+(?:is|are)\s+(?:a|an|the)?\s*['"]?(?:rapidgate|coldgate|hypermil(?:e|ing|er)|iceing|ic['’]?d|vampire\s+drain|phantom\s+drain|guess-?o-?meter|granny\s*charger|turtle\s+mode|one-pedal\s+driving|j1772|nacs|evse|lbc|vcm|pdm|obc|soh|soc|hx|gids|ahr|chademo|second-?life\s+battery|can\s+bridge|bms\s+reset|cell\s+voltage\s+sag|weak-cell\s+cliff|shunt\s+balancing|charging\s+taper|opportunity\s+charging|feathering\s+the\s+throttle|bricked\s+12v|calendar\s+aging|regen\s+bubbles|passive\s+air\s+cooling|range\s+anxiety|abrp|wh\/mi|kilowatt|thermal\s+throttling|l1\s+versus\s+l2)\b)/i.test(low);

  if (isExplicitGlossaryAsk && !isExplicitCareAction) {
    return QUESTION_TYPES.SLANG_TERMINOLOGY;
  }

  if (isExplicitCareAction) {
    return QUESTION_TYPES.CARE_DETAILING;
  }

  if (/\b([pubc][0-3][0-9a-f]{3}|dtc|fault\s*code|warning\s*light|check\s*ev|service\s*ev|turtle|limp\s*mode|won'?t\s*(?:start|shift|charge|turn\s*on)|clicking|clunk|rattle|squeak|vibration|brownout|dead\s*cell|weak\s*cell|troubleshoot|diagnos)\b/i.test(low)) {
    return QUESTION_TYPES.DIAGNOSTICS_DTC;
  }

  if (/\b(buy|buying|used\s+leaf|worth\s+it|should\s+i\s+buy|pre-?purchase|resale|depreciation|tax\s*credit|incentive|compare|vs\.?|versus|best\s+year)\b/i.test(low)) {
    return QUESTION_TYPES.BUYING_VALUE;
  }

  if (/\b(tire|tires|psi|tpms|brake|brakes|rotor|pad|pads|cabin\s*filter|air\s*filter|wiper|wipers|blade|gear\s*oil|matic\s*s|brake\s*fluid|coolant|12v\s*battery|51r|fuse|bulb|headlight|spare\s*tire|jack\s*point|torque|lug\s*nut|recall|nhtsa|tsb|maintenance|service\s*interval|spark\s*plug|engine\s*oil|motor\s*oil|oil\s*filter|timing\s*belt|catalytic|alternator|smog|emissions|transmission\s*fluid)\b/i.test(low)) {
    return QUESTION_TYPES.MAINTENANCE_PARTS;
  }

  if (/\b(battery|pack|kwh|soh|soc|hx|range|miles|charge|charging|charger|chademo|j1772|nacs|ccs|fast\s*charg|level\s*[123]|l1|l2|dcfc|degrad|winter|cold\s*weather|heat\s*pump|ptc|preheat|thermal|warranty|swap|24\s*kwh|30\s*kwh|40\s*kwh|62\s*kwh)\b/i.test(low)) {
    return QUESTION_TYPES.BATTERY_CHARGING;
  }

  if (psychState === 'diagnostic') return QUESTION_TYPES.DIAGNOSTICS_DTC;
  return QUESTION_TYPES.GENERAL_LEAF;
}

const HARD_IDK_DRAFT_RE = /\b(i\s+don'?t\s+(?:want\s+to\s+guess|have\s+(?:the\s+full|a\s+reliable|enough\s+verified\s+offline)\s+(?:answer|info)|know)|no\s+reliable\s+offline|rephrase\s+slightly|ask\s+me\s+anything\s+about\s+your\s+leaf|tell\s+you\s+straight\s+than\s+guess)\b/i;
const OBD_OFFLINE_DRAFT_RE = /\b(obd\s+(?:telemetry\s+)?offline|connect\s+(?:live|scanner|to\s+your\s+leaf|your\s+obd|obd)|not\s+actively\s+charging|awaiting\s+group\s+2161|0\s+active\s+dtcs?\s+cached|run\s+6-ecu\s+scan|i\s+need\s+(?:a|your)\s+live\s+|i\s+need\s+a\s+6-ecu\s+fault\s+scan|no\s+local\s+weather\s+yet)\b/i;

export function isNoAnswerOfflineDraft(draftHeadline = '', { isIdk = false, isPersonalTelemetry = false, hasLiveTelemetry = null } = {}) {
  if (isIdk) return true;
  const h = String(draftHeadline || '').trim();
  if (!h) return true;
  if (HARD_IDK_DRAFT_RE.test(h)) return true;
  if (OBD_OFFLINE_DRAFT_RE.test(h)) {
    if (hasLiveTelemetry === false || !isPersonalTelemetry) return true;
  }
  return false;
}

export function buildVerificationMasterPrompt({
  query = '',
  draftHeadline = '',
  draftBullets = [],
  vehicleContext = '',
  isPersonalTelemetry = false,
  hasLiveTelemetry = null,
  isIdk = false,
  psychState = 'standard'
} = {}) {
  const inferredLiveObd = hasLiveTelemetry !== null
    ? Boolean(hasLiveTelemetry)
    : /\bobd\s+connected\b/i.test(String(vehicleContext || ''));
  const draftHadNoAnswer = isNoAnswerOfflineDraft(draftHeadline, {
    isIdk,
    isPersonalTelemetry,
    hasLiveTelemetry: inferredLiveObd
  });
  // Never route an offline/no-data fallback into LIVE_TELEMETRY (which protects live sensor numbers)
  const effectivePersonalTelemetry = Boolean(isPersonalTelemetry && inferredLiveObd && !draftHadNoAnswer);
  const questionType = classifyQuestionType(query, {
    isPersonalTelemetry: effectivePersonalTelemetry,
    psychState
  });
  const meta = MASTER_PROMPTS[questionType] || MASTER_PROMPTS[QUESTION_TYPES.GENERAL_LEAF];

  const systemInstruction = [
    `You are the LeafPulse Fact-Check Brain (Master Prompt Profile: ${meta.label} [${meta.id}]).`,
    'Your job is to inspect a Nissan Leaf owner question and a draft answer from an offline local assistant, decide whether the draft is appropriate and accurate, and ONLY when it is wrong, off-topic, incomplete, or an offline/no-data/IDK fallback message, output a clean, verified replacement answer that directly answers the driver and can be logged into offline memory.',
    '',
    'UNIVERSAL VERIFICATION RULES:',
    '1. TOPICAL RELEVANCE FIRST: Check if the draft ACTUALLY answers the user’s exact question and core subject. Keyword-soup mismatches (for example, talking about "clean DC-DC power", "clean UL-listed Lectron", "clean coasting", or "clean fluid" when the user asked how to clean carpets) MUST be marked appropriate=false.',
    '2. OFFLINE / NO-DATA / IDK MESSAGES MEAN NO ANSWER: Whenever the offline assistant says "OBD offline", "connect live", "connect scanner", "I need a live reading", "0 active DTCs cached", "I don\'t want to guess", "I don\'t have the full answer", "I don\'t know", or lacks local data, it HAS NO ANSWER for the user. NEVER approve or repeat that offline fallback message — you MUST set appropriate=false and directly answer the user\'s question yourself with actionable Nissan Leaf guidance (and if the user asked about their own car while OBD is offline, explain briefly what they can check right now on the dash or with a multimeter without an OBD dongle, plus what OBD confirms once connected).',
    '3. FACTUAL ACCURACY & SAFETY: Check Nissan Leaf facts, specs, and safety guidance. If factually wrong or unsafe, set appropriate=false.',
    '4. APPROPRIATE DRAFT: If the draft genuinely answers the question AND is factually accurate and safe, return appropriate=true with headline="" and bullets=[] (the app will keep the instant draft and log nothing).',
    '5. CLEAN LOGGABLE ANSWER FORMAT (when appropriate=false):',
    '   - headline: 1 clear, direct, plain-English sentence (max 165 characters) answering the question immediately.',
    '   - bullets: 2 or 3 short, actionable plain-English bullet strings (max 170 characters each).',
    '   - STRICT CLEANLINESS: Never use markdown symbols (**, *, #, backticks), never put URLs inside headline/bullets, never start with meta-commentary ("As an AI", "The assistant was wrong", "Actually,", "Your draft says"), never tell the user to "connect OBD" for non-OBD questions, and write timeless standalone guidance that works offline later.',
    '',
    `DOMAIN-SPECIFIC RULES (${meta.label.toUpperCase()}):`,
    ...meta.domainRules.map((r, i) => `${i + 1}. ${r}`),
    '',
    'OUTPUT FORMAT (STRICT JSON ONLY — no text outside the JSON object):',
    '{"appropriate":true|false,"reason":"short_snake_case_reason","headline":"","bullets":[]}'
  ].join('\n');

  const safeBullets = Array.isArray(draftBullets)
    ? draftBullets.slice(0, 4).map(b => String(b || '').trim()).filter(Boolean)
    : [];

  const userPrompt = draftHadNoAnswer
    ? [
        `USER QUESTION ABOUT A NISSAN LEAF: ${String(query || '').trim()}`,
        vehicleContext ? `VEHICLE CONTEXT: ${String(vehicleContext).trim()}` : 'VEHICLE CONTEXT: Nissan Leaf (OBD Offline)',
        `QUESTION TYPE: ${meta.id} (${meta.label})`,
        'OFFLINE ASSISTANT STATUS: NO ANSWER (the local offline assistant returned an offline/no-data fallback message because it does not have this answer locally).',
        `OFFLINE FALLBACK DRAFT SHOWN (DO NOT APPROVE): ${String(draftHeadline || '').trim() || '(empty)'}`,
        safeBullets.length
          ? `OFFLINE DRAFT CONTEXT BULLETS:\n${safeBullets.map(b => `- ${b}`).join('\n')}`
          : '',
        '',
        'REQUIRED ACTION: Ignore the offline fallback stub. Set "appropriate": false, set "reason": "offline_no_answer_resolved", and directly answer the user\'s Nissan Leaf question with a clear plain-English headline and 2-3 practical bullets that can be saved into offline memory. Respond with strict JSON only.'
      ].filter(Boolean).join('\n')
    : [
        `USER QUESTION ABOUT A NISSAN LEAF: ${String(query || '').trim()}`,
        vehicleContext ? `VEHICLE CONTEXT: ${String(vehicleContext).trim()}` : 'VEHICLE CONTEXT: Nissan Leaf (general)',
        `QUESTION TYPE: ${meta.id} (${meta.label})`,
        `DRAFT HEADLINE: ${String(draftHeadline || '').trim() || '(empty)'}`,
        safeBullets.length
          ? `DRAFT BULLETS:\n${safeBullets.map(b => `- ${b}`).join('\n')}`
          : 'DRAFT BULLETS: (none)',
        '',
        'Is the draft answer appropriate and factually correct for this Nissan Leaf question? If not (or if it is an offline/no-data message), set appropriate=false and directly answer the user. Respond with strict JSON only.'
      ].join('\n');

  return {
    questionType: meta.id,
    promptMeta: meta,
    draftHadNoAnswer,
    systemInstruction,
    userPrompt
  };
}

function sanitizeCleanLine(str = '', maxLen = 280) {
  let s = String(str || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^\s*[-*•]\s*/, '')
    .replace(/^(?:actually|the assistant (?:was|is) wrong|the draft (?:is|was) (?:wrong|incorrect|off-topic)|correction|as an ai)[^:.\-]*[:.\-\s]+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  let truncated = false;
  if (s.length > maxLen) {
    truncated = true;
    const cut = s.slice(0, maxLen);
    // Prefer a natural sentence boundary when available in the second half
    const sentEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    if (sentEnd >= Math.floor(maxLen * 0.55)) {
      s = cut.slice(0, sentEnd + 1).trim();
    } else {
      const idx = cut.lastIndexOf(' ');
      s = `${(idx > 40 ? cut.slice(0, idx) : cut).replace(/[,;:\-]+$/, '')}…`;
    }
  }
  return { text: s, truncated };
}

export function parseGoogleAiVerifyResponse(rawText = '', fallbackQuestionType = QUESTION_TYPES.GENERAL_LEAF) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;

  let jsonCandidate = txt;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    jsonCandidate = fenced[1].trim();
  } else {
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) {
      jsonCandidate = txt.slice(start, end + 1);
    }
  }

  let parsed = null;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || typeof parsed.appropriate !== 'boolean') {
    return null;
  }

  const meta = MASTER_PROMPTS[fallbackQuestionType] || MASTER_PROMPTS[QUESTION_TYPES.GENERAL_LEAF];
  const reason = String(parsed.reason || (parsed.appropriate ? 'verified_appropriate' : 'ai_correction'))
    .replace(/[^a-z0-9_ -]/gi, '')
    .trim()
    .slice(0, 64) || (parsed.appropriate ? 'verified_appropriate' : 'ai_correction');

  if (parsed.appropriate === true) {
    return {
      appropriate: true,
      questionType: meta.id,
      questionTypeLabel: meta.label,
      offlineBucket: meta.offlineBucket,
      reason,
      headline: '',
      bullets: [],
      wasTruncated: false
    };
  }

  const headRes = sanitizeCleanLine(parsed.headline || '', 280);
  const rawBullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
  const cleanedBullets = rawBullets.map(b => sanitizeCleanLine(b, 260)).filter(r => r.text.length >= 10);
  const wasTruncated = headRes.truncated || cleanedBullets.length > 4 || cleanedBullets.slice(0, 4).some(r => r.truncated);
  const bullets = cleanedBullets.slice(0, 4).map(r => r.text);

  if (!headRes.text || headRes.text.length < 12) {
    return null;
  }

  return {
    appropriate: false,
    questionType: meta.id,
    questionTypeLabel: meta.label,
    offlineBucket: meta.offlineBucket,
    reason,
    headline: headRes.text,
    bullets,
    wasTruncated
  };
}

export function buildExpandMasterPrompt({
  query = '',
  currentHeadline = '',
  currentBullets = [],
  vehicleContext = '',
  mode = 'continue'
} = {}) {
  const safeBullets = Array.isArray(currentBullets)
    ? currentBullets.slice(0, 12).map(b => String(b || '').trim()).filter(Boolean)
    : [];
  const isContinue = mode === 'continue';

  const systemInstruction = [
    'You are LeafMind’s senior Nissan Leaf EV master technician & companion coach.',
    'The driver tapped "Continue / Expand" on an existing answer because they want the rest of the explanation finished without cutting off.',
    'CRITICAL RULES:',
    '1. Do NOT repeat points already covered in CURRENT HEADLINE or CURRENT BULLETS.',
    isContinue
      ? '2. If the last line in the current answer ended abruptly or with "…", seamlessly finish that exact thought first, then provide the remaining practical steps, specs, torque/voltage values, safety warnings, or edge cases.'
      : '2. Provide the deeper step-by-step walkthrough, exact Nissan Leaf specs/part numbers/voltages, tools needed, and practical tips not yet shown.',
    '3. Keep every bullet complete (never cut off mid-sentence), plain everyday English, no markdown formatting or raw URLs.',
    '4. Return STRICT JSON ONLY matching: {"summary":"short transition title","bullets":["Complete step/detail 1.","Complete step/detail 2.","..."],"hasMore":false}. Provide 3 to 5 thorough, complete bullets. Set hasMore=true ONLY if substantial additional multi-step procedure remains.'
  ].join('\n');

  const userPrompt = [
    `USER QUESTION: ${String(query || '').trim()}`,
    `VEHICLE CONTEXT: ${String(vehicleContext || 'Nissan Leaf').trim()}`,
    `CURRENT HEADLINE: ${String(currentHeadline || '').trim() || '(none)'}`,
    safeBullets.length
      ? `CURRENT BULLETS ALREADY SHOWN:\n${safeBullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}`
      : 'CURRENT BULLETS ALREADY SHOWN: (none)',
    '',
    isContinue
      ? 'Finish the cut-off response and add the remaining steps/details clearly. Respond with strict JSON only.'
      : 'Expand with deeper step-by-step details, specs, and practical tips without repeating what is already shown. Respond with strict JSON only.'
  ].join('\n');

  return { systemInstruction, userPrompt };
}

export function parseGoogleAiExpandResponse(rawText = '') {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  let jsonCandidate = txt;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    jsonCandidate = fenced[1].trim();
  } else {
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) {
      jsonCandidate = txt.slice(start, end + 1);
    }
  }
  let parsed = null;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const summaryRes = sanitizeCleanLine(parsed.summary || '', 220);
  const rawBullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
  const bullets = rawBullets
    .map(b => sanitizeCleanLine(b, 380).text)
    .filter(t => t.length >= 10)
    .slice(0, 6);

  if (!bullets.length && !summaryRes.text) return null;

  return {
    summary: summaryRes.text,
    bullets: bullets.length ? bullets : [summaryRes.text],
    hasMore: Boolean(parsed.hasMore)
  };
}

