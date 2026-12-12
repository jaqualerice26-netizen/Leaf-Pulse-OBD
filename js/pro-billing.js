// LeafPulse Pro — Streamlined RevenueCat (Google Play Billing + Optional Hosted Web Billing) & Offline-Grace Engine
// Single source of truth for Pro tier pricing, feature gating, cross-platform identity linking & garage-mode resilience.

import { storageGet, storageSet, storageRemove } from './state.js';
import { resolveAiApiUrl } from '../ai/web-grounder.js';

export const PRO_TOKEN_STORAGE_KEY = 'lp_pro_token_v1';
export const PRO_USER_ID_STORAGE_KEY = 'lp_rc_app_user_id_v1';
export const OFFLINE_SUB_GRACE_MS = 14 * 24 * 60 * 60 * 1000; // 14-day garage/offline grace window

export const PRO_PLANS = Object.freeze({
  monthly: {
    id: 'monthly',
    rcPackageId: '$rc_monthly',
    storeProductId: 'leafpulse_pro_monthly',
    title: 'Monthly',
    priceLabel: '$2.99',
    cadenceLabel: '/ month',
    subNote: 'Flexible · Cancel in 1 tap on Google Play',
    badge: ''
  },
  annual: {
    id: 'annual',
    rcPackageId: '$rc_annual',
    storeProductId: 'leafpulse_pro_annual',
    title: 'Annual',
    priceLabel: '$17.99',
    cadenceLabel: '/ year',
    subNote: '7-day free trial · Just $1.50/mo · Save 50%',
    badge: 'Best Value'
  },
  lifetime: {
    id: 'lifetime',
    rcPackageId: '$rc_lifetime',
    storeProductId: 'leafpulse_pro_lifetime',
    title: 'Lifetime Unlock',
    priceLabel: '$34.99',
    cadenceLabel: 'one-time',
    subNote: '1/5th the cost of 1 dealer scan · Own every future theme & tool',
    badge: 'Own Forever'
  }
});

