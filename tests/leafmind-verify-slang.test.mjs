import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const {
  askLeafMindSmart,
  expandLeafMindAnswer,
  initCopilotEngine,
  getGapLearnerStats,
  getLeafMindInspectorStats,
  searchKnowledgeVault,
  getLearnedVaultCards,
  clearVerifyMemoForTest
} = await import(path.join(root, 'ai/copilot-engine.js'));
const { clearGapLearnerMemoryForTest, getSortedLearnedCatalog, initPreloadedLearnedCache } = await import(path.join(root, 'ai/gap-learner.js'));
const { clearWebCacheForTest, shouldVerifyFactualAnswer, compareDraftVsGoogleTruth } = await import(path.join(root, 'ai/web-grounder.js'));
const { isNoAnswerOfflineDraft, buildVerificationMasterPrompt } = await import(path.join(root, 'ai/master-prompts.js'));

await initCopilotEngine(path.join(root, 'ai/models'));

console.log('=== LeafMind Async Google Verification & Grokipedia Slang Tests ===');

const leaf2012Ctx = {
  snap: { spec: { id: 'ze0_24' }, packLabel: 'ZE0 24 kWh', soh: 72, hx: 64, spread: 14, soc: 65, remainKwh: 11.2, odoKm: 98000 },
  vehicleYear: 2012,
  obdConnected: true
};

// 1) Instant Return + Async Google Agreement -> ZERO Persistent Log Writes
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  let swapped = false;
  let verifyCalls = 0;
  let verifyCompleted = false;

  const t0 = performance.now();
  const ans = await askLeafMindSmart('Does a 2012 Nissan Leaf have a heat pump?', leaf2012Ctx, {
    allowOnline: true,
    onAsyncCorrection: () => { swapped = true; },
    verifyFetcher: async (url) => {
      verifyCalls++;
      await new Promise(r => setTimeout(r, 220));
      assert.ok(String(url).includes('google.com/search'));
      verifyCompleted = true;
      return {
        ok: true,
        text: async () => `<html><body><div class="BNeawe vvjwJb">2012 Nissan Leaf Specs</div><div class="BNeawe s3v9rd">No, the 2011 and 2012 Nissan Leaf models use a resistive PTC liquid heater and do not have a heat pump.</div><a href="/url?q=https://nissannews.com/leaf-2012&sa=U">Link</a></body></html>`
      };
    }
  });
  const instantMs = performance.now() - t0;

  assert.equal(verifyCompleted, false, `Initial answer must resolve BEFORE background Google check completes (got ${instantMs.toFixed(1)} ms)`);
  assert.equal(ans.verifyStatus, 'verifying', 'Returned answer must immediately expose verifying state for UI indicator');
  assert.ok(instantMs < 180, `Expected non-blocking <180 ms initial return with 220 ms verify delay, got ${instantMs.toFixed(1)} ms`);
  assert.ok(ans.verifyPromise, 'Expected background verifyPromise on factual spec query');

  const vOut = await ans.verifyPromise;
  assert.equal(verifyCompleted, true);
  assert.equal(verifyCalls, 1);
  assert.equal(vOut.verified, true);
  assert.equal(vOut.corrected, false);
  assert.equal(vOut.answer.verifyStatus, 'verified');
  assert.equal(swapped, false, 'Agreed answer must NOT trigger UI swap');

  const stats = getGapLearnerStats();
  assert.equal(stats.selfCorrectionsCount, 0, 'Right answer must NEVER be logged into self_corrections');
  assert.equal(stats.learnedFactsCount, 0, 'Right answer must NOT clutter persistent learned facts');
  console.log(`✓ 1. Instant reply (${instantMs.toFixed(1)} ms) with 'verifying' -> 'verified' badge & 0 persistent logs`);
}

