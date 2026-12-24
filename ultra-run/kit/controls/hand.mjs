// Checked-against: kit/controls/index.mjs (source), kit/shell/ultra-shell.mjs (createInput family, drawPrompts), the site's shared-game page (its buttons stand OUTSIDE the game and reach it as made-up
// keys) and its own player (window.__R36: the buttons arrive as a pad called 'R36 Games pad'). 20 Dec 2026. A live phone page showed W A S D, Enter and Esc, with the buttons over the list.
// WHAT THE PERSON IS REALLY USING: 'touch', 'pad' or 'keys', the same answer for the controls picture and for every menu, changing as they change. A key press that a program made up (isTrusted false) is not
// somebody at a keyboard: on a phone it is the page's own button.
//   hand()             now. On the console always 'pad'
//   handIs('touch')    said by whoever knows: a finger on the glass, a pad's button, a real key
//   padSpots(W, H)     the on-screen buttons in this window's own points, [{b: 'A', x, y, w, h}], or null when there are none. The page tells them with a message to the game's window:
//                      postMessage({r36pad: {w, h, spots: [{b: 'A', x, y, w, h}, ...]}}, '*') : w and h are the size of the game's box as the page measured it. An empty list: they are hidden.
//                      Before the page says anything, on touch, the usual places are taken for granted (D-pad low left, A and B low right, START top right)
//   clear(W, H, spots) the largest box that no button stands on, where words may go: {x, y, w, h}
const win = typeof window === 'undefined' ? null : window, onPad = () => !!(win && win.ULTRA), S = globalThis.__r36hand || (globalThis.__r36hand = {now: '', spots: undefined, box: null, on: false, n: 0});
const coarse = () => { try { return !!(win && win.matchMedia && win.matchMedia('(pointer: coarse)').matches); } catch (e) { return false; } };
function listen() { if (S.on || !win || !win.addEventListener || onPad()) return; S.on = true; S.now = coarse() ? 'touch' : 'keys';
  win.addEventListener('keydown', e => { if (e.__r36 || e.isTrusted === false) { if (S.spots && S.spots.length || coarse()) handIs('touch'); return; } if (!/^(Audio|Media|Volume|Meta|Alt|F\d)/.test(e.key || '')) handIs('keys'); }, true);
  win.addEventListener('touchstart', () => handIs('touch'), {passive: true, capture: true}); win.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') handIs('touch'); }, true);
  win.addEventListener('message', e => { const p = e.data && e.data.r36pad; if (!p || !Array.isArray(p.spots)) return; S.spots = p.spots.slice(0, 20).filter(q => q && [q.x, q.y, q.w, q.h].every(Number.isFinite) && q.w > 0 && q.h > 0).map(q => ({b: String(q.b || ''), x: q.x, y: q.y, w: q.w, h: q.h})); S.box = p.w > 0 && p.h > 0 ? [p.w, p.h] : null; S.n++; }); }
export function handIs(h) { if (onPad() || !/^(touch|pad|keys)$/.test(h) || S.now === h) return; S.now = h; S.n++; }
export function hand() { listen(); return onPad() ? 'pad' : S.now || 'keys'; }
/** grows whenever anything here changed, so a picture is drawn again only then */
export const handSig = () => S.now + S.n;
const USUAL = [['UP', .2, .62], ['LEFT', .11, .755], ['RIGHT', .29, .755], ['DOWN', .2, .89], ['A', .88, .72], ['B', .72, .89]];
export function padSpots(W, H) { if (hand() !== 'touch') return null; if (S.spots) { if (!S.spots.length) return null; const kx = S.box ? W / S.box[0] : 1, ky = S.box ? H / S.box[1] : 1; return S.spots.map(q => ({b: q.b, x: q.x * kx, y: q.y * ky, w: q.w * kx, h: q.h * ky})); }
  if (win && win.__R36) return null;   /* (the site's own player keeps its buttons beside the game, not over it, and a phone held sideways hides them in a menu) */
  const d = Math.max(44, Math.min(W, H) * .16); return [...USUAL.map(([b, x, y]) => ({b, x: x * W - d / 2, y: y * H - d / 2, w: d, h: d})), {b: 'START', x: W * .8, y: H * .03, w: W * .16, h: Math.max(30, H * .035)}]; }
export function clear(W, H, spots, pad = 8) { const all = {x: 0, y: 0, w: W, h: H}; if (!spots || !spots.length) return all; const B = spots.map(q => [q.x - pad, q.y - pad, q.x + q.w + pad, q.y + q.h + pad]), xs = [0, W, ...B.flatMap(q => [q[0], q[2]])].filter(v => v >= 0 && v <= W).sort((a, b) => a - b), ys = [0, H, ...B.flatMap(q => [q[1], q[3]])].filter(v => v >= 0 && v <= H).sort((a, b) => a - b); let best = null, most = -1;
  for (const x0 of xs) for (const x1 of xs) { if (x1 - x0 < W * .3) continue; for (const y0 of ys) for (const y1 of ys) { if (y1 - y0 < H * .2 || B.some(q => q[0] < x1 && q[2] > x0 && q[1] < y1 && q[3] > y0)) continue; const a = (x1 - x0) * (y1 - y0) * (1 + .25 * (x1 - x0) / W); if (a > most) { most = a; best = {x: x0, y: y0, w: x1 - x0, h: y1 - y0}; } } } return best || all; }
/** does this phone have that button? What the page told, else A, B, START and the D-pad */
export function onGlass(b) { const n = {L1: 'L', R1: 'R'}, have = S.spots && S.spots.length ? S.spots.map(q => n[q.b] || q.b) : win && win.__R36 ? null : ['A', 'B', 'START', 'UP', 'DOWN', 'LEFT', 'RIGHT']; if (!have) return true; if (/^(LS|DPAD)$/.test(b)) return have.some(q => /^(UP|DOWN|LEFT|RIGHT|STICK)$/.test(q)); const d = {DUP: 'UP', DDOWN: 'DOWN', DLEFT: 'LEFT', DRIGHT: 'RIGHT'}; return have.includes(d[b] || n[b] || b); }
/** the page's own words on it: a stick or arrows, START or Pause */
export const stickOnGlass = () => S.spots && S.spots.length ? S.spots.some(q => q.b === 'STICK') : !!(win && win.__R36), startOnGlass = () => !(win && win.__R36);
