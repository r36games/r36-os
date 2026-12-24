// Checked-against: native/ultra_audio.c (the source loop, aLoopEdge) and ultra_audio.mjs (_asLoop, resample). 24 Dec 2026.
// A LOOP IS A WHEEL: after its last sample comes its first, at every speed, also when the recording is doubled for a 48 kHz card.
// Held against the same samples laid end to end in one plain recording. Whole games: dev/sound-queue/loops.mjs.
//   node --test native/audio-loop.test.mjs           (needs out/x64/ultra_native.node; ULTRA_FX_NODE= another build)
import {test} from 'node:test'; import assert from 'node:assert/strict'; import {spawnSync} from 'node:child_process'; import {createRequire} from 'node:module'; import {fileURLToPath} from 'node:url'; import path from 'node:path';
const ME = fileURLToPath(import.meta.url), HERE = path.dirname(path.dirname(ME)), NODE = process.env.ULTRA_FX_NODE || path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node');
if (process.env.LOOP_ONE) { const {SR, ch, speed, frames, turns} = JSON.parse(process.env.LOOP_ONE), native = createRequire(import.meta.url)(NODE), {makeAudio} = await import('../ultra_audio.mjs');
  const A = makeAudio(native), ctx = new A.AudioContext({sampleRate: SR}), at = (i, c) => .3 * Math.sin(2 * Math.PI * (5 + c) * i / frames) + .1 * Math.sin(2 * Math.PI * 11 * i / frames);   // whole waves: this loop fits itself
  const play = (loop, copies) => { const b = ctx.createBuffer(ch, frames * copies, 24000); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = at(i % frames, c); }
    for (let k = 0; k < 64; k++) native.aRender(256); const s = ctx.createBufferSource(); s.buffer = b; s.loop = loop; s.playbackRate.value = speed; s.connect(ctx.destination); s.start(0, loop ? 0 : frames * 2 / 24000);
    const n = Math.floor(frames * turns / speed * SR / 24000), o = native.aRender(n), x = []; for (let i = 0; i < n; i++) x.push(o[2 * i]); s.stop(); return x; };
  const loop = play(true, 1), flat = play(false, turns + 4); let off = 0, peak = 0; const from = Math.ceil(16 / speed * SR / 24000);   /* (the plain one starts inside a recording, so both have neighbours) */
  for (let i = from; i < loop.length; i++) { off = Math.max(off, Math.abs(loop[i] - flat[i])); peak = Math.max(peak, Math.abs(flat[i])); } console.log(JSON.stringify({off, peak})); process.exit(0); }
const run = o => { const r = spawnSync(process.execPath, [ME], {env: {...process.env, NODE_TEST_CONTEXT: '', ULTRA_AUDIO_OFFLINE: '1', LOOP_ONE: JSON.stringify(o)}, encoding: 'utf8'}); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
for (const SR of [24000, 48000]) for (const ch of [1, 2]) test(`${ch} channel${ch > 1 ? 's' : ''} at ${SR}: ten turns of a loop are ten copies laid end to end`, () => {
  for (const speed of [1, .5, .83, 1.27, 2.1]) { const r = run({SR, ch, speed, frames: 480, turns: 10}); assert.ok(r.peak > .2, 'it is heard: ' + r.peak); assert.ok(r.off < 2e-4, `at ${speed} times its speed it is ${r.off} away`); } });
test('a loop shorter than the filter that doubles it', () => { const r = run({SR: 48000, ch: 1, speed: 1, frames: 24, turns: 10}); assert.ok(r.peak > .2 && r.off < 2e-4, JSON.stringify(r)); });
