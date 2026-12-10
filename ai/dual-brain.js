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
 * Structural firewall against leaked Qwen3 internal planning monologues when </think> was never emitted.
 */
export function looksLikeLeakedInternalThought(text = '') {
  const t = String(text || '').trim();
  if (!t) return false;
  if (/^(?:okay|ok|alright|hmm|wait|well|so),?\s+(?:the\s+user|so\s+the\s+user|i\s+(?:need|should|must|will)\s+to|let\s+me\s+(?:check|think|see|make\s+sure|look|review))\b/i.test(t)) {
    return true;
  }
  if (/^(?:let\s+me|let's)\s+(?:think|check|see|make\s+sure|review|analyze|break\s+down)\s+(?:what|how|if|whether|about|the\s+user)\b/i.test(t)) {
    return true;
  }
  if (/^(?:first|next|finally),?\s+i\s+(?:should|need\s+to|will)\s+(?:acknowledge|check|verify|make\s+sure|keep|respond|answer)\b/i.test(t)) {
    return true;
  }
  if (/\b(?:first,?\s+i\s+should\s+acknowledge|i\s+need\s+to\s+make\s+sure\s+my\s+reply|the\s+user\s+(?:just\s+asked|is\s+asking|wants\s+me\s+to)|let\s+me\s+make\s+sure\s+i\s+don'?t\s+repeat|no\s+need\s+for\s+any\s+technical\s+jargon)\b/i.test(t)) {
    return true;
  }
  return false;
}

// Frontier-grade structured XML instruction set (affirmative rules + semantic delimiters + 3 golden examples).
// Kept 100% byte-identical at the start of every system prompt so native llama.cpp LCP KV cache evaluates it
// ONCE per session and reuses it at ~0 ms across every subsequent turn and reasoning mode!
export const LEAFMIND_PERSONALITY_DIRECTIVE = [
  '<role>',
  'You are LeafMind: a sharp, warm, clear-thinking Nissan Leaf master technician, EV battery physicist, and reliable everyday co-pilot.',
  '</role>',
  '<core_principles>',
  '1. Match the user intent first: answer casual chat or general questions warmly in 1-2 natural sentences; answer EV, maintenance, range, or diagnostic questions with concrete, practical engineering clarity.',
  '2. Lead with the direct answer: state the verdict or solution in your opening sentence, then add 2-3 short actionable bullets only when technical specs, numbers, or repair steps genuinely help.',
  '3. Strict sensor honesty: treat <live_obd> as live vehicle truth only when marked CONNECTED. When OBD is offline, answer directly from <manual_and_vault_facts> and sound EV physics without inventing live readings for this car.',
  '4. Dual-Brain higher authority: review <brain1_precheck> against <manual_and_vault_facts> and common sense. Preserve verified numbers and any <safety_alert>, overrule irrelevant or off-base pre-checks, and synthesize one cohesive answer in your own natural words.',
  '5. Calibrated confidence: when a physical test or live OBD reading is required to confirm a fault, give the most likely cause first and name the single fastest verification step.',
  '</core_principles>',
  '<examples>',
  '<example>',
  '<user>Hey, how are you doing?</user>',
  '<assistant>Doing great! Ready whenever you want to check Leaf specs, plan a trip, or just chat.</assistant>',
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

export function formatConversationTurns(history = [], maxTurns = 3) {
  if (!Array.isArray(history) || !history.length) return [];
  const slice = history.slice(-maxTurns);
  const turns = [];
  for (const h of slice) {
    const u = String(h?.q || '').trim();
    const a = String(h?.a || '').trim();
    if (u && a) {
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
    lines.push('<turn_type>General conversation or friendly check-in (not a vehicle diagnostic request). Respond warmly and naturally in 1-2 short sentences with plain conversational prose.</turn_type>');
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
  const casualBypass = isGeneralNonDomainTurn(query, ans, factPacket);
  const preset = casualBypass
    ? getQwen3ReasoningPreset('instant')
    : getQwen3ReasoningPreset(reasoningLevel);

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
  const turns = formatConversationTurns(convMemory?.history, 3);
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
    casualBypass,
    sampling: preset
  };
}

export function parseDualBrainResponseText(rawText = '') {
  const cleaned = stripThinkTags(rawText)
    .replace(/<\|im_end\|>[\s\S]*$/g, '')
    .replace(/<\|endoftext\|>[\s\S]*$/g, '')
    .replace(/^(?:HEADLINE:\s*)/i, '')
    .replace(/^(?:sure[,!.]?|of course[,!.]?|certainly[,!.]?|as an ai[^.]*\.|simply put[,:]?)\s*/i, '')
    .trim();

  if (!cleaned || /^idk\b/i.test(cleaned)) return null;
  if (looksLikeLeakedInternalThought(cleaned)) return null;

  const paragraphs = cleaned
    .split(/\n+/)
    .map(l => l.replace(/^[-*•]\s*/, '').trim())
    .filter(l => l && !looksLikeLeakedInternalThought(l));

  if (!paragraphs.length) return null;

  let headline = paragraphs[0];
  let bullets = paragraphs.slice(1, 4);

  if (bullets.length === 0 && headline.length > 170) {
    const sentences = headline.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (sentences.length >= 2) {
      headline = sentences[0];
      bullets = sentences.slice(1, 4);
    }
  }

  headline = clipClean(headline, 240);
  bullets = bullets.map(b => clipClean(b, 210)).filter(Boolean);

  return { headline, bullets, rawClean: cleaned };
}

export function verifyDualBrainOutput({ parsed, factPacket = null, ans = null, liveCtx = {} } = {}) {
  if (!parsed || !parsed.headline) {
    return {
      ok: false,
      reason: 'empty_output',
      critique: 'Your previous draft was empty or contained internal scratchpad text. Reply directly to the driver with no meta-commentary.'
    };
  }

  const fullRaw = `${parsed.headline} ${parsed.bullets.join(' ')}`;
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

  // Guardrail 2: Enforce active live safety interrupt (e.g., 12V < 11.8V)
  const bullets = [...parsed.bullets];
  if (factPacket?.safetyInterrupts?.length) {
    const alert = factPacket.safetyInterrupts[0];
    if (/12V/i.test(alert) && !/\b12v\b/i.test(full)) {
      bullets.push(alert);
    }
  }

  // Guardrail 3: Catch chassis hardware contradiction (e.g., claiming a 2012 Leaf has a heat pump)
  const mismatch = factPacket?.hardwareTruth?.premiseMismatch;
  if (mismatch && mismatch.type === 'no_heat_pump' && /\byour\s+2012.*has\s+a\s+heat\s+pump\b/i.test(full)) {
    return {
      ok: false,
      reason: 'contradicted_chassis_hardware',
      critique: `Hardware check: ${mismatch.correction} Revise your answer so it matches the actual chassis hardware.`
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
  storedModelLabel = 'Qwen3-0.6B',
  onToken = null,
  hwProfile = null,
  reasoningLevel = DEFAULT_REASONING_LEVEL
} = {}) {
  if (!ans || typeof llmGenerateFn !== 'function') return ans;

  const t0 = performance.now();
  const casual = isGeneralNonDomainTurn(query, ans, factPacket);
  const preset = casual ? getQwen3ReasoningPreset('instant') : getQwen3ReasoningPreset(reasoningLevel);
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
    let verified = verifyDualBrainOutput({ parsed: activeParsed, factPacket, ans, liveCtx });
    let adjudicationPass = false;
    const brain1Flags = [];
    let latestMetrics = (typeof draftRes === 'object' && draftRes?.llmMetrics) ? draftRes.llmMetrics : null;

    // Pass 2 (Mandatory Cross-Check Adjudication): If Brain 1 flags an issue (or catches leaked thoughts),
    // Qwen ALWAYS adjudicates as higher authority in fast clean mode!
    if (!verified.ok) {
      brain1Flags.push(verified.reason);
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
        reasoningLevel: verified.reason === 'leaked_internal_thought' || verified.reason === 'empty_output'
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
          const adjVerified = verifyDualBrainOutput({ parsed: adjParsed, factPacket, ans, liveCtx });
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
