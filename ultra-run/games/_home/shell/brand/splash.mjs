// Checked-against: brand/logo.mjs (handheld(), drawRoad(), stackAt(): the last picture here IS drawStack's picture), tools/experience/
// make_splash.mjs (writes the boot film from this), games/_home/home.mjs (keeps the road rolling until the menu is ready). 14 Dec 2026.
// THE POWER-ON MOMENT (14 Dec, on seeing it: "LOVE IT". The timing and the moves are approved: do not change them). You are on the logo's sunset road, driving at the sun; the picture pulls back
// and it was the screen of the purple handheld all along; its buttons light; r36sgames.com lands. Every picture is a function of t alone.
//   0 to DRIVE      on the road. The stretch LOOP..DRIVE repeats exactly (road, streaks), so a player can hold it as long as it needs
//   DRIVE to PULL   the pull back        LAND   the word hits (the sound goes here)        END   still: the logo as it is everywhere else
import {BRAND, handheld, wordWidth, drawWord, stackAt, LAND as GROUND, CLOUDS, SKY, lin, path, circ} from './logo.mjs';
export const T = {loop: .8, drive: 1.6, pull: 2.3, land: 2.6, end: 3.2};
const BEAT = .4;   // seconds for one road mark to reach the next one's place
const clamp = v => Math.max(0, Math.min(1, v)), io = v => { v = clamp(v); return v * v * (3 - 2 * v); }, out = v => 1 - Math.pow(1 - clamp(v), 3), mix = (a, b, k) => a + (b - a) * k;
const VX = 51.5, VY = 45;   // where the road meets the sky

// how far the road has rolled, in marks: full speed, then easing to a stop on a whole mark after the pull back
function rolled(t) { const v = 1 / BEAT, a = T.drive, b = T.end; if (t <= a) return t * v; const d = b - a, k = clamp((t - a) / d), raw = v * d * (k - k * k / 2), whole = Math.round(a * v + v * d / 2) - a * v; return a * v + raw * whole / (v * d / 2); }

/** the road picture in the handheld's units. roll: marks rolled; rise: 0 sun down, 1 up; go: 0 parked (the logo), 1 at speed */
export function roadAt(x, {roll = 0, rise = 1, go = 1} = {}) {
  roll = Math.round((roll % 2 + 2) % 2 * 1e4) / 1e4 % 2;   // (everything on the road repeats every two marks)
  x.fillStyle = '#1d0b42'; x.fillRect(15, 8, 73, 58);
  x.globalAlpha = .25 + .75 * rise; x.fillStyle = lin(x, 21, 15, 61, 44, 0, 0, 0, 1, SKY); x.fillRect(15, 8, 73, 51); x.globalAlpha = 1;
  const dy = (1 - rise) * 22;
  if (go > 0) for (const [r, a] of [[27, .1], [22, .12], [17.5, .16]]) { circ(x, 51, 36 + dy, r); x.fillStyle = `rgba(255,226,120,${a * go})`; x.fill(); }
  x.save(); x.translate(0, dy); circ(x, 51, 36, 13); x.fillStyle = '#fff573'; x.fill(); x.lineWidth = 1.6; x.strokeStyle = '#ff8446'; x.stroke(path(x, 'M37 35h28m-28 4h28m-28 4h28')); x.restore();
  GROUND.forEach(([d, c], i) => { x.save(); if (i < 2) { const s = mix(.82, 1, rise); x.translate(VX, 59); x.scale(1 + (1 - rise) * .25, s); x.translate(-VX, -59); } x.fillStyle = c; x.fill(path(x, d)); x.restore(); });
  // light streaks over the dark land on both sides, running at the viewer
  if (go > 0) { x.save(); x.beginPath(); x.rect(15, 45.4, 73, 20); x.clip();
    for (let i = 0; i < 22; i++) { const z0 = ((i * .37 + roll / 2 * (1 + (i & 1))) % 1 + 1) % 1, a = Math.pow(z0, 2.6), b = Math.pow(Math.min(1, z0 + .06 + .05 * z0), 2.6), side = i & 1 ? 1 : -1, ang = side * (2.3 + (i * 7 % 5) * .85);
      x.globalAlpha = go * Math.min(1, z0 * 2.2) * .85; x.strokeStyle = ['#ff64be', '#a757fc', '#ffce41'][i % 3]; x.lineWidth = .16 + a * 1.3; x.beginPath(); x.moveTo(VX + ang * a * 20, VY + a * 20); x.lineTo(VX + ang * b * 20, VY + b * 20); x.stroke(); }
    x.restore(); x.globalAlpha = 1;
    // the road again over the streaks
    x.fillStyle = GROUND[2][1]; x.fill(path(x, GROUND[2][0])); x.fillStyle = GROUND[3][1]; x.fill(path(x, GROUND[3][0])); }
  // the marks: cut from the logo's own long yellow wedge, so a parked road is exactly the logo
  const wedge = path(x, 'm49 58 2-11 2 11z'); x.fillStyle = '#ffd052';
  if (go <= 0) x.fill(wedge); else { x.save(); x.beginPath(); x.moveTo(51, 45); x.lineTo(54.4, 66); x.lineTo(47.6, 66); x.closePath(); x.clip();
    for (let i = 0; i < 6; i++) { const z = k => VY + 1 + 20 * Math.pow(Math.max(0, k) / 6, 2.2), f = ((roll % 1) + 1) % 1, a = z(i + f), b = z(i + f + .55); x.fillRect(46, a, 10, b - a); }
    x.globalAlpha = 1 - go; x.restore(); x.save(); x.globalAlpha = 1 - go; x.fill(wedge); x.restore(); }
  x.globalAlpha = rise; x.fillStyle = CLOUDS[1]; x.fill(path(x, CLOUDS[0])); x.globalAlpha = 1;
}

