// (17 Dec) THE GPU SETTLE: the faint Ultra flicker showed at a game start and at the switch back to the menu, then settled. While
// settling (the first SETTLE_MS of a program and after a plan switch) the GPU governor stays on performance; afterwards a menu plan
// goes back to simple_ondemand. A fake /sys with the Ultra's steps.
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const F = mkdtempSync(path.join(os.tmpdir(), 'r36-settle-')), P = F + '/devices/system/cpu/cpufreq/policy0', G = F + '/class/devfreq/ff400000.gpu', M = F + '/class/devfreq/dmc';
for (const d of [P, G, M, F + '/class/backlight']) mkdirSync(d, {recursive: true});
const w = (f, v) => writeFileSync(f, String(v));
w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000'); w(P + '/cpuinfo_max_freq', 1008000); w(P + '/scaling_max_freq', 1008000); w(P + '/scaling_governor', 'schedutil');
w(G + '/available_frequencies', '200000000 300000000 400000000 480000000'); w(G + '/governor', 'simple_ondemand'); w(G + '/max_freq', 480000000); w(G + '/min_freq', 200000000);
w(M + '/available_frequencies', '194000000 328000000 450000000 666000000'); w(M + '/governor', 'performance'); w(M + '/max_freq', 666000000);
process.env.ULTRA_SYS = F;
process.env.ULTRA_DEVICE_JSON = F + '/no-device.json';
const {steps, apply, drifted, mountPower, SETTLE_MS} = await import('./power.mjs');
test('a menu plan holds the GPU on performance while settling, simple_ondemand after', () => {
  const S = steps(); apply(S, 'idle', () => {}, true); assert.equal(readFileSync(G + '/governor', 'utf8').trim(), 'performance');
  assert.equal(drifted(S, 'idle', true), false, 'performance while settling is not drift');
  apply(S, 'idle', () => {}, false); assert.equal(readFileSync(G + '/governor', 'utf8').trim(), 'simple_ondemand');
  assert.equal(drifted(S, 'idle', false), false);
  apply(S, 'full', () => {}, false); assert.equal(readFileSync(G + '/governor', 'utf8').trim(), 'performance');
  assert.equal(readFileSync(M + '/governor', 'utf8').trim(), 'performance', 'the memory clock stays on performance');
});

// (28 Dec 2026) Balanced and Saver are fixed steps of the graphics chip while a game plays: no ramp, after the settling too. The ramp is what flickered
test('a game on Balanced or Saver has one fixed graphics step, never a clock that goes up and down; the menu may let it fall', () => { const S = steps(), g = f => readFileSync(G + '/' + f, 'utf8').trim();
  for (const [plan, hz] of [['balanced', '400000000'], ['saver', '300000000'], ['full', '480000000']]) for (const settle of [true, false]) { apply(S, plan, () => {}, settle); assert.deepEqual([g('governor'), g('max_freq')], ['performance', hz], plan); assert.equal(drifted(S, plan, settle), false); assert.equal(readFileSync(M + '/max_freq', 'utf8').trim(), '666000000', 'the memory stays at its top'); }
  apply(S, 'balanced', () => {}, false); w(G + '/governor', 'simple_ondemand'); assert.equal(drifted(S, 'balanced', false), true, 'put back by somebody else: written again'); apply(S, 'idle', () => {}, false); assert.equal(g('governor'), 'simple_ondemand'); });

// one tester's 0.3.10-TEST2 log: "heat: cap policy0 816000" followed by the next
// one-second tick restoring Full (1296 MHz) while Blackline was still hot.
test('thermal ceiling wins through boost, drift, settle, pause, plan changes and hot game exit', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000});
  const max = P + '/scaling_max_freq', min = P + '/scaling_min_freq', value = f => Number(readFileSync(f, 'utf8'));
  w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000 1200000 1296000');
  w(P + '/cpuinfo_max_freq', 1296000); w(max, 1296000); w(min, 408000);
  let plan = 'full', paused = false, temp = 66;
  const logs = [], host = {ARG: {}, cfg: {power: 'full'}, game: 'blackline', log: (...a) => logs.push(a.join(' ')),
    settings: {get: () => plan, isOpen: () => false},
    system: {temperature: () => temp, experience: {hot: 75, cool: 68}, paused: () => paused}};
  const before = new Set(process.listeners('exit'));
  const power = mountPower(host), restore = process.listeners('exit').find(fn => !before.has(fn));
  assert.equal(value(max), 1296000);
  power.boost(); assert.equal(value(min), 1296000);
  temp = 76; power.setHot(true);
  assert.equal(value(max), 816000); assert.ok(value(min) <= 816000);
  t.mock.timers.tick(SETTLE_MS + 1500);
  assert.equal(value(max), 816000); assert.equal(value(min), 408000);
  assert.equal(logs.filter(x => x.includes('clocks changed')).length, 0);
  power.boost(); assert.equal(value(min), 816000);
  w(max, 1296000); t.mock.timers.tick(1000); assert.equal(value(max), 816000, 'recover after a stale external write');
  paused = true; t.mock.timers.tick(1000); assert.equal(power.plan(), 'idle'); assert.equal(value(max), 816000);
  paused = false; plan = 'saver'; t.mock.timers.tick(1000); assert.equal(value(max), 600000, 'a lower limit wins');
  plan = 'balanced'; t.mock.timers.tick(1000); assert.equal(value(max), 816000);
  temp = 68; power.setHot(false); assert.equal(value(max), 1200000, 'recover to the current plan');
  plan = 'full'; t.mock.timers.tick(1000); assert.equal(value(max), 1296000);
  temp = 76; power.setHot(true); restore();
  assert.equal(value(max), 816000, 'leaving a game does not undo the cap');
  temp = 72;
  const next = mountPower(host); assert.ok(next.isHot()); assert.equal(value(max), 816000, 'carry the cap until cool');
  temp = 68; next.setHot(false); assert.equal(value(max), 1296000);
});

