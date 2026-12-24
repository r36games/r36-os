// Checked-against: native/audio-replay.mjs (needs a record made by a real game run) and audio-fx.test.mjs (plays in real time, so two runs differ).
// Writes a made-up record for audio-replay.mjs when no game record is at hand: 60 seconds, engine loops with gliding pitch and level, 400 short sounds, loud bangs into the limiter,
// a filter, a delay and an echo. 23 Dec 2026.   ULTRA_AUDIO_OFFLINE=1 node native/audio-replay-make.mjs <build.node> <out.trace>
import {createRequire} from 'node:module'; import {writeFileSync} from 'node:fs'; import {serialize} from 'node:v8'; import path from 'node:path'; import {pathToFileURL} from 'node:url';
const [build, out] = process.argv.slice(2), native = createRequire(import.meta.url)(path.resolve(build)), {makeAudio} = await import(pathToFileURL(path.resolve(import.meta.dirname, '../ultra_audio.mjs')).href);
const log = [], sr = 24000; let frame = 0, seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, copy = v => ArrayBuffer.isView(v) ? v.slice() : Array.isArray(v) ? v.slice() : v;
const SKIP = new Set(['aTime', 'aEnded', 'aMp3', 'aStats', 'aRender']), wrap = {};
for (const k of Object.keys(native)) wrap[k] = typeof native[k] !== 'function' ? native[k] : (...a) => { const r = native[k](...a); if (!SKIP.has(k)) log.push([k, frame, a.map(copy)]); return r; };
const A = makeAudio(wrap), ctx = new A.AudioContext({sampleRate: sr}), noise = (s, amp, dc = 0) => { const n = Math.round(s * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = dc + amp * (rnd() - .5) * (1 - i / n) + .3 * amp * Math.sin(i * .05); return b; };
const engines = [0, 1, 2].map(i => { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = noise(.7 + i * .2, .8); s.loop = true; s.connect(g); g.connect(ctx.destination); s.start(0); return {s, g}; });
const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800; f.connect(ctx.destination); const d = ctx.createDelay(1); d.delayTime.value = .21; const dg = ctx.createGain(); dg.gain.value = .35; d.connect(dg); dg.connect(ctx.destination);
const c = ctx.createConvolver(); c.buffer = noise(.5, .4); c.connect(ctx.destination); const shots = [noise(.2, .9), noise(.4, 1.9, .37), noise(.08, .5)];
for (let k = 0; k < 400; k++) { const t = ctx.currentTime; for (const [i, e] of engines.entries()) { e.s.playbackRate.setTargetAtTime(.6 + rnd() * 1.6, t, .06); e.g.gain.setTargetAtTime(.1 + rnd() * .3, t, .05 + i * .02); }
  const s = ctx.createBufferSource(); s.buffer = shots[k % 3]; s.connect(k % 4 === 0 ? f : k % 4 === 1 ? d : k % 4 === 2 ? c : ctx.destination); if (k % 4 === 1) s.connect(ctx.destination); s.start(t + rnd() * .05); native.aRender(3584); frame += 3584; }
writeFileSync(out, serialize({sr, log})); console.log(log.length + ' calls, ' + (frame / sr).toFixed(1) + ' s'); process.exit(0);
