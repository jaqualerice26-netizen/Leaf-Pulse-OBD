// LeafPulse v15.0 — LeafMind Conversational & Psychological Brain Regression Suite
// Covers: Summer Highway Hypothetical, Multi-Turn Plain-English Repair, 10-State
// Psychological Classifier, Clean Sentence Clipping & "Plain vanilla" web-grounder guard.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clipClean,
  classifyPsychState,
  extractHypotheticalScenario,
  buildScenarioFactPacket,
  renderDualLayerScenarioResponse,
  renderPlainEnglishRepair,
  renderTechnicalDeepDive,
  stripJargonForPlainEnglish,
  isPlainEnglishRepairQuery
} from '../ai/psych-narrator.js';
import { askLeafMind, askLeafMindSmart } from '../ai/brain.js';
import { lookupWebKnowledge } from '../ai/web-grounder.js';

// Live 2012 ZE0 context matching the user's screenshot: 45°F sensor, 30.3% SOC, worn pack, low 12V
const liveCtx = {
  snap: {
    spec: { id: 'ze0_24', reserveKwh: 1.6 },
    packLabel: 'ZE0 24 kWh',
    soh: 37.63,
    hx: 36.93,
    spread: 14,
    weakIdx: 77,
    soc: 30.3,
    avgF: 45,
    remainKwh: 3.1,
    milesSelected: 9.2,
    activeEff: 3.6,
    pwr: { isCharging: false, isRegen: false }
  },
  volt12V: 11.6,
  vehicleYear: 2012,
  activeDtcs: []
};

test('Summer Highway Hypothetical simulates 95°F physics (never 45°F Cold / At Home)', () => {
  const ans = askLeafMind('What happens if I highway drive on hot summer day', liveCtx);

  assert.equal(ans.psychState, 'hypothetical', `Expected hypothetical psych state, got ${ans.psychState}`);
  assert.equal(ans.proof?.scenario?.simulatedTempF, 95, 'Must simulate 95°F summer ambient, not the live 45°F sensor');
  assert.equal(ans.proof?.scenario?.isHighway, true, 'Highway scenario flag must be true');
  assert.ok(ans.headline.includes('95°F'), `Headline must cite the simulated 95°F, got: ${ans.headline}`);
  assert.ok(ans.headline.includes('hot summer day'), `Expected summer scenario headline, got: ${ans.headline}`);
  assert.ok(
    ans.technicalBullets.some(t => t.includes('passive air-cooled') || t.includes('no liquid cooling')),
    `Expected passive air-cooling in technical bullets, got: ${ans.technicalBullets}`
  );
  assert.ok(
    ans.bullets.some(b => b.includes('no cooling fan') || b.includes('liquid chiller') || b.includes('heat gets trapped')),
    `Expected everyday passive-cooling analogy, got: ${ans.bullets}`
  );
  assert.ok(ans.bullets.some(b => b.includes('65 MPH') && b.includes('55 MPH')), 'Expected 65 vs 55 MPH energy comparison');

  // Regression: no live-sensor hijack into "45°F Cold" and no Geo-Pin "At Home" arrival band
  assert.ok(!ans.headline.includes('45°F'), 'Must NOT print the live 45°F sensor temp for a summer hypothetical');
  const blob = JSON.stringify(ans);
  assert.ok(!blob.includes('At Home') && !blob.includes('At Work'), 'Must NOT grab live Geo-Pin for a hypothetical scenario');
  assert.ok(!blob.includes('Freezing Winter'), 'Must NOT misfire winter scenario on a hot summer question');

  // Safety interrupt: 11.6V 12V heads-up must surface
  assert.ok(
    (ans.safetyInterrupts || []).some(a => a.includes('11.6V')) && ans.bullets.some(b => b.includes('11.6V')),
    `Expected the low 12V (11.6V) heads-up, got: ${ans.bullets}`
  );

  // Dual-audience follow-up chips
  assert.ok(ans.actions.some(a => a.label === 'Plain English'), 'Expected Plain English chip');
  assert.ok(ans.actions.some(a => a.label === 'Technical Details'), 'Expected Technical Details chip');
  assert.equal(ans.needsWebGrounding, false, 'Scenario physics must never demand web grounding');
  assert.equal(ans.lowConfidence, false);
});

