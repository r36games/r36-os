// Checked-against: ultra-load.mjs (the card draws in its own animation frame; S.done, S.see), ultra-run.mjs (a page's frames run between tasks: work that goes on without a pause keeps them all waiting; layers
// are drawn in the page's order), a real console (Transbrake: one picture of 13.2 s while loading, the bar at 0 %; Drift Hills: no name on the card; Sunny Rally: 3.9 s, and its title on top of the card). 26 Dec 2026.
// THE LOADING CARD MOVES, AND NOTHING STANDS ON IT.
//   import {turn, inTurns} from './shell/turns.mjs';
//   await turn();                              // in a game's own loading, between two pieces of work (a car built, a texture painted): when the last picture is older than 150 ms the card draws one first, else nothing
//   const car = await inTurns(function* () { for (const p of parts) { paint(p); yield; } return done; });      // the same for a loop: every yield is a place where the card may have its turn
// 150 ms are the console's: a PC is about ten times faster, so there it hardly ever draws one. After the card has gone both cost nothing, and in a test without a page they only run the work.
// By itself: what has been read (fetch) is handed to the game one file at a time with the same rule, and a layer the game makes while the card is up goes under it.
// One file, no imports. ultra-load.mjs has cardTurns in itself, letter for letter (on a console that file is the system's own copy); ultra-shell.mjs starts this one, so a game has it on every console that is out.
/** the card's turn, if it is due */
export async function turn(G = globalThis) { const T = G.__cardTurns; if (T && T.turn) await T.turn(); }
/** work with places to stop: a generator, or a function that gives one. Resolves with what it returns */
export async function inTurns(work, G = globalThis) { const it = typeof work === 'function' ? work() : work; for (;;) { const r = it.next(); if (r.done) return r.value; await turn(G); } }
export function cardTurns(G = globalThis, {every = 150} = {}) {
  const over = () => { const L = G.ultraLoader; return !L || !L.S || !!L.S.done; }, now = () => G.performance.now(), soon = () => new Promise(ok => G.setTimeout(ok, 0));
  if (G.__cardTurns || over() || typeof G.fetch !== 'function' || typeof G.requestAnimationFrame !== 'function') return false;
  let pic = now(), busy = false; const line = [], T = G.__cardTurns = {files: 0, pictures: 0, longest: 0};
  // the card's own layers last, so that they are on top of whatever the game made meanwhile
  const top = () => { const D = G.document, L = G.ultraLoader; if (!D || !D.querySelectorAll || L.S.see) return; const all = [...D.querySelectorAll('canvas[data-ultra-layer]')], mine = all.filter(c => /^ultra-loader(-|$)/.test(c.id)); if (mine.length && !all.slice(-mine.length).every(c => mine.includes(c))) for (const c of mine) D.body.appendChild(c); };
  const beat = () => { const t = now(); T.longest = Math.max(T.longest, t - pic); pic = t; if (over()) return; try { top(); } catch (e) {} G.requestAnimationFrame(beat); }; G.requestAnimationFrame(beat);
  // a picture, and a moment for it to reach the screen. A page nobody looks at gets no pictures: after 250 ms it goes on without
  const picture = () => { T.pictures++; const L = G.ultraLoader; if (L && L.S) L.S.steps = (L.S.steps || 0) + 1; if (L && L.tick) L.tick(); return Promise.race([new Promise(ok => G.requestAnimationFrame(() => G.setTimeout(ok, 0))), new Promise(ok => G.setTimeout(ok, 250))]); };
  T.turn = async () => { if (!over() && now() - pic >= every) await picture(); };
  const pump = async () => { if (busy) return; busy = true; while (line.length) { await T.turn(); line.shift()(); if (!over()) await soon(); } busy = false; };   // (soon: what the game does with this file is done before the next is handed over)
  const read = G.fetch; G.fetch = function (...a) { const p = read.apply(this, a); return over() ? p : p.then(r => over() ? r : new Promise(ok => { T.files++; line.push(() => ok(r)); pump(); })); };
  return true;
}
