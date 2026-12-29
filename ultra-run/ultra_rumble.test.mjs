// Checked-against: ultra_rumble.mjs (findFF, motorOf, mountRumble: window.ultraRumble, vibrationActuator, hapticActuators) and
// ultra-run.mjs (host.status() battery, the pads it hands a game). A fake FF pad: a folder laid out like /sys/class/input and a
// stand-in for the add-on that records what it is asked (the add-on itself: tools/rumble/first.mjs). 17 Dec 2026.
import './own_tmp.mjs'; import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {findFF, motorOf, mountRumble, MAX_MS, LOW_BATTERY} from './ultra_rumble.mjs';

// /sys/class/input with the console's pad (event2, FF_RUMBLE = bit 0x50: "10000 0") and a keyboard without FF (event0)
function fakeSys({ff = '10000 0'} = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ff-'));
  for (const [d, v] of [['event0', '0'], ['event2', ff]]) { mkdirSync(path.join(root, d, 'device', 'capabilities'), {recursive: true}); writeFileSync(path.join(root, d, 'device', 'capabilities', 'ff'), v + '\n'); }
  return root;
}
const devJson = rumble => { const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'dev-')), 'device.json'); writeFileSync(f, JSON.stringify({id: 'x', ...(rumble === undefined ? {} : {rumble})})); return f; };
const detJson = d => { const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'det-')), 'rumble.json'); if (d !== undefined) writeFileSync(f, JSON.stringify(d)); return f; };
function fakeMotor({works = true} = {}) { const lines = [], calls = [], totals = []; let st = 0; return {lines, calls, totals, die: () => { st = 3; }, native: {rumbleOpen: (k, p, l, py, server) => { calls.push(k ? server + ' serve ' + p + ' ' + l : p); st = works ? 2 : 3; return works; }, rumblePlay: (on, total) => { if (st !== 2) return false; lines.push(on); totals.push(total); return true; }, rumbleState: () => [st, 1, lines.length, st === 3 ? 19 : 0]}}; }
function rig({ff, rumble, battery = 80, plugged = false, controls = null, detected, works = true} = {}) {
  const sp = fakeMotor({works}), st = {battery, plugged}, G = {ultraSettings: controls ? {get: () => controls} : null};
  const host = {G, log: () => {}, ARG: {}, status: () => st, onFinish: []};
  const m = mountRumble(host, {sys: fakeSys({ff}), deviceFile: devJson(rumble), native: sp.native, noteMs: 5, python: '/usr/bin/python3', statusFile: path.join(mkdtempSync(path.join(os.tmpdir(), 'st-')), 's.json'), detectedFile: detJson(detected), pinServer: '/x/rumble.py'});
  return {m, host, G, st, ...sp};
}
const wait = ms => new Promise(r => setTimeout(r, ms));
// the runtime keeps its event loop alive (the effect timers are unref'd so they never hold a quit); so does the test
const keep = setInterval(() => {}, 1000); after(() => clearInterval(keep));

test('the FF pad is found by what it has; device.json says whether there is a motor', () => {
  assert.equal(findFF(fakeSys()), '/dev/input/event2');
  assert.equal(findFF(fakeSys({ff: '0 0'})), null);
  assert.equal(motorOf(devJson({motor: false})), false); assert.equal(motorOf(devJson(false)), false);
  assert.equal(motorOf(devJson({motor: true, gpio: 15})), true); assert.equal(motorOf(devJson()), null); assert.equal(motorOf('/nonexistent'), null);
});

test('ultraRumble: full strength is one effect of that length, capped short; zero, off and no pad are quiet no-ops', () => {
  const r = rig();
  assert.equal(r.G.ultraRumble(1, 250), true); assert.deepEqual(r.lines, [250]); assert.equal(r.calls.length, 1, 'the pad on the fake sysfs');
  assert.equal(r.G.ultraRumble(1, 60000), true); assert.equal(r.lines.at(-1), MAX_MS, 'one call never holds the motor longer than MAX_MS');
  assert.equal(r.G.ultraRumble(0, 200), false); assert.equal(r.G.ultraRumble(1, 0), false);
  r.G.ultraRumble.stop(); assert.equal(r.lines.at(-1), 0);
  const none = rig({ff: '0'}); assert.equal(none.G.ultraRumble(1, 100), false); assert.equal(none.calls.length, 0);
});

test('a strength under 1 pulses the motor: on for strength x 30 ms of every 30 ms, for the whole length (the pulses are the motor thread\'s)', () => {
  const r = rig(); assert.equal(r.G.ultraRumble(.5, 100), true); assert.deepEqual([r.lines, r.totals], [[15], [100]]);
});

test('warm, while a game loads: the motor is ready before the first rumble; Rumble off, or no motor, starts nothing', () => {
  const on = rig(); on.m.warm(); assert.equal(on.calls.length, 1); assert.equal(on.lines.length, 0, 'and it does not buzz'); on.G.ultraRumble(1, 100); assert.equal(on.calls.length, 1);
  const off = rig({controls: {rumble: false}}); off.m.warm(); assert.equal(off.calls.length, 0); const none = rig({detected: {motor: false, via: null}}); none.m.warm(); assert.equal(none.calls.length, 0);
});

