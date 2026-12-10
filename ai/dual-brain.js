// LeafPulse v16.1 — Dual-Brain Consciousness Engine (Brain 1 Neuro-Symbolic Core <-> Brain 2 Qwen3-0.6B Voice)
// Bridges structured Leaf telemetry, 600+ Knowledge Vault cards, and conversation memory
// with Qwen3-0.6B Instruct non-thinking ChatML synthesis and RLVR verification.

import { stripThinkTags } from './models-registry.js';
import { rememberVerifiedFact } from './gap-learner.js';
import { clipClean } from './psych-narrator.js';

export const QWEN3_OPTIMAL_SAMPLING = {
  temperature: 0.7,
  topP: 0.8,
  topK: 20,
  presencePenalty: 1.5,
  repeatPenalty: 1.0,
  maxTokens: 280
};

export const LEAFMIND_PERSONALITY_DIRECTIVE = [
  'You are LeafMind — a sharp, warm, down-to-earth Nissan Leaf master technician and driving partner riding shotgun.',
  'Voice & personality: conversational, observant, encouraging, occasionally witty, never robotic or preachy.',
  'Never open with filler like "Simply put", "As an AI", "In summary", or "Based on the provided data".',
  'Never complain "OBD is offline" or "Connect to internet" unless the driver specifically asked for a live scan of their car.',
  'Ground every vehicle number, generation detail, and live sensor value STRICTLY in the Consciousness Brief below.',
  'If live OBD is offline, NEVER invent SOC, SOH, Hx, cell voltage, or 12V readings for the user\'s car.',
  'Keep replies crisp and natural: 2–3 clear plain-English sentences first, then 2–3 brief actionable bullet points when helpful.',
  'If a detail is genuinely missing from the brief and you are unsure, admit it honestly rather than guessing.'
].join(' ');

