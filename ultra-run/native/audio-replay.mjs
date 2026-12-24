// Checked-against: native/audio-dc.test.mjs and audio-peak.test.mjs play through the real mixer in real time, so two runs of a
// game never mix the same frames (17 Dec 2026: two BLACKLINE runs on one build differ from byte 663,553). This records every
// call a game makes into the mixer, with the mixer frame it came at, and plays that record through two builds of the mixer
// offline (ULTRA_AUDIO_OFFLINE=1, aRender), frame for frame, so a mixer change can be proved to leave a game's sound byte for
// byte the same.
//   record: ULTRA_AUDIO_TRACE=/path/bl.trace node ultra-run.mjs blackline --offscreen --autostart=free --seconds=20
//   compare: node native/audio-replay.mjs /path/bl.trace old/ultra_native.node new/ultra_native.node
import {writeFileSync, readFileSync} from 'node:fs'; import {serialize, deserialize} from 'node:v8'; import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process'; import {createHash} from 'node:crypto'; import {fileURLToPath} from 'node:url';
const SKIP = new Set(['aTime', 'aEnded', 'aMp3', 'aStats', 'aRender', 'aRead', 'aHeld']), GIVES = new Set(['aBuffer', 'aStore', 'aStore16']), TAKES = {aSrc: 1, aDrop: 0};   // (they read; the mix does not depend on them)
export function traceNative(native, file) { const log = []; let sr = 24000;
  const copy = v => ArrayBuffer.isView(v) || v instanceof ArrayBuffer ? v.slice() : Array.isArray(v) ? v.map(copy) : v;
  const out = {}; for (const k of Object.keys(native)) { const f = native[k]; if (typeof f !== 'function') { out[k] = f; continue; } if (k === 'aMp3Go') continue;   /* (the record needs an MP3 opened there and then) */
    out[k] = (...a) => { const t = native.aTime ? native.aTime() : 0, kept = SKIP.has(k) ? null : a.map(copy), r = f(...a); if (k === 'aOpen' && r) sr = r; if (kept) log.push(GIVES.has(k) ? [k, Math.round(t * sr), kept, r] : [k, Math.round(t * sr), kept]); return r; }; }
  process.on('exit', () => { try { writeFileSync(file, serialize({sr, log})); } catch {} }); return out; }
// (24 Dec 2026) A record made with the recordings store (aStore, aStore16) through a build from before it: the script doubled the sound there,
// a loop with its own ends, so that is done here, when it is first played. So a real game can still be compared with the mixer it had.
function asBefore(native) { const kept = new Map(); let h = null, next = 1 << 24;
  const twice = (d, round) => { const n = d.length, out = new Float32Array(n * 2), at = i => round ? d[((i % n) + n) % n] : i >= 0 && i < n ? d[i] : 0; for (let i = 0; i < n; i++) { out[2 * i] = d[i]; let acc = 0; for (let k = 0; k < 8; k++) acc += h[k] * (at(i - k) + at(i + 1 + k)); out[2 * i + 1] = acc; } return out; };
  const keep = (chans, sr, out) => { kept.set(next, {chans, sr, out, made: {}}); return next++; };
  return {aHalf: x => { h = x; }, aDrop: () => {}, aStore: (l, n, sr, out) => keep(l.map(x => x.subarray(0, n)), sr, out), aStore16: (b, at, ch, n, sr, out) => { const v = new DataView(b, at); return keep(Array.from({length: ch}, (_, c) => Float32Array.from({length: n}, (_, i) => v.getInt16((i * ch + c) * 2, true) / 32768)), sr, out); },
    aSrc: (node, id, loop) => { const k = kept.get(id); if (!k) return native.aSrc(node, id, loop); if (k.made[loop] === undefined) { let {chans, sr} = k; while (sr * 2 <= k.out * 1.05) { chans = chans.map(x => twice(x, loop)); sr *= 2; } const ch = chans.length, f = new Float32Array(chans[0].length * ch); chans.forEach((x, c) => { for (let i = 0; i < x.length; i++) f[i * ch + c] = x[i]; }); k.made[loop] = native.aBuffer(f, ch, sr); if (k.made[loop] < 0) throw new Error('the older build has no place left for a recording'); } return native.aSrc(node, k.made[loop], loop); }}; }
// renders a record through one build; the mix as 32-bit float, two channels
function render(trace, addon) { const its = createRequire(import.meta.url)(addon), native = its.aStore ? its : {...its, ...asBefore(its)}, {log} = deserialize(readFileSync(trace)), parts = [], now = new Map(); let at = 0;   // now: a recording's number in the record -> its number here
  const to = f => { while (at < f) { const n = Math.ceil((f - at) / 64) * 64, b = native.aRender(n); if (!b) return; parts.push(Buffer.from(b.buffer, b.byteOffset, b.byteLength)); at += n; } };
  for (const [k, f, a, was] of log) { if (f > at) to(f); if (k in TAKES && now.has(a[TAKES[k]])) a[TAKES[k]] = now.get(a[TAKES[k]]); const r = native[k](...a); if (GIVES.has(k)) now.set(was, r); }
  to(at + 24000); return Buffer.concat(parts); }
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [trace, a, b, outFile] = process.argv.slice(2);
  if (process.env.ULTRA_REPLAY_ONE) { writeFileSync(outFile, render(trace, a)); process.exit(0); }
  const one = (addon, f) => { const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), trace, addon, '', f], {env: {...process.env, ULTRA_REPLAY_ONE: '1', ULTRA_AUDIO_OFFLINE: '1', ULTRA_AUDIO_DUMP: ''}, encoding: 'utf8', maxBuffer: 1 << 26});
    if (r.status !== 0) throw new Error(addon + ': ' + (r.stderr || '').slice(-400)); return readFileSync(f); };
  const A = one(a, trace + '.a.f32'), B = one(b, trace + '.b.f32'), fa = new Float32Array(A.buffer, A.byteOffset, A.length / 4), fb = new Float32Array(B.buffer, B.byteOffset, B.length / 4);
  let first = -1, most = 0, pk = 0; for (let i = 0; i < Math.min(fa.length, fb.length); i++) { const d = Math.abs(fa[i] - fb[i]); if (d > 0 && first < 0) first = i; if (d > most) most = d; pk = Math.max(pk, Math.abs(fa[i])); }
  const h = x => createHash('sha256').update(x).digest('hex').slice(0, 16), {log} = deserialize(readFileSync(trace));
  console.log(JSON.stringify({calls: log.length, seconds: +(fa.length / 2 / 24000).toFixed(2), peak: +pk.toFixed(4), identical: A.equals(B), firstDiffSample: first, largestDiff: most, sha256: [h(A), h(B)]}));
  process.exit(A.equals(B) ? 0 : 1); }