test('a game looks once at what the console measured, never again in play; the menu looks again after 10 s', () => {
  for (const refresh of [false, true]) { let t = 0; const f = detJson({motor: true, via: {kind: 'pad'}}), G = {}, p = fakeMotor(); mountRumble({G, log: () => {}, ARG: {}, status: () => ({}), onFinish: []}, {sys: fakeSys(), deviceFile: devJson(), detectedFile: f, native: p.native, now: () => t, refresh, statusFile: path.join(mkdtempSync(path.join(os.tmpdir(), 'st-')), 's.json')}).warm();
    writeFileSync(f, JSON.stringify({motor: false, via: null})); assert.equal(G.ultraRumble.available(), true); t = 20000; assert.equal(G.ultraRumble.available(), !refresh); }
});

test('a motor that does not open, or goes away in play, is a quiet no', async () => {
  const r = rig({works: false}); assert.equal(r.G.ultraRumble(1, 100), false); assert.equal(r.G.ultraRumble(1, 100), false); assert.equal(r.calls.length, 1, 'asked once');
  const g = rig(); assert.equal(g.G.ultraRumble(1, 100), true); g.die(); assert.equal(g.G.ultraRumble(1, 100), false); assert.equal(g.G.ultraRumble.stats().failed, 1); assert.equal(g.G.ultraRumble.stats().open, false);
  const old = {}; mountRumble({G: old, log: () => {}, ARG: {}, status: () => ({}), onFinish: []}, {sys: fakeSys(), deviceFile: devJson(), native: {}, statusFile: path.join(mkdtempSync(path.join(os.tmpdir(), 'st-')), 's.json')}); assert.equal(old.ultraRumble(1, 100), false, 'an older add-on');
});

test('the player\'s Settings scale and switch it off', () => {
  const off = rig({controls: {rumble: false}}); assert.equal(off.G.ultraRumble(1, 100), false); assert.equal(off.calls.length, 0);
  const half = rig({controls: {rumble: true, rumbleStrength: 50}}); half.G.ultraRumble(1, 100); assert.equal(half.lines[0], 15, '50 % of full is a 15 ms pulse'); half.G.ultraRumble.stop();
});

test('battery: off under ' + LOW_BATTERY + ' % unplugged, on again plugged in', () => {
  const r = rig({battery: LOW_BATTERY - 1}); assert.equal(r.G.ultraRumble(1, 100), false); assert.equal(r.lines.length, 0); assert.equal(r.G.ultraRumble.stats().lowBattery, 1);
  r.st.plugged = true; assert.equal(r.G.ultraRumble(1, 100), true);
  const unknown = rig({battery: null}); assert.equal(unknown.G.ultraRumble(1, 100), true, 'an unread battery does not stop it');
});

test('a console whose device.json says no motor (the R36S) never opens the pad', () => {
  const r = rig({rumble: {motor: false}}); assert.equal(r.G.ultraRumble(1, 100), false); assert.equal(r.calls.length, 0); assert.equal(r.G.ultraRumble.available(), false, 'Rumble starts off');
});

test('vibrationActuator.playEffect: Chromium semantics (complete at the end, preempted by a new effect or reset, bad input rejected)', async () => {
  const r = rig(), a = r.host.rumbleActuator;
  assert.equal(a.type, 'dual-rumble'); assert.deepEqual(a.effects, ['dual-rumble']); assert.equal(a.canPlayEffectType('trigger-rumble'), false);
  const t = performance.now(), p = a.playEffect('dual-rumble', {duration: 120, strongMagnitude: 1, weakMagnitude: 0});
  assert.deepEqual(r.lines, [120]); assert.equal(await p, 'complete'); assert.ok(performance.now() - t >= 110, 'resolves at the effect end');
  const p1 = a.playEffect('dual-rumble', {duration: 400, strongMagnitude: 1}), p2 = a.playEffect('dual-rumble', {duration: 50, weakMagnitude: 1});
  assert.equal(await p1, 'preempted'); assert.equal(await p2, 'complete');
  const p3 = a.playEffect('dual-rumble', {duration: 400, strongMagnitude: 1}); assert.equal(await a.reset(), 'complete'); assert.equal(await p3, 'preempted'); assert.equal(r.lines.at(-1), 0, 'reset stops the motor');
  const d = a.playEffect('dual-rumble', {startDelay: 60, duration: 40, strongMagnitude: 1}); const before = r.lines.length; await wait(30); assert.equal(r.lines.length, before, 'nothing before startDelay'); assert.equal(await d, 'complete'); assert.equal(r.lines.at(-1), 40);
  await assert.rejects(a.playEffect('trigger-rumble', {duration: 50}), e => e.name === 'NotSupportedError');
  await assert.rejects(a.playEffect('dual-rumble', {duration: 50, strongMagnitude: 2}), e => e.name === 'TypeError');
  await assert.rejects(a.playEffect('dual-rumble', {duration: -1}), e => e.name === 'TypeError');
  const n = r.lines.length; assert.equal(await a.playEffect('dual-rumble', {duration: 30}), 'complete', 'zero magnitude: completes, motor untouched'); assert.equal(r.lines.length, n);
});

