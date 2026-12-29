// Checked-against: the upgrade instructions of 25 Dec 2026 for a small child's games, section 7 ("A child of three can start it on one press and do the game's good thing within ten
// seconds: shown by a test that plays it with one button"), the plans of transbrake ("a tap leaves him stuck forever"), last-fare ("a child who holds A never stops"),
// six-till-tea ("masher always out") and saltline ("holding A snaps line"): four hands, because each of these games failed a different one. 25 Dec 2026.
//
// THE ONE-BUTTON TEST. For tests only: it plays a game with one button, pressed at random times the way a small child presses, with nothing drawn, and says
// whether the game's good thing happened within ten seconds and whether the game ever stood still.
//
//   import {oneButton} from '../qa/one-button.mjs';        // (install.sh puts it in the game's qa/ folder, beside the other test code)
//   const r = await oneButton({
//     start: seed => world,                 // a new game as a NEW player gets it (Easy on), at the title or at its first moment of play, as the game opens
//     step: (world, pad, dt) => {},         // one step of the game; pad is {A: true or false}, nothing else is ever pressed
//     good: world => count,                 // how many times the good thing has happened (a star caught, a fare made, a ring flown): a number, or true/false
//     where: world => anything,             // changes only when the game truly moves on (distance, score, the screen's name), never for a light that blinks at a press:
//                                           // how "stuck" is seen. Left out: the good count
//   });
//   r.ok            every run had its good thing within `within` seconds (10) and none stood still for `still` seconds (15)
//   r.goodWithin    the slowest first good thing over all runs, in seconds; null when a run never had one
//   r.stuck         a run stood still: r.runs says which hand, which seed and when
//   r.line          one line for STATUS.md
//
// The hands: 'taps' (short presses, a moment apart), 'holds' (kept down for seconds), 'mash' (as fast as a hand goes), 'rare' (a press now and then).
// Every run begins with a press inside the first two seconds, then goes on in its own way. The same seed gives the same presses, so a failure can be run again.

const rng = seed => { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// [how long down, how long up] in seconds, each a range
export const HANDS = {taps: [[.08, .25], [.3, 2.5]], holds: [[.8, 4], [.3, 2]], mash: [[.05, .12], [.05, .2]], rare: [[.1, .5], [3, 8]]};
const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
const sig = v => v !== null && typeof v === 'object' ? JSON.stringify(v) : v;

/** the presses of one run: [[down at, up at], ...] over `seconds` */
export function presses(hand, seed, seconds = 60) { const H = HANDS[hand]; if (!H) throw new RangeError('one-button: no hand called ' + hand); const r = rng(seed * 7919 + hand.length * 104729), pick = ([a, b]) => a + (b - a) * r(), out = []; let t = r() * 2;
  while (t < seconds) { const d = pick(H[0]); out.push([t, Math.min(seconds, t + d)]); t += d + pick(H[1]); } return out; }

export async function oneButton({start, step, good, where = null, button = 'A', seconds = 60, dt = 1 / 30, within = 10, still = 15, hands = Object.keys(HANDS), seeds = [1, 2, 3]} = {}) {
  if (typeof start !== 'function' || typeof step !== 'function' || typeof good !== 'function') throw new RangeError('one-button: start(seed), step(world, pad, dt) and good(world) are needed');
  const runs = [], count = v => v === true ? 1 : +v || 0;
  for (const hand of hands) for (const seed of seeds) {
    let w = start(seed); if (w && typeof w.then === 'function') w = await w;
    const P = presses(hand, seed, seconds), pad = {[button]: false}, run = {hand, seed, presses: P.length, goodAt: null, goods: 0, stuckAt: null, longestStill: 0, error: null};
    let i = 0, t = 0, was = sig(where ? where(w) : count(good(w))), since = 0; const g0 = count(good(w));
    try {
      for (let n = 0; t < seconds; n++, t = n * dt) {
        while (i < P.length && P[i][1] <= t) i++;
        pad[button] = i < P.length && P[i][0] <= t;
        const p = step(w, pad, dt); if (p && typeof p.then === 'function') await p;
        const g = count(good(w)) - g0; if (g > 0 && run.goodAt === null) run.goodAt = +(t + dt).toFixed(2); run.goods = g;
        const at = sig(where ? where(w) : g);
        if (same(at, was)) { since += dt; if (since > run.longestStill) run.longestStill = since; if (since >= still && run.stuckAt === null) run.stuckAt = +(t + dt - since).toFixed(2); } else { was = at; since = 0; }
      }
    } catch (e) { run.error = String((e && e.message) || e); }
    run.longestStill = +run.longestStill.toFixed(2); runs.push(run);
  }
  const never = runs.some(r => r.goodAt === null), goodWithin = never ? null : Math.max(...runs.map(r => r.goodAt)), stuck = runs.some(r => r.stuckAt !== null), broke = runs.filter(r => r.error);
  const ok = !never && goodWithin <= within && !stuck && !broke.length, bad = runs.filter(r => r.goodAt === null || r.goodAt > within || r.stuckAt !== null || r.error).map(r => r.hand + '#' + r.seed + (r.error ? ' broke: ' + r.error : r.goodAt === null ? ' never' : r.goodAt > within ? ' first at ' + r.goodAt + ' s' : '') + (r.stuckAt !== null ? ' stood still from ' + r.stuckAt + ' s' : ''));
  const line = 'one button (' + button + '), ' + runs.length + ' runs of ' + seconds + ' s: ' + (ok ? 'PASS' : 'FAIL') + ', the good thing within ' + (never ? 'never in ' + runs.filter(r => r.goodAt === null).length + ' runs' : goodWithin + ' s at the slowest') + ' (limit ' + within + ' s), ' + (stuck ? 'STOOD STILL' : 'never stood still ' + still + ' s') + ', longest still ' + Math.max(0, ...runs.map(r => r.longestStill)) + ' s' + (bad.length ? ': ' + bad.join('; ') : '');
  return {ok, goodWithin, stuck, runs, line};
}
