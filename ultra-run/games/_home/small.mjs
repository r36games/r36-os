// Checked-against: ultra_pictures.mjs sizeOf (a picture's size from its first bytes; it opens the picture whole afterwards), paint.mjs (game pictures only, always opened whole), ultra_video.mjs probeMp4 (codecs, no length). 24 Dec 2026.
// SMALL PICTURES OF A PERSON'S PHOTOS, AND THE LENGTH OF A FILM, for the menu's Photos and Movies (asked for on 24 Dec 2026).
// A phone's photo is 12 to 48 million points: opened whole that is 48 to 190 MB, on a console with 1 GB. A JPEG is stored in squares of 8 by 8 whose first number is the square's average, so reading only those gives the
// picture at one eighth of its size for under 2 MB, whatever its size. Runs on the painter's thread (paint.mjs), never on the one that moves the menu.
import {openSync, readSync, fstatSync, closeSync} from 'node:fs';
const LOOK = 10;   // (codes this short or shorter are one look-up)
function codes(counts, syms) { const fast = new Uint16Array(1 << LOOK), max = new Int32Array(18).fill(-1), off = new Int32Array(17); let code = 0, k = 0;
  for (let l = 1; l <= 16; l++) { off[l] = k - code; for (let i = 0; i < counts[l - 1]; i++, k++, code++) if (l <= LOOK) { const s = code << LOOK - l, v = l << 8 | syms[k]; fast.fill(v, s, s + (1 << LOOK - l)); } if (counts[l - 1]) max[l] = code; code <<= 1; }
  return {fast, max, off, syms}; }
/** how a photo is turned (1 to 8) from the note a camera leaves in it */
function turnOf(b, p, end) { try { if (b.toString('latin1', p, p + 4) !== 'Exif') return 1; const t = p + 6, le = b[t] === 0x49, u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o), d = t + u32(t + 4); if (d + 2 > end) return 1;
    for (let i = 0, n = u16(d); i < n; i++) { const e = d + 2 + i * 12; if (e + 12 > end) break; if (u16(e) === 0x112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; } } } catch {} return 1; }
