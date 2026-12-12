// LeafPulse Pro — Streamlined RevenueCat (Google Play Billing + Optional Hosted Web Billing) & HMAC Entitlement Engine
// Single source of truth via RevenueCat: zero raw Stripe API plumbing, zero manual tax/VAT server logic.

import crypto from 'node:crypto';

export const OFFLINE_SUB_GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const APP_USER_ID_RE = /^lp_(?:anon|usr)_[a-z0-9_]{8,48}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_PLANS = new Set(['monthly', 'annual', 'lifetime']);
const MAX_LEDGER_ENTRIES = 10000;

// Allowed hosted RevenueCat Web Billing origins (prevents open-redirect misconfiguration)
const ALLOWED_WEB_BILLING_HOST_RE = /^(?:pay\.rev\.cat|[a-z0-9-]+\.rev\.cat|[a-z0-9-]+\.revenuecat\.com)$/i;

// Per security best practices: read optional process.env signing secret with an in-memory 32-byte CSPRNG fallback
const DEFAULT_SIGNING_SECRET = (() => {
  const envKey = String(process.env.BILLING_SIGNING_SECRET || '').trim();
  return envKey ? Buffer.from(envKey, 'utf8') : crypto.randomBytes(32);
})();

// Bounded in-memory server ledger synced by RevenueCat webhooks, REST lookups, and preview sandbox activations
const serverEntitlementStore = new Map();

// Lightweight bounded per-IP sliding-window rate limiter for billing write/verify endpoints
export const BILLING_RATE_LIMIT_MAX = 40;
export const BILLING_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_IPS = 2000;
const billingRateWindows = new Map();

export function checkBillingRateLimit(clientKey = 'unknown', nowMs = Date.now(), limit = BILLING_RATE_LIMIT_MAX, windowMs = BILLING_RATE_LIMIT_WINDOW_MS) {
  const key = String(clientKey || 'unknown').slice(0, 96);
  const cutoff = nowMs - windowMs;
  let stamps = billingRateWindows.get(key);
  if (stamps) {
    // Prune timestamps outside the active window
    let firstValid = 0;
    while (firstValid < stamps.length && stamps[firstValid] <= cutoff) firstValid++;
    if (firstValid > 0) stamps = stamps.slice(firstValid);
  } else {
    if (billingRateWindows.size >= MAX_RATE_LIMIT_IPS) {
      const oldestKey = billingRateWindows.keys().next().value;
      if (oldestKey !== undefined) billingRateWindows.delete(oldestKey);
    }
    stamps = [];
  }

  if (stamps.length >= limit) {
    billingRateWindows.set(key, stamps);
    const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + windowMs - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  stamps.push(nowMs);
  billingRateWindows.set(key, stamps);
  return { allowed: true, remaining: Math.max(0, limit - stamps.length), retryAfterSec: 0 };
}

export function clearBillingRateLimitsForTest() {
  billingRateWindows.clear();
}

function enforceBillingRateLimit(req, res) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const verdict = checkBillingRateLimit(ip);
  if (!verdict.allowed) {
    res.setHeader('Retry-After', String(verdict.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Too many billing requests. Please wait a moment and try again.' });
    return false;
  }
  return true;
}

export function setEntitlementEntry(appUserId, entry) {
  if (!appUserId || !entry) return;
  if (serverEntitlementStore.has(appUserId)) {
    serverEntitlementStore.delete(appUserId);
  } else if (serverEntitlementStore.size >= MAX_LEDGER_ENTRIES) {
    // Evict oldest inactive entry first, falling back to oldest entry overall
    let evictKey = null;
    for (const [k, v] of serverEntitlementStore.entries()) {
      if (!v?.isPro) {
        evictKey = k;
        break;
      }
      if (!evictKey) evictKey = k;
    }
    if (evictKey) serverEntitlementStore.delete(evictKey);
  }
  serverEntitlementStore.set(appUserId, entry);
}

export function getBillingLedgerSizeForTest() {
  return serverEntitlementStore.size;
}

export function sanitizeAppUserId(raw = '') {
  const s = String(raw || '').trim();
  return APP_USER_ID_RE.test(s) ? s : null;
}

export function maskEmail(email = '') {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return null;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function deriveCrossPlatformUserId(email = '') {
  const clean = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(clean) || clean.length > 160) return null;
  const digest = crypto.createHash('sha256').update(`leafpulse_rc_uid_v1|${clean}`).digest('hex').slice(0, 22);
  return `lp_usr_${digest}`;
}

/**
 * Builds a validated RevenueCat Web Billing hosted checkout link (when configured).
 * Strictly restricts protocol to https:// and host to official RevenueCat Web Billing domains.
 */
export function buildRevenueCatWebBillingUrl(baseUrl, { appUserId, planId } = {}) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || !ALLOWED_WEB_BILLING_HOST_RE.test(parsed.hostname)) {
      return null;
    }
    if (appUserId && sanitizeAppUserId(appUserId)) {
      parsed.searchParams.set('app_user_id', appUserId);
    }
    if (planId && VALID_PLANS.has(planId)) {
      parsed.searchParams.set('plan', planId);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function canonicalPayloadString(payload) {
  const ordered = {
    v: 1,
    appUserId: String(payload.appUserId || ''),
    entitlement: String(payload.entitlement || 'none'),
    isPro: Boolean(payload.isPro),
    isTrial: Boolean(payload.isTrial),
    planType: String(payload.planType || 'none'),
    issuedAt: Number(payload.issuedAt) || 0,
    expiresAt: payload.expiresAt === null || payload.expiresAt === undefined ? null : Number(payload.expiresAt),
    offlineGraceUntil: payload.offlineGraceUntil === null || payload.offlineGraceUntil === undefined ? null : Number(payload.offlineGraceUntil),
    linkedEmailMask: payload.linkedEmailMask ? String(payload.linkedEmailMask) : null,
    source: String(payload.source || 'server')
  };
  return JSON.stringify(ordered);
}

export function signEntitlementPayload(payload, secret = DEFAULT_SIGNING_SECRET) {
  const normalized = JSON.parse(canonicalPayloadString(payload));
  const keyBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret), 'utf8');
  const signature = crypto
    .createHmac('sha256', keyBuf)
    .update(canonicalPayloadString(normalized))
    .digest('hex');
  return { payload: normalized, signature };
}

