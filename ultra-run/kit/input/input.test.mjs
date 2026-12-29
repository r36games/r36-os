// Checked-against: kit/input/index.mjs (the module under test). 12 Dec 2026.  node --test kit/input/input.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDrive, familyOf, glyph, tier, TIERS, rumble, pulse, stopRumble, RUMBLE} from './index.mjs';

const btn = (p = false, v = p ? 1 : 0) => ({pressed: p, value: v});
const pad = (index, id, axes, buttons = [], mapping = 'standard') => ({index, id, axes, mapping, buttons: Object.assign(Array.from({length: 17}, () => btn()), buttons)});

test('a G29 wheel with pedals at rest +1: steer 1:1, pedals calibrated 0..1, paddles shift', () => {
  const g = pad(0, 'Logitech G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)', [0, 1, 1, 1], [], '');
  const nav = {getGamepads: () => [g]}, d = createDrive({nav, keys: false});
  let c = d.read(); assert.equal(c.throttle, 0); assert.equal(c.brake, 0);
  g.axes = [-0.5, -1, 1, 1]; g.buttons[4] = btn(true); c = d.read();
  assert.equal(c.steer, -0.5); assert.equal(c.throttle, 1); assert.equal(c.brake, 0); assert.ok(c.shiftUp); assert.equal(c.device.kind, 'wheel');
  g.axes = [0, 0, 1, 1]; c = d.read(); assert.ok(Math.abs(c.throttle - 0.5) < 1e-9); assert.ok(!c.shiftUp, 'one shift per press');
});

test('a DualSense: dead zone, triggers, family and glyphs follow the pad in use', () => {
  const p = pad(0, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', [0.03, 0, 0, 0]);
  const d = createDrive({nav: {getGamepads: () => [p]}, keys: false});
  p.buttons[7] = btn(true, 0.8); p.buttons[0] = btn(true); let c = d.read();
  assert.equal(c.steer, 0); assert.equal(c.throttle, 0.8); assert.ok(c.a); assert.equal(d.family, 'playstation'); assert.equal(glyph('A', d.family), '\u2715');
  assert.equal(glyph('A', familyOf('Xbox Wireless Controller')), 'A'); assert.equal(glyph('B', 'keyboard'), 'Space');
});

test('separate pedal box merges with a pad; tiers never change the sim', () => {
  const p = pad(0, 'Xbox Wireless Controller', [0, 0, 0, 0]), ped = pad(1, 'Fanatec CSL Pedals', [-1, -1, -1], [], '');
  const d = createDrive({nav: {getGamepads: () => [p, ped]}, keys: false}); d.read();
  ped.axes = [1, -1, -1]; const c = d.read(); assert.equal(c.throttle, 1); assert.equal(c.brake, 0);
  assert.equal(tier({ultra: true, W: 720, H: 720}), TIERS.ultra); assert.equal(tier({ultra: true, W: 640, H: 480}), TIERS.r36s);
  for (const t of Object.values(TIERS)) assert.ok(!('simHz' in t) && !('fov' in t), 'a tier only changes drawing');
});

test('rumble: console call gets Settings-free strength, short cap, gap drops a hum; no motor is a quiet no-op', () => {
  const calls = []; globalThis.ultraRumble = (k, ms) => { calls.push([k, ms]); return true; };
  stopRumble({nav: {}});
  assert.ok(rumble(0.5, 5000, {now: 1000})); assert.deepEqual(calls[0], [0.5, RUMBLE.maxMs]);
  assert.ok(!rumble(0.5, 50, {now: 1010}), 'same strength within the gap: dropped');
  assert.ok(rumble(1, 50, {now: 1020}), 'clearly stronger within the gap: plays');
  assert.ok(pulse('hit', 1, {now: 2000})); assert.deepEqual(calls.at(-1), [0.8, 120]);
  globalThis.ultraRumble = () => false;   // the R36S: no FF pad
  assert.equal(rumble(1, 80, {now: 3000}), false);
  delete globalThis.ultraRumble; stopRumble({nav: {}});
  const fx = []; const p = {vibrationActuator: {playEffect: (t, o) => { fx.push([t, o]); return Promise.resolve('complete'); }}};
  globalThis.ultraSettings = {get: () => ({rumble: true, rumbleStrength: 50})};
  assert.ok(rumble(1, 60, {nav: {getGamepads: () => [p, null]}, now: 5000})); assert.equal(fx[0][1].strongMagnitude, 0.5);
  globalThis.ultraSettings = {get: () => ({rumble: false})};
  assert.equal(rumble(1, 60, {nav: {getGamepads: () => [p]}, now: 9000}), false, 'Settings off: nothing');
  delete globalThis.ultraSettings;
  assert.equal(rumble(1, 60, {nav: {}, now: 12000}), false, 'no pads: quiet no-op');
});