/** where the pair stands at the end: the same place for the boot picture, the loader and the menu's first picture */
export const REST = (W, H) => ({cx: W / 2, cy: H * .46, h: Math.round(Math.min(W, H) * .5)});

// the purple light behind the resting logo: in steps a screen of this depth shows as smooth
// (each step its own whole colour: faint see-through layers rounded differently at each strength and the light jumped between blue and purple)
export function backdrop(x, W, H, k = 1) { const R = REST(W, H), n = 24; for (let i = 0; i < n; i++) { const a = Math.min(.5, .25 * k) * Math.sin((i + 1) / n * Math.PI / 2) ** 1.5; x.fillStyle = `rgb(${[[11, 124], [11, 58], [24, 237]].map(([a0, b]) => Math.round(a0 + (b - a0) * a)).join(',')})`; circ(x, R.cx, R.cy - R.h * .06, R.h * (1.15 - .85 * i / n)); x.fill(); } }
/** the resting picture: the boot picture, the compositor's background, the menu's first picture */
export function drawRest(x, W, H) { drawSplash(x, W, H, T.end); }

const BTN = [[71, 69, '#ffdc3e'], [80, 78, '#ff4054'], [71, 87, '#acfa37'], [62, 78, '#3db8ff']];
export function drawSplash(x, W, H, t) {
  const R = REST(W, H), A = stackAt(R.cx, R.cy, R.h), s1 = R.h / 120, a1 = 10 * Math.PI / 180, cs = Math.cos(a1), sn = Math.sin(a1);
  // the middle of its screen (51.5, 37), in the last picture
  const qx = 1.5, qy = -23, ex = A.left + s1 * (50 + qx * cs - qy * sn), ey = A.top + s1 * (60 + qx * sn + qy * cs);
  const k = io((t - T.drive) / (T.pull - T.drive)), s0 = Math.max(W / 56, H / 39), s = Math.exp(mix(Math.log(s0), Math.log(s1), k)), rot = a1 * io((k - .15) / .85);
  x.globalAlpha = 1; x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H);
  const rise = out(t / .78), go = t < T.drive ? 1 : 1 - io((t - T.pull) / (T.end - T.pull - .1)), roll = rolled(t), glow = clamp((t - T.pull + .25) / .25) * (1 + .7 * Math.max(0, 1 - Math.abs(t - T.land) / .3));
  if (glow > 0) backdrop(x, W, H, glow);
  x.save(); x.translate(mix(W / 2, ex, k), mix(H / 2, ey, k)); x.rotate(rot); x.scale(s, s); x.translate(-51.5, -37);
  const screen = c => roadAt(c, {roll, rise, go});
  if (k <= 0) { x.beginPath(); x.rect(15, 8, 73, 58); x.clip(); screen(x); }
  else handheld(x, {screen, glow: c => { BTN.forEach(([bx, by, col], i) => { const q = clamp((t - (T.pull - .2) - i * .07) / .34); if (q <= 0 || q >= 1) return; c.save(); c.globalAlpha = (1 - q) * .9; c.lineWidth = 2.6 * (1 - q) + .4; c.strokeStyle = col; circ(c, bx, by, 5.3 + q * 9); c.stroke(); c.globalAlpha = (1 - q) * .75; c.fillStyle = '#fff'; circ(c, bx, by, 4.2); c.fill(); c.restore(); }); }});
  x.restore();
  // the word: drops in from in front of the picture, lands, the light runs along it once
  const w0 = T.land - .26; if (t > w0) { const q = clamp((t - w0) / .26), e = q * q, hit = t - T.land, big = mix(2.3, 1, e) + (hit > 0 ? .05 * Math.exp(-hit * 11) * Math.sin(hit * 34) : 0), px = A.px, ww = wordWidth(x, px);
    x.save(); x.globalAlpha = Math.min(1, q * 1.6); x.translate(R.cx, A.wordY + (1 - e) * H * .12); x.scale(big, big); drawWord(x, -ww / 2 + px * .03, 0, px);
    x.restore(); x.globalAlpha = 1;
    /* (no gold line under the word as it lands, 18 Dec 2026, on a real console: it read as the old gold loader bar; the pill
       loader under the word, ultra-splash.c, is the only bar) */ }
  // out of the dark at power-on
  if (t < .24) { x.globalAlpha = 1 - clamp(t / .24); x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H); x.globalAlpha = 1; }
}
/** the road goes on inside the still logo while something loads: only the handheld's own box changes */
export function drawWaiting(x, W, H, sec) { const R = REST(W, H), A = stackAt(R.cx, R.cy, R.h); drawRolling(x, A.left, A.top, R.h, sec); }
export function drawRolling(x, left, top, h, sec) { const go = io(sec / .5), s = h / 120; x.save(); x.translate(left, top); x.scale(s, s); x.translate(50, 60); x.rotate(10 * Math.PI / 180); x.translate(-50, -60); handheld(x, {screen: c => roadAt(c, {roll: sec * 1.6, rise: 1, go})}); x.restore(); }

