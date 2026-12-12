// LeafPulse Pro — Curated Color Themes, Calendar-Triggered Holiday Packs & Non-Destructive Live Preview Engine
// Pure calculation core + zero-jank CSS RGB token applier (WCAG AA contrast & 60-30-10 budget compliant).

import { storageGet, storageSet } from './state.js';

export const THEME_STORAGE_KEY = 'lp_theme_prefs_v1';
export const PREVIEW_DURATION_MS = 12000;

export const COLOR_THEMES = Object.freeze({
  obsidian_pulse: {
    id: 'obsidian_pulse',
    name: 'Obsidian Pulse',
    subtitle: 'Factory emerald & laser cyan',
    materialLabel: 'Brushed Obsidian Titanium',
    textureUrl: './assets/themes/obsidian_pulse.webp',
    stageTextureOpacity: '0.24',
    tier: 'free',
    bg: '#04060a',
    bgRgb: '4, 6, 10',
    surface: 'rgba(16, 22, 34, 0.62)',
    surfaceHi: 'rgba(24, 33, 49, 0.78)',
    hairline: 'rgba(180, 224, 255, 0.13)',
    hairlineHi: 'rgba(140, 225, 255, 0.34)',
    accent: '#1fe886',
    accentRgb: '31, 232, 134',
    secondary: '#24d2ff',
    secondaryRgb: '36, 210, 255',
    ctaStart: '#0ea5e9',
    ctaEnd: '#2563eb',
    carFilter: 'none',
    particleIdle: '#10e8b8',
    swatches: ['#04060a', '#1fe886', '#24d2ff']
  },
  nismo_carbon: {
    id: 'nismo_carbon',
    name: 'Nismo Carbon',
    subtitle: 'Matte carbon & crimson needle',
    materialLabel: '2×2 Dry Forged Carbon',
    textureUrl: './assets/themes/nismo_carbon.webp',
    stageTextureOpacity: '0.32',
    tier: 'pro',
    bg: '#08090c',
    bgRgb: '8, 9, 12',
    surface: 'rgba(22, 23, 29, 0.68)',
    surfaceHi: 'rgba(32, 34, 43, 0.84)',
    hairline: 'rgba(255, 196, 204, 0.14)',
    hairlineHi: 'rgba(255, 92, 110, 0.38)',
    accent: '#ff3b52',
    accentRgb: '255, 59, 82',
    secondary: '#e2e8f0',
    secondaryRgb: '226, 232, 240',
    ctaStart: '#e11d48',
    ctaEnd: '#9f1239',
    carFilter: 'hue-rotate(192deg) saturate(1.16)',
    particleIdle: '#ff4d63',
    swatches: ['#08090c', '#ff3b52', '#cbd5e1']
  },
  midnight_cobalt: {
    id: 'midnight_cobalt',
    name: 'Midnight Cobalt',
    subtitle: 'Ariya deep navy & ice cobalt',
    materialLabel: 'Diamond-Cut Sapphire Alloy',
    textureUrl: './assets/themes/midnight_cobalt.webp',
    stageTextureOpacity: '0.26',
    tier: 'pro',
    bg: '#050914',
    bgRgb: '5, 9, 20',
    surface: 'rgba(14, 23, 44, 0.66)',
    surfaceHi: 'rgba(22, 35, 64, 0.82)',
    hairline: 'rgba(165, 216, 255, 0.15)',
    hairlineHi: 'rgba(96, 165, 250, 0.40)',
    accent: '#38bdf8',
    accentRgb: '56, 189, 248',
    secondary: '#818cf8',
    secondaryRgb: '129, 140, 248',
    ctaStart: '#2563eb',
    ctaEnd: '#4f46e5',
    carFilter: 'hue-rotate(34deg) saturate(1.15)',
    particleIdle: '#60a5fa',
    swatches: ['#050914', '#38bdf8', '#818cf8']
  },
  solar_desert: {
    id: 'solar_desert',
    name: 'Solar Desert',
    subtitle: 'Daylight slate & amber gold',
    materialLabel: 'Basalt & Satin Bronze',
    textureUrl: './assets/themes/solar_desert.webp',
    stageTextureOpacity: '0.28',
    tier: 'pro',
    bg: '#0b0d10',
    bgRgb: '11, 13, 16',
    surface: 'rgba(27, 25, 21, 0.68)',
    surfaceHi: 'rgba(39, 36, 29, 0.84)',
    hairline: 'rgba(253, 230, 138, 0.15)',
    hairlineHi: 'rgba(245, 158, 11, 0.40)',
    accent: '#f59e0b',
    accentRgb: '245, 158, 11',
    secondary: '#fcd34d',
    secondaryRgb: '252, 211, 77',
    ctaStart: '#d97706',
    ctaEnd: '#b45309',
    carFilter: 'hue-rotate(246deg) saturate(1.12)',
    particleIdle: '#fbbf24',
    swatches: ['#0b0d10', '#f59e0b', '#fcd34d']
  },
  sakura_neon: {
    id: 'sakura_neon',
    name: 'Sakura Neon',
    subtitle: 'Yokohama twilight rose & violet',
    materialLabel: 'Yokohama Pearl Lacquer',
    textureUrl: './assets/themes/sakura_neon.webp',
    stageTextureOpacity: '0.32',
    tier: 'pro',
    bg: '#080612',
    bgRgb: '8, 6, 18',
    surface: 'rgba(24, 18, 38, 0.66)',
    surfaceHi: 'rgba(35, 26, 54, 0.82)',
    hairline: 'rgba(249, 168, 212, 0.15)',
    hairlineHi: 'rgba(244, 114, 182, 0.38)',
    accent: '#f472b6',
    accentRgb: '244, 114, 182',
    secondary: '#c084fc',
    secondaryRgb: '192, 132, 252',
    ctaStart: '#db2777',
    ctaEnd: '#7c3aed',
    carFilter: 'hue-rotate(138deg) saturate(1.14)',
    particleIdle: '#f472b6',
    swatches: ['#080612', '#f472b6', '#c084fc']
  },
  lab_monochrome: {
    id: 'lab_monochrome',
    name: 'Lab Monochrome',
    subtitle: 'Clinical phosphor & titanium',
    materialLabel: 'CNC Bead-Blasted Titanium',
    textureUrl: './assets/themes/lab_monochrome.webp',
    stageTextureOpacity: '0.26',
    tier: 'pro',
    bg: '#07080a',
    bgRgb: '7, 8, 10',
    surface: 'rgba(20, 22, 26, 0.72)',
    surfaceHi: 'rgba(30, 33, 39, 0.86)',
    hairline: 'rgba(226, 232, 240, 0.15)',
    hairlineHi: 'rgba(241, 245, 249, 0.36)',
    accent: '#f1f5f9',
    accentRgb: '241, 245, 249',
    secondary: '#94a3b8',
    secondaryRgb: '148, 163, 184',
    ctaStart: '#475569',
    ctaEnd: '#1e293b',
    carFilter: 'grayscale(0.88) contrast(1.08)',
    particleIdle: '#e2e8f0',
    swatches: ['#07080a', '#f1f5f9', '#94a3b8']
  }
});

