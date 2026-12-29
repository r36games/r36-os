// Checked-against: ultra_menu.mjs mountKeyboard (the OS and Settings user of this kit), ultra-run.mjs PADB (the key each pad
// button arrives as), games/_home/home.mjs search and every window.ultraKeyboard caller. 16 Dec 2026.
// THE console keyboard, one for every text entry (Wi-Fi, profile names and PINs, Store search, room codes, every game).
// Two parts: createKeyboard() is the key handling with no screen (games, the Store, the desktop virtual console and the
// tests all drive it the same way); drawKeyboard() paints it on any 2D context at any screen size.
// The standard handheld grid: D-pad/stick moves over the keys and wraps, A types, Y caps, X symbols page, L1/R1 move the
// cursor (typing inserts at it), B deletes before the cursor (held repeats; on an empty field B cancels: null), START is
// Done, SELECT shows or hides a password, R2 switches to scroll letters (up/down change the letter under the cursor
// through a-z, A-Z, 0-9 and symbols, left/right move, A or START finish). Mode '123' (a PIN) is a digit grid and nothing
// else: no scroll letters, no count, nothing to show. note: one sentence between the entry line and the keys.
//   const kb = createKeyboard({value, max, at: 'done' (the light begins there), mode: 'password'|'upper'|'ABC'|'#+='|'123'}); kb.press(); kb.result  (undefined
//   while open, a string when done, null when cancelled)
import {face} from '../controls/hand.mjs';
const ROW4 = [['#+=', 'page', 1.5], ['◀', 'left', 1], ['Space', 'space', 3.5], ['▶', 'right', 1], ['⌫', 'del', 1.5], ['Done', 'done', 1.5]];   // i18n-ok
const row = s => [...s].map(ch => [ch, ch, 1]);
export const PAGES = {
  abc: [row('1234567890'), row('qwertyuiop'), row('asdfghjkl@'), [['⇧', 'shift', 1.5], ...row('zxcvbnm'), [',', ',', 0.75], ['.', '.', 0.75]], ROW4],   // i18n-ok
  sym: [row('1234567890'), row('!@#$%^&*()'), row('-_=+[]{};:'), row('\'",.<>/?\\|'), [['abc', 'page', 1.5], ['`', '`', 1], ['~', '~', 1], ['◀', 'left', 1], ['Space', 'space', 1.5], ['▶', 'right', 1], ['⌫', 'del', 1.5], ['Done', 'done', 1.5]]],   // i18n-ok
  num: [row('123'), row('456'), row('789'), [['⌫', 'del', 1], ['0', '0', 1], ['Done', 'done', 1]]]};   // i18n-ok
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
export const CYCLE = LOWER + LOWER.toUpperCase() + '0123456789' + '!@#$%^&*()-_=+[]{};:\'",.<>/?\\|`~ ';   // i18n-ok

