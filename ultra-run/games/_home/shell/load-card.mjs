// Checked-against: kit/shell/ultra-load.mjs (a game built on the shell) and ultra_progress.mjs (every other game) both draw this; paint.mjs
// nameOn (the same name in the same place on the picture the menu leaves), brand/logo.mjs, loading-news.mjs (the news line and its code). 14 Dec 2026.
// brand/splash.mjs and connect.mjs (17 Dec: the shell games' card, drawShellCard, has the connecting picture's look).
// THE LOADING CARD, one for every game: the game's own art and name (the very picture its cover grew into), under it a real bar and a tip,
// above it, quietly, r36sgames.com and one line of news. Design units are 720 wide; no text under the readable floor.
import {drawLogo} from './brand/logo.mjs';
import {drawQr} from './loading-news.mjs';
import {backdrop, drawRolling, REST, drawPillRow, pillsAt} from './brand/splash.mjs';
export const BRAND = {ink: '#0b0b18', card: '#151527', text: '#faf8ff', muted: '#c3c1d7', gold: '#ffce41', line: '#31314a', font: 'Space, "DejaVu Sans", Verdana, sans-serif'};
export const floorPx = (W, H) => W <= 640 && H <= 480 ? 19 : Math.max(21, Math.round(21 * Math.min(W, H) / 720));   // (ultra-shell.mjs minTextPx)
const rr = (x, X, Y, w, h, r) => { r = Math.min(r, w / 2, h / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
function wrap(x, t, maxW) { const out = []; let line = ''; for (const w of String(t).split(' ')) { const tt = line ? line + ' ' + w : w; if (x.measureText(tt).width > maxW && line) { out.push(line); line = w; } else line = tt; } if (line) out.push(line); return out; }
/** what does not change while it loads: pic (a canvas of the screen's size, or null: the same card in the game's colour), title, color, tip, news */
export function drawStill(x, W, H, {pic = null, title = '', color = BRAND.gold, tip = '', news = null, text = 1} = {}) {
  const k = W / 720, u = Math.min(W, H) / 720, fl = floorPx(W, H), L0 = 33 * k, px = n => Math.max(fl, Math.round(n * u * text)), by = H - 72 * k, bh = Math.max(6, Math.round(8 * u)), bw = W - 2 * L0, a0 = x.globalAlpha;
  if (pic) x.drawImage(pic, 0, 0, W, H); else { x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H); const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, color); g.addColorStop(1, BRAND.ink); x.globalAlpha = a0 * .5; x.fillStyle = g; x.fillRect(0, 0, W, H); x.globalAlpha = a0;
    x.save(); x.scale(k, k); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; const t = String(title).toUpperCase(); let z = 60; const set = () => { x.font = `900 ${z}px ${BRAND.font}`; }; set(); while (z > 20 && x.measureText(t).width > W / k - 68) { z -= 2; set(); } x.fillStyle = BRAND.text; x.fillText(t, 33, H / k - 96); x.restore(); }
  x.textAlign = 'left'; x.textBaseline = 'middle';
  // the tip: one line under the bar when it fits; a longer one on two lines above the bar, never cut short (16 Dec), on a soft shade so it reads over any picture
  if (tip) { let z = px(20), t = String(tip); const set = () => { x.font = `500 ${z}px ${BRAND.font}`; }; set(); while (z > fl && x.measureText(t).width > bw) { z--; set(); }
    const sh2 = x.createLinearGradient(0, H - 190 * k, 0, H); sh2.addColorStop(0, 'rgba(11,11,24,0)'); sh2.addColorStop(1, 'rgba(11,11,24,.82)'); x.fillStyle = sh2; x.fillRect(0, H - 190 * k, W, 190 * k); x.fillStyle = BRAND.muted;
    if (x.measureText(t).width <= bw) x.fillText(t, L0, by + bh + 30 * k); else { const L = wrap(x, t, bw).slice(0, 2), lh = z * 1.3; L.forEach((l, i) => x.fillText(l, L0, by - 18 * k - (L.length - 1 - i) * lh)); } }
  const top = 34 * k, qs = news && news.qr ? Math.max(84, Math.round(104 * u)) : 0, sh = qs ? qs + 60 * k : 120 * k, shade = x.createLinearGradient(0, 0, 0, sh); shade.addColorStop(0, 'rgba(11,11,24,.85)'); shade.addColorStop(1, 'rgba(11,11,24,0)'); x.fillStyle = shade; x.fillRect(0, 0, W, sh);
  drawLogo(x, L0, top, Math.max(fl * 1.8, 40 * u));
  if (news) { if (qs) drawQr(x, news.qr, W - 24 * k - qs, 20 * k, qs); const tw = W - L0 - (qs ? qs + 44 * k : 24 * k), z = px(19); x.textAlign = 'left'; x.textBaseline = 'middle'; x.font = `700 ${z}px ${BRAND.font}`; x.fillStyle = BRAND.text; wrap(x, news.text, tw).slice(0, 2).forEach((l, i) => x.fillText(l, L0, top + 44 * k + i * z * 1.25)); }
}
/** where the bar is, in pixels (the picture card: ultra_progress.mjs) */
export const barAt = (W, H) => { const k = W / 720, h = Math.max(6, Math.round(8 * Math.min(W, H) / 720)); return {x: Math.round(33 * k), y: Math.round(H - 72 * k), w: Math.round(W - 66 * k), h}; };
export function drawBar(x, W, H, shown, b = barAt(W, H)) {   // (the pills, 18 Dec 2026: the one loader, brand/splash.mjs drawPillRow, the splash's size, centred on the bar's place)
  const P = pillsAt(W, H); drawPillRow(x, Math.round(b.x + (b.w - P.tot) / 2), Math.round(b.y + b.h / 2 - P.bh / 2), P.bw, P.bh, P.gap, 5 * Math.max(0, Math.min(1, shown))); }

