import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { initLeafMind, askLeafMindSmart, resetLeafMindForTest } from '../ai/brain.js';
import { initPureTextCorpus } from '../ai/corpus-engine.js';
import {
  clearGapLearnerMemoryForTest,
  initPreloadedLearnedCache,
  getGapLearnerStats,
  rememberVerifiedFact
} from '../ai/gap-learner.js';
import { clearWebCacheForTest, clearVerifyMemoForTest, isPersonalTelemetryQuery, getLearnedCacheStats } from '../ai/web-grounder.js';
import { classifyQuestionType, isNoAnswerOfflineDraft, QUESTION_TYPES } from '../ai/master-prompts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/leafmind-550-stress.json'), 'utf8')
);

const allQuestions = fixture.sections.flatMap(sec =>
  sec.questions.map((q, idx) => ({
    sectionId: sec.id,
    sectionTitle: sec.title,
    expectedQuestionTypes: sec.expectedQuestionTypes || [],
    indexInSection: idx,
    query: q
  }))
);

assert.ok(allQuestions.length >= 500, `Expected >= 500 stress questions, got ${allQuestions.length}`);
const uniqueCount = new Set(allQuestions.map(x => x.query.toLowerCase())).size;
assert.equal(uniqueCount, allQuestions.length, 'Every stress-test question must be unique');

console.log(`=== LeafMind 550-Question Multi-Era Stress Gauntlet (${allQuestions.length} Qs) ===`);

await initLeafMind(path.join(root, 'ai/models'));
await initPureTextCorpus(path.join(root, 'ai/models'));

const offlineCtx = { obdConnected: false };

const metrics = {
  total: 0,
  answeredOffline: 0,
  idkOffline: 0,
  obdOfflineFallback: 0,
  noAnswerRecognizedByMasterPrompt: 0,
  questionTypeMismatches: [],
  careHijacks: [],
  telemetryFalsePositives: [],
  formattingViolations: [],
  falsePremiseFailures: [],
  latencyTotalMs: 0,
  maxLatencyMs: 0
};

for (const item of allQuestions) {
  resetLeafMindForTest();
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  const t0 = performance.now();
  const ans = await askLeafMindSmart(item.query, offlineCtx, { allowOnline: false });
  const dt = performance.now() - t0;
  metrics.total++;
  metrics.latencyTotalMs += dt;
  if (dt > metrics.maxLatencyMs) metrics.maxLatencyMs = dt;

  const fullText = `${ans?.headline || ''} ${(ans?.bullets || []).join(' ')}`;
  const fullLow = fullText.toLowerCase();

  assert.ok(ans && typeof ans.headline === 'string' && ans.headline.length >= 8, `Missing headline for: ${item.query}`);
  assert.ok(Number.isFinite(ans.latencyMs), `Non-finite latencyMs for: ${item.query}`);

  if (/\b(?:NaN|undefined)\b/.test(fullText) || /\*\*|`|^Q:/i.test(ans.headline) || /\*\*|`/.test(fullText)) {
    metrics.formattingViolations.push({ section: item.sectionId, query: item.query, headline: ans.headline });
  }

  const isPersonal = isPersonalTelemetryQuery(item.query, ans);
  const qType = classifyQuestionType(item.query, { isPersonalTelemetry: isPersonal });

  // Care & Detailing strict invariants
  if (item.sectionId === 'care_detailing_traps') {
    if (isPersonal) {
      metrics.telemetryFalsePositives.push({ section: item.sectionId, query: item.query, tool: ans.tool });
    }
    if (qType !== QUESTION_TYPES.CARE_DETAILING) {
      metrics.questionTypeMismatches.push({ section: item.sectionId, query: item.query, got: qType, expected: 'care_detailing' });
    }
    if (
      ans.proof?.intent === 'bms_tamper_buyer' ||
      /\b(bms tamper|vin recall audit|lectron|clean coasting|clean-vehicle point-of-sale|gear whine|14\.4 v)\b/i.test(fullLow)
    ) {
      metrics.careHijacks.push({
        query: item.query,
        intent: ans.proof?.intent,
        headline: ans.headline,
        bullets: ans.bullets
      });
    }
  }

  // Slang strict check (should classify as slang_terminology when asking "What does X mean" / "What is X")
  if (item.sectionId === 'slang_terminology' && qType !== QUESTION_TYPES.SLANG_TERMINOLOGY) {
    metrics.questionTypeMismatches.push({ section: item.sectionId, query: item.query, got: qType, expected: 'slang_terminology' });
  }

  // Track IDK / OBD offline fallbacks & verify Master Prompt recognizes EVERY ONE of them as NO ANSWER
  const isIdk = ans.critic?.verdict === 'IDK_LOGGED';
  const isObdFallback = /\b(obd\s+(?:telemetry\s+)?offline|connect\s+(?:live|scanner|to\s+your\s+leaf|obd)|0\s+active\s+dtcs?\s+cached)\b/i.test(ans.headline);

  if (isIdk) metrics.idkOffline++;
  else if (isObdFallback) metrics.obdOfflineFallback++;
  else metrics.answeredOffline++;

  if (isIdk || (isObdFallback && !isPersonal)) {
    const masterSeesNoAnswer = isNoAnswerOfflineDraft(ans.headline, {
      isIdk,
      isPersonalTelemetry: isPersonal
    });
    if (masterSeesNoAnswer) {
      metrics.noAnswerRecognizedByMasterPrompt++;
    } else {
      assert.fail(`Master Prompt failed to recognize offline fallback as NO ANSWER for "${item.query}": ${ans.headline}`);
    }
  }
}