test('Immediate Multi-Turn Plain-English Repair locks onto the previous FactPacket', () => {
  const repair = askLeafMind('What does this mean in plain english', liveCtx);

  assert.equal(repair.psychState, 'repair', `Expected repair psych state, got ${repair.psychState}`);
  assert.equal(repair.tool, 'Plain-English Translator');
  assert.ok(
    repair.headline.toLowerCase().includes('everyday') || repair.headline.toLowerCase().includes('plain'),
    `Expected everyday-terms headline, got: ${repair.headline}`
  );
  assert.ok(
    repair.bullets.some(b => b.includes('highway') || b.includes('battery')),
    `Expected the previous scenario re-explained, got: ${repair.bullets}`
  );

  // Zero banned jargon acronyms in the human-facing layer
  const humanText = `${repair.headline} ${repair.bullets.join(' ')}`;
  assert.ok(!/\bCVaR\b/.test(humanText), 'Plain-English answer must not contain CVaR');
  assert.ok(!/mΩ/.test(humanText), 'Plain-English answer must not contain mΩ');
  assert.ok(!/\bHx\b/i.test(humanText), 'Plain-English answer must not contain Hx');

  assert.equal(repair.needsWebGrounding, false, 'Repair mode must never request web grounding');
  assert.ok(!JSON.stringify(repair).toLowerCase().includes('vanilla'), 'Must never return vanilla ice-cream results');

  // askLeafMindSmart must return the repair instantly without hitting any web source
  let webCalled = false;
  return askLeafMindSmart('What does this mean in plain english', liveCtx, {
    fetcher: async () => { webCalled = true; return { ok: true, json: async () => ({}) }; }
  }).then((smartAns) => {
    assert.equal(webCalled, false, 'Repair follow-up must not call lookupWebKnowledge');
    assert.equal(smartAns.psychState, 'repair');
    assert.ok(!JSON.stringify(smartAns).toLowerCase().includes('vanilla'));
  });
});

test('10-State Psychological Classifier routes every archetype correctly', () => {
  const cases = [
    ['Turtle mode just came on, help me!', 'crisis'],
    ["You're wrong, this is a terrible answer", 'frustration'],
    ['Are you sure? The dash says 80 miles', 'skepticism'],
    ['Remember that I charge overnight in the garage', 'memory_log'],
    ['What happens if I highway drive on hot summer day', 'hypothetical'],
    ['Should I fast charge or L2 overnight?', 'decision'],
    ['How are we doing right now?', 'checkin'],
    ["Why won't my Leaf charge past 80%?", 'diagnostic'],
    ['Give me the full technical breakdown', 'deep_dive'],
    ['What does this mean in plain English?', 'repair'],
    ['What chemistry is my battery made of', 'standard']
  ];
  for (const [q, expected] of cases) {
    assert.equal(classifyPsychState(q, q.toLowerCase(), {}, {}), expected, `"${q}" must classify as ${expected}`);
  }

  // Repair detector also catches the phrasing from the original bug report
  assert.equal(isPlainEnglishRepairQuery('what does this mean in plain english'), true);
  assert.equal(isPlainEnglishRepairQuery('what does this mean'), true);
  assert.equal(isPlainEnglishRepairQuery('how many miles will my battery last'), false);

  // Deep-dive round trip: repair -> deep dive restores the technical layer
  const scenarioPkt = buildScenarioFactPacket(
    extractHypotheticalScenario('what happens if i highway drive on hot summer day', {}, liveCtx), liveCtx, {}
  );
  scenarioPkt.technicalBullets = renderDualLayerScenarioResponse(scenarioPkt, 'hypothetical').technicalBullets;
  const deep = renderTechnicalDeepDive(scenarioPkt, null);
  assert.ok(deep && deep.psychState === 'deep_dive' && deep.bullets.some(b => b.includes('Wh/mi')), 'Deep dive must restore technical bullets');
});

