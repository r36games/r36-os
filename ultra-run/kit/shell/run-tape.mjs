// Checked-against: replay.mjs (PoseTape: a ring of objects for the last moments, and serialiseTape, a ghost as JSON text that drops every other sample to fit 192 KB). 25 Dec 2026.
// A WHOLE RUN ON TAPE. Same calls as PoseTape for the game (record, len, at, sample, clear), but the samples lie in plain number arrays, a piece of half a minute at a time, so ten minutes
// cost 2.5 MB and nothing is thrown away while driving. packRun() makes one small file of it (three minutes of BLACKLINE, 35 fields: 82 KB), openRun() reads it back, on any device.
//   const tape = new RunTape({fields: ['x', 'z', 'yaw', ...], angles: ['yaw'], steps: {x: .01, z: .01, yaw: .001}, flat: ['gear'], hz: 30, minutes: 10});
//   tape.record(state);            30 times a second        tape.sample(pos, out)      between two samples: numbers glide, angles take the short way, flat ones step
//   const file = await packRun(tape, {game, version, car, score, ...}, others);        const {tape, others, about} = await openRun(file);
// steps: the smallest change that is kept (a centimetre, a thousandth of a radian). A field without one keeps .005.
const PIECE = 900, MAGIC = [82, 51, 54, 82], FORMAT = 1;   // "R36R"
export class RunTape {
  constructor({fields, angles = [], flat = [], steps = {}, hz = 30, minutes = 10} = {}) {
    if (!Array.isArray(fields) || !fields.length || new Set(fields).size !== fields.length) throw Error('bad field list');
    for (const k of [...angles, ...flat]) if (!fields.includes(k)) throw Error('unknown ' + k);
    Object.assign(this, {fields: [...fields], angles: [...angles], flat: [...flat], steps: Object.fromEntries(Object.entries(steps).filter(([k]) => fields.includes(k))), hz, minutes}); this.most = Math.max(2, Math.ceil(minutes * 60 * hz / PIECE)); this.how = fields.map(k => angles.includes(k) ? 1 : flat.includes(k) ? 2 : 0); this.clear();
  }
  clear() { this.pieces = []; this.len = 0; this.dropped = 0; }
  /** one moment. A field that is missing or not a number is written as the one before it: a tape never stops a drive */
  record(s) {
    const at = this.len % PIECE, F = this.fields, w = F.length; if (!at) { this.pieces.push(new Float32Array(PIECE * w)); }
    const p = this.pieces[this.pieces.length - 1]; let o = at * w; const before = at ? o - w : -1;
    for (let i = 0; i < w; i++) { const v = +s[F[i]]; p[o + i] = v - v === 0 ? v : before >= 0 ? p[before + i] : 0; }
    this.len++; if (this.pieces.length > this.most) { this.pieces.shift(); this.len -= PIECE; this.dropped += PIECE; }   // (longer than the tape: its first half minute goes)
  }
  /** the seconds on the tape */
  get seconds() { return this.len / this.hz; }
  /** as it is now, for packing or watching while the drive goes on writing */
  still() { const t = Object.create(RunTape.prototype); return Object.assign(t, this, {pieces: this.pieces.slice()}); }
  value(n, i) { const w = this.fields.length; return this.pieces[n / PIECE | 0][(n % PIECE) * w + i]; }
  at(n) { return this.len ? this.sample(Math.round(n)) : null; }
  sample(pos, out = {}) {
    if (!this.len) return null; const F = this.fields, w = F.length, t = Math.max(0, Math.min(this.len - 1, +pos || 0)), a = Math.floor(t), b = Math.min(this.len - 1, a + 1), u = t - a, A = this.pieces[a / PIECE | 0], B = this.pieces[b / PIECE | 0], ao = (a % PIECE) * w, bo = (b % PIECE) * w;
    for (let i = 0; i < w; i++) { const x = A[ao + i]; if (!u || this.how[i] === 2) { out[F[i]] = x; continue; } let d = B[bo + i] - x; if (this.how[i] === 1) d = Math.atan2(Math.sin(d), Math.cos(d)); out[F[i]] = x + d * u; }
    return out;
  }
}

// ---- one small file ----
const squeeze = async (bytes, S) => { const z = new S('deflate-raw'), w = z.writable.getWriter(), r = z.readable.getReader(), got = []; let n = 0; w.write(bytes).catch(() => {}); w.close().catch(() => {});
  for (;;) { const {done, value} = await r.read(); if (done) break; got.push(value); n += value.length; } const out = new Uint8Array(n); n = 0; for (const g of got) { out.set(g, n); n += g.length; } return out; };
