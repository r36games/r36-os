// Checked-against: ISO/IEC 18004 (QR Code model 2: byte mode, error correction M, versions 1 to 9, the eight masks and the
// four penalty rules) and the qrcode npm package (the same matrix for every version and mask, checked 15 Dec 2026).
// A QR code for a short text (a web address), with nothing to load: the console's sign-in screen draws the address a phone
// opens to approve the console. Pure code, the same file in the runtime (Settings) and in pages (games/store/shell/qr.mjs).
//   qr(text) -> {size, version, mask, at(x, y) -> true when dark}     (up to 180 bytes)
//   drawQR(ctx, text, X, Y, px)                                        a white square with a 4-module quiet zone, px wide
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22], NB = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5];   // (M: error words per block, blocks)
const rawBits = v => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; } return r; };
const dataWords = v => Math.floor(rawBits(v) / 8) - EC[v] * NB[v];
const mul = (a, b) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; } return z; };
function divisor(deg) { const r = new Array(deg).fill(0); r[deg - 1] = 1; let root = 1;
  for (let i = 0; i < deg; i++) { for (let j = 0; j < deg; j++) { r[j] = mul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; }
function remainder(data, div) { const r = new Array(div.length).fill(0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); } return r; }
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];

export function qr(text, {mask: forced = -1} = {}) {
  const bytes = [...new TextEncoder().encode(String(text))]; let ver = 1;
  while (ver <= 9 && 12 + 8 * bytes.length > dataWords(ver) * 8) ver++;
  if (ver > 9) throw new Error('qr: text too long');
  // the data: byte mode, the length, the bytes, the end mark, then the pad words
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); }, cap = dataWords(ver) * 8;
  put(4, 4); put(bytes.length, 8); for (const b of bytes) put(b, 8); put(0, Math.min(4, cap - bits.length)); put(0, (8 - bits.length % 8) % 8);
  for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const words = []; for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => a << 1 | b, 0));
  // the blocks, each with its error words, interleaved
  const nb = NB[ver], ec = EC[ver], raw = Math.floor(rawBits(ver) / 8), short = nb - raw % nb, slen = Math.floor(raw / nb), div = divisor(ec), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = words.slice(k, k + slen - ec + (i < short ? 0 : 1)); k += d.length; const e = remainder(d, div); if (i < short) d.push(0); blocks.push(d.concat(e)); }
  const all = []; for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== slen - ec || j >= short) all.push(b[i]); });
  // the picture: finders, timing, alignment, format and version, then the data in the zigzag, then the best mask
  const size = ver * 4 + 17, m = new Uint8Array(size * size), fn = new Uint8Array(size * size);
  const set = (x, y, d) => { m[y * size + x] = d ? 1 : 0; fn[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = cx + dx, yy = cy + dy; if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4); }
  const al = []; if (ver > 1) { const n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2; al.push(6); for (let p = size - 7; al.length < n; p -= step) al.splice(1, 0, p); }
  al.forEach((ax, i) => al.forEach((ay, j) => { if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = mk => { let r = mk; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = ((mk << 10) | r) ^ 0x5412, bit = i => ((b >>> i) & 1) === 1;   // (level M is 00)
    for (let i = 0; i <= 5; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i)); set(8, size - 8, true); };
  format(0);
  if (ver >= 7) { let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = ver << 12 | r;
    for (let i = 0; i < 18; i++) { const d = ((b >>> i) & 1) === 1, a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, d); set(c, a, d); } }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y * size + x] && i < all.length * 8) { m[y * size + x] = (all[i >>> 3] >>> (7 - (i & 7))) & 1; i++; } } }
  let best = null, bestK = 0, bestP = Infinity;
  for (let k = 0; k < 8; k++) { if (forced >= 0 && k !== forced) continue; format(k); const o = m.slice();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y * size + x] && MASKS[k](x, y)) o[y * size + x] ^= 1;
    const p = penalty(o, size); if (p < bestP) { bestP = p; best = o; bestK = k; } }
  return {size, version: ver, mask: bestK, at: (x, y) => x >= 0 && y >= 0 && x < size && y < size && best[y * size + x] === 1}; }

function penalty(o, n) { let p = 0, dark = 0; const g = (x, y) => o[y * n + x];
  for (let pass = 0; pass < 2; pass++) for (let a = 0; a < n; a++) { let run = 1, s = '';
    for (let b = 0; b < n; b++) { const c = pass ? g(a, b) : g(b, a); if (b > 0 && String(c) === s[b - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; s += c; }
    for (const pat of ['10111010000', '00001011101']) for (let k = s.indexOf(pat); k >= 0; k = s.indexOf(pat, k + 1)) p += 40; }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = g(x, y); if (c === g(x + 1, y) && c === g(x, y + 1) && c === g(x + 1, y + 1)) p += 3; }
  for (const c of o) dark += c; const t = n * n; return p + (Math.ceil(Math.abs(dark * 20 - t * 10) / t) - 1) * 10; }

export function drawQR(ctx, text, X, Y, px) { const q = qr(text), cell = px / (q.size + 8);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(X, Y, px, px); ctx.fillStyle = '#000000';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.at(x, y)) ctx.fillRect(X + (x + 4) * cell, Y + (y + 4) * cell, cell + .02, cell + .02);
  return q; }
