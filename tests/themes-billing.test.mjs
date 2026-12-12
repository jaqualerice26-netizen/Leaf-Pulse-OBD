import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  COLOR_THEMES,
  HOLIDAY_PACKS,
  PREVIEW_DURATION_MS,
  getThemeCatalogList,
  getHolidayPackList,
  detectCalendarHolidayPack,
  defaultThemePrefs,
  resolveActiveAppearance,
  applyAppearanceToDom
} from '../js/themes.js';

import {
  PRO_PLANS,
  PRO_FEATURES,
  MARKET_EXCLUSIVES,
  OFFLINE_SUB_GRACE_MS,
  isValidSyncEmail,
  evaluateEntitlementRecord
} from '../js/pro-billing.js';

import {
  createStageFxController,
  setStageHolidayAmbience,
  stepStageFx,
  drawStageParticlesFrame,
  SEASONAL_WALLPAPER_SLOTS,
  createSeasonalWallpaperEngine,
  stepSeasonalWallpaper,
  drawSeasonalWallpaperFrame
} from '../js/stage-fx.js';

import {
  sanitizeAppUserId,
  buildRevenueCatWebBillingUrl,
  maskEmail,
  deriveCrossPlatformUserId,
  signEntitlementPayload,
  verifySignedEntitlementToken,
  verifyRevenueCatWebhookAuth,
  buildEntitlementFromState,
  applyRevenueCatWebhookEvent,
  checkBillingRateLimit,
  clearBillingRateLimitsForTest,
  clearBillingStoreForTest,
  getBillingLedgerSizeForTest
} from '../server-billing.js';