const breath = () => new Promise(r => setTimeout(r, 0));
/** a tape's numbers, field by field, each as the change of the change: mostly noughts and ones. `rest`: asked now and then, so a console draws on meanwhile */
async function lay(tape, rest) {
  let out = new Uint8Array(Math.max(1024, tape.len * tape.fields.length * 2)), n = 0; const {fields: F, len} = tape;
  for (let i = 0; i < F.length; i++) { const step = tape.steps[F[i]] || (tape.flat.includes(F[i]) ? 1 : .005); let last = 0, lastD = 0;
    for (let k = 0; k < len; k++) { const q = Math.round(tape.value(k, i) / step), d = q - last, dd = d - lastD; last = q; lastD = d; let v = dd < 0 ? -dd * 2 - 1 : dd * 2;
      if (n + 8 > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; } while (v > 127) { out[n++] = v % 128 + 128; v = Math.floor(v / 128); } out[n++] = v; }
    if (rest && i % 4 === 3) await breath(); }
  return out.subarray(0, n);
}
function unlay(bytes, at, t) { const tape = new RunTape(t), w = t.fields.length, rows = new Float64Array(t.len * w); let n = at;
  for (let i = 0; i < w; i++) { const step = t.steps[t.fields[i]] || (t.flat.includes(t.fields[i]) ? 1 : .005); let last = 0, lastD = 0;
    for (let k = 0; k < t.len; k++) { let v = 0, m = 1, b; do { if (n >= bytes.length) throw Error('the replay is cut off'); b = bytes[n++]; v += (b & 127) * m; m *= 128; } while (b > 127); lastD += v % 2 ? -(v + 1) / 2 : v / 2; last += lastD; rows[k * w + i] = last * step; } }
  const s = {}; for (let k = 0; k < t.len; k++) { for (let i = 0; i < w; i++) s[t.fields[i]] = rows[k * w + i]; tape.record(s); } return [tape, n]; }
const headOf = t => ({fields: t.fields, angles: t.angles, flat: t.flat, steps: t.steps, hz: t.hz, minutes: t.minutes, len: t.len});
/** about: whatever the game wants to know again (car, course, score, day); others: [{about, start, tape}] the cars beside it, start in samples of the first tape */
export async function packRun(tape, about = {}, others = [], {rest = true, Zip = globalThis.CompressionStream} = {}) {
  const all = [{tape, start: 0}, ...others.filter(o => o.tape && o.tape.len > 1)].map(o => ({...o, tape: o.tape.still()})), parts = []; for (const o of all) parts.push(await lay(o.tape, rest));
  let body = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)), n = 0; for (const p of parts) { body.set(p, n); n += p.length; } let zip = 0; if (Zip) try { body = await squeeze(body, Zip); zip = 1; } catch (e) { zip = 0; }
  const head = new TextEncoder().encode(JSON.stringify({about, zip, tapes: all.map((o, i) => ({...headOf(o.tape), start: o.start || 0, ...(i ? {about: o.about || {}} : {})}))})), out = new Uint8Array(10 + head.length + body.length);
  out.set(MAGIC); out[4] = FORMAT; new DataView(out.buffer).setUint32(6, head.length, true); out.set(head, 10); out.set(body, 10 + head.length); return out;
}
/** what is written on it, without opening the tape */
export function aboutRun(file) { const f = file instanceof Uint8Array ? file : new Uint8Array(file); if (f.length < 12 || MAGIC.some((b, i) => f[i] !== b)) throw Error('not a replay'); if (f[4] !== FORMAT) throw Error('a newer replay');
  const n = new DataView(f.buffer, f.byteOffset).getUint32(6, true); if (10 + n > f.length) throw Error('the replay is cut off'); return {...JSON.parse(new TextDecoder().decode(f.subarray(10, 10 + n))), from: 10 + n}; }
export async function openRun(file, {Unzip = globalThis.DecompressionStream} = {}) {
  const f = file instanceof Uint8Array ? file : new Uint8Array(file), h = aboutRun(f); let body = f.subarray(h.from), n = 0; if (h.zip) { if (!Unzip) throw Error('this device cannot open it'); body = await squeeze(body, Unzip); }
  const made = []; for (const t of h.tapes) { const [tape, to] = unlay(body, n, t); n = to; made.push({about: t.about || {}, start: t.start, tape}); } return {about: h.about, tape: made[0].tape, others: made.slice(1)};
}
