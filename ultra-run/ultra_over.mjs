// Checked-against: ultra-run.mjs (scanLayers, layersNow, layersChanged), ultra_look.mjs, ultra_system.mjs, ultra_settings.mjs, ultra_menu.mjs, ultra_play.mjs, ultra_trust.mjs, ultra_pointer.mjs, settings/demo.mjs. 26 Dec 2026.
// THE CONSOLE'S OWN CARDS LIE OVER EVERYTHING A GAME DRAWS (Wormhole Dash, 26 Dec 2026: START held on its end page opened the Home card BEHIND that page, for both had order 1 and the game's came later).
// A canvas the runtime makes for itself is put down here as it is made. Over a game such a one lies above all of the game's, whatever order the game writes on its own (data-ultra-top); among themselves they keep their order:
// 1 cards and Settings, 2 keyboard and messages, 3 the ring of a held button, 60 a question that comes by itself, 70 power and sleep. stays: it is on the screen when it is not hidden, also when the game has emptied or hidden its page: nothing a game does to its page may take the way out away.
// The mark is this list and not something written on the canvas, so a game cannot write it by habit. (No wall against one that means harm: ultra-run.mjs, SYSTEM LAYERS.)
const own = new WeakSet(), staying = new Set();
export const ownLayer = (c, stays = false) => { own.add(c); if (stays) staying.add(c); return c; };
export const isOwn = c => own.has(c);
export const stayingLayers = () => staying;
// (29 Dec 2026, on a television: "Did you enjoy BLACKLINE?" lay UNDER the menu's highlighted tile. In the menu the orders were taken as written; the page and the card both had 1, and the tile is a small layer of its own at 1.1.
// The menu is a page like any other: what the console lays over it lies over all of it. One thing of the menu's goes over the console's own cards, its dark veil when nobody is there: it says 150)
/** where a layer lies: the runtime's own from 100 up, over everything the page under it draws; a game's own never above 99; the menu's, Settings' and the Store's own as written */
export const placeOf = (c, isGame) => { const v = c.hasAttribute('data-ultra-top') ? +c.getAttribute('data-ultra-top') || 1 : 0; return own.has(c) ? 100 + v : isGame ? Math.min(v, 99) : v; };
/** is it to be seen */
export const seenLayer = c => staying.has(c) ? !c.hidden && !(c.style && c.style.display === 'none') : c.offsetParent !== null && c.isConnected;
