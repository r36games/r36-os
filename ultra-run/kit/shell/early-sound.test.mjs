// Checked-against: kit/shell/ultra-shell.mjs createMixer; the site's mute script (public/assets/app.js, R36_BRIDGE). 20 Dec 2026.
// Made early, the sound is hidden and held until a press; refused, it is asked again; once it has played it is left alone; failing early, it is made at the press.
// 24 Dec: a loop asked for before the first press begins at that press, once.
import test from 'node:test'; import assert from 'node:assert/strict';
const B = {made: 0, asked: 0, allow: false, auto: false, broken: false, unpack: false, starts: []}, tick = () => new Promise(r => setImmediate(r));
const node = () => ({gain: {value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}}, connect() {}});
globalThis.window = globalThis.window || globalThis;
window.AudioContext = class extends EventTarget {
  constructor() { super(); if (B.broken) throw new Error('no sound yet'); B.made++; this.state = 'suspended'; this.destination = {}; this.decoded = 0; if (B.auto) queueMicrotask(() => this.to('running')); }
  to(s) { if (this.state !== s) { this.state = s; this.dispatchEvent(new Event('statechange')); } }
  createGain() { return node(); } createDynamicsCompressor() { return node(); } decodeAudioData(b, ok) { this.decoded++; if (B.unpack) setImmediate(() => ok({duration: 4})); }
  currentTime = 0; createBufferSource() { return {playbackRate: {}, connect() {}, start() { B.starts.push(this.buffer); }, stop() {}}; }
  async suspend() { this.to('suspended'); } async resume() { B.asked++; if (!B.allow) throw new Error('NotAllowedError'); this.to('running'); }
};
const {createMixer} = await import('./ultra-shell.mjs'), fresh = o => Object.assign(B, {made: 0, asked: 0, allow: false, auto: false, broken: false, unpack: false, starts: []}, o);
test('made early: hidden, nothing asked, nothing decoded', async () => { fresh(); const m = createMixer(); m.add('a', new ArrayBuffer(8)); m.make(); m.make(); await tick();
  assert.deepEqual([B.made, B.asked, m.ctx, m.bus, m.waiting(), m.play('a')], [1, 0, null, {}, false, null]); m.vol.sfx = .5; m.start(); assert.equal(B.made, 1); assert.equal(m.ctx.decoded, 1); assert.equal(m.bus.sfx.gain.value, .5); });
test('refused at one press, asked at the next, then left alone', async () => { fresh(); const m = createMixer(); m.make(); m.start(); await tick(); assert.ok(m.waiting()); B.allow = true; m.start(); await tick(); assert.ok(!m.waiting()); assert.equal(B.asked, 2);
  await m.ctx.suspend(); m.start(); await tick(); assert.deepEqual([B.asked, m.ctx.state], [2, 'suspended'], 'a page that muted it keeps it muted'); });
test('a browser that plays at once: held until the press', async () => { fresh({auto: true, allow: true}); let c; const AC = window.AudioContext; window.AudioContext = class extends AC { constructor() { super(); c = this; } }; const m = createMixer(); m.make(); await tick(); window.AudioContext = AC; assert.deepEqual([c.state, c.r36Held], ['suspended', true]); m.start(); assert.equal(c.r36Held, false); await tick(); assert.equal(m.ctx, c); assert.equal(c.state, 'running'); });
test('it fails early: made at the press, as before', () => { fresh({broken: true}); const m = createMixer(); m.make(); B.broken = false; m.start(); assert.equal(B.made, 1); assert.ok(m.ctx); });
test('never made early (the console): the first press makes it', () => { fresh(); const m = createMixer(); assert.equal(m.ctx, null); m.start(); assert.equal(B.made, 1); assert.ok(m.ctx); });
const song = (o = {}) => { fresh({allow: true, unpack: true}); const m = createMixer(); if (o.unpacked) m.buf.a = {duration: 4}; else m.add('a', new ArrayBuffer(8)); m.add('b', new ArrayBuffer(8)); return m; };
test('a song asked for before the press begins at the press, once', async () => { for (const early of [false, true]) for (const unpacked of [false, true]) { const m = song({unpacked}); if (early) m.make(); m.music('a'); await tick(); assert.equal(B.starts.length, 0); m.start(); await tick(); await tick(); assert.equal(B.starts.length, 1); assert.equal(m.loops.music.name, 'a'); m.start(); m.music('a'); await tick(); assert.equal(B.starts.length, 1); } });
test('the last word before the press counts, and no name takes it back', async () => { let m = song(); m.music('a'); m.music('b'); m.start(); await tick(); await tick(); assert.equal(B.starts.length, 1); assert.equal(m.loops.music.name, 'b'); m = song({unpacked: true}); m.music('a'); m.music(null); m.start(); await tick(); await tick(); assert.equal(B.starts.length, 0); });
test('asked for again at the press by the game itself: still once', async () => { for (const unpacked of [false, true]) { const m = song({unpacked}), begin = m.start; m.music('a'); m.start = () => { begin(); m.music('a'); }; m.start(); await tick(); await tick(); assert.equal(B.starts.length, 1); } });
test('music and the sound of the place are both remembered', async () => { const m = song(); m.music('a'); m.ambience('b'); m.start(); await tick(); await tick(); assert.deepEqual([B.starts.length, m.loops.music.name, m.loops.amb.name], [2, 'a', 'b']); });
