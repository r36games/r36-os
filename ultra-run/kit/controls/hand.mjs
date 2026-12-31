// Checked-against: kit/controls/index.mjs (source), kit/shell/ultra-shell.mjs (createInput family, drawPrompts), the site's shared-game page (its buttons stand OUTSIDE the game and reach it as made-up
// keys) and its own player (window.__R36: the buttons arrive as a pad called 'R36 Games pad'). 20 Dec 2026. A live phone page showed W A S D, Enter and Esc, with the buttons over the list.
// WHAT THE PERSON IS REALLY USING: 'touch', 'pad' or 'keys', the same answer for the controls picture and for every menu, changing as they change. A key press that a program made up (isTrusted false) is not
// somebody at a keyboard: on a phone it is the page's own button.
//   hand()             now. On the console always 'pad'
//   handIs('touch')    said by whoever knows: a finger on the glass, a pad's button, a real key
//   padSpots(W, H)     the on-screen buttons in this window's own points, [{b: 'A', x, y, w, h}], or null when there are none. The page tells them with a message to the game's window:
//                      postMessage({r36pad: {w, h, spots: [{b: 'A', x, y, w, h}, ...]}}, '*') : w and h are the size of the game's box as the page measured it. An empty list: they are hidden.
//                      Before the page says anything there are none: every page of ours with buttons over the game says so (25 Dec 2026: the guess squeezed the title of a game opened by itself into a corner)
//   clear(W, H, spots) the largest box that no button stands on, where words may go: {x, y, w, h}
// (29 Dec 2026: the console's own cards, Settings and the menu read this file before the runtime has made its window. It was asked for once, was not there, and with a PlayStation pad in the hand every one of them said B and A. So it is looked for until it is there)
let win = typeof window === 'undefined' ? null : window; const here = () => win || (win = typeof window === 'undefined' ? null : window), onPad = () => !!(here() && win.ULTRA), S = globalThis.__r36hand || (globalThis.__r36hand = {now: '', spots: undefined, box: null, on: false, n: 0});
const coarse = () => { try { return !!(win && win.matchMedia && win.matchMedia('(pointer: coarse)').matches); } catch (e) { return false; } };
function listen() { if (S.on || !win || !win.addEventListener || onPad()) return; S.on = true; S.now = coarse() ? 'touch' : 'keys';
  win.addEventListener('keydown', e => { if (e.__r36 || e.isTrusted === false) { if (S.spots && S.spots.length || coarse()) handIs('touch'); return; } if (!/^(Audio|Media|Volume|Meta|Alt|F\d)/.test(e.key || '')) handIs('keys'); }, true);
  win.addEventListener('touchstart', () => handIs('touch'), {passive: true, capture: true}); win.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') handIs('touch'); }, true);
  win.addEventListener('message', e => { const p = e.data && e.data.r36pad; if (!p || !Array.isArray(p.spots)) return; S.spots = p.spots.slice(0, 20).filter(q => q && [q.x, q.y, q.w, q.h].every(Number.isFinite) && q.w > 0 && q.h > 0).map(q => ({b: String(q.b || ''), word: String(q.word || '').slice(0, 24), x: q.x, y: q.y, w: q.w, h: q.h})); S.box = p.w > 0 && p.h > 0 ? [p.w, p.h] : null; S.n++; }); }
export function handIs(h) { if (onPad() || !/^(touch|pad|keys)$/.test(h) || S.now === h) return; S.now = h; S.n++; }
export function hand() { listen(); return onPad() ? 'pad' : S.now || 'keys'; }
/** grows whenever anything here changed, so a picture is drawn again only then */
export const handSig = () => S.now + S.n + padKind();
export function padSpots(W, H) { if (hand() !== 'touch' || !S.spots || !S.spots.length) return null; const kx = S.box ? W / S.box[0] : 1, ky = S.box ? H / S.box[1] : 1; return S.spots.map(q => ({b: q.b, x: q.x * kx, y: q.y * ky, w: q.w * kx, h: q.h * ky})); }
export function clear(W, H, spots, pad = 8) { const all = {x: 0, y: 0, w: W, h: H}; if (!spots || !spots.length) return all; const B = spots.map(q => [q.x - pad, q.y - pad, q.x + q.w + pad, q.y + q.h + pad]), xs = [0, W, ...B.flatMap(q => [q[0], q[2]])].filter(v => v >= 0 && v <= W).sort((a, b) => a - b), ys = [0, H, ...B.flatMap(q => [q[1], q[3]])].filter(v => v >= 0 && v <= H).sort((a, b) => a - b); let best = null, most = -1;
  for (const x0 of xs) for (const x1 of xs) { if (x1 - x0 < W * .3) continue; for (const y0 of ys) for (const y1 of ys) { if (y1 - y0 < H * .2 || B.some(q => q[0] < x1 && q[2] > x0 && q[1] < y1 && q[3] > y0)) continue; const a = (x1 - x0) * (y1 - y0) * (1 + .25 * (x1 - x0) / W); if (a > most) { most = a; best = {x: x0, y: y0, w: x1 - x0, h: y1 - y0}; } } } return best || all; }
