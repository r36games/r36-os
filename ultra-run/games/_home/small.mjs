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
/** how large a JPEG is, [w, h], also one with a note from its camera; null when it is none */
export function jpegSize(b) { try { for (let p = 2; p + 9 < b.length;) { if (b[p] !== 0xFF) return null; const m = b[p + 1]; if (m === 0xFF) { p++; continue; } if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; p += 2 + b.readUInt16BE(p + 2); } } catch {} return null; }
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
/** how long a song is, in seconds, from one or two reads of a few KB; 0 when it does not say (the list then shows its size). MP3 (also of changing quality: the count of its pieces stands in the first one), FLAC, Ogg and Opus, WAV; M4A says it as a film does */
export function songSecs(file) { let fd; try { fd = openSync(file, 'r'); const size = fstatSync(fd).size, at = (p, n) => { const b = Buffer.alloc(Math.max(0, Math.min(n, size - p))); readSync(fd, b, 0, b.length, p); return b; }; let p = 0, b = at(0, 8192); if (b.length < 40) return 0;
    if (b.toString('latin1', 0, 3) === 'ID3') { p = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | b[9] & 127) + (b[5] & 16 ? 10 : 0); b = at(p, 8192); if (b.length < 40) return 0; } const tag = b.toString('latin1', 0, 4);
    if (tag === 'fLaC') { const r = b.readUIntBE(18, 3) >> 4, n = (b[21] & 15) * 2 ** 32 + b.readUInt32BE(22); return r ? n / r : 0; }
    if (tag === 'RIFF') { let rate = 0; for (let o = 12; o + 8 <= b.length;) { const k = b.toString('latin1', o, o + 4), l = b.readUInt32LE(o + 4); if (k === 'fmt ') rate = b.readUInt32LE(o + 16); if (k === 'data') return rate ? Math.min(l, size - o - 8) / rate : 0; o += 8 + l + (l & 1); } return 0; }
    if (tag === 'OggS') { const v = b.indexOf('\x01vorbis', 0, 'latin1'), o = b.indexOf('OpusHead', 0, 'latin1'), rate = v > 0 ? b.readUInt32LE(v + 12) : o > 0 ? 48000 : 0, e = at(Math.max(0, size - 65536), 65536), l = e.lastIndexOf('OggS', undefined, 'latin1'); return rate && l >= 0 && l + 14 <= e.length ? Math.max(0, Number(e.readBigInt64LE(l + 6)) - (o > 0 ? b.readUInt16LE(o + 10) : 0)) / rate : 0; }
    if (b.toString('latin1', 4, 8) === 'ftyp') return filmSecs(file);
    for (let i = 0; i + 40 < b.length; i++) { if (b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) continue; const ver = b[i + 1] >> 3 & 3, lay = b[i + 1] >> 1 & 3, br = b[i + 2] >> 4, sr = b[i + 2] >> 2 & 3; if (ver === 1 || lay !== 1 || !br || br === 15 || sr === 3) continue;   /* (layer 3 only) */
      const one = ver === 3, kb = (one ? [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[br - 1], hz = [44100, 48000, 32000][sr] / (one ? 1 : ver === 2 ? 2 : 4), per = one ? 1152 : 576, len = Math.floor(per / 8 * kb * 1000 / hz) + (b[i + 2] >> 1 & 1), n = i + len;
      if (n + 2 < b.length && !(b[n] === 0xFF && (b[n + 1] & 0xFE) === (b[i + 1] & 0xFE))) continue; const x = i + 4 + (one ? (b[i + 3] >> 6 === 3 ? 17 : 32) : b[i + 3] >> 6 === 3 ? 9 : 17), w = x + 12 <= b.length ? b.toString('latin1', x, x + 4) : ''; if ((w === 'Xing' || w === 'Info') && b[x + 7] & 1) return b.readUInt32BE(x + 8) * per / hz;
      if (i + 54 <= b.length && b.toString('latin1', i + 36, i + 40) === 'VBRI') return b.readUInt32BE(i + 50) * per / hz; const end = at(size - 128, 3).toString('latin1') === 'TAG' ? 128 : 0; return (size - end - p - i) / (kb * 125); } } catch {} finally { try { closeSync(fd); } catch {} } return 0; }
/** how long an MKV or WebM is (its own note stands in its first part), or an AVI (its first lines) */
function boxSecs(fd, size) { const b = Buffer.alloc(Math.min(65536, size)); readSync(fd, b, 0, b.length, 0); if (b.length > 64 && b.toString('latin1', 0, 4) === 'RIFF') { const h = b.indexOf('avih', 0, 'latin1'); return h > 0 && h + 28 <= b.length ? b.readUInt32LE(h + 8) * b.readUInt32LE(h + 24) / 1e6 : 0; }
  if (b.length < 64 || b.readUInt32BE(0) !== 0x1A45DFA3) return 0; const u = b.indexOf(Buffer.from([0x2A, 0xD7, 0xB1])), unit = u > 0 && b[u + 3] >= 0x81 && b[u + 3] <= 0x86 ? b.readUIntBE(u + 4, b[u + 3] & 7) : 1e6; for (let d = b.indexOf(Buffer.from([0x44, 0x89])); d > 0; d = b.indexOf(Buffer.from([0x44, 0x89]), d + 1)) { const s = b[d + 2] === 0x88 && d + 11 <= b.length ? b.readDoubleBE(d + 3) : b[d + 2] === 0x84 && d + 7 <= b.length ? b.readFloatBE(d + 3) : 0; if (s > 0 && s * unit / 1e9 < 1e5) return s * unit / 1e9; } return 0; }
/** how long a film is, in seconds, from a few small reads: MP4 and MOV, MKV and WebM, AVI; 0 when it does not say (the list shows the size) */
export function filmSecs(file) { let fd; try { fd = openSync(file, 'r'); const size = fstatSync(fd).size, h = Buffer.alloc(16); for (let off = 0, i = 0; off + 8 <= size && i < 64; i++) { readSync(fd, h, 0, 16, off); let len = h.readUInt32BE(0), hd = 8; const t = h.toString('latin1', 4, 8); if (!off && (h.readUInt32BE(0) === 0x1A45DFA3 || h.toString('latin1', 0, 4) === 'RIFF')) return boxSecs(fd, size); if (!/^[\x20-\x7e]{4}$/.test(t)) return 0; if (len === 1) { len = Number(h.readBigUInt64BE(8)); hd = 16; } else if (!len) len = size - off; if (len < hd) return 0;
      if (t === 'moov') { const b = Buffer.alloc(Math.min(4096, len - hd)); readSync(fd, b, 0, b.length, off + hd); const m = b.indexOf('mvhd', 0, 'latin1'); if (m < 4) return 0; const long = b[m + 4] === 1, unit = b.readUInt32BE(m + (long ? 24 : 16)), n = long ? Number(b.readBigUInt64BE(m + 28)) : b.readUInt32BE(m + 20); return unit && n !== 0xFFFFFFFF ? n / unit : 0; } off += len; } } catch {} finally { try { closeSync(fd); } catch {} } return 0; }
