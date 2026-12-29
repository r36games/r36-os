// Checked-against: our notes section 4.5 ("unpacked in one block before the title (19)"), hills-rally-upgrade/game/src/unpack.mjs (the slices and the half-band doubling
// are its own, measured on a console there: three megabytes of music held the picture still for over a second just as the car set off) and its audio.mjs (in a set order, never
// waited for), ultra-run/ultra_audio.mjs (24 Dec 2026: ctx.ultraAnyRate is true where the console takes a recording as it comes, natively, in a few ms; an older console unpacks in
// one go on the game's own thread and stretches at the first play), kit/audio/index.mjs soundFiles (the web build carries .m4a beside where each .wav was),
// kit/shell/ultra-shell.mjs createMixer (M.ctx is empty until the first press on a console; M.buf, M.want, M.loop). 25 Dec 2026.
// (agents/fan/release/train/slices.mjs is another thing: a queue of finished work for a release. This is sound.)
//
// SOUNDS IN SLICES, BEHIND THE TITLE. The title never waits for a sound. The sounds come in by themselves, in the order the game names, a little at a time, so that no picture
// is held still; a sound that is asked for before it is in is simply not heard yet (music asked of the shell's mixer begins the moment it is in). No imports: one file.
//
//   import {loadInSlices} from './shell/sound-slices.mjs';
//   const sounds = loadInSlices({mixer: shell.audio, files: {click: 'assets/snd/click.wav', engine: 'assets/snd/engine.wav', music: 'assets/snd/music.wav'}});   // first what is heard first
//   ... and that is all: nothing is awaited. sounds.has('music'), sounds.left(), await sounds.ready(['engine']) and await sounds.done are there for a game that wants them.
//   Without the shell's mixer: loadInSlices({ctx: () => myContext, files, onEach: (name, buffer) => { mine[name] = buffer; }})
//
// What it does where: a browser unpacks beside the game already, so there it only keeps the order and keeps out of the title's way. A console of today takes a recording as it
// comes. An older console gets the slices: the numbers are turned and, where the sound card runs at twice the recording's rate or more, doubled, a few ms at a time with a rest between.

const pause = ms => new Promise(r => setTimeout(r, ms));
const K = 8, H = new Float32Array(K);   // windowed sinc, 16 taps, every other sample a straight copy. (25 Dec: ultra_audio.mjs double(), where this came from, has sin(pi x/2)/(pi x/2): its made samples lose half at 6 kHz and all above 8. Not here: they keep everything up to 9 kHz)
for (let k = 0; k < K; k++) { const x = k + .5, w = .42 + .5 * Math.cos(Math.PI * x / (K + .5)) + .08 * Math.cos(2 * Math.PI * x / (K + .5)); H[k] = w * Math.sin(Math.PI * x) / (Math.PI * x) * .5; }
{ let sum = 0; for (const v of H) sum += 2 * v; for (let k = 0; k < K; k++) H[k] /= sum; }

/** a plain one-voice 16-bit WAV: {rate, at, frames}, or null for anything else */
export function plainWav(ab) { const v = new DataView(ab); if (v.byteLength < 44 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) return null; let at = 12, rate = 0;
  while (at + 8 <= v.byteLength) { const id = v.getUint32(at), n = v.getUint32(at + 4, true);
    if (id === 0x666d7420) { if (v.getUint16(at + 8, true) !== 1 || v.getUint16(at + 10, true) !== 1 || v.getUint16(at + 22, true) !== 16) return null; rate = v.getUint32(at + 12, true); }
    else if (id === 0x64617461) return rate && !((at + 8) & 1) ? {rate, at: at + 8, frames: Math.min(n, v.byteLength - at - 8) >> 1} : null;
    at += 8 + n + (n & 1); }
  return null; }

/** the work of one sound, a slice at a time. turn(samples done in this slice) is awaited between slices: it rests, and says how many to do in the next */
export async function unpackInSlices(ctx, ab, turn) {
  const w = plainWav(ab); if (!w) return null;
  const from = new Int16Array(ab, w.at, w.frames); let to = new Float32Array(w.frames), rate = w.rate, n = await turn(0);
  for (let i = 0; i < w.frames;) { const e = Math.min(w.frames, i + n); for (let j = i; j < e; j++) to[j] = from[j] / 32768; const did = e - i; i = e; if (i < w.frames) n = await turn(did); }
  if (ctx.ultraAnyRate !== true) while (rate * 2 <= (ctx.sampleRate || 0) * 1.05) {   // to the sound card's own rate now, or an old console does it all at the first play
    const d = to, len = d.length, out = new Float32Array(len * 2); n = Math.max(64, n >> 3);   // (a doubled sample costs about eight turned ones)
    for (let a = 0; a < len;) { const e = Math.min(len, a + n);
      for (let i = a; i < e; i++) { out[2 * i] = d[i]; let v = 0; if (i >= K - 1 && i + K < len) for (let k = 0; k < K; k++) v += H[k] * (d[i - k] + d[i + 1 + k]); else for (let k = 0; k < K; k++) v += H[k] * ((i - k >= 0 ? d[i - k] : 0) + (i + 1 + k < len ? d[i + 1 + k] : 0)); out[2 * i + 1] = v; }
      const did = e - a; a = e; if (a < len) n = Math.max(64, (await turn(did * 8)) >> 3); }
    to = out; rate *= 2; }
  const b = ctx.createBuffer(1, to.length, rate); if ('_inter' in b) b._inter = to; else b.getChannelData(0).set(to);   // (an old console's own buffer takes it as it is, with no second copy)
  return b;
}