// THE PAD OF OUR OWN PLAYER (25 Dec 2026, Wakeburn on a phone: a buttons card under the buttons, with names nobody can find). The website's player lays its pad over the game from the page round it and
// sends no message; that page is ours and at the same address, so the buttons are read where they stand: which there are, what is printed on them, the word under it. Read at most three times a second.
// It is for the controls card only. Menus go by padSpots: there the player takes its pad away by itself.
const OWN = {L: 'L1', R: 'R1', GAS: 'RSUP', RUP: 'RSUP', BRAKE: 'RSDOWN', RDOWN: 'RSDOWN'};
let own = null, ownAt = -1e9, ownSaid = '';
/** grows as our player's pad comes, goes or moves (its own number: the menus don't draw again for it) */
export const padSig = () => { player(); return ownSaid; };
function player() { if (!win || onPad() || hand() !== 'touch') return null; const t = win.performance ? win.performance.now() : 0; if (t - ownAt < 330) return own; ownAt = t; own = null;
  try { const f = win.frameElement, d = f && f.ownerDocument, pad = d && d.getElementById('pad'), F = pad && f.getBoundingClientRect(), kx = F && F.width ? win.innerWidth / F.width : 1, ky = F && F.height ? win.innerHeight / F.height : 1;
    if (pad) { own = [...pad.querySelectorAll('.b[data-b], #stick')].map(e => { const r = e.getBoundingClientRect(), name = e.id === 'stick' ? 'STICK' : e.dataset.b, small = e.querySelector('small'), word = small ? small.textContent.trim() : '', face = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      return {b: OWN[name] || name, x: (r.left - F.left) * kx, y: (r.top - F.top) * ky, w: r.width * kx, h: r.height * ky, face, word: word || (/^(START|SELECT|BACK)$/.test(name) ? face : '')}; }); if (!own.length) own = null; } } catch (e) { own = null; }   // (a page at another address: nothing is read)
  ownSaid = own ? JSON.stringify(own) : ''; return own; }
/** every button that stands over the game now, ours or a page's that told us: what the card keeps clear of */
export function overGame(W, H) { const told = padSpots(W, H); if (told) return told; const p = player(); return p ? p.filter(q => q.w > 0 && q.h > 0 && q.x < W && q.y < H && q.x + q.w > 0 && q.y + q.h > 0) : null; }
/** what our player's own button says: {face: 'A', word: 'Go'}, or null */
export const glassWord = b => (player() || []).find(q => q.b === b) || null;
/** does the pad say it all? Every job of these rows that has a button there has its word on it, so a card would only say it twice */
export function padSaysAll(rows) { if (hand() !== 'touch' || !player()) return false; const jobs = rows.map(r => r.b.map(glassWord).filter(Boolean)).filter(l => l.length); return jobs.length > 0 && jobs.every(l => l.some(q => q.word)); }
/** does this phone have that button? What the page told, or our player's own pad, else A, B, START and the D-pad */
export function onGlass(b) { const n = {L1: 'L', R1: 'R'}, p = S.spots && S.spots.length ? null : player(), have = S.spots && S.spots.length ? S.spots.map(q => n[q.b] || q.b) : p ? p.map(q => n[q.b] || q.b) : win && win.__R36 ? null : ['A', 'B', 'START', 'UP', 'DOWN', 'LEFT', 'RIGHT']; if (!have) return !/^RS(UP|DOWN)$/.test(b); if (/^(LS|DPAD)$/.test(b)) return have.some(q => /^(UP|DOWN|LEFT|RIGHT|STICK)$/.test(q)); const d = {DUP: 'UP', DDOWN: 'DOWN', DLEFT: 'LEFT', DRIGHT: 'RIGHT'}; return have.includes(d[b] || n[b] || b); }
/** the page's own words on it: a stick or arrows, START or Pause */
export const stickOnGlass = () => S.spots && S.spots.length ? S.spots.some(q => q.b === 'STICK') : !!(win && win.__R36), startOnGlass = () => !(win && win.__R36);