// Astronomical Lunar New Year dates (YYYY-MM-DD) for 2024–2036
const LUNAR_NEW_YEAR_DATES = Object.freeze({
  2024: [2, 10],
  2025: [1, 29],
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
  2031: [1, 23],
  2032: [2, 11],
  2033: [1, 31],
  2034: [2, 19],
  2035: [2, 8],
  2036: [1, 28]
});

export const HOLIDAY_PACKS = Object.freeze({
  winter_frost: {
    id: 'winter_frost',
    name: 'Winter Frost',
    windowLabel: 'Dec 15 – Jan 2',
    subtitle: 'Icy frost borders & gentle live snowfall',
    finishLabel: 'Crystalline Frost & Falling Snow',
    textureUrl: './assets/themes/holiday_winter_frost.webp',
    stageTextureOpacity: '0.36',
    tier: 'pro',
    accent: '#7dd3fc',
    accentRgb: '125, 211, 252',
    secondary: '#e2e8f0',
    secondaryRgb: '226, 232, 240',
    ctaStart: '#0284c7',
    ctaEnd: '#1d4ed8',
    carFilter: 'hue-rotate(24deg) saturate(1.08)',
    particlePreset: 'frost',
    particleColor: '#e0f2fe',
    swatches: ['#06101f', '#7dd3fc', '#e2e8f0']
  },
  lunar_spark: {
    id: 'lunar_spark',
    name: 'Lunar Spark',
    windowLabel: 'Lunar New Year (±5d)',
    subtitle: 'Crimson-gold kintsugi lacquer & rising embers',
    finishLabel: 'Urushi Lacquer & 24K Kintsugi',
    textureUrl: './assets/themes/holiday_lunar_spark.webp',
    stageTextureOpacity: '0.34',
    tier: 'pro',
    accent: '#fbbf24',
    accentRgb: '251, 191, 36',
    secondary: '#fb7185',
    secondaryRgb: '251, 113, 133',
    ctaStart: '#e11d48',
    ctaEnd: '#d97706',
    carFilter: 'hue-rotate(215deg) saturate(1.16)',
    particlePreset: 'embers',
    particleColor: '#fcd34d',
    swatches: ['#14070a', '#fbbf24', '#fb7185']
  },
  spring_sakura: {
    id: 'spring_sakura',
    name: 'Spring Sakura',
    windowLabel: 'Mar 20 – Apr 15',
    subtitle: 'Kyoto wet basalt, moss & drifting blossoms',
    finishLabel: 'Kyoto Basalt & Cherry Petals',
    textureUrl: './assets/themes/holiday_spring_sakura.webp',
    stageTextureOpacity: '0.35',
    tier: 'pro',
    accent: '#f9a8d4',
    accentRgb: '249, 168, 212',
    secondary: '#34d399',
    secondaryRgb: '52, 211, 153',
    ctaStart: '#ec4899',
    ctaEnd: '#059669',
    carFilter: 'hue-rotate(148deg) saturate(1.1)',
    particlePreset: 'petals',
    particleColor: '#fbcfe8',
    swatches: ['#100816', '#f9a8d4', '#34d399']
  },
  summer_solstice: {
    id: 'summer_solstice',
    name: 'Summer Solstice',
    windowLabel: 'Jun 20 – Jul 7',
    subtitle: 'Lush greenery border, breeze twitches & sun motes',
    finishLabel: 'Emerald Foliage & Sunbeams',
    textureUrl: './assets/themes/holiday_summer_solstice.webp',
    stageTextureOpacity: '0.36',
    tier: 'pro',
    accent: '#34d399',
    accentRgb: '52, 211, 153',
    secondary: '#facc15',
    secondaryRgb: '250, 204, 21',
    ctaStart: '#059669',
    ctaEnd: '#ca8a04',
    carFilter: 'hue-rotate(12deg) saturate(1.12)',
    particlePreset: 'solar',
    particleColor: '#86efac',
    swatches: ['#06140e', '#34d399', '#facc15']
  },
  harvest_ember: {
    id: 'harvest_ember',
    name: 'Harvest Ember',
    windowLabel: 'Oct 20 – Nov 2',
    subtitle: 'Charred autumn slate & tumbling maple leaves',
    finishLabel: 'Autumn Slate & Maple Patina',
    textureUrl: './assets/themes/holiday_harvest_ember.webp',
    stageTextureOpacity: '0.36',
    tier: 'pro',
    accent: '#fb923c',
    accentRgb: '251, 146, 60',
    secondary: '#f59e0b',
    secondaryRgb: '245, 158, 11',
    ctaStart: '#ea580c',
    ctaEnd: '#b45309',
    carFilter: 'hue-rotate(228deg) saturate(1.15)',
    particlePreset: 'harvest',
    particleColor: '#fdba74',
    swatches: ['#120a07', '#fb923c', '#f59e0b']
  }
});