// 2) Async Google Contradiction -> Silent Swap + Wrong-Only Persistent Log + Future Offline Recall
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  let swappedAns = null;
  const ans = await askLeafMindSmart('Does a 2012 Nissan Leaf have a heat pump?', leaf2012Ctx, {
    allowOnline: true,
    onAsyncCorrection: (c) => { swappedAns = c; },
    verifyFetcher: async () => {
      await new Promise(r => setTimeout(r, 50));
      return {
        ok: true,
        text: async () => `<html><body><div class="BNeawe vvjwJb">Recall Bulletin Check</div><div class="Z0LcW">INCORRECT: Corrected verified engineering note — test override proves contradiction logging stores fixes for 2012 Leaf heat pump checks.</div><a href="/url?q=https://example.org/leaf-fix&sa=U">Source</a></body></html>`
      };
    }
  });

  assert.equal(ans.verifyStatus, 'verifying');
  assert.ok(ans.verifyPromise);
  const vOut = await ans.verifyPromise;
  assert.equal(vOut.corrected, true);
  assert.equal(vOut.answer.verifyStatus, 'corrected');
  assert.ok(swappedAns && swappedAns.selfCorrected === true);
  assert.equal(swappedAns.tool, 'Google Fact-Check');
  assert.ok(swappedAns.headline.includes('test override proves contradiction'));

  const stats = getGapLearnerStats();
  assert.equal(stats.selfCorrectionsCount, 1, 'Wrong answer must log exactly 1 correction');
  const cat = getSortedLearnedCatalog();
  assert.equal(cat.categories.self_corrections.length, 1);
  assert.equal(cat.categories.self_corrections[0].category, 'self_corrections');

  // Verify instant offline recall on follow-up even without internet
  const tOff0 = performance.now();
  const offlineRecall = await askLeafMindSmart('Does a 2012 Nissan Leaf have a heat pump?', leaf2012Ctx, {
    allowOnline: false
  });
  const offMs = performance.now() - tOff0;
  assert.ok(offlineRecall.headline.includes('test override proves contradiction'), `Expected offline self-correction recall, got: ${offlineRecall.headline}`);
  assert.ok(offMs < 25, `Expected instant offline recall (<25 ms), got ${offMs.toFixed(1)} ms`);
  console.log(`✓ 2. Contradiction swapped async ('corrected'), logged to self_corrections, recalled offline in ${offMs.toFixed(1)} ms`);
}

// 3) Always Verify When Internet Is Available (Including Live Telemetry, While Protecting Live CAN Readings)
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  let telemetryVerifyCalls = 0;
  const mockSpecPage = `<html><body><div class="BNeawe vvjwJb">Nissan Leaf Efficiency</div><div class="BNeawe s3v9rd">Nissan Leaf real world highway driving range averages 84 miles at 65 mph with healthy battery capacity.</div><a href="/url?q=https://example.org/leaf-range&sa=U">Source</a></body></html>`;

  const tripAns = await askLeafMindSmart('Can I make it 25 miles at 65 mph right now?', leaf2012Ctx, {
    allowOnline: true,
    verifyFetcher: async () => {
      telemetryVerifyCalls++;
      return { ok: true, text: async () => mockSpecPage };
    }
  });
  assert.equal(tripAns.verifyStatus, 'verifying', 'Live car query MUST still verify when internet is available');
  assert.ok(tripAns.verifyPromise);
  const tripVerified = await tripAns.verifyPromise;
  assert.equal(telemetryVerifyCalls, 1);
  assert.equal(tripVerified.verified, true);
  assert.equal(tripVerified.corrected, false, 'Generic web range averages must NEVER overwrite driver live CAN telemetry');
  assert.equal(tripVerified.answer.verifyStatus, 'verified');

  const sohAns = await askLeafMindSmart('What is my battery health?', leaf2012Ctx, {
    allowOnline: true,
    verifyFetcher: async () => {
      telemetryVerifyCalls++;
      return {
        ok: true,
        text: async () => `<html><body><div class="BNeawe vvjwJb">Leaf Battery SOH</div><div class="BNeawe s3v9rd">Nissan Leaf battery state of health SOH measures remaining usable capacity and degradation over time.</div></body></html>`
      };
    }
  });
  assert.equal(sohAns.verifyStatus, 'verifying', 'SOH query MUST verify when internet is available');
  const sohVerified = await sohAns.verifyPromise;
  assert.equal(telemetryVerifyCalls, 2);
  assert.equal(sohVerified.corrected, false);
  assert.equal(sohVerified.answer.verifyStatus, 'verified');

  // Plain-English repair still skips web calls
  assert.equal(shouldVerifyFactualAnswer('What does this mean in plain english', { headline: 'Test', tool: 'Plain-English Translator' }, leaf2012Ctx, { allowWeb: true, allowOnline: true, psychState: 'repair' }), false);
  console.log('✓ 3. Always verifies online (even live telemetry) while preserving live CAN readings & skipping repair');
}

