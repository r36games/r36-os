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
const roadAtRest = (W, H) => { const h = Math.round(REST(W, H).h * .62); return {h, left: W / 2 - h * .42, top: H * .34 - h / 2}; };
const px0 = (L, text) => n => Math.max(L.fl, Math.round(n * L.u * text));
const back = (x, W, H) => { x.fillStyle = BRAND.ink; x.fillRect(0, 0, W, H); backdrop(x, W, H, 1); };
const road = (x, W, H, sec) => { const R = roadAtRest(W, H); drawRolling(x, R.left, R.top, R.h, sec); };
const words = (x, W, H, {title, tip, news, text}) => { const L = look(W, H), cx = W / 2, b = L.bar, px = px0(L, text), pz = px(22); x.textAlign = 'center'; x.textBaseline = 'middle';
  if (title) { fit(x, String(title), L.mw, px(34), L.fl, 800); x.fillStyle = BRAND.text; x.fillText(String(title), cx, L.ty, L.mw); }
  if (tip) { const z = px(20); x.font = `500 ${z}px ${BRAND.font}`; x.fillStyle = BRAND.muted; wrap(x, String(tip), L.mw).slice(0, 2).forEach((l, i) => x.fillText(l, cx, b.y + b.h + pz * 2.6 + i * z * 1.3, L.mw)); }
  if (news && news.text) { const z = px(19); x.font = `700 ${z}px ${BRAND.font}`; x.fillStyle = BRAND.text; wrap(x, news.text, L.mw).slice(0, 2).forEach((l, i) => x.fillText(l, cx, Math.round(30 * L.k) + z / 2 + i * z * 1.25, L.mw)); } };   // (a line too long for a phone, or for the largest text, goes on under itself: it was cut after its first line)
const bars = (x, W, H, {shown, stage, text}) => { const L = look(W, H), b = L.bar, pz = px0(L, text)(22); x.textAlign = 'center'; x.textBaseline = 'middle'; drawBar(x, W, H, shown, b);
  x.font = `700 ${pz}px ${BRAND.font}`; x.fillStyle = BRAND.muted; x.fillText(Math.floor(Math.max(0, Math.min(1, shown)) * 100) + '%' + (stage ? ' · ' + stage : ''), W / 2, b.y + b.h + pz * .95, L.mw); };   // (17 Dec: the stage's words beside the percent, same line, same type)
export function drawShellCard(x, W, H, {title = '', tip = '', news = null, text = 1, shown = 0, sec = 0, stage = ''} = {}) { back(x, W, H); road(x, W, H, sec); words(x, W, H, {title, tip, news, text}); bars(x, W, H, {shown, stage, text}); }
// THE SAME CARD IN THREE LAYERS, for the console (20 Dec 2026): a layer that changed is read out and sent whole, and the road rolls all through a load, so the whole card went over 6 times a second: about 2 s of BLACKLINE's 21 s on the
// R36 Ultra. Now the card is painted once; the road on the handheld's screen and the pills with their percent are small layers over it, each on an exact copy of what is under it. The boxes begin at multiples of 8: a gradient's fine
// grain is laid from the canvas's corner and must fall as it did. load-layers.test.mjs holds them to the whole card, value for value.
const box = (x0, y0, x1, y1, W, H) => { const x = Math.max(0, Math.floor(x0)) & ~7, y = Math.max(0, Math.floor(y0)) & ~7; return {x, y, w: Math.min(W, Math.ceil(x1)) - x, h: Math.min(H, Math.ceil(y1)) - y}; };
const screenBox = (R, W, H) => { const s = R.h / 120, c = Math.cos(Math.PI / 18), n = Math.sin(Math.PI / 18), P = [[22, 16], [81, 16], [81, 58], [22, 58]].map(([X, Y]) => [R.left + s * (50 + (X - 50) * c - (Y - 60) * n), R.top + s * (60 + (X - 50) * n + (Y - 60) * c)]), a = P.map(p => p[0]), b = P.map(p => p[1]); return box(Math.min(...a) - 2, Math.min(...b) - 2, Math.max(...a) + 2, Math.max(...b) + 2, W, H); };
export const roadBox = (W, H) => screenBox(roadAtRest(W, H), W, H);
export function barsBox(W, H, text = 1) { const L = look(W, H), b = L.bar, pz = px0(L, text)(22); return box((W - L.mw) / 2 - 2, b.y - 14, (W + L.mw) / 2 + 2, b.y + b.h + pz * 1.7, W, H); }
const cut = (from, to, b) => { to.width = b.w; to.height = b.h; to.getContext('2d').drawImage(from, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); };
/** the card without what moves, on cv; under = {road, bars, desk}: what is under those layers, and a desk of the card's size to paint the road on */
export function drawShellStill(cv, W, H, under, {title = '', tip = '', news = null, text = 1} = {}) { const x = cv.getContext('2d'); under.desk.width = W; under.desk.height = H; if (under.at !== W + 'x' + H) { under.at = W + 'x' + H; under.kept = []; } back(x, W, H); cut(cv, under.road, roadBox(W, H)); road(x, W, H, 0); words(x, W, H, {title, tip, news, text}); cut(cv, under.bars, barsBox(W, H, text)); }
// (what moves is painted in its own place on the desk and cut out of there: the canvas smooths the edges of a turned handheld and of a pill otherwise on a canvas of another size, up to 35 of 255)
const cutOut = (q, under, W, H, b, beneath, f) => { const d = under.desk.getContext('2d'); d.drawImage(beneath, b.x, b.y); f(d); q.clearRect(0, 0, b.w, b.h); q.drawImage(under.desk, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); };
export function drawRoadLayer(q, under, W, H, sec) { cutOut(q, under, W, H, roadBox(W, H), under.road, d => road(d, W, H, sec)); }
// EACH ROAD PICTURE IS PAINTED ONCE (24 Dec 2026): the road rolled in 5.6 of the 32.8 s a large game takes to start on the R36 Ultra, about 30 ms a picture, because reading a picture off the desk paints the desk's whole record again. The road at
// speed repeats exactly every 1.25 s (two marks), so it goes in steps of an eighth of that, about the pace it was drawn at: the first half second (the road getting under way) and those eight are painted, the eight are kept as plain dots and
// put back, a fiftieth of a millisecond. Kept: eight boxes of 129x102, a fifth of a screen picture. letGo() gives them and the desk back when the card is gone. load-card-kept.test.mjs holds what is on the screen to the whole card.
export const ROAD_KEPT = 8, ROAD_STEP = 1.25 / ROAD_KEPT, roadStep = sec => Math.floor(sec / ROAD_STEP + 1e-6);
export function showRoadLayer(q, under, W, H, step) { const sec = step * ROAD_STEP, i = step % ROAD_KEPT, b = roadBox(W, H); if (sec < .5) return drawRoadLayer(q, under, W, H, sec);
  if (under.kept[i]) return q.putImageData(under.kept[i], 0, 0); drawRoadLayer(q, under, W, H, (i + ROAD_KEPT) * ROAD_STEP); under.kept[i] = q.getImageData(0, 0, b.w, b.h); }
