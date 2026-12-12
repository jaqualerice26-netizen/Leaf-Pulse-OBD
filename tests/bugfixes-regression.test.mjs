// LeafPulse v20.4 — Regression Suite for Google AI APK Connectivity, Trip MLP Learning, HUD/UI & ECU Locks
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_CLOUD_API_ORIGIN,
  getCloudAiApiBase,
  resolveAiApiUrl,
  probeOnlineSources,
  getOnlineBrainState,
  clearVerifyMemoForTest,
  clearWebCacheForTest
} from '../ai/web-grounder.js';
import { askLeafMindSmart, recordCompletedTrip, resetLeafMindForTest } from '../ai/brain.js';
import {
  clearGapLearnerMemoryForTest,
  rememberVerifiedFact,
  retrieveLearnedFacts,
  isConversationalOrLowSignalQuery,
  getGapLearnerStats
} from '../ai/gap-learner.js';
import { loadVinLedger, getVinLedgerSync } from '../ai/memory-store.js';
import { state, resetVehicleSession, PACK_SPECS } from '../js/state.js';
import { finalizeActiveTrip, clearActiveTripOnly } from '../js/trip.js';
import {
  invalidateCanHeaderCache,
  onBleNotify,
  bytesToBleHexString,
  bleHexStringToDataView,
  parseHexBytes
} from '../js/ble-transport.js';
import {
  parseIsotp,
  decodeShunts,
  decodeGroup01,
  decodeCells,
  buildSnapshot
} from '../js/decoders.js';
import {
  createPhysicsMlpWeights,
  buildMlpFeatures14,
  forwardPhysicsMlp,
  trainPhysicsMlpHuber
} from '../ai/physics-net.js';
import { runIntegrityAudit, getVerdict } from '../js/reports.js';
import {
  computeWindowActuationPlan,
  executeWindowControlPlan
} from '../js/vehicle-controls.js';

const root = process.cwd();

