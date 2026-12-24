// Checked-against: the R36 Games logo (R36-Games.svg, viewBox 0 0 100 120, the handheld r36sgames.com uses as /assets/handheld.svg),
// r36sgames.com style.css (.logo: the handheld, then "R36 GAMES" 900 weight, skewX(-8deg), GAMES in --gold #ffce41, a 0.8 px stroke
// of the text colour; --ink #0b0b18). 14 Dec 2026.
// THE R36 GAMES LOGO, drawn with plain canvas 2D calls (Path2D strings, gradients): sharp at any size, the same in a browser and in
// ultra-run, no picture to decode, so it can be the first frame. One source for the boot pictures (tools/experience/make_splash.mjs),
// the loader (kit/shell/ultra-load.mjs), the home menu, the Store, Settings and the system layer (ultra_system.mjs).
//   drawHandheld(x, left, top, h)            the handheld, h tall (it is 100 x 120: about 0.83 h wide)
//   drawWord(x, left, midY, px, col)         "r36sgames.com"; returns its width
//   drawLogo(x, left, midY, h)               handheld then word, in a row (the site's header); returns the width
//   drawStack(x, cx, cy, h, o)               handheld over word, centred (boot picture, loader)
export const BRAND = {ink: '#0b0b18', card: '#151527', text: '#faf8ff', muted: '#c3c1d7', gold: '#ffce41', line: '#31314a', lav: '#b9a2ff', url: 'r36sgames.com'};
export const WORD_FONT = 'Space, "DejaVu Sans", Verdana, sans-serif';

const lin = (x, bx, by, bw, bh, x1, y1, x2, y2, stops) => { const g = x.createLinearGradient(bx + x1 * bw, by + y1 * bh, bx + x2 * bw, by + y2 * bh); for (const [o, c] of stops) g.addColorStop(o, c); return g; };
const RIM = [[0, '#fff097'], [.24, '#ff8950'], [.55, '#ff64be'], [1, '#cb8fff']], SHELL = [[0, '#a757fc'], [.54, '#6621bd'], [1, '#ac36df']], SKY = [[0, '#5121b8'], [.42, '#ff437a'], [.76, '#ff9c3d'], [1, '#fff39a']];
const rr = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
const P = {};   // Path2D made once per string
const path = (x, d) => { const P2 = globalThis.Path2D; return P[d] || (P[d] = new P2(d)); };
const circ = (x, cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); };

// o (the moving splash, brand/splash.mjs): screen(x) draws the picture on its screen instead of the still road, glow(x) goes on last, under the same turn
export function drawHandheld(x, left, top, h, o) { const s = h / 120; x.save(); x.translate(left, top); x.scale(s, s); x.translate(50, 60); x.rotate(10 * Math.PI / 180); x.translate(-50, -60); handheld(x, o); x.restore(); }

/** the sunset road, in the handheld's own units (its screen is 59 x 42 at 22,16) */
export function drawRoad(x) {
  x.fillStyle = lin(x, 21, 15, 61, 44, 0, 0, 0, 1, SKY); x.fillRect(21, 15, 61, 44);
  circ(x, 51, 36, 13); x.fillStyle = '#fff573'; x.fill();
  x.lineWidth = 1.6; x.strokeStyle = '#ff8446'; x.stroke(path(x, 'M37 35h28m-28 4h28m-28 4h28'));
  for (const [d, c] of [...LAND, ['m49 58 2-11 2 11z', '#ffd052'], CLOUDS]) { x.fillStyle = c; x.fill(path(x, d)); }
}
export const LAND = [['m21 30 13 9 4-2 13 9 15-10 5 2 11-9v30H21z', '#891378'], ['m21 36 13 6 6-1 11 5 13-5 7 1 11-6v23H21z', '#25104e'], ['M22 55 50 45h3l28 10v5H22z', '#fa3688'], ['m23 59 27-14h3l27 14z', '#210d45']];
export const CLOUDS = ['m25 26 11-2-3 2h-8m38-4 14 2H66', '#ff96c4'];
export {lin, rr, path, circ, SKY};

