// Checked-against: brand/splash.mjs (drawRest: the picture the start film ends on), brand/logo.mjs (handheld: its little screen is 22,16 59x42 of 100x120), the OS's ultra-splash.c (update(): the same picture, pills and places,
// drawn on the new system's start), one-look.mjs (wires these into tiles, rows and panels), our notes "Updates and downloads show live progress". 25 Dec 2026.
// HOW FAR SOMETHING REALLY IS, one drawing for each place and no second one (28 Dec 2026, "industry standard!!!"). These only draw: the number comes from
// whoever does the work (bytes received, files written, checks passed), and null draws nothing. No clock in here pretends.
//   ring    A DOWNLOAD: one round ring, white on dark, filling clockwise, a small stop square inside; empty while it waits its turn; tick: it is done. On a tile, and on its line in Downloads. Never with a number
//   filling THE BUTTON, the only place with a number: the line along its foot. Its words ("46%") are the button's own                 dim   a picture that is not here yet
//   cloud   not on this console yet: a small cloud with an arrow, in a tile's corner                  arrow   something is coming: one still arrow in the top line
//   whole   THE SYSTEM'S UPDATE: the start's picture with its five coloured pills, "Updating", the percentage, "Don't turn it off"
//   played  how far a song has been played: a place in it and no waiting. NO GOLD EVER MEANS WAITING (no-gold-wait.test.mjs)
//   follow  the shown level goes smoothly to the real one and never past it (the number written is always the real one, so two places never differ); still: nothing to draw                 pace  the time left, once the speed has been steady
// (not kit/progress, which is the games' awards)
import {drawPillRow, drawRest, PILLS, pillsAt, REST} from './brand/splash.mjs';
import {stackAt} from './brand/logo.mjs';
export const COLOUR = Object.freeze({gold: '#ffce41', grey: '#8d84a8', track: 'rgba(255,255,255,.18)', text: '#faf8ff', muted: '#d3c9ea', dark: 'rgba(12,7,30,.74)'});
const FONT = 'Space, "Space Grotesk", "DejaVu Sans", sans-serif', has = p => p != null && Number.isFinite(+p), clamp = p => Math.max(0, Math.min(100, +p));
const round = (x, X, Y, w, h, r) => { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
/** the number as it is written: whole, rounded down, so 100 is only ever said when it is done */
export const percent = p => Math.floor(clamp(p) + 1e-9) + '%';

const C1 = [-Math.PI / 2, Math.PI * 2], INK = 'rgba(12,7,30,.72)';
/** THE RING, its middle at X, Y, r to its outer edge. pct 0 or wait: empty. grey: it stands still (no Wi-Fi, paused). paused: two bars where the stop square is. tick 1..0: it is done, the ring is whole and a tick stands in it (0: gone). disc: the dark round behind it, over a picture */
export function ring(x, X, Y, r, pct, {grey = false, paused = false, tick = 0, disc = true, colour = COLOUR} = {}) { if (!has(pct) && !(tick > 0)) return; const p = tick > 0 ? 1 : clamp(pct) / 100, lw = Math.max(2.5, r * .13), R1 = r - lw / 2 - (disc ? r * .12 : 0); x.save(); if (tick > 0) x.globalAlpha = Math.min(1, tick * 3);
  if (disc) { x.beginPath(); x.arc(X, Y, r, 0, 7); x.fillStyle = INK; x.fill(); } x.lineWidth = lw; x.lineCap = 'butt'; x.strokeStyle = 'rgba(255,255,255,.28)'; x.beginPath(); x.arc(X, Y, R1, 0, C1[1]); x.stroke(); x.strokeStyle = x.fillStyle = grey ? colour.muted : colour.text; if (p > 0) { x.lineCap = p < 1 ? 'round' : 'butt'; x.beginPath(); x.arc(X, Y, R1, C1[0], C1[0] + C1[1] * p); x.stroke(); }
  const q = r * .27; if (tick > 0) { x.lineWidth = lw * 1.25; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(X - r * .32, Y + r * .02); x.lineTo(X - r * .08, Y + r * .26); x.lineTo(X + r * .34, Y - r * .24); x.stroke(); } else if (paused) { x.fillRect(X - q, Y - q, q * .7, q * 2); x.fillRect(X + q * .3, Y - q, q * .7, q * 2); } else { round(x, X - q, Y - q, q * 2, q * 2, r * .06); x.fill(); } x.restore(); }
/** a picture that is not here yet: darker, the same everywhere */
export const dim = (x, X, Y, w, h, r, much = .55) => { x.save(); round(x, X, Y, w, h, r); x.fillStyle = 'rgba(12,7,30,' + much + ')'; x.fill(); x.restore(); };
/** the line along the foot of a button, inside its corners, from left to right */
export function filling(x, X, Y, w, h, pct, {grey = false, r = 10, colour = COLOUR} = {}) { if (!has(pct)) return; const t = 4; x.save(); round(x, X, Y, w, h, r); x.clip(); x.fillStyle = 'rgba(255,255,255,.24)'; x.fillRect(X, Y + h - t, w, t); x.fillStyle = grey ? colour.muted : colour.text; x.fillRect(X, Y + h - t, w * clamp(pct) / 100, t); x.restore(); }
const line2 = (x, w, col) => { x.lineWidth = w; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = col; };
/** NOT ON THIS CONSOLE YET: a small cloud with an arrow down, on a dark round, its middle at X, Y, r to its edge */
export function cloud(x, X, Y, r, {colour = COLOUR} = {}) { const s = r / 17; x.save(); x.beginPath(); x.arc(X, Y, r, 0, 7); x.fillStyle = INK; x.fill(); x.translate(X, Y); x.scale(s, s); line2(x, 2, colour.text); x.beginPath(); x.moveTo(-4, 4.4); x.lineTo(-5.6, 4.4); x.arc(-5.6, .2, 4.2, Math.PI / 2, -Math.PI * .42); x.arc(.6, -3.2, 5.2, -Math.PI * .84, -Math.PI * .1); x.arc(6.2, .8, 3.6, -Math.PI * .42, Math.PI / 2); x.lineTo(4, 4.4); x.stroke(); x.beginPath(); x.moveTo(0, -.6); x.lineTo(0, 8.6); x.moveTo(-3.1, 5.6); x.lineTo(0, 8.7); x.lineTo(3.1, 5.6); x.stroke(); x.restore(); }
/** SOMETHING IS COMING: one arrow down onto a line, s high, its left edge at X, its middle at Y. It never moves. -> its width */
export function arrow(x, X, Y, s, {col = COLOUR.text} = {}) { const w = s * .8, m = X + w / 2, t = Y - s / 2, b = Y + s / 2; x.save(); line2(x, Math.max(1.6, s * .13), col); x.beginPath(); x.moveTo(m, t + s * .06); x.lineTo(m, b - s * .3); x.moveTo(m - s * .26, b - s * .54); x.lineTo(m, b - s * .28); x.lineTo(m + s * .26, b - s * .54); x.moveTo(X + s * .06, b - s * .05); x.lineTo(X + w - s * .06, b - s * .05); x.stroke(); x.restore(); return w; }

/** the start's five pills (brand/splash.mjs), for the full screen only. grey: it waits, and says so without colour */
function pills(x, X, Y, bw, bh, gap, p, grey, glow, colour) { if (!grey && glow) return drawPillRow(x, X, Y, bw, bh, gap, p); x.save(); for (let k = 0; k < 5; k++) { const sx = X + k * (bw + gap), lit = Math.max(0, Math.min(1, p - k)) * bw; x.fillStyle = grey ? colour.grey : PILLS[k]; x.globalAlpha = .2; round(x, sx, Y, bw, bh, bh / 2); x.fill(); if (lit > 0) { x.globalAlpha = 1; round(x, sx, Y, lit, bh, bh / 2); x.fill(); } } x.restore(); }

/** the line of what plays now: h high, rounded */
export function played(x, X, Y, w, h, pct, {grey = false, colour = COLOUR} = {}) { if (!has(pct)) return; const p = clamp(pct) / 100; x.save(); round(x, X, Y, w, h, h / 2); x.fillStyle = colour.track; x.fill(); if (p > 0) { x.clip(); round(x, X, Y, Math.max(h, w * p), h, h / 2); x.fillStyle = grey ? colour.grey : colour.gold; x.fill(); } x.restore(); }

// THE FULL SCREEN. The places are fractions of the screen, the same in ultra-splash.c. The pills are the start's own, in its place and size (pillsAt), so nothing jumps between the start and the menu
export const PLACE = Object.freeze({line: 432 / 480, sub: 456 / 480});
const BUTTONS = [[71, 69, '#ffdc3e'], [80, 78, '#ff4054'], [71, 87, '#acfa37'], [62, 78, '#3db8ff']];
/** what never changes on it, drawn once by the caller and kept: the picture the start film ends on */
export const wholeStill = (x, W, H) => { x.save(); drawRest(x, W, H); x.restore(); };
/** its words alone (tools: the start program's pictures of them, make-update-words.mjs). -> where the number begins */
export function fullWords(x, W, H, pct, {line = '', sub = '', grey = false, colour = COLOUR} = {}) { const small = H < 600; let at = null; x.textAlign = 'center'; x.textBaseline = 'middle'; if (line) { x.font = `700 ${small ? 20 : 26}px ${FONT}`; x.fillStyle = colour.text; if (!has(pct)) x.fillText(line, W / 2, H * PLACE.line); else { const a = x.measureText(line + ' ').width, L = (W - a - x.measureText('88%').width) / 2; at = L + a; x.textAlign = 'left'; x.fillText(line, L, H * PLACE.line); x.fillText(percent(pct), L + a, H * PLACE.line); x.textAlign = 'center'; } } if (sub) { x.font = `500 ${small ? 19 : 21}px ${FONT}`; x.fillStyle = colour.muted; x.fillText(sub, W / 2, H * PLACE.sub); } return at; }
/** the rest, over that picture. line, sub: words, or ''; with a number the line is "Updating 46%", and its words stay where they are while the number grows. lights 0..1: the buttons light up once in their colours (1 the strongest) */
export function whole(x, W, H, pct, {line = '', sub = '', lights = 0, grey = false, colour = COLOUR} = {}) { const R = REST(W, H), A = stackAt(R.cx, R.cy, R.h), s = R.h / 120; x.save();
  x.save(); x.translate(A.left, A.top); x.scale(s, s); x.translate(50, 60); x.rotate(10 * Math.PI / 180); x.translate(-50, -60);
  if (has(pct)) { x.save(); round(x, 22, 16, 59, 42, 3); x.clip(); const y = 16 + 42 * (1 - clamp(pct) / 100); x.fillStyle = colour.dark; x.fillRect(22, 16, 59, y - 16); if (pct > 0 && pct < 100) { const g = x.createLinearGradient(0, y, 0, y + 9); g.addColorStop(0, 'rgba(255,240,190,.75)'); g.addColorStop(1, 'rgba(255,240,190,0)'); x.fillStyle = g; x.fillRect(22, y, 59, 9); } x.restore(); }
  if (lights > 0) for (const [bx, by, c] of BUTTONS) { x.globalAlpha = Math.min(1, lights); x.fillStyle = '#fff'; x.beginPath(); x.arc(bx, by, 4.2, 0, 7); x.fill(); x.strokeStyle = c; x.lineWidth = 2.4; x.beginPath(); x.arc(bx, by, 5.3 + 5 * (1 - lights), 0, 7); x.stroke(); x.globalAlpha = 1; }
  x.restore();
  const P = pillsAt(W, H); if (has(pct)) pills(x, P.x0, P.y0, P.bw, P.bh, P.gap, clamp(pct) / 20, grey, true, colour);
  fullWords(x, W, H, pct, {line, sub, grey, colour}); x.restore(); }

/** the shown number. to(real), at(now ms) -> what to show, still: nothing moves. Never past the real one; back only when the work itself begins again, and a new step is seen to begin at nothing. calm ("reduce motion"): the real number at once */
export function follow({calm = false} = {}) { let real = null, shown = null, t = 0; return {
  to(p) { p = has(p) ? clamp(p) : null; if (p == null || shown == null || p < shown) shown = p != null && shown - p > 20 ? 0 : p; real = p; if (calm) shown = p; return this; },
  at(now) { if (real == null) return null; const dt = Math.max(0, Math.min(250, now - (t || now))); t = now; if (calm || real - shown < .2) shown = real; else shown = Math.min(real, shown + Math.max((real - shown) * (1 - Math.exp(-dt / 220)), dt * .004)); if (shown === real) t = 0; return shown; },
  get still() { return shown === real; }, get real() { return real; }}; }

/** how long it still takes, in seconds, or null while that is not known: said only when the last few seconds went at one speed. add(bytes so far, now ms) */
export function pace({over = 6000, min = 4000, swing = .35} = {}) { let l = []; return {
  add(bytes, now) { if (l.length && (bytes < l[l.length - 1][1] || now - l[l.length - 1][0] > 3000)) l = []; if (!l.length || now - l[l.length - 1][0] >= 450) l.push([now, bytes]); while (l.length > 2 && now - l[1][0] >= over) l.shift(); return this; },
  left(total) { const a = l[0], b = l[l.length - 1]; if (!a || b[0] - a[0] < min) return null; const m = l.reduce((p, q) => Math.abs(q[0] - (a[0] + b[0]) / 2) < Math.abs(p[0] - (a[0] + b[0]) / 2) ? q : p), v1 = (m[1] - a[1]) / (m[0] - a[0]), v2 = (b[1] - m[1]) / (b[0] - m[0]), v = (b[1] - a[1]) / (b[0] - a[0]);
    if (!(v > 0) || Math.abs(v1 - v2) > swing * v) return null; return Math.max(0, total - b[1]) / v / 1000; }, clear() { l = []; }}; }
