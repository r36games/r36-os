// THE KIT KEYBOARD ON A WEB PAGE (16 Dec 2026, one keyboard everywhere): the same grid, buttons and look as the console's
// (window.ultraKeyboard), for a game running in a browser where the console's keyboard is not there. Same call:
//   import {keyboard} from './kit/keyboard/page.mjs';  const v = await keyboard({title, value, max, mode});   // text, or null when cancelled
// On the console it hands over to window.ultraKeyboard. In a browser it draws the kit sheet on a canvas over the page and takes the arrow
// keys (move), Enter (press the key), Backspace (delete), Escape (cancel), typed letters (straight in) and taps or clicks on the keys.
import {createKeyboard, drawKeyboard, sheetHeight, legend, PAGES} from './index.mjs';

const WORDS = {'menu.kb.text': 'Text', 'menu.kb.space': 'Space', 'menu.kb.done': 'Done', 'menu.kb.type': 'Type', 'menu.kb.delete': 'Delete',
  'menu.kb.show': 'Show', 'menu.kb.hide': 'Hide', 'menu.kb.symbols': 'Symbols', 'menu.kb.letters': 'Letters', 'menu.kb.caps': 'Caps',
  'menu.kb.capsOff': 'Caps off', 'menu.kb.cancel': 'Cancel', 'menu.kb.change': 'Change', 'menu.kb.move': 'Move', 'menu.kb.grid': 'Grid',
  'menu.kb.scroll': 'Scroll letters', 'menu.kb.shift': 'Shift'};   // i18n-ok (the English words when the page has no translation helper)
const tr = id => (globalThis.ultraT ? globalThis.ultraT(id) : null) || WORDS[id] || id;

// the key under a point, from the same layout drawKeyboard paints (kept in step with it)
export function keyAt(k, W, H, u, px, py) {
  const m = 18 * u, ey = 40 * u, eh = 58 * u, L = legend(k, tr).filter(l => l.length), lh = Math.max(25, 31 * u), hy = H - L.length * lh - 8 * u;
  const ky = ey + eh + 10 * u, R = PAGES[k.page], gap = 6 * u, kh = (hy - ky - gap * (R.length - 1)) / R.length;
  for (let r = 0; r < R.length; r++) { const y0 = ky + r * (kh + gap); if (py < y0 || py > y0 + kh) continue;
    const keys = R[r], tot = keys.reduce((s, q) => s + q[2], 0), unit = (W - 2 * m - gap * (keys.length - 1)) / tot; let kx = m;
    for (let c = 0; c < keys.length; c++) { const kw = keys[c][2] * unit; if (px >= kx && px <= kx + kw) return {row: r, col: c}; kx += kw + gap; } }
  return null;
}

export function keyboard(o = {}) {
  if (typeof window !== 'undefined' && typeof window.ultraKeyboard === 'function') return window.ultraKeyboard(o);
  return new Promise(resolve => {
    const k = createKeyboard(o), cv = document.createElement('canvas'), x = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;margin:0 auto;z-index:2147483000;touch-action:none;max-width:900px;width:100%');
    let W = 0, H = 0, u = 1;
    const size = () => { const vw = Math.min(innerWidth, 900), vh = innerHeight; u = Math.min(vw, vh) / 720 * 1.15; W = vw; H = sheetHeight(vw, vh);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px'; x.setTransform(dpr, 0, 0, dpr, 0, 0); draw(); };
    const draw = () => drawKeyboard(x, k, {W, H, scale: u, t: tr, title: o.title});
    const finish = v => { removeEventListener('keydown', onKey, true); removeEventListener('resize', size); cv.remove(); resolve(v); };
    const after = () => { if (k.result !== undefined) finish(k.result); else draw(); };
    const typeChar = ch => { if (k.typed.length >= k.max) return; k.typed = k.typed.slice(0, k.cur) + ch + k.typed.slice(k.cur); k.cur += ch.length; };
    const onKey = e => { const K = e.key; e.preventDefault(); e.stopPropagation();
      if (K === 'ArrowLeft') k.move('L'); else if (K === 'ArrowRight') k.move('R'); else if (K === 'ArrowUp') k.move('U'); else if (K === 'ArrowDown') k.move('D');
      else if (K === 'Enter') k.press(); else if (K === 'Backspace') k.back(e.repeat); else if (K === 'Escape') k.result = null;
      else if (K.length === 1 && !e.ctrlKey && !e.metaKey) typeChar(K);
      after(); };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); const b = cv.getBoundingClientRect(), hit = keyAt(k, W, H, u, (e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height);
      if (hit) { k.scroll = false; k.row = hit.row; k.col = hit.col; k.press(); } after(); });
    document.body.appendChild(cv); addEventListener('keydown', onKey, true); addEventListener('resize', size); size();
  });
}
