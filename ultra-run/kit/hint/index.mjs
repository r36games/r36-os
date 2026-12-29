// Checked-against: our notes section 4.4 (hints as sentences in 26 games: "Hold X and A to spin the tyres", "Stand inside the shooting ring"), one-look/ONE-LOOK.md and
// one-look.json (card, edge, gold for the chosen thing, Space Grotesk), kit/controls/card.mjs (where each button sits on the consoles, the colour each has there, the pulse of the
// card for small children), kit/controls/hand.mjs (globalThis.__r36hand: what the person is using), kit/shell/ultra-shell.mjs KEYS (A is Enter, B is Space, the arrows). 25 Dec 2026.
//
// THE BUTTON HINT: one pulsing picture of the button to press, in place of a sentence. No words. The game says which button and where; the picture is the same in every game.
//
//   import {drawHint, hintTick} from './shell/hint.mjs';
//   drawHint(ctx, {b: 'A', cx, cy, size: 120, t});       // ctx: the 2D canvas of the game's own HUD; cx, cy: the middle; t: seconds; size: across, in the canvas's own points.
//                                                        // On a console 120 or more: the letter on a round button is then as tall as the smallest text allowed there (21 points)
//     b      A B X Y (the four, the one to press lit in its own colour) | L1 R1 L2 R2 (the back row) | START SELECT | LS RS (a stick; dir: 'left' 'right' 'up' 'down', or left out: any way)
//            | DPAD DLEFT DRIGHT DUP DDOWN
//     hand   'pad' (a console, a pad), 'keys' (a keyboard: Enter, the long key, the arrows), 'touch' (the round button as it stands on the glass). Left out: what the person is using now
//     calm   true where the player asked for less motion (shell.player.motion === false): nothing grows or moves, the ring only breathes
//   returns the square it drew in: {x, y, w, h}. Nothing is drawn outside it.
//   hintTick(t, calm)   a number that changes when the picture does (12 times a second): a HUD that is drawn only when something changed draws again when this does
//
//   WHEN, AND WHERE (26 Dec 2026, a real console: a hint that came back again and again though A was being pressed; one that lay on the back of the car for 14 s):
//   const hints = createHints();                         // one for the whole game
//   if (hints.want('A', boostIsFull, pad.A, dt)) drawHint(hud, {b: 'A', ...hintAt(W, H, 120, [carBox]), size: 120, t});
//   want(b, wanted, down, dt): is it shown now? Only while the press is wanted, and gone once the button was pressed. It comes back only when the press was wanted for `again` seconds (20) and nobody made it
//   hintAt(W, H, size, keepOff, {top, bottom}): {cx, cy}, the first free corner, lower right first. keepOff: boxes {x, y, w, h} it must not cover: whoever is being driven or steered, always
//
// It is a picture of the control, placed by the game where the thing to do is (over the player, beside the ring). It says which button, never why.

const C = {card: 'rgba(43,28,76,0.92)', edge: '#63559e', raised: '#36245c', dim: '#4a3672', text: '#faf8ff', gold: '#ffce41', ink: '#1a1033'};
const INK = {A: '#ff6b6b', B: '#ffd43b', X: '#5cb3ff', Y: '#69db7c'};   // (kit/controls/card.mjs: the colour each has on the console)
const FONT = 'Space, "Space Grotesk", "DejaVu Sans", Verdana, sans-serif';   // i18n-ok
// (the four face buttons by place: kit/controls/hand.mjs says where each job sits, what is on it and its colour; without it, as on an older console)
const AT = {right: [1, 0], bottom: [0, 1], top: [0, -1], left: [-1, 0]}, H4 = () => globalThis.__r36hand || {}, spot = b => AT[H4().spotOf ? H4().spotOf(b) : {A: 'right', B: 'bottom', X: 'top', Y: 'left'}[b]], ink = b => H4().inkOf ? H4().inkOf(b) : INK[b], said = b => H4().face ? H4().face(b) : b;
const FACE = {A: 1, B: 1, X: 1, Y: 1}, BYPLACE = {bottom: 'A', right: 'B', left: 'X', top: 'Y'}, BACK = ['L1', 'L2', 'R2', 'R1'], DIR = {left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1]}, ARM = {DLEFT: 'left', DRIGHT: 'right', DUP: 'up', DDOWN: 'down'};
export const HINTS = ['A', 'B', 'X', 'Y', 'L1', 'R1', 'L2', 'R2', 'START', 'SELECT', 'LS', 'RS', 'DPAD', 'DLEFT', 'DRIGHT', 'DUP', 'DDOWN'];
const STEPS = 12, BEAT = 14;   // drawn in 12 steps a second; one beat is 14 of them, a little over a second