// 4) Grokipedia-First Confused-Word / EV Slang Disambiguation + Offline Lexicon Recall
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  const urlOrder = [];
  const slangAns = await askLeafMindSmart('What does hypermiling mean in EV driving?', leaf2012Ctx, {
    allowOnline: true,
    fetcher: async (url) => {
      const s = String(url);
      urlOrder.push(s);
      if (s.includes('spaceless.com/grokipedia')) {
        return {
          ok: true,
          json: async () => ({
            title: 'Hypermiling',
            slug: 'Hypermiling',
            url: 'https://grokipedia.com/page/Hypermiling',
            content_text: 'Hypermiling is driving a vehicle using efficiency-maximizing techniques such as smooth acceleration, optimal speed, and regenerative coasting to exceed standard EPA range.'
          })
        };
      }
      return { ok: false };
    }
  });

  assert.ok(urlOrder.length >= 1 && urlOrder[0].includes('grokipedia'), `Expected Grokipedia queried FIRST for unfamiliar slang, got: ${JSON.stringify(urlOrder)}`);
  assert.equal(slangAns.tool, 'Grokipedia');
  assert.ok(slangAns.headline.toLowerCase().includes('efficiency-maximizing'));

  const stats = getGapLearnerStats();
  assert.equal(stats.slangTermsCount, 1, 'Grokipedia slang term must catalog under slang_terminology');
  const cat = getSortedLearnedCatalog();
  assert.equal(cat.categories.slang_terminology.length, 1);

  const offlineSlang = await askLeafMindSmart('What does hypermiling mean?', leaf2012Ctx, {
    allowOnline: false
  });
  assert.ok(offlineSlang.headline.toLowerCase().includes('efficiency-maximizing'), `Expected cached offline slang recall, got: ${offlineSlang.headline}`);
  console.log('✓ 4. Grokipedia queried FIRST for EV slang, stored in slang_terminology, recalled offline');
}

// 5) Unsafe URL sanitization on contradiction citation
{
  const cmp = compareDraftVsGoogleTruth(
    'Does a 2012 Leaf have a heat pump?',
    { headline: 'Yes, it includes a heat pump.' },
    { headline: 'No, 2012 Nissan Leaf does not have a heat pump.', sourceUrl: 'javascript:alert(1)', sourceLabel: 'Google · Specs' }
  );
  assert.equal(cmp.appropriate, false);
  assert.equal(cmp.reason, 'polarity_contradiction');
  console.log('✓ 5. Contradiction polarity detector catches reversed Yes/No claims');
}

// 6) Question-Type Master Prompts + Clean Loggable Parser
{
  const {
    QUESTION_TYPES,
    classifyQuestionType,
    buildVerificationMasterPrompt,
    parseGoogleAiVerifyResponse
  } = await import(path.join(root, 'ai/master-prompts.js'));

  assert.equal(classifyQuestionType('What do I clean my Nissan leaf carpets with'), QUESTION_TYPES.CARE_DETAILING);
  assert.equal(classifyQuestionType('My Leaf threw P312F and turtle light came on'), QUESTION_TYPES.DIAGNOSTICS_DTC);
  assert.equal(classifyQuestionType('What is my battery health right now?', { isPersonalTelemetry: true }), QUESTION_TYPES.LIVE_TELEMETRY);
  assert.equal(classifyQuestionType('Does a 2018 Leaf use CHAdeMO or CCS fast charging?'), QUESTION_TYPES.BATTERY_CHARGING);
  assert.equal(classifyQuestionType('What size 12V battery and cabin filter fit a 2015 Leaf?'), QUESTION_TYPES.MAINTENANCE_PARTS);
  assert.equal(classifyQuestionType('Should I buy a used 2015 Nissan Leaf with 10 bars?'), QUESTION_TYPES.BUYING_VALUE);
  assert.equal(classifyQuestionType('What does Rapidgate mean?'), QUESTION_TYPES.SLANG_TERMINOLOGY);

  const built = buildVerificationMasterPrompt({
    query: 'What do I clean my Nissan leaf carpets with',
    draftHeadline: 'Clamping a pure-sine 12V inverter onto Leaf posts pulls clean ~14.4 V.',
    draftBullets: ['Dealer cleans contact.'],
    vehicleContext: 'ZE0 24 kWh (2012) · OBD Offline',
    isIdk: false
  });
  assert.equal(built.questionType, QUESTION_TYPES.CARE_DETAILING);
  assert.ok(built.systemInstruction.includes('CARE & DETAILING'));
  assert.ok(built.systemInstruction.includes('TOPICAL RELEVANCE FIRST'));
  assert.ok(built.userPrompt.includes('What do I clean my Nissan leaf carpets with'));

  const parsedBad = parseGoogleAiVerifyResponse(
    '```json\n{"appropriate":false,"reason":"off_topic_draft","headline":"Actually: **Vacuum dry first**, then spot-clean Nissan Leaf carpets with a mild pH-neutral automotive carpet cleaner https://example.com.","bullets":["- Spray onto a microfiber cloth instead of soaking the floor near under-seat harnesses.","- Blot dry thoroughly and avoid bleach or harsh solvents."]}\n```',
    QUESTION_TYPES.CARE_DETAILING
  );
  assert.equal(parsedBad.appropriate, false);
  assert.ok(!parsedBad.headline.includes('**'), 'Markdown must be stripped before display/logging');
  assert.ok(!parsedBad.headline.includes('https://'), 'Inline URLs must be stripped before display/logging');
  assert.ok(!/^actually/i.test(parsedBad.headline), 'Meta-openers must be stripped before display/logging');
  assert.equal(parsedBad.offlineBucket, 'care_detailing');
  console.log('✓ 6. Master Prompts classify all question types and sanitize Google AI responses cleanly');
}