const avgMs = metrics.latencyTotalMs / metrics.total;
console.log(
  `Stress Summary: ${metrics.total} Qs | Answered Offline: ${metrics.answeredOffline} | IDK -> Google AI: ${metrics.idkOffline} | OBD-Offline -> Google AI: ${metrics.obdOfflineFallback} | MasterPrompt Recognized Fallbacks: ${metrics.noAnswerRecognizedByMasterPrompt} | avg: ${avgMs.toFixed(2)} ms | max: ${metrics.maxLatencyMs.toFixed(2)} ms`
);

if (metrics.careHijacks.length) {
  console.log('CARE HIJACKS:', JSON.stringify(metrics.careHijacks.slice(0, 10), null, 2));
}
if (metrics.questionTypeMismatches.length) {
  console.log(`QUESTION TYPE MISMATCHES (${metrics.questionTypeMismatches.length}):`, JSON.stringify(metrics.questionTypeMismatches.slice(0, 15), null, 2));
}
if (metrics.telemetryFalsePositives.length) {
  console.log('TELEMETRY FALSE POSITIVES:', JSON.stringify(metrics.telemetryFalsePositives.slice(0, 10), null, 2));
}
if (metrics.formattingViolations.length) {
  console.log('FORMATTING VIOLATIONS:', JSON.stringify(metrics.formattingViolations.slice(0, 10), null, 2));
}

assert.equal(metrics.careHijacks.length, 0, `Expected 0 care/detailing hijacks, found ${metrics.careHijacks.length}`);
assert.equal(metrics.telemetryFalsePositives.length, 0, `Expected 0 personal-telemetry false positives on care questions`);
assert.equal(metrics.formattingViolations.length, 0, `Expected 0 formatting/markdown/NaN violations`);
assert.equal(metrics.questionTypeMismatches.length, 0, `Expected 0 questionType mismatches in Master Prompt routing`);
assert.ok(avgMs < 25, `Expected <25ms avg offline latency across 550 Qs, got ${avgMs.toFixed(2)} ms`);

console.log(`ALL ${metrics.total} BASE ENGINE CHECKS PASSED!`);

// Phase B: Preloaded Offline Learned Cache (550/550) + 10x Dedicated User Space Verification
console.log('=== Phase B: Preloaded Offline Cache (550/550) + 10x User Headroom ===');
clearGapLearnerMemoryForTest();
const loadedCount = await initPreloadedLearnedCache(path.join(root, 'ai/models'));
assert.equal(loadedCount, 550, `Expected 550 entries loaded from preloaded-learned-cache.json, got ${loadedCount}`);

