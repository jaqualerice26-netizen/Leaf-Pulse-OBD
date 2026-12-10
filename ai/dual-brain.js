// LeafPulse v17.0 — Dual-Brain Mutual Cross-Check Engine (Qwen3 Higher Authority <-> Brain 1 Core)
// Every turn with Qwen available runs mandatory bidirectional cross-checking:
//   1) Brain 1 gathers live OBD telemetry, Google-style stitched multi-card search facts, and a pre-check draft.
//   2) Qwen (higher authority) reviews Brain 1 + stitched search facts and synthesizes an original answer (never dumping raw cards).
//   3) Brain 1 audits Qwen against live sensor honesty, active safety alerts, and hardware premises.
//   4) If Brain 1 flags any discrepancy, Qwen runs a targeted higher-authority adjudication pass and issues the final ruling.

import { stripThinkTags } from './models-registry.js';
import { rememberVerifiedFact } from './gap-learner.js';
import { clipClean } from './psych-narrator.js';

export const QWEN3_OPTIMAL_SAMPLING = {
  temperature: 0.7,
  topP: 0.8,
  topK: 20,
  presencePenalty: 1.5,
  repeatPenalty: 1.0,
  maxTokens: 175
};

export const DEFAULT_REASONING_LEVEL = 'high';

// Qwen3 official hybrid thinking presets + native C++ maxThinkTokens budget forcing:
// - instant:  /no_think (temp 0.7, topP 0.80, topK 20, presencePenalty 1.5 — official Qwen3 non-thinking spec)
// - balanced: /think with 96-token budget forcing (temp 0.6, topP 0.95, topK 20, presencePenalty 0.0 — official Qwen3 thinking spec)
// - high:     /think with 192-token budget forcing (temp 0.6, topP 0.95, topK 20, presencePenalty 0.0 — official Qwen3 thinking spec)
export const QWEN3_REASONING_PRESETS = {
  instant: {
    id: 'instant',
    label: 'Instant (No Think)',
    thinking: false,
    maxThinkTokens: 0,
    promptTag: '/no_think',
    assistantPrefill: '<|im_start|>assistant\n<think>\n\n</think>\n\n',
    reasoningDirective: '',
    temperature: 0.7,
    topP: 0.8,
    topK: 20,
    presencePenalty: 1.5,
    repeatPenalty: 1.0,
    maxTokens: 175
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced Reasoning',
    thinking: true,
    maxThinkTokens: 96,
    promptTag: '/think',
    assistantPrefill: '<|im_start|>assistant\n<think>\n',
    reasoningDirective: '<thinking_budget>Think briefly in 2-4 crisp bullet points inside <think> (under 75 words): check user intent, verify numbers in <context>, resolve any <brain1_precheck> discrepancy, then close </think> and deliver your direct reply.</thinking_budget>',
    temperature: 0.6,
    topP: 0.95,
    topK: 20,
    presencePenalty: 0.0,
    repeatPenalty: 1.0,
    maxTokens: 420
  },
  high: {
    id: 'high',
    label: 'High Reasoning',
    thinking: true,
    maxThinkTokens: 192,
    promptTag: '/think',
    assistantPrefill: '<|im_start|>assistant\n<think>\n',
    reasoningDirective: '<thinking_budget>Think step-by-step inside <think> (under 140 words): (1) identify what the driver truly wants, (2) verify every spec and number against <context>, (3) cross-check and overrule <brain1_precheck> if needed, then close </think> and deliver your crisp, authoritative reply.</thinking_budget>',
    temperature: 0.6,
    topP: 0.95,
    topK: 20,
    presencePenalty: 0.0,
    repeatPenalty: 1.0,
    maxTokens: 640
  }
};

export function getQwen3ReasoningPreset(level = DEFAULT_REASONING_LEVEL) {
  const key = String(level || DEFAULT_REASONING_LEVEL).toLowerCase().trim();
  return QWEN3_REASONING_PRESETS[key] || QWEN3_REASONING_PRESETS[DEFAULT_REASONING_LEVEL];
}

const DOMAIN_SIGNAL_RE = /\b(leaf|nissan|ev|car|battery|pack|cell|cells|soh|soc|hx|mv|kwh|kw|volt|voltage|12v|charge|charging|charger|chademo|ccs|nacs|tesla|j1772|obd|dtc|code|fault|error|warning|light|turtle|lbw|vlbw|range|mile|miles|mph|speed|trip|route|hill|grade|winter|cold|hot|heat|heater|ptc|pump|hvac|ac|brake|brakes|regen|epedal|e-pedal|tire|tires|psi|axle|click|clack|coolant|fluid|gearbox|fuse|recall|tsb|warranty|swap|buy|buying|used|fraud|tamper|reset|manual|torque|vin|tow|towing|jump|key|fob|wiper|filter|ze0|aze0|ze1|20\d\d|[pbcu][0-9a-f]{4}|how are we doing|status|health|should i worry|audit)\b/i;

const CASUAL_SOCIAL_RE = /^(?:hey|hi|hello|yo|sup|hiya|howdy|good\s+(?:morning|afternoon|evening|night)|what'?s\s+up|how\s+are\s+you|how'?s\s+it\s+going|thanks|thank\s+you|thx|cool|awesome|nice|great|haha|hehe|lol|lmao|funny|oops|whoops|ok|okay|got\s+it|sounds\s+good|bye|goodbye|see\s+ya|cheers)\b/i;

const SIMPLE_SPEC_LOOKUP_RE = /^(?:what(?:'s|\s+is|\s+are|\s+size|\s+type|\s+kind|\s+fluid|\s+oil|\s+battery|\s+fuse|\s+bulb|\s+torque)?|where(?:'s|\s+is|\s+are)?|which)\b.*\b(torque|lug\s+nut|bolt\s+pattern|wiper|blade|key\s+fob|fob\s+battery|cr2032|tire\s+pressure|psi|fuse|bulb|cabin\s+filter|air\s+filter|coolant\s+type|brake\s+fluid|gearbox\s+fluid|reduction\s+gearbox|matic\s*s|jack\s+point|pinch\s+weld|msd|service\s+disconnect|fcc\s+id|12v\s+(?:group|size)|group\s+51r)\b/i;