/** the same from a whole file: 1 when it says nothing. The drawing library turns such a photo when it draws it but gives the size it had before, so 5 to 8 are as wide as it says they are high */
export function jpegTurn(b) { try { if (b[0] === 0xFF && b[1] === 0xD8) for (let p = 2; p + 4 < b.length && b[p] === 0xFF && b[p + 1] !== 0xDA;) { const e = p + 2 + b.readUInt16BE(p + 2); if (b[p + 1] === 0xE1) { const t = turnOf(b, p + 4, e); if (t > 1) return t; } p = e; } } catch {} return 1; }
/** a JPEG at one eighth of its size, {w, h, turn, data (RGBA)}; null when it is not one this can read (the caller then shows the photo's icon) */
export function jpegSmall(b) { try { return read(b); } catch { return null; } }
function read(b) {
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return null; const qt = [], dc = [], ac = []; let F = null, turn = 1, every = 0, adobe = -1, p = 2, got = 0;
  while (p + 4 <= b.length) { if (b[p] !== 0xFF) { p++; continue; } const m = b[p + 1]; if (m === 0xFF) { p++; continue; } if (m === 0 || m === 1 || (m >= 0xD0 && m <= 0xD8)) { p += 2; continue; } if (m === 0xD9) break; const n = b.readUInt16BE(p + 2), s = p + 4, e = p + 2 + n; if (e > b.length) return null; p = e;
    if (m === 0xDB) for (let i = s; i < e;) { const pq = b[i] >> 4, t = b[i++] & 15; qt[t] = pq ? b.readUInt16BE(i) : b[i]; i += pq ? 128 : 64; }
    else if (m === 0xC4) for (let i = s; i < e;) { const t = b[i++], c = b.subarray(i, i + 16), k = c.reduce((a, v) => a + v, 0); i += 16; (t >> 4 ? ac : dc)[t & 15] = codes(c, b.subarray(i, i + k)); i += k; }
    else if (m === 0xDD) every = b.readUInt16BE(s);
    else if (m === 0xE1) { if (turn === 1) turn = turnOf(b, s, e); }
    else if (m === 0xEE) { if (b.toString('latin1', s, s + 5) === 'Adobe') adobe = b[s + 11]; }
    else if (m === 0xC0 || m === 0xC1 || m === 0xC2) { if (F || b[s] !== 8) return null; F = {late: m === 0xC2, h: b.readUInt16BE(s + 1), w: b.readUInt16BE(s + 3), c: []}; const k = b[s + 5]; if (!F.w || !F.h || (k !== 1 && k !== 3)) return null;
      for (let i = 0; i < k; i++) { const o = s + 6 + i * 3; F.c.push({id: b[o], h: b[o + 1] >> 4, v: b[o + 1] & 15, q: b[o + 2], last: 0, have: false}); } F.H = Math.max(...F.c.map(c => c.h)); F.V = Math.max(...F.c.map(c => c.v)); F.mx = Math.ceil(F.w / 8 / F.H); F.my = Math.ceil(F.h / 8 / F.V); if (F.mx * F.my * F.H * F.V > 4e6) return null;
      for (const c of F.c) { c.bw = F.mx * c.h; c.bh = F.my * c.v; c.d = new Int16Array(c.bw * c.bh); } }
    else if (m >= 0xC3 && m <= 0xCF && m !== 0xC8 && m !== 0xCC) return null;
    else if (m === 0xDA) { if (!F) return null; const L = []; for (let i = 0; i < b[s]; i++) { const c = F.c.find(c => c.id === b[s + 1 + i * 2]); if (!c) return null; c.D = dc[b[s + 2 + i * 2] >> 4]; c.A = ac[b[s + 2 + i * 2] & 15]; L.push(c); } const o = s + 1 + b[s] * 2, first = b[o] === 0 && b[o + 2] >> 4 === 0;
      if (first) { p = scan(b, p, F, L, every, F.late ? b[o + 2] & 15 : -1); for (const c of L) if (!c.have) { c.have = true; got++; } if (got === F.c.length) break; }   /* (the averages are all here: whatever comes after only sharpens them) */ } }
  if (!F || got < F.c.length) return null;
  const w = Math.ceil(F.w / 8), h = Math.ceil(F.h / 8), out = new Uint8ClampedArray(w * h * 4), [Y, U, V] = F.c, k = F.c.map(c => (qt[c.q] || 1) / 8);
  for (let y = 0, i = 0; y < h; y++) { const at = c => c.bw * (y * c.v / F.V | 0), ya = at(Y), ua = U && at(U), va = V && at(V);
    for (let x = 0; x < w; x++, i += 4) { const l = Y.d[ya + (x * Y.h / F.H | 0)] * k[0] + 128; if (!U) out[i] = out[i + 1] = out[i + 2] = l; else { const u = U.d[ua + (x * U.h / F.H | 0)] * k[1], v = V.d[va + (x * V.h / F.H | 0)] * k[2]; if (adobe === 0) { out[i] = l; out[i + 1] = u + 128; out[i + 2] = v + 128; } else { out[i] = l + 1.402 * v; out[i + 1] = l - .344136 * u - .714136 * v; out[i + 2] = l + 1.772 * u; } } out[i + 3] = 255; } }
  return {w, h, turn, data: out};
}
/** one pass of the file: every square's average is kept, the rest of it is stepped over. low: -1 for an ordinary JPEG, else how many bits the first pass of a progressive one leaves off */
function scan(b, p, F, L, every, low) {
  let bits = 0, n = 0, ended = false; const end = b.length;
  const more = () => { while (n <= 24) { let v = 0; if (!ended) { if (p >= end) ended = true; else { v = b[p]; if (v === 0xFF) { const m = b[p + 1]; if (m === 0) p += 2; else { ended = true; v = 0; } } else p++; } } bits = bits << 8 | v; n += 8; } };
  const sym = t => { if (n < 16) more(); const v = t.fast[bits >>> n - LOOK & (1 << LOOK) - 1]; if (v) { n -= v >> 8; return v & 255; } let l = LOOK + 1; for (; l <= 16; l++) { const c = bits >>> n - l & (1 << l) - 1; if (c < t.max[l]) { n -= l; return t.syms[t.off[l] + c]; } } throw new Error('code'); };
  const one = c => { const s = sym(c.D); if (s > 15) throw new Error('size'); if (s) { if (n < s) more(); n -= s; let v = bits >>> n & (1 << s) - 1; if (v < 1 << s - 1) v -= (1 << s) - 1; c.last += v; }
    if (low < 0) for (let k = 1; k < 64;) { const rs = sym(c.A), z = rs & 15; if (!z) { if (rs !== 0xF0) break; k += 16; continue; } if (n < z) more(); n -= z; k += (rs >> 4) + 1; }
    return low > 0 ? c.last << low : c.last; };
  const single = L.length === 1, c0 = L[0], W = single ? Math.ceil(Math.ceil(F.w * c0.h / F.H) / 8) : F.mx, H = single ? Math.ceil(Math.ceil(F.h * c0.v / F.V) / 8) : F.my; let left = every; for (const c of L) c.last = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (every && !left--) { left = every - 1; n = 0; bits = 0; ended = false; while (p + 1 < end && !(b[p] === 0xFF && b[p + 1] >= 0xD0 && b[p + 1] <= 0xD7)) { if (b[p] === 0xFF && b[p + 1] === 0xD9) return p; p++; } p += 2; for (const c of L) c.last = 0; }
    if (single) c0.d[y * c0.bw + x] = one(c0); else for (const c of L) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) c.d[(y * c.v + v) * c.bw + x * c.h + h] = one(c); if (ended && n <= 0) return p; }
  return p;
}
/** how long an MP4 or MOV is, in seconds, from a few small reads; 0 when it does not say (MKV, AVI, WebM: the list shows the size) */
export function filmSecs(file) { let fd; try { fd = openSync(file, 'r'); const size = fstatSync(fd).size, h = Buffer.alloc(16); for (let off = 0, i = 0; off + 8 <= size && i < 64; i++) { readSync(fd, h, 0, 16, off); let len = h.readUInt32BE(0), hd = 8; const t = h.toString('latin1', 4, 8); if (!/^[\x20-\x7e]{4}$/.test(t)) return 0; if (len === 1) { len = Number(h.readBigUInt64BE(8)); hd = 16; } else if (!len) len = size - off; if (len < hd) return 0;
      if (t === 'moov') { const b = Buffer.alloc(Math.min(4096, len - hd)); readSync(fd, b, 0, b.length, off + hd); const m = b.indexOf('mvhd', 0, 'latin1'); if (m < 4) return 0; const long = b[m + 4] === 1, unit = b.readUInt32BE(m + (long ? 24 : 16)), n = long ? Number(b.readBigUInt64BE(m + 28)) : b.readUInt32BE(m + 20); return unit && n !== 0xFFFFFFFF ? n / unit : 0; } off += len; } } catch {} finally { try { closeSync(fd); } catch {} } return 0; }
