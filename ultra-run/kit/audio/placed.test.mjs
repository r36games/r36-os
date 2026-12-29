// Checked-against: kit/audio/placed.mjs, kit/audio/audio.test.mjs (how a sound context is stood in for), ultra-run/ultra_audio.mjs (a console with sides has createStereoPanner; an older
// one has not), kit/shell/ultra-shell.mjs createMixer (ctx, bus.sfx, buf, level). 25 Dec 2026.   node --test kit/audio/placed.test.mjs
// A sound has a place: louder near, silent far, on the side it is on; worked out every few frames; on a machine without sides the fade only.
import test from 'node:test'; import assert from 'node:assert/strict';
import {createPlaced, hear} from './placed.mjs';

const param = (v, log, what) => ({value: v, setTargetAtTime(x) { this.value = x; log.push(what); }});
const context = ({sides = true} = {}) => { const c = {currentTime: 0, destination: {name: 'out'}, made: [], log: [],
  createGain() { const g = {gain: param(1, c.log, 'gain'), to: null, connect(n) { this.to = n; }}; return g; },
  createBufferSource() { const s = {playbackRate: {value: 1}, loop: false, buffer: null, started: false, stopped: false, to: null, connect(n) { this.to = n; }, disconnect() {}, start() { this.started = true; c.made.push(this); }, stop() { this.stopped = true; }, onended: null}; return s; }};
  if (sides) c.createStereoPanner = () => ({pan: param(0, c.log, 'pan'), to: null, connect(n) { this.to = n; }}); return c; };
const B = {duration: 1}, east = {x: 0, y: 0, z: 0, rx: 1, rz: 0};   // ears at the middle; their right is +x
const live = c => c.made.filter(s => !s.stopped), side = s => s.to.to && s.to.to.pan ? s.to.to.pan.value : null, loud = s => s.to.gain.value;

test('the sum: full near, falling with distance, silent at max; right is right and left is left; close by it comes to the middle', () => {
  assert.deepEqual(hear(east, {x: 2, y: 0, z: 0}), {gain: 1 * (1 - 2 / 60), pan: 0.8 * 0.5}); assert.equal(hear(east, {x: 60, z: 0}).gain, 0); assert.equal(hear(east, {x: 0, z: 61}).gain, 0);
  const near = hear(east, {x: 8, z: 0}), far = hear(east, {x: 30, z: 0}); assert.ok(near.gain > far.gain && far.gain > 0); assert.ok(Math.abs(near.gain - (4 / 8) * (1 - 8 / 60)) < 1e-12);
  assert.equal(hear(east, {x: 20, z: 0}).pan, 0.8); assert.equal(hear(east, {x: -20, z: 0}).pan, -0.8); assert.equal(hear(east, {x: 0, z: -20}).pan, 0, 'straight ahead'); assert.equal(hear(east, {x: 0, y: 9, z: 0}).pan, 0, 'straight above');
  const turned = {x: 0, y: 0, z: 0, rx: 0, rz: 1}; assert.equal(hear(turned, {x: 0, z: 20}).pan, 0.8, 'the ears turned: the same place is now at the right'); assert.ok(Math.abs(hear(turned, {x: 20, z: 0}).pan) < 1e-12);
  assert.ok(hear(east, {x: 10, y: 10, z: 0}).gain < hear(east, {x: 10, y: 0, z: 0}).gain, 'height counts for how far'); assert.equal(hear(east, {x: 5, z: 0}, {ref: 10, max: 20, width: 1}).gain, 0.75); });
test('a sound from a place plays there: its loudness and side from the first instant, into the bus the game gave', () => { const c = context(), bus = {name: 'sfx'}, p = createPlaced({ctx: c, out: bus}); p.listen(east); const h = p.play(B, {x: 12, z: 0});
  assert.equal(c.made.length, 1); assert.ok(h.playing); assert.ok(Math.abs(loud(c.made[0]) - (4 / 12) * (1 - 12 / 60)) < 1e-9); assert.equal(side(c.made[0]), 0.8); assert.equal(c.made[0].to.to.to, bus); assert.equal(c.log.length, 0, 'nothing glides in: it starts where it is');
  const left = p.play(B, {x: -12, z: 0, gain: 0.5}); assert.equal(side(c.made[1]), -0.8); assert.ok(Math.abs(loud(c.made[1]) - loud(c.made[0]) / 2) < 1e-9); assert.ok(left.playing); });
test('worked out every few frames, and a value is sent only when it moved a step', () => { const c = context(), p = createPlaced({ctx: c, every: 3}), car = p.play(B, {x: 10, z: 0, loop: true}); p.listen(east); const sums = () => p.timing().sums, s0 = sums();
  for (let i = 0; i < 30; i++) p.listen(east); assert.equal(sums() - s0, 10, 'ten sums in thirty frames'); assert.equal(c.log.length, 0, 'nothing moved: nothing sent');
  car.x = -10; for (let i = 0; i < 3; i++) p.listen(east); assert.deepEqual(c.log, ['pan'], 'it crossed over: the side alone'); assert.equal(side(c.made[0]), -0.8);
  car.x = -30; for (let i = 0; i < 3; i++) p.listen(east); assert.ok(c.log.includes('gain')); assert.ok(loud(c.made[0]) < 0.1); const sent = c.log.length; car.x = -30.01; for (let i = 0; i < 9; i++) p.listen(east); assert.equal(c.log.length, sent, 'a hair is not a step'); });
