// LeafMind Tool Belt — small deterministic specialist tools the engine calls before
// falling back to retrieval. Each tool returns null (not applicable) or
// { tool, headline, bullets[], evidence[], sourceIds[] }.

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

// ---------- 1. Safe arithmetic calculator (shunting-yard, no eval) ----------
const FUNCS = { sqrt: Math.sqrt, ln: Math.log, log: Math.log10, exp: Math.exp, abs: Math.abs };

export function evaluateExpression(expr) {
  const src = String(expr).toLowerCase().replace(/×|x(?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  const tokens = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|sqrt|ln|log|exp|abs|pi|[-+*/^%()]/g);
  if (!tokens || tokens.join('') !== src) return null;
  const out = [];
  const ops = [];
  const prec = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3, 'u-': 4 };
  const rightAssoc = { '^': true, 'u-': true };
  let prev = null;
  for (const t of tokens) {
    if (/^[\d.]/.test(t)) out.push(parseFloat(t));
    else if (t === 'pi') out.push(Math.PI);
    else if (FUNCS[t]) ops.push(t);
    else if (t === '(') ops.push(t);
    else if (t === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') out.push(ops.pop());
      if (!ops.length) return null;
      ops.pop();
      if (ops.length && FUNCS[ops[ops.length - 1]]) out.push(ops.pop());
    } else {
      let op = t;
      if (op === '-' && (prev === null || (prev !== ')' && !/^[\d.]|pi/.test(prev)))) op = 'u-';
      while (ops.length) {
        const top = ops[ops.length - 1];
        if (top === '(' || FUNCS[top]) break;
        if (prec[top] > prec[op] || (prec[top] === prec[op] && !rightAssoc[op])) out.push(ops.pop());
        else break;
      }
      ops.push(op);
    }
    prev = t;
  }
  while (ops.length) {
    const o = ops.pop();
    if (o === '(') return null;
    out.push(o);
  }
  const st = [];
  for (const t of out) {
    if (typeof t === 'number') st.push(t);
    else if (FUNCS[t]) { if (!st.length) return null; st.push(FUNCS[t](st.pop())); }
    else if (t === 'u-') { if (!st.length) return null; st.push(-st.pop()); }
    else {
      const b = st.pop(); const a = st.pop();
      if (a === undefined || b === undefined) return null;
      st.push(t === '+' ? a + b : t === '-' ? a - b : t === '*' ? a * b : t === '/' ? a / b : t === '%' ? a % b : Math.pow(a, b));
    }
  }
  return st.length === 1 && Number.isFinite(st[0]) ? st[0] : null;
}