test('Native Capacitor APK resolves absolute Cloud AI Origin and probes /api/verify-status cleanly', async () => {
  const seenUrls = [];
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  clearVerifyMemoForTest();
  globalThis.window = {
    location: { protocol: 'https:', hostname: 'localhost', port: '' },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        CapacitorHttp: {
          async request(opts) {
            seenUrls.push(opts.url);
            if (opts.url.endsWith('/api/verify-status')) {
              return { status: 200, data: { ok: true, googleAiAvailable: true } };
            }
            return { status: 404, data: {} };
          }
        }
      }
    }
  };
  globalThis.fetch = async (url) => {
    seenUrls.push(String(url));
    throw new Error('Unexpected fetch fallback when CapacitorHttp succeeds');
  };

  try {
    assert.equal(getCloudAiApiBase(), DEFAULT_CLOUD_API_ORIGIN);
    assert.equal(resolveAiApiUrl('/api/verify-status'), `${DEFAULT_CLOUD_API_ORIGIN}/api/verify-status`);
    assert.equal(resolveAiApiUrl('/api/web-ground?q=Nissan+Leaf'), `${DEFAULT_CLOUD_API_ORIGIN}/api/web-ground?q=Nissan+Leaf`);

    const st = await probeOnlineSources({ force: true, timeoutMs: 2200 });
    assert.equal(st.status, 'online', 'Native Capacitor APK must become online when verify-status returns googleAiAvailable: true');
    assert.equal(st.providers.googleAi, true);
    assert.ok(seenUrls.some(u => u === `${DEFAULT_CLOUD_API_ORIGIN}/api/verify-status`), 'Must query absolute Cloud Run /api/verify-status URL');
    assert.ok(!seenUrls.some(u => u.startsWith('https://localhost/api/')), 'Must never query Capacitor https://localhost/api/*');

    // Verify server key-missing error surfaces clearly instead of silent generic offline
    globalThis.window.Capacitor.Plugins.CapacitorHttp.request = async () => ({
      status: 200,
      data: { ok: true, googleAiAvailable: false }
    });
    const stNoKey = await probeOnlineSources({ force: true, timeoutMs: 2200 });
    assert.equal(stNoKey.status, 'offline');
    assert.match(String(stNoKey.lastError || ''), /key not configured/i);
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('Native Capacitor APK falls back to standard fetch when CapacitorHttp plugin throws non-timeout error', async () => {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;

  const fetchCalls = [];
  globalThis.window = {
    location: { protocol: 'https:', hostname: 'localhost', port: '' },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        CapacitorHttp: {
          async request() {
            throw new Error('CapacitorHttp plugin error');
          }
        }
      }
    }
  };
  globalThis.fetch = async (url) => {
    fetchCalls.push(String(url));
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, googleAiAvailable: true };
      }
    };
  };

  try {
    const st = await probeOnlineSources({ force: true, timeoutMs: 2200 });
    assert.equal(st.status, 'online');
    assert.equal(st.providers.googleAi, true);
    assert.ok(fetchCalls.includes(`${DEFAULT_CLOUD_API_ORIGIN}/api/verify-status`));
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('askLeafMindSmart enables unified Google AI verification on Capacitor native runtime', async () => {
  const prevWindow = globalThis.window;
  const requestedUrls = [];

  clearVerifyMemoForTest();
  globalThis.window = {
    location: { protocol: 'https:', hostname: 'localhost', port: '' },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        CapacitorHttp: {
          async request(opts) {
            requestedUrls.push(opts.url);
            if (opts.url.endsWith('/api/verify-answer')) {
              return {
                status: 200,
                data: {
                  ok: true,
                  googleAiAvailable: true,
                  providerKey: 'google_ai',
                  providerLabel: 'Google AI',
                  questionType: 'ev_general',
                  questionTypeLabel: 'EV Spec / Trivia',
                  offlineBucket: 'general_qa',
                  appropriate: true,
                  reason: 'verified_accurate',
                  wasTruncated: false,
                  elapsedMs: 42,
                  correctionHit: null
                }
              };
            }
            return { status: 200, data: { ok: true, googleAiAvailable: true } };
          }
        }
      }
    }
  };

  try {
    const ans = await askLeafMindSmart('Does a 2019 Nissan Leaf use CHAdeMO for fast charging?', { snap: null, vehicleYear: 2019 }, { allowOnline: true });
    assert.ok(ans.verifyPromise, 'Unified Google AI verification promise must be attached on native APK');
    const verified = await ans.verifyPromise;
    assert.ok(requestedUrls.some(u => u === `${DEFAULT_CLOUD_API_ORIGIN}/api/verify-answer`), 'Must call /api/verify-answer on Cloud Run origin from APK');
    assert.ok(verified && verified.answer);
    assert.equal(verified.answer.verifyStatus, 'verified');
    assert.equal(verified.providerLabel, 'Google AI');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('finalizeActiveTrip includes avgMph and maps cleanly to recordCompletedTrip MLP training', async () => {
  resetVehicleSession();
  clearActiveTripOnly();
  const testVin = '1N4AZ0CP0DC999888';
  state.vehicleVin = testVin;
  await loadVinLedger(testVin);

  state.activeTrip = {
    active: true,
    startedAt: Date.now() - 1800000,
    originPinId: null,
    originName: 'Home',
    miles: 12.4,
    netKwh: 3.1,
    dischargeKwh: 3.6,
    regenKwh: 0.5,
    movingSec: 1240, // ~36.0 mph
    hwyMiles: 4.0,
    cityMiles: 4.2,
    mixedMiles: 4.2,
    tempSumF: 68 * 10,
    tempCount: 10,
    climbFt: 240,
    descentFt: 180,
    reconciledMiles: 0,
    odometerVerified: false,
    startSoc: 80,
    startGids: 200,
    lastAltM: 50,
    lastOdoKm: null,
    lastLat: null,
    lastLon: null,
    startOdoKm: null,
    lastMoveMs: Date.now()
  };

  const entry = finalizeActiveTrip('manual', null, Date.now());
  assert.ok(entry, 'finalizeActiveTrip must produce a completed entry');
  assert.equal(entry.netKwh, 3.1);
  assert.equal(entry.avgTempF, 68);
  assert.ok(Number.isFinite(entry.avgMph) && entry.avgMph > 30 && entry.avgMph < 42, `Expected ~36 mph avgMph, got ${entry.avgMph}`);

  const fallbackMph = entry.speedRegime === 'hwy' ? 60 : (entry.speedRegime === 'city' ? 25 : 38);
  const trainRes = await recordCompletedTrip({
    miles: entry.miles,
    kwh: entry.netKwh ?? entry.kwh,
    avgSpeedMph: entry.avgMph || fallbackMph,
    tempF: entry.avgTempF ?? entry.tempF ?? 65,
    regenRatio: (entry.regenPct || 0) / 100
  }, testVin);

  assert.equal(trainRes.updated, true, `Expected trip to train MLP, got reason=${trainRes.reason}`);
  const ledger = getVinLedgerSync(testVin);
  assert.ok((ledger.mlpStats?.tripsTrained || 0) >= 1, 'mlpStats.tripsTrained must increment after finalizeActiveTrip -> recordCompletedTrip');
});

test('executeWindowControlPlan sends 300X00 release frame only once on normal completion and still releases on abort', async () => {
  resetVehicleSession();
  invalidateCanHeaderCache();

  const encoder = new TextEncoder();
  const sent = [];
  let txBuf = '';
  const replyFor = (cmd) => {
    if (cmd.startsWith('AT ')) return 'OK\r>';
    if (cmd === '10C0') return '7650250C0\r>';
    if (cmd.startsWith('30')) return '765027001\r>';
    return 'OK\r>';
  };
  state.bleDevice = { name: 'MockOBD', gatt: { connected: true } };
  state.txChar = {
    properties: { writeWithoutResponse: true },
    async writeValueWithoutResponse(slice) {
      txBuf += new TextDecoder('ascii').decode(slice);
      while (txBuf.includes('\r')) {
        const idx = txBuf.indexOf('\r');
        const line = txBuf.slice(0, idx + 1);
        txBuf = txBuf.slice(idx + 1);
        const cmd = line.trim();
        sent.push(cmd);
        setTimeout(() => {
          onBleNotify({ target: { value: encoder.encode(replyFor(cmd)) } });
        }, 2);
      }
    }
  };

  const plan = computeWindowActuationPlan({ fl: 0, fr: 0, rl: 0, rr: 0 }, 'fr', 2); // short duration ~50ms
  const res = await executeWindowControlPlan(plan, { connected: true, speedKph: 0, hasLiveCan: true });
  assert.equal(res.ok, true);
  assert.equal(res.aborted, false);
  const stopCountNormal = sent.filter(c => c === '300600').length;
  assert.equal(stopCountNormal, 1, `Expected 300600 sent exactly once on normal completion, got ${stopCountNormal}`);

  sent.length = 0;
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 20);
  const longPlan = computeWindowActuationPlan({ fl: 0, fr: 0, rl: 0, rr: 0 }, 'fr', 90);
  const resAbort = await executeWindowControlPlan(longPlan, { connected: true, speedKph: 0, hasLiveCan: true }, ac.signal);
  assert.equal(resAbort.ok, true);
  assert.equal(resAbort.aborted, true);
  assert.equal(sent.filter(c => c === '300600').length, 1, 'Aborted burst must release FR window cleanly once');

  state.bleDevice = null;
  state.txChar = null;
  resetVehicleSession();
});

test('Static regression checks for ui.js, styles.css, index.html, and sw.js', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

  assert.ok(!ui.includes('snap.rangeMi'), 'populateFacePickerLive must not read nonexistent snap.rangeMi');
  assert.ok(!ui.includes('snap.spreadMv'), 'populateFacePickerLive must not read nonexistent snap.spreadMv');
  assert.ok(!ui.includes('r0_mohm'), 'populateFacePickerLive must use r0Mohm instead of r0_mohm');
  assert.ok(ui.includes('snap.milesSelected') && ui.includes('snap.spread') && ui.includes('snap.system1?.ecm?.r0Mohm'));

  assert.ok(!ui.includes('window.open('), 'js/ui.js must not use window.open; external citations should use <a href target="_blank">');
  assert.ok(ui.includes('<a class="cp-cite-pill" href='), 'Citation links must render accessible <a> pills');

  assert.ok(ui.includes('AI Offline · Retry'), 'renderOnlineBrainStatus must show clear retry label when Google AI probe fails');
  assert.ok(css.includes('.net-pill.offline'), 'styles.css must style .net-pill.offline');
  assert.ok(ui.includes('entry.netKwh ?? entry.kwh') && ui.includes('entry.avgTempF ?? entry.tempF'), 'handleTripCompleted must forward netKwh and avgTempF');
  assert.ok(ui.includes('runGuardedEcuAction('), 'ECU probe/write/scan handlers must use async busy guards');

  for (const id of ['tpmsRelearnBtn', 'bcmSaveBtn', 'scanDtcBtn', 'svcBackupReadBtn']) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing button #${id}`);
  }
  assert.ok(!sw.includes("leafpulse-v209'"), 'sw.js CACHE version must be bumped past leafpulse-v209');
});