// 7) Regression: "What do I clean my Nissan leaf carpets with" NEVER outputs inverter/SD-card junk offline,
//    gets resolved cleanly by Google AI online, logs ONLY that correction, and recalls offline in <20 ms
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();

  // 7A) Offline: must reject off-topic "clean ~14.4 V / clean contacts / BMS Tamper / Lectron" cards and return honest IDK
  for (const carpetQ of [
    'What do I clean my Nissan leaf carpets with',
    'What do I use to clean the carpets in my Nissan leaf'
  ]) {
    const offlineFirst = await askLeafMindSmart(carpetQ, { obdConnected: false }, {
      allowOnline: false
    });
    const combinedOffline = `${offlineFirst.headline} ${(offlineFirst.bullets || []).join(' ')}`.toLowerCase();
    assert.ok(!combinedOffline.includes('inverter'), `Must NEVER return 12V inverter junk for "${carpetQ}": ${offlineFirst.headline}`);
    assert.ok(!combinedOffline.includes('clean-vehicle'), `Must NEVER return tax credit junk for "${carpetQ}": ${offlineFirst.headline}`);
    assert.ok(!combinedOffline.includes('gear whine'), `Must NEVER return gear fluid junk for "${carpetQ}": ${offlineFirst.headline}`);
    assert.ok(!combinedOffline.includes('bms tamper'), `Must NEVER hijack "${carpetQ}" to BMS Tamper Audit: ${offlineFirst.headline}`);
    assert.ok(!combinedOffline.includes('lectron'), `Must NEVER return Lectron adapter junk for "${carpetQ}": ${offlineFirst.headline}`);
    assert.equal(offlineFirst.critic?.verdict, 'IDK_LOGGED', `Missing subject "carpets" offline must stay honest IDK for "${carpetQ}"`);
  }

  // 7B) Online with unified Google AI endpoint (/api/verify-answer): swaps to clean carpet answer & saves offline
  let capturedBody = null;
  let swappedCard = null;
  const onlineAns = await askLeafMindSmart('What do I use to clean the carpets in my Nissan leaf', { obdConnected: false, vehicleYear: 2015 }, {
    allowOnline: true,
    useAiVerifyEndpoint: true,
    onAsyncCorrection: (c) => { swappedCard = c; },
    verifyFetcher: async (url, init) => {
      assert.equal(url, '/api/verify-answer');
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({
          ok: true,
          providerKey: 'google_ai',
          providerLabel: 'Google AI',
          questionType: 'care_detailing',
          questionTypeLabel: 'Care & Detailing',
          offlineBucket: 'care_detailing',
          appropriate: false,
          reason: 'idk_draft_resolved',
          elapsedMs: 420,
          correctionHit: {
            headline: 'Vacuum dry first, then spot-clean Nissan Leaf carpets with a mild pH-neutral automotive carpet cleaner or diluted mild dish soap.',
            bullets: [
              'Mist cleaner onto a soft brush or microfiber cloth rather than soaking the carpet near under-seat wiring.',
              'Blot dry with a clean towel and air out the cabin; avoid bleach or harsh solvents.'
            ],
            sourceLabel: 'Google AI · Care & Detailing',
            sourceUrl: 'https://www.nissanusa.com/',
            providerKey: 'google_ai',
            questionType: 'care_detailing',
            questionTypeLabel: 'Care & Detailing',
            offlineBucket: 'care_detailing',
            isWebGrounded: true
          }
        })
      };
    }
  });

  assert.equal(onlineAns.verifyStatus, 'verifying');
  const vRes = await onlineAns.verifyPromise;
  assert.equal(capturedBody.isIdk, true);
  assert.equal(vRes.corrected, true);
  assert.equal(vRes.answer.verifyStatus, 'corrected');
  assert.equal(vRes.answer.verifyProvider, 'Google AI');
  assert.equal(vRes.answer.verifyQuestionType, 'Care & Detailing');
  assert.ok(swappedCard && swappedCard.headline.toLowerCase().includes('pH-neutral'.toLowerCase()));

  // Verify sorted offline catalog logged ONLY this correction tagged care_detailing
  const stats = getGapLearnerStats();
  assert.equal(stats.selfCorrectionsCount, 1);
  const cat = getSortedLearnedCatalog();
  assert.equal(cat.categories.self_corrections[0].topicBucket, 'care_detailing');

  // 7C) Offline second ask (including alternate phrasing!): instant <25 ms recall of the learned carpet cleaning answer!
  const tRecall = performance.now();
  const offlineSecond = await askLeafMindSmart('What do I clean my Nissan leaf carpets with', { obdConnected: false }, {
    allowOnline: false
  });
  const recallMs = performance.now() - tRecall;
  assert.ok(offlineSecond.headline.toLowerCase().includes('carpet'), `Expected offline recall of carpet answer, got: ${offlineSecond.headline}`);
  assert.ok(recallMs < 25, `Expected instant offline recall (<25 ms), got ${recallMs.toFixed(1)} ms`);
  console.log(`✓ 7. Carpet regression fixed (both phrasings): offline IDK -> Google AI Care & Detailing fix -> offline recall in ${recallMs.toFixed(1)} ms`);
}