export function letGo(under) { under.kept = []; under.at = ''; for (const c of [under.desk, under.road, under.bars]) c.width = c.height = 1; }
// THE SAME FOR A WHOLE SCREEN with the logo's road rolling in it (connect.mjs, the updating screen in ultra_system.mjs): the light and the logo are painted once for each road picture, not for every picture shown.
// R: where the logo is ({left, top, h}); paint(sec): the whole of what is kept, the road included, on x; keep: an empty object of the caller's, thrown away with the screen; key: whatever paint shows that can change.
// over: the box {x, y, w, h} the caller paints words on after this; it is put back clean each time. Nothing else on x may be painted on between two pictures (or empty keep.at, and it is all painted anew).
// The first pictures of the road (it gets under way) are kept as well as the eight that repeat: twelve small boxes, and the box under the words. The step shown is given back. rolling-screens.test.mjs holds it to the screens as they were.
const ROAD_FIRST = Math.ceil(.5 / ROAD_STEP);
export function paintRolling(x, keep, W, H, R, sec, paint, key = '', over = null) { const step = roadStep(sec), i = step < ROAD_FIRST ? step : ROAD_FIRST + step % ROAD_KEPT, at = [W, H, R.left, R.top, R.h, key].join(); if (keep.at !== at) { keep.at = at; keep.whole = null; keep.road = []; }
  const b = keep.box = screenBox(R, W, H); if (keep.whole && keep.road[i]) { if (over) x.putImageData(keep.words, over.x, over.y); x.putImageData(keep.road[i], b.x, b.y); return step; }
  paint((step < ROAD_FIRST ? step : step % ROAD_KEPT + ROAD_KEPT) * ROAD_STEP); if (!keep.whole) { keep.whole = true; if (over) keep.words = x.getImageData(over.x, over.y, over.w, over.h); } keep.road[i] = x.getImageData(b.x, b.y, b.w, b.h); return step; }
export function drawBarsLayer(q, under, W, H, {shown = 0, stage = '', text = 1} = {}) { cutOut(q, under, W, H, barsBox(W, H, text), under.bars, d => bars(d, W, H, {shown, stage, text})); }
/** a picture (pic) gives the picture card; none gives the shell games' card */
export function drawCard(x, W, H, o) { if (o.pic) { drawStill(x, W, H, o); drawBar(x, W, H, o.shown || 0); } else drawShellCard(x, W, H, o); }
