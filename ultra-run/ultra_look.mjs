// Checked-against: kit/shell/one-look.mjs (createLook), ultra_settings.mjs and ultra_system.mjs (layers over a held game: no animation frames come
// then, so what they draw is drawn at once), ultra-run.mjs (host.screen, host.document, host.G). 23 Dec 2026.
// The shared R36 screens for the runtime's own pages: Settings over the menu or a game, and the card over a held game.
import {performance, setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {createLook, LOOK} from './kit/shell/one-look.mjs';
import {ownLayer} from './ultra_over.mjs';
export {LOOK};
export function hostLook(host, o = {}) {
  const {G, document, screen} = host;
  let last = 0; const win = {ULTRA: true, get innerWidth() { return screen.w; }, get innerHeight() { return screen.h; }, Image: G.Image, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: f => { const n = performance.now(), d = Math.max(0, last + 33 - n); last = n + d; const h = setTimeout(() => f(last), d); if (h.unref) h.unref(); return h; },   /* (the first at once, then 30 a second) */ cancelAnimationFrame: id => clearTimeout(id), setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (t.unref) t.unref(); return t; }, clearTimeout: id => clearTimeout(id), performance};
  // (its canvases are the console's own: they lie over all of a game's, and stay when a game empties its page: ultra_over.mjs)
  const doc = {createElement: n => n === 'canvas' ? ownLayer(document.createElement(n), true) : document.createElement(n), get body() { return document.body; }, get documentElement() { return document.documentElement; }, get fonts() { return document.fonts; }};
  return createLook({doc, win, keys: false, handheld: true, ...o});
}