test('the ears move too: a three.js camera gives where it is and its own right', () => { const c = context(), p = createPlaced({ctx: c, every: 1}), cam = {matrixWorld: {elements: [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 100, 2, 50, 1]}};   // at (100, 2, 50), its right pointing to -z
  p.camera(cam); assert.deepEqual({...p.ears}, {x: 100, y: 2, z: 50, rx: 0, rz: -1}); p.play(B, {x: 100, y: 2, z: 30}); assert.equal(side(c.made[0]), 0.8, 'at -z of the camera: its right'); p.play(B, {x: 100, y: 2, z: 70}); assert.equal(side(c.made[1]), -0.8); });
test('a machine without sides (an older console, or mono asked): the fade only, and no side is made', () => { for (const o of [{c: context({sides: false})}, {c: context(), mono: true}]) { const p = createPlaced({ctx: o.c, mono: o.mono}); p.listen(east); p.play(B, {x: 12, z: 0});
  assert.equal(side(o.c.made[0]), null); assert.equal(o.c.made[0].to.to, o.c.destination); assert.ok(Math.abs(loud(o.c.made[0]) - (4 / 12) * (1 - 12 / 60)) < 1e-9); const h = p.play(B, {x: 5, z: 0, loop: true}); h.x = 40; for (let i = 0; i < 3; i++) p.listen(east); assert.ok(!o.c.log.includes('pan')); assert.ok(o.c.log.includes('gain')); } });
test('out of earshot: a sound played once is never started; a loop waits and begins when the ears come near, and gives its voice back when they leave', () => { const c = context(), p = createPlaced({ctx: c, every: 1}); p.listen(east);
  const bang = p.play(B, {x: 200, z: 0}); assert.equal(c.made.length, 0); assert.ok(!bang.playing); assert.equal(p.sounds.length, 0);
  const sea = p.play(B, {x: 200, z: 0, loop: true}); assert.equal(c.made.length, 0); p.listen({...east, x: 190}); assert.equal(c.made.length, 1); assert.ok(sea.playing); p.listen(east); assert.ok(!sea.playing); assert.ok(c.made[0].stopped); assert.equal(p.timing().voices, 0);
  p.listen({...east, x: 195}); assert.equal(live(c).length, 1, 'and back again'); sea.stop(); assert.equal(live(c).length, 0); p.listen(east); assert.equal(p.sounds.length, 0); });
test('a sound played once that leaves earshot runs on, silent; when it ends its voice is free', () => { const c = context(), p = createPlaced({ctx: c, every: 1}); p.listen(east); const h = p.play(B, {x: 10, z: 0}); h.x = 100; p.listen(east); assert.equal(loud(c.made[0]), 0); assert.ok(!c.made[0].stopped);
  c.made[0].onended(); assert.ok(!h.playing); assert.equal(p.timing().voices, 0); p.listen(east); assert.equal(p.sounds.length, 0); });
test('never more voices than asked: the quietest gives way to a louder one, a quieter one is refused', () => { const c = context(), p = createPlaced({ctx: c, voices: 3, every: 1}); p.listen(east); for (const x of [10, 20, 30]) p.play(B, {x, z: 0, loop: true}); assert.equal(live(c).length, 3);
  const quiet = p.play(B, {x: 40, z: 0}); assert.ok(!quiet.playing); assert.equal(p.timing().refused, 1); const close = p.play(B, {x: 5, z: 0}); assert.ok(close.playing); assert.equal(live(c).length, 3); assert.ok(c.made[2].stopped, 'the one at 30 m gave way');
  assert.equal(p.timing().peak, 3); p.stopAll(); assert.equal(live(c).length, 0); assert.equal(p.timing().voices, 0); });
test('with the shared shell\'s mixer: nothing before the first press, then the mixer\'s own sounds by name, at their own level, into its effects bus', () => { const M = {ctx: null, bus: {}, buf: {horn: B}, level: n => n === 'horn' ? 0.5 : 1}, p = createPlaced({mixer: M}); p.listen(east);
  const early = p.play('horn', {x: 6, z: 0}); assert.ok(!early.playing, 'no sound card yet: quiet, and no error'); const sea = p.play('sea', {x: 6, z: 0, loop: true});
  const c = context(); M.ctx = c; M.bus = {sfx: {name: 'sfx'}}; const h = p.play('horn', {x: 6, z: 0}); assert.ok(h.playing); assert.ok(Math.abs(loud(c.made[0]) - 0.5 * (4 / 6) * (1 - 6 / 60)) < 1e-9); assert.equal(c.made[0].to.to.to, M.bus.sfx);
  for (let i = 0; i < 3; i++) p.listen(east); assert.ok(!sea.playing, 'not unpacked yet'); M.buf.sea = B; for (let i = 0; i < 3; i++) p.listen(east); assert.ok(sea.playing, 'the loop begins when its sound is there'); assert.ok(!p.play('nothing', {x: 1, z: 0}).playing); });
test('limits are checked', () => { assert.throws(() => createPlaced({ref: 10, max: 5}), RangeError); assert.throws(() => createPlaced({voices: 40}), RangeError); });
test('a placed ambience follows the player\'s Ambience row, everything else Sounds; a mixer without that line: Sounds', () => { const c = context(), into = [], node = n => ({name: n}), mixer = {ctx: c, buf: {pond: B, horn: B}, bus: {sfx: node('sfx'), amb: node('amb')}}, g0 = c.createGain.bind(c); c.createStereoPanner = undefined; c.createGain = () => { const g = g0(), k = g.connect; g.connect = to => { into.push(to.name); return k && k.call(g, to); }; return g; };
  const p = createPlaced({mixer}); p.listen(east); p.play('pond', {x: 1, z: 0, loop: true, bus: 'amb'}); p.play('horn', {x: 1, z: 0}); assert.deepEqual(into, ['amb', 'sfx']); delete mixer.bus.amb; p.play('pond', {x: 1, z: 0, loop: true, bus: 'amb'}); assert.equal(into.at(-1), 'sfx'); });
