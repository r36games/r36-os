// ECHOES (0.3.7, 17 Dec 2026): DelayNode and ConvolverNode play through the real mixer (native/ultra_audio.c + ultra_fx.h)
// with ULTRA_AUDIO_DUMP capturing the output as played (after the master guard: the 10 Hz DC block and the -1 dBFS limiter,
// which every reference here also goes through). Covers: a short response convolved exactly (normalize on and off), a long
// one whose fitted tail keeps its decay time and level, a delay with feedback, a dry and a wet send from one source,
// disconnect(node), no clipping however hot the echoes run, and the sound thread's time per 64-frame block.
//   node --test native/audio-fx.test.mjs           (needs out/x64/ultra_native.node; ULTRA_FX_NODE= another build)
import '../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process'; import {readFileSync, rmSync, existsSync, writeFileSync} from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const HERE = path.dirname(path.dirname(new URL(import.meta.url).pathname)), NODE = process.env.ULTRA_FX_NODE || path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node');
const SR = 24000, R = Math.exp(-2 * Math.PI * 10 / SR);
let seq = 0;
// (the mixer plays no recording under 2 frames, so the impulses are 2 long)
// runs `body` (it has A, ctx, sr, imp(), noiseIR(seconds, rt60, seed, amp) and `out` for numbers back) for `secs`; gives the first channel and out
function play(body, secs, env = {}, rate = SR) {
  const tag = process.pid + '-' + (seq++), dump = path.join(os.tmpdir(), 'r36-fx-' + tag + '.f32'), js = path.join(os.tmpdir(), 'r36-fx-' + tag + '.mjs'), res = dump + '.json';
  writeFileSync(js, `import {createRequire} from 'node:module'; import {writeFileSync} from 'node:fs'; const req = createRequire(${JSON.stringify(path.join(HERE, 'ultra-run.mjs'))});
const native = req(${JSON.stringify(NODE)}); const {makeAudio} = await import(${JSON.stringify(path.join(HERE, 'ultra_audio.mjs'))});
const A = makeAudio(native), ctx = new A.AudioContext({sampleRate: ${rate}}), sr = ctx.sampleRate, out = {};
const imp = (n = 2, at = 0, v = 0.5) => { const b = ctx.createBuffer(1, n, sr); b.getChannelData(0)[at] = v; return b; };
const noiseIR = (secs, rt, seed = 1, amp = 1) => { let s = seed; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
  const n = Math.round(secs * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = amp * rnd() * Math.pow(10, -3 * i / sr / rt); return b; };
${body}
await new Promise(r => setTimeout(r, ${Math.round(secs * 1000)})); out.stats = A.stats(); writeFileSync(${JSON.stringify(res)}, JSON.stringify(out)); ctx.close(); process.exit(0);`);
  const r = spawnSync(process.execPath, [js], {env: {...process.env, ...env, ULTRA_AUDIO_DUMP: dump, SDL_AUDIODRIVER: 'dummy'}, encoding: 'utf8', timeout: 60000}); rmSync(js, {force: true});
  assert.ok(existsSync(dump), 'no audio dump: ' + (r.stderr || r.stdout || '').slice(-600));
  const buf = readFileSync(dump); rmSync(dump, {force: true}); const f = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  const x = new Float32Array(f.length / 2); for (let i = 0; i < x.length; i++) x[i] = f[2 * i];
  const o = existsSync(res) ? JSON.parse(readFileSync(res, 'utf8')) : {}; rmSync(res, {force: true}); return {x, o, log: r.stdout};
}
const dcBlock = h => { const y = new Float64Array(h.length); let dx = 0, dy = 0; for (let i = 0; i < h.length; i++) { const v = h[i] - dx + R * dy; dx = h[i]; dy = v; y[i] = v; } return y; };
const onset = (x, th = 1e-4) => { for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > th) return i; return -1; };
const lcg = seed => { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5; };
const refIR = (secs, rt, seed, amp = 1) => { const r = lcg(seed), n = Math.round(secs * SR), d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = amp * r() * Math.pow(10, -3 * i / SR / rt); return d; };
const chromeScale = (h, sr) => { let p = 0; for (const v of h) p += v * v; p = Math.sqrt(p / h.length); if (p < 0.000125) p = 0.000125; return 1 / p * Math.pow(10, 0.00125 * 0.05) * 44100 / sr; };
const rt60 = (y, from, sr) => { const L = y.length, e = new Float64Array(L - from + 1); for (let i = L - 1; i >= from; i--) e[i - from] = e[i - from + 1] + y[i] * y[i];
  let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; for (let i = 0; i < (L - from) * .9; i += 16) { const db = 10 * Math.log10(e[i] / e[0] + 1e-30); if (db < -25) break; if (db > -5) continue; const t = i / sr; sx += t; sy += db; sxx += t * t; sxy += t * db; m++; }
  return -60 / ((m * sxy - sx * sy) / (m * sxx - sx * sx)); };