export function createHints({again = 20} = {}) { const S = Object.create(null);
  return {want(b, wanted, down, dt = 1 / 30) { const h = S[b] || (S[b] = {done: false, left: 0}); if (down) { h.done = true; h.left = 0; } else if (wanted && h.done && (h.left += dt) >= again) { h.done = false; h.left = 0; } return !!wanted && !h.done; },
    reset() { for (const b in S) delete S[b]; }}; }
export function hintAt(W, H, size = 120, keepOff = [], {top = 0, bottom = 0} = {}) { const R = size / 2, m = Math.round(size * .12), L = R + m, Q = W - R - m, T = top + R + m, B = H - bottom - R - m, boxes = [].concat(keepOff || []).filter(Boolean);
  const over = (cx, cy) => boxes.reduce((n, b) => n + Math.max(0, Math.min(cx + R, b.x + b.w) - Math.max(cx - R, b.x)) * Math.max(0, Math.min(cy + R, b.y + b.h) - Math.max(cy - R, b.y)), 0);
  let best = null; for (const [cx, cy] of [[Q, B], [L, B], [Q, T], [L, T], [Q, H / 2], [L, H / 2], [W / 2, B], [W / 2, T]]) { const o = over(cx, cy); if (!o) return {cx, cy}; if (!best || o < best.o) best = {o, cx, cy}; } return {cx: best.cx, cy: best.cy}; }