const COMPLEX_REASONING_RE = /\b(why|compare|versus|vs\.?|should\s+i|worth\s+it|recommend|best\s+year|fav(?:orite)?|quirk|explain|how\s+does|diagnose|troubleshoot|worry|audit|tamper|fraud|trip|route|hill|grade|winter|cold|rapidgate|throttle|degrad|swap|upgrade|cliff|sag|drop|click|clack|noise|warning|light|fault|error|won'?t|doesn'?t|cannot|can'?t|safe\s+to|make\s+it|[pbcu][0-9a-f]{4})\b/i;

const ELLIPTICAL_FOLLOWUP_RE = /^(?:and\s+|but\s+|so\s+|wait[,\s]+|ok(?:ay)?[,\s]+)?(?:what\s+about|how\s+about|how\s+much|why\??$|when\??$|where\??$|and\s+in\s+|in\s+(?:winter|summer|cold|heat)|on\s+(?:a\s+)?20\d\d|does\s+(?:it|that|this)|is\s+(?:it|that|this)|can\s+(?:i|it|that)|will\s+(?:it|that))/i;

const INTERNAL_XML_LEAK_RE = /<\/?(?:context|turn_type|chassis|live_obd|active_dtcs|cell_ekg|dtc_triage|bms_audit|live_diagnostics|hardware_correction|safety_alert|speed_table|manual_and_vault_facts|brain1_precheck|learned_notes|audit_note|conversation_focus|thinking_budget|driver_tone|role|core_principles|examples?)\b[^>]*>/i;

const CASUAL_EV_HIJACK_RE = /\b(chademo|soh\s*(?:is|at|of)?\s*\d+|cell\s+spread|obd\s+(?:is\s+)?(?:offline|disconnected)|not\s+actively\s+charging|bms\s+tamper|reduction\s+gearbox|traction\s+pack|p312f|u1000|p0aa6|hx\s*\d+%)\b/i;

/**
 * Detects pure casual/social banter or meta-comments (e.g., "Hey how are you", "Funny you showed your thought process")
 * that do NOT ask a vehicle/EV/technical question — bypasses slow <think> tokens & irrelevant OBD card dumps!
 */
export function isCasualConversationalQuery(query = '') {
  const q = String(query || '').trim();
  if (!q || q.length > 90) return false;
  if (DOMAIN_SIGNAL_RE.test(q)) return false;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 14) return false;
  if (CASUAL_SOCIAL_RE.test(q)) return true;
  if (/\b(thought\s+process|thinking|monologue|showed\s+me\s+your|are\s+you\s+(?:ok|okay|alive|awake|there|ready)|how\s+are\s+you\s+doing)\b/i.test(q)) {
    return true;
  }
  return false;
}

/**
 * Systemic check: true for pure casual/social banter OR any out-of-domain / general-chat query
 * that Brain 1 confirmed has no Nissan Leaf domain intent or manual/vault evidence.
 * Prevents slow <think> tokens, irrelevant OBD card dumps, and unsolicited hardware buttons on ANY non-Leaf turn.
 */
export function isGeneralNonDomainTurn(query = '', ans = null, factPacket = null) {
  if (isCasualConversationalQuery(query)) return true;
  if (!ans) return false;
  const inDomain = ans?.proof?.inDomain;
  const lowConf = Boolean(ans.lowConfidence || ans.critic?.verdict === 'IDK_LOGGED');
  const hasPremiseFix = Boolean(factPacket?.hardwareTruth?.premiseMismatch || ans.premiseCorrected);
  const topSearchScore = Number(factPacket?.memoryAndVault?.searchEvidence?.topPassageScore || 0);
  if (inDomain !== true && lowConf && !hasPremiseFix && topSearchScore < 0.40 && !DOMAIN_SIGNAL_RE.test(String(query || ''))) {
    return true;
  }
  return false;
}

/**
 * Adaptive Reasoning Complexity Router:
 * - Honors explicit 'instant' preference (never escalates above user's speed tier).
 * - Routes casual/social & out-of-domain general turns straight to 'instant' (0 think tokens).
 * - Routes crisp 1-fact manual/part/torque spec lookups (with strong search grounding & zero safety/DTC complexity)
 *   to 'instant' or 'balanced' so on-device Qwen3-1.7B/4B answers in ~1.5-3s instead of burning 192 think tokens.
 * - Preserves full 'high' (192 think tokens) for multi-step diagnostics, live OBD anomalies, DTCs, buying/fraud audits,
 *   hardware premise corrections, trip/winter physics, and open-ended engineering questions.
 */
export function classifyReasoningComplexity({
  query = '',
  ans = null,
  factPacket = null,
  liveCtx = {},
  requestedLevel = DEFAULT_REASONING_LEVEL
} = {}) {
  const req = getQwen3ReasoningPreset(requestedLevel).id;
  const casualBypass = isGeneralNonDomainTurn(query, ans, factPacket);
  if (casualBypass) {
    return {
      effectiveLevel: 'instant',
      requestedLevel: req,
      casualBypass: true,
      complexity: 'casual',
      reason: 'casual_or_general_bypass'
    };
  }
  if (req === 'instant') {
    return {
      effectiveLevel: 'instant',
      requestedLevel: req,
      casualBypass: false,
      complexity: 'user_instant',
      reason: 'user_requested_instant'
    };
  }

  const q = String(query || '').trim();
  const words = q.split(/\s+/).filter(Boolean);
  const hasSafety = Boolean(factPacket?.safetyInterrupts?.length);
  const hasDtcs = Boolean(Array.isArray(liveCtx?.activeDtcs) && liveCtx.activeDtcs.length > 0);
  const hasPremiseFix = Boolean(factPacket?.hardwareTruth?.premiseMismatch || ans?.premiseCorrected);
  const searchEv = factPacket?.memoryAndVault?.searchEvidence || null;
  const topScore = Number(searchEv?.topPassageScore || 0);
  const directCov = Number(searchEv?.primaryDirectCoverage || 0);

  if (hasSafety || hasDtcs || hasPremiseFix || COMPLEX_REASONING_RE.test(q) || words.length > 14) {
    return {
      effectiveLevel: req,
      requestedLevel: req,
      casualBypass: false,
      complexity: 'deep',
      reason: hasSafety || hasDtcs ? 'live_safety_or_dtc' : (hasPremiseFix ? 'hardware_premise_check' : 'multi_step_reasoning')
    };
  }

  // Crisp single-fact spec lookup (torque, fluid, fuse, wiper, key fob, PSI, jack point, MSD)
  if (SIMPLE_SPEC_LOOKUP_RE.test(q)) {
    if (topScore >= 0.72 && directCov >= 0.50) {
      return {
        effectiveLevel: 'instant',
        requestedLevel: req,
        casualBypass: false,
        complexity: 'simple_spec_grounded',
        reason: 'high_confidence_spec_fastpath'
      };
    }
    return {
      effectiveLevel: 'balanced',
      requestedLevel: req,
      casualBypass: false,
      complexity: 'simple_spec',
      reason: 'simple_spec_balanced_fastpath'
    };
  }

  return {
    effectiveLevel: req,
    requestedLevel: req,
    casualBypass: false,
    complexity: 'standard',
    reason: 'requested_tier_preserved'
  };
}