export function getThemeCatalogList() {
  return Object.values(COLOR_THEMES);
}

export function getHolidayPackList() {
  return Object.values(HOLIDAY_PACKS);
}

/**
 * Pure calendar detector: returns matching holiday pack ID for a given Date (local calendar day), or null.
 */
export function detectCalendarHolidayPack(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;

  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  const day = d.getDate();

  // 1. Winter Frost: Dec 15 – Dec 31 OR Jan 1 – Jan 2
  if ((month === 12 && day >= 15) || (month === 1 && day <= 2)) {
    return HOLIDAY_PACKS.winter_frost;
  }

  // 2. Lunar Spark: ±5 days around astronomical Lunar New Year
  const lny = LUNAR_NEW_YEAR_DATES[year];
  if (lny) {
    const targetUtc = Date.UTC(year, lny[0] - 1, lny[1]);
    const curUtc = Date.UTC(year, month - 1, day);
    const diffDays = Math.round((curUtc - targetUtc) / 86400000);
    if (Math.abs(diffDays) <= 5) {
      return HOLIDAY_PACKS.lunar_spark;
    }
  }

  // 3. Spring Sakura: Mar 20 – Apr 15
  if ((month === 3 && day >= 20) || (month === 4 && day <= 15)) {
    return HOLIDAY_PACKS.spring_sakura;
  }

  // 4. Summer Solstice: Jun 20 – Jul 7
  if ((month === 6 && day >= 20) || (month === 7 && day <= 7)) {
    return HOLIDAY_PACKS.summer_solstice;
  }

  // 5. Harvest Ember: Oct 20 – Nov 2
  if ((month === 10 && day >= 20) || (month === 11 && day <= 2)) {
    return HOLIDAY_PACKS.harvest_ember;
  }

  return null;
}