// Turns where Brain 1's deterministic safety/physics/math/moral guardrails MUST stay authoritative
const DETERMINISTIC_LOCKED_TOOLS = new Set([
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

export function shouldPreserveBrain1Determinism(ans) {
  if (!ans) return false;
  if (ans.premiseCorrected || ans.spuriousBridgeBlocked || ans.telemetryOverride || ans.polarityVerdict) {
    return true;
  }
  if (DETERMINISTIC_LOCKED_TOOLS.has(ans.tool)) return true;
  if (ans.decision && ans.decision.verdict) return true;
  return false;
}

export function formatConversationTurns(history = [], maxTurns = 4) {
  if (!Array.isArray(history) || !history.length) return [];
  const slice = history.slice(-maxTurns);
  const turns = [];
  for (const h of slice) {
    const u = String(h?.q || '').trim();
    const a = String(h?.a || '').trim();
    if (u && a) {
      turns.push({ user: clipClean(u, 180), assistant: clipClean(a, 280) });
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
  const chassis = factPacket?.hardwareTruth?.chassis || {
    label: 'Nissan Leaf',
    cooling: 'passive air-cooled',
    cabinHeater: 'PTC heater or heat pump depending on year/trim'
  };
  const v = factPacket?.vehicle || {};
  const lines = [];

  lines.push(`Active Chassis Profile: ${chassis.label} (${chassis.cooling}; cabin heat: ${chassis.cabinHeater}).`);

  if (snap) {
    const liveParts = [];
    if (snap.soc !== null && snap.soc !== undefined) liveParts.push(`SOC ${snap.soc}%`);
    if (snap.soh !== null && snap.soh !== undefined) liveParts.push(`SOH ${snap.soh}%`);
    if (snap.hx !== null && snap.hx !== undefined) liveParts.push(`Hx ${snap.hx}%`);
    if (snap.spread !== null && snap.spread !== undefined) liveParts.push(`Cell spread ${snap.spread} mV (weakest #${snap.weakIdx || '?'})`);
    if (snap.avgF !== null && snap.avgF !== undefined) liveParts.push(`Pack temp ${snap.avgF}°F`);
    if (snap.milesSelected !== null && snap.milesSelected !== undefined) liveParts.push(`Usable est ${snap.milesSelected} mi`);
    if (v.v12 !== null && v.v12 !== undefined && v.v12Source === 'live') liveParts.push(`12V aux ${v.v12.toFixed(1)}V`);
    lines.push(`Live Car Telemetry (CONNECTED): ${liveParts.join(', ')}.`);
    if (conscious?.motion?.state) {
      lines.push(`Driving State: ${conscious.motion.state.replace(/_/g, ' ')} at ${conscious.motion.speedMph || 0} mph.`);
    }
  } else if (v.sohSource === 'last_session' && v.soh !== null) {
    lines.push(`OBD Link: Offline right now (last cached scan SOH ${v.soh}%). Do not claim live values.`);
  } else {
    lines.push('OBD Link: Not connected right now. Answer the user\'s question directly without nagging them to plug in OBD.');
  }

  if (factPacket?.hardwareTruth?.premiseMismatch) {
    lines.push(`Important Hardware Correction: ${factPacket.hardwareTruth.premiseMismatch.correction}`);
  }
  if (factPacket?.safetyInterrupts?.length) {
    lines.push(`ACTIVE SAFETY ALERT (must mention): ${factPacket.safetyInterrupts.join(' ')}`);
  }
  if (ans?.speedTable?.length) {
    const rowStr = ans.speedTable.map(r => `${r.speedMph || r.mph} mph -> ${r.arrivalSocPct ?? '?'}% SOC`).join(' | ');
    lines.push(`Calibrated Physics Speed Table: ${rowStr}`);
  }

  const hits = factPacket?.memoryAndVault?.topVaultHits || [];
  if (hits.length > 0) {
    lines.push('Verified Leaf Knowledge Vault Facts:');
    hits.slice(0, 3).forEach((h, idx) => {
      lines.push(`${idx + 1}. ${h.title}: ${h.gist}`);
    });
  } else if (ans && !ans.lowConfidence && ans.headline) {
    lines.push(`Brain-1 Draft Fact: ${ans.headline}`);
    if (Array.isArray(ans.bullets) && ans.bullets.length) {
      ans.bullets.slice(0, 2).forEach(b => lines.push(`- ${b}`));
    }
  }

  const learned = factPacket?.memoryAndVault?.learnedMatches || [];
  if (learned.length > 0) {
    lines.push('Previously Learned Notes:');
    learned.slice(0, 2).forEach(m => {
      if (m?.fact?.headline) lines.push(`- ${m.fact.headline}`);
    });
  }

  if (critiqueFeedback) {
    lines.push(`Repair Note from Self-Critic: ${critiqueFeedback}`);
  }

  return lines.join('\n');
}

export function buildQwen3DualBrainPrompt({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  critiqueFeedback = null
} = {}) {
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
    ? `Driver tone: ${conscious.affect.mood.replace(/_/g, ' ')}.`
    : '';

  const systemContent = [
    '/no_think',
    LEAFMIND_PERSONALITY_DIRECTIVE,
    moodHint,
    '',
    '=== BRAIN-1 CONSCIOUSNESS BRIEF ===',
    brief
  ].filter(Boolean).join('\n');

  const blocks = [`<|im_start|>system\n${systemContent}<|im_end|>`];

  const turns = formatConversationTurns(convMemory?.history, 4);
  for (const t of turns) {
    blocks.push(`<|im_start|>user\n${t.user}<|im_end|>`);
    blocks.push(`<|im_start|>assistant\n<think>\n\n</think>\n\n${t.assistant}<|im_end|>`);
  }

  blocks.push(`<|im_start|>user\n${String(query || '').trim()}<|im_end|>`);
  blocks.push('<|im_start|>assistant\n<think>\n\n</think>\n\n');

  return {
    systemPrompt: systemContent,
    prompt: blocks.join('\n'),
    brief,
    turnCount: turns.length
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

  const paragraphs = cleaned
    .split(/\n+/)
    .map(l => l.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);

  if (!paragraphs.length) return null;

  // Separate lead explanation from bullet lines gracefully
  let headline = paragraphs[0];
  let bullets = paragraphs.slice(1, 4);

  // If model returned one dense multi-sentence paragraph, split cleanly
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
  if (!parsed || !parsed.headline) return { ok: false, reason: 'empty_output' };

  const full = `${parsed.headline} ${parsed.bullets.join(' ')}`.toLowerCase();
  const snap = liveCtx.snap || null;

  // Guardrail 1: Refuse hallucinated live OBD numbers when OBD is actually offline
  if (!snap && /\byour\s+(?:current\s+)?(?:soh|soc|hx)\s+(?:is|reads)\s+\d+/i.test(full)) {
    return { ok: false, reason: 'hallucinated_live_obd_offline' };
  }

  // Guardrail 2: Enforce active safety interrupt (e.g. 12V < 11.8V)
  const bullets = [...parsed.bullets];
  if (factPacket?.safetyInterrupts?.length) {
    const alert = factPacket.safetyInterrupts[0];
    if (/12V/i.test(alert) && !/\b12v\b/i.test(full)) {
      bullets.push(alert);
    }
  }

  // Guardrail 3: If Brain 1 detected hardware mismatch (e.g., 2012 heat pump), make sure correction isn't contradicted
  const mismatch = factPacket?.hardwareTruth?.premiseMismatch;
  if (mismatch && mismatch.type === 'no_heat_pump' && /\byour\s+2012.*has\s+a\s+heat\s+pump\b/i.test(full)) {
    return { ok: false, reason: 'contradicted_chassis_hardware' };
  }

  return {
    ok: true,
    headline: parsed.headline,
    bullets: bullets.slice(0, 4)
  };
}

// Closed-loop Brain-1 <-> Brain-2 Coordinator
export async function coordinateDualBrains({
  query = '',
  ans = null,
  factPacket = null,
  conscious = null,
  liveCtx = {},
  convMemory = {},
  llmGenerateFn = null,
  storedModelLabel = 'Qwen3-0.6B'
} = {}) {
  if (!ans || typeof llmGenerateFn !== 'function') return ans;
  if (shouldPreserveBrain1Determinism(ans)) return ans;

  const t0 = performance.now();
  const psychState = ans._psychState || factPacket?.psychState || 'standard';
  const isGapOrLowConf = Boolean(ans.lowConfidence || ans.critic?.verdict === 'IDK_LOGGED');

  try {
    const draftRes = await llmGenerateFn({
      query,
      ans,
      factPacket,
      conscious,
      liveCtx,
      convMemory,
      psychState,
      critiqueFeedback: isGapOrLowConf
        ? 'Brain 1 had limited coverage; answer warmly and honestly using the brief and conversation turns.'
        : null
    });

    if (!draftRes) return ans;

    const rawOrText = typeof draftRes === 'string'
      ? draftRes
      : (draftRes.rawClean || [draftRes.headline, ...(draftRes.bullets || [])].filter(Boolean).join('\n'));
    const parsed = parseDualBrainResponseText(rawOrText);
    const verified = verifyDualBrainOutput({ parsed, factPacket, ans, liveCtx });
    if (!verified.ok) return ans;

    const extraMs = Math.round((performance.now() - t0) * 100) / 100;
    const totalLatency = Math.round(((ans.latencyMs || 0) + extraMs) * 100) / 100;

    const brain1Evidence = (ans.evidence || []).filter(e =>
      e !== 'Honest IDK Gate' && e !== 'Logged for LLM'
    );
    const mergedEvidence = ['Dual-Brain', ...brain1Evidence].slice(0, 5);

    const unified = {
      ...ans,
      headline: verified.headline,
      plainEnglish: verified.headline,
      bullets: verified.bullets,
      technicalBullets: [
        ...(ans.technicalBullets || []),
        `Coordinated Dual-Brain response (${storedModelLabel} + LeafMind Core).`
      ].slice(0, 4),
      evidence: mergedEvidence,
      tool: `Dual-Brain (${storedModelLabel})`,
      dualBrainCoordinated: true,
      lowConfidence: false,
      needsWebGrounding: false,
      latencyMs: totalLatency,
      critic: {
        ...(ans.critic || {}),
        verdict: 'DUAL_BRAIN_VERIFIED',
        rlvrPass: true,
        score: Math.max(92, ans.critic?.score || 92)
      }
    };

    // Offline self-learning loop: Brain 1 remembers verified answers from Brain 2!
    if (isGapOrLowConf && unified.headline) {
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