// ---- THE FOUR FACE BUTTONS GO BY THEIR PLACE (28 Dec 2026, our notes "The four face buttons") ----
// Bottom is choose and the main action, right is back, left the second action, top the third, on every pad. In code they keep their job names: A, B, X, Y, in that order. What is printed on them is another
// matter: B, A, Y, X on our consoles. So no text and no picture ever has such a letter typed into it; it asks here:
//   face('bottom')                         what is on that button of the pad in the hand: 'B' on an R36, the cross on a PlayStation pad, 'A' on an Xbox pad, 'Enter' at a keyboard, on a phone what stands on the glass.
//                                          face('A') is the same thing: a job name is as good as a place. face('bottom', pad): for another player's pad (a pad of navigator.getGamepads())
//   faceWords('{bottom} Jump  {right} Back')   a whole line filled in; faceKeys('A or R1') a list of buttons by their job names
//   drawButton(ctx, 'bottom', x, y, r)     the round button itself with its colour and its letter or sign; gives back how wide it is
//   handSig()                              changes when another pad is picked up: a picture that is kept is drawn again then
// A console with a system from before this has the jobs on the printed letters, and says nothing about its pad: there the letter itself is the right answer, and the place is where that letter sits.
const JOB = {bottom: 'A', right: 'B', left: 'X', top: 'Y'}, SPOT = {A: 'bottom', B: 'right', X: 'left', Y: 'top'}, OLD = {A: 'right', B: 'bottom', X: 'top', Y: 'left'}, abxy = {A: 'A', B: 'B', X: 'X', Y: 'Y'}, ours = {A: 'B', B: 'A', X: 'Y', Y: 'X'};
const SHOWN = {r36: ours, nintendo: ours, playstation: {A: '\u2715', B: '\u25CB', X: '\u25A1', Y: '\u25B3'}, xbox: abxy, pad: abxy, older: abxy, touch: abxy, keys: {A: 'Enter', B: 'Space', X: 'E', Y: 'Q'}};   // i18n-ok
const LETTER = {A: '#ff6b6b', B: '#ffd43b', X: '#5cb3ff', Y: '#69db7c'}, COLOUR = {playstation: {A: '#8fb4ff', B: '#ff8a8a', X: '#f3a3d3', Y: '#6fdcb8'}, xbox: {A: '#69db7c', B: '#ff6b6b', X: '#5cb3ff', Y: '#ffd43b'}};   // (by the letter on our consoles)
const SIGN = {'\u2715': 'cross', '\u25CB': 'circle', '\u25A1': 'square', '\u25B3': 'triangle'}, jobOf = b => JOB[b] || (SPOT[b] ? b : null);
const kindOfId = id => /retrogame|r36s|r36-link|r36 ?ultra|^ultra /i.test(id) ? 'r36' : /045e|x-?box|xinput/i.test(id) ? 'xbox' : /054c|playstation|dualsense|dualshock|^wireless controller/i.test(id) ? 'playstation' : /057e|nintendo|pro controller|joy-?con/i.test(id) ? 'nintendo' : 'pad';
let used = 'pad', usedAt = -1e9; const lastPad = () => { const n = Date.now(); if (n - usedAt < 250) return used; usedAt = n; try { const l = [...(navigator.getGamepads() || [])].filter(p => p && p.connected !== false && !/R36 Games pad/.test(p.id)).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)); if (l[0]) used = kindOfId(l[0].id || ''); } catch (e) {} return used; };
/** what is in the hand: 'r36', 'playstation', 'xbox', 'nintendo', 'pad' (some other pad), 'keys', 'touch', or 'older' (one of our consoles before its system went by place) */
export function padKind(pad) { if (typeof pad === 'string') return SHOWN[pad] ? pad : kindOfId(pad); if (pad && pad.id && !/^ultra /i.test(pad.id)) return /R36 Games pad/.test(pad.id) ? 'touch' : kindOfId(pad.id);
  const P = here() ? win.ultraPad : {kind: 'r36'}; if (P && P.kind) return P.kind; if (onPad()) return 'older'; const h = hand(); return h === 'pad' ? lastPad() : h; }   // (window.ultraPad: the console's runtime says it, and the computer's app for the console it draws. No window: a service of the console)
