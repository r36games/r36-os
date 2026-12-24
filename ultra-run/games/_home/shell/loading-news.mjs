// Checked-against: ultra-run/news/news.json (the pack; format in docs/ultra-runtime.md "Loading-screen news"), kit/shell/ultra-load.mjs
// (the only caller: one message on the title card while a game or the home menu loads), releases/profiles/ultra.json (run/news is
// linked to /opt/ultra-run/news by every release). This is the R36 console's loading-screen news. 14 Dec 2026.
// R36 GAMES NEWS ON THE LOADING SCREENS. The pack is already on the card (it comes with the normal update), so nothing is fetched and
// nothing waits: one small file read when the loader starts. No pack, a damaged one, or nothing in date: the built-in message.
// One message per load, in turn. Kid mode shows only messages marked "kid": true, never one marked "money", and never a QR code (the
// loader's kid rule: no site name, no store, no link). In a browser there is no pack on disk: the built-in one.
export const DEFAULT = {id: 'site', text: 'More games, and make your own, at r36sgames.com', qr: 'site'}, DEFAULT_KID = {id: 'kid', text: 'R36 Games: made for your handheld'};
const DAY = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };

/** the pack's messages that may show now, for this player; [] when there is no usable pack */
export function usable(pack, {kid = true, now = Date.now()} = {}) {
  if (!pack || pack.format !== 1 || !Array.isArray(pack.messages)) return [];
  return pack.messages.filter(m => m && typeof m.text === 'string' && m.text.trim() && m.text.length <= 90 && (m.sub == null || (typeof m.sub === 'string' && m.sub.length <= 90))
    && !(kid && (m.money || m.kid !== true)) && (DAY(m.from) == null || now >= DAY(m.from)) && (DAY(m.until) == null || now < DAY(m.until) + 864e5));
}

let fsMod = null; try { fsMod = await import('node:fs'); } catch { fsMod = null; }
const env = k => { try { return process.env[k]; } catch { return undefined; } };
const HOME = env('ULTRA_RUN_HOME') || '/opt/ultra-run';
export const PACK_DIR = env('ULTRA_NEWS_DIR') || HOME + '/news';

const okQr = q => Array.isArray(q) && q.length >= 21 && q.length <= 41 && q.every(r => typeof r === 'string' && r.length === q.length && /^[01]+$/.test(r));
/** this load's message: {id, text, sub, qr: rows of "1"/"0" or null, image: absolute path or null}; never throws */
export function pick({kid = true, now = Date.now()} = {}) {
  let pack = null; if (fsMod) try { pack = JSON.parse(fsMod.readFileSync(PACK_DIR + '/news.json', 'utf8')); } catch { pack = null; }
  const list = usable(pack, {kid, now}); let m = kid ? DEFAULT_KID : DEFAULT;
  if (list.length) { let n = 0; const f = HOME + '/state/news-turn';
    try { n = (parseInt(fsMod.readFileSync(f, 'utf8'), 10) || 0) + 1; } catch {}
    try { fsMod.writeFileSync(f, String(n)); } catch {}
    m = list[n % list.length]; }
  const qrs = Object.assign({}, BUILTIN_QR, pack && pack.qr && typeof pack.qr === 'object' ? pack.qr : {}), q = m.qr && qrs[m.qr];
  const img = fsMod && typeof m.image === 'string' && /^[\w.-]+\.(png|jpg)$/.test(m.image) ? PACK_DIR + '/' + m.image : null;
  return {id: m.id || '', text: m.text, sub: typeof m.sub === 'string' ? m.sub : '', qr: !kid && okQr(q) ? q : null, image: img};
}

/** a QR code drawn module by module (sharp at any size), with its light quiet zone (4 modules, as readers need), size px square, top left at (X, Y) */
export function drawQr(x, q, X, Y, size) {
  const n = q.length, c = size / (n + 8); x.save(); x.fillStyle = '#ffffff'; x.fillRect(X, Y, size, size); x.fillStyle = '#0b0b18';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q[r][k] === '1') x.fillRect(Math.floor(X + (k + 4) * c), Math.floor(Y + (r + 4) * c), Math.ceil(c), Math.ceil(c));
  x.restore();
}

// https://r36sgames.com as a QR code (tools/news/news-qr.py writes it); a pack may add its own under "qr"
export const BUILTIN_QR = {site: ["1111111010111010101111111", "1000001010100000101000001", "1011101011000100101011101", "1011101000110100001011101", "1011101010110010101011101", "1000001000000100001000001", "1111111010101010101111111", "0000000001101100100000000", "1001111111011011110010111", "0010100000000111010011110", "1001111010000101111001001", "1011110101101010000001111", "1110111110000000111000001", "1001010111001011110010010", "1110001011100111011011111", "1011000100001000100101101", "1010101011011011111110110", "0000000010010000100010110", "1111111011101110101010001", "1000001010110111100010011", "1011101010110101111110011", "1011101011001111011000011", "1011101001110100000011111", "1000001000011100011110111", "1111111010111100100001001"]};