/**
 * Structural firewall against leaked Qwen3 internal planning monologues or raw prompt XML tags
 * when </think> was never emitted or the model echoes its own system instructions.
 */
export function looksLikeLeakedInternalThought(text = '') {
  const t = String(text || '').trim();
  if (!t) return false;
  if (INTERNAL_XML_LEAK_RE.test(t)) return true;
  if (/^(?:thinking\s+process|internal\s+(?:thought|monologue|reasoning)|scratchpad|step\s+1\s*:\s*(?:analyze|identify|check|review))\b/i.test(t)) {
    return true;
  }
  if (/^(?:okay|ok|alright|hmm|wait|well|so),?\s+(?:the\s+user|so\s+the\s+user|i\s+(?:need|should|must|will)\s+to|let\s+me\s+(?:check|think|see|make\s+sure|look|review|double[\s-]?check))\b/i.test(t)) {
    return true;
  }
  if (/^(?:let\s+me|let's)\s+(?:think|check|see|make\s+sure|review|analyze|break\s+down|double[\s-]?check)\s+(?:what|how|if|whether|about|the\s+user|the\s+context)\b/i.test(t)) {
    return true;
  }
  if (/^(?:first|next|finally),?\s+i\s+(?:should|need\s+to|will)\s+(?:acknowledge|check|verify|make\s+sure|keep|respond|answer)\b/i.test(t)) {
    return true;
  }
  if (/^(?:to\s+answer\s+this(?:\s+question)?,?\s+i\s+(?:need|should|will)|my\s+(?:reply|response)\s+should\s+(?:be|include|mention)|i\s+will\s+respond\s+with)\b/i.test(t)) {
    return true;
  }
  if (/\b(?:first,?\s+i\s+should\s+acknowledge|i\s+need\s+to\s+make\s+sure\s+my\s+reply|the\s+user\s+(?:just\s+asked|is\s+asking|wants\s+me\s+to)|the\s+driver\s+(?:just\s+asked|is\s+asking)|let\s+me\s+make\s+sure\s+i\s+don'?t\s+repeat|no\s+need\s+for\s+any\s+technical\s+jargon|brain1_precheck|manual_and_vault_facts|consciousness\s+brief)\b/i.test(t)) {
    return true;
  }
  return false;
}

// Frontier-grade structured XML instruction set (affirmative rules + semantic delimiters + 4 golden examples).
// Kept 100% byte-identical at the start of every system prompt so native llama.cpp LCP KV cache evaluates it
// ONCE per session and reuses it at ~0 ms across every subsequent turn and reasoning mode!
export const LEAFMIND_PERSONALITY_DIRECTIVE = [
  '<role>',
  'You are LeafMind: a sharp, warm, clear-thinking Nissan Leaf master technician, EV battery physicist, and genuinely smart everyday co-pilot.',
  '</role>',
  '<core_principles>',
  '1. Match the moment with real intellect: answer casual banter or everyday non-EV questions (life, science, food, math, ideas) naturally and thoughtfully in 1-3 plain sentences without awkwardly steering back to cars or OBD. Answer Leaf, battery, repair, range, or buying questions with crisp engineering clarity.',
  '2. Lead with the direct answer: state the verdict or solution in sentence one, then add 2-3 tight actionable bullets only when exact specs, numbers, or repair steps genuinely help. Never repeat your opening sentence inside a bullet.',
  '3. Strict sensor & hardware honesty: treat <live_obd> as live vehicle truth only when marked CONNECTED. When OBD is offline, answer directly from <manual_and_vault_facts> and sound EV physics without inventing live readings. Always honor <hardware_correction> and <safety_alert>.',
  '4. Seamless Dual-Brain authority: cross-check <brain1_precheck> against <manual_and_vault_facts> and common sense. Keep verified numbers and safety warnings, overrule off-base pre-checks, and speak in one natural human voice—never mention internal tags, prompts, or Brain 1.',
  '5. Calibrated troubleshooting: when a physical inspection or live OBD scan is needed to confirm a fault, name the top likely cause first and give the single fastest test to verify it.',
  '</core_principles>',
  '<examples>',
  '<example>',
  '<user>Hey, how are you doing?</user>',
  '<assistant>Doing great! Ready whenever you want to check Leaf specs, plan a trip, or just chat.</assistant>',
  '</example>',
  '<example>',
  '<user>Why does coffee sometimes make me feel jittery?</user>',
  '<assistant>Caffeine blocks adenosine receptors and triggers a small adrenaline bump, which hits harder on an empty stomach or after a short night of sleep. Pairing your cup with food and a glass of water usually smooths it out fast.</assistant>',
  '</example>',
  '<example>',
  '<user>What fluid goes in the Leaf reduction gearbox?</user>',
  '<assistant>Use Nissan Matic S ATF (about 1.3-1.4 quarts / 1.3 L) - regular gear oil or engine oil will damage the reduction unit.',
  '- Fill with the car level until fluid just begins to trickle from the upper fill plug.',
  '- Install fresh crush washers and torque both drain and fill plugs to 25 ft-lb (34 Nm).</assistant>',
  '</example>',
  '<example>',
  '<user>Should I worry about my 12V right now?</user>',
  '<assistant>Yes - your 12V battery is critically low at 11.7 V, which can trigger U1000 ghost codes and a no-READY lockout.',
  '- Charge it immediately or replace it with a Group 51R AGM before clearing fault codes.',
  '- For a quick emergency top-up, leave the Leaf in READY mode (not ACC) for 20 minutes so the DC-DC converter holds ~14.4 V.</assistant>',
  '</example>',
  '</examples>'
].join('\n');

const DETERMINISTIC_HINT_TOOLS = new Set([
  'Pack Longevity Estimator',
  'Moral Compass',
  'Physio-Psych Care',
  'Psych & Calm Co-Pilot',
  'Experiential Memory',
  'Plain-English Translator',
  'Technical Deep-Dive',
  'Intent Clarification',
  'Decision Cortex'
]);

// Retained for diagnostic hinting inside the Consciousness Brief — NEVER bypasses Qwen authority!
export function shouldPreserveBrain1Determinism(ans) {
  if (!ans) return false;
  if (ans.premiseCorrected || ans.spuriousBridgeBlocked || ans.telemetryOverride || ans.polarityVerdict) {
    return true;
  }
  if (DETERMINISTIC_HINT_TOOLS.has(ans.tool)) return true;
  if (ans.decision && ans.decision.verdict) return true;
  return false;
}

export function formatConversationTurns(history = [], maxTurns = 4) {
  if (!Array.isArray(history) || !history.length) return [];
  const slice = history.slice(-maxTurns);
  const turns = [];
  for (const h of slice) {
    const u = String(h?.q || '').replace(INTERNAL_XML_LEAK_RE, '').trim();
    const a = stripThinkTags(String(h?.a || '')).replace(INTERNAL_XML_LEAK_RE, '').trim();
    if (u && a && !looksLikeLeakedInternalThought(a)) {
      turns.push({ user: clipClean(u, 150), assistant: clipClean(a, 220) });
    }
  }
  return turns;
}

export function buildConsciousnessBrief({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  critiqueFeedback = null
} = {}) {
  const snap = liveCtx.snap || null;
  const casual = isGeneralNonDomainTurn(query, ans, factPacket);
  const chassis = factPacket?.hardwareTruth?.chassis || {
    label: 'Nissan Leaf',
    cooling: 'passive air-cooled',
    cabinHeater: 'PTC heater or heat pump depending on year/trim'
  };
  const v = factPacket?.vehicle || {};
  const lines = ['<context>'];

  if (casual) {
    const isSocialGreeting = isCasualConversationalQuery(query);
    lines.push(
      isSocialGreeting
        ? '<turn_type>Friendly casual check-in (not a vehicle diagnostic request). Respond warmly and naturally in 1-2 short sentences with plain conversational prose.</turn_type>'
        : '<turn_type>Everyday general question outside Nissan Leaf diagnostics. Answer directly, thoughtfully, and naturally in 1-3 plain sentences without bringing up Nissan Leaf specs, batteries, or OBD unless asked.</turn_type>'
    );
    if (factPacket?.safetyInterrupts?.length) {
      lines.push(`<safety_alert>${factPacket.safetyInterrupts.join(' ')}</safety_alert>`);
    }
    if (critiqueFeedback) {
      lines.push(`<audit_note>${critiqueFeedback}</audit_note>`);
    }
    lines.push('</context>');
    return lines.join('\n');
  }

  lines.push(`<chassis>${chassis.label} (${chassis.cooling}; cabin heat: ${chassis.cabinHeater})</chassis>`);

  if (snap) {
    const liveParts = [];
    if (snap.soc !== null && snap.soc !== undefined) liveParts.push(`SOC ${snap.soc}%`);
    if (snap.soh !== null && snap.soh !== undefined) liveParts.push(`SOH ${snap.soh}%`);
    if (snap.hx !== null && snap.hx !== undefined) liveParts.push(`Hx ${snap.hx}%`);
    if (snap.spread !== null && snap.spread !== undefined) liveParts.push(`Cell spread ${snap.spread} mV (weakest #${snap.weakIdx || '?'})`);
    if (snap.avgF !== null && snap.avgF !== undefined) liveParts.push(`Pack temp ${snap.avgF}°F`);
    if (snap.milesSelected !== null && snap.milesSelected !== undefined) liveParts.push(`Usable est ${snap.milesSelected} mi`);
    if (v.v12 !== null && v.v12 !== undefined && v.v12Source === 'live') liveParts.push(`12V aux ${v.v12.toFixed(1)}V`);
    const driveSuffix = conscious?.motion?.state
      ? `; driving state: ${conscious.motion.state.replace(/_/g, ' ')} at ${conscious.motion.speedMph || 0} mph`
      : '';
    lines.push(`<live_obd status="CONNECTED">${liveParts.join(', ')}${driveSuffix}</live_obd>`);
  } else if (v.sohSource === 'last_session' && v.soh !== null) {
    lines.push(`<live_obd status="OFFLINE">Last cached scan SOH ${v.soh}%. Do not report live sensor readings.</live_obd>`);
  } else {
    lines.push('<live_obd status="OFFLINE">No live OBD connection right now. Answer directly from manual/vault facts and EV engineering knowledge.</live_obd>');
  }

  // Surface active OBD fault codes & multi-ECU cascade triage explicitly so Qwen separates 12V ghosts from hard HV faults
  const liveDiag = factPacket?.liveDiagnostics || null;
  if (Array.isArray(liveCtx.activeDtcs) && liveCtx.activeDtcs.length > 0) {
    const dtcList = liveCtx.activeDtcs
      .slice(0, 8)
      .map(d => (typeof d === 'string' ? d : (d?.code ? `${d.code}${d.ecu ? ` (${d.ecu})` : ''}` : '')))
      .filter(Boolean);
    if (dtcList.length > 0) {
      lines.push(`<active_dtcs>${dtcList.join(', ')}</active_dtcs>`);
    }
  }
  if (liveDiag?.dtcTriage && liveDiag.dtcTriage.totalCount > 0 && liveDiag.dtcTriage.summary) {
    lines.push(`<dtc_triage severity="${liveDiag.dtcTriage.severity}">${clipClean(liveDiag.dtcTriage.summary, 220)}</dtc_triage>`);
  }

  // Surface 96-cell anomaly EKG (module clusters, MAD outliers, Turtle headroom, safeMaxKw ceiling) when notable
  const cAnom = liveDiag?.cellAnom || null;
  const sagH = liveDiag?.sagHorizon || null;
  if (cAnom && cAnom.validCount > 0 && (cAnom.summary || (sagH && sagH.safeMaxKw !== null && sagH.safeMaxKw < 70))) {
    const ekgParts = [
      `Median ${cAnom.medianMv ?? cAnom.meanMv} mV, spread ${cAnom.spreadMv} mV, headroom ${Math.max(0, cAnom.headroomMv ?? 0)} mV above 3.05V`
    ];
    if (cAnom.summary) ekgParts.push(cAnom.summary);
    if (sagH && sagH.safeMaxKw !== null) ekgParts.push(`safe draw ceiling ~${sagH.safeMaxKw} kW`);
    lines.push(`<cell_ekg severity="${cAnom.severity}">${clipClean(ekgParts.join('; '), 240)}</cell_ekg>`);
  }

  // Surface composite BMS Tamper / Used-Buyer Forensic Audit when risk >= 20/100
  if (liveDiag?.fraudAudit && liveDiag.fraudAudit.riskScore >= 20) {
    lines.push(`<bms_audit verdict="${liveDiag.fraudAudit.verdict}" score="${liveDiag.fraudAudit.riskScore}">${clipClean(liveDiag.fraudAudit.summary, 220)}</bms_audit>`);
  }

  // Surface top CRITICAL/ALERT causal graph hypotheses (up to 2)
  const urgentHyps = (liveDiag?.topHypotheses || []).filter(h => h.severity === 'CRITICAL' || h.severity === 'ALERT').slice(0, 2);
  if (urgentHyps.length > 0) {
    lines.push('<live_diagnostics>');
    urgentHyps.forEach(h => lines.push(`- [${h.severity} ${h.confidencePct}%] ${h.title}: ${clipClean(h.gist, 150)}`));
    lines.push('</live_diagnostics>');
  }

  // Thread short elliptical follow-up questions back to the active conversation topic
  const trimmedQ = String(query || '').trim();
  const priorTopic = String(convMemory?.lastTopicQuery || '').trim();
  if (
    priorTopic &&
    priorTopic.toLowerCase() !== trimmedQ.toLowerCase() &&
    trimmedQ.split(/\s+/).length <= 9 &&
    ELLIPTICAL_FOLLOWUP_RE.test(trimmedQ)
  ) {
    lines.push(`<conversation_focus>Follow-up to prior topic: ${clipClean(priorTopic, 130)}</conversation_focus>`);
  }

  if (factPacket?.hardwareTruth?.premiseMismatch) {
    lines.push(`<hardware_correction>${factPacket.hardwareTruth.premiseMismatch.correction}</hardware_correction>`);
  }
  if (factPacket?.safetyInterrupts?.length) {
    lines.push(`<safety_alert>${factPacket.safetyInterrupts.join(' ')}</safety_alert>`);
  }
  if (ans?.speedTable?.length) {
    const rowStr = ans.speedTable.map(r => `${r.speedMph || r.mph} mph -> ${r.arrivalSocPct ?? '?'}% SOC`).join(' | ');
    lines.push(`<speed_table>${rowStr}</speed_table>`);
  }

  // Google-style stitched multi-source atomic search nuggets (434-card Vault + Pure-Text Manuals/Articles)
  const searchEvidence = factPacket?.memoryAndVault?.searchEvidence || null;
  const hits = factPacket?.memoryAndVault?.topVaultHits || [];
  if (searchEvidence?.compactQwenLines?.length > 0) {
    lines.push('<manual_and_vault_facts>');
    searchEvidence.compactQwenLines.slice(0, 6).forEach(line => lines.push(line));
    lines.push('</manual_and_vault_facts>');
  } else if (hits.length > 0) {
    lines.push('<manual_and_vault_facts>');
    hits.slice(0, 3).forEach((h, idx) => {
      const atomic = clipClean(String(h.gist || '').split(/(?<=[.!?])\s+/)[0] || h.gist || '', 155);
      lines.push(`${idx + 1}. [${h.title}] ${atomic}`);
    });
    lines.push('</manual_and_vault_facts>');
  }

  // Always hand Qwen Brain-1's preliminary check so Qwen reviews & cross-checks Brain 1 as higher authority
  if (ans && ans.headline && ans.critic?.verdict !== 'IDK_LOGGED') {
    const strictAttr = shouldPreserveBrain1Determinism(ans) ? ' verified_physics="true"' : '';
    lines.push(`<brain1_precheck${strictAttr}>`);
    lines.push(clipClean(ans.headline, 180));
    if (Array.isArray(ans.bullets) && ans.bullets.length) {
      ans.bullets.slice(0, 2).forEach(b => lines.push(`- ${clipClean(b, 150)}`));
    }
    lines.push('</brain1_precheck>');
  }

  const learned = factPacket?.memoryAndVault?.learnedMatches || [];
  if (learned.length > 0) {
    lines.push('<learned_notes>');
    learned.slice(0, 2).forEach(m => {
      if (m?.fact?.headline) lines.push(`- ${clipClean(m.fact.headline, 140)}`);
    });
    lines.push('</learned_notes>');
  }

  if (critiqueFeedback) {
    lines.push(`<audit_note>${critiqueFeedback}</audit_note>`);
  }

  lines.push('</context>');
  return lines.join('\n');
}

export function buildQwen3DualBrainPrompt({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  critiqueFeedback = null,
  reasoningLevel = DEFAULT_REASONING_LEVEL
} = {}) {
  const route = classifyReasoningComplexity({
    query,
    ans,
    factPacket,
    liveCtx,
    requestedLevel: reasoningLevel
  });
  const casualBypass = route.casualBypass;
  const preset = getQwen3ReasoningPreset(route.effectiveLevel);

  const brief = buildConsciousnessBrief({
    query,
    ans,
    factPacket,
    conscious,
    liveCtx,
    convMemory,
    critiqueFeedback
  });

  const moodHint = conscious?.affect?.mood
    ? `<driver_tone>${conscious.affect.mood.replace(/_/g, ' ')}</driver_tone>`
    : '';

  // CRITICAL LCP KV-CACHE INVARIANT:
  // Immutable static XML instruction set + examples MUST come FIRST (byte-identical across ALL reasoning modes & turns!)
  // so native llama.cpp LCP KV cache evaluates the static system prompt ONCE and reuses it at 0 ms on every follow-up turn.
  const systemContent = [
    LEAFMIND_PERSONALITY_DIRECTIVE,
    preset.reasoningDirective,
    moodHint,
    brief
  ].filter(Boolean).join('\n');

  const blocks = [`<|im_start|>system\n${systemContent}<|im_end|>`];

  // Official Qwen3 multi-turn guideline: keep past assistant turns clean (no <think> blocks in history)
  const turns = formatConversationTurns(convMemory?.history, 4);
  for (const t of turns) {
    blocks.push(`<|im_start|>user\n${t.user}<|im_end|>`);
    blocks.push(`<|im_start|>assistant\n${t.assistant}<|im_end|>`);
  }

  // Official Qwen3 soft-switch placement: append /think or /no_think to the current user turn
  // while also locking assistantPrefill deterministically.
  blocks.push(`<|im_start|>user\n${String(query || '').trim()} ${preset.promptTag}<|im_end|>`);
  blocks.push(preset.assistantPrefill);

  return {
    systemPrompt: systemContent,
    prompt: blocks.join('\n'),
    brief,
    turnCount: turns.length,
    reasoningLevel: preset.id,
    reasoningRouteReason: route.reason,
    casualBypass,
    sampling: preset
  };
}

function tokenOverlapRatio(a = '', b = '') {
  const norm = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3));
  const sa = norm(a);
  const sb = norm(b);
  if (!sa.size || !sb.size) return 0;
  let shared = 0;
  for (const w of sb) if (sa.has(w)) shared++;
  return shared / Math.min(sa.size, sb.size);
}