/** a game's own keys at a computer: setFaceKeys({A: 'W'}) (card.mjs setCaps does it too) */
export const setFaceKeys = m => { for (const k in m) if (SPOT[k]) SHOWN.keys[k] = m[k]; };
export function face(b, pad) { const j = jobOf(b); if (!j) return b; const k = padKind(pad); if (k === 'touch') { const q = glassWord(j) || (S.spots || []).find(s => s.b === j); return (q && (q.word || q.face)) || j; }
  const v = SHOWN[k][j]; return v === 'Space' && globalThis.ultraT ? globalThis.ultraT('ui.cap.space') : v; }   // i18n-ok
export const faceWords = (text, pad) => String(text).replace(/\{(bottom|right|left|top)\}(\s*)([^\s{]*)/g, (m, b, gap, next) => { const f = face(b, pad); return next && f.toLowerCase() === next.toLowerCase() ? next : f + gap + next; });   // (a phone's button that says Jump, before the word Jump: once is enough)
export const faceKeys = (text, pad) => { const k = padKind(pad); return k === 'keys' || k === 'touch' || /\bW A S D\b/.test(text) ? String(text) : String(text).replace(/\b[ABXY]\b/g, b => face(b, pad)); };
/** where it sits on the pad: 'bottom', 'right', 'left' or 'top' */
export const spotOf = (b, pad) => (padKind(pad) === 'older' ? OLD : SPOT)[jobOf(b)];
export const inkOf = (b, pad) => { const j = jobOf(b), k = padKind(pad); return !j || k === 'keys' ? '#f4f1e8' : (COLOUR[k] || {})[j] || LETTER[k === 'touch' ? j : SHOWN[k][j]]; };
/** one letter, word or sign in the middle of (x, y), r high; the four signs are lines, so no lettering has to have them */
export function drawFaceSign(g, s, x, y, r, ink = '#12141a', font = 'Space, "DejaVu Sans", sans-serif') { const k = SIGN[s], q = r * .5; g.fillStyle = g.strokeStyle = ink; if (!k) { g.font = `800 ${Math.round(r * 1.15)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y + r * .05); return; }
  g.lineWidth = Math.max(1.5, r * .18); g.lineJoin = 'round'; g.beginPath(); if (k === 'cross') { g.moveTo(x - q, y - q); g.lineTo(x + q, y + q); g.moveTo(x + q, y - q); g.lineTo(x - q, y + q); } else if (k === 'circle') g.arc(x, y, q, 0, 6.2832); else if (k === 'square') { g.moveTo(x - q, y - q); g.lineTo(x + q, y - q); g.lineTo(x + q, y + q); g.lineTo(x - q, y + q); g.closePath(); } else { g.moveTo(x, y - q); g.lineTo(x + q, y + q * .8); g.lineTo(x - q, y + q * .8); g.closePath(); } g.stroke(); }
export const isSign = s => !!SIGN[s];
export function drawButton(g, b, x, y, r, {pad, font = 'Space, "DejaVu Sans", sans-serif'} = {}) { const s = face(b, pad); g.save(); let w = 2 * r; g.fillStyle = inkOf(b, pad); g.beginPath();
  if (s.length > 1) { g.font = `800 ${Math.round(r * 1.05)}px ${font}`; w = Math.max(w, g.measureText(s).width + r * 1.1); g.arc(x - w / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5); g.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2); g.closePath(); } else g.arc(x, y, r, 0, 6.2832);
  g.fill(); drawFaceSign(g, s, x, y, s.length > 1 ? r * .9 : r, '#12141a', font); g.restore(); return w; }
Object.assign(S, {face, faceWords, inkOf, spotOf, drawFaceSign});   // (for the parts that import nothing: kit/hint, kit/ui)