test('clipClean never cuts a sentence mid-word', () => {
  const longText = 'The Nissan Leaf uses a passive air-cooled battery pack which means sustained highway driving in summer heat builds up inside the pack and accelerates long-term capacity fade significantly over years of repeated exposure'.repeat(2);
  const clipped = clipClean(longText, 220);
  assert.ok(clipped.length <= 221, `Clipped text must respect the budget, got ${clipped.length}`);
  assert.ok(/[.!?…]$/.test(clipped), `Must end on sentence end, word boundary or ellipsis, got: "...${clipped.slice(-30)}"`);
  // No partial word immediately before the ellipsis: last character before '…' completes a word
  if (clipped.endsWith('…')) {
    const body = clipped.slice(0, -1);
    const lastWord = body.split(' ').pop();
    assert.ok(longText.includes(lastWord), 'Ellipsis must follow a complete word from the source');
    assert.ok(body.endsWith(lastWord), 'No truncated fragment before the ellipsis');
  }

  // Prefers a clean sentence end when one exists in the tail of the budget window
  const s1 = 'Sustained highway driving in summer heat builds warmth inside the passive air-cooled Nissan Leaf pack and speeds up battery capacity fade.';
  const text2 = s1 + ' Cool the pack before fast charging.' + ' Extra filler content to push the total well past the clipping budget for this test. '.repeat(2);
  assert.ok(s1.length > 121, 'First sentence must end inside the tail half of the window');
  const clipped2 = clipClean(text2, 220);
  assert.ok(clipped2.endsWith('fast charging.'), `Expected clean sentence-end clipping, got: "${clipped2}"`);

  // Short text passes through untouched
  assert.equal(clipClean('Short answer.', 220), 'Short answer.');

  // Jargon scrub: CVaR/R0/Hx translate to everyday phrases
  assert.equal(stripJargonForPlainEnglish('Worst-5% CVaR floor 8% with R0 85 mΩ and Hx 36.93%.'), 'worst-case battery reserve (8%) with high internal battery resistance and battery power-delivery health.');
});

test('Web grounder refuses plain-English repair queries and non-EV Wikipedia topics', async () => {
  const vanillaFetcher = async () => ({
    ok: true,
    json: async () => ({
      query: { pages: { 1: { title: 'Plain vanilla', extract: 'Vanilla planifolia pods are available w, are oft used to flavor ice cream and desserts around the world.' } } }
    })
  });

  // Regression for the "Plain vanilla" ice-cream bug: repair queries exit before any web fetch
  let fetched = false;
  const guardedFetcher = async () => { fetched = true; return vanillaFetcher(); };
  const repairHit = await lookupWebKnowledge('What does this mean in plain english', { fetcher: guardedFetcher });
  assert.equal(repairHit, null, 'Plain-English repair query must return null from lookupWebKnowledge');
  assert.equal(fetched, false, 'No network fetch may happen for a plain-English repair query');

  // Non-automotive leftover query must never reach Wikipedia fallback
  const noTopic = await lookupWebKnowledge('plain vanilla ice cream flavors', { fetcher: vanillaFetcher });
  assert.equal(noTopic, null, 'Non-EV topic must not hit the Wikipedia fallback');

  // Legitimate EV topic still grounds through the fallback when other tiers miss
  const evHit = await lookupWebKnowledge('Nissan Leaf battery electrolyte', {
    fetcher: async (url) => {
      if (String(url).includes('wikipedia.org')) {
        return {
          ok: true,
          json: async () => ({
            query: { pages: { 1: { title: 'Nissan Leaf', index: 1, extract: 'The Nissan Leaf is a compact electric car using a lithium-ion battery pack with a liquid electrolyte and passive air cooling.' } } }
          })
        };
      }
      return { ok: false };
    }
  });
  assert.ok(evHit && evHit.headline.includes('Nissan Leaf'), `EV topic must still ground, got: ${JSON.stringify(evHit)}`);
  assert.ok(evHit.bullets.every(b => /([.!?…])$|[a-zA-Z]$/.test(b.trim()) === true), 'All grounded bullets must end cleanly');
});