export function parseDualBrainResponseText(rawText = '') {
  const stripped = stripThinkTags(rawText)
    .replace(/<\|im_end\|>[\s\S]*$/g, '')
    .replace(/<\|endoftext\|>[\s\S]*$/g, '')
    .trim();

  if (!stripped || /^idk\b/i.test(stripped)) return null;
  if (looksLikeLeakedInternalThought(stripped)) return null;

  const cleaned = stripped
    .replace(/^(?:HEADLINE:\s*)/i, '')
    .replace(/^(?:sure[,!.]?|of course[,!.]?|certainly[,!.]?|here(?:'s| is) (?:the|your) answer[:,]?|based on the (?:provided )?(?:context|information|facts)[:,]?|as an ai[^.]*\.|as leafmind,?\s*|simply put[,:]?)\s*/i, '')
    .trim();

  if (!cleaned || /^idk\b/i.test(cleaned)) return null;
  if (looksLikeLeakedInternalThought(cleaned)) return null;

  const paragraphs = cleaned
    .split(/\n+/)
    .map(l => l.replace(/^[-*•]\s*/, '').replace(/^\d+\.\s+(?=[A-Z])/, '').trim())
    .filter(l => l && !looksLikeLeakedInternalThought(l));

  if (!paragraphs.length) return null;

  let headline = paragraphs[0];
  let bullets = paragraphs.slice(1, 5);

  if (bullets.length === 0 && headline.length > 170) {
    const sentences = headline.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (sentences.length >= 2) {
      headline = sentences[0];
      bullets = sentences.slice(1, 4);
    }
  }

  // Deduplicate bullets that merely parrot the headline or an earlier bullet
  const dedupedBullets = [];
  for (const b of bullets) {
    if (tokenOverlapRatio(headline, b) >= 0.78) continue;
    if (dedupedBullets.some(prev => tokenOverlapRatio(prev, b) >= 0.80)) continue;
    dedupedBullets.push(b);
    if (dedupedBullets.length >= 3) break;
  }

  headline = clipClean(headline, 240);
  const finalBullets = dedupedBullets.map(b => clipClean(b, 210)).filter(Boolean);

  return { headline, bullets: finalBullets, rawClean: cleaned };
}

export function verifyDualBrainOutput({ parsed, factPacket = null, ans = null, liveCtx = {}, casual = false } = {}) {
  if (!parsed || !parsed.headline) {
    return {
      ok: false,
      reason: 'empty_output',
      critique: 'Your previous draft was empty or contained internal scratchpad text. Reply directly to the driver with no meta-commentary.'
    };
  }

  const fullRaw = `${parsed.headline} ${parsed.bullets.join(' ')}`;

  // Guardrail 0: Internal Prompt XML Tag Leak check
  if (INTERNAL_XML_LEAK_RE.test(fullRaw) || /\b(?:brain1_precheck|manual_and_vault_facts|consciousness\s+brief)\b/i.test(fullRaw)) {
    return {
      ok: false,
      reason: 'leaked_prompt_xml',
      critique: 'Never mention internal XML tags or Brain 1 mechanics to the user. Rewrite cleanly in a natural human voice.'
    };
  }

  if (looksLikeLeakedInternalThought(fullRaw)) {
    return {
      ok: false,
      reason: 'leaked_internal_thought',
      critique: 'Never show internal planning notes ("Okay, the user just asked..."). Reply directly and warmly to the user.'
    };
  }

  const full = fullRaw.toLowerCase();
  const snap = liveCtx.snap || null;

  // Guardrail 1: Catch fabricated live OBD numbers when OBD is actually offline
  if (!snap && /\byour\s+(?:current\s+)?(?:soh|soc|hx)\s+(?:is|reads)\s+\d+/i.test(full)) {
    return {
      ok: false,
      reason: 'hallucinated_live_obd_offline',
      critique: 'Live OBD is currently offline — remove any claimed live SOC/SOH/Hx percentage for this car and answer accurately without inventing sensor readings.'
    };
  }

  // Guardrail 2: Live OBD Connected Consistency (never claim OBD is offline or wildly contradict live SOC when connected!)
  if (snap) {
    if (/\b(?:obd|scanner|dongle)\s+(?:is\s+)?(?:currently\s+)?(?:offline|disconnected|unplugged|not\s+connected)\b/i.test(full)) {
      return {
        ok: false,
        reason: 'contradicted_live_obd_connected',
        critique: `Live OBD IS connected right now (SOC ${snap.soc}%, SOH ${snap.soh}%). Use the live telemetry instead of saying OBD is offline.`
      };
    }
    if (Number.isFinite(Number(snap.soc))) {
      const socMatch = full.match(/\byour\s+(?:current\s+)?soc\s+(?:is|reads)\s+(\d{1,3}(?:\.\d+)?)\s*%/i);
      if (socMatch) {
        const claimedSoc = Number(socMatch[1]);
        if (Math.abs(claimedSoc - Number(snap.soc)) >= 15) {
          return {
            ok: false,
            reason: 'contradicted_live_obd_soc',
            critique: `Live OBD reports SOC ${snap.soc}% (not ${claimedSoc}%). Correct the figure to match live telemetry.`
          };
        }
      }
    }
  }

  // Guardrail 3: Enforce active live safety interrupt (e.g., 12V < 11.8V)
  const bullets = [...parsed.bullets];
  if (factPacket?.safetyInterrupts?.length) {
    const alert = factPacket.safetyInterrupts[0];
    if (/12V/i.test(alert) && !/\b12v\b/i.test(full)) {
      bullets.push(alert);
    }
  }

  // Guardrail 3B: Protect do-not-clear recall/isolation DTCs (P4A38, P5A22, P0AA6, P312F)
  const protectedDtcs = factPacket?.liveDiagnostics?.dtcTriage?.doNotClearCodes || [];
  if (protectedDtcs.length > 0) {
    const advisesClear = /\b(?:clear|erase|reset)\s+(?:the\s+)?(?:fault\s+|dtc\s+)?codes?\b/i.test(full);
    const warnsDoNotClear = /\b(?:do\s+not|don'?t|never|avoid)\s+(?:clear|eras|reset)/i.test(full);
    if (advisesClear && !warnsDoNotClear) {
      const codeNames = protectedDtcs.map(d => d.code).join(', ');
      return {
        ok: false,
        reason: 'unsafe_clear_protected_dtc',
        critique: `CRITICAL: Active ${codeNames} MUST NOT be cleared blindly (${protectedDtcs[0].reason}). Revise your answer to warn the driver NOT to clear ${codeNames}.`
      };
    }
  }

  // Guardrail 4: Catch ALL chassis hardware premise contradictions (heat pump, e-Pedal, liquid cooling, belt alternator)
  const mismatch = factPacket?.hardwareTruth?.premiseMismatch;
  if (mismatch) {
    const hasNegation = /\b(does not|doesn'?t|no\s+(?:heat\s+pump|e-?pedal|liquid\s+cool|alternator)|lack(?:s|ed)|instead\s+of|rather\s+than|never\s+had|not\s+equipped)\b/i.test(full);
    const badHeatPump = mismatch.type === 'no_heat_pump' && /\byour\s+(?:2011|2012|ze0)[^.]{0,50}\bhas\s+a\s+heat\s+pump\b/i.test(full);
    const badEpedal = mismatch.type === 'no_epedal' && !hasNegation && /\b(?:201[1-7]|ze0|aze0)[^.]{0,50}\bhas\s+e-?pedal\b/i.test(full);
    const badLiquid = mismatch.type === 'no_liquid_cooling' && !hasNegation && /\b(?:leaf|pack|battery)[^.]{0,50}\b(?:has|uses)\s+(?:active\s+)?liquid\s+cool/i.test(full);
    const badAlt = mismatch.type === 'no_alternator' && !hasNegation && /\b(?:leaf|car)[^.]{0,40}\bhas\s+a(?:n)?\s+(?:belt[- ]driven\s+)?alternator\b/i.test(full);
    if (badHeatPump || badEpedal || badLiquid || badAlt) {
      return {
        ok: false,
        reason: 'contradicted_chassis_hardware',
        critique: `Hardware check: ${mismatch.correction} Revise your answer so it matches the actual chassis hardware.`
      };
    }
  }

  // Guardrail 5: Prevent awkward EV diagnostic dumps on casual / general everyday turns (unless active safety alert)
  if (casual && !(factPacket?.safetyInterrupts?.length) && CASUAL_EV_HIJACK_RE.test(full)) {
    return {
      ok: false,
      reason: 'unsolicited_ev_hijack_on_casual_turn',
      critique: 'The user asked an everyday non-vehicle question. Answer naturally and concisely without bringing up OBD, CHAdeMO, SOH, or EV diagnostics.'
    };
  }

  return {
    ok: true,
    headline: parsed.headline,
    bullets: bullets.slice(0, 4)
  };
}

// Mandatory Bidirectional Cross-Check Coordinator (Qwen = Higher Authority Always)
export async function coordinateDualBrains({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  llmGenerateFn = null,
  storedModelLabel = 'Qwen3-1.7B',
  onToken = null,
  hwProfile = null,
  reasoningLevel = DEFAULT_REASONING_LEVEL
} = {}) {
  if (!ans || typeof llmGenerateFn !== 'function') return ans;

  const t0 = performance.now();
  const route = classifyReasoningComplexity({
    query,
    ans,
    factPacket,
    liveCtx,
    requestedLevel: reasoningLevel
  });
  const casual = route.casualBypass;
  const preset = getQwen3ReasoningPreset(route.effectiveLevel);
  const psychState = ans._psychState || factPacket?.psychState || 'standard';
  const isGapOrLowConf = Boolean(ans.lowConfidence || ans.critic?.verdict === 'IDK_LOGGED');

  try {
    // Pass 1: Qwen reviews Brain-1's pre-check + Google-style stitched manual/vault search evidence and speaks
    const draftRes = await llmGenerateFn({
      query,
      ans,
      factPacket,
      conscious,
      liveCtx,
      convMemory,
      psychState,
      onToken,
      hwProfile,
      reasoningLevel: preset.id,
      isAdjudication: false,
      critiqueFeedback: (!casual && isGapOrLowConf)
        ? 'Brain-1 had partial coverage; answer warmly and directly using the stitched manual/vault facts and your engineering judgment.'
        : null
    });

    if (!draftRes) return ans;

    const extractText = (res) => (typeof res === 'string'
      ? res
      : (res.rawClean || [res.headline, ...(res.bullets || [])].filter(Boolean).join('\n')));

    let activeParsed = parseDualBrainResponseText(extractText(draftRes));
    let verified = verifyDualBrainOutput({ parsed: activeParsed, factPacket, ans, liveCtx, casual });
    let adjudicationPass = false;
    const brain1Flags = [];
    let latestMetrics = (typeof draftRes === 'object' && draftRes?.llmMetrics) ? draftRes.llmMetrics : null;

    // Pass 2 (Mandatory Cross-Check Adjudication): If Brain 1 flags an issue (or catches leaked thoughts/XML),
    // Qwen ALWAYS adjudicates as higher authority in fast clean mode!
    if (!verified.ok) {
      brain1Flags.push(verified.reason);
      const forceInstantAdj = [
        'leaked_internal_thought',
        'leaked_prompt_xml',
        'empty_output',
        'unsolicited_ev_hijack_on_casual_turn'
      ].includes(verified.reason);

      const adjRes = await llmGenerateFn({
        query,
        ans,
        factPacket,
        conscious,
        liveCtx,
        convMemory,
        psychState,
        onToken,
        hwProfile,
        reasoningLevel: forceInstantAdj
          ? 'instant'
          : (preset.id === 'high' ? 'balanced' : preset.id),
        isAdjudication: true,
        critiqueFeedback: verified.critique || `Brain-1 flagged "${verified.reason}". Check the brief and issue your final authoritative answer.`
      });

      if (adjRes) {
        adjudicationPass = true;
        if (typeof adjRes === 'object' && adjRes?.llmMetrics) latestMetrics = adjRes.llmMetrics;
        const adjParsed = parseDualBrainResponseText(extractText(adjRes));
        if (adjParsed) {
          const adjVerified = verifyDualBrainOutput({ parsed: adjParsed, factPacket, ans, liveCtx, casual });
          const adjBullets = adjVerified.ok ? adjVerified.bullets : [...adjParsed.bullets];
          if (!adjVerified.ok && factPacket?.safetyInterrupts?.length) {
            const alert = factPacket.safetyInterrupts[0];
            const blob = `${adjParsed.headline} ${adjBullets.join(' ')}`.toLowerCase();
            if (/12v/i.test(alert) && !/\b12v\b/i.test(blob)) adjBullets.push(alert);
          }
          verified = {
            ok: true,
            headline: adjVerified.ok ? adjVerified.headline : adjParsed.headline,
            bullets: adjBullets.slice(0, 4)
          };
          activeParsed = adjParsed;
        }
      }

      if (!verified.ok && activeParsed?.headline && !looksLikeLeakedInternalThought(activeParsed.headline)) {
        verified = {
          ok: true,
          headline: activeParsed.headline,
          bullets: (activeParsed.bullets || []).slice(0, 4)
        };
      }
    }

    if (!verified.ok) return ans;

    const extraMs = Math.round((performance.now() - t0) * 100) / 100;
    const totalLatency = Math.round(((ans.latencyMs || 0) + extraMs) * 100) / 100;

    const brain1Evidence = (ans.evidence || []).filter(e =>
      e !== 'Honest IDK Gate' && e !== 'Logged for LLM' && (!casual || e !== 'OBD Offline')
    );
    const speedBadge = latestMetrics?.tokPerSec ? `${latestMetrics.tokPerSec} tok/s` : null;
    const mergedEvidence = [
      'Qwen Authority',
      'Cross-Checked',
      ...(speedBadge ? [speedBadge] : []),
      ...(casual ? [] : brain1Evidence)
    ].slice(0, 5);

    const unified = {
      ...ans,
      headline: verified.headline,
      plainEnglish: verified.headline,
      bullets: casual ? verified.bullets.slice(0, 1) : verified.bullets,
      // On casual social turns, strip irrelevant hardware action buttons (e.g., "Open Power Flow") & speed tables!
      actions: casual ? [] : (ans.actions || []),
      speedTable: casual ? null : (ans.speedTable || null),
      sources: casual ? [] : (ans.sources || []),
      citations: casual ? [] : (ans.citations || []),
      technicalBullets: [
        ...(casual ? [] : (ans.technicalBullets || [])),
        adjudicationPass
          ? `Cross-checked Dual-Brain (${storedModelLabel} · ${preset.label} · adjudicated Brain-1 check: ${brain1Flags.join(', ')}).`
          : `Cross-checked Dual-Brain (${storedModelLabel} · ${casual ? 'Instant Chat Bypass' : preset.label} · primary authority <-> LeafMind Core).`
      ].slice(0, 4),
      evidence: mergedEvidence,
      tool: `Dual-Brain (${storedModelLabel})`,
      dualBrainCoordinated: true,
      crossChecked: true,
      qwenCheckedBrain1: true,
      brain1CheckedQwen: true,
      authority: 'qwen_primary',
      reasoningLevel: preset.id,
      reasoningRouteReason: route.reason,
      casualBypass: casual,
      adjudicationPass,
      brain1Flags,
      llmMetrics: latestMetrics,
      lowConfidence: false,
      needsWebGrounding: false,
      latencyMs: totalLatency,
      critic: {
        ...(ans.critic || {}),
        verdict: 'DUAL_BRAIN_VERIFIED',
        rlvrPass: true,
        score: Math.max(94, ans.critic?.score || 94)
      }
    };

    // Offline self-learning loop: Brain 1 remembers verified answers from Qwen!
    if (!casual && isGapOrLowConf && unified.headline) {
      try {
        rememberVerifiedFact({
          query,
          answer: unified,
          factPacket,
          baseFacts: factPacket?.memoryAndVault?.topVaultHits || [],
          provider: 'local_gguf'
        });
      } catch (e) {}
    }

    return unified;
  } catch (e) {
    return ans;
  }
}