export const PRO_FEATURES = Object.freeze({
  theme_pack: {
    key: 'theme_pack',
    title: 'Unlock 4K Material Themes & Seasonal Packs',
    subtitle: 'Wrap your cockpit in dry forged carbon, sapphire alloy, basalt bronze, and CNC titanium — plus 5 auto-triggered seasonal atmospheres.',
    dealerAnchor: 'One $180 dealer diagnostic visit = 10 years of LeafPulse Pro',
    category: '4K Cockpit Studio'
  },
  buyer_pdf: {
    key: 'buyer_pdf',
    title: 'Spot a Reset Battery Before You Buy',
    subtitle: 'Export a VIN-verified BMS-tamper audit, 96-cell balance report, and printable dealership negotiation PDF in seconds.',
    dealerAnchor: 'Catch a $4,000 bad pack before signing — pays for itself 100× over',
    category: 'Forensic Reports'
  },
  cells_csv: {
    key: 'cells_csv',
    title: 'Unlock 96-Cell Forensic CSV Export',
    subtitle: 'Export raw millivolt pairs, active shunt flags, and weak-cell sag telemetry for spreadsheet analysis or mechanic proof.',
    dealerAnchor: 'Dealership-grade 96-cell voltage & shunt diagnostics in one tap',
    category: 'Data Export'
  },
  trip_csv: {
    key: 'trip_csv',
    title: 'Unlock 1 Hz GPS & Pack Telemetry CSV Export',
    subtitle: 'Download full second-by-second GPS elevation, SOC, GIDs, and kW load logs from recorded drives.',
    dealerAnchor: 'Own your full high-resolution Leaf drive telemetry forever',
    category: 'Data Export'
  },
  abrp_bridge: {
    key: 'abrp_bridge',
    title: 'Unlock ABRP Live Road-Trip Bridge',
    subtitle: 'Stream live Leaf SOC, SOH, cell temperature, and kW draw directly into A Better Routeplanner every 6 seconds.',
    dealerAnchor: 'Real-time charger routing tuned to your exact degraded pack',
    category: 'Cloud Bridge'
  },
  vc_live_write: {
    key: 'vc_live_write',
    title: 'Unlock Live Vehicle Control Actuation',
    subtitle: 'Offline preview stays free. Upgrade to command live BCM windows, door locks, headlights, and horn locate safely in Park.',
    dealerAnchor: 'Full bidirectional BCM control right from your phone',
    category: '6-ECU Service Bay'
  },
  bcm_coding: {
    key: 'bcm_coding',
    title: 'Unlock Persistent BCM Coding (0x745)',
    subtitle: 'Write custom auto-lock, auto-unlock, selective key unlock, horn chirp, and headlight delay settings directly to BCM.',
    dealerAnchor: 'Skip the $150 dealer Consult-III customization fee',
    category: '6-ECU Service Bay'
  },
  vsp_coding: {
    key: 'vsp_coding',
    title: 'Unlock VSP Pedestrian Sound Studio (0x73F)',
    subtitle: 'Customize startup chime, charge chime, forward hum, and reverse beep profiles on supported 2011–2019 Leafs.',
    dealerAnchor: 'Tailor every VSP chime in seconds without a shop visit',
    category: '6-ECU Service Bay'
  },
  epb_service: {
    key: 'epb_service',
    title: 'Unlock ZE1 Rear EPB Brake Pad Service (0x740)',
    subtitle: 'Safely retract and recalibrate 2018+ ZE1 rear electronic parking brake motors during DIY brake pad changes.',
    dealerAnchor: 'Skip the $180 Nissan dealer EPB brake-retract fee in your driveway',
    category: '6-ECU Service Bay'
  },
  tpms_relearn: {
    key: 'tpms_relearn',
    title: 'Unlock Guided BCM TPMS Sensor Registration',
    subtitle: 'Run the 35/32/29/26 PSI BCM 0x745 wheel-position registration wizard after tire rotations without a dealer tool.',
    dealerAnchor: 'Skip the $95 tire-shop TPMS reset every rotation',
    category: '6-ECU Service Bay'
  },
  dtc_clear: {
    key: 'dtc_clear',
    title: 'Unlock 6-ECU Fault Code Erase',
    subtitle: 'Scanning all 6 ECUs is always free. Unlock Pro to clear stored diagnostic trouble codes safely in IGN ON.',
    dealerAnchor: 'Clear stored faults yourself instead of paying $140+ at a shop',
    category: '6-ECU Service Bay'
  },
  ecu_backup: {
    key: 'ecu_backup',
    title: 'Unlock VIN-Stamped ECU & TPMS Backups',
    subtitle: 'Read and export archival JSON backups of your Leaf’s ECU firmware IDs and registered BCM TPMS sensor codes.',
    dealerAnchor: 'Archive every module ID before any dealership software update',
    category: '6-ECU Service Bay'
  },
  pro_face: {
    key: 'pro_face',
    title: 'Unlock PRO Matrix Dense Telemetry Watchface',
    subtitle: 'Upgrade from Glance & Studio to the 1px ruled LeafSpy-parity cockpit with inline 96-cell bars, 4-sensor temps, and TPMS.',
    dealerAnchor: 'Every metric LeafSpy Pro shows — wrapped in modern 60fps Liquid Glass',
    category: 'Watchface Studio'
  },
  lab_face: {
    key: 'lab_face',
    title: 'Unlock LAB Neuro-Physics & dQ/dV Watchface',
    subtitle: 'Reveal live ECM internal resistance (R₀ mΩ), 3.05V power ceiling, I²R copper loss, passive dQ/dV curve, and 96-cell σ outlier scope.',
    dealerAnchor: 'Research-grade EV battery electrochemistry no other OBD app offers',
    category: 'Battery Physics Lab'
  },
  master_tech_ai: {
    key: 'master_tech_ai',
    title: 'Unlock LeafMind Master Tech & dQ/dV AI Lab',
    subtitle: 'Core Co-Pilot stays free forever. Unlock Master Tech CAN/UDS depth, the dQ/dV electrochemistry tab, and neural Sleep Consolidation.',
    dealerAnchor: 'Factory service-manual depth + self-calibrating pack physics offline',
    category: 'LeafMind Pro Lab'
  },
  raw_can_console: {
    key: 'raw_can_console',
    title: 'Unlock Bidirectional Raw CAN / ELM327 Console',
    subtitle: 'Viewing live CAN frames stays free. Unlock Pro to transmit custom AT/ST/UDS commands directly on EV-CAN & CAR-CAN.',
    dealerAnchor: 'Full engineering terminal with automatic LBC bus recovery',
    category: 'CAN Engineering Lab'
  },
  bg_keepalive: {
    key: 'bg_keepalive',
    title: 'Unlock 24/7 Background Continuity Service',
    subtitle: 'Keep OBD-II telemetry, ABRP uploads, and drive logging alive smoothly while navigating in Google Maps or Waze.',
    dealerAnchor: 'Zero-drop background logging & automatic boarding reconnects',
    category: 'Continuity Engine'
  },
  charge_chime: {
    key: 'charge_chime',
    title: 'Unlock 80% / 90% Battery-Longevity Charge Chime',
    subtitle: 'Get an automatic chime alert when your Leaf reaches 80% or 90% SOC — bringing back the battery-saver limiter Nissan removed.',
    dealerAnchor: 'Extend pack lifespan by years with effortless 80% daily charging',
    category: 'Battery Longevity'
  }
});

