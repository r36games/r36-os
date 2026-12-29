// Checked-against: ultra-run.mjs tick() and the page's start, ultra_realtime.mjs, ultra_system.mjs openCard/closeCard, 26 Dec 2026.
// A GAME'S OWN CLOCK. Under the Home card a game stands still: no pictures, no sound, and since 0.3.14 no time. Until then its performance.now ran on and its timers fired (a lap clock counted while the player read a menu), and the
// first picture afterwards was handed the whole wait as one step. Here the clock stops with the card and goes on where it stopped; a timer keeps what it had left. Before the first card it is the real clock to the last digit.
// Date stays the real time: saves, rooms and calendars need it. A game that must go on says so: window.ultraGoesOn = true, or a function that answers.
import * as R from './ultra_realtime.mjs';

// WHAT IS BEING SAVED IS FINISHED FIRST. Many games save by a timer when they are left, and pack a replay in small bites with setTimeout(0) between them; stopped dead, Quit would lose both. So when the card opens:
//  - a repeating timer of a second or less rings once more (a game that looks every 100 ms whether the card is up sees it), then stands; a slower one stands at once;
//  - a single timer due within 1.5 s rings when it would have; one set while the game stands does too, for 3 s, unless it is the same function again (a loop that calls itself is play, not a save);
//  - a bite of work (setTimeout under 8 ms) goes on for 20 s, 3 s if it is one function over and over. busy() says whether any of it is still under way: Quit waits for that (ultra-run.mjs quit).
// The clock itself stands from the first moment, but for a thousandth of a ms at each look, so that code that waits by looking at the clock ends.
export const LET = Object.freeze({every: 1000, due: 1500, late: 3000, bite: 8, bites: 20000, creep: .001, calm: 400});

export function makeGameClock({real = R, let: L = LET} = {}) {
  let off = 0, stood = 0, since = 0, held = false, n = 0, lastBite = -1e9, again = new WeakSet(); const live = new Map(), realNow = real.performance.now.bind(real.performance), now = () => (held ? stood += L.creep : realNow()) - off;
  const arm = t => { t.on = true; t.from = now(); const ring = () => { t.on = false; if (t.left < L.bite && !t.every) lastBite = realNow(); if (held) again.add(t.f); if (t.every) { t.left = t.every; if (!held) arm(t); } else live.delete(t.id); t.f(...t.a); }; t.h = real.setTimeout(ring, Math.max(0, t.left)); if (t.quiet && t.h.unref) t.h.unref(); };
  const may = t => { if (t.every) return false; const w = realNow() - since; return t.left < L.bite ? w < (again.has(t.f) ? L.late : L.bites) : t.left <= L.due && w + t.left < L.late && !again.has(t.f); };
  const make = every => (f, ms = 0, ...a) => { if (typeof f !== 'function') throw new TypeError('a timer needs a function'); ms = Math.max(1, +ms || 0); const t = {id: ++n, f, a, every: every ? ms : 0, left: ms, h: null, on: false, quiet: false,
    unref() { t.quiet = true; if (t.h && t.h.unref) t.h.unref(); return t; }, ref() { t.quiet = false; if (t.h && t.h.ref) t.h.ref(); return t; }, hasRef: () => !t.quiet, refresh() { t.left = ms; if (live.has(t.id)) { real.clearTimeout(t.h); t.on = false; if (!held || may(t)) arm(t); } return t; }, close() { clear(t); return t; }, [Symbol.toPrimitive]: () => t.id};
    live.set(t.id, t); if (!held || may(t)) arm(t); return t; };
  const clear = x => { if (x == null) return; const t = live.get(typeof x === 'object' ? x.id : +x); if (t && (typeof x !== 'object' || x === t)) { live.delete(t.id); real.clearTimeout(t.h); } else if (typeof x === 'object') real.clearTimeout(x); };
  // (every other part of performance is the real one's, bound to it: a copy made with Object.create may not call them)
  const perf = {}; for (let o = real.performance; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) for (const k of Object.getOwnPropertyNames(o)) { if (k in perf || k === 'constructor' || k === 'now') continue; const v = real.performance[k]; if (typeof v === 'function') perf[k] = v.bind(real.performance); else Object.defineProperty(perf, k, {get: () => real.performance[k], enumerable: true, configurable: true}); }
  perf.now = now;
  return {performance: perf, setTimeout: make(false), setInterval: make(true), clearTimeout: clear, clearInterval: clear, now, at: t => (held ? stood : t) - off, get held() { return held; }, get lost() { return off; }, get timers() { return live.size; },
    /** something the game set going is still under way: a single timer that will ring, or bites of work that have not been calm for a while */
    busy() { if (realNow() - lastBite < L.calm) return true; for (const t of live.values()) if (t.on && !t.every && !t.old) return true; return false; },
    /** a bite done some other way (window.__defer) */
    bite() { lastBite = realNow(); },
    /** true: time stops now. false: it goes on from there. Says whether that was a change */
    hold(on) { if (on === held) return false; if (on) { since = stood = realNow(); again = new WeakSet(); for (const t of live.values()) { t.left = Math.max(0, t.left - (stood - off - t.from)); t.from = stood - off; if (t.every ? t.every > L.every : t.left > L.due) { real.clearTimeout(t.h); t.on = false; } } held = true; }
      else { off += realNow() - stood - 1e-6; /* (never back, not by a rounding) */ held = false; for (const t of live.values()) { t.old = false; if (!t.on) arm(t); } } return true; },
    /** the game is left: it stands if it did not, and what it saves on being told so has its time from now */
    leave() { if (!held) { this.hold(true); for (const t of live.values()) t.old = true; }   /* (left without the card: its ordinary timers are not waited for, only what it sets on being told) */ since = realNow(); again = new WeakSet(); for (const t of live.values()) if (!t.on && may(t)) arm(t); }}; }