/** the handheld in its own 100 x 120 units, upright (the caller turns and places it) */
export function handheld(x, o = {}) {
  x.lineJoin = 'miter'; x.lineCap = 'butt';
  rr(x, 10, 7, 78, 108, 12); x.fillStyle = '#4c117b'; x.fill(); x.lineWidth = 3.5; x.strokeStyle = lin(x, 10, 7, 78, 108, 0, 0, .9, .4, RIM); x.stroke();
  rr(x, 14, 5, 75, 106, 10); x.fillStyle = lin(x, 14, 5, 75, 106, .1, 0, .85, 1, SHELL); x.fill(); x.lineWidth = 3; x.strokeStyle = lin(x, 14, 5, 75, 106, 0, 0, .9, .4, RIM); x.stroke();
  x.globalAlpha = .7; x.lineCap = 'round'; x.lineWidth = 2.5; x.strokeStyle = '#fff3fa'; x.stroke(path(x, 'M16 92V21Q16 7 26 7H67')); x.globalAlpha = 1; x.lineCap = 'butt';
  rr(x, 18, 11, 67, 52, 6); x.fillStyle = '#130b32'; x.fill();
  x.save(); rr(x, 22, 16, 59, 42, 3); x.clip();
  (o.screen || drawRoad)(x);
  x.restore();
  const dpad = path(x, 'M27 65h9v7h7v9h-7v7h-9v-7h-7v-9h7z'); x.fillStyle = '#17112e'; x.fill(dpad); x.lineJoin = 'round'; x.lineWidth = 1.6; x.strokeStyle = '#ec9dff'; x.stroke(dpad);
  x.lineWidth = 2.4; x.strokeStyle = '#1d0b42';
  for (const [cx, cy, c] of [[71, 69, '#ffdc3e'], [80, 78, '#ff4054'], [62, 78, '#3db8ff'], [71, 87, '#acfa37']]) { circ(x, cx, cy, 5.3); x.fillStyle = c; x.fill(); x.stroke(); }
  for (const sx of [32, 71]) { x.save(); x.translate(sx, 99);
    circ(x, 0, 0, 9.5); x.fillStyle = '#210d45'; x.fill(); x.lineWidth = 1.6; x.strokeStyle = '#efa2ff'; x.stroke();
    circ(x, 0, -1, 6.7); x.fillStyle = '#393064'; x.fill(); x.lineWidth = 2.2; x.strokeStyle = '#110d28'; x.stroke();
    x.lineCap = 'round'; x.lineWidth = 1.8; x.strokeStyle = '#987fd1'; x.stroke(path(x, 'M-5 -2Q-3 -8 3 -6')); x.restore(); }
  x.lineCap = 'round'; x.lineWidth = 3.2; x.strokeStyle = '#290f48'; x.stroke(path(x, 'M45 88h4m5 0h4M47 98h9m-9 5h9'));
  if (o.glow) o.glow(x);
}

// the word: "r36sgames.com" written out (14 Dec: the .com is part of the mark), the site's face and lean; one word, three colours.
// WIDE: its width at 1 px of size, measured with whatever face is loaded
const PARTS = [['r36s', null], ['games', BRAND.gold], ['.com', BRAND.lav]];
export const wordWidth = (x, px) => { x.save(); x.font = '900 ' + Math.round(px) + 'px ' + WORD_FONT; let w = 0; for (const [t] of PARTS) w += x.measureText(t).width; x.restore(); return w; };
export function drawWord(x, left, midY, px, col = BRAND.text) {
  x.save(); x.font = '900 ' + Math.round(px) + 'px ' + WORD_FONT; x.textBaseline = 'middle'; x.textAlign = 'left';
  x.translate(left, midY); x.transform(1, 0, -Math.tan(8 * Math.PI / 180), 1, 0, 0); x.lineJoin = 'round'; x.lineWidth = Math.max(.5, px * .032);
  let w = 0; for (const [t, c] of PARTS) { x.fillStyle = x.strokeStyle = c || col; x.fillText(t, w, 0); x.strokeText(t, w, 0); w += x.measureText(t).width; } x.restore(); return w;
}

// the header: the handheld (h tall) then the word at 0.5 h, gap 0.22 h
export function drawLogo(x, left, midY, h, col) { drawHandheld(x, left, midY - h / 2, h); const g = h * 1.05; return g + drawWord(x, left + g, midY - h * .02, h * .5, col); }
// THE APP'S LOGO, at the head of the places in the desktop app, on the website and here (23 Dec 2026): the handheld, "R36 GAMES" and its line under it
export const LINE = 'Play. Make. Share.';
export function drawAppLogo(x, left, midY, h, room = 1e9, col = BRAND.text) { drawHandheld(x, left, midY - h / 2, h); const X = left + h * 1.02; let px = h * .46; x.save(); x.textBaseline = 'middle'; x.textAlign = 'left';
  const font = () => { x.font = '900 ' + px.toFixed(1) + 'px ' + WORD_FONT; }; font(); const w = x.measureText('R36 GAMES').width; if (w > room) { px *= room / w; font(); }
  x.save(); x.translate(X + px * .1, midY - h * .15); x.transform(1, 0, -Math.tan(8 * Math.PI / 180), 1, 0, 0); x.lineJoin = 'round'; x.lineWidth = Math.max(.5, px * .032); let at = 0; for (const [t, c] of [['R36 ', col], ['GAMES', BRAND.gold]]) { x.fillStyle = x.strokeStyle = c; x.fillText(t, at, 0); x.strokeText(t, at, 0); at += x.measureText(t).width; } x.restore();
  x.font = '400 ' + (h * .3).toFixed(1) + 'px ' + WORD_FONT; x.fillStyle = BRAND.muted; x.fillText(LINE, X, midY + h * .27, room); x.restore(); return X + at; }
export const logoWidth = (x, h) => h * 1.05 + wordWidth(x, h * .5);

// where the boot picture, the loader and the splash put the pair: handheld over word, centred on (cx, cy)
export function stackAt(cx, cy, h) { const px = h * .225, gap = h * .15, tot = h + gap + px, top = cy - tot / 2; return {left: cx - h * .83 / 2 - h * .02, top, px, wordY: top + h + gap + px / 2}; }
export function drawStack(x, cx, cy, h, o = {}) { const a = stackAt(cx, cy, h); drawHandheld(x, a.left, a.top, h, o); drawWord(x, cx - wordWidth(x, a.px) / 2 + a.px * .03, a.wordY, a.px); return a; }