export const MARKET_EXCLUSIVES = Object.freeze([
  {
    id: 'leafmind_ai',
    tier: 'Free + Pro Lab',
    title: 'Offline LeafMind Co-Pilot + Master Tech dQ/dV Lab',
    vsMarket: 'LeafSpy Pro & generic OBD apps have zero AI. Free offline Co-Pilot + Pro Master Tech depth & neural sleep replay.'
  },
  {
    id: 'bms_fraud_pdf',
    tier: 'Pro',
    title: 'Used-Leaf BMS Tamper Audit & Printable PDF',
    vsMarket: 'Cross-checks SOH vs Hx impedance, load sag & charge counts to expose $4,000 reset-pack scams before buying.'
  },
  {
    id: 'lab_electrochem',
    tier: 'Pro',
    title: 'LAB Watchface: Live ECM R₀, 3.05V Ceiling & dQ/dV',
    vsMarket: 'Real-time internal resistance (mΩ), I²R copper loss, passive AC dQ/dV aging & 96-cell σ outlier detection.'
  },
  {
    id: 'living_themes',
    tier: 'Pro',
    title: '6 × 4K Material Themes + 5 Living Seasonal Wallpapers',
    vsMarket: 'Forged carbon, sapphire alloy, frosted winter snow, summer greenery twitches & autumn maple leaves across all 5 tabs.'
  },
  {
    id: 'vc_3d_studio',
    tier: 'Free Preview · Pro Live',
    title: '3D Spatial Vehicle Control Center (BCM Live)',
    vsMarket: 'Tap the 3D Leaf to command live windows, door locks, headlights, hazards & horn locate in Park.'
  },
  {
    id: 'epb_service',
    tier: 'Pro',
    title: 'ZE1 2018+ Rear EPB Brake Pad Retract (0x740)',
    vsMarket: 'Retract & recalibrate electronic rear parking brake calipers for DIY brake jobs — skips a $180 dealer fee.'
  },
  {
    id: 'bcm_vsp_tpms',
    tier: 'Pro',
    title: 'Read-First BCM Coding, VSP Sound & TPMS 35/32/29/26',
    vsMarket: 'Auto-lock, headlight delay, pedestrian chimes & guided wheel registration with VIN-stamped JSON backups.'
  },
  {
    id: 'watchfaces',
    tier: 'Free + Pro',
    title: '4 Dynamic Watch Faces + Auto-Drive >10 mph Morph',
    vsMarket: 'Free GLANCE & STUDIO + Pro PRO-Matrix & LAB scopes that automatically simplify when driving.'
  },
  {
    id: 'charge_longevity',
    tier: 'Pro',
    title: '80% / 90% Battery-Longevity Charge Target Chime',
    vsMarket: 'Replaces the 80% charge limiter Nissan removed on 2014+ Leafs so you never accidentally over-soak at 100%.'
  },
  {
    id: 'bg_abrp_csv',
    tier: 'Pro',
    title: '24/7 Background Service, ABRP 6s Bridge & 1 Hz CSVs',
    vsMarket: 'Streams live degraded-pack SOC/SOH to ABRP while navigating + full 96-cell & 1 Hz GPS elevation exports.'
  },
  {
    id: 'power_xray',
    tier: 'Free Forever',
    title: 'Live Powertrain X-Ray & Regen vs. Friction Brake Scope',
    vsMarket: 'Watch exact Motor, PTC Heater, A/C & 12V Aux watts plus live electric-regen vs. hydraulic pad blending.'
  },
  {
    id: 'can_recovery',
    tier: 'Free + Pro Console',
    title: 'Clone Adapter Recovery, Auto EV-CAN Skip & Raw Console',
    vsMarket: 'Rescues finicky ELM327 clones automatically + Pro bidirectional raw CAN/UDS command injector & 6-ECU DTC erase.'
  }
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HEX64_RE = /^[a-f0-9]{64}$/i;

export function isValidSyncEmail(email = '') {
  const clean = String(email || '').trim();
  return clean.length >= 5 && clean.length <= 160 && EMAIL_RE.test(clean);
}

export function generateAnonAppUserId() {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `lp_anon_${rand}`;
}

export function getOrCreateAppUserId() {
  const existing = storageGet(PRO_USER_ID_STORAGE_KEY);
  if (existing && /^lp_(?:anon|usr)_[a-z0-9_]{8,48}$/i.test(existing)) {
    return existing;
  }
  const fresh = generateAnonAppUserId();
  storageSet(PRO_USER_ID_STORAGE_KEY, fresh);
  return fresh;
}

export function setAppUserId(nextId) {
  if (typeof nextId === 'string' && /^lp_(?:anon|usr)_[a-z0-9_]{8,48}$/i.test(nextId)) {
    storageSet(PRO_USER_ID_STORAGE_KEY, nextId);
    return nextId;
  }
  return getOrCreateAppUserId();
}

/**
 * Evaluates whether a signed server entitlement record is currently active,
 * honoring permanent lifetime unlocks and 14-day offline garage grace for subscriptions.
 */
export function evaluateEntitlementRecord(record, nowMs = Date.now()) {
  if (!record || typeof record !== 'object') {
    return {
      isPro: false,
      planType: 'none',
      statusLabel: 'Free Core',
      linkedEmailMask: null,
      inOfflineGrace: false,
      expiresAt: null,
      offlineGraceUntil: null,
      source: 'none'
    };
  }
  const { payload, signature } = record;
  if (!payload || typeof payload !== 'object' || typeof signature !== 'string' || !HEX64_RE.test(signature)) {
    return {
      isPro: false,
      planType: 'none',
      statusLabel: 'Free Core',
      linkedEmailMask: null,
      inOfflineGrace: false,
      expiresAt: null,
      offlineGraceUntil: null,
      source: 'invalid_token'
    };
  }

  if (!payload.isPro || payload.entitlement !== 'pro') {
    return {
      isPro: false,
      planType: 'none',
      statusLabel: 'Free Core',
      linkedEmailMask: payload.linkedEmailMask || null,
      inOfflineGrace: false,
      expiresAt: payload.expiresAt || null,
      offlineGraceUntil: null,
      source: payload.source || 'free'
    };
  }

  if (payload.planType === 'lifetime') {
    return {
      isPro: true,
      planType: 'lifetime',
      statusLabel: 'Pro Lifetime',
      linkedEmailMask: payload.linkedEmailMask || null,
      inOfflineGrace: false,
      expiresAt: null,
      offlineGraceUntil: null,
      source: payload.source || 'revenuecat'
    };
  }

  const expiresAt = Number(payload.expiresAt) || 0;
  const graceUntil = Number(payload.offlineGraceUntil) || (expiresAt ? expiresAt + OFFLINE_SUB_GRACE_MS : 0);
  const withinPrimary = expiresAt > nowMs;
  const withinGrace = !withinPrimary && graceUntil > nowMs;

  if (withinPrimary || withinGrace) {
    const planName = payload.planType === 'annual'
      ? (payload.isTrial ? 'Pro Annual (7d Trial)' : 'Pro Annual')
      : (payload.planType === 'monthly' ? 'Pro Monthly' : 'LeafPulse Pro');
    return {
      isPro: true,
      planType: payload.planType || 'annual',
      isTrial: Boolean(payload.isTrial),
      statusLabel: withinGrace ? `${planName} · Offline Grace` : planName,
      linkedEmailMask: payload.linkedEmailMask || null,
      inOfflineGrace: withinGrace,
      expiresAt,
      offlineGraceUntil: graceUntil,
      source: payload.source || 'revenuecat'
    };
  }

  return {
    isPro: false,
    planType: 'none',
    statusLabel: 'Pro Expired',
    linkedEmailMask: payload.linkedEmailMask || null,
    inOfflineGrace: false,
    expiresAt,
    offlineGraceUntil: graceUntil,
    source: payload.source || 'expired'
  };
}

let cachedTokenRecord = null;
let cachedBillingConfig = {
  configured: false,
  mode: 'preview_trial',
  provider: 'revenuecat_play',
  rcAndroidPublicKey: null,
  hasWebBillingLink: false
};
const entitlementListeners = new Set();

export function loadCachedProToken() {
  try {
    const raw = storageGet(PRO_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.payload && typeof parsed.signature === 'string') {
      cachedTokenRecord = parsed;
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function storeSignedProToken(tokenRecord) {
  if (!tokenRecord || !tokenRecord.payload || !HEX64_RE.test(String(tokenRecord.signature || ''))) {
    return false;
  }
  cachedTokenRecord = tokenRecord;
  storageSet(PRO_TOKEN_STORAGE_KEY, JSON.stringify(tokenRecord));
  if (tokenRecord.payload.appUserId) {
    setAppUserId(tokenRecord.payload.appUserId);
  }
  notifyEntitlementListeners();
  return true;
}

export function clearCachedProToken() {
  cachedTokenRecord = null;
  storageRemove(PRO_TOKEN_STORAGE_KEY);
  notifyEntitlementListeners();
}

export function getProStatus(nowMs = Date.now()) {
  if (!cachedTokenRecord) loadCachedProToken();
  const status = evaluateEntitlementRecord(cachedTokenRecord, nowMs);
  return {
    ...status,
    appUserId: getOrCreateAppUserId(),
    billingMode: cachedBillingConfig.mode,
    selectedPlanDefault: 'annual'
  };
}

export function isProUnlocked(nowMs = Date.now()) {
  return getProStatus(nowMs).isPro;
}

export function subscribeProEntitlement(fn) {
  if (typeof fn === 'function') entitlementListeners.add(fn);
  return () => entitlementListeners.delete(fn);
}

function notifyEntitlementListeners() {
  const cur = getProStatus();
  for (const fn of entitlementListeners) {
    try { fn(cur); } catch {}
  }
}

function getNativePurchasesPlugin() {
  try {
    if (
      typeof window !== 'undefined' &&
      window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform() &&
      window.Capacitor.Plugins?.Purchases
    ) {
      return window.Capacitor.Plugins.Purchases;
    }
  } catch {}
  return null;
}

async function fetchBillingJson(path, { method = 'GET', body = null, timeoutMs = 5500 } = {}) {
  const url = resolveAiApiUrl(path);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method,
      signal: ctrl ? ctrl.signal : undefined,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, error: String(err?.message || 'offline') };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Initializes RevenueCat SDK (Capacitor Google Play on Android / Web Billing on PWA when configured)
 * and silently validates or refreshes the cached offline-grace Pro token.
 */
export async function initProBillingRuntime() {
  loadCachedProToken();
  const appUserId = getOrCreateAppUserId();

  const cfgRes = await fetchBillingJson('/api/billing/config');
  if (cfgRes.ok && cfgRes.data) {
    cachedBillingConfig = {
      configured: Boolean(cfgRes.data.configured),
      mode: cfgRes.data.mode || 'preview_trial',
      provider: cfgRes.data.provider || 'revenuecat_play',
      rcAndroidPublicKey: cfgRes.data.rcAndroidPublicKey || null,
      hasWebBillingLink: Boolean(cfgRes.data.hasWebBillingLink)
    };
  }

  // Configure native @revenuecat/purchases-capacitor when running in Android/iOS APK
  const nativePurchases = getNativePurchasesPlugin();
  if (nativePurchases && cachedBillingConfig.rcAndroidPublicKey) {
    try {
      await nativePurchases.configure({
        apiKey: cachedBillingConfig.rcAndroidPublicKey,
        appUserID: appUserId
      });
    } catch {}
  }

  // Handle return from optional Hosted RevenueCat Web Billing (?pro_checkout=success or cancelled)
  let checkoutReturn = null;
  if (typeof window !== 'undefined' && window.location && window.location.search) {
    try {
      const params = new URLSearchParams(window.location.search);
      const outcome = params.get('pro_checkout');
      if (outcome === 'success' || outcome === 'cancelled') {
        params.delete('pro_checkout');
        params.delete('session_id');
        const nextQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash || ''}`;
        window.history?.replaceState?.(window.history.state, '', cleanUrl);

        if (outcome === 'success') {
          const restored = await restoreProPurchases();
          checkoutReturn = {
            status: restored.isPro ? 'success' : 'pending',
            message: restored.isPro
              ? 'Payment verified via RevenueCat — LeafPulse Pro is unlocked!'
              : 'Payment finalizing — tap Restore Purchases in a moment.'
          };
        } else {
          checkoutReturn = { status: 'cancelled', message: 'Checkout cancelled — Free Core stays active.' };
        }
      }
    } catch {}
  }

  // Verify existing cached token against server HMAC (revokes tampered localStorage tokens)
  if (cachedTokenRecord) {
    const ver = await fetchBillingJson('/api/billing/verify-token', {
      method: 'POST',
      body: { token: cachedTokenRecord, appUserId }
    });
    if (ver.ok && ver.data) {
      if (ver.data.valid === false) {
        clearCachedProToken();
      } else if (ver.data.refreshedToken) {
        storeSignedProToken(ver.data.refreshedToken);
      }
    }
  } else {
    const st = await fetchBillingJson(`/api/billing/status?appUserId=${encodeURIComponent(appUserId)}`);
    if (st.ok && st.data?.token) {
      storeSignedProToken(st.data.token);
    }
  }

  notifyEntitlementListeners();
  return { ...getProStatus(), checkoutReturn };
}

/**
 * Starts a purchase flow via Google Play Billing (Capacitor native) or optional Hosted RevenueCat Web Billing.
 */
export async function startProPurchaseFlow(planId = 'annual') {
  const plan = PRO_PLANS[planId] || PRO_PLANS.annual;
  const appUserId = getOrCreateAppUserId();

  // 1. Native Android / iOS StoreKit & Google Play Billing via @revenuecat/purchases-capacitor
  const nativePurchases = getNativePurchasesPlugin();
  if (nativePurchases && cachedBillingConfig.rcAndroidPublicKey) {
    try {
      const offerings = await nativePurchases.getOfferings();
      const pkg = offerings?.current?.availablePackages?.find(
        (p) => p.identifier === plan.rcPackageId || p.product?.identifier === plan.storeProductId
      );
      if (pkg) {
        const result = await nativePurchases.purchasePackage({ aPackage: pkg });
        const hasPro = Boolean(result?.customerInfo?.entitlements?.active?.pro);
        if (hasPro) {
          const syncRes = await fetchBillingJson(`/api/billing/status?appUserId=${encodeURIComponent(appUserId)}`);
          if (syncRes.ok && syncRes.data?.token) {
            storeSignedProToken(syncRes.data.token);
          }
          return { ok: true, planId: plan.id, message: `${plan.title} unlocked via Google Play.` };
        }
      }
    } catch (err) {
      if (err?.userCancelled) {
        return { ok: false, cancelled: true, message: 'Purchase cancelled.' };
      }
      return { ok: false, message: 'Google Play Billing could not complete right now.' };
    }
  }

  // 2. Hosted RevenueCat Web Billing link (if configured) or Preview Trial Sandbox
  const res = await fetchBillingJson('/api/billing/checkout', {
    method: 'POST',
    body: { appUserId, planId: plan.id }
  });

  if (!res.ok || !res.data?.ok) {
    return {
      ok: false,
      playStoreOnly: Boolean(res.data?.playStoreOnly),
      message: res.data?.error || 'Unable to reach billing service. Check connection and try again.'
    };
  }

  const isNativeAndroid = Boolean(
    typeof window !== 'undefined' &&
    window.Capacitor?.isNativePlatform?.() &&
    window.Capacitor?.getPlatform?.() === 'android'
  );

  if (res.data.checkoutUrl && /^https:\/\//i.test(res.data.checkoutUrl)) {
    if (isNativeAndroid) {
      return {
        ok: false,
        playStoreOnly: true,
        message: 'Google Play handles LeafPulse Pro purchases on Android. Please update or install via Google Play, or tap Restore Purchases.'
      };
    }
    if (typeof window !== 'undefined' && window.location) {
      window.location.assign(res.data.checkoutUrl);
    }
    return { ok: true, redirecting: true, checkoutUrl: res.data.checkoutUrl, message: 'Redirecting to secure RevenueCat Web Billing…' };
  }

  if (res.data.token) {
    storeSignedProToken(res.data.token);
    return {
      ok: true,
      planId: plan.id,
      message: res.data.message || `LeafPulse Pro (${plan.title}) activated.`
    };
  }

  return { ok: false, message: 'Unexpected billing response.' };
}

/**
 * Restores purchases from Google Play / RevenueCat for the current or linked identity.
 */
export async function restoreProPurchases() {
  const appUserId = getOrCreateAppUserId();
  const nativePurchases = getNativePurchasesPlugin();
  if (nativePurchases && cachedBillingConfig.rcAndroidPublicKey) {
    try {
      await nativePurchases.restorePurchases();
    } catch {}
  }

  const res = await fetchBillingJson('/api/billing/restore', {
    method: 'POST',
    body: { appUserId }
  });

  if (!res.ok || !res.data?.ok) {
    return { ok: false, message: res.data?.error || 'Could not verify purchases while offline.' };
  }

  if (res.data.token) {
    storeSignedProToken(res.data.token);
  }
  const active = getProStatus().isPro;
  return {
    ok: active,
    isPro: active,
    message: res.data.message || (active ? 'LeafPulse Pro entitlement restored.' : 'No active Pro purchase found for this account yet.')
  };
}

/**
 * Links an email address to derive a deterministic cross-platform RevenueCat appUserId
 * so Google Play and optional Web Billing purchases stay synced across devices.
 */
export async function linkCrossPlatformEmail(rawEmail = '') {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!isValidSyncEmail(email)) {
    return { ok: false, message: 'Enter a valid email address to sync Web and Android purchases.' };
  }

  const previousAppUserId = getOrCreateAppUserId();
  const res = await fetchBillingJson('/api/billing/link-identity', {
    method: 'POST',
    body: { email, previousAppUserId, currentToken: cachedTokenRecord || null }
  });

  if (!res.ok || !res.data?.ok) {
    return { ok: false, message: res.data?.error || 'Unable to link email right now.' };
  }

  const nextUserId = setAppUserId(res.data.appUserId);
  const nativePurchases = getNativePurchasesPlugin();
  if (nativePurchases && cachedBillingConfig.rcAndroidPublicKey) {
    try {
      await nativePurchases.logIn({ appUserID: nextUserId });
    } catch {}
  }

  if (res.data.token) {
    storeSignedProToken(res.data.token);
  } else {
    notifyEntitlementListeners();
  }

  return {
    ok: true,
    appUserId: nextUserId,
    linkedEmailMask: res.data.linkedEmailMask || null,
    isPro: getProStatus().isPro,
    message: res.data.message || 'Cross-platform sync linked for Web & Android.'
  };
}
