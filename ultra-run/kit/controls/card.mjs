// Checked-against: device-art.json (where each button sits, as fractions of the device's height), the Ultra's
// rear photo (back buttons in a row: L1 L2 | R2 R1 seen from the front), kit/controls/index.mjs cardRows() (the live layout),
// the readable floor (21 px at 720 x 720, 19 px at 640 x 480), 14 Dec 2026.
// THE CONTROLS PICTURE: one drawing for every game. The player's own device with only the buttons this game uses lit, each with
// its few words. Shown when play first starts (intro), and the same picture in the pause menu. Nothing in it is written by hand:
// it is drawn from the roles the game really reads, after the player's own swaps and flips.
//   drawDevice(ctx, {W, H, rows, device: 'r36ultra' | 'r36s', source: 'pad' | 'keys', title, kid, top, bottom})
//   intro: C.intro.start(); then while (C.intro.frame(dt)) the game holds still. kit/shell does both for a game with the shell.

import {WORDS} from './words.mjs';
import {clear, drawFaceSign, face as faceOf, inkOf, isSign, setFaceKeys, spotOf, glassWord, handSig, onGlass, overGame, padSaysAll, padSig, startOnGlass, stickOnGlass} from './hand.mjs';
// our own face (kit/shell/one-look.mjs FONT; the shell and the loader bring it), then what every machine has
const FONT = 'Space, "Space Grotesk", "DejaVu Sans", Verdana, sans-serif';   // i18n-ok
// centres as [x, y, radius] over the device's height; w is the device's width over its height, cut where the picture starts
const GEO = {
  r36ultra: {w: 0.6, cut: 0.555, right: [.534, .683, .036], bottom: [.469, .749, .036], top: [.469, .617, .036], left: [.403, .683, .036], DPAD: [.132, .683, .086], LS: [.143, .865, .074], RS: [.458, .865, .074], SELECT: [.263, .632, .024], START: [.337, .632, .024]},
  r36s: {w: 0.654, cut: 0.515, right: [.592, .632, .036], bottom: [.529, .695, .036], top: [.529, .569, .036], left: [.466, .632, .036], DPAD: [.124, .632, .09], LS: [.121, .837, .08], RS: [.533, .837, .08], SELECT: [.269, .769, .027], START: [.385, .769, .027]},
};
export const INK = {A: '#ff6b6b', B: '#ffd43b', X: '#5cb3ff', Y: '#69db7c'};
const SIDE = {L1: 'L', L2: 'L', DPAD: 'L', DLEFT: 'L', DRIGHT: 'L', DUP: 'L', DDOWN: 'L', LS: 'L', SELECT: 'L'};
const tr = (id, v) => globalThis.ultraT ? globalThis.ultraT(id, v) : WORDS.en[id] ?? id;   // (lang/<language>.mjs through kit/shell/strings.mjs)
const NAME = {LS: 'STICK', RS: 'STICK', DPAD: 'D-PAD', DLEFT: 'D-PAD', DRIGHT: 'D-PAD', DUP: 'D-PAD', DDOWN: 'D-PAD', RSUP: 'STICK \u25B2', RSDOWN: 'STICK \u25BC'}, HALF = /^RS(UP|DOWN)$/;   // (HALF: the right stick pushed up or down as a button)
const KEYCAP = {A: 'Enter', B: 'Space', X: 'E', Y: 'Q', L1: 'Shift', R2: 'G', L2: 'Ctrl', SELECT: 'Tab', START: 'Esc', LS: 'W A S D', RS: 'Mouse', DPAD: '\u25C0\u25B2\u25BC\u25B6', DLEFT: '\u25C0', DRIGHT: '\u25B6', DUP: '\u25B2', DDOWN: '\u25BC'};   // i18n-ok
/** the printed names of a game's own keys at a computer (createControls({desk})): setCaps({A: 'W', B: 'S'}) */
const KEYWORD = {Space: 'ui.cap.space', Mouse: 'ui.cap.mouse'};   // the two that no key has printed on it: words, so in the player's language
export const setCaps = m => { setFaceKeys(m); return Object.assign(KEYCAP, m); };
const rr = (x, X, Y, w, h, r) => { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
const wrapText = (x, text, room, most) => { const out = []; let line = ''; for (const w of String(text).split(' ')) { const t = line ? line + ' ' + w : w; if (line && x.measureText(t).width > room) { out.push(line); line = w; } else line = t; } out.push(line); return out.slice(0, most); };

/** what device the player holds: the console says so itself; a browser shows the Ultra */
export function deviceOf(win = typeof window === 'undefined' ? null : window) { const d = win && win.ultraDevice; return d && d.id === 'r36s' || (d && d.screen && d.screen.w === 640 && d.screen.h === 480) ? 'r36s' : 'r36ultra'; }

export function drawDevice(x, {W, H, rows, device = 'r36ultra', source = 'pad', title = '', kid = false, mouse = false, drag = false, top = 0, bottom = H, pulse = 0, free: asked, font = FONT}) {
  const u = Math.min(W / 720, H / 480), px = Math.max(W <= 640 ? 19 : 21, Math.round(21 * u)), G = GEO[device] || GEO.r36ultra;
  x.save(); x.textBaseline = 'middle'; x.lineJoin = 'round';
  if (title) { const tp = Math.round(px * 1.5); x.font = `800 ${tp}px ${font}`; x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.fillText(title, W / 2, top + tp * .8, W - 24 * u); top += tp * 1.5; }
  if (source === 'keys' || source === 'touch') { const free = asked || (source === 'touch' ? clear(W, H, overGame(W, H)) : null), part = free && (free.w < W || free.h < H), t2 = part ? Math.max(top, free.y) : top, b2 = part ? Math.min(bottom, free.y + free.h) : bottom, list = listRows(rows, source, {mouse, drag});
    if (asked && (b2 - t2) / Math.ceil(list.length / (list.length > 6 ? 2 : 1)) < 14) { x.restore(); return; }   // (24 Dec 2026) a menu with no room to read it: left out, not drawn tiny over the menu's own rows
    if (part) { x.translate(free.x, 0); listCard(x, {W: free.w, top: t2, bottom: Math.max(t2 + px * 3, b2), rows: list, px, font, u: Math.min(u, free.w / 720) }); } else listCard(x, {W, top, bottom, rows: list, px, font, u}); x.restore(); return; }
  // one label per physical control, in the hand it belongs to
  const at = {}; for (const r of rows) for (const c of r.b) { const b = HALF.test(c) ? 'RS' : c; if (!at[b]) at[b] = r.text || ' '; }
  const dh = Math.min((bottom - top - px * 1.9) / (1 - G.cut), (W * (kid ? .62 : .46)) / G.w), dw = dh * G.w, X0 = (W - dw) / 2, shelf = px * 1.75, bh = dh * (1 - G.cut), Y0 = top + shelf + Math.max(0, (bottom - top - shelf - bh) / 2);
  const P = (b) => { if (/^[LR][12]$/.test(b)) { const i = {L1: 0, L2: 1, R2: 2, R1: 3}[b], tw = dw * .2, gap = dw * .03; return [X0 + (i < 2 ? i * (tw + gap) : dw - (4 - i) * (tw + gap) + gap) + tw / 2, Y0 - shelf * .42, tw / 2]; }
    const g = G[INK[b] ? spotOf(b) : b] || G[/^D/.test(b) ? 'DPAD' : b]; return [X0 + g[0] * dh, Y0 + (g[1] - G.cut) * dh, g[2] * dh]; };
  // the body: the bottom of the screen, then the buttons; the back row peeks out above it
  for (const b of ['L1', 'L2', 'R2', 'R1']) { const [cx, cy, r] = P(b), on = !!at[b]; x.fillStyle = on ? '#f4f1e8' : '#2b2f38'; rr(x, cx - r, cy - shelf * .42, r * 2, shelf * .95, 7 * u); x.fill(); x.fillStyle = on ? '#12141a' : '#b4bac6'; x.font = `800 ${px}px ${font}`; x.textAlign = 'center'; if (!kid) x.fillText(b, cx, cy); }   // (14 Dec: 0.82 px gave 17 px = 1.7 mm and #6d7380 on #2b2f38 was 2.8:1 (soak readability high in every game with the card); full px and #b4bac6 is 7:1, proven in ember-rogue)
  x.fillStyle = '#3b3f4b'; rr(x, X0, Y0, dw, bh, 26 * u); x.fill(); x.fillStyle = '#3b3f4b'; x.fillRect(X0, Y0, dw, 22 * u); x.fillStyle = '#14161c'; x.fillRect(X0 + dw * .035, Y0, dw * .93, dh * .02);
  const round = (b, col) => { const [cx, cy, r] = P(b), on = !!at[b]; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fillStyle = on ? col : '#272a33'; x.fill(); if (on) { x.lineWidth = 3 * u; x.strokeStyle = '#ffffff'; x.stroke(); if (kid) { x.globalAlpha = .55 * (1 - pulse); x.lineWidth = 5 * u; x.beginPath(); x.arc(cx, cy, r * (1 + pulse * .7), 0, 7); x.stroke(); x.globalAlpha = 1; } }
    if (INK[b]) { x.fillStyle = on ? '#12141a' : '#b4bac6'; x.font = `800 ${Math.max(px, Math.round(r * 1.15))}px ${font}`; x.textAlign = 'center'; const s = faceOf(b); if (isSign(s)) drawFaceSign(x, s, cx, cy, r, x.fillStyle); else x.fillText(s, cx, cy + 1); } return [cx, cy, r, on]; };
  for (const b of ['A', 'B', 'X', 'Y']) round(b, inkOf(b));
  for (const b of ['LS', 'RS']) { const [cx, cy, r, on] = round(b, '#f4f1e8'); x.beginPath(); x.arc(cx, cy, r * .62, 0, 7); x.fillStyle = on ? '#c9c4b6' : '#1d2028'; x.fill(); if (on) arrows(x, cx, cy, r * .84, '#12141a'); }
  { const [cx, cy, r] = P('DPAD'), k = ['DPAD', 'DLEFT', 'DRIGHT', 'DUP', 'DDOWN'], on = k.some(b => at[b]), w = r * .62; x.fillStyle = on ? '#f4f1e8' : '#272a33'; rr(x, cx - r, cy - w / 2, r * 2, w, 5 * u); x.fill(); rr(x, cx - w / 2, cy - r, w, r * 2, 5 * u); x.fill(); if (on) arrows(x, cx, cy, r * .78, '#12141a'); }
  for (const b of ['SELECT', 'START']) { const [cx, cy, r] = P(b), on = !!at[b]; x.fillStyle = on ? '#f4f1e8' : '#272a33'; rr(x, cx - r * 1.3, cy - r * .62, r * 2.6, r * 1.24, r); x.fill(); }
  if (kid) { x.restore(); return; }                                              // toddlers: the picture says it, nothing to read
  // labels: one for each job, in the hand that does it, in the order the buttons sit (back row first, sticks last). The badge has the
  // button's own name and colour, so it finds its button without a line.
  const ORDER = ['L1', 'R1', 'L2', 'R2', 'SELECT', 'START', 'DPAD', 'DLEFT', 'DRIGHT', 'DUP', 'DDOWN', 'X', 'Y', 'A', 'B', 'LS', 'RS', 'RSUP', 'RSDOWN'], first = r => Math.min(...r.b.map(b => ORDER.indexOf(b)));
  for (const hand of ['L', 'R']) { const list = rows.filter(r => (SIDE[r.b[0]] || 'R') === hand).sort((a, b) => first(a) - first(b)), room = X0 - 20 * u, out = hand === 'L' ? 10 * u : W - 10 * u; let tall = 0;
    for (const most of [4, 3, 2]) { tall = 0; for (const it of list) { x.font = `800 ${px}px ${font}`; it.lab = it.b.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map(b => [b, NAME[b] || faceOf(b)]).map(([b, l]) => [b, l, x.measureText(l).width + px * .7]); it.bw = it.lab.reduce((a, l) => a + l[2] + 5 * u, 0); x.font = `600 ${px}px ${font}`; it.one = x.measureText(it.text).width <= room - it.bw - 4 * u; it.lines = it.one ? [it.text] : wrapText(x, it.text, room, most); it.h = it.one ? px * 1.4 : px * (1.42 + it.lines.length * 1.1); tall += it.h; } if (tall <= bottom - top) break; }   // (a line that does not fit goes on below while there is room: two lines cut "clutch, or drift in a game without one" in half)
    const gap = Math.min(px * .85, (bottom - top - tall) / Math.max(1, list.length)); let y = top + Math.max(0, (bottom - top - tall - gap * (list.length - 1)) / 2);
    for (const it of list) { let q = out; const by = y + px * .7; for (const [b, l, w] of hand === 'L' ? it.lab : it.lab.slice().reverse()) { const bx = hand === 'L' ? q : q - w; x.fillStyle = inkOf(b); rr(x, bx, by - px * .68, w, px * 1.36, px * .5); x.fill(); x.fillStyle = '#12141a'; x.textAlign = 'center'; x.font = `800 ${px}px ${font}`; if (isSign(l)) drawFaceSign(x, l, bx + w / 2, by, px * .62); else x.fillText(l, bx + w / 2, by + 1); q += (hand === 'L' ? 1 : -1) * (w + 5 * u); }
      x.fillStyle = '#ffffff'; x.font = `600 ${px}px ${font}`; x.textAlign = hand === 'L' ? 'left' : 'right'; if (it.one) x.fillText(it.text, q + (hand === 'L' ? 1 : -1) * 2 * u, by + 1); else it.lines.forEach((l, k) => x.fillText(l, out, by + px * (1.22 + k * 1.1), room)); y += it.h + gap; } }
  x.restore();
}
function arrows(x, cx, cy, r, col) { const s = r * .26; x.fillStyle = col; for (let i = 0; i < 4; i++) { x.save(); x.translate(cx, cy); x.rotate(i * Math.PI / 2); x.beginPath(); x.moveTo(r, 0); x.lineTo(r - s, -s); x.lineTo(r - s, s); x.closePath(); x.fill(); x.restore(); } }
const PADCAP = {DPAD: '\u25C0\u25B2\u25BC\u25B6', DUP: '\u25B2', DDOWN: '\u25BC', DLEFT: '\u25C0', DRIGHT: '\u25B6', L1: 'L', R1: 'R', get START() { return tr('ui.ctl.pause'); }, SELECT: 'Select', LS: 'Stick', RSUP: '\u25B2', RSDOWN: '\u25BC'};   // (SELECT and Stick: the printed names) // i18n-ok
/** The rows for a desk (keys, and the mouse where the game reads it) or for a web page's on-screen pad. A control the player cannot reach there is left out. */
export function listRows(rows, source, {mouse = false, drag = false} = {}) { const out = [];
  for (const r of rows) { if (source === 'touch') { if (r.b[0] === 'RS') { if (drag) out.push({k: [tr('ui.ctl.drag')], text: r.text}); continue; } const have = r.b.filter(b => onGlass(b)), arrows = b => b === 'LS' && !stickOnGlass() ? PADCAP.DPAD : PADCAP[b] || b, ink = [], k = []; for (const b of have) { const own = glassWord(b), c = own && (own.face || own.word) ? own.face || own.word : b === 'START' && startOnGlass() ? 'START' : arrows(b); if (!k.includes(c)) { k.push(c); ink.push(b); } } const said = have.map(glassWord).find(q => q && q.word && q.word !== q.face); const text = said ? said.word : r.text; if (k.length && !(k.length === 1 && k[0] === text)) out.push({k, ink, text}); continue; }   // (a button that says Pause needs no line that says Pause)
    if (r.b[0] === 'RS' && !mouse) continue; const k = r.b.filter(b => KEYCAP[b]).map(b => KEYWORD[KEYCAP[b]] ? tr(KEYWORD[KEYCAP[b]]) : KEYCAP[b]).filter((v, i, a) => a.indexOf(v) === i); if (mouse && r.b.includes('A')) k.unshift(tr('ui.ctl.click')); if (mouse && r.b.includes('L1')) k.unshift(tr('ui.ctl.rightClick')); if (k.length) out.push({k, text: r.text}); }
  return out; }
function listCard(x, {W, top, bottom, rows, px: want, font, u}) { const tall = bottom - top;
  // one column or two: the one whose letters come out larger (25 Dec 2026: between the buttons of a phone two columns were 8 px high, one was 20)
  const plan = cols => { const per = Math.ceil(rows.length / cols), cw = W / cols, pitch = Math.min(tall / per, want * 2.3), px = Math.min(want, pitch / 1.75), cap = k => x.measureText(k).width + px;
    const size = list => { x.font = `800 ${px}px ${font}`; const kw = Math.max(...list.map(r => r.k.reduce((a, k) => a + cap(k) + 6 * u, 0))); x.font = `600 ${px}px ${font}`; return [kw, Math.max(...list.map(r => x.measureText(r.text).width))]; };
    const parts = Array.from({length: cols}, (_, c) => rows.slice(c * per, (c + 1) * per)).filter(l => l.length), k = Math.min(1, ...parts.map(l => { const [a, b] = size(l); return (cw - 20 * u) / (a + b + 14 * u); })); return {cols: parts.length, per, cw, pitch, px, cap, size, parts, k}; };
  if (!rows.length) return; const one = plan(1), two = rows.length > 6 ? plan(2) : one, {cols, per, cw, pitch, px, cap, size, parts, k} = two.px * two.k > one.px * one.k * (W > tall * 1.3 ? .98 : 1.02) ? two : one;
  for (let c = 0; c < cols; c++) { const list = parts[c], [kw, tw] = size(list), mid = c * cw + (cw - (kw + tw + 14 * u) * k) / 2 + kw * k; let y = top + (tall - pitch * per) / 2 + pitch / 2;
    for (const r of list) { x.save(); x.translate(mid, y); x.scale(k, k); let q = 0; r.k.slice().reverse().forEach((n, i) => { const b = r.ink ? r.ink[r.k.length - 1 - i] : ''; x.font = `800 ${px}px ${font}`; const w = cap(n); x.fillStyle = INK[b] || '#f4f1e8'; rr(x, q - w, -px * .78, w, px * 1.56, r.ink ? px * .78 : px * .35); x.fill(); x.fillStyle = '#12141a'; x.textAlign = 'center'; x.fillText(n, q - w / 2, 1); q -= w + 6 * u; }); x.fillStyle = '#ffffff'; x.textAlign = 'left'; x.font = `600 ${px}px ${font}`; x.fillText(r.text, 14 * u, 1); x.restore(); y += pitch; } } }

/** The opening picture. Console setting controls.card: 'always' (default), 'first' (the first time only) or 'off'. Test runs (?qa or an
 *  isolated ?save=) never see it unless ?card=1. shown after a game: 4 s, 2 s once it has been seen five times. */
export function createIntro(C, o, {win, cfg, held}) {
  const doc = win && win.document, KEY = 'ultra-controls-seen', Q = new URLSearchParams((win && win.location && win.location.search) || ''), SECS = 4, SHORT = 2, FADE = win && win.ULTRA ? 0 : .35;   // (24 Dec 2026) the console ends it with a straight cut, as a press does: its layers have no opacity, so a fade drew the whole screen again every frame (real Ultra, two large games: 8 frames of 50 to 70 ms and more)
  let cv = null, t = 0, len = 0, sig = '', done = false, up = false, armed = false, nudge = false, had = new Set();
  // in a browser: while the picture is up a key closes it and goes no further, whatever else the game listens to (the console's runtime does the same)
  if (win && win.addEventListener && !win.ULTRA) win.addEventListener('keydown', e => { if (!up || I.small) return; if (e.stopImmediatePropagation) e.stopImmediatePropagation(); if (e.preventDefault) e.preventDefault(); if (!e.repeat) nudge = true; }, true);
  const told = () => C.source === 'touch' && padSaysAll(C.cardRows()), face = () => { try { return !doc.fonts || doc.fonts.check('700 20px Space'); } catch (e) { return true; } };   // (face: our letters are here; the card is drawn again when they come)
  const seen = () => { try { return +win.localStorage.getItem(KEY) || 0; } catch (e) { return 0; } };
  const hide = () => { up = false; if (cv) { cv.hidden = true; cv.width = cv.height = 1; }   /* (no screen-sized picture kept while hidden: frame() sizes it again) */ I.seconds = +t.toFixed(2); if (!I.small) C.flush(); };
  // FOR SMALL HANDS (25 Dec 2026; a kids game, and any game while Easy is on: start({small: true})): a small picture in the lower corner for the same seconds. The game runs under it, every press goes to the
  // game, and nothing has to be closed. The whole-screen one hid the first seconds of a game that was already rolling, and took one more press of a child who had pressed Play.
  const small = (W, H, rows) => { const touch = C.source === 'touch', w = Math.round(Math.min(W - 24, Math.max(340, .5 * Math.min(W, H * 1.2)))), h = Math.round(w * .61), k = 'small ' + [W, H, C.source, JSON.stringify(rows), Math.floor(t * 12), face()].join('|'); if (k === sig) return; sig = k;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; cv.setAttribute('style', `position:fixed;left:${touch ? Math.round((W - w) / 2) : W - w - 12}px;top:${touch ? 12 : H - h - 12}px;width:${w}px;height:${h}px;pointer-events:none;z-index:40;`); }
    const x = cv.getContext('2d'); x.clearRect(0, 0, w, h); x.globalAlpha = 1; x.fillStyle = 'rgba(28,18,54,.72)'; rr(x, 0, 0, w, h, 18); x.fill(); drawDevice(x, {W: w, H: h, rows, device: deviceOf(win), source: C.source, title: '', kid: true, mouse: !!o.mouse, drag: !!o.touchLook, top: 8, bottom: h - 10, pulse: (t * 1.2) % 1}); cv.__dirty = true; };
  const I = {shown: false, small: false, seconds: 0, rows: null, closedBy: '', get up() { return up; },
    /** when real play first starts; a second call in the same launch does nothing. small: see above */
    start({small: little = o.type === 'kids'} = {}) { if (done || !doc) return false; done = true; I.small = !!little; const c = cfg() || {}, mode = c.card || 'always', n = seen(), force = Q.get('card') === '1' || (o.cardAt != null && Q.get('card') !== '0');   // (18 Dec) a game whose ultra-game.json sets layout.card_at (createControls({cardAt})) shows its card in QA runs too: the gate's controls and prompts checks look for it there
      if (!force && (win.ultraHere != null || win.ultraArrive)) return false;   // (26 Dec 2026: the next version of a game somebody is in the middle of, ultra_ai.mjs)
      if (!force && (mode === 'off' || (mode === 'first' && n > 0) || Q.get('card') === '0' || Q.has('qa') || Q.has('save'))) return false;
      if (told()) return false;   // (a phone whose buttons say it themselves)
      try { win.localStorage.setItem(KEY, String(n + 1)); } catch (e) {} len = n >= 5 ? SHORT : SECS; t = 0; up = I.shown = true; armed = false; nudge = false; { const h = held(); had = new Set(h && h.now || []); }   /* (what is held as the picture comes up belongs to the menu before it) */ I.rows = C.cardRows();
      cv = cv || doc.createElement('canvas'); cv.id = 'controls-card'; cv.setAttribute('data-ultra-layer', 'controls-card'); if (cv.parentNode !== doc.body || doc.body.lastChild !== cv) doc.body.appendChild(cv); cv.hidden = false; sig = ''; return true; },
    /** every frame while it is up, instead of the game's step. true: hold the game still. Any button closes it and does nothing else. (the small one: always false, the game goes on) */
    frame(dt) { if (!up) return false; t += Math.min(.1, dt || 0); if (I.small) { if (t >= len || told()) { I.closedBy = 'time'; hide(); } else small(win.innerWidth, win.innerHeight, C.cardRows()); return false; }
      // (20 Dec 2026) A NEW PRESS CLOSES IT, whatever else is held: it waited until nothing at all was held, and a child who kept A down from Play could not close it with any button. A game's own held() that only says yes or no keeps that old way
      const h = held(); let press = nudge; nudge = false; if (h && h.now) { for (const b of had) if (!h.now.has(b)) had.delete(b); press = press || h.fresh || [...h.now].some(b => !had.has(b)); } else { if (!h) armed = true; press = press || !!h && armed; }
      if (press || t >= len + FADE || told()) { I.closedBy = press ? 'press' : 'time'; hide(); return false; }
      const W = win.innerWidth, H = win.innerHeight, rows = C.cardRows(), kid = o.type === 'kids', s = [W, H, C.source, JSON.stringify(rows), handSig(), padSig(), face(), kid ? Math.floor(t * 12) : 0].join('|'); if (t > len) cv.style.opacity = (1 - (t - len) / FADE).toFixed(2);   /* the finished picture fades, it is not drawn again */ if (s === sig) return true; sig = s;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.setAttribute('style', `position:fixed;left:0px;top:0px;width:${W}px;height:${H}px;pointer-events:none;z-index:40;`); }
      const x = cv.getContext('2d'); x.clearRect(0, 0, W, H); x.globalAlpha = 1; x.fillStyle = 'rgba(8,10,15,.93)'; x.fillRect(0, 0, W, H); const name = o.title || (doc && doc.title) || '';
      drawDevice(x, {W, H, rows, device: deviceOf(win), source: C.source, title: kid ? '' : name, kid, mouse: !!o.mouse, drag: !!o.touchLook, top: 14 * W / 720, bottom: H - 14 * W / 720, pulse: (t * 1.2) % 1}); cv.__dirty = true; return true; }};
  return I;
}