export function createKeyboard(o = {}) {
  const max = o.max || 64, pin = o.mode === '123';
  const k = {typed: String(o.value || '').slice(0, max), cur: 0, page: pin ? 'num' : o.mode === '#+=' ? 'sym' : 'abc', caps: o.mode === 'upper' || o.mode === 'ABC',
    row: pin ? 0 : 1, col: 0, secret: o.mode === 'password' || !!o.secret, show: false, scroll: false, max, pin, note: String(o.note || ''), result: undefined};
  k.cur = k.typed.length; if (o.at === 'done') { const P = PAGES[k.page]; k.row = P.length - 1; k.col = P[k.row].findIndex(q => q[1] === 'done'); }   /* (a name is there already: A alone takes it) */
  const rows = () => PAGES[k.page], at = (r = k.row, c = k.col) => rows()[r][c];
  // the centre of a key along its row (0..1), so up and down go to the key nearest above or below
  const mid = (r, c) => { const R = rows()[r], tot = R.reduce((a, q) => a + q[2], 0); let x = 0; for (let i = 0; i < c; i++) x += R[i][2]; return (x + R[c][2] / 2) / tot; };
  const nearest = (r, m) => { let best = 0, d = 9; rows()[r].forEach((_, c) => { const e = Math.abs(mid(r, c) - m); if (e < d) { d = e; best = c; } }); return best; };
  const insert = s => { if (k.typed.length >= max) return; k.typed = k.typed.slice(0, k.cur) + s + k.typed.slice(k.cur); k.cur += s.length; };
  const setPage = p => { const m = mid(k.row, k.col); k.page = p; k.row = Math.min(k.row, rows().length - 1); k.col = nearest(k.row, m); };
  const cycle = n => { const C = CYCLE;
    if (k.cur >= k.typed.length) { if (k.typed.length >= max) return; k.typed += C[n > 0 ? 0 : C.length - 1]; return; }
    const i = C.indexOf(k.typed[k.cur]), j = i < 0 ? 0 : (i + n + C.length) % C.length; k.typed = k.typed.slice(0, k.cur) + C[j] + k.typed.slice(k.cur + 1); };
  Object.assign(k, {
    key: () => at(),
    hidden: () => k.secret && !k.show,
    left: () => { k.cur = Math.max(0, k.cur - 1); },
    right: () => { k.cur = Math.min(k.typed.length, k.cur + 1); },
    move: d => { if (k.scroll) { if (d === 'L') k.left(); else if (d === 'R') k.right(); else cycle(d === 'U' ? 1 : -1); return; }
      const n = rows().length; if (d === 'L' || d === 'R') { const L = rows()[k.row].length; k.col = (k.col + (d === 'R' ? 1 : L - 1)) % L; }
      else { const m = mid(k.row, k.col); k.row = (k.row + (d === 'D' ? 1 : n - 1)) % n; k.col = nearest(k.row, m); } },
    // B: one character before the cursor; a fresh press on an empty field cancels (a held B never does)
    back: (held = false) => { if (k.cur > 0) { k.typed = k.typed.slice(0, k.cur - 1) + k.typed.slice(k.cur); k.cur--; } else if (!held && !k.typed) k.result = null; },
    done: () => { k.result = k.typed; },
    toggleCaps: () => { if (!pin) k.caps = !k.caps; },
    togglePage: () => { if (!pin) setPage(k.page === 'abc' ? 'sym' : 'abc'); },
    toggleShow: () => { if (k.secret && !pin) k.show = !k.show; },
    toggleScroll: () => { if (!pin) k.scroll = !k.scroll; },
    label: q => q[1].length === 1 && k.caps && k.page === 'abc' ? q[0].toUpperCase() : q[0],
    // A: the key under the highlight (in scroll letters, A finishes)
    press: () => { if (k.scroll) return k.done(); const v = at()[1];
      if (v === 'shift') k.toggleCaps(); else if (v === 'page') k.togglePage(); else if (v === 'left') k.left(); else if (v === 'right') k.right();
      else if (v === 'space') insert(' '); else if (v === 'del') k.back(); else if (v === 'done') k.done();
      else insert(k.caps && k.page === 'abc' ? v.toUpperCase() : v); }});
  return k;
}

