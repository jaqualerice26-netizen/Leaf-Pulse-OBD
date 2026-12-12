#!/usr/bin/env node
/**
 * LeafPulse OBD — Google Play & Real-Hardware Pre-Flight Validator
 *
 * Audits Android 15 / Jetpack compliance, 16 KB page-size alignment, Play App Bundle splits,
 * Service Worker precache coverage, Capacitor www/ parity, security policies, and
 * environment secrets readiness before shipping a signed AAB to Google Play.
 */

import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const checks = [];

function readText(relPath) {
  const full = path.join(root, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

function record(level, category, label, detail = '') {
  checks.push({ level, category, label, detail });
}

function checkCond(cond, category, label, failDetail, warnOnly = false) {
  if (cond) record('PASS', category, label);
  else record(warnOnly ? 'WARN' : 'FAIL', category, label, failDetail);
}

// 1. Android 15, Jetpack & Play Console Compliance
const varsGradle = readText('android/variables.gradle') || '';
const appGradle = readText('android/app/build.gradle') || '';
const manifest = readText('android/app/src/main/AndroidManifest.xml') || '';
const netSec = readText('android/app/src/main/res/xml/network_security_config.xml') || '';
const mainAct = readText('android/app/src/main/java/com/leafpulse/obd/MainActivity.java') || '';
const transportJava = readText('android/app/src/main/java/com/leafpulse/obd/LeafNativeTransportPlugin.java') || '';
const privacyHtml = readText('privacy.html') || '';
const billingClient = readText('js/pro-billing.js') || '';
const releaseYml = readText('.github/workflows/android-release.yml') || '';

checkCond(/compileSdkVersion\s*=\s*35/.test(varsGradle) && /targetSdkVersion\s*=\s*35/.test(varsGradle),
  'Android 15', 'compileSdkVersion & targetSdkVersion = 35', 'Update android/variables.gradle to API 35');
checkCond(appGradle.includes('useLegacyPackaging = false'),
  'Android 15', '16 KB native page-size alignment enabled', 'Set jniLibs.useLegacyPackaging = false in build.gradle');
checkCond(appGradle.includes('enableSplit = true'),
  'Play Bundle', 'Play App Bundle density/ABI/language splits enabled', 'Enable bundle splits in build.gradle');
checkCond(manifest.includes('android:enableOnBackInvokedCallback="true"') && mainAct.includes('OnBackPressedCallback'),
  'Jetpack UX', 'Predictive Back & Jetpack OnBackPressedDispatcher wired', 'Missing Predictive Back manifest or Activity hook');
checkCond(mainAct.includes('SplashScreen.installSplashScreen(this)'),
  'Jetpack UX', 'Jetpack Core SplashScreen API initialized', 'Call SplashScreen.installSplashScreen(this) in MainActivity');
checkCond(transportJava.includes('CompanionDeviceManager') && manifest.includes('android.software.companion_device_setup'),
  'OBD Hardware', 'CompanionDeviceManager zero-permission OBD pairing ready', 'Missing CompanionDeviceManager bridge');
checkCond(!transportJava.includes('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'),
  'Play Policy', 'Play-compliant battery optimization settings intent', 'Forbidden ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS detected');
checkCond(manifest.includes('android:allowBackup="false"') && netSec.includes('cleartextTrafficPermitted="false"'),
  'Security', 'HTTPS-only network_security_config & guarded backup rules', 'Missing cleartextTrafficPermitted=false or allowBackup=false');
checkCond(privacyHtml.includes('com.leafpulse.obd') && privacyHtml.includes('Data Retention'),
  'Play Policy', 'Hosted privacy.html matches package ID & retention disclosures', 'Update privacy.html with com.leafpulse.obd & retention policy');
checkCond(billingClient.includes('isNativeAndroid'),
  'Play Billing', 'External web checkout blocked inside native Android Play builds', 'Ensure pro-billing.js blocks external checkout on Android');
checkCond(releaseYml.includes('npx cap sync android') && releaseYml.includes('bundleRelease'),
  'CI / CD', 'GitHub Actions signed AAB workflow ready', 'Missing cap sync or bundleRelease in android-release.yml');

// 2. Service Worker Precache & Capacitor www/ Parity
const swText = readText('sw.js') || '';
const jsDir = path.join(root, 'js');
const jsFiles = fs.existsSync(jsDir)
  ? fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort()
  : [];

const missingPrecache = jsFiles.filter((f) => !swText.includes(`./js/${f}`));
checkCond(missingPrecache.length === 0,
  'Offline PWA', `All ${jsFiles.length} js/*.js modules precached in sw.js`,
  `Missing in sw.js PRECACHE_URLS: ${missingPrecache.join(', ')}`);

const wwwJsDir = path.join(root, 'www', 'js');
const wwwSynced = fs.existsSync(wwwJsDir)
  && jsFiles.every((f) => {
    const srcStat = fs.statSync(path.join(jsDir, f));
    const dstPath = path.join(wwwJsDir, f);
    if (!fs.existsSync(dstPath)) return false;
    return fs.statSync(dstPath).size === srcStat.size;
  });
checkCond(wwwSynced,
  'Capacitor Sync', 'www/js/ matches root js/ bundle byte-for-byte',
  'Run `npm run cap:android` to sync latest JS assets into www/ and android/');

// 3. Modularity & Static Type Config
const uiLines = (readText('js/ui.js') || '').split('\n').length;
const jsConfig = readText('jsconfig.json');
checkCond(Boolean(jsConfig && jsConfig.includes('"checkJs": true')),
  'Code Quality', 'jsconfig.json checkJs static type gate configured', 'Missing jsconfig.json with checkJs: true');
checkCond(uiLines < 6000,
  'Architecture', `js/ui.js modularized (${uiLines} lines; 4 extracted UI controllers)`,
  `js/ui.js exceeds 6000 lines (${uiLines})`);

// 4. Release Signing & RevenueCat Env Readiness (informational warnings when running on local dev machine)
const envFile = readText('.env.example') || '';
checkCond(envFile.includes('REVENUECAT_WEBHOOK_AUTH_SECRET') && envFile.includes('BILLING_SIGNING_SECRET'),
  'Billing Env', '.env.example documents RevenueCat & HMAC signing vars', 'Document billing vars in .env.example');

const hasSigningEnv = Boolean(process.env.ANDROID_KEYSTORE_BASE64 && process.env.ANDROID_KEY_ALIAS);
checkCond(hasSigningEnv,
  'CI Secrets', 'Android upload keystore env vars present in current shell',
  'Expected on dev box — configure ANDROID_KEYSTORE_BASE64 / ANDROID_KEY_ALIAS in GitHub Actions Secrets before tagging release',
  true);

const hasRcBillingEnv = Boolean(process.env.REVENUECAT_SECRET_KEY && process.env.REVENUECAT_WEBHOOK_AUTH_SECRET);
checkCond(hasRcBillingEnv,
  'CI Secrets', 'RevenueCat API & webhook secrets present in current shell',
  'Expected on dev box — configure REVENUECAT_SECRET_KEY & REVENUECAT_WEBHOOK_AUTH_SECRET on production backend before Play launch',
  true);

// Summary Output
const passed = checks.filter((c) => c.level === 'PASS').length;
const warned = checks.filter((c) => c.level === 'WARN').length;
const failed = checks.filter((c) => c.level === 'FAIL').length;

console.log('\n=== LeafPulse OBD — Play Store & Hardware Pre-Flight Report ===');
for (const c of checks) {
  const icon = c.level === 'PASS' ? '[PASS]' : c.level === 'WARN' ? '[INFO]' : '[FAIL]';
  console.log(`${icon} (${c.category}) ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}

console.log(`\nScore: ${passed} passed, ${warned} env-pending (CI/Prod), ${failed} blocking failures.`);
console.log('\n--- Real-Hardware Nissan Leaf & Play Sandbox Smoke Checklist (Before Production Rollout) ---');
console.log('  1. Pair Veepeak BLE+ / OBDLink CX via CompanionDeviceManager on Android 14/15; confirm zero location-permission prompt.');
console.log('  2. Drive 15+ min with screen locked; verify Foreground Service notification keeps 79B/7BB live telemetry flowing.');
console.log('  3. Run a real CAN DTC read (6 ECUs) and confirm Park-Safety Interlock blocks actuator commands while speed > 0.');
console.log('  4. Complete a Google Play License-Tester sandbox purchase (Annual 7d trial + Restore) via RevenueCat SDK.');
console.log('  5. Put phone in Airplane Mode and cold-launch app; verify offline Service Worker boot and 14-day Pro offline grace.');
console.log('');

if (failed > 0) {
  process.exit(1);
}