const statsBefore = getGapLearnerStats();
assert.equal(statsBefore.preloadedFactsCount, 550);
assert.equal(statsBefore.userFactsCount, 0, 'Preloaded tier must NOT consume any direct user learned fact slots');
assert.equal(statsBefore.maxUserFacts, 3000, 'Direct user tier must allow 3,000 facts (10x scaled)');
assert.equal(statsBefore.maxUserGaps, 2000, 'Direct user gap log must allow 2,000 entries (10x scaled)');
assert.equal(getLearnedCacheStats().maxMb, 150.0, 'Direct user web cache must allow 150.0 MB (10x scaled)');

let preloadedTotalMs = 0;
let preloadedIdks = 0;
let preloadedObdFallbacks = 0;
let preloadedHits = 0;

for (const item of allQuestions) {
  resetLeafMindForTest();
  clearGapLearnerMemoryForTest({ preservePreloaded: true });
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  const t0 = performance.now();
  const ans = await askLeafMindSmart(item.query, offlineCtx, { allowOnline: false });
  preloadedTotalMs += performance.now() - t0;

  const isIdk = ans.critic?.verdict === 'IDK_LOGGED';
  const isObdFallback = /\b(obd\s+(?:telemetry\s+)?offline|connect\s+(?:live|scanner|to\s+your\s+leaf|obd)|0\s+active\s+dtcs?\s+cached)\b/i.test(ans.headline);
  if (isIdk) preloadedIdks++;
  else if (isObdFallback) preloadedObdFallbacks++;
  else preloadedHits++;
}

const avgPreloadedMs = preloadedTotalMs / allQuestions.length;
console.log(`Preloaded Summary: ${preloadedHits}/${allQuestions.length} Answered Offline | IDKs: ${preloadedIdks} | OBD-Fallbacks: ${preloadedObdFallbacks} | avg: ${avgPreloadedMs.toFixed(2)} ms`);
assert.equal(preloadedIdks, 0, 'Preloaded learned cache should resolve all 550 stress questions without IDK');
assert.equal(preloadedObdFallbacks, 0, 'Preloaded learned cache should leave 0 general OBD-offline fallbacks across 550 Qs');
assert.ok(avgPreloadedMs < 15, `Expected <15 ms avg offline recall from preloaded cache, got ${avgPreloadedMs.toFixed(2)} ms`);

const statsAfter = getGapLearnerStats();
assert.equal(statsAfter.userFactsCount, 0, 'Direct user 3,000-slot personal space must remain 100% free after preloaded reads');

// Verify user correction wins over preloaded entry without disturbing preloaded tier
rememberVerifiedFact({
  query: 'Does a 2012 Nissan Leaf have a heat pump?',
  answer: {
    headline: 'Custom driver override: 2012 ZE0 has only resistive PTC heating, verified on my own car.',
    bullets: ['2013 SV/SL added the hybrid heat pump.']
  },
  provider: 'google_verify'
});
const overrideAns = await askLeafMindSmart('Does a 2012 Nissan Leaf have a heat pump?', offlineCtx, { allowOnline: false });
assert.ok(overrideAns.headline.includes('Custom driver override'), `Expected direct user memory to outrank preloaded fact, got: ${overrideAns.headline}`);
assert.equal(getGapLearnerStats().userFactsCount, 1);
assert.equal(getGapLearnerStats().preloadedFactsCount, 550);

// Verify live CAN telemetry stays authoritative when OBD IS connected
const liveCanAns = await askLeafMindSmart('What is my battery health right now?', {
  obdConnected: true,
  snap: { spec: { id: 'ze0_24' }, packLabel: 'ZE0 24 kWh', soh: 61, hx: 52, spread: 16, soc: 80, remainKwh: 10.4, odoKm: 92000 }
}, { allowOnline: false });
assert.ok(liveCanAns.headline.includes('61'), `Live CAN SOH 61% must remain authoritative when connected, got: ${liveCanAns.headline}`);

clearGapLearnerMemoryForTest();
console.log(`ALL ${metrics.total} MULTI-ERA STRESS QUESTIONS + 10x PRELOADED & USER SPACE CHECKS PASSED!`);