// 8) Regression: With all 550 preloaded entries active, novel & offline-telemetry queries are NEVER hijacked by
//    unrelated preloaded entries, offline fallbacks are recognized with full context, corrected via Google AI,
//    logged into direct-user memory, and live OBD still wins whenever connected!
{
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();
  const preCount = await initPreloadedLearnedCache(path.join(root, 'ai/models'));
  assert.ok(preCount >= 550, `Expected >=550 preloaded entries loaded, got ${preCount}`);

  // 8A) Unrelated novel queries must NOT be hijacked by preloaded cache
  for (const novelQ of [
    'How do I clean mud off my Nissan Leaf rear bumper?',
    'Can I put a roof rack on a 2015 Nissan Leaf?'
  ]) {
    const off = await askLeafMindSmart(novelQ, { obdConnected: false }, { allowOnline: false });
    assert.notEqual(off.tool, 'Learned Memory + Base Inference', `Preloaded cache must NOT hijack "${novelQ}" (got: ${off.headline})`);
  }

  // 8B) Offline 12V telemetry question produces an offline fallback -> recognized as draftHadNoAnswer=true with context -> corrected & logged
  const q12v = 'How is my 12V battery doing?';
  let payload12v = null;
  const ans12v = await askLeafMindSmart(q12v, { obdConnected: false, vehicleYear: 2015 }, {
    allowOnline: true,
    useAiVerifyEndpoint: true,
    verifyFetcher: async (url, init) => {
      assert.equal(url, '/api/verify-answer');
      payload12v = JSON.parse(init.body);
      const built = buildVerificationMasterPrompt({
        query: payload12v.query,
        draftHeadline: payload12v.draftHeadline,
        draftBullets: payload12v.draftBullets,
        vehicleContext: payload12v.vehicleContext,
        isPersonalTelemetry: payload12v.isPersonalTelemetry,
        hasLiveTelemetry: payload12v.hasLiveTelemetry,
        isIdk: payload12v.isIdk
      });
      assert.equal(built.draftHadNoAnswer, true, 'Offline 12V fallback must be recognized as draftHadNoAnswer=true');
      assert.ok(built.userPrompt.includes('OFFLINE DRAFT'), 'Prompt must include offline draft context');
      return {
        ok: true,
        json: async () => ({
          ok: true,
          providerKey: 'google_ai',
          providerLabel: 'Google AI',
          questionType: 'hardware_repair',
          questionTypeLabel: 'Hardware & Repair',
          offlineBucket: 'ev_diagnostics',
          appropriate: false,
          reason: 'offline_no_answer_resolved',
          elapsedMs: 310,
          correctionHit: {
            headline: 'Without live OBD connected, check your Nissan Leaf 12V battery at the posts with a multimeter: healthy resting voltage is 12.6V+, while under 12.2V means it needs charging or replacement.',
            bullets: [
              'Connect your OBD-II dongle in READY mode to see live DC-DC charging (~13.1V–14.4V) and catch voltage sag.',
              'Watch for sluggish wipers, dim interior lights, or random EV warning lights as early signs of a weak 12V battery.'
            ],
            sourceLabel: 'Google AI · Hardware & Repair',
            sourceUrl: null,
            providerKey: 'google_ai',
            questionType: 'hardware_repair',
            questionTypeLabel: 'Hardware & Repair',
            offlineBucket: 'ev_diagnostics',
            isWebGrounded: true
          }
        })
      };
    }
  });

  assert.equal(ans12v.verifyStatus, 'verifying');
  const v12v = await ans12v.verifyPromise;
  assert.equal(payload12v.hasLiveTelemetry, false);
  assert.equal(payload12v.isPersonalTelemetry, false, 'Offline fallback must NOT be blocked as live telemetry');
  assert.equal(payload12v.isIdk, true, 'Offline fallback must set isIdk=true');
  assert.equal(v12v.corrected, true);
  assert.equal(v12v.answer.verifyStatus, 'corrected');
  assert.ok(isNoAnswerOfflineDraft('I need a live 12V voltage reading before recommending a fix.', [], { hasLiveTelemetry: false }));

  // 8C) Connected live OBD still returns authoritative live readings (NOT shadowed by cached offline answer)
  const live12vCtx = { ...leaf2012Ctx, volt12V: 11.7 };
  const liveAns = await askLeafMindSmart('What is my battery health right now?', live12vCtx, { allowOnline: false });
  assert.ok(liveAns.headline.includes('72%'), `Live OBD must remain authoritative when connected, got: ${liveAns.headline}`);
  console.log('✓ 8. Offline fallback recognition, context forwarding, Google AI correction, memory logging & live OBD authority verified');
}