const rr = (x, X, Y, W, H, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); };
// the sheet's height for a screen: most of it, so the keys stay big at 640x480 and 720x720
export const sheetHeight = (w, h) => Math.round(Math.min(h * .82, 580 * Math.min(w, h) / 720));
// the button legend, always on screen; it says exactly what the handling above does
export function legend(k, t) {
  if (k.pin) return [[[face('A'), t('menu.kb.type')], [face('B'), k.typed ? t('menu.kb.delete') : t('menu.kb.cancel')], ['START', t('menu.kb.done')]]];   // i18n-ok
  const show = k.secret ? [['SELECT', k.show ? t('menu.kb.hide') : t('menu.kb.show')]] : [];   // i18n-ok
  if (k.scroll) return [[['▲▼', t('menu.kb.change')], ['◀▶', t('menu.kb.move')], [face('A'), t('menu.kb.done')]], [[face('B'), t('menu.kb.delete')], ['R2', t('menu.kb.grid')], ['START', t('menu.kb.done')]], show];   // i18n-ok
  return [[[face('A'), t('menu.kb.type')], [face('B'), k.typed ? t('menu.kb.delete') : t('menu.kb.cancel')], ['START', t('menu.kb.done')]],   // i18n-ok
    [[face('X'), k.page === 'abc' ? t('menu.kb.symbols') : t('menu.kb.letters')], [face('Y'), k.caps ? t('menu.kb.capsOff') : t('menu.kb.caps')], ['R2', t('menu.kb.scroll')]],   // i18n-ok
    [['L1', '◀'], ['R1', '▶'], ...show]];   // i18n-ok
}
// the parts that change at a press, each small enough to be a layer of its own on the console (a changed layer is read out and sent whole: 45 ms for a full one on the R36 Ultra, 20 Dec 2026).
// lineRect: the title, the count and the entry line. keyRect: the chosen key with its edge, as big as the page's widest key so the layer keeps its size
export const LAY = (W, H, u, k, t) => { const m = 18 * u, ey = 40 * u, eh = 58 * u, L = legend(k, t).filter(l => l.length), lh = Math.max(25, 31 * u), nh = k.note ? 2 * lh : 0, hy = H - L.length * lh - 8 * u, ky = ey + eh + 10 * u + nh, R = PAGES[k.page], gap = 6 * u, kh = (hy - ky - gap * (R.length - 1)) / R.length; return {m, ey, eh, L, lh, nh, hy, ky, R, gap, kh}; };   // (nh: two lines kept for the note)
export const lineRect = (W, u) => ({x: Math.floor(16 * u), y: Math.floor(3 * u), w: W - 2 * Math.floor(16 * u), h: Math.ceil(101 * u) - Math.floor(3 * u)});
export function keyRect(k, {W, H, scale: u, t}) { const {m, ky, R, gap, kh} = LAY(W, H, u, k, t), pad = Math.ceil(3 * u) + 1; let big = 0, at = m;
  R.forEach((keys, r) => { const unit = (W - 2 * m - gap * (keys.length - 1)) / keys.reduce((s, q) => s + q[2], 0); let kx = m; keys.forEach((q, c) => { const kw = q[2] * unit; if (kw > big) big = kw; if (r === k.row && c === k.col) at = kx; kx += kw + gap; }); });
  return {x: Math.floor(at) - pad, y: Math.floor(ky + k.row * (kh + gap)) - pad, w: Math.ceil(big) + 2 * pad + 1, h: Math.ceil(kh) + 2 * pad + 1}; }
