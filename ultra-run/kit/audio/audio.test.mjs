import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkSound, createMixer, createEngine, createSpace, createMusic, loadSounds, soundFiles, fetchSound, AUDIO_BUDGET} from './index.mjs'
function wav(rate = 24000, ch = 1, bits = 16, frames = 2400) {
  const n = frames * ch * bits / 8, b = new ArrayBuffer(44 + n), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * ch * bits / 8, true); v.setUint16(32, ch * bits / 8, true); v.setUint16(34, bits, true); w(36, 'data'); v.setUint32(40, n, true)
  return b
}
function fakeCtx() {
  const ctx = {sources: [], destination: {}, gainNodes: 0,
    createGain() { ctx.gainNodes++; return {gain: {value: 1}, connect() {}} },
    createBufferSource() { const s = {playbackRate: {value: 1}, started: false, stopped: false, connect() {}, disconnect() {}, start() { s.started = true }, stop() { s.stopped = true }}; ctx.sources.push(s); return s },
    async decodeAudioData(ab) { return {length: 2400, numberOfChannels: 1, duration: 0.1, sampleRate: 24000} }}
  return ctx
}
const buf = n => ({name: n, length: 2400, numberOfChannels: 1, duration: 2})
test('one format: WAV PCM 16-bit 24 kHz mono; OGG, MP3 and other WAVs throw', () => {
  assert.equal(checkSound('a.wav', wav()).seconds, 0.1)
  assert.throws(() => checkSound('a.ogg', new TextEncoder().encode('OggS....')), /OGG/)
  assert.throws(() => checkSound('a.mp3', new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0])), /MP3/)
  assert.throws(() => checkSound('a.mp3', new Uint8Array([0xff, 0xfb, 0x90, 0])), /MP3/)
  assert.throws(() => checkSound('b.wav', wav(44100, 2)), /44100 Hz 2 ch/)
  assert.throws(() => checkSound('c.wav', wav(24000, 1, 8)), RangeError)
})
test('mixer decodes only the kit format and keeps to the decoded-bytes budget', async () => {
  const m = createMixer(fakeCtx(), {decodedBytes: 20000})
  await m.decode('a.wav', wav()); await assert.rejects(m.decode('b.wav', wav(48000)), RangeError)
  m.keep('x', {length: 2400, numberOfChannels: 1}); assert.throws(() => m.keep('y', {length: 2400, numberOfChannels: 1}), RangeError)
  assert.throws(() => createMixer(fakeCtx(), {maxVoices: 40}), RangeError)
})
test('engine: two rungs either side of the rpm, equal power, at most four voices, a steady rpm sets nothing', () => {
  const ctx = fakeCtx(), m = createMixer(ctx)
  const e = createEngine(m, {on: [[1000, buf('on1')], [3000, buf('on3')], [5000, buf('on5')]], off: [[1000, buf('off1')], [4000, buf('off4')]]})
  m.begin(); e.update(2000, 1); m.end()
  assert.ok(m.t.voices <= AUDIO_BUDGET.engineVoices)
  m.begin(); e.update(2000, 1); m.end(); assert.equal(m.t.setsFrame, 0)
  for (let r = 1000; r <= 6500; r += 50) { m.begin(); e.update(r, (r / 1000) % 1); m.end() }
  assert.ok(m.t.voicesMax <= 4, String(m.t.voicesMax)); m.checkBudget()
  assert.throws(() => createEngine(m, {on: [[3000, buf()], [1000, buf()]]}), RangeError)
})
test('space: gain falls with distance, silent past max, louder emitters take voices when the mixer is full', () => {
  const m = createMixer(fakeCtx(), {maxVoices: 2}), sp = createSpace(m, {ref: 4, max: 60})
  const near = sp.add(buf('a'), 2, 0), mid = sp.add(buf('b'), 20, 0), far = sp.add(buf('c'), 80, 0)
  sp.update(0, 0); assert.ok(near.heard > mid.heard && mid.heard > 0 && far.heard === 0)
  assert.ok(near.v.src && mid.v.src && !far.v.src)
  const loud = sp.add(buf('d'), 1, 0); sp.update(0, 0); assert.ok(loud.v.src && !mid.v.src)
  assert.ok(m.t.voices <= 2)
  far.vx = -30; far.x = 30; sp.update(0, 0)   /* closing at 30 m/s: pitched up when it gets a voice */
})
test('music crossfades over the fade time, then the old track stops', () => {
  const ctx = fakeCtx(), m = createMixer(ctx), mu = createMusic(m, {fade: 2, gain: 0.8})
  mu.play('a', buf('a')); mu.play('b', buf('b')); assert.ok(mu.fading)
  for (let i = 0; i < 60; i++) mu.update(1 / 60)
  assert.ok(mu.fading); for (let i = 0; i < 61; i++) mu.update(1 / 60)
  assert.equal(mu.fading, false); assert.equal(m.t.voices, 1); assert.equal(mu.track, 'b')
})