/** THE PILL LOADER (18 Dec 2026, one loader look from power-on to the menu): five rounded bars in the handheld's button colours under
 * the word, the same place, size and colours as the OS splash's loader (r36s-image/ultra-splash.c loader(): bw = w*36/640, bh = h*8/480
 * but at least 6, gap = w*10/640, row at h*408/480, unlit bars at 20 %, a soft glow). p: 0..5 bars lit. Never a gold bar. */
export const PILLS = ['#ff5fa2', '#ff9a3c', '#ffd23f', '#39c6ff', '#a78bfa'];
export function pillsAt(w, h) { const bw = Math.floor(w * 36 / 640), bh = Math.max(6, Math.floor(h * 8 / 480)), gap = Math.floor(w * 10 / 640), tot = 5 * bw + 4 * gap;
  return {x0: Math.floor((w - tot) / 2), y0: Math.floor(h * 408 / 480), bw, bh, gap, tot, pad: 6}; }
export function drawPills(x, w, h, p, {ox = 0, oy = 0} = {}) { const P = pillsAt(w, h); drawPillRow(x, P.x0 - ox, P.y0 - oy, P.bw, P.bh, P.gap, p); }
/** THE ONE LOADER (18 Dec 2026): five pills, bars lit 0..5 from
 * the left, a partly lit pill filled from its left edge. Every loader and progress in the runtime and its kit draws through here. */
export function drawPillRow(x, x0, y0, bw, bh, gap, p, {sweep = -1} = {}) { const r = bh / 2;
  for (let k = 0; k < 5; k++) { const sx = x0 + k * (bw + gap), y = y0, lit = Math.max(0, Math.min(1, p - k));
    const bar = (wd, a, glow) => { if (wd <= 0) return; x.save(); x.globalAlpha = a; if (glow) { x.shadowColor = PILLS[k]; x.shadowBlur = 6; } x.fillStyle = PILLS[k];
      x.beginPath(); const rr = Math.min(r, wd / 2); x.moveTo(sx + rr, y); x.arcTo(sx + wd, y, sx + wd, y + bh, rr); x.arcTo(sx + wd, y + bh, sx, y + bh, rr); x.arcTo(sx, y + bh, sx, y, rr); x.arcTo(sx, y, sx + wd, y, rr); x.closePath(); x.fill(); x.restore(); };
    bar(bw, .2, false); bar(bw * lit, 1, true);
    if (sweep >= 0) { const d = Math.abs(sweep * 5 - (k + .5)); if (d < 1) bar(bw, .8 * (1 - d), true); } } }
/** the pills fitted into a box (X, Y, width; height from the pills' own 36:8:10), f 0..1 done; busy: no amount known, a light runs along them */
export function pillBox(width) { const bw = width * 36 / 220; return {bw, bh: bw * 8 / 36, gap: bw * 10 / 36, w: width}; }
export function drawPillBar(x, X, Y, width, f, {busy = false, sec = 0} = {}) { const B = pillBox(width);
  drawPillRow(x, X, Y, B.bw, B.bh, B.gap, busy ? 0 : 5 * Math.max(0, Math.min(1, f)), {sweep: busy ? (sec * .7) % 1.2 : -1}); return B.bh; }