export function loadInSlices({files, mixer = null, ctx = null, onEach = null, fetchBytes = null, web = typeof window !== 'undefined' && !window.ULTRA, sliced = null, sliceMs = 3, restMs = 6, waitMs = 100, again = [5000, 15000, 45000],
  now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now(), rest = pause, log = e => console.error('[sound-slices]', e)} = {}) {
  const list = Array.isArray(files) ? files.map(f => Array.isArray(f) ? f : [f.name, f.file]) : Object.entries(files || {}).map(([k, v]) => [k, typeof v === 'string' ? v : v && v.file]);
  if (!list.length || list.some(([k, f]) => !k || !f)) throw new RangeError('sound-slices: files is {name: path}, in the order they are heard');
  const C = () => mixer ? mixer.ctx : typeof ctx === 'function' ? ctx() : ctx;
  const get = fetchBytes || (p => fetch(p).then(r => { if (!r.ok) throw Object.assign(new Error(p + ': ' + r.status), {gone: r.status === 404}); return r.arrayBuffer(); }));
  let m4a = web;   // (the web build's own copy first; a game that has none is asked once, not for every sound)
  const bytes = async p => { if (!m4a || !/\.wav$/i.test(p)) return get(p); try { return await get(p.replace(/\.wav$/i, '.m4a')); } catch (e) { const b = await get(p); m4a = false; return b; } };
  const have = new Set(), failed = new Set(), lost = [], waiters = [], S = {longest: 0, slices: 0, rests: 0};
  let size = 24000, t0 = 0;
  // one slice is over: note how long it took, rest, and size the next so that a slice takes about sliceMs
  const turn = async did => { const took = now() - t0; if (did > 0) { S.slices++; if (took > S.longest) S.longest = took; if (took > sliceMs * 1.25) size = Math.max(1024, size >> 1); else if (took < sliceMs * .5) size = Math.min(192000, size << 1); S.rests++; await rest(restMs); } t0 = now(); return size; };
  const unpack = async (c, ab) => { const old = sliced ?? (!web && c.ultraAnyRate !== true); let b = old ? await unpackInSlices(c, ab, turn) : null; if (!b) b = await new Promise((ok, bad) => { const p = c.decodeAudioData(ab.slice(0), ok, bad); if (p && p.then) p.then(ok, bad); }); return b; };
  const tell = () => { for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].names.every(n => have.has(n) || failed.has(n))) waiters.splice(i, 1)[0].ok(); };
  const give = (name, b) => { have.add(name); if (mixer) { mixer.buf[name] = b; if (mixer.bytes) delete mixer.bytes[name]; for (const s in mixer.want || {}) { const w = mixer.want[s]; if (w && w.name === name) mixer.loop(s, name, w.bus, w.fade); } }
    if (onEach) try { onEach(name, b); } catch (e) { log(e); } tell(); };
  // the bytes are fetched ahead, one after another, also before there is a sound card; unpacking waits for the card (on a console: the first press), then goes in the same order
  const got = new Map(), fetching = (async () => { for (const [name, file] of list) { got.set(name, bytes(file).then(b => b, e => { log(e); if (!(e && e.gone)) lost.push([name, file]); return null; })); await got.get(name); } })();
  const done = (async () => { for (const [name] of list) { while (!got.has(name)) await rest(1); const ab = await got.get(name); got.set(name, null);
      if (!ab) { failed.add(name); tell(); continue; }
      let c = C(); while (!c) { await rest(waitMs); c = C(); }
      try { give(name, await unpack(c, ab)); } catch (e) { log(e); failed.add(name); tell(); } await rest(restMs); }
    await fetching; return {loaded: [...have], failed: [...failed]}; })();
  // a sound that did not come (a gap in the Wi-Fi) is asked for again, three times, quietly behind the game (26 Dec 2026: a game stayed without it for the whole sitting). One that is not there at all is not
  const retried = done.then(async () => { for (const ms of again) { if (!lost.length) return; await rest(ms);
    for (const [name, file] of lost.splice(0)) { try { const ab = await bytes(file); let c = C(); while (!c) { await rest(waitMs); c = C(); } const b = await unpack(c, ab); failed.delete(name); give(name, b); } catch (e) { if (!(e && e.gone)) lost.push([name, file]); } await rest(restMs); } } });
  return {done, retried, has: n => have.has(n), failed: n => failed.has(n), left: () => list.length - have.size - failed.size,
    /** resolves when these are in (or could not be had) */
    ready: names => new Promise(ok => { waiters.push({names: [].concat(names), ok}); tell(); }),
    /** slices done, rests taken, the longest slice in ms, the size of a slice now */
    timing: () => ({...S, slice: size})};
}
