// LeafPulse — Aggressive Strike-Force Bluetooth Reconnect Watchdog
// Optimized for 30–60s vehicle entry windows, highway RF drops, and background wake recovery.

import { state, uiHooks, isBleConnected } from './state.js';

export const STRIKE_BURST_DURATION_MS = 48000; // 48s intense boarding window
export const CRUISE_WATCH_DURATION_MS = 300000; // 5 min persistent watch before sentry

export function computeWatchdogSchedule({ elapsedMs = 0, mode = 'aggressive' } = {}) {
  const isAgg = mode !== 'standard';
  if (elapsedMs <= STRIKE_BURST_DURATION_MS) {
    return {
      phase: 'STRIKE_BURST',
      intervalMs: isAgg ? 1050 : 2500,
      connectTimeoutMs: isAgg ? 4500 : 8000,
      shouldPrimeScan: isAgg
    };
  }
  if (elapsedMs <= CRUISE_WATCH_DURATION_MS) {
    return {
      phase: 'CRUISE_WATCH',
      intervalMs: isAgg ? 3500 : 7500,
      connectTimeoutMs: isAgg ? 5200 : 9000,
      shouldPrimeScan: isAgg
    };
  }
  return {
    phase: 'PASSIVE_SENTRY',
    intervalMs: isAgg ? 11000 : 20000,
    connectTimeoutMs: isAgg ? 5500 : 9000,
    shouldPrimeScan: false
  };
}

export function createBleWatchdog(hooks = {}) {
  const timers = { loop: null };
  let active = false;
  let inFlight = false;
  let startedAtMs = 0;
  let burstBoostUntilMs = 0;
  let attemptCount = 0;
  let lastError = null;
  let lastAttemptMs = 0;

  const isConnectedFn = hooks.isConnected || isBleConnected;
  const connectFn = hooks.attemptConnect;
  const primeFn = hooks.primeScan;
  const onStateChange = hooks.onStateChange || ((s) => {
    state.watchdogStatus = s;
    uiHooks.renderContinuityStatus(s);
  });

  function snapshot(phaseOverride = null) {
    const now = Date.now();
    const effectiveElapsed = now < burstBoostUntilMs ? 0 : Math.max(0, now - startedAtMs);
    const sched = computeWatchdogSchedule({
      elapsedMs: effectiveElapsed,
      mode: state.reconnectMode || 'aggressive'
    });
    const phase = phaseOverride || (active ? sched.phase : 'IDLE');
    return {
      active,
      inFlight,
      phase,
      attempts: attemptCount,
      lastAttemptMs,
      lastError,
      intervalMs: sched.intervalMs,
      connectTimeoutMs: sched.connectTimeoutMs,
      shouldPrimeScan: sched.shouldPrimeScan
    };
  }

  function clearTimer() {
    if (timers.loop) {
      clearTimeout(timers.loop);
      timers.loop = null;
    }
  }

  function stop(reason = 'Stopped') {
    active = false;
    inFlight = false;
    clearTimer();
    lastError = reason === 'connected' ? null : lastError;
    onStateChange(snapshot('IDLE'));
  }

  async function runSingleStrike() {
    if (!active || inFlight) return;
    if (state.userManuallyDisconnected || state.bleMode !== 'auto') {
      stop('manual');
      return;
    }
    if (isConnectedFn()) {
      stop('connected');
      return;
    }

    const cur = snapshot();
    inFlight = true;
    attemptCount++;
    lastAttemptMs = Date.now();
    onStateChange({ ...cur, inFlight: true, attempts: attemptCount, lastAttemptMs });

    try {
      // Alternate active low-latency LE scan priming on misses so Android clears stale GATT caches quickly
      if (cur.shouldPrimeScan && typeof primeFn === 'function' && attemptCount % 2 === 1) {
        await primeFn().catch(() => false);
      }
      if (!active || state.userManuallyDisconnected || isConnectedFn()) return;

      if (typeof connectFn === 'function') {
        await connectFn({ timeoutMs: cur.connectTimeoutMs, attempt: attemptCount, phase: cur.phase });
      }

      if (isConnectedFn()) {
        stop('connected');
        return;
      }
    } catch (err) {
      lastError = err && err.message ? err.message : 'Waiting for OBD';
    } finally {
      inFlight = false;
    }

    if (active && !isConnectedFn() && !state.userManuallyDisconnected) {
      const next = snapshot();
      onStateChange(next);
      clearTimer();
      timers.loop = setTimeout(() => { runSingleStrike(); }, next.intervalMs);
    }
  }

  function start(reason = 'auto', immediate = true) {
    if (state.userManuallyDisconnected || state.bleMode !== 'auto') return snapshot('IDLE');
    if (isConnectedFn()) {
      stop('connected');
      return snapshot('IDLE');
    }
    const now = Date.now();
    if (!active) {
      active = true;
      startedAtMs = now;
      attemptCount = 0;
    }
    if (reason === 'drop' || reason === 'resume' || reason === 'motion_wake' || reason === 'manual_arm') {
      startedAtMs = now;
      burstBoostUntilMs = now + STRIKE_BURST_DURATION_MS;
    }
    onStateChange(snapshot());
    clearTimer();
    if (immediate) {
      // Defer microtask slightly so teardown completes before immediate strike
      timers.loop = setTimeout(() => { runSingleStrike(); }, 80);
    } else {
      const next = snapshot();
      timers.loop = setTimeout(() => { runSingleStrike(); }, next.intervalMs);
    }
    return snapshot();
  }

  function boostBurst(reason = 'motion_wake') {
    if (!active) return start(reason, true);
    startedAtMs = Date.now();
    burstBoostUntilMs = startedAtMs + STRIKE_BURST_DURATION_MS;
    if (!inFlight) {
      clearTimer();
      timers.loop = setTimeout(() => { runSingleStrike(); }, 100);
    }
    onStateChange(snapshot());
    return snapshot();
  }

  function notifyConnected() {
    stop('connected');
  }

  function getStatus() {
    return snapshot();
  }

  return {
    start,
    stop,
    boostBurst,
    notifyConnected,
    runSingleStrike,
    getStatus
  };
}