test('Copilot never attaches conversational prompts like "All good?" to unrelated saved/learned answers', async () => {
  clearGapLearnerMemoryForTest();
  clearWebCacheForTest();
  clearVerifyMemoForTest();
  resetLeafMindForTest();

  const windowHeadline = 'A non-functioning Nissan Leaf window is usually caused by a stuck regulator, a failed switch, or a disconnected motor. Nissan Leaf window regulators are mechanical assemblies that can jam or slip out of the bottom track over time.';
  const savedWindow = rememberVerifiedFact({
    query: 'Why does my Nissan Leaf window stop working?',
    answer: {
      headline: windowHeadline,
      bullets: ['Check the door switch and window regulator track.'],
      verifyQuestionType: 'General Nissan Leaf'
    },
    provider: 'google_verify',
    questionTypeLabel: 'General Nissan Leaf',
    topicBucket: 'leaf_specs'
  });
  assert.ok(savedWindow && savedWindow.id, 'Genuine factual window question must still save normally');

  // 1) Pure substring collision check: headline contains "usually" (which contains "all"),
  //    but "All good?" MUST NOT match it in retrieveLearnedFacts or askLeafMindSmart!
  assert.equal(isConversationalOrLowSignalQuery('All good?'), true);
  assert.deepEqual(retrieveLearnedFacts('All good?', 'ze0_24'), []);

  // 2) rememberVerifiedFact must refuse to store conversational utterances directly
  const refused = rememberVerifiedFact({
    query: 'All good?',
    answer: { headline: 'All good!', bullets: ['Standing by.'] },
    provider: 'google_verify'
  });
  assert.equal(refused, null, 'Conversational check-ins must NEVER be saved to learned memory');

  // 3) Even with online verification enabled, "All good?" must reply as a status check-in and make 0 verify calls
  let verifyCalls = 0;
  for (const casual of ['All good?', 'Are we good?', 'Everything good?', 'We good?', 'Thanks!', 'Cool']) {
    const ans = await askLeafMindSmart(casual, { snap: null, vehicleYear: 2012, obdConnected: false }, {
      allowOnline: true,
      useAiVerifyEndpoint: true,
      verifyFetcher: async () => {
        verifyCalls++;
        throw new Error(`Should not verify conversational prompt "${casual}" online`);
      }
    });
    assert.ok(!ans.headline.toLowerCase().includes('window'), `"${casual}" must NEVER return the window regulator card (got: ${ans.headline})`);
    assert.notEqual(ans.tool, 'Learned Memory + Base Inference', `"${casual}" must NOT trigger Learned Memory Match`);
    assert.notEqual(ans.verifyStatus, 'saved_verified', `"${casual}" must NOT show Saved Verified badge`);
    assert.equal(ans.verifyPromise, undefined, `"${casual}" must NOT queue online fact verification`);
  }
  assert.equal(verifyCalls, 0);

  // Connected OBD check-in with "All good?" reports live telemetry instead of saved memory
  const liveCheck = await askLeafMindSmart('All good?', {
    snap: { spec: PACK_SPECS.ze0_24, packLabel: 'ZE0 24 kWh', soh: 72, soc: 65, spread: 14, weakIdx: 12, pwr: { isCharging: false, isRegen: false } },
    vehicleYear: 2012,
    obdConnected: true
  }, { allowOnline: false });
  assert.equal(liveCheck.tool, 'Situational Check-In');
  assert.ok(liveCheck.headline.includes('65% SOC'), `Expected live SOC status check-in, got: ${liveCheck.headline}`);

  // 4) Unrelated single-word or different-part queries must also NOT match the window card
  assert.deepEqual(retrieveLearnedFacts('Why does my brake stop working?', 'ze0_24'), []);

  // 5) Genuine re-ask of the window topic STILL recalls the learned card offline!
  const windowRecall = await askLeafMindSmart('Why did my Nissan Leaf window stop working?', { snap: null, vehicleYear: 2012, obdConnected: false }, {
    allowOnline: false
  });
  assert.ok(windowRecall.headline.includes('window is usually caused by'), `Expected offline recall for genuine window question, got: ${windowRecall.headline}`);
  assert.equal(windowRecall.isSavedLearnedAnswer, true);

  assert.equal(getGapLearnerStats().userFactsCount, 1, 'Only the legitimate window fact should remain saved');
  clearGapLearnerMemoryForTest();
});