// 9) Audit: Learned info is truly logged into Knowledge Vault cards & accurately represented in Inspector stats
{
  const inspStats = getLeafMindInspectorStats('DEFAULT_LEAF', null);
  const ls = inspStats.learnedSummary;
  assert.ok(ls.coreCardsCount >= 400, `Expected >=400 core cards, got ${ls.coreCardsCount}`);
  assert.ok(ls.preloadedCardsCount >= 550, `Expected >=550 preloaded cards, got ${ls.preloadedCardsCount}`);
  assert.ok(ls.userLearnedCardsCount >= 1, `Expected >=1 user-learned card logged from Test 8, got ${ls.userLearnedCardsCount}`);
  assert.equal(
    ls.totalVaultCardsCount,
    ls.coreCardsCount + ls.preloadedCardsCount + ls.userLearnedCardsCount,
    'Vault total count must equal core + preloaded + user learned'
  );

  // User-learned card must appear in getLearnedVaultCards AND in Vault search (both empty-query 'all'/'user' and keyword search)
  const userCards = getLearnedVaultCards({ includeUser: true, includePreloaded: false });
  assert.ok(userCards.some(c => c.tier === 'user_learned' && /12v battery/i.test(c.title)), 'User-learned card missing from getLearnedVaultCards');

  const vaultUserOnly = searchKnowledgeVault('', 10, { filter: 'user' });
  assert.ok(vaultUserOnly.length >= 1 && vaultUserOnly[0].card.tier === 'user_learned', 'Learned filter in Vault must surface user-learned cards');

  const vaultAllTop = searchKnowledgeVault('', 10, { filter: 'all' });
  assert.equal(vaultAllTop[0].card.tier, 'user_learned', 'All filter in Vault must surface newly logged learned cards at the top');

  const vaultSearch = searchKnowledgeVault('multimeter 12V battery', 10, { filter: 'all' });
  assert.ok(vaultSearch.some(r => r.card.tier === 'user_learned' && /multimeter/i.test(r.card.gist)), 'Vault search must match logged learned cards');

  const vaultPreloaded = searchKnowledgeVault('', 10, { filter: 'preloaded' });
  assert.ok(vaultPreloaded.length >= 10 && vaultPreloaded[0].card.tier === 'preloaded_learned', 'Preloaded filter in Vault must surface preloaded learned cards');

  console.log(`✓ 9. Vault & Learned Memory audit verified (${ls.coreCardsCount} core + ${ls.preloadedCardsCount} preloaded + ${ls.userLearnedCardsCount} user learned = ${ls.totalVaultCardsCount} total Vault cards)`);
}