export function verifySignedEntitlementToken(tokenRecord, secret = DEFAULT_SIGNING_SECRET) {
  if (!tokenRecord || typeof tokenRecord !== 'object') return false;
  const { payload, signature } = tokenRecord;
  if (!payload || typeof payload !== 'object' || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }
  const keyBuf = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret), 'utf8');
  const expectedHex = crypto
    .createHmac('sha256', keyBuf)
    .update(canonicalPayloadString(payload))
    .digest('hex');

  const bufA = Buffer.from(expectedHex, 'hex');
  const bufB = Buffer.from(signature.toLowerCase(), 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRevenueCatWebhookAuth(authHeader = '', expectedSecret = process.env.REVENUECAT_WEBHOOK_AUTH_SECRET) {
  const secret = String(expectedSecret || '').trim();
  if (!secret) {
    return { ok: false, status: 503, error: 'Webhook authorization secret is not configured.' };
  }
  const providedRaw = String(authHeader || '').trim();
  if (!providedRaw) {
    return { ok: false, status: 401, error: 'Missing Authorization header.' };
  }
  const strippedProvided = providedRaw.replace(/^Bearer\s+/i, '').trim();
  const strippedExpected = secret.replace(/^Bearer\s+/i, '').trim();

  // Compare fixed-length SHA-256 digests via timingSafeEqual to prevent length/timing leaks
  const hashProvided = crypto.createHash('sha256').update(strippedProvided).digest();
  const hashExpected = crypto.createHash('sha256').update(strippedExpected).digest();
  const match = crypto.timingSafeEqual(hashProvided, hashExpected);
  return match
    ? { ok: true, status: 200 }
    : { ok: false, status: 401, error: 'Invalid webhook Authorization header.' };
}

export function buildEntitlementFromState(appUserId, entry = null, nowMs = Date.now()) {
  if (!entry || !entry.isPro) {
    return signEntitlementPayload({
      v: 1,
      appUserId,
      entitlement: 'none',
      isPro: false,
      isTrial: false,
      planType: 'none',
      issuedAt: nowMs,
      expiresAt: null,
      offlineGraceUntil: null,
      linkedEmailMask: entry?.linkedEmailMask || null,
      source: entry?.source || 'free'
    });
  }

  const isLifetime = entry.planType === 'lifetime';
  const expiresAt = isLifetime ? null : Number(entry.expiresAt || 0);
  const stillActive = isLifetime || (expiresAt > nowMs);

  return signEntitlementPayload({
    v: 1,
    appUserId,
    entitlement: stillActive ? 'pro' : 'none',
    isPro: stillActive,
    isTrial: Boolean(entry.isTrial),
    planType: stillActive ? entry.planType : 'none',
    issuedAt: nowMs,
    expiresAt,
    offlineGraceUntil: isLifetime ? null : (expiresAt ? expiresAt + OFFLINE_SUB_GRACE_MS : null),
    linkedEmailMask: entry.linkedEmailMask || null,
    source: entry.source || 'revenuecat'
  });
}

export function applyRevenueCatWebhookEvent(event = {}, nowMs = Date.now()) {
  if (!event || typeof event !== 'object') {
    return { ok: false, error: 'Missing event object' };
  }
  const rawUid = String(event.app_user_id || '').trim();
  if (!rawUid || rawUid.length > 128) {
    return { ok: false, error: 'Invalid app_user_id' };
  }

  const type = String(event.type || '').toUpperCase();
  const productId = String(event.product_id || '').toLowerCase();
  const existing = serverEntitlementStore.get(rawUid) || {};

  let planType = existing.planType || 'annual';
  if (productId.includes('lifetime')) planType = 'lifetime';
  else if (productId.includes('month')) planType = 'monthly';
  else if (productId.includes('annual') || productId.includes('year')) planType = 'annual';

  const expMs = event.expiration_at_ms ? Number(event.expiration_at_ms) : null;

  const targetUids = new Set([rawUid]);
  if (typeof event.original_app_user_id === 'string' && event.original_app_user_id.trim() && event.original_app_user_id.length <= 128) {
    targetUids.add(event.original_app_user_id.trim());
  }
  if (Array.isArray(event.aliases)) {
    for (const alias of event.aliases.slice(0, 8)) {
      if (typeof alias === 'string' && alias.trim() && alias.length <= 128) {
        targetUids.add(alias.trim());
      }
    }
  }

  if (type === 'INITIAL_PURCHASE' || type === 'RENEWAL' || type === 'NON_RENEWING_PURCHASE' || type === 'UNCANCELLATION') {
    const isLifetime = planType === 'lifetime' || (!expMs && type === 'NON_RENEWING_PURCHASE');
    const nextEntry = {
      ...existing,
      isPro: true,
      isTrial: String(event.period_type || '').toUpperCase() === 'TRIAL',
      planType: isLifetime ? 'lifetime' : planType,
      expiresAt: isLifetime ? null : (expMs || (nowMs + 30 * 86400000)),
      source: 'revenuecat_webhook',
      updatedAt: nowMs
    };
    for (const uid of targetUids) setEntitlementEntry(uid, nextEntry);
    return { ok: true, appUserId: rawUid, isPro: true, planType: nextEntry.planType };
  }

  if (type === 'EXPIRATION' || type === 'BILLING_ISSUE') {
    const nextEntry = {
      ...existing,
      isPro: false,
      isTrial: false,
      expiresAt: expMs || nowMs,
      source: 'revenuecat_webhook',
      updatedAt: nowMs
    };
    for (const uid of targetUids) setEntitlementEntry(uid, nextEntry);
    return { ok: true, appUserId: rawUid, isPro: false, planType: 'none' };
  }

  return { ok: true, appUserId: rawUid, ignored: true };
}

async function queryRevenueCatRestSubscriber(appUserId) {
  const secretKey = String(process.env.REVENUECAT_SECRET_KEY || '').trim();
  if (!secretKey) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`, {
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json'
      }
    });
    if (!res.ok) return null;
    const json = await res.json();
    const proEnt = json?.subscriber?.entitlements?.pro;
    if (!proEnt) return { isPro: false, source: 'revenuecat_api' };
    const prod = String(proEnt.product_identifier || '').toLowerCase();
    const isLifetime = prod.includes('lifetime') || proEnt.expires_date === null;
    const expiresAt = proEnt.expires_date ? Date.parse(proEnt.expires_date) : null;
    const planType = isLifetime ? 'lifetime' : (prod.includes('month') ? 'monthly' : 'annual');
    return {
      isPro: isLifetime || (Number.isFinite(expiresAt) && expiresAt > Date.now()),
      isTrial: String(proEnt.period_type || '').toLowerCase() === 'trial',
      planType,
      expiresAt: isLifetime ? null : expiresAt,
      source: 'revenuecat_api'
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function clearBillingStoreForTest() {
  serverEntitlementStore.clear();
}

export function mountBillingRoutes(app) {
  app.get('/api/billing/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rcAndroidPublicKey = String(process.env.REVENUECAT_PUBLIC_ANDROID_KEY || '').trim() || null;
    const hasWebBillingLink = Boolean(buildRevenueCatWebBillingUrl(process.env.REVENUECAT_WEB_BILLING_URL));
    const hasLiveKeys = Boolean(
      rcAndroidPublicKey ||
      hasWebBillingLink ||
      String(process.env.REVENUECAT_SECRET_KEY || '').trim()
    );
    return res.json({
      ok: true,
      configured: hasLiveKeys,
      mode: hasLiveKeys ? 'live' : 'preview_trial',
      provider: 'revenuecat_play',
      rcAndroidPublicKey,
      hasWebBillingLink
    });
  });

  app.get('/api/billing/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const appUserId = sanitizeAppUserId(req.query?.appUserId);
    if (!appUserId) {
      return res.status(400).json({ ok: false, error: 'Invalid appUserId.' });
    }

    let entry = serverEntitlementStore.get(appUserId) || null;
    const liveRc = await queryRevenueCatRestSubscriber(appUserId);
    if (liveRc) {
      entry = { ...(entry || {}), ...liveRc };
      setEntitlementEntry(appUserId, entry);
    }

    const token = buildEntitlementFromState(appUserId, entry);
    return res.json({ ok: true, token });
  });

  app.post('/api/billing/verify-token', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!enforceBillingRateLimit(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const valid = verifySignedEntitlementToken(body.token);
    if (!valid) {
      return res.json({ ok: true, valid: false });
    }
    const appUserId = sanitizeAppUserId(body.token?.payload?.appUserId);
    if (!appUserId) {
      return res.json({ ok: true, valid: false });
    }
    if (body.appUserId !== undefined && body.appUserId !== null && sanitizeAppUserId(body.appUserId) !== appUserId) {
      return res.json({ ok: true, valid: false });
    }
    let entry = serverEntitlementStore.get(appUserId) || body.token.payload;
    const liveRc = await queryRevenueCatRestSubscriber(appUserId);
    if (liveRc) {
      entry = { ...entry, ...liveRc };
      setEntitlementEntry(appUserId, entry);
    }
    const refreshedToken = buildEntitlementFromState(appUserId, entry);
    return res.json({ ok: true, valid: true, refreshedToken });
  });

  app.post('/api/billing/checkout', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!enforceBillingRateLimit(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const appUserId = sanitizeAppUserId(body.appUserId);
    const planId = VALID_PLANS.has(body.planId) ? body.planId : 'annual';
    if (!appUserId) {
      return res.status(400).json({ ok: false, error: 'Invalid appUserId.' });
    }

    // 1. Optional Hosted RevenueCat Web Billing link (handles tax/VAT + invoices + sync automatically)
    const hostedWebUrl = buildRevenueCatWebBillingUrl(process.env.REVENUECAT_WEB_BILLING_URL, { appUserId, planId });
    if (hostedWebUrl) {
      return res.json({ ok: true, checkoutUrl: hostedWebUrl });
    }

    // 2. Live Google Play-only launch (RevenueCat keys configured, no web checkout needed)
    const hasLiveRevenueCat = Boolean(
      String(process.env.REVENUECAT_SECRET_KEY || '').trim() ||
      String(process.env.REVENUECAT_PUBLIC_ANDROID_KEY || '').trim()
    );
    if (hasLiveRevenueCat) {
      return res.json({
        ok: false,
        playStoreOnly: true,
        error: 'Purchases are handled through Google Play in the LeafPulse Android app. Already subscribed? Tap Restore Purchases or Link Email.'
      });
    }

    // 3. Preview / Development Sandbox Mode when RevenueCat keys are not yet configured in Secrets:
    // Issues a genuine server-signed entitlement token so all Pro themes, holiday packs, PDF reports & service gates work end-to-end.
    const nowMs = Date.now();
    const existing = serverEntitlementStore.get(appUserId) || {};
    const durationMs = planId === 'lifetime'
      ? null
      : (planId === 'annual' ? 7 * 86400000 : 30 * 86400000);
    const entry = {
      ...existing,
      isPro: true,
      isTrial: planId === 'annual',
      planType: planId,
      expiresAt: durationMs ? nowMs + durationMs : null,
      source: 'preview_sandbox',
      updatedAt: nowMs
    };
    setEntitlementEntry(appUserId, entry);
    const token = buildEntitlementFromState(appUserId, entry, nowMs);
    const label = planId === 'lifetime'
      ? 'LeafPulse Pro Lifetime unlocked (Preview Sandbox).'
      : (planId === 'annual'
        ? '7-Day Pro Annual Free Trial started.'
        : 'LeafPulse Pro Monthly activated (Preview Sandbox).');
    return res.json({ ok: true, token, message: label });
  });

  app.post('/api/billing/restore', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!enforceBillingRateLimit(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const appUserId = sanitizeAppUserId(body.appUserId);
    if (!appUserId) {
      return res.status(400).json({ ok: false, error: 'Invalid appUserId.' });
    }

    let entry = serverEntitlementStore.get(appUserId) || null;
    const liveRc = await queryRevenueCatRestSubscriber(appUserId);
    if (liveRc) {
      entry = { ...(entry || {}), ...liveRc };
      setEntitlementEntry(appUserId, entry);
    }
    const token = buildEntitlementFromState(appUserId, entry);
    return res.json({
      ok: true,
      token,
      message: token.payload.isPro
        ? 'LeafPulse Pro purchase restored and verified.'
        : 'No active Pro purchase found on this account yet.'
    });
  });

  app.post('/api/billing/link-identity', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!enforceBillingRateLimit(req, res)) return;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawEmail = String(body.email || '').trim().toLowerCase();
    const nextUserId = deriveCrossPlatformUserId(rawEmail);
    if (!nextUserId) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
    }

    const prevId = sanitizeAppUserId(body.previousAppUserId);
    const hasVerifiedPrevToken = Boolean(
      prevId &&
      verifySignedEntitlementToken(body.currentToken) &&
      sanitizeAppUserId(body.currentToken?.payload?.appUserId) === prevId
    );
    const prevEntry = hasVerifiedPrevToken ? serverEntitlementStore.get(prevId) : null;
    const existingTarget = serverEntitlementStore.get(nextUserId) || null;
    const emailMask = maskEmail(rawEmail);

    let merged = existingTarget || (prevEntry?.isPro ? { ...prevEntry } : { isPro: false, planType: 'none', source: 'linked' });
    if (prevEntry?.isPro && !existingTarget?.isPro) {
      merged = { ...prevEntry };
    }
    merged = { ...merged, linkedEmailMask: emailMask, updatedAt: Date.now() };

    const liveRc = await queryRevenueCatRestSubscriber(nextUserId);
    if (liveRc && liveRc.isPro) {
      merged = { ...merged, ...liveRc, linkedEmailMask: emailMask };
    }

    setEntitlementEntry(nextUserId, merged);
    const token = buildEntitlementFromState(nextUserId, merged);
    return res.json({
      ok: true,
      appUserId: nextUserId,
      linkedEmailMask: emailMask,
      token,
      message: `Synced with ${emailMask} via RevenueCat.`
    });
  });

  app.post('/api/billing/webhook', (req, res) => {
    const authCheck = verifyRevenueCatWebhookAuth(req.headers.authorization);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ ok: false, error: authCheck.error });
    }
    const event = req.body?.event;
    const outcome = applyRevenueCatWebhookEvent(event);
    if (!outcome.ok) {
      return res.status(400).json({ ok: false, error: outcome.error });
    }
    return res.status(200).json({ ok: true });
  });
}
