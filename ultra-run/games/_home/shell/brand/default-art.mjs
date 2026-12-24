// Checked-against: splash.mjs (PILLS, the five pill colours of the loader), logo.mjs (BRAND, WORD_FONT, drawHandheld), kit/ui/index.mjs THEME
// (the tokens), games/_home/paint.mjs (hero and tile pictures). 18 Dec 2026: "we should have a branded default if there's no media for
// the background". THE BRANDED DEFAULT: the one picture for anywhere a game or a page has no media of its own (the console's home, tiles,
// the Store, Movies, Music and Photos, and the desktop app and the site, which import this same file). A dark base from the tokens, the five
// loader pills as a soft glow, a faint handheld mark, and, for a game, its title set in the brand's type so a tile never looks blank.
// Any 2D canvas context (browser, OffscreenCanvas or @napi-rs/canvas); w and h in the context's own units; draws in a few ms.
import {PILLS} from './splash.mjs';
import {BRAND, WORD_FONT, drawHandheld} from './logo.mjs';

const round = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };

/** Draw the branded default into (0, 0, w, h). opts.title: a game's name, set bottom left; opts.mark: the faint handheld (default on);
 *  opts.dim: 0..1 darkening for a page background under other words. */
export function drawBrandDefault(x, w, h, {title = '', mark = true, dim = 0} = {}) {
  const m = Math.min(w, h), g = x.createLinearGradient(0, 0, w * .35, h); g.addColorStop(0, '#120f26'); g.addColorStop(.55, BRAND.ink); g.addColorStop(1, '#07070f');
  x.save(); x.fillStyle = g; x.fillRect(0, 0, w, h);
  // the five pills, large and soft, leaning up to the right from the top right corner: the loader's colours as light, never as a bar
  const bw = m * .62, bh = m * .13, gap = m * .055, ox = w - m * .58, oy = -m * .02;
  x.save(); x.translate(ox, oy); x.rotate(-.42);
  PILLS.forEach((c, i) => { x.save(); x.globalAlpha = .2; x.shadowColor = c; x.shadowBlur = m * .09; x.fillStyle = c; round(x, -i * m * .06, i * (bh + gap), bw, bh, bh / 2); x.fill(); x.restore(); });
  x.restore();
  // a soft fall-off so the lower left, where words go, stays dark
  const f = x.createRadialGradient(w * .05, h * 1.02, 0, w * .05, h * 1.02, Math.max(w, h) * .95); f.addColorStop(0, 'rgba(7,7,15,.92)'); f.addColorStop(1, 'rgba(7,7,15,0)'); x.fillStyle = f; x.fillRect(0, 0, w, h);
  if (mark && typeof Path2D === 'function') { const mh = m * .34; x.globalAlpha = .07; drawHandheld(x, w - mh * 1.02, h - mh * 1.08, mh); x.globalAlpha = 1; }
  if (dim > 0) { x.fillStyle = 'rgba(7,7,15,' + dim + ')'; x.fillRect(0, 0, w, h); }
  if (title) {
    const t = String(title).toUpperCase(), pad = m * .09, max = w - pad * 2, words = t.split(/\s+/); let z = Math.round(m * .2);
    const set = () => { x.font = '900 ' + z + 'px ' + WORD_FONT; };
    const lines = () => { const out = []; let l = ''; for (const q of words) { if (l && x.measureText(l + ' ' + q).width > max) { out.push(l); l = q; } else l = l ? l + ' ' + q : q; } if (l) out.push(l); return out; };
    set(); let L = lines(); while (z > 10 && (L.length > 3 || L.some(l => x.measureText(l).width > max))) { z -= 1; set(); L = lines(); }
    const lh = z * 1.04, y0 = h - pad - (L.length - 1) * lh;
    // the five pills small, over the title: the brand's sign that this is ours, not a missing picture
    const pw = z * .62, ph = Math.max(2, z * .16), pg = z * .16; PILLS.forEach((c, i) => { x.fillStyle = c; round(x, pad + i * (pw + pg), y0 - z * 1.08 - ph, pw, ph, ph / 2); x.fill(); });
    x.fillStyle = BRAND.text; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; L.forEach((l, i) => x.fillText(l, pad, y0 + i * lh));
  }
  x.restore();
}