function calculatorTool(q) {
  const m = q.match(/(?:calc(?:ulate)?|what(?:'s| is)|compute|=)?\s*([-+*/^%().\d\s×÷x]*\d[-+*/^%().\d\s×÷x]*(?:\s*(?:sqrt|ln|log|exp)\s*\([^)]*\))?)\s*\??$/i);
  if (!m) return null;
  const expr = m[1].trim();
  if (!/[-+*/^×÷]/.test(expr.replace(/^-/, '')) || !/\d\s*[-+*/^×÷x]\s*[\d(]/.test(expr)) return null;
  const v = evaluateExpression(expr);
  if (v === null) return null;
  return { tool: 'Calculator', headline: `${expr} = ${Number(v.toPrecision(8))}`, bullets: [], evidence: ['Tool: Calculator'], sourceIds: [] };
}

// ---------- 2. Unit converter ----------
function unitTool(q) {
  const m = q.match(/(-?\d+(?:\.\d+)?)\s*(km|kilometers?|mi|miles?|°?c|celsius|°?f|fahrenheit|kwh\/100\s*km|wh\/mi|mi\/kwh|km\/kwh|psi|bar|kpa)\s*(?:to|in|->|into)\s*(km|kilometers?|mi|miles?|°?c|celsius|°?f|fahrenheit|kwh\/100\s*km|wh\/mi|mi\/kwh|km\/kwh|psi|bar|kpa)\b/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const norm = (u) => {
    u = u.toLowerCase().replace(/\s+/g, '').replace('°', '');
    if (/^(km|kilometers?)$/.test(u)) return 'km';
    if (/^(mi|miles?)$/.test(u)) return 'mi';
    if (/^(c|celsius)$/.test(u)) return 'c';
    if (/^(f|fahrenheit)$/.test(u)) return 'f';
    return u;
  };
  const a = norm(m[2]); const b = norm(m[3]);
  const conv = {
    'km>mi': x => x / 1.609344, 'mi>km': x => x * 1.609344,
    'c>f': x => x * 9 / 5 + 32, 'f>c': x => (x - 32) * 5 / 9,
    'mi/kwh>wh/mi': x => 1000 / x, 'wh/mi>mi/kwh': x => 1000 / x,
    'mi/kwh>km/kwh': x => x * 1.609344, 'km/kwh>mi/kwh': x => x / 1.609344,
    'kwh/100km>wh/mi': x => x * 16.09344, 'wh/mi>kwh/100km': x => x / 16.09344,
    'mi/kwh>kwh/100km': x => 100 / (x * 1.609344), 'kwh/100km>mi/kwh': x => 100 / (x * 1.609344),
    'psi>bar': x => x / 14.5038, 'bar>psi': x => x * 14.5038, 'psi>kpa': x => x * 6.89476, 'kpa>psi': x => x / 6.89476
  }[`${a}>${b}`];
  if (!conv) return null;
  return { tool: 'Unit Converter', headline: `${v} ${m[2]} = ${r2(conv(v))} ${m[3]}`, bullets: [], evidence: ['Tool: Units'], sourceIds: [] };
}

// ---------- 3. Electrochemistry calculator ----------
const CELLS_SERIES = 96;
// Pack-level OCV (per cell) vs SOC for Leaf LMO/NMC blend (AESC). Approximate rest OCV.
const OCV_TABLE = [[3.30, 0], [3.55, 5], [3.65, 10], [3.72, 20], [3.77, 30], [3.82, 40], [3.86, 50], [3.91, 60], [3.97, 70], [4.04, 80], [4.11, 90], [4.16, 95], [4.20, 100]];

export function ocvToSoc(cellV) {
  if (cellV <= OCV_TABLE[0][0]) return 0;
  for (let i = 1; i < OCV_TABLE.length; i++) {
    const [v1, s1] = OCV_TABLE[i];
    const [v0, s0] = OCV_TABLE[i - 1];
    if (cellV <= v1) return s0 + (s1 - s0) * (cellV - v0) / (v1 - v0);
  }
  return 100;
}

function electrochemTool(q, ctx) {
  const n = (re) => { const m = q.match(re); return m ? parseFloat(m[1]) : null; };
  const ah = n(/(\d+(?:\.\d+)?)\s*ah\b/i);
  const volts = n(/(\d+(?:\.\d+)?)\s*v(?:olts?)?\b(?!\s*\/)/i);
  const mohm = n(/(\d+(?:\.\d+)?)\s*(?:m\s*ohms?|mΩ|milliohms?)/i);
  const amps = n(/(\d+(?:\.\d+)?)\s*(?:a|amps?)\b/i);
  const kw = n(/(\d+(?:\.\d+)?)\s*kw\b(?!h)/i);
  const mv = n(/(\d{4})\s*mv\b/i);
  const bullets = [];
  const src = ['nissan_aze0_fsm', 'jps_ic_dqdv'];

  // a) Internal resistance sag & I²R heat
  if (mohm !== null && (amps !== null || kw !== null)) {
    const packR = /cell/.test(q) ? (mohm / 1000) * CELLS_SERIES : mohm / 1000;
    const nomV = volts ?? 360;
    const I = amps ?? (kw * 1000) / nomV;
    const dV = I * packR;
    const heat = I * I * packR;
    return {
      tool: 'Electrochem',
      headline: `Sag ${r1(dV)} V pack (${Math.round((dV / CELLS_SERIES) * 1000)} mV/cell) and ${Math.round(heat)} W heat at ${r1(I)} A through ${r2(packR * 1000)} mΩ.`,
      bullets: [
        'V_sag = I × R_pack; P_heat = I² × R_pack.',
        `Cell floor 3.05 V hits when OCV/cell − ${Math.round((dV / CELLS_SERIES) * 1000)} mV < 3050 mV.`,
        `Usable power ceiling ≈ ${Math.round(((nomV - CELLS_SERIES * 3.05) / packR) * CELLS_SERIES * 3.05 / 1000)} kW before cutoff.`
      ],
      evidence: ['Tool: Electrochem', `R ${r2(packR * 1000)} mΩ`, `I ${r1(I)} A`],
      sourceIds: src
    };
  }
  // b) Energy from Ah × V
  if (ah !== null && /(kwh|energy|how much|capacity)/.test(q)) {
    const V = volts ?? 360;
    const kwh = (ah * V) / 1000;
    const soh66 = (ah / 66.0) * 100;
    const soh80 = (ah / 80.0) * 100;
    const soh115 = (ah / 115.0) * 100;
    return {
      tool: 'Electrochem',
      headline: `${ah} Ah × ${V} V = ${r2(kwh)} kWh gross.`,
      bullets: [
        `As SOH: ${r1(soh66)}% of 24 kWh (66 Ah) · ${r1(soh80)}% of 30 kWh (80 Ah) · ${r1(soh115)}% of 40 kWh (115 Ah).`,
        'Usable ≈ gross × 0.92 after top/bottom buffers.'
      ],
      evidence: ['Tool: Electrochem', `${ah} Ah`],
      sourceIds: src
    };
  }
  // c) Cell voltage → SOC
  if ((mv !== null || (volts !== null && volts < 4.5) || (volts !== null && volts > 250)) && /(soc|charge|percent|what.*mean|cell)/.test(q)) {
    const cellV = mv !== null ? mv / 1000 : (volts > 250 ? volts / CELLS_SERIES : volts);
    const soc = ocvToSoc(cellV);
    return {
      tool: 'Electrochem',
      headline: `${r2(cellV)} V/cell (${r1(cellV * CELLS_SERIES)} V pack) ≈ ${Math.round(soc)}% SOC at rest.`,
      bullets: ['OCV lookup valid after 30+ min rest; under load add I×R back before reading.', 'Below 3.30 V/cell = 0% usable; LBC enforces Turtle near 3.05 V under load.'],
      evidence: ['Tool: OCV Table'],
      sourceIds: src
    };
  }
  // d) Charge time
  const fromTo = q.match(/(\d{1,3})\s*%?\s*(?:to|-|→)\s*(\d{1,3})\s*%/);
  if (fromTo && /(charg|how long|time)/.test(q)) {
    const a = parseFloat(fromTo[1]); const b = parseFloat(fromTo[2]);
    const pack = ctx.capKwh ?? 21.3;
    const chgKw = kw ?? (/(l1|120\s*v|level 1)/.test(q) ? 1.3 : /(chademo|dcfc|fast|l3)/.test(q) ? 40 : 6.0);
    const eff = chgKw <= 1.5 ? 0.80 : chgKw <= 7.2 ? 0.88 : 0.93;
    let hrs = ((b - a) / 100) * pack / (chgKw * eff);
    if (chgKw >= 20 && b > 80) hrs += ((b - Math.max(80, a)) / 100) * pack / (chgKw * 0.4 * eff) - ((b - Math.max(80, a)) / 100) * pack / (chgKw * eff);
    return {
      tool: 'Electrochem',
      headline: `${a}% → ${b}% on ${chgKw} kW: ~${hrs >= 1 ? r1(hrs) + ' h' : Math.round(hrs * 60) + ' min'} (${r1(((b - a) / 100) * pack)} kWh into a ${pack} kWh pack).`,
      bullets: [`Wall-to-pack efficiency ${Math.round(eff * 100)}%.`, chgKw >= 20 ? 'CHAdeMO tapers ~60% above 80% SOC; above 115°F pack temp Rapidgate cuts rate further.' : 'AC charging stays near-flat to ~95% SOC.'],
      evidence: ['Tool: Charge Time', `${pack} kWh`],
      sourceIds: ['sae_j1772_chademo']
    };
  }
  // e) Arrhenius heat-aging multiplier
  const tF = n(/(-?\d+(?:\.\d+)?)\s*(?:°\s*)?f\b/i);
  if (tF !== null && /(aging|age|degrad|arrhenius|heat|life)/.test(q)) {
    const dC = (tF - 77) * 5 / 9;
    const mult = Math.pow(2, dC / 10);
    return {
      tool: 'Electrochem',
      headline: `Calendar fade at ${tF}°F ≈ ${r2(mult)}× the 77°F rate (Arrhenius, doubles per +10°C).`,
      bullets: [`Example: 2.0%/yr baseline → ${r1(2.0 * mult)}%/yr at ${tF}°F average pack temp.`, 'Passively cooled Leaf packs track ambient +5–15°F after driving/DCFC.'],
      evidence: ['Tool: Arrhenius'],
      sourceIds: ['jps_ic_dqdv', 'recurrent_leaf_guide']
    };
  }
  return null;
}

// ---------- 4. Degradation forecaster ----------
const GEN_BANDS = [
  { id: 'ze0', label: '2011-12 ZE0 24 kWh (original LMO)', yrs: [2011, 2012], mild: 3.1, hot: 5.5, capKwh: 21.3 },
  { id: 'aze0_24', label: '2013-14 AZE0 24 kWh', yrs: [2013, 2014], mild: 2.8, hot: 4.5, capKwh: 21.3 },
  { id: 'lizard', label: '2015-16 Lizard 24 kWh', yrs: [2015, 2016], mild: 1.9, hot: 2.8, capKwh: 21.3 },
  { id: 'aze0_30', label: '2016-17 30 kWh', yrs: [2016, 2017], mild: 3.5, hot: 5.0, capKwh: 28.0 },
  { id: 'ze1_40', label: '2018+ ZE1 40 kWh', yrs: [2018, 2026], mild: 1.9, hot: 2.6, capKwh: 37.0 },
  { id: 'ze1_62', label: '2019+ ZE1 62 kWh (Plus)', yrs: [2019, 2026], mild: 1.8, hot: 2.4, capKwh: 56.0 }
];

function pickBand(q, year, packKwh) {
  if (/lizard/.test(q)) return GEN_BANDS[2];
  if (packKwh === 62 || /\b(e\+|plus|62)\b/.test(q)) return GEN_BANDS[5];
  if (packKwh === 30 || /\b30\s*kwh\b/.test(q)) return GEN_BANDS[3];
  if (packKwh === 40 || /\bze1\b/.test(q)) return GEN_BANDS[4];
  if (/\bze0\b/.test(q)) return GEN_BANDS[0];
  if (year) return GEN_BANDS.find(b => year >= b.yrs[0] && year <= b.yrs[1]) || null;
  return null;
}

export function forecastDegradation({ year = null, sohPct = null, packKwh = null, q = '', nowYear = new Date().getFullYear(), hot = false }) {
  const band = pickBand(q, year, packKwh);
  if (!band) return null;
  const baseRate = hot ? band.hot : band.mild;
  const age = year ? Math.max(0.5, nowYear - year) : null;
  const observed = (sohPct !== null && age) ? (100 - sohPct) / age : null;
  const rate = observed !== null ? observed * 0.8 : baseRate; // fade flattens ~20% after year 8
  const start = sohPct ?? (age ? Math.max(20, 100 - baseRate * age) : 100);
  const proj = [1, 3, 5].map(y => Math.max(5, Math.round(start - rate * y)));
  const bars = (s) => s >= 85 ? 12 : Math.max(0, Math.min(11, Math.floor((s - 85) / 6.25) + 12));
  return { band, baseRate, observed, rate, start, proj, bars, age };
}

function sohPctMissing(slots, ctx) { return !slots.hasExplicitSoh && !(ctx.snap && ctx.snap.soh); }

function degradationTool(q, slots, ctx) {
  if (/(can't use|cannot use|unusable|too low to (?:drive|use)|when .* (?:so low|retire|end of)|years left)/.test(q) && (ctx.snap?.soh != null || slots.hasExplicitSoh)) return null;
  if (/\b(hx|sag|mv|tamper|reset|fraud|fake bar)\b/.test(q)) return null;
  if (!/(degrad|fade|lose|losing|loss|how fast|how long.*(last|battery)|per year|%\/yr|forecast|project|future|years left|lizard|wear)/.test(q) && !(slots.year && slots.hasExplicitSoh && !/(mile|range|far|how many|make it|trip|winter|highway)/.test(q))) return null;
  const hot = /(hot|arizona|phoenix|texas|florida|desert|heat)/.test(q);
  const f = forecastDegradation({ year: slots.year, sohPct: slots.hasExplicitSoh ? slots.sohPct : (ctx.snap?.soh ?? null), packKwh: slots.packKwh, q, hot });
  if (!f) {
    if (!/(degrad|fade|how fast)/.test(q) || /(issue|problem|symptom|fix)/.test(q)) return null;
    return {
      tool: 'Degradation Model',
      headline: 'Leaf SOH loss by pack (mild / hot climate, %/yr):',
      bullets: GEN_BANDS.slice(0, 5).map(b => `${b.label}: ${b.mild} / ${b.hot}`).slice(0, 3).concat([`${GEN_BANDS[4].label}: ${GEN_BANDS[4].mild} / ${GEN_BANDS[4].hot}; 30 kWh early packs: ${GEN_BANDS[3].mild}–9.9 at year 2.`]),
      evidence: ['Tool: Degradation', 'NZ 283-car study'],
      sourceIds: ['nz_flux_283_leafs', 'recurrent_leaf_guide', 'pushevs_24v30']
    };
  }
  const nextSteps = [
    'Read SOH, Hx and Ah over OBD (Cells tab) — bars hide ±6% SOH.',
    'Keep pack under 95°F: shade/garage parking, no back-to-back DCFC.',
    'Store at 30–80% SOC when parked for days; charge to 100% only before driving.',
    f.start < 60 ? 'Below 60% SOH: price a replacement (24→40 kWh swap) or plan short-hop use only.' : 'Log SOH monthly here; LeafMind fits your real %/yr slope vs fleet norm.'
  ];
  if (sohPctMissing(slots, ctx) && !slots.year) {
    const b = f.band;
    return {
      tool: 'Degradation Model',
      headline: `${b.label}: ~${b.mild}%/yr mild climate, ~${b.hot}%/yr hot climate.`,
      bullets: [
        `Typical SOH by age (mild/hot): 5 yr ${Math.round(100 - b.mild * 5)}/${Math.round(100 - b.hot * 5)}% · 10 yr ${Math.round(100 - b.mild * 10 * 0.9)}/${Math.round(100 - b.hot * 10 * 0.9)}%.`,
        'Fade slows ~20% after year 8 as calendar aging flattens.',
        'Give year + SOH (e.g. "2015 72%") for your car\'s own slope and 5-yr forecast.'
      ],
      evidence: ['Tool: Degradation'],
      sourceIds: ['nz_flux_283_leafs', 'recurrent_leaf_guide', 'pushevs_24v30'],
      nextSteps
    };
  }
  const usable = r1(f.band.capKwh * f.start / 100);
  const rangeLo = Math.round(usable * 3.0);
  const rangeHi = Math.round(usable * 4.0);
  const bullets = [];
  if (f.observed !== null) {
    const verdict = f.observed > f.band.hot ? 'faster than hot-climate norm — suspect heat abuse, DCFC-heavy use, or weak modules'
      : f.observed > f.band.mild ? 'between mild and hot-climate norms' : 'better than typical';
    bullets.push(`Observed ${r1(f.observed)}%/yr over ${f.age} yr vs ${f.band.mild}%/yr mild / ${f.band.hot}%/yr hot norm — ${verdict}.`);
  } else {
    bullets.push(`Typical loss for this pack: ${f.band.mild}%/yr mild, ${f.band.hot}%/yr hot climate.`);
  }
  bullets.push(`Forecast SOH: 1 yr ${f.proj[0]}% · 3 yr ${f.proj[1]}% · 5 yr ${f.proj[2]}% (${f.bars(f.proj[2])} bars).`);
  bullets.push(`Now: ~${usable} kWh usable ≈ ${rangeLo}–${rangeHi} mi mild-weather range${f.start < 50 ? '; below 50% SOH price as a pack-replacement candidate' : ''}.`);
  return {
    tool: 'Degradation Model',
    headline: `${f.band.label}${f.start !== 100 ? ` at ${Math.round(f.start)}% SOH` : ''}: projected ${r1(f.rate)}%/yr loss.`,
    bullets,
    evidence: ['Tool: Degradation', `${usable} kWh usable`, `${f.bars(f.start)} Bars`],
    sourceIds: ['nz_flux_283_leafs', 'recurrent_leaf_guide', 'plugin_america_2012'],
    hypOverride: { capKwh: usable },
    nextSteps
  };
}

// ---------- 5. Weather-aware range ----------
export function weatherRangeFactor(tempF, precipMm = 0, windMph = 0) {
  let f = 1.0;
  if (tempF < 70) f -= Math.min(0.5, (70 - tempF) * 0.0075); // 32F → ~0.72, 10F → ~0.55
  if (tempF > 90) f -= Math.min(0.25, (tempF - 90) * 0.012);
  if (precipMm > 0.2) f -= Math.min(0.30, 0.10 + precipMm * 0.03);
  if (windMph > 10) f -= Math.min(0.15, (windMph - 10) * 0.006);
  return Math.max(0.35, f);
}

function weatherRangeTool(q, slots, ctx) {
  if (!/(today|weather|rain|snow|wind|forecast|outside|right now|conditions)/.test(q) || !/(range|miles|far|get|make it|trip)/.test(q)) return null;
  if (/\b(heat pump|ptc|heater|failure risk|precautions?|what fails first|why is my .* draining)\b/.test(q)) return null;
  const w = ctx.weather || null;
  const tempF = w?.tempF ?? slots.tempF ?? ctx.ambientF ?? null;
  if (tempF === null) {
    return {
      tool: 'Weather Range',
      headline: 'No local weather yet — enable location (or say the temperature, e.g. "range at 35°F in rain").',
      bullets: ['Rain costs 15–35% efficiency; 32°F keeps ~78% of mild range; >95°F costs 17–25%.'],
      evidence: ['Tool: Weather'],
      sourceIds: ['recurrent_leaf_guide', 'leaf_owner_field_logs']
    };
  }
  const precip = w?.precipMm ?? (/(heavy rain|downpour|pouring)/.test(q) ? 4 : /(rain|wet)/.test(q) ? 1 : /snow/.test(q) ? 3 : 0);
  const wind = w?.windMph ?? 0;
  const factor = weatherRangeFactor(tempF, precip, wind);
  const socPct = slots.socPct ?? ctx.snap?.soc ?? 100;
  const capKwh = ctx.capKwh ?? 21.3;
  const usable = Math.max(0, capKwh * socPct / 100 - 1.2);
  const baseEff = ctx.learnedEff ?? 3.8;
  const eff = baseEff * factor;
  const miles = Math.round(usable * eff);
  const parts = [`${Math.round(tempF)}°F`];
  if (precip > 0.2) parts.push(`${r1(precip)} mm/h precip`);
  if (wind > 10) parts.push(`${Math.round(wind)} mph wind`);
  return {
    tool: 'Weather Range',
    headline: `Today (${parts.join(', ')}): ~${miles} mi from ${socPct}% SOC at ${r1(eff)} mi/kWh (${Math.round((1 - factor) * 100)}% weather penalty).`,
    bullets: [
      `Basis: ${r1(usable)} kWh above reserve × ${r1(baseEff)} mi/kWh mild-weather rate × ${r2(factor)} weather factor.`,
      precip > 0.2 ? 'Wet roads: drop 5–10 mph; standing water adds rolling drag.' : tempF < 45 ? 'Preheat on the plug; seat heaters use ~75 W vs ~3 kW cabin heat.' : 'Mild conditions: aero dominates — 55 mph beats 65 mph by ~18–22% range.',
      w?.source ? `Weather: ${w.source}${w.place ? ' · ' + w.place : ''}.` : 'Weather from your query.'
    ],
    evidence: ['Tool: Weather Range', `${capKwh} kWh pack`],
    nextSteps: ['Precondition cabin while plugged in.', 'Use ECO + B mode; hold 55 mph in rain or cold.', 'Keep a 15% arrival buffer when weather penalty exceeds 25%.'],
    sourceIds: ['recurrent_leaf_guide', 'leaf_owner_field_logs']
  };
}

// Online weather fetch (Open-Meteo, no API key). UI calls this before asking.
export async function fetchLocalWeather(lat, lon, timeoutMs = 3500) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof fetch !== 'function') return null;
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tm = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,precipitation,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph`;
    const res = await fetch(url, ac ? { signal: ac.signal } : {});
    if (!res.ok) return null;
    const j = await res.json();
    const c = j.current || {};
    return { tempF: c.temperature_2m, precipMm: c.precipitation ?? 0, windMph: c.wind_speed_10m ?? 0, source: 'Open-Meteo live', ts: Date.now() };
  } catch (e) {
    return null;
  } finally {
    if (tm) clearTimeout(tm);
  }
}

export const LEAFMIND_TOOLS = ['Calculator', 'Unit Converter', 'Electrochem', 'Degradation Model', 'Weather Range'];

export function runLeafMindTools(rawQuery, slots = {}, ctx = {}) {
  const q = String(rawQuery || '').toLowerCase();
  return unitTool(q) || calculatorTool(q) || weatherRangeTool(q, slots, ctx) || electrochemTool(q, ctx) || degradationTool(q, slots, ctx) || null;
}