test('ordinary clock drift limits cannot exhaust protection or fight a tighter hot ceiling', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000});
  const max = P + '/scaling_max_freq', min = P + '/scaling_min_freq', value = f => Number(readFileSync(f, 'utf8'));
  w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000 1200000 1296000');
  w(P + '/cpuinfo_max_freq', 1296000); w(max, 1296000); w(min, 408000);
  const logs = [], power = mountPower({ARG: {}, cfg: {power: 'full'}, game: 'blackline', log: (...a) => logs.push(a.join(' ')),
    system: {temperature: () => 78, experience: {hot: 75, cool: 68}, paused: () => false}});
  assert.equal(value(max), 816000);
  w(max, 600000); t.mock.timers.tick(1000);
  assert.equal(value(max), 600000, 'leave a stricter ceiling alone');
  power.boost(); assert.ok(value(min) <= 600000);
  t.mock.timers.tick(SETTLE_MS);
  for (let i = 0; i < 15; i++) {
    w(max, 1296000); t.mock.timers.tick(1000);
    assert.equal(value(max), 816000, 'hot sample, competing write ' + i);
  }
  assert.ok(logs.filter(x => x.includes('clocks changed')).length <= 10);
  power.setHot(false); assert.equal(value(max), 1296000);
});

test('the system overlay warns at 75, holds across missing samples, and recovers at 68', async t => {
  const {mountSystem} = await import('../ultra_system.mjs');
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000});
  const tz = F + '/class/thermal', cpu = tz + '/thermal_zone0', gpu = tz + '/thermal_zone1';
  for (const dir of [cpu, gpu]) mkdirSync(dir, {recursive: true});
  process.env.ULTRA_THERMAL = tz;
  process.env.ULTRA_DEVICE_FILE = F + '/no-device.json';
  process.env.ULTRA_POWER_SUPPLY = F + '/no-battery';
  const max = () => +readFileSync(P + '/scaling_max_freq', 'utf8');
  const warnings = [], ctx = new Proxy({measureText: () => ({width: 120}), fillText: text => warnings.push(text)}, {get: (o, k) => o[k] || (() => {})});
  const host = {screen: {w: 640, h: 480}, keyFilters: [], onFinish: [], pad: {on() {}}, G: {}, HERE: F, SITE: F, status: () => ({}),
    ARG: {nosound: true, offscreen: true}, cfg: {power: 'full'}, game: 'blackline', log: () => {}, device: {id: 'r36s'},
    document: {body: {appendChild() {}}, createElement: () => ({setAttribute() {}, getContext: () => ctx})}};
  w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000 1200000 1296000');
  w(P + '/cpuinfo_max_freq', 1296000); w(P + '/scaling_max_freq', 1296000); w(P + '/scaling_min_freq', 408000);
  const sample = (soc, graphics) => { w(cpu + '/temp', soc); w(gpu + '/temp', graphics); t.mock.timers.tick(5000); };
  w(cpu + '/temp', 69000); w(gpu + '/temp', 74000);
  host.system = mountSystem(host); host.power = mountPower(host);
  assert.equal(max(), 1296000);
  sample(73000, 75000); assert.equal(max(), 816000);
  sample(76000, 70000); assert.equal(max(), 816000);
  assert.equal(warnings.filter(s => /75|76/.test(s)).length, 1);
  sample('', ''); assert.equal(max(), 816000);
  sample(68000, 69000); assert.equal(max(), 816000);
  sample(68000, 67000); assert.equal(max(), 1296000);
});