test('SpaceX internal optimizations preserve exact bit/byte/math parity across codecs, decoders, MLP & audit cache', () => {
  // 1) BLE hex LUT codecs
  const srcBytes = new Uint8Array([0x00, 0x0a, 0x7f, 0x9b, 0xff]);
  assert.equal(bytesToBleHexString(srcBytes), '00 0a 7f 9b ff');
  const dv = bleHexStringToDataView('79B 10 61 01 ff-a0');
  assert.deepEqual(Array.from(new Uint8Array(dv.buffer)), [0x79, 0xb1, 0x06, 0x10, 0x1f, 0xfa]);
  assert.deepEqual(parseHexBytes('7BB102101AABB', 3), [0x10, 0x21, 0x01, 0xaa, 0xbb]);
  assert.deepEqual(parseHexBytes('18DA10F10322F190', 8), [0x03, 0x22, 0xf1, 0x90]);

  // 2) ISO-TP parser + shunt decoder + snapshot builder parity
  const isotp = parseIsotp(['7BB100C610612345678', '7BB219ABCDE000000'], '7BB');
  assert.equal(isotp.length, 12);
  assert.equal(isotp[0], 0x61);
  assert.equal(isotp[1], 0x06);
  assert.equal(isotp[2], 0x12);
  assert.equal(isotp[6], 0x9a);

  const mockGroup06 = [0x61, 0x06, 0x01, 0x02, 0x04, 0x08, 0, 0, 0, 0, 0, 0, 0, 0];
  const shunts = decodeShunts(mockGroup06);
  assert.ok(shunts instanceof Set);
  assert.equal(shunts.size, 4);

  const cellPayload = [0x61, 0x02];
  for (let i = 0; i < 96; i++) {
    const mv = 3900 + (i % 15);
    cellPayload.push((mv >> 8) & 0xff, mv & 0xff);
  }
  const cells = decodeCells(cellPayload);
  assert.equal(cells.length, 96);
  assert.equal(cells[0], 3900);
  assert.equal(cells[14], 3914);

  // 3) Zero-alloc forwardPhysicsMlp consistency across repeated trained calls
  const w = createPhysicsMlpWeights();
  const f14 = buildMlpFeatures14({ speedMph: 55, gradePct: 2, tempF: 72, hvacKw: 0.8, socPct: 68 });
  trainPhysicsMlpHuber(w, { speedMph: 55, gradePct: 2, tempF: 72, hvacKw: 0.8 }, 310, { features14: f14, miles: 10, kwh: 3.1 });
  const r1 = forwardPhysicsMlp(w, f14);
  const r2 = forwardPhysicsMlp(w, f14);
  assert.equal(r1, r2);
  assert.ok(r1 >= -0.35 && r1 <= 0.35);

  // 4) Snapshot audit WeakMap cache + precomputedAudit getVerdict parity
  resetVehicleSession();
  const snap = buildSnapshot({
    spec: PACK_SPECS.ze0_24, packLabel: 'ZE0 24 kWh',
    volts: 375.2, amps: 18.4, soc: 68, soh: 86, ah: 62.5, hx: 82,
    odoKm: 95000, quickCharges: 14, l12Charges: 420
  }, cells, [22, 23, 21], 2.5);
  const a1 = runIntegrityAudit(snap);
  const a2 = runIntegrityAudit(snap);
  assert.equal(a1, a2, 'Identical snapshot and vehicle stats should return memoized audit object');
  assert.deepEqual(getVerdict(snap, a1), getVerdict(snap));
  resetVehicleSession();
});

