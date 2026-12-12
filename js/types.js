// @ts-check
/**
 * Shared JSDoc domain type contracts and lightweight runtime schema validators
 * for LeafPulse OBD telemetry, appearance state, billing entitlements, and native shortcuts.
 */

/**
 * @typedef {Object} CellPackStats
 * @property {number} count Number of active cell pairs (typically 96)
 * @property {number} minMv Lowest cell voltage in millivolts
 * @property {number} maxMv Highest cell voltage in millivolts
 * @property {number} avgMv Mean cell voltage in millivolts
 * @property {number} deltaMv Spread between highest and lowest cell in millivolts
 * @property {number} [minCell] 1-based index of the lowest cell
 * @property {number} [maxCell] 1-based index of the highest cell
 */

/**
 * @typedef {Object} TelemetrySnapshot
 * @property {number} soc State of charge percentage (0-100)
 * @property {number} soh State of health percentage (0-120)
 * @property {number} hx Pack internal conductance / Hx percentage (0-120)
 * @property {number} ahr Pack capacity in Amp-hours
 * @property {number} packV Traction pack voltage in Volts
 * @property {number} packA Pack current in Amps (positive = discharge, negative = regen/charge)
 * @property {number} packKw Instantaneous pack power in kW
 * @property {number} [speedKph] Vehicle speed in km/h
 * @property {number} [odoKm] Odometer in km
 * @property {number} [auxV] 12V auxiliary battery voltage
 * @property {number} [qcCount] Quick-charge (CHAdeMO) counter
 * @property {number} [l1l2Count] L1/L2 AC charge counter
 * @property {number[]} [cells] 96 cell pair voltages in mV
 * @property {number[]} [temps] Battery module temperatures in Celsius
 * @property {CellPackStats} [cellStats] Derived pack cell summary
 */

/**
 * @typedef {Object} AppearanceState
 * @property {{ id: string, name: string, tier: 'free' | 'pro', accent: string, bg: string, textureUrl: string }} theme
 * @property {{ id: string, name: string, tier: 'pro', accent: string, particlePreset: string, textureUrl: string } | null} holiday
 * @property {'none' | 'calendar' | 'manual' | 'preview'} holidaySource
 * @property {boolean} isPreview
 * @property {number} previewRemainingSec
 * @property {string} particlePreset
 * @property {Record<string, string>} cssVars
 */

/**
 * @typedef {Object} BillingEntitlement
 * @property {boolean} isPro Whether Pro features are unlocked
 * @property {boolean} isTrial Whether entitlement is in an introductory trial period
 * @property {'free' | 'monthly' | 'annual' | 'lifetime'} planType Active plan tier
 * @property {boolean} inOfflineGrace Whether an offline cached entitlement is currently in 14-day grace
 * @property {number | null} expiresAt Epoch ms when entitlement expires, or null for lifetime/free
 * @property {string} statusLabel Human-readable badge/status text
 * @property {string | null} [linkedEmailMask] Masked sync email if cross-device sync is linked
 */

/**
 * @typedef {'connect' | 'health' | 'copilot' | 'service' | 'trip' | 'themes'} ShortcutAction
 */

/** @type {ReadonlySet<ShortcutAction>} */
export const VALID_SHORTCUT_ACTIONS = Object.freeze(new Set([
  'connect',
  'health',
  'copilot',
  'service',
  'trip',
  'themes'
]));

/** @type {ReadonlySet<string>} */
const VALID_PLAN_TYPES = Object.freeze(new Set(['free', 'monthly', 'annual', 'lifetime']));

/**
 * Runtime guard for native Android App Shortcut / PWA shortcut action names.
 * @param {unknown} value
 * @returns {value is ShortcutAction}
 */
export function isValidShortcutAction(value) {
  return typeof value === 'string' && VALID_SHORTCUT_ACTIONS.has(/** @type {ShortcutAction} */ (value));
}

/**
 * Validates a raw telemetry snapshot before persisting or feeding neural/UI layers.
 * Rejects NaN, Infinity, non-objects, and physically impossible bounds.
 * @param {unknown} snap
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateTelemetrySnapshot(snap) {
  /** @type {string[]} */
  const errors = [];
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) {
    return { ok: false, errors: ['Telemetry snapshot must be a plain object'] };
  }
  const s = /** @type {Record<string, unknown>} */ (snap);
  const checkRange = (key, min, max, required = true) => {
    const v = s[key];
    if (v === undefined || v === null) {
      if (required) errors.push(`Missing required telemetry field: ${key}`);
      return;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push(`Field ${key} must be a finite number`);
      return;
    }
    if (v < min || v > max) {
      errors.push(`Field ${key}=${v} out of physical bounds [${min}, ${max}]`);
    }
  };

  checkRange('soc', 0, 100, true);
  checkRange('soh', 0, 120, true);
  checkRange('hx', 0, 130, false);
  checkRange('ahr', 0, 250, false);
  checkRange('packV', 150, 500, true);
  checkRange('packA', -450, 450, false);
  checkRange('packKw', -180, 180, false);
  checkRange('speedKph', 0, 220, false);
  checkRange('auxV', 5, 18, false);

  if (s.cells !== undefined) {
    if (!Array.isArray(s.cells) || s.cells.length > 192) {
      errors.push('Field cells must be an array of at most 192 mV readings');
    } else {
      for (let i = 0; i < s.cells.length; i++) {
        const mv = s.cells[i];
        if (typeof mv !== 'number' || !Number.isFinite(mv) || mv < 1500 || mv > 4600) {
          errors.push(`Cell voltage cells[${i}]=${mv} out of bounds [1500, 4600] mV`);
          break;
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validates an evaluated billing entitlement object before applying Pro unlock state.
 * @param {unknown} ent
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateBillingEntitlement(ent) {
  /** @type {string[]} */
  const errors = [];
  if (!ent || typeof ent !== 'object' || Array.isArray(ent)) {
    return { ok: false, errors: ['Entitlement must be a plain object'] };
  }
  const e = /** @type {Record<string, unknown>} */ (ent);
  if (typeof e.isPro !== 'boolean') errors.push('isPro must be boolean');
  if (typeof e.isTrial !== 'boolean') errors.push('isTrial must be boolean');
  if (typeof e.inOfflineGrace !== 'boolean') errors.push('inOfflineGrace must be boolean');
  if (typeof e.planType !== 'string' || !VALID_PLAN_TYPES.has(e.planType)) {
    errors.push(`Invalid planType: ${String(e.planType)}`);
  }
  if (e.expiresAt !== null && e.expiresAt !== undefined && (typeof e.expiresAt !== 'number' || !Number.isFinite(e.expiresAt))) {
    errors.push('expiresAt must be a finite epoch ms number or null');
  }
  if (typeof e.statusLabel !== 'string' || !e.statusLabel.trim()) {
    errors.push('statusLabel must be a non-empty string');
  }
  return { ok: errors.length === 0, errors };
}