// what the sheet itself shows: painted again only when this changes
export const sheetSign = (k, t) => JSON.stringify([k.page, k.caps, k.scroll, k.note, legend(k, t)]);
// paint the sheet: x a 2D context W wide and H high, scale the menu's size unit, t the translation helper, ts the text size. part: 'sheet', 'line' or 'key' alone (the caller has moved the context to that part's rectangle); none = everything
export function drawKeyboard(x, k, {W, H, scale, t, title, font = 'DejaVu Sans, sans-serif', ts = 1, part = ''}) {
  const u = scale, {m, ey, eh, L, lh, nh, hy, ky, R, gap, kh} = LAY(W, H, u, k, t), w = s => x.measureText(s).width; const small = Math.max(19, Math.round(22 * u * ts)) + 'px ' + font; x.textBaseline = 'middle';
  if (!part || part === 'sheet') { x.clearRect(0, 0, W, H);
  x.fillStyle = '#1d1341'; rr(x, 0, 0, W, H + 30 * u, 20 * u); x.fill(); x.strokeStyle = '#4a3672'; x.lineWidth = Math.max(1, 1.5 * u); x.stroke();
    if (k.note) { x.font = small; x.textAlign = 'left'; x.fillStyle = '#faf8ff'; const lines = ['']; for (const q of k.note.split(' ')) { const l = lines[lines.length - 1], n = l ? l + ' ' + q : q; if (l && w(n) > W - 2 * m) lines.push(q); else lines[lines.length - 1] = n; }
      const two = lines.slice(0, 2); two.forEach((l, i) => x.fillText(l, m, ey + eh + 5 * u + nh / 2 + (i - (two.length - 1) / 2) * lh, W - 2 * m)); } }
  if (part === 'line') { const r = lineRect(W, u); x.fillStyle = '#1d1341'; x.fillRect(r.x, r.y, r.w, r.h); x.lineWidth = Math.max(1, 1.5 * u); }
  if (!part || part === 'line') { x.font = small; x.textAlign = 'left'; x.fillStyle = '#bdb1dc'; x.fillText((title || t('menu.kb.text')).slice(0, 40), m, 20 * u);
  // which mode is on, and caps, top right
  const tag = (k.scroll ? t('menu.kb.scroll') : t('menu.kb.grid')) + (k.caps ? ' · ' + t('menu.kb.caps') : '') + '   ' + k.typed.length + '/' + k.max;   // i18n-ok
  x.textAlign = 'right'; x.fillStyle = k.scroll ? '#ffcb3d' : '#bdb1dc'; if (!k.pin) x.fillText(tag, W - m, 20 * u);
  // the entry line: the text (dots while hidden) with the cursor, scrolled so the cursor is always in view
  const room = W - 2 * m - 28 * u; x.fillStyle = '#1c1236'; rr(x, m, ey, W - 2 * m, eh, 9 * u); x.fill(); x.strokeStyle = k.scroll ? '#ffcb3d' : '#4a3672'; x.stroke();
  x.font = '700 ' + Math.max(22, Math.round(32 * u * ts)) + 'px ' + font; x.textAlign = 'left'; const all = k.hidden() ? k.typed.replace(/./g, '•') : k.typed;
  let a = 0, b = all.length; while (a < k.cur && w(all.slice(a, k.cur)) > room * .85) a++; while (b > k.cur + 1 && w(all.slice(a, b)) > room) b--;
  const tx = m + 14 * u, cx = tx + w(all.slice(a, k.cur));
  if (k.scroll) { const cw = Math.max(w(all[k.cur] || 'a'), 14 * u); x.fillStyle = '#5a4320'; x.fillRect(cx - 2 * u, ey + 8 * u, cw + 4 * u, eh - 16 * u); }   // the letter being changed
  x.fillStyle = '#faf8ff'; x.fillText(all.slice(a, b), tx, ey + eh / 2);
  if (!k.scroll) { x.fillStyle = '#ffcb3d'; x.fillRect(cx + 1, ey + 11 * u, 3 * u, eh - 22 * u); } }
  if (part === 'line') return;
  // the keys (dimmed in scroll letters, where they are not used)
  x.globalAlpha = k.scroll ? .4 : 1;
  R.forEach((keys, r) => { const tot = keys.reduce((s, q) => s + q[2], 0), unit = (W - 2 * m - gap * (keys.length - 1)) / tot; let kx = m; const y0 = ky + r * (kh + gap);
    keys.forEach((q, c) => { const kw = q[2] * unit, on = part !== 'sheet' && !k.scroll && r === k.row && c === k.col, wide = q[1].length > 1, lit = q[1] === 'shift' && k.caps; if (part === 'key') { if (!on) { kx += kw + gap; return; } const p = 1.5 * u + 1, X = Math.floor(kx - p), Y = Math.floor(y0 - p); x.fillStyle = '#1d1341'; x.fillRect(X, Y, Math.floor(kx + kw + p) - X, Math.floor(y0 + kh + p) - Y); }   /* (its own ground first: the sheet's caps edge showed through) */
      x.fillStyle = on ? '#36245c' : q[1] === 'done' ? '#5b3fd6' : wide ? '#241740' : '#2b1c4c'; rr(x, kx, y0, kw, kh, 7 * u); x.fill();
      if (on || lit) { x.strokeStyle = on ? '#ffcb3d' : '#ffcb3d'; x.lineWidth = Math.max(2, 3 * u); x.stroke(); }
      const lab = q[1] === 'space' ? t('menu.kb.space') : q[1] === 'done' ? t('menu.kb.done') : k.label(q);
      x.fillStyle = on ? '#ffffff' : '#faf8ff'; x.textAlign = 'center'; x.font = (wide ? '' : '700 ') + Math.max(wide ? 18 : 22, Math.round((wide && lab.length > 2 ? 22 : 30) * u * ts)) + 'px ' + font; x.fillText(lab, kx + kw / 2, y0 + kh / 2 + 1); kx += kw + gap; }); });
  x.globalAlpha = 1; if (part === 'key') return;
  x.font = small; L.forEach((line, i) => { const y = hy + lh / 2 + i * lh, cw = (W - 2 * m) / 3;
    line.forEach(([btn, what], j) => { const bx = m + j * cw; x.textAlign = 'left'; x.fillStyle = '#faf8ff'; x.fillText(btn, bx, y); x.fillStyle = '#bdb1dc'; x.fillText(what, bx + w(btn) + 8 * u, y); }); }); }
