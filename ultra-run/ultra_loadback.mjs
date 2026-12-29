// Checked-against: ultra-run.mjs (sendKey, stillLoading, quit, layers: data-ultra-layer), ultra_progress.mjs (note), kit/shell/ultra-load.mjs (the card a shell game shows), pack/launcher.mjs (code 0 is a game that was left). 25 Dec 2026.
// B WHILE A GAME LOADS. Before, B went into a game that was not listening yet and nothing was seen.
// One press shows a line on the loading screen for 3 seconds; B again within them stops the loading and goes back to the menu, as SELECT + START always did: the program ends, so nothing half started is left. It is over the game's own
// loading card, so every game has it, also those packed long ago.
import {ownLayer} from './ultra_over.mjs';
import {performance, setTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
export const SHOWN = 3000;
/** the presses: t in ms, show(on) the line, leave() the way back */
export function loadBack({show, leave}) { let until = 0, gone = false;
  return {press(t) { if (gone) return; if (t < until) { gone = true; show(false); return leave(); } until = t + SHOWN; show(true); }, /** looked at now and then, and when the game is there */ tick(t, loading) { if (until && (t >= until || !loading)) { until = 0; show(false); } }, get on() { return until > 0; }}; }
/** the line itself, on a small canvas: words on a dark plate, the kit's colours and its smallest readable size */
export function drawLine(c, text, W, H) { const u = Math.min(W, H) / 720, px = Math.max(19, Math.round(22 * u)), x = c.getContext('2d'), font = `700 ${px}px Space, "DejaVu Sans", sans-serif`; x.font = font; const w = Math.min(W - 24, Math.ceil(x.measureText(text).width) + px * 2), h = Math.round(px * 2.1); c.width = w; c.height = h; x.font = font;
  const r = 10; x.beginPath(); x.moveTo(r, 1); x.arcTo(w - 1, 1, w - 1, h - 1, r); x.arcTo(w - 1, h - 1, 1, h - 1, r); x.arcTo(1, h - 1, 1, 1, r); x.arcTo(1, 1, w - 1, 1, r); x.closePath(); x.fillStyle = 'rgba(28,18,54,.96)'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#ffce41'; x.stroke(); x.fillStyle = '#faf8ff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + px * .05, w - px); return {w, h, x: Math.round((W - w) / 2), y: Math.round(H - h - 20 * u)}; }
/** in front of every key while a game loads: true, this one goes no further. o: {loading(), text(), leave(), card() the runtime's own loading card or null, pad, log} */
export function mountLoadBack(host, o) { const {document, screen: S} = host; let cv = null, T = null;
  const show = on => { const card = o.card(); if (card && card.note) { card.note(on ? c => drawLine(c, o.text(), S.w, S.h) : null); } else if (on) { if (!cv) { cv = ownLayer(document.createElement('canvas'), true); cv.id = 'ultra-loadback'; cv.setAttribute('data-ultra-layer', 'loadback'); cv.setAttribute('data-ultra-top', '3'); } const b = drawLine(cv, o.text(), S.w, S.h); cv.setAttribute('style', `position:fixed;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;pointer-events:none;z-index:60;`); cv.hidden = false; cv.__dirty = true; if (!cv.parentNode) document.body.appendChild(cv); }
    else if (cv) { cv.hidden = true; if (cv.parentNode) cv.parentNode.removeChild(cv); } if (on) o.log('loading: B, press it again to go back'); };   // i18n-ok
  const K = loadBack({show, leave: () => { clearInterval(T); o.log('loading: left with B'); o.leave(); }}), CODES = [0x130, 0x137, 0x138, 0x139];   // i18n-ok
  T = setInterval(() => { K.tick(performance.now(), o.loading()); if (!o.loading() && !K.on) clearInterval(T); }, 150); T.unref();
  // (B, R1, L2 and R2 all come as a space: which one it was the pad says within 60 ms)
  return (down, key, repeat) => { if (key !== ' ' || !o.loading()) return false; if (down && !repeat) { const t = performance.now(); setTimeout(() => { const p = o.pad(), c = p && p.live && p.live() ? p.recent(CODES, 250) : 0; if (o.loading() && (!c || c === 0x130)) K.press(t); }, 60); } return true; }; }
