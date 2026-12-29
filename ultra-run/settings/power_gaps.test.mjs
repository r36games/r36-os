// Checked-against: power_settle.test.mjs (covers boost, drift, settle, pause, plan change, hot exit and missing samples while hot, but not a
// refused write, an inherited ceiling, a faulty zone or the pad path), power_dmc.test.mjs (memory clock only). 21 Dec 2026.
// THE OPEN HEAT GAPS. The release ledger asks for these before the heat candidate is approved: refused writes with readback, inherited
// ceilings, zone faults, input boost from the pad and what a program leaves behind on exit. Fake /sys and a fake clock only; nothing
// here touches a console. Added beside power_settle.test.mjs without changing it.
// Run: node --no-warnings --test ultra-run/settings/power_gaps.test.mjs
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const F = mkdtempSync(path.join(os.tmpdir(), 'r36-heatgap-')), P = F + '/devices/system/cpu/cpufreq/policy0', G = F + '/class/devfreq/ff400000.gpu', M = F + '/class/devfreq/dmc';
for (const d of [P, G, M, F + '/class/backlight']) mkdirSync(d, {recursive: true});
const w = (f, v) => writeFileSync(f, String(v)), value = f => Number(readFileSync(f, 'utf8'));
const MAX = P + '/scaling_max_freq', MIN = P + '/scaling_min_freq';
function reset(max = 1296000) {
  try { chmodSync(MAX, 0o666); } catch {}
  w(P + '/scaling_available_frequencies', '408000 600000 816000 1008000 1200000 1296000'); w(P + '/cpuinfo_max_freq', 1296000);
  w(MAX, max); w(MIN, 408000); w(P + '/scaling_governor', 'schedutil');
  w(G + '/available_frequencies', '200000000 300000000 400000000 480000000'); w(G + '/governor', 'simple_ondemand'); w(G + '/max_freq', 480000000); w(G + '/min_freq', 200000000);
  w(M + '/available_frequencies', '194000000 328000000 450000000 666000000'); w(M + '/governor', 'performance'); w(M + '/max_freq', 666000000);
}
reset();
process.env.ULTRA_SYS = F; process.env.ULTRA_DEVICE_JSON = F + '/no-device.json';
const {mountPower, SETTLE_MS} = await import('./power.mjs');
const mkHost = (o = {}) => { const logs = []; let pad = null;
  const host = {ARG: {}, cfg: {power: 'full'}, game: 'blackline', log: (...a) => logs.push(a.join(' ')),
    pad: {on: fn => { pad = fn; }, norm: v => v}, system: {temperature: () => o.temp?.(), experience: {hot: 75, cool: 68}, paused: () => false}, ...o.host};
  return {host, logs, press: () => pad(1, 304, 1)}; };
const exitHook = fn => { const before = new Set(process.listeners('exit')); const r = fn(); return [r, process.listeners('exit').find(f => !before.has(f))]; };

test('a refused ceiling write is logged, retried every second and lands once the file accepts it', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset();
  let temp = 66; const {host, logs} = mkHost({temp: () => temp}), power = mountPower(host);
  assert.equal(value(MAX), 1296000);
  chmodSync(MAX, 0o444);                       // the file refuses the write
  temp = 77; power.setHot(true);
  assert.equal(value(MAX), 1296000, 'fixture: the refused write changed nothing');
  assert.ok(logs.some(x => x.includes('CPU ceiling write failed')), 'the failure is logged');
  for (let i = 0; i < 14; i++) t.mock.timers.tick(1000);   // past the ten bounded drift repairs
  const failures = logs.filter(x => x.includes('CPU ceiling write failed')).length;
  assert.ok(failures >= 12, 'still trying after ordinary repairs are used up: ' + failures);
  chmodSync(MAX, 0o666); t.mock.timers.tick(1000);
  assert.equal(value(MAX), 816000, 'the cap lands as soon as the write is accepted');
  power.setHot(false);
});

test('the log never reports a cap that the ceiling read back contradicts', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset();
  let temp = 66; const {host, logs} = mkHost({temp: () => temp}), power = mountPower(host);
  chmodSync(MAX, 0o444); temp = 77; power.setHot(true);
  const claimed = logs.filter(x => /^heat: cap policy0 816000/.test(x)).length;
  assert.ok(logs.some(x => /^heat: cap refused policy0 want 816000 reads 1296000/.test(x)), 'the refusal is named with both figures');
  chmodSync(MAX, 0o666);
  assert.equal(value(MAX), 1296000, 'fixture: ceiling still at Full');
  assert.equal(claimed, 0, '"heat: cap policy0 816000" was logged while scaling_max_freq read 1296000');
  power.setHot(false);
});

