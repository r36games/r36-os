// Checked-against: ultra-run.mjs (scanLayers, layersNow, layersChanged), ultra_look.mjs, ultra_system.mjs, ultra_settings.mjs, ultra_menu.mjs, ultra_play.mjs, ultra_trust.mjs, ultra_pointer.mjs, settings/demo.mjs. 26 Dec 2026.
// THE CONSOLE'S OWN CARDS LIE OVER EVERYTHING A GAME DRAWS (Wormhole Dash, 26 Dec 2026: START held on its end page opened the Home card BEHIND that page, for both had order 1 and the game's came later).
// A canvas the runtime makes for itself is put down here as it is made. Over a game such a one lies above all of the game's, whatever order the game writes on its own (data-ultra-top); among themselves they keep their order:
// 1 cards and Settings, 2 keyboard and messages, 3 power and sleep. stays: it is on the screen when it is not hidden, also when the game has emptied or hidden its page: nothing a game does to its page may take the way out away.
// The mark is this list and not something written on the canvas, so a game cannot write it by habit. (No wall against one that means harm: ultra-run.mjs, SYSTEM LAYERS.)
const own = new WeakSet(), staying = new Set();
export const ownLayer = (c, stays = false) => { own.add(c); if (stays) staying.add(c); return c; };
export const isOwn = c => own.has(c);
export const stayingLayers = () => staying;
/** where a layer lies: a game's own below 100, the runtime's from 100 up; in the menu, Settings and the Store, which are the runtime's pages themselves, as written */
export const placeOf = (c, isGame) => { const v = c.hasAttribute('data-ultra-top') ? +c.getAttribute('data-ultra-top') || 1 : 0; return !isGame ? v : own.has(c) ? 100 + v : Math.min(v, 99); };
/** is it to be seen */
export const seenLayer = c => staying.has(c) ? !c.hidden && !(c.style && c.style.display === 'none') : c.offsetParent !== null && c.isConnected;