// the first sample of the response's own onset in the output (the response starts with a non-zero sample)
const align = (x, th) => onset(x, th);

test('a short response is convolved exactly (normalize off): output = impulse * response, after the master DC block', {timeout: 60000}, () => {
  const h = refIR(0.06, 0.03, 7, 0.4), ref = dcBlock(h);   // 1440 frames, under the exact part
  const {x} = play(`const c = ctx.createConvolver(); c.normalize = false; c.buffer = noiseIR(0.06, 0.03, 7, 0.4); c.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = imp(2, 0, 1); s.connect(c); s.start(ctx.currentTime + 0.1);`, 0.6);
  const t = align(x, Math.abs(h[0]) * 0.5); assert.ok(t > 0, 'no sound came out'); let err = 0;
  for (let i = 0; i < h.length; i++) err = Math.max(err, Math.abs(x[t + i] - ref[i]));
  assert.ok(err < 2e-5, 'largest error ' + err.toExponential(2) + ' (limit 2e-5)');
});

test('normalize on scales the response as Web Audio (Chromium) does', {timeout: 60000}, () => {
  const h = refIR(0.05, 0.03, 9, 0.01), k = chromeScale(h, SR), ref = dcBlock(h.map(v => v * k * 0.02));
  const {x} = play(`const c = ctx.createConvolver(); c.buffer = noiseIR(0.05, 0.03, 9, 0.01); c.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = imp(2, 0, 0.02); s.connect(c); s.start(ctx.currentTime + 0.1);`, 0.6);
  const t = align(x, Math.abs(ref[0]) * 0.5); let err = 0, pk = 0; for (let i = 0; i < h.length; i++) { err = Math.max(err, Math.abs(x[t + i] - ref[i])); pk = Math.max(pk, Math.abs(ref[i])); }
  assert.ok(pk > 0.01, 'reference too quiet'); assert.ok(err < pk * 1e-3, 'error ' + err.toExponential(2) + ' of peak ' + pk.toFixed(3));
});

test('a 2 s hall: the head is exact, the fitted tail keeps the decay time (within 15 %) and the level (within 1.5 dB)', {timeout: 60000}, () => {
  const RT = 1.2, h = refIR(2, RT, 3, 0.3), ref = dcBlock(h);
  const {x} = play(`const c = ctx.createConvolver(); c.normalize = false; c.buffer = noiseIR(2, ${RT}, 3, 0.3); c.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = imp(2, 0, 1); s.connect(c); s.start(ctx.currentTime + 0.1);`, 2.8);
  const t = align(x, Math.abs(h[0]) * 0.5), y = x.subarray(t, t + h.length), H = 2048 - 64; let err = 0;
  for (let i = 0; i < H; i++) err = Math.max(err, Math.abs(y[i] - ref[i]));
  assert.ok(err < 2e-5, 'head error ' + err.toExponential(2));
  let ea = 0, eb = 0; for (let i = 2048; i < h.length; i++) { ea += y[i] * y[i]; eb += ref[i] * ref[i]; }
  const db = 10 * Math.log10(ea / eb), rt = rt60(y, 2048, SR), want = rt60(Float32Array.from(ref), 2048, SR);
  console.log(`  tail level ${db.toFixed(2)} dB, decay ${rt.toFixed(3)} s (response ${want.toFixed(3)} s)`);
  assert.ok(Math.abs(db) < 1.5, 'tail level off by ' + db.toFixed(2) + ' dB'); assert.ok(Math.abs(rt / want - 1) < 0.15, 'decay ' + rt.toFixed(3) + ' s, response ' + want.toFixed(3) + ' s');
});

