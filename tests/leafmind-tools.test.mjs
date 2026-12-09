import assert from 'node:assert/strict';
import { evaluateExpression, ocvToSoc, forecastDegradation, weatherRangeFactor, runLeafMindTools } from '../ai/tools.js';

console.log('=== LeafMind Tool Belt ===');
assert.equal(evaluateExpression('(21.3*0.37)/1.2'), (21.3 * 0.37) / 1.2);
assert.equal(evaluateExpression('2^3^2'), 512);
assert.equal(evaluateExpression('-4+sqrt(16)'), 0);
assert.equal(evaluateExpression('alert(1)'), null);

assert.ok(Math.abs(ocvToSoc(3.86) - 50) < 0.01);
assert.equal(ocvToSoc(3.0), 0);

const f = forecastDegradation({ year: 2012, sohPct: 37, nowYear: 2026 });
assert.equal(f.band.id, 'ze0');
assert.ok(Math.abs(f.observed - 4.5) < 0.01);

assert.ok(weatherRangeFactor(70, 0, 0) === 1);
assert.ok(weatherRangeFactor(32, 0, 0) < 0.75 && weatherRangeFactor(32, 0, 0) > 0.68);
assert.ok(weatherRangeFactor(50, 2, 0) < weatherRangeFactor(50, 0, 0));

const slots = { hasExplicitSoh: false };
assert.equal(runLeafMindTools('50 km to mi', slots, {}).tool, 'Unit Converter');
assert.equal(runLeafMindTools('calculate 3*7', slots, {}).headline, '3*7 = 21');
assert.equal(runLeafMindTools('sag at 120 mohm and 100 amps', slots, {}).tool, 'Electrochem');
assert.equal(runLeafMindTools('how fast do lizard cells degrade', slots, {}).tool, 'Degradation Model');
assert.equal(runLeafMindTools('range today in rain at 40F', { ...slots, tempF: 40 }, {}).tool, 'Weather Range');
assert.equal(runLeafMindTools('common pack degradation issues and fixes', slots, {}), null);
console.log('ALL LEAFMIND TOOL BELT TESTS PASSED!');