export function defaultThemePrefs() {
  return {
    activeThemeId: 'obsidian_pulse',
    autoHolidayEnabled: true,
    holidayOverrideId: 'none', // 'none' | holiday pack id (year-round manual equip for Pro)
    holidayParticlesEnabled: true
  };
}

export function loadThemePrefs() {
  try {
    const raw = storageGet(THEME_STORAGE_KEY);
    if (!raw) return defaultThemePrefs();
    const parsed = JSON.parse(raw);
    const base = defaultThemePrefs();
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.activeThemeId === 'string' && COLOR_THEMES[parsed.activeThemeId]) {
        base.activeThemeId = parsed.activeThemeId;
      }
      if (typeof parsed.autoHolidayEnabled === 'boolean') {
        base.autoHolidayEnabled = parsed.autoHolidayEnabled;
      }
      if (typeof parsed.holidayOverrideId === 'string' && (parsed.holidayOverrideId === 'none' || HOLIDAY_PACKS[parsed.holidayOverrideId])) {
        base.holidayOverrideId = parsed.holidayOverrideId;
      }
      if (typeof parsed.holidayParticlesEnabled === 'boolean') {
        base.holidayParticlesEnabled = parsed.holidayParticlesEnabled;
      }
    }
    return base;
  } catch {
    return defaultThemePrefs();
  }
}