test('hapticActuators[0].pulse and a finished game stop the motor', async () => {
  const r = rig(), h = r.host.rumbleHaptics[0]; assert.equal(h.type, 'vibration');
  assert.equal(await h.pulse(1, 80), true); assert.equal(r.lines.at(-1), 80); assert.equal(await h.pulse(0, 80), false);
  const p = r.host.rumbleActuator.playEffect('dual-rumble', {duration: 300, strongMagnitude: 1}); for (const f of r.host.onFinish) f();
  assert.equal(await p, 'preempted'); assert.equal(r.lines.at(-1), 0);
});

test("the status file says why there is no buzz (the device report reads it)", async () => {
  const {readFileSync} = await import("node:fs"), sf = d => path.join(mkdtempSync(path.join(os.tmpdir(), "st-")), "s.json");
  const f1 = sf(); mountRumble({G: {}, log: () => {}, ARG: {}, status: () => ({}), onFinish: []}, {sys: fakeSys({ff: "0"}), deviceFile: devJson(), native: fakeMotor().native, noteMs: 5, python: "/usr/bin/python3", statusFile: f1});
  const G1 = {}; mountRumble({G: G1, log: () => {}, ARG: {}, status: () => ({}), onFinish: []}, {sys: fakeSys({ff: "0"}), deviceFile: devJson(), native: fakeMotor().native, noteMs: 5, python: "/usr/bin/python3", statusFile: f1}); G1.ultraRumble(1, 100); await wait(60);
  assert.equal(JSON.parse(readFileSync(f1, "utf8")).why, "no FF_RUMBLE pad");
  const f2 = sf(), G2 = {}; mountRumble({G: G2, log: () => {}, ARG: {}, status: () => ({}), onFinish: []}, {sys: fakeSys(), deviceFile: devJson(), native: fakeMotor().native, noteMs: 5, python: "/usr/bin/python3", statusFile: f2}); G2.ultraRumble(1, 100); await wait(60);
  const s = JSON.parse(readFileSync(f2, "utf8")); assert.equal(s.why, "motor thread started"); assert.equal(s.pad, "/dev/input/event2"); assert.equal(s.open, true);
});
test('what the console measured at start wins: no motor hides Rumble, a motor on a plain pin is driven through rumble.py', () => {
  const none = rig({detected: {motor: false, via: null}}); assert.equal(none.G.ultraRumble.available(), false); assert.equal(none.G.ultraRumble(1, 100), false); assert.equal(none.calls.length, 0);
  const over = rig({rumble: {motor: false}, detected: {motor: true, via: {kind: 'pad'}}}); assert.equal(over.G.ultraRumble.available(), true, 'a measured motor wins over device.json');
  assert.equal(over.G.ultraRumble(1, 100), true); assert.equal(over.calls[0], '/dev/input/event2');
  const pin = rig({ff: '0', detected: {motor: true, via: {kind: 'pin', chip: 'gpiochip3', line: 6}}}); assert.equal(pin.G.ultraRumble(1, 200), true);
  assert.equal(pin.calls[0], '/x/rumble.py serve gpiochip3 6'); assert.deepEqual(pin.lines, [200]);
  const unsure = rig({detected: {motor: null}}); assert.equal(unsure.G.ultraRumble.available(), true, 'unsure: trust the pad');
});

test("Rumble is never hidden: no motor measured only makes it default off; turned on, it drives the pad (or the measured pin)", () => {
  const off = rig({detected: {motor: false, via: null}}); assert.equal(off.G.ultraRumble(1, 100), false, "default off with no motor"); assert.equal(off.calls.length, 0);
  assert.equal(off.G.ultraRumble(1, 300, {force: true}), true, "the Settings test buzz as the toggle turns on"); assert.deepEqual(off.lines, [300]); assert.equal(off.calls[0], "/dev/input/event2");
  const on = rig({detected: {motor: false, via: null}, controls: {rumble: true}}); assert.equal(on.G.ultraRumble(1, 100), true, "the player turned it on: the pad path");
  const offd = rig({rumble: {motor: false}, controls: {rumble: true}}); assert.equal(offd.G.ultraRumble(1, 100), true, "device.json none is a default too");
  const pin = rig({ff: "0", detected: {motor: true, via: {kind: "pin", chip: "gpiochip3", line: 6}}, controls: {rumble: true}}); pin.G.ultraRumble(1, 100); assert.equal(pin.calls[0], "/x/rumble.py serve gpiochip3 6");
  const yes = rig({detected: {motor: true, via: {kind: "pad"}}}); assert.equal(yes.G.ultraRumble(1, 100), true, "a measured motor: on by default");
  const chose = rig({detected: {motor: true, via: {kind: "pad"}}, controls: {rumble: false}}); assert.equal(chose.G.ultraRumble(1, 100), false, "the player choice wins");
});