test('a delay with feedback: echoes every 0.2 s, each half the one before; the dry sound on its own way too', {timeout: 60000}, () => {
  const {x} = play(`const d = ctx.createDelay(1); d.delayTime.value = 0.2; const fb = ctx.createGain(); fb.gain.value = 0.5; d.connect(fb); fb.connect(d);
const wet = ctx.createGain(); wet.gain.value = 1; d.connect(wet); wet.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = imp(2, 0, 0.8); s.connect(ctx.destination); s.connect(d); s.start(ctx.currentTime + 0.1);`, 1.3);
  const t = onset(x, 1e-3); assert.ok(t > 0); assert.ok(Math.abs(x[t] - 0.8) < 0.01, 'dry ' + x[t]);
  for (let k = 1; k <= 4; k++) { const at = t + Math.round(0.2 * SR * k); let pk = 0, pi = 0; for (let i = at - 3; i <= at + 3; i++) if (Math.abs(x[i]) > pk) { pk = Math.abs(x[i]); pi = i; }
    assert.equal(pi, at, 'echo ' + k + ' at ' + (pi - t) + ' frames, want ' + (at - t)); assert.ok(Math.abs(pk / (0.8 * Math.pow(0.5, k - 1)) - 1) < 0.02, 'echo ' + k + ' level ' + pk.toFixed(4)); }
});

test('disconnect(node) takes one way out away and leaves the other', {timeout: 60000}, () => {
  const {x} = play(`const d = ctx.createDelay(1); d.delayTime.value = 0.1; d.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = imp(2, 0, 0.5); s.connect(ctx.destination); s.connect(d); s.disconnect(d); s.start(ctx.currentTime + 0.1);`, 0.6);
  const t = onset(x, 1e-3); let late = 0; for (let i = t + 2390; i < t + 2410; i++) late = Math.max(late, Math.abs(x[i]));   /* (where the 0.1 s echo would land; the DC block's own slow tail of the impulse is about 1e-3) */
  assert.ok(Math.abs(x[t] - 0.5) < 0.01, 'dry sound missing'); assert.ok(late < 1e-2, 'the echo still played (' + late + ')');
});

test('no clipping: a 2.5x square through a hot reverb and a 0.95 feedback delay stays under -0.5 dBFS', {timeout: 60000}, () => {
  const {x} = play(`const n = sr, b = ctx.createBuffer(1, n, sr), dd = b.getChannelData(0); for (let i = 0; i < n; i++) dd[i] = Math.floor(i / 30) % 2 ? 2.5 : -2.5;
const c = ctx.createConvolver(); c.buffer = noiseIR(1.5, 1.2, 5); const wet = ctx.createGain(); wet.gain.value = 4; c.connect(wet); wet.connect(ctx.destination);
const d = ctx.createDelay(1); d.delayTime.value = 0.05; const fb = ctx.createGain(); fb.gain.value = 0.95; d.connect(fb); fb.connect(d); d.connect(ctx.destination);
const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.connect(c); s.connect(d); s.start();`, 2.0);
  let pk = 0, clip = 0; for (const v of x) { const a = Math.abs(v); if (a > pk) pk = a; if (a >= 0.999) clip++; }
  assert.ok(pk > 0.5, 'did not play'); assert.ok(20 * Math.log10(pk) <= -0.5, 'peak ' + (20 * Math.log10(pk)).toFixed(2) + ' dBFS'); assert.equal(clip, 0);
});

// the sound thread's time: a 2 s hall, a feedback delay and a looped recording, 3 s; reports ms per 64-frame block and the
// share of real time. The bar here is the PC's; the console's numbers come from native/fx-bench.c (see its header).
for (const rate of [24000, 48000]) test(`CPU per block at ${rate / 1000} kHz: echoes under 2 % of real time on this machine`, {timeout: 60000}, () => {
  const {o} = play(`const c = ctx.createConvolver(); c.buffer = noiseIR(2, 1.5, 2); const wet = ctx.createGain(); wet.gain.value = .3; c.connect(wet); wet.connect(ctx.destination);
const d = ctx.createDelay(2); d.delayTime.value = 0.33; const fb = ctx.createGain(); fb.gain.value = 0.6; d.connect(fb); fb.connect(d); d.connect(ctx.destination);
const n = sr, b = ctx.createBuffer(1, n, sr), dd = b.getChannelData(0); for (let i = 0; i < n; i++) dd[i] = 0.3 * Math.sin(i * 0.05) * (1 + Math.sin(i * 0.0003));
const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(ctx.destination); s.connect(c); s.connect(d); s.start();`, 3, {}, rate);
  const [audio, mix, fx, blocks] = o.stats; assert.ok(audio > 2, 'only ' + audio + ' s mixed');
  const perBlock = fx / blocks * 1e3, share = fx / audio * 100;
  console.log(`  ${rate} Hz: echoes ${perBlock.toFixed(4)} ms a block, ${share.toFixed(2)} % of real time (whole mixer ${(mix / audio * 100).toFixed(2)} %)`);
  assert.ok(share < 2, 'echoes took ' + share.toFixed(2) + ' % of real time');
});