test('an inherited low ceiling above the cool mark is kept, never raised, and let go only by a cool sample', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset(600000);   // a killed Saver game, or an outside cap
  let temp = 70; const {host} = mkHost({temp: () => temp, host: {cfg: {home: true}, game: '_home'}}), power = mountPower(host);
  assert.ok(power.isHot(), 'taken as a hot hand-off between 68 and 75');
  t.mock.timers.tick(SETTLE_MS + 15000);
  assert.equal(value(MAX), 600000, 'never raised while the hand-off holds');
  temp = 68; power.setHot(false);
  assert.equal(value(MAX), 1296000, 'back to the plan once cool is reported');
});

test('an inherited low ceiling under the cool mark is ordinary drift and the plan comes back', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset(600000);
  const {host} = mkHost({temp: () => 55, host: {cfg: {home: true}, game: '_home'}}), power = mountPower(host);
  assert.equal(power.isHot(), false); assert.equal(value(MAX), 1296000);
});

test('no temperature at all: an inherited ceiling is held', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset(816000);
  const a = mountPower(mkHost({temp: () => null}).host);
  assert.ok(a.isHot(), 'unknown temperature with an inherited cap stays capped'); t.mock.timers.tick(20000); assert.equal(value(MAX), 816000);
});

test('no temperature and a normal ceiling: no cap is raised and nothing throws', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset(1296000);
  const b = mountPower(mkHost({temp: () => null}).host);
  assert.equal(b.isHot(), false); t.mock.timers.tick(20000);
  assert.equal(value(MAX), 1296000, 'known limit: with no sensor the runtime raises no cap; the Bench missing-data stop and the kernel trips are the guard');
});

test('a button press while hot lifts the floor only to the hot ceiling, or to a stricter outside ceiling', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset();
  const {host, press} = mkHost({temp: () => 78}), power = mountPower(host);
  assert.equal(value(MAX), 816000); press(); assert.equal(value(MIN), 816000);
  t.mock.timers.tick(400); assert.equal(value(MIN), 408000, 'the floor drops after 300 ms');
  w(MAX, 600000); press(); assert.ok(value(MIN) <= 600000, 'floor ' + value(MIN) + ' must not pass the outside 600000');
  t.mock.timers.tick(400); power.setHot(false);
});

test('on exit: cool restores Full and schedutil; hot keeps the cap and a stricter outside ceiling', t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset();
  let temp = 60; const [, restore] = exitHook(() => mountPower(mkHost({temp: () => temp, host: {settings: {get: () => 'saver', isOpen: () => false}}}).host));
  assert.equal(value(MAX), 600000, 'Saver plan'); restore();
  assert.equal(value(MAX), 1296000); assert.equal(readFileSync(P + '/scaling_governor', 'utf8').trim(), 'schedutil'); assert.equal(value(MIN), 408000);
  reset(); temp = 78; const [, restoreHot] = exitHook(() => mountPower(mkHost({temp: () => temp}).host));
  assert.equal(value(MAX), 816000); w(MAX, 600000); restoreHot();
  assert.equal(value(MAX), 600000, 'exit never raises a stricter ceiling while hot'); assert.equal(value(MIN), 408000);
});

test('zone faults: an unreadable or garbage zone cannot hide a hot one; all zones unreadable raises no cap and no error', async t => {
  const {mountSystem} = await import('../ultra_system.mjs');
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1000}); reset();
  const tz = F + '/class/thermal', z0 = tz + '/thermal_zone0', z1 = tz + '/thermal_zone1';
  for (const d of [z0, z1]) mkdirSync(d, {recursive: true});
  process.env.ULTRA_THERMAL = tz; process.env.ULTRA_DEVICE_FILE = F + '/no-device.json'; process.env.ULTRA_POWER_SUPPLY = F + '/no-battery';
  const ctx = new Proxy({measureText: () => ({width: 120})}, {get: (o, k) => o[k] || (() => {})});
  const host = {screen: {w: 640, h: 480}, keyFilters: [], onFinish: [], pad: {on() {}}, G: {}, HERE: F, SITE: F, status: () => ({}),
    ARG: {nosound: true, offscreen: true}, cfg: {power: 'full'}, game: 'blackline', log: () => {}, device: {id: 'r36s'},
    document: {body: {appendChild() {}}, createElement: () => ({setAttribute() {}, getContext: () => ctx})}};
  const sample = (a, b) => { w(z0 + '/temp', a); w(z1 + '/temp', b); t.mock.timers.tick(5000); };
  w(z0 + '/temp', ''); w(z1 + '/temp', '');
  host.system = mountSystem(host); host.power = mountPower(host);
  sample('', ''); sample('garbage', ''); assert.equal(value(MAX), 1296000, 'no readable zone: no cap, no throw');
  sample('', 76000); assert.equal(value(MAX), 816000, 'the one readable zone is hot');
  sample('garbage', 76000); assert.equal(value(MAX), 816000);
  sample(0, 69000); assert.equal(value(MAX), 816000, 'a zero zone does not let go at 69');
  sample('', ''); assert.equal(value(MAX), 816000, 'held through a total dropout');
  sample(-40000, 67000); assert.equal(value(MAX), 1296000, 'let go when the highest valid zone is at or under 68');
});
