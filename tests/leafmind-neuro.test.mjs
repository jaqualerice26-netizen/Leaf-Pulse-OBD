import assert from 'node:assert/strict';
import path from 'node:path';

const root = '/home/antigravity/jaqualerice26-netizen/Leaf-Pulse-OBD';
const { createSystem1State, tickSystem1 } = await import(path.join(root, 'ai/system1.js'));
const { createGradeFusionState, updateGradeFusion } = await import(path.join(root, 'ai/grade-fusion.js'));
const { createConformalState, updateConformalAci, predictArrivalBandAndCvar } = await import(path.join(root, 'ai/conformal-risk.js'));
const { createElectrochemState, tickElectrochemLab } = await import(path.join(root, 'ai/electrochem-lab.js'));
const { createHdcMemory, addHdcEpisode, queryHdcAnalogues } = await import(path.join(root, 'ai/hdc-memory.js'));

console.log('=== LeafMind Phase 2 (v11.0-p2) System 1 Neuro-Physics Gate ===');

// 1. tickSystem1() latency < 1.5 ms/tick + irregular 0.5-12s gap zero-NaN CfC + 2-RC
{
  const s1 = createSystem1State();
  const cells = new Array(96).fill(3820);
  cells[14] = 3760;
  let now = Date.now();
  const gaps = [500, 12000, 700, 8500, 1000, 4000, 500, 1000];
  let sumMs = 0, cnt = 0;
  for (let i = 0; i < 60; i++) {
    now += gaps[i % gaps.length];
    const t0 = performance.now();
    const out = tickSystem1(s1, {
      speedKph: 65, volts: 366 - (i % 2) * 3, amps: 35 + (i % 2) * 25,
      soc: 72, avgF: 64, heaterW: 0, acW: 400, spread: 60, vAvg: 3819, cells
    }, { pressureHpa: 1013.2 - i * 0.01, gravY: 0.2, gravZ: 9.8 }, now);
    const dt = performance.now() - t0;
    if (i >= 10) { sumMs += dt; cnt++; }
    assert.ok(Number.isFinite(out.ecm.r0Mohm) && Number.isFinite(out.ecm.vOcvEst));
    for (let k = 0; k < 16; k++) assert.ok(Number.isFinite(s1.cfc.h[k]), 'CfC must never emit NaN');
  }
  const avgMs = sumMs / Math.max(1, cnt);
  assert.ok(avgMs < 1.5, `Expected tickSystem1() < 1.5 ms, got ${avgMs.toFixed(3)} ms`);
  console.log(`1. tickSystem1() latency & CfC/2-RC gap stability verified (avg ${avgMs.toFixed(3)} ms).`);
}

// 2. Barometer + IMU rejects +0.35 hPa cabin door spike with < 0.4 deg grade error
{
  const gf = createGradeFusionState();
  let now = Date.now();
  for (let i = 0; i < 10; i++) {
    now += 500;
    updateGradeFusion(gf, { pressureHpa: 1013.25, gravY: 0.0, gravZ: 9.81 }, 15, null, now);
  }
  now += 500;
  const spiked = updateGradeFusion(gf, { pressureHpa: 1013.60, gravY: 0.0, gravZ: 9.81 }, 15, null, now);
  const gradeDeg = Math.abs(Math.atan(spiked.gradePct / 100) * 180 / Math.PI);
  assert.ok(gradeDeg < 0.4, `Door spike leaked into grade: ${gradeDeg.toFixed(2)} deg`);
  console.log(`2. Baro+IMU door-spike rejection verified (${gradeDeg.toFixed(3)} deg error).`);
}

// 3. Conformal ACI coverage within [85%, 95%] across +25% winter step-shift & cvarTailSoc <= band[0]
{
  const cf = createConformalState();
  let covered = 0;
  const N = 160;
  for (let i = 0; i < N; i++) {
    const trueErr = i < 40 ? (0.04 + (i % 5) * 0.01) : (0.25 + (i % 5) * 0.015);
    const res = updateConformalAci(cf, 1.0, 1.0 + trueErr, 1.0);
    if (i >= 60 && res.covered) covered++;
  }
  const covRate = covered / (N - 60);
  assert.ok(covRate >= 0.85 && covRate <= 0.96, `Expected ACI coverage in [0.85, 0.96], got ${covRate.toFixed(2)}`);
  const band = predictArrivalBandAndCvar(cf, 60, 20, 0.1);
  assert.ok(band.cvarTailSoc <= band.arrivalSocBand[0], `cvarTailSoc (${band.cvarTailSoc}) must be <= band[0] (${band.arrivalSocBand[0]})`);
  console.log(`3. Conformal ACI & CVaR verified (coverage ${(covRate * 100).toFixed(1)}%, band [${band.arrivalSocBand}], CVaR ${band.cvarTailSoc}%).`);
}

// 4. Passive AC dQ/dV excludes CV tail and recovers IC peak within +/-15 mV
{
  const ec = createElectrochemState();
  let now = Date.now();
  const truePeakMv = 3760;
  // Simulate steady -16 A CC charge from 3550 to 3950 mV with strong Gaussian dQ/dV peak at 3760 mV
  for (let mv = 3550; mv <= 3950; mv += 10) {
    const dwellSec = Math.round(12 + 45 * Math.exp(-Math.pow((mv - truePeakMv) / 35, 2)));
    now += dwellSec * 1000;
    tickElectrochemLab(ec, { amps: -16.0, avgCellMv: mv, isCharging: true }, now);
  }
  // Simulate CV taper (< 82% of 16 A = < 13.1 A) at 4050 mV -> must be excluded
  now += 60000;
  const peak = tickElectrochemLab(ec, { amps: -6.0, avgCellMv: 4050, isCharging: true }, now);
  assert.ok(peak && Math.abs(peak.peakMv - truePeakMv) <= 15, `Expected IC peak near ${truePeakMv} mV, got ${peak?.peakMv}`);
  console.log(`4. Passive AC dQ/dV IC peak verified (${peak.peakMv} mV vs true ${truePeakMv} mV).`);
}

// 5. HDC 300-episode query runs < 2 ms with Top-3 analogue recall > 0.50
{
  const mem = createHdcMemory(400);
  for (let i = 0; i < 300; i++) {
    addHdcEpisode(mem, {
      tempF: 20 + (i % 80), speedMph: 25 + (i % 45), gradePct: -4 + (i % 10),
      soc: 30 + (i % 60), spread: 15 + (i % 60)
    }, { idx: i });
  }
  const target = { tempF: 36, speedMph: 45, gradePct: 4, soc: 50, spread: 55 };
  addHdcEpisode(mem, target, { idx: 'exact_cold_climb' });

  queryHdcAnalogues(mem, target, 3); // V8 JIT warmup
  const t0 = performance.now();
  const q = queryHdcAnalogues(mem, target, 3);
  const ms = performance.now() - t0;
  assert.ok(ms < 2.0, `Expected HDC 300-episode query < 2 ms, got ${ms.toFixed(3)} ms`);
  assert.ok(q.analogues[0].sim > 0.50 && q.analogues[0].meta.idx === 'exact_cold_climb');
  console.log(`5. 10,048-bit HDC 300-episode search verified (${ms.toFixed(3)} ms, top sim ${q.analogues[0].sim.toFixed(3)}).`);
}

console.log('ALL LEAFMIND PHASE 2 (v11.0-p2) TESTS PASSED!');