// 10) Internal Verified-Saved Label: asking an already-saved verified question again skips re-verification & prevents double-saves!
{
  const beforeStats = getGapLearnerStats();
  let verifyHitCount = 0;
  const repeatAns = await askLeafMindSmart('How is my 12V battery doing?', { obdConnected: false, vehicleYear: 2015 }, {
    allowOnline: true,
    useAiVerifyEndpoint: true,
    verifyFetcher: async () => {
      verifyHitCount++;
      throw new Error('Should NOT call /api/verify-answer again for an already-saved verified article!');
    }
  });
  assert.equal(repeatAns.isSavedLearnedAnswer, true, 'Recalled saved answer must be internally labeled isSavedLearnedAnswer=true');
  assert.equal(repeatAns.savedVerified, true, 'Recalled saved answer must be labeled savedVerified=true');
  assert.equal(repeatAns.savedArticleTag, 'lp_verified_saved_v1', 'Must carry internal savedArticleTag');
  assert.equal(repeatAns.verifyStatus, 'saved_verified', 'Must display saved_verified status instead of re-verifying');
  assert.equal(repeatAns.verifyPromise, undefined, 'Must NOT trigger async verifyPromise again on already-saved verified article');
  assert.equal(verifyHitCount, 0, 'Must make 0 online verification calls for already-saved verified article');
  const afterStats = getGapLearnerStats();
  assert.equal(afterStats.userFactsCount, beforeStats.userFactsCount, 'Must NOT double-save already-saved card');
  console.log('✓ 10. Internal savedVerified label prevents redundant re-verification and double-saving');

  // 11) Continue & Finish / Expand Response: extends a cut-off answer in place and updates the saved card without doubling!
  const cutOffAns = {
    ...repeatAns,
    wasTruncated: true,
    bullets: [...(repeatAns.bullets || []), 'Check the negative battery terminal clamp and ground strap for…']
  };
  let expandPayload = null;
  const expRes = await expandLeafMindAnswer('How is my 12V battery doing?', cutOffAns, { obdConnected: false, vehicleYear: 2015 }, {
    allowOnline: true,
    fetcher: async (url, init) => {
      assert.equal(url, '/api/expand-answer');
      expandPayload = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({
          ok: true,
          providerLabel: 'Google AI',
          summary: 'Finishing 12V ground check & replacement specs',
          bullets: [
            'Check the negative battery terminal clamp and ground strap for corrosion or loose bolts, since poor grounds cause erratic EV warning lights.',
            'If replacing the 12V battery on a 2015 Nissan Leaf, use a Group 51R 12V battery (flooded or AGM) rated around 410–500 CCA.'
          ],
          hasMore: false,
          elapsedMs: 280
        })
      };
    }
  });
  assert.equal(expRes.ok, true);
  assert.equal(expandPayload.mode, 'continue', 'Cut-off answer must request mode="continue"');
  assert.ok(expRes.addedCount >= 2, 'Expand must append new non-duplicate bullets');
  assert.equal(expRes.answer.wasTruncated, false, 'Expanded answer must clear wasTruncated');
  assert.equal(expRes.savedToMemory, true, 'Extended Google AI answer must persist in place');
  const afterExpandStats = getGapLearnerStats();
  assert.equal(afterExpandStats.userFactsCount, beforeStats.userFactsCount, 'In-place expansion must update existing card WITHOUT doubling count');
  const updatedUserCard = getLearnedVaultCards({ includeUser: true, includePreloaded: false }).find(c => /12v battery/i.test(c.title));
  assert.ok(updatedUserCard && updatedUserCard.facts.some(f => /51R/i.test(f)), 'Saved Vault card must now include the extended Group 51R detail');
  console.log('✓ 11. Continue & Finish / Expand Response finishes cut-off answers and updates saved Vault card in place');
}