/** changes when the picture does */
export const hintTick = (t = 0, calm = false) => Math.floor((+t || 0) * (calm ? 4 : STEPS));
/** 0 to 1 over each beat, in the same steps the picture is drawn in */
export const hintPulse = (t = 0) => (((hintTick(t) % BEAT) + BEAT) % BEAT) / BEAT;
const handNow = () => { try { if (typeof window !== 'undefined' && window.ULTRA) return 'pad'; const h = globalThis.__r36hand && globalThis.__r36hand.now; return h === 'keys' || h === 'touch' ? h : 'pad'; } catch (e) { return 'pad'; } };
const rr = (x, X, Y, w, h, r) => { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
const disc = (x, cx, cy, r, fill) => { x.beginPath(); x.arc(cx, cy, r, 0, 6.2832); x.fillStyle = fill; x.fill(); };

export function drawHint(x, {b = 'A', cx = 0, cy = 0, size = 120, t = 0, hand = handNow(), calm = false, dir = ''} = {}) {
  b = BYPLACE[b] || b; if (!HINTS.includes(b)) throw new RangeError('hint: no button called ' + b + ' (' + HINTS.join(' ') + ')');
  const R = size / 2, u = size / 96, p = calm ? 0 : hintPulse(t), beat = calm ? 0 : Math.sin(p * Math.PI), breathe = .35 + .25 * Math.sin((hintTick(t, true) / 4) * 2.6);
  // the ring that calls the eye: it grows from the lit part and fades; calm, it stands still and only breathes
  const ring = (qx, qy, r, most) => { x.beginPath(); x.arc(qx, qy, calm ? r * 1.3 : Math.min(most, r * (1.05 + p * .85)), 0, 6.2832); x.globalAlpha = calm ? breathe : .7 * (1 - p); x.lineWidth = Math.max(2, 3.5 * u); x.strokeStyle = C.gold; x.stroke(); x.globalAlpha = 1; };
  x.save(); x.lineJoin = 'round'; x.textAlign = 'center'; x.textBaseline = 'middle';
  disc(x, cx, cy, R - 1, C.card); x.lineWidth = Math.max(1.5, 2 * u); x.strokeStyle = C.edge; x.beginPath(); x.arc(cx, cy, R - 1 - x.lineWidth / 2, 0, 6.2832); x.stroke();
  const letter = (s, qx, qy, r) => { s = said(s); if (/[\u2715\u25CB\u25A1\u25B3]/.test(s)) return H4().drawFaceSign(x, s, qx, qy, r, C.ink); if (s.length > 1) r *= 1.7 / Math.max(2, s.length); x.fillStyle = C.ink; x.font = `700 ${Math.round(r * 1.25)}px ${FONT}`; x.fillText(s, qx, qy + r * .06); };
  if (hand === 'keys' && (b === 'A' || b === 'B' || b === 'LS' || b === 'DPAD' || ARM[b])) {
    if (b === 'A') { const w = R * 1.05, h = R * .95, k = 1 + .08 * beat; ring(cx, cy, R * .62, R * .95); rr(x, cx - w * k / 2, cy - h * k / 2, w * k, h * k, 9 * u); x.fillStyle = C.gold; x.fill();   // the Enter key: its bent arrow, drawn, not written
      x.strokeStyle = C.ink; x.lineWidth = Math.max(2, 4 * u); x.lineCap = 'round'; x.beginPath(); x.moveTo(cx + w * .24, cy - h * .2); x.lineTo(cx + w * .24, cy + h * .1); x.lineTo(cx - w * .22, cy + h * .1); x.stroke(); x.beginPath(); x.moveTo(cx - w * .08, cy - h * .06); x.lineTo(cx - w * .24, cy + h * .1); x.lineTo(cx - w * .08, cy + h * .26); x.stroke(); }
    else if (b === 'B') { const w = R * 1.5, h = R * .5, k = 1 + .06 * beat; ring(cx, cy, R * .6, R * .95); rr(x, cx - w * k / 2, cy - h * k / 2, w * k, h * k, 8 * u); x.fillStyle = C.gold; x.fill(); x.fillStyle = C.ink; x.fillRect(cx - w * .22, cy + h * .08, w * .44, Math.max(2, 3 * u)); }   // the long key
    else { const want = ARM[b] || dir, s = R * .42, g = R * .06, at = {up: [0, -.5], left: [-1, .5], down: [0, .5], right: [1, .5]};   // the four arrow keys as they lie on a keyboard
      for (const k in at) { const on = !want || want === k, qx = cx + at[k][0] * (s + g) - s / 2, qy = cy + at[k][1] * (s + g) - s / 2; if (on && want) ring(qx + s / 2, qy + s / 2, s * .62, R * .4); rr(x, qx, qy, s, s, 6 * u); x.fillStyle = on ? C.gold : C.raised; x.fill();
        const d = DIR[k], mx = qx + s / 2, my = qy + s / 2, a = s * .22; x.fillStyle = on ? C.ink : C.edge; x.beginPath(); x.moveTo(mx + d[0] * a, my + d[1] * a); x.lineTo(mx - d[0] * a + d[1] * a, my - d[1] * a + d[0] * a); x.lineTo(mx - d[0] * a - d[1] * a, my - d[1] * a - d[0] * a); x.closePath(); x.fill(); }
      if (!want) ring(cx, cy, R * .6, R * .93); }
  } else if (FACE[b]) {
    if (hand === 'touch') { const r = R * .5 * (1 + .1 * beat); ring(cx, cy, R * .5, R * .95); disc(x, cx, cy, r, ink(b)); letter(b, cx, cy, r); }   // on glass the button stands alone, with its letter, as the page draws it
    else { const d = R * .42; for (const k in FACE) if (k !== b) disc(x, cx + spot(k)[0] * d, cy + spot(k)[1] * d, R * .19, C.dim);
      const qx = cx + spot(b)[0] * d, qy = cy + spot(b)[1] * d, r = R * .29 * (1 + .12 * beat); ring(qx, qy, R * .29, R * .56); disc(x, qx, qy, r, ink(b)); x.lineWidth = Math.max(1.5, 2 * u); x.strokeStyle = C.text; x.beginPath(); x.arc(qx, qy, r, 0, 6.2832); x.stroke(); letter(b, qx, qy, r); }
  } else if (BACK.includes(b)) {   // the back row as it lies from the front: L1 L2 | R2 R1, over the top of the console
    const w = R * 1.36, h = R * .62, X0 = cx - w / 2, Y0 = cy - h * .1, tw = w * .2, gap = w * .03, th = R * .26;
    BACK.forEach((k, i) => { const on = k === b, tx = X0 + (i < 2 ? i * (tw + gap) : w - (4 - i) * (tw + gap) + gap), up = on ? th * (.35 + .25 * beat) : 0; if (on) ring(tx + tw / 2, Y0 - th * .4, tw * .8, R * .5); rr(x, tx, Y0 - th * .75 - up, tw, th + up, 5 * u); x.fillStyle = on ? C.gold : C.dim; x.fill(); });
    rr(x, X0, Y0, w, h, 12 * u); x.fillStyle = C.raised; x.fill(); x.lineWidth = Math.max(1.5, 2 * u); x.strokeStyle = C.edge; x.stroke();
  } else if (b === 'START' || b === 'SELECT') {   // the two small ones in the middle: SELECT at the left, START at the right
    const w = R * 1.36, h = R * .8; rr(x, cx - w / 2, cy - h / 2, w, h, 12 * u); x.fillStyle = C.raised; x.fill(); x.lineWidth = Math.max(1.5, 2 * u); x.strokeStyle = C.edge; x.stroke();
    for (const [k, s] of [['SELECT', -1], ['START', 1]]) { const on = k === b, pw = R * .36 * (on ? 1 + .12 * beat : 1), ph = R * .17 * (on ? 1 + .12 * beat : 1), qx = cx + s * R * .27; if (on) ring(qx, cy, R * .24, R * .4); rr(x, qx - pw / 2, cy - ph / 2, pw, ph, ph); x.fillStyle = on ? C.gold : C.dim; x.fill(); }
  } else if (b === 'LS' || b === 'RS') {   // a stick: the one meant is the large one, at its own side; its cap leans the way to push, or goes round when any way will do
    const side = b === 'LS' ? -1 : 1, qx = cx + side * R * .2, ox = cx - side * R * .5, r = R * .46, d = DIR[dir], lean = calm ? .6 : beat, a = (hintTick(t) / STEPS) * 2.4, kx = d ? d[0] * lean : calm ? 0 : Math.cos(a), ky = d ? d[1] * lean : calm ? 0 : Math.sin(a);
    disc(x, ox, cy, R * .16, C.dim); ring(qx, cy, r * .86, R * .78 - Math.abs(qx - cx)); disc(x, qx, cy, r, C.raised); x.lineWidth = Math.max(1.5, 2 * u); x.strokeStyle = C.edge; x.beginPath(); x.arc(qx, cy, r, 0, 6.2832); x.stroke();
    disc(x, qx + kx * r * .34, cy + ky * r * .34, r * .56, C.text);
    if (d) { const ax = qx + d[0] * r * .98, ay = cy + d[1] * r * .98, s = r * .36; x.fillStyle = C.gold; x.beginPath(); x.moveTo(ax + d[0] * s, ay + d[1] * s); x.lineTo(ax + d[1] * s * .8, ay + d[0] * s * .8); x.lineTo(ax - d[1] * s * .8, ay - d[0] * s * .8); x.closePath(); x.fill(); }
  } else {   // the cross: one arm lit, or all of it
    const want = ARM[b] || dir, r = R * .62, w = r * .62; x.fillStyle = want ? C.dim : C.text; rr(x, cx - r, cy - w / 2, r * 2, w, 5 * u); x.fill(); rr(x, cx - w / 2, cy - r, w, r * 2, 5 * u); x.fill();
    if (want && DIR[want]) { const d = DIR[want], k = 1 + .1 * beat, len = (r - w / 2) * k, ax = cx + d[0] * (w / 2 + len / 2), ay = cy + d[1] * (w / 2 + len / 2); ring(ax, ay, w * .6, R * .34); x.fillStyle = C.gold; rr(x, ax - (d[0] ? len : w) / 2, ay - (d[1] ? len : w) / 2, d[0] ? len : w, d[1] ? len : w, 5 * u); x.fill(); }
    else ring(cx, cy, r * .8, R * .95);
  }
  x.restore();
  return {x: cx - R, y: cy - R, w: size, h: size};
}
