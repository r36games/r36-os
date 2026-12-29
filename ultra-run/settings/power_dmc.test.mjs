// Checked-against: settings/power.mjs (steps, apply, drifted; a fake /sys), the image setup.sh heat pass (4c7ae07, 15 Dec 2026: the
// memory on dmc_ondemand), the R36 Ultra devfreq read 12 Dec 2026 (dmc 194/328/450/666/786 MHz, performance, at the top). 17 Dec 2026.
// THE MEMORY CLOCK HOLD: on the PX30/RK3326 a DDR rate change stalls the display scan-out (0.3.4 on the Ultra: the menu clips,
// the tiles and BLACKLINE flickered). Whatever plan runs and whatever setup.sh left, the memory sits at its top on performance, and a
// later writer that puts dmc_ondemand back is drift, so the plan is written again.
//   node --test settings/power_dmc.test.mjs
import '../own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import path from 'node:path';
const F = mkdtempSync(path.join(tmpdir(), 'dmc-')), sys = F + '/sys', P = sys + '/devices/system/cpu/cpufreq/policy0', G = sys + '/class/devfreq/ff400000.gpu', D = sys + '/class/devfreq/dmc';
for (const d of [P, G, D]) mkdirSync(d, {recursive: true});
const w = (f, v) => writeFileSync(f, String(v)), r = f => readFileSync(f, 'utf8').trim();
w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000'); w(P + '/cpuinfo_max_freq', 1008000); w(P + '/scaling_max_freq', 408000); w(P + '/scaling_min_freq', 408000); w(P + '/scaling_governor', 'schedutil');
w(G + '/available_frequencies', '200000000 300000000 400000000 480000000'); w(G + '/max_freq', 480000000); w(G + '/min_freq', 200000000); w(G + '/governor', 'simple_ondemand');
w(D + '/available_frequencies', '194000000 328000000 450000000 666000000 786000000'); w(D + '/max_freq', 450000000); w(D + '/min_freq', 194000000); w(D + '/governor', 'dmc_ondemand');
process.env.ULTRA_DEVICE_JSON = F + '/none.json'; process.env.ULTRA_SYS = sys;
const {steps, apply, drifted} = await import('./power.mjs');
test('every plan holds the memory at its top on performance', () => { const S = steps(sys);
  for (const plan of ['idle', 'saver', 'balanced', 'full', 'idle']) { apply(S, plan); assert.equal(r(D + '/governor'), 'performance', plan); assert.equal(+r(D + '/max_freq'), 786000000, plan); } });
test('dmc_ondemand written back later is drift', () => { const S = steps(sys); apply(S, 'saver'); assert.equal(drifted(S, 'saver'), false);
  w(D + '/governor', 'dmc_ondemand'); assert.equal(drifted(S, 'saver'), true); apply(S, 'saver'); assert.equal(r(D + '/governor'), 'performance'); });