test('Color Themes & Holiday Packs catalog integrity', () => {
  const themes = getThemeCatalogList();
  const holidays = getHolidayPackList();
  assert.equal(themes.length, 6);
  assert.equal(holidays.length, 5);
  assert.equal(COLOR_THEMES.obsidian_pulse.tier, 'free');

  const proThemes = themes.filter((t) => t.tier === 'pro');
  assert.equal(proThemes.length, 5);
  const root = process.cwd();
  const swText = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const t of themes) {
    assert.ok(t.accent.startsWith('#'));
    assert.match(t.accentRgb, /^\d+,\s*\d+,\s*\d+$/);
    assert.equal(t.swatches.length, 3);
    assert.ok(t.materialLabel && t.materialLabel.length > 4, `Missing materialLabel on ${t.id}`);
    assert.ok(t.textureUrl && t.textureUrl.endsWith('.webp'), `Missing WebP textureUrl on ${t.id}`);
    const diskPath = path.join(root, t.textureUrl.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing 4K texture file on disk: ${diskPath}`);
    assert.ok(swText.includes(t.textureUrl), `sw.js must precache ${t.textureUrl}`);
  }
  for (const h of holidays) {
    assert.equal(h.tier, 'pro');
    assert.ok(h.particlePreset && h.particlePreset !== 'none');
    assert.ok(h.finishLabel && h.finishLabel.length > 4);
    assert.ok(h.textureUrl && h.textureUrl.endsWith('.webp'), `Missing seasonal WebP textureUrl on ${h.id}`);
    const hDiskPath = path.join(root, h.textureUrl.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(hDiskPath), `Missing 4K seasonal texture file on disk: ${hDiskPath}`);
    assert.ok(swText.includes(h.textureUrl), `sw.js must precache ${h.textureUrl}`);
  }
  for (const f of Object.values(PRO_FEATURES)) {
    assert.ok(f.dealerAnchor && f.dealerAnchor.length > 10, `Missing dealerAnchor on ${f.key}`);
  }
  assert.equal(MARKET_EXCLUSIVES.length, 12);
});

test('Calendar holiday detector accurately resolves all 5 seasonal windows including Lunar New Year', () => {
  // Winter Frost: Dec 15 – Jan 2
  assert.equal(detectCalendarHolidayPack(new Date(2026, 11, 24))?.id, 'winter_frost');
  assert.equal(detectCalendarHolidayPack(new Date(2027, 0, 2))?.id, 'winter_frost');
  assert.equal(detectCalendarHolidayPack(new Date(2027, 0, 3)), null);

  // Lunar Spark: 2026 LNY is Feb 17 (±5 days)
  assert.equal(detectCalendarHolidayPack(new Date(2026, 1, 17))?.id, 'lunar_spark');
  assert.equal(detectCalendarHolidayPack(new Date(2026, 1, 12))?.id, 'lunar_spark');
  assert.equal(detectCalendarHolidayPack(new Date(2026, 1, 22))?.id, 'lunar_spark');
  assert.equal(detectCalendarHolidayPack(new Date(2026, 1, 24)), null);

  // Spring Sakura: Mar 20 – Apr 15
  assert.equal(detectCalendarHolidayPack(new Date(2026, 2, 28))?.id, 'spring_sakura');
  assert.equal(detectCalendarHolidayPack(new Date(2026, 3, 15))?.id, 'spring_sakura');

  // Summer Solstice: Jun 20 – Jul 7
  assert.equal(detectCalendarHolidayPack(new Date(2026, 5, 21))?.id, 'summer_solstice');
  assert.equal(detectCalendarHolidayPack(new Date(2026, 6, 4))?.id, 'summer_solstice');

  // Harvest Ember: Oct 20 – Nov 2
  assert.equal(detectCalendarHolidayPack(new Date(2026, 9, 31))?.id, 'harvest_ember');

  // Non-holiday day
  assert.equal(detectCalendarHolidayPack(new Date(2026, 4, 14)), null);
});

test('resolveActiveAppearance enforces Free vs Pro gates, live 12s previews, and auto-holiday overrides', () => {
  const decDate = new Date(2026, 11, 25, 12, 0, 0);
  const nowMs = decDate.getTime();

  // Free user attempting saved Pro theme falls back cleanly to Obsidian Pulse and does not auto-trigger Pro holiday
  const freeResolved = resolveActiveAppearance({
    prefs: { ...defaultThemePrefs(), activeThemeId: 'nismo_carbon', autoHolidayEnabled: true },
    isPro: false,
    now: decDate
  });
  assert.equal(freeResolved.theme.id, 'obsidian_pulse');
  assert.equal(freeResolved.holiday, null);
  assert.equal(freeResolved.isPreview, false);
  assert.equal(freeResolved.particlePreset, 'none');

  // Free user tapping Nismo Carbon gets a 12-second live preview
  const freePreview = resolveActiveAppearance({
    prefs: defaultThemePrefs(),
    isPro: false,
    preview: { kind: 'theme', id: 'nismo_carbon', expiresAt: nowMs + PREVIEW_DURATION_MS },
    now: decDate
  });
  assert.equal(freePreview.isPreview, true);
  assert.equal(freePreview.theme.id, 'nismo_carbon');
  assert.equal(freePreview.previewRemainingSec, 12);
  assert.equal(freePreview.cssVars['--theme-accent'], COLOR_THEMES.nismo_carbon.accent);

  // Expired preview reverts automatically back to Obsidian Pulse
  const expiredPreview = resolveActiveAppearance({
    prefs: defaultThemePrefs(),
    isPro: false,
    preview: { kind: 'theme', id: 'nismo_carbon', expiresAt: nowMs - 100 },
    now: decDate
  });
  assert.equal(expiredPreview.isPreview, false);
  assert.equal(expiredPreview.theme.id, 'obsidian_pulse');

  // Pro user on Dec 25 automatically activates Winter Frost + frost motes unless overridden or toggled off
  const proAutoHoliday = resolveActiveAppearance({
    prefs: { ...defaultThemePrefs(), activeThemeId: 'midnight_cobalt', autoHolidayEnabled: true },
    isPro: true,
    now: decDate
  });
  assert.equal(proAutoHoliday.theme.id, 'midnight_cobalt');
  assert.equal(proAutoHoliday.holiday?.id, 'winter_frost');
  assert.equal(proAutoHoliday.holidaySource, 'calendar');
  assert.equal(proAutoHoliday.particlePreset, 'frost');

  // Pro user equipping Harvest Ember year-round overrides calendar holiday
  const proManualOverride = resolveActiveAppearance({
    prefs: { ...defaultThemePrefs(), activeThemeId: 'nismo_carbon', holidayOverrideId: 'harvest_ember' },
    isPro: true,
    now: decDate
  });
  assert.equal(proManualOverride.holiday?.id, 'harvest_ember');
  assert.equal(proManualOverride.holidaySource, 'manual');
  assert.equal(proManualOverride.particlePreset, 'harvest');

  // applyAppearanceToDom writes CSS tokens, body data attributes, and <meta name="theme-color">
  const vars = new Map();
  let metaThemeColor = '#04060a';
  const mockDoc = {
    documentElement: {
      style: {
        getPropertyValue: (k) => vars.get(k) || '',
        setProperty: (k, v) => vars.set(k, v)
      }
    },
    body: { dataset: {} },
    querySelector: (sel) => sel === 'meta[name="theme-color"]'
      ? { getAttribute: () => metaThemeColor, setAttribute: (_k, v) => { metaThemeColor = v; } }
      : null
  };
  applyAppearanceToDom(proManualOverride, mockDoc);
  assert.equal(vars.get('--theme-accent'), HOLIDAY_PACKS.harvest_ember.accent);
  assert.equal(vars.get('--theme-texture'), `url("${HOLIDAY_PACKS.harvest_ember.textureUrl}")`);
  assert.equal(mockDoc.body.dataset.theme, 'nismo_carbon');
  assert.equal(mockDoc.body.dataset.holiday, 'harvest_ember');
  assert.equal(metaThemeColor, COLOR_THEMES.nismo_carbon.bg);
});

test('Stage FX holiday ambience renders all 5 seasonal shapes and honors prefers-reduced-motion', () => {
  const fx = createStageFxController();
  let strokes = 0;
  let fills = 0;
  let ellipses = 0;
  const mockCtx = {
    save() {}, restore() {}, scale() {}, clearRect() {}, beginPath() {},
    moveTo() {}, lineTo() {}, arc() {}, closePath() {},
    ellipse() { ellipses++; },
    stroke() { strokes++; },
    fill() { fills++; }
  };
  const mockCanvas = {
    offsetParent: {},
    clientWidth: 360,
    clientHeight: 160,
    width: 0,
    height: 0,
    getContext: () => mockCtx
  };

  for (const preset of ['frost', 'embers', 'petals', 'harvest', 'solar']) {
    strokes = 0; fills = 0; ellipses = 0;
    setStageHolidayAmbience(fx, {
      preset,
      particleColor: '#e0f2fe',
      themeIdleColor: '#38bdf8',
      reducedMotion: false
    });
    assert.equal(fx.holidayPreset, preset);
    drawStageParticlesFrame(fx, mockCanvas, 0.05);
    if (preset === 'frost' || preset === 'solar') {
      assert.equal(strokes, 1, `${preset} should stroke crystalline/flare geometry`);
    } else if (preset === 'embers') {
      assert.equal(strokes, 1);
      assert.equal(fills, 2);
    } else if (preset === 'petals') {
      assert.ok(ellipses >= 14, 'petals should render tumbling cherry blossom ellipses');
      assert.equal(fills, 2);
    } else {
      assert.equal(fills, 2);
    }
  }

  assert.equal(fx.ambientMotes.length, 14);
  stepStageFx(fx, { speedKph: 48, gradePct: 4, dtSec: 0.25 });
  assert.ok(fx.wheelAngleRad > 0);

  // Reduced motion disables holiday motes immediately (zero extra strokes/fills beyond core flow)
  strokes = 0; fills = 0;
  setStageHolidayAmbience(fx, {
    preset: 'frost',
    particleColor: '#e0f2fe',
    themeIdleColor: '#38bdf8',
    reducedMotion: true
  });
  assert.equal(fx.reducedMotion, true);
  assert.equal(fx.holidayPreset, 'none');
  drawStageParticlesFrame(fx, mockCanvas, 0.05);
  assert.equal(strokes, 0);
  assert.equal(fills, 1);
});

test('Lightweight full-screen seasonal live wallpaper uses fixed Float32Array memory and honors reduced-motion', () => {
  const wp = createSeasonalWallpaperEngine();
  assert.equal(wp.slots, SEASONAL_WALLPAPER_SLOTS);
  assert.equal(wp.slots, 18);
  assert.ok(wp.buf instanceof Float32Array);
  assert.equal(wp.buf.byteLength, 18 * 8 * 4);

  let strokes = 0;
  let fills = 0;
  let quads = 0;
  const mockCtx = {
    save() {}, restore() {}, scale() {}, clearRect() {}, beginPath() {},
    moveTo() {}, lineTo() {}, arc() {}, closePath() {}, ellipse() {},
    quadraticCurveTo() { quads++; },
    stroke() { strokes++; },
    fill() { fills++; }
  };
  const mockCanvas = {
    clientWidth: 390,
    clientHeight: 844,
    width: 0,
    height: 0,
    getContext: () => mockCtx
  };

  for (const preset of ['frost', 'harvest', 'petals', 'embers', 'solar']) {
    strokes = 0; fills = 0; quads = 0;
    wp.preset = preset;
    wp.reducedMotion = false;
    wp.pausedHidden = false;
    const drew = drawSeasonalWallpaperFrame(wp, mockCanvas, 0.042);
    assert.equal(drew, true);
    assert.ok(strokes + fills > 0, `${preset} wallpaper must draw lightweight vector geometry`);
    if (preset === 'solar') {
      assert.ok(quads >= 24, 'solar summer greenery must render subtle swaying edge fronds');
    }
  }

  // Zero draws when reducedMotion is enabled or preset is none
  strokes = 0; fills = 0;
  wp.preset = 'frost';
  wp.reducedMotion = true;
  assert.equal(drawSeasonalWallpaperFrame(wp, mockCanvas, 0.042), false);
  assert.equal(strokes, 0);
  assert.equal(fills, 0);

  wp.reducedMotion = false;
  wp.preset = 'none';
  stepSeasonalWallpaper(wp, 0.042);
  assert.equal(drawSeasonalWallpaperFrame(wp, mockCanvas, 0.042), false);
});

test('Server HMAC signing, tamper rejection, 14-day offline garage grace, and RevenueCat webhook auth', () => {
  clearBillingStoreForTest();
  const secret = 'unit-test-hmac-secret-key-32-bytes-minimum';
  const nowMs = 1_765_000_000_000;
  const uid = 'lp_anon_1234567890abcdef';

  const signed = signEntitlementPayload({
    v: 1,
    appUserId: uid,
    entitlement: 'pro',
    isPro: true,
    isTrial: true,
    planType: 'annual',
    issuedAt: nowMs,
    expiresAt: nowMs + 7 * 86400000,
    offlineGraceUntil: nowMs + 7 * 86400000 + OFFLINE_SUB_GRACE_MS,
    linkedEmailMask: 'd***@leafpulse.app',
    source: 'revenuecat'
  }, secret);

  assert.equal(verifySignedEntitlementToken(signed, secret), true);

  // Tampering with planType or expiresAt invalidates HMAC signature
  const tampered = {
    payload: { ...signed.payload, planType: 'lifetime', expiresAt: null },
    signature: signed.signature
  };
  assert.equal(verifySignedEntitlementToken(tampered, secret), false);

  // Client offline evaluation: active during 7d trial, active during 14d offline grace, expired after grace
  const activeEval = evaluateEntitlementRecord(signed, nowMs + 2 * 86400000);
  assert.equal(activeEval.isPro, true);
  assert.equal(activeEval.inOfflineGrace, false);

  const graceEval = evaluateEntitlementRecord(signed, nowMs + 10 * 86400000);
  assert.equal(graceEval.isPro, true);
  assert.equal(graceEval.inOfflineGrace, true);
  assert.match(graceEval.statusLabel, /Offline Grace/);

  const expiredEval = evaluateEntitlementRecord(signed, nowMs + 25 * 86400000);
  assert.equal(expiredEval.isPro, false);

  // Lifetime unlock never expires offline
  const lifetimeToken = buildEntitlementFromState(uid, {
    isPro: true,
    planType: 'lifetime',
    source: 'revenuecat'
  }, nowMs);
  const lifetimeEval = evaluateEntitlementRecord(lifetimeToken, nowMs + 3650 * 86400000);
  assert.equal(lifetimeEval.isPro, true);
  assert.equal(lifetimeEval.planType, 'lifetime');

  // Webhook constant-time auth checks
  assert.equal(verifyRevenueCatWebhookAuth('Bearer any', '').status, 503);
  assert.equal(verifyRevenueCatWebhookAuth('', 'whsec_test_123').status, 401);
  assert.equal(verifyRevenueCatWebhookAuth('Bearer wrong', 'whsec_test_123').status, 401);
  assert.equal(verifyRevenueCatWebhookAuth('Bearer whsec_test_123', 'whsec_test_123').ok, true);

  // Webhook event lifecycle + deterministic email sync ID
  assert.equal(isValidSyncEmail('driver@leafpulse.app'), true);
  assert.equal(isValidSyncEmail('bad-email'), false);
  const derivedId = deriveCrossPlatformUserId('Driver@LeafPulse.app ');
  assert.ok(sanitizeAppUserId(derivedId));
  assert.equal(derivedId, deriveCrossPlatformUserId('driver@leafpulse.app'));
  assert.equal(maskEmail('driver@leafpulse.app'), 'dr***@leafpulse.app');

  // Hosted RevenueCat Web Billing link strict validator (blocks open redirects & non-HTTPS schemes)
  const validHosted = buildRevenueCatWebBillingUrl('https://pay.rev.cat/leafpulse', {
    appUserId: derivedId,
    planId: 'annual'
  });
  assert.ok(validHosted && validHosted.startsWith('https://pay.rev.cat/leafpulse?'));
  assert.ok(validHosted.includes(`app_user_id=${derivedId}`));
  assert.ok(validHosted.includes('plan=annual'));
  assert.equal(buildRevenueCatWebBillingUrl('http://pay.rev.cat/leafpulse', { appUserId: derivedId }), null);
  assert.equal(buildRevenueCatWebBillingUrl('https://evil.example.com/pay', { appUserId: derivedId }), null);
  assert.equal(buildRevenueCatWebBillingUrl('javascript:alert(1)', { appUserId: derivedId }), null);

  const aliasId = 'lp_anon_alias9876543210';
  const purchaseEvt = applyRevenueCatWebhookEvent({
    type: 'INITIAL_PURCHASE',
    app_user_id: derivedId,
    original_app_user_id: aliasId,
    aliases: [derivedId, aliasId],
    product_id: 'leafpulse_pro_annual',
    period_type: 'TRIAL',
    expiration_at_ms: nowMs + 7 * 86400000
  }, nowMs);
  assert.equal(purchaseEvt.ok, true);
  assert.equal(purchaseEvt.isPro, true);
  assert.ok(getBillingLedgerSizeForTest() >= 2);

  const expEvt = applyRevenueCatWebhookEvent({
    type: 'EXPIRATION',
    app_user_id: derivedId,
    original_app_user_id: aliasId,
    product_id: 'leafpulse_pro_annual',
    expiration_at_ms: nowMs + 7 * 86400000
  }, nowMs + 8 * 86400000);
  assert.equal(expEvt.isPro, false);
});

test('Pricing tiers, Pro feature catalog, and DOM/SW parity invariants', () => {
  assert.equal(PRO_PLANS.monthly.priceLabel, '$2.99');
  assert.equal(PRO_PLANS.annual.priceLabel, '$17.99');
  assert.equal(PRO_PLANS.lifetime.priceLabel, '$34.99');
  assert.equal(Object.keys(PRO_FEATURES).length, 18);

  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js', 'ui.js'), 'utf8');

  for (const id of [
    'seasonalAmbientCanvas',
    'themeStudioBtn',
    'themePreviewBanner',
    'themeStudioModal',
    'proUpgradeModal',
    'proExclusivesToggle',
    'proExclusivesDrawer',
    'themeCatalogGrid',
    'holidayCatalogList',
    'proPlanGrid'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
  const billingSrv = fs.readFileSync(path.join(root, 'server-billing.js'), 'utf8');
  const envEx = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.ok(!billingSrv.includes('STRIPE_SECRET_KEY'), 'server-billing.js should have zero raw Stripe plumbing');
  assert.ok(!envEx.includes('STRIPE_SECRET_KEY'), '.env.example should have zero raw Stripe secrets');

  assert.ok(sw.includes('./js/themes.js'), 'sw.js must precache ./js/themes.js');
  assert.ok(sw.includes('./js/pro-billing.js'), 'sw.js must precache ./js/pro-billing.js');
  assert.ok(ui.includes('toggleProExclusives'), 'js/ui.js must export toggleProExclusives');
  assert.ok(!ui.includes('window.open(') && !ui.includes('window.alert('), 'No window.open/alert in js/ui.js');
  assert.ok(ui.includes("replace(/'/g, '&#39;')"), 'escHtml must encode single quotes for inline attribute safety');
  assert.ok(html.includes('<meta name="description"'), 'index.html must include description meta tag synced with metadata.json');
  assert.ok(html.includes('property="og:title"'), 'index.html must include og:title meta tag');
});

test('Billing per-IP sliding-window rate limiter enforces burst threshold and resets after window', () => {
  clearBillingRateLimitsForTest();
  const baseMs = 1_765_000_000_000;
  for (let i = 0; i < 3; i++) {
    const r = checkBillingRateLimit('203.0.113.42', baseMs + i * 100, 3, 10_000);
    assert.equal(r.allowed, true);
  }
  const blocked = checkBillingRateLimit('203.0.113.42', baseMs + 500, 3, 10_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  // Separate client IP remains unaffected
  assert.equal(checkBillingRateLimit('198.51.100.7', baseMs + 500, 3, 10_000).allowed, true);

  // Original IP recovers once the sliding window expires
  assert.equal(checkBillingRateLimit('203.0.113.42', baseMs + 10_500, 3, 10_000).allowed, true);
});

test('Android Google Play release readiness invariants (API 35, manifest, battery policy, privacy, workflow)', () => {
  const root = process.cwd();
  const varsGradle = fs.readFileSync(path.join(root, 'android', 'variables.gradle'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const netSec = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml'), 'utf8');
  const transportJava = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'leafpulse', 'obd', 'LeafNativeTransportPlugin.java'), 'utf8');
  const releaseYml = fs.readFileSync(path.join(root, '.github', 'workflows', 'android-release.yml'), 'utf8');
  const privacyHtml = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
  const billingClient = fs.readFileSync(path.join(root, 'js', 'pro-billing.js'), 'utf8');

  assert.match(varsGradle, /compileSdkVersion\s*=\s*35/, 'compileSdkVersion must target API 35');
  assert.match(varsGradle, /targetSdkVersion\s*=\s*35/, 'targetSdkVersion must target API 35 for Google Play');
  assert.ok(manifest.includes('android:allowBackup="false"'), 'AndroidManifest should disable unguarded allowBackup');
  assert.ok(manifest.includes('android:networkSecurityConfig="@xml/network_security_config"'), 'AndroidManifest must attach networkSecurityConfig');
  assert.ok(manifest.includes('android.speech.action.RECOGNIZE_SPEECH'), 'AndroidManifest must declare <queries> for Android 11+ Voice Co-Pilot');
  assert.ok(netSec.includes('cleartextTrafficPermitted="false"'), 'network_security_config must enforce HTTPS-only for remote endpoints');
  assert.ok(!transportJava.includes('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'), 'Must use Play-compliant ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
  assert.ok(releaseYml.includes('npx cap sync android'), 'android-release.yml must run npx cap sync android');
  assert.ok(privacyHtml.includes('com.leafpulse.obd') && privacyHtml.includes('Data Retention'), 'privacy.html must cover package ID and data deletion');
  assert.ok(billingClient.includes('isNativeAndroid'), 'pro-billing.js must block external web checkout redirects on native Android Play builds');
});

test('Google Android 15, Jetpack, CompanionDeviceManager, Chrome PWA & Gemini 4 protocol invariants', () => {
  const root = process.cwd();
  const appGradle = fs.readFileSync(path.join(root, 'android', 'app', 'build.gradle'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const mainAct = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'leafpulse', 'obd', 'MainActivity.java'), 'utf8');
  const transportJava = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'leafpulse', 'obd', 'LeafNativeTransportPlugin.java'), 'utf8');
  const shortcutsXml = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'shortcuts.xml'), 'utf8');
  const extractRules = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml'), 'utf8');
  const pwaManifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const uiJs = fs.readFileSync(path.join(root, 'js', 'ui.js'), 'utf8');
  const bleJs = fs.readFileSync(path.join(root, 'js', 'ble-transport.js'), 'utf8');

  assert.ok(appGradle.includes('useLegacyPackaging = false'), 'build.gradle must enable 16 KB page-size alignment packaging');
  assert.ok(appGradle.includes('enableSplit = true'), 'build.gradle must enable Google Play App Bundle dynamic splits');
  assert.ok(manifest.includes('android:enableOnBackInvokedCallback="true"'), 'AndroidManifest must opt into Android 14/15 Predictive Back');
  assert.ok(manifest.includes('android:dataExtractionRules="@xml/data_extraction_rules"'), 'AndroidManifest must declare Android 12+ data extraction rules');
  assert.ok(manifest.includes('android.app.shortcuts'), 'AndroidManifest must register native App Shortcuts metadata');
  assert.ok(manifest.includes('android.software.companion_device_setup'), 'AndroidManifest must declare optional CompanionDeviceManager feature');
  assert.ok(extractRules.includes('<cloud-backup>') && extractRules.includes('<device-transfer>'), 'data_extraction_rules.xml must cover both cloud-backup and device-transfer');
  assert.ok(shortcutsXml.includes('shortcutId="connect"') && shortcutsXml.includes('shortcutId="copilot"'), 'shortcuts.xml must define Connect and Ask LeafMind shortcuts');
  assert.ok(mainAct.includes('SplashScreen.installSplashScreen(this)'), 'MainActivity must invoke Jetpack Core SplashScreen API');
  assert.ok(mainAct.includes('LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS'), 'MainActivity must use Android 15 ALWAYS cutout mode on API 30+');
  assert.ok(mainAct.includes('RENDERER_PRIORITY_IMPORTANT'), 'MainActivity must protect live OBD WebView renderer priority');
  assert.ok(mainAct.includes('OnBackPressedCallback') && mainAct.includes('__lpHandleNativeBack'), 'MainActivity must bridge Jetpack OnBackPressedDispatcher to JS');
  assert.ok(transportJava.includes('CompanionDeviceManager') && transportJava.includes('associateObdCompanion'), 'LeafNativeTransportPlugin must expose CompanionDeviceManager pairing');
  assert.ok(Array.isArray(pwaManifest.shortcuts) && pwaManifest.shortcuts.length >= 4, 'manifest.json must declare 4 Chrome PWA shortcuts');
  assert.ok(pwaManifest.launch_handler?.client_mode?.includes('navigate-existing'), 'manifest.json must configure Chrome launch_handler');
  assert.ok(serverJs.includes("'privacy.html'") && serverJs.includes('X-Content-Type-Options'), 'server.js must serve privacy.html and set iframe-safe security headers');
  assert.ok(serverJs.includes('googleSearchGrounding'), 'server.js verify-status must report Gemini 4 Google Search grounding capability');
  assert.ok(uiJs.includes('window.__lpHandleNativeBack') && uiJs.includes('window.__lpHandleShortcut'), 'js/ui.js must wire native back and App Shortcut routers');
  assert.ok(bleJs.includes('visibilitychange') && bleJs.includes('wakeLockWanted'), 'js/ble-transport.js must auto-reacquire Screen Wake Lock on visibilitychange');
});

test('Modular UI controllers, JSDoc type contracts, runtime schema guards, and release preflight invariants', async () => {
  const {
    validateTelemetrySnapshot,
    validateBillingEntitlement,
    isValidShortcutAction
  } = await import('../js/types.js');

  // 1. Runtime Telemetry Snapshot validator
  const goodSnap = validateTelemetrySnapshot({
    soc: 78.4,
    soh: 88.2,
    hx: 84.1,
    ahr: 56.8,
    packV: 389.2,
    packA: 12.4,
    packKw: 4.8,
    speedKph: 42,
    auxV: 13.8,
    cells: [4012, 4015, 4010]
  });
  assert.equal(goodSnap.ok, true, `Expected valid snapshot: ${goodSnap.errors.join('; ')}`);

  const badSnap = validateTelemetrySnapshot({
    soc: 145,
    soh: NaN,
    packV: 50,
    cells: [4000, 9999]
  });
  assert.equal(badSnap.ok, false);
  assert.ok(badSnap.errors.length >= 3);

  // 2. Runtime Billing Entitlement validator
  const goodEnt = validateBillingEntitlement({
    isPro: true,
    isTrial: false,
    planType: 'annual',
    inOfflineGrace: false,
    expiresAt: Date.now() + 86400000,
    statusLabel: 'LeafPulse Pro · Annual'
  });
  assert.equal(goodEnt.ok, true);

  const badEnt = validateBillingEntitlement({
    isPro: 'yes',
    isTrial: false,
    planType: 'hacked_plan',
    inOfflineGrace: false,
    expiresAt: Infinity,
    statusLabel: ''
  });
  assert.equal(badEnt.ok, false);
  assert.ok(badEnt.errors.length >= 3);

  // 3. Shortcut action guard
  assert.equal(isValidShortcutAction('connect'), true);
  assert.equal(isValidShortcutAction('copilot'), true);
  assert.equal(isValidShortcutAction('javascript:evil'), false);

  // 4. Modular UI architecture & static type config checks
  const root = process.cwd();
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const uiLines = fs.readFileSync(path.join(root, 'js', 'ui.js'), 'utf8').split('\n').length;
  assert.ok(uiLines < 6000, `Expected js/ui.js to be modularized below 6000 lines, got ${uiLines}`);

  for (const mod of ['types.js', 'ui-vc-studio.js', 'ui-themes-pro.js', 'ui-service-tpms.js', 'ui-trip.js']) {
    assert.ok(fs.existsSync(path.join(root, 'js', mod)), `Missing modular file js/${mod}`);
    assert.ok(sw.includes(`./js/${mod}`), `sw.js must precache ./js/${mod}`);
  }

  const jsconfig = JSON.parse(fs.readFileSync(path.join(root, 'jsconfig.json'), 'utf8'));
  assert.equal(jsconfig.compilerOptions?.checkJs, true, 'jsconfig.json must enable checkJs');

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts?.preflight, 'node scripts/preflight-release.mjs');
  assert.ok(fs.existsSync(path.join(root, 'scripts', 'preflight-release.mjs')));
});


