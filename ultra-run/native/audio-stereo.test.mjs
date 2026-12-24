// Checked-against: native/ultra_audio.c (aWide, N_PAN, sides()), ultra_audio.mjs (setStereo, PannerNode), Web Audio's equal-power rules for StereoPannerNode and PannerNode. 24 Dec 2026.
// LEFT AND RIGHT: headphones get two sides, the console's one speaker gets one channel that holds everything. Rendered with no sound card (ULTRA_AUDIO_OFFLINE), so every number is exact.
//   node --test native/audio-stereo.test.mjs           (needs out/x64/ultra_native.node; ULTRA_FX_NODE= another build)
process.env.ULTRA_AUDIO_OFFLINE = '1';
import {test} from 'node:test'; import assert from 'node:assert/strict'; import {createRequire} from 'node:module'; import {fileURLToPath} from 'node:url'; import path from 'node:path';
const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), NODE = process.env.ULTRA_FX_NODE || path.join(HERE, 'out', process.arch === 'arm64' ? 'a64' : 'x64', 'ultra_native.node');
const native = createRequire(import.meta.url)(NODE), {makeAudio} = await import('../ultra_audio.mjs'), SR = 24000;
let on = [];   // (one mixer for the whole file: what the last case played is stopped and has rung out before the next)
const start = how => { for (const s of on) s.stop(); on = []; native.aWide(0); const A = makeAudio(native), ctx = new A.AudioContext({sampleRate: SR}); for (let i = 0; i < 48; i++) { A.poll(); native.aRender(256); } A.setStereo({headphones: false, mono: false, ...how}); return {A, ctx}; };
const tone = (ctx, secs, amps, hz = 500) => { const n = Math.round(secs * SR), b = ctx.createBuffer(amps.length, n, SR); amps.forEach((a, c) => { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = a * Math.sin(2 * Math.PI * hz * i / SR); }); return b; };
const put = (ctx, b, ...through) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; let at = s; for (const n of through) at = at.connect(n); at.connect(ctx.destination); s.start(); on.push(s); return s; };
const pan = (ctx, p) => { const n = ctx.createStereoPanner(); n.pan.value = p; return n; };
const take = (A, secs) => { const L = [], R = []; for (let left = Math.round(secs * SR / 64); left > 0; left -= 4) { A.poll(); const o = native.aRender(256), f = o instanceof Float32Array ? o : new Float32Array(o); for (let i = 0; i < 256; i++) { L.push(f[2 * i]); R.push(f[2 * i + 1]); } } return {L, R}; };
const rms = (x, from = .2, to = 1) => { let s = 0, n = 0; for (let i = Math.floor(x.length * from); i < x.length * to; i++) { s += x[i] * x[i]; n++; } return Math.sqrt(s / n); };
const peak = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), step = x => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(5)}, wanted ${b.toFixed(5)}`);
const same = (o, what) => { for (let i = 0; i < o.L.length; i++) if (o.L[i] !== o.R[i]) assert.fail(`${what}: the sides differ at ${i}`); };
const one = (how, secs, make) => { const {A, ctx} = start(how); make(ctx); take(A, .1); const o = take(A, secs); ctx.close(); return o; };
const HP = {headphones: true}, mid = rms(one({}, .5, c => put(c, tone(c, .5, [.2]))).L);

test('headphones: a tone left is heard left only, a tone right right only, both as loud as in the middle', () => {
  const l = one(HP, .5, c => put(c, tone(c, .5, [.2]), pan(c, -1))), r = one(HP, .5, c => put(c, tone(c, .5, [.2]), pan(c, 1))), m = one(HP, .5, c => put(c, tone(c, .5, [.2]), pan(c, 0)));
  assert.ok(rms(l.R) < 1e-5, 'nothing on the right: ' + rms(l.R)); assert.ok(rms(r.L) < 1e-5, 'nothing on the left: ' + rms(r.L));
  near(rms(l.L), mid * Math.SQRT2, mid * .01, 'left'); near(rms(r.R), mid * Math.SQRT2, mid * .01, 'right'); near(rms(m.L), mid, mid * .002, 'the middle, left'); near(rms(m.R), mid, mid * .002, 'the middle, right'); });
test('the speaker: every place sounds the same on both and as loud as without a panner', () => {
  for (const p of [-1, -.4, 0, 1]) { const o = one({}, .5, c => put(c, tone(c, .5, [.2]), pan(c, p))); same(o, 'at ' + p); near(rms(o.L), mid, mid * .002, 'at ' + p); } });
test('a recording with two channels keeps them in headphones, also through a filter; the speaker gets both in one', () => {
  const o = one(HP, .5, c => put(c, tone(c, .5, [.3, 0]))); assert.ok(rms(o.R) < 1e-5, 'right is silent: ' + rms(o.R)); near(rms(o.L), .3 / Math.SQRT2, .003, 'left as recorded');
  const f = one(HP, .5, c => { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = 4000; put(c, tone(c, .5, [0, .3]), q); }); assert.ok(rms(f.L) < 1e-4, 'through a filter, left is silent: ' + rms(f.L)); assert.ok(rms(f.R) > .15, 'and right is there');
  const s = one({}, .5, c => put(c, tone(c, .5, [.3, 0]))); same(s, 'speaker'); near(rms(s.L), .15 / Math.SQRT2, .002, 'half of a one-sided recording, as always'); });
test('two channels stay apart at every speed, also while the speed glides (the mixer has a way of its own for each)', () => {
  for (const [name, set] of [['1.3', p => { p.value = 1.3; }], ['.7', p => { p.value = .7; }], ['gliding', p => { p.setTargetAtTime(1.6, 0, .4); }]]) { const o = one(HP, .5, c => set(put(c, tone(c, .5, [.3, 0])).playbackRate)); assert.ok(rms(o.R) < 1e-5, `${name}: right is silent: ${rms(o.R)}`); near(rms(o.L), .3 / Math.SQRT2, .004, name + ': left as recorded'); } });
test('nothing one-sided is lost on the speaker, and it never clips', () => {
  const o = one({}, .5, c => { put(c, tone(c, .5, [2.5], 400), pan(c, -1)); put(c, tone(c, .5, [2.5], 900), pan(c, 1)); }); same(o, 'both'); assert.ok(peak(o.L) <= .8911, 'peak ' + peak(o.L));
  const h = one(HP, .5, c => { put(c, tone(c, .5, [2.5], 400), pan(c, -1)); put(c, tone(c, .5, [2.5], 900), pan(c, 1)); }); assert.ok(peak(h.L) <= .8911 && peak(h.R) <= .8911, 'headphones: ' + peak(h.L) + ' ' + peak(h.R));
  const has = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { a += x[i] * Math.cos(2 * Math.PI * hz * i / SR); b += x[i] * Math.sin(2 * Math.PI * hz * i / SR); } return 2 * Math.hypot(a, b) / x.length; }; assert.ok(has(o.L, 400) > .2 && has(o.L, 900) > .2, 'both tones on the speaker'); });
test('Mono audio in Settings: headphones get everything on both sides', () => { const o = one({headphones: true, mono: true}, .5, c => put(c, tone(c, .5, [.2]), pan(c, 1))); same(o, 'mono'); near(rms(o.L), mid, mid * .002, 'as loud as the middle'); });
test('plugging in and out while it plays: no gap, no step, no jump in loudness', () => {
  const {A, ctx} = start({}); put(ctx, tone(ctx, 2, [.2])); put(ctx, tone(ctx, 2, [.1], 700), pan(ctx, -.8));   /* (2 s, longer than the test: a loop at its own speed drops its last frame each time round, an older fault of the mixer) */ const a = take(A, .3), quietest = step(a.L);
  A.setStereo({headphones: true}); const b = take(A, .3); A.setStereo({headphones: false}); const c = take(A, .3); ctx.close();
  const L = [...a.L, ...b.L, ...c.L].slice(SR / 20), R = [...a.R, ...b.R, ...c.R].slice(SR / 20);
  assert.ok(step(L) < quietest * 1.45 && step(R) < quietest * 1.45, `the largest step ${step(L).toFixed(4)} ${step(R).toFixed(4)}, before ${quietest.toFixed(4)}; at ${[L, R].map(x => { let w = 0; for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - x[i - 1]) > Math.abs(x[w] - x[w - 1] || 0)) w = i; return (w / SR + .05).toFixed(4) + ' s'; })} (in at ${(a.L.length / SR).toFixed(4)}, out at ${((a.L.length + b.L.length) / SR).toFixed(4)})`);
  for (const x of [L, R]) for (let i = 0; i + 480 < x.length; i += 240) { const v = rms(x.slice(i, i + 480), 0); assert.ok(v > .09 && v < .2, `20 ms at ${(i / SR).toFixed(2)} s: ${v.toFixed(3)}`); }
  same({L: c.L.slice(-2400), R: c.R.slice(-2400)}, 'out again'); assert.ok(b.L.some((v, i) => Math.abs(v - b.R[i]) > .01), 'in: two sides'); });
test('a sound sent across at once glides, it does not click', () => {
  const {A, ctx} = start(HP), n = pan(ctx, -1); put(ctx, tone(ctx, .5, [.2], 200), n); const a = take(A, .2); n.pan.value = 1; const b = take(A, .2); ctx.close();
  assert.ok(step([...a.L.slice(-1000), ...b.L]) < .2 * Math.SQRT2 * 2 * Math.PI * 200 / SR + .2 * Math.SQRT2 / 40, 'left: ' + step([...a.L.slice(-1000), ...b.L])); assert.ok(rms(b.L, .5) < 1e-4, 'and it has left the left side'); });
test('a place in 3D: beside, behind, a turned listener, and one that moves', () => {
  const at = (x, y, z, turn) => { const {A, ctx} = start(HP), n = ctx.createPanner(); n.setPosition(x, y, z); if (turn) ctx.listener.setOrientation(...turn); put(ctx, tone(ctx, .5, [.2]), n); take(A, .2); const o = take(A, .3); ctx.close(); return [rms(o.L), rms(o.R)]; };
  let [l, r] = at(5, 0, 0); assert.ok(r > .19 && l < 1e-3, `right of us: ${l} ${r}`); [l, r] = at(-5, 0, 0); assert.ok(l > .19 && r < 1e-3, `left: ${l} ${r}`);
  [l, r] = at(0, 0, -5); near(l, r, .001, 'in front'); [l, r] = at(0, 0, 5); near(l, r, .001, 'behind'); [l, r] = at(0, 0, -5, [1, 0, 0, 0, 1, 0]); assert.ok(l > .19 && r < 1e-3, `facing right, what was in front is on the left: ${l} ${r}`);
  const {A, ctx} = start(HP), n = new A.PannerNode(ctx, {positionX: -5}); put(ctx, tone(ctx, .5, [.2]), n); take(A, .2); n.positionX.value = 5; take(A, .2); const o = take(A, .2); ctx.close(); assert.ok(rms(o.R) > .19 && rms(o.L) < 1e-3, 'it moved over'); });
test('a bang on one side does not pull the middle over', () => {
  const {A, ctx} = start(HP); put(ctx, tone(ctx, .5, [.3], 300)); take(A, .2); put(ctx, tone(ctx, .5, [3], 5000), pan(ctx, 1)); take(A, .1); const o = take(A, .5); ctx.close();
  const has = (x, hz) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { a += x[i] * Math.cos(2 * Math.PI * hz * i / SR); b += x[i] * Math.sin(2 * Math.PI * hz * i / SR); } return 2 * Math.hypot(a, b) / x.length; }, l = has(o.L, 300), r = has(o.R, 300); assert.ok(Math.abs(20 * Math.log10(l / r)) < 1.5, `the middle tone: ${l.toFixed(4)} left, ${r.toFixed(4)} right`); });