// THE SHELL GAMES' CARD (17 Dec 2026, one look with connect.mjs): the boot splash's dark ink and purple light, the logo with its road
// rolling while the game loads, the game's name, the bar with its percent, the tip under it, one news line at the top.
const look = (W, H) => { const k = W / 720, u = Math.min(W, H) / 720, fl = floorPx(W, H), mw = W - 2 * Math.round(32 * k), big = Math.max(fl, Math.round(34 * u)), small = Math.max(fl, Math.round(22 * u)),
  ty = Math.round(H * .64), bw = Math.min(mw, Math.round(520 * k)), bh = Math.max(8, Math.round(12 * u)); return {k, u, fl, mw, big, small, ty, bar: {x: Math.round(W / 2 - bw / 2), y: Math.round(ty + big * 1.05), w: bw, h: bh}}; };
export const cardBarAt = (W, H) => look(W, H).bar;
function fit(x, t, maxW, z, fl, weight) { const set = () => { x.font = `${weight} ${z}px ${BRAND.font}`; }; set(); while (z > fl && x.measureText(t).width > maxW) { z--; set(); } return z; }
export function drawShellCard(x, W, H, {title = '', tip = '', news = null, text = 1, shown = 0, sec = 0, stage = ''} = {}) {
  const L = look(W, H), cx = W / 2, b = L.bar, px = n => Math.max(L.fl, Math.round(n * L.u * text));
  x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H); backdrop(x, W, H, 1);
  const h = Math.round(REST(W, H).h * .62); drawRolling(x, cx - h * .42, H * .34 - h / 2, h, sec);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (title) { fit(x, String(title), L.mw, px(34), L.fl, 800); x.fillStyle = BRAND.text; x.fillText(String(title), cx, L.ty, L.mw); }
  drawBar(x, W, H, shown, b);
  const pz = px(22); x.font = `700 ${pz}px ${BRAND.font}`; x.fillStyle = BRAND.muted; x.fillText(Math.floor(Math.max(0, Math.min(1, shown)) * 100) + '%' + (stage ? ' · ' + stage : ''), cx, b.y + b.h + pz * .95, L.mw);   // (17 Dec: the stage's words beside the percent, same line, same type)
  if (tip) { const z = px(20); x.font = `500 ${z}px ${BRAND.font}`; x.fillStyle = BRAND.muted; wrap(x, String(tip), L.mw).slice(0, 2).forEach((l, i) => x.fillText(l, cx, b.y + b.h + pz * 2.6 + i * z * 1.3, L.mw)); }
  if (news && news.text) { const z = px(19); x.font = `700 ${z}px ${BRAND.font}`; x.fillStyle = BRAND.text; x.fillText(wrap(x, news.text, L.mw)[0], cx, Math.round(30 * L.k) + z / 2, L.mw); }
}
/** a picture (pic) gives the picture card; none gives the shell games' card */
export function drawCard(x, W, H, o) { if (o.pic) { drawStill(x, W, H, o); drawBar(x, W, H, o.shown || 0); } else drawShellCard(x, W, H, o); }