export function saveThemePrefs(prefs) {
  const clean = {
    activeThemeId: COLOR_THEMES[prefs?.activeThemeId] ? prefs.activeThemeId : 'obsidian_pulse',
    autoHolidayEnabled: prefs?.autoHolidayEnabled !== false,
    holidayOverrideId: (prefs?.holidayOverrideId && HOLIDAY_PACKS[prefs.holidayOverrideId]) ? prefs.holidayOverrideId : 'none',
    holidayParticlesEnabled: prefs?.holidayParticlesEnabled !== false
  };
  storageSet(THEME_STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

/**
 * Resolves the effective theme + holiday overlay given user preferences, Pro entitlement,
 * optional live preview state, and current Date.
 */
export function resolveActiveAppearance({
  prefs = defaultThemePrefs(),
  isPro = false,
  preview = null, // { kind: 'theme'|'holiday', id: string, expiresAt: number }
  now = new Date()
} = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  const calendarHoliday = detectCalendarHolidayPack(now instanceof Date ? now : new Date(nowMs));

  const previewActive = Boolean(
    preview &&
    preview.id &&
    (!preview.expiresAt || preview.expiresAt > nowMs) &&
    ((preview.kind === 'theme' && COLOR_THEMES[preview.id]) ||
     (preview.kind === 'holiday' && HOLIDAY_PACKS[preview.id]))
  );

  // Base color theme: Pro users can equip any theme; Free users fall back to Obsidian Pulse unless actively previewing
  let baseTheme = COLOR_THEMES[prefs?.activeThemeId] || COLOR_THEMES.obsidian_pulse;
  if (!isPro && baseTheme.tier === 'pro') {
    baseTheme = COLOR_THEMES.obsidian_pulse;
  }

  let activeHoliday = null;
  let holidaySource = 'none'; // 'none' | 'manual' | 'calendar' | 'preview'

  if (previewActive) {
    if (preview.kind === 'theme') {
      baseTheme = COLOR_THEMES[preview.id];
    } else if (preview.kind === 'holiday') {
      activeHoliday = HOLIDAY_PACKS[preview.id];
      holidaySource = 'preview';
    }
  } else if (isPro) {
    if (prefs?.holidayOverrideId && prefs.holidayOverrideId !== 'none' && HOLIDAY_PACKS[prefs.holidayOverrideId]) {
      activeHoliday = HOLIDAY_PACKS[prefs.holidayOverrideId];
      holidaySource = 'manual';
    } else if (prefs?.autoHolidayEnabled !== false && calendarHoliday) {
      activeHoliday = calendarHoliday;
      holidaySource = 'calendar';
    }
  }

  // Merge tokens: holiday pack tints accent/secondary/CTA/particles on top of base canvas
  const effectiveAccent = activeHoliday ? activeHoliday.accent : baseTheme.accent;
  const effectiveAccentRgb = activeHoliday ? activeHoliday.accentRgb : baseTheme.accentRgb;
  const effectiveSecondary = activeHoliday ? activeHoliday.secondary : baseTheme.secondary;
  const effectiveSecondaryRgb = activeHoliday ? activeHoliday.secondaryRgb : baseTheme.secondaryRgb;
  const effectiveCtaStart = activeHoliday ? activeHoliday.ctaStart : baseTheme.ctaStart;
  const effectiveCtaEnd = activeHoliday ? activeHoliday.ctaEnd : baseTheme.ctaEnd;
  const effectiveCarFilter = activeHoliday ? activeHoliday.carFilter : baseTheme.carFilter;
  const particlePreset = (activeHoliday && prefs?.holidayParticlesEnabled !== false)
    ? activeHoliday.particlePreset
    : 'none';
  const particleColor = activeHoliday ? activeHoliday.particleColor : baseTheme.particleIdle;

  const previewTargetName = previewActive
    ? (preview.kind === 'holiday' ? HOLIDAY_PACKS[preview.id].name : COLOR_THEMES[preview.id].name)
    : null;
  const previewRemainingSec = previewActive && preview.expiresAt
    ? Math.max(1, Math.ceil((preview.expiresAt - nowMs) / 1000))
    : 0;

  const effectiveTextureUrl = (activeHoliday && activeHoliday.textureUrl)
    ? activeHoliday.textureUrl
    : baseTheme.textureUrl;
  const effectiveTextureOpacity = (activeHoliday && activeHoliday.stageTextureOpacity)
    ? activeHoliday.stageTextureOpacity
    : (baseTheme.stageTextureOpacity || '0.24');

  return {
    theme: baseTheme,
    holiday: activeHoliday,
    holidaySource,
    calendarHoliday,
    isPreview: previewActive,
    previewKind: previewActive ? preview.kind : null,
    previewId: previewActive ? preview.id : null,
    previewTargetName,
    previewRemainingSec,
    particlePreset,
    particleColor,
    cssVars: {
      '--bg': baseTheme.bg,
      '--theme-bg-rgb': baseTheme.bgRgb,
      '--surface': baseTheme.surface,
      '--surface-hi': baseTheme.surfaceHi,
      '--hairline': baseTheme.hairline,
      '--hairline-hi': baseTheme.hairlineHi,
      '--theme-accent': effectiveAccent,
      '--theme-accent-rgb': effectiveAccentRgb,
      '--theme-secondary': effectiveSecondary,
      '--theme-secondary-rgb': effectiveSecondaryRgb,
      '--theme-cta-start': effectiveCtaStart,
      '--theme-cta-end': effectiveCtaEnd,
      '--theme-car-filter': effectiveCarFilter,
      '--theme-texture': effectiveTextureUrl ? `url("${effectiveTextureUrl}")` : 'none',
      '--theme-texture-opacity': effectiveTextureOpacity
    }
  };
}

/**
 * Applies resolved CSS custom properties and data attributes to documentElement / body in one batch.
 */
export function applyAppearanceToDom(resolved, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !resolved || !resolved.cssVars) return;
  const rootStyle = doc.documentElement?.style;
  if (rootStyle) {
    for (const [k, v] of Object.entries(resolved.cssVars)) {
      if (rootStyle.getPropertyValue(k) !== v) {
        rootStyle.setProperty(k, v);
      }
    }
  }
  if (doc.body) {
    doc.body.dataset.theme = resolved.theme.id;
    doc.body.dataset.holiday = resolved.holiday ? resolved.holiday.id : 'none';
    doc.body.dataset.themePreview = resolved.isPreview ? '1' : '0';
  }
  const themeMeta = typeof doc.querySelector === 'function' ? doc.querySelector('meta[name="theme-color"]') : null;
  if (themeMeta && resolved.theme?.bg && themeMeta.getAttribute('content') !== resolved.theme.bg) {
    themeMeta.setAttribute('content', resolved.theme.bg);
  }
}