test('loadSounds decodes the ultra-game.json sounds map by trigger', async () => {
  const m = createMixer(fakeCtx()), got = []
  const b = await loadSounds(m, {idle: {file: 'a/idle.wav', class: 'engine/pwc'}, click: 'a/ui.wav'}, {fetchBytes: async p => { got.push(p); return wav() }})
  assert.deepEqual(Object.keys(b).sort(), ['click', 'idle']); assert.deepEqual(got.sort(), ['a/idle.wav', 'a/ui.wav'])
  await assert.rejects(loadSounds(m, {x: {class: 'fx/ui'}}, {fetchBytes: async () => wav()}), RangeError)
})
const m4a = () => { const u = new Uint8Array(32); u.set([0, 0, 0, 24], 0); u.set([...'ftypM4A '].map(c => c.charCodeAt(0)), 4); return u.buffer }
test('web build sound: the .m4a beside the .wav on the web, always the .wav on the console', async () => {
  assert.deepEqual(soundFiles('a/engine.wav', {web: true}), ['a/engine.m4a', 'a/engine.wav'])
  assert.deepEqual(soundFiles('a/engine.wav', {web: false}), ['a/engine.wav'])
  assert.deepEqual(soundFiles('a/engine.m4a', {web: true}), ['a/engine.m4a'])
  const asked = [], have = {'a/x.m4a': m4a(), 'a/x.wav': wav(), 'a/y.wav': wav()}
  const fetchBytes = async p => { asked.push(p); if (!have[p]) throw new Error(p + ': 404'); return have[p] }
  assert.equal(await fetchSound('a/x.wav', {web: true, fetchBytes}), have['a/x.m4a'])
  assert.equal(await fetchSound('a/y.wav', {web: true, fetchBytes}), have['a/y.wav'])            // no .m4a: the .wav
  assert.equal(await fetchSound('a/x.wav', {web: false, fetchBytes}), have['a/x.wav'])           // the console never asks for .m4a
  assert.deepEqual(asked, ['a/x.m4a', 'a/y.m4a', 'a/y.wav', 'a/x.wav'])
  await assert.rejects(fetchSound('a/z.wav', {web: true, fetchBytes}), /z.wav: 404/)
})
test('MP4 passes the format check on the web only; the console still takes WAV alone', async () => {
  assert.equal(checkSound('x.m4a', m4a(), {web: true}).container, 'MP4')
  assert.throws(() => checkSound('x.m4a', m4a(), {web: false}), /not a WAV/)
  assert.throws(() => checkSound('x.m4a', m4a()), /not a WAV/)                                     // node has no window: console rules
  const got = await loadSounds(createMixer(fakeCtx(), {web: true}), {hit: {file: 'a/x.wav'}}, { fetchBytes: async p => { if (p !== 'a/x.m4a') throw new Error(p); return m4a() }})
  assert.ok(got.hit)
  await assert.rejects(loadSounds(createMixer(fakeCtx()), {hit: {file: 'a/x.wav'}}, {web: false, fetchBytes: async () => m4a()}), /not a WAV/)
})
