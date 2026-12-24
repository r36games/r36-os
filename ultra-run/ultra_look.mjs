// Checked-against: kit/shell/one-look.mjs (createLook), ultra_settings.mjs and ultra_system.mjs (layers over a held game: no animation frames come
// then, so what they draw is drawn at once), ultra-run.mjs (host.screen, host.document, host.G). 23 Dec 2026.
// The shared R36 screens for the runtime's own pages: Settings over the menu or a game, and the card over a held game.
import {createLook, LOOK} from './kit/shell/one-look.mjs';
export {LOOK};
export function hostLook(host, o = {}) {
  const {G, document, screen} = host;
  const win = {ULTRA: true, get innerWidth() { return screen.w; }, get innerHeight() { return screen.h; }, Image: G.Image, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: f => setTimeout(f, 0), cancelAnimationFrame: id => clearTimeout(id), setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (t.unref) t.unref(); return t; }, clearTimeout: id => clearTimeout(id), performance};
  return createLook({doc: document, win, keys: false, handheld: true, ...o});
}
