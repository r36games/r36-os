// Checked-against: ultra_saves.mjs writer() (one at a time, the newest text each time, off the game's thread), ultra-run.mjs logFlush (writes handed to the
// file threads, the rest written at once when the program ends), ultra_devkit.mjs (it counts writeFileSync, appendFileSync and writeSync in every picture). 22 Dec 2026.
// THE RUNTIME'S OWN SMALL FILES, OFF THE GAME'S THREAD. put(file, text) hands the write to Node's file threads (they are there already: no new thread, no new
// memory) and comes back at once. The file is whole at every moment: a new file beside it, then it takes the old one's place, as before. One write for each
// file at a time; a newer text asked for meanwhile is the next one, and any between are dropped (only the newest matters: a status, a mark).
// atExit() writes what is still waiting, at once, when the program ends: nothing asked for is lost to a normal end. A killed program loses at most the text
// handed over in its last moments, where before it lost nothing already written; the files this is used for are read by tools, never by a game.
//   code(): THE CODE KEPT FOR THE NEXT START (Node's compile cache) is written by the engine on the game's own thread and cannot be handed away. It is
//   written only when the game is not being played: see keepCode().
import {performance, setTimeout} from './ultra_realtime.mjs';
import {promises as P, writeFileSync, renameSync, unlinkSync} from 'node:fs';
export function makeLater({log = () => {}, io = {write: (f, s, o) => P.writeFile(f, s, o), rename: (a, b) => P.rename(a, b), writeNow: writeFileSync, renameNow: renameSync, unlinkNow: unlinkSync}} = {}) {
  const jobs = new Map(); let over = false;
  const clear = file => { for (const f of [file + '.tmp', file]) try { io.unlinkNow(f); } catch {} };
  async function run(file, j) { j.busy = true;
    while (j.text !== null && !over) { const s = j.text; j.text = null;
      try { await io.write(file + '.tmp', s, j.how); if (over || j.gone) break; await io.rename(file + '.tmp', file); j.wrote++; j.failed = null; }
      catch (e) { if (!j.failed) log('could not write ' + file + ' ' + String(e && e.message || e)); j.failed = e; } }
    j.busy = false; if (j.gone) clear(file); if (j.done) { const d = j.done; j.done = null; d(); } }
  return {
    /** the newest text for this file, soon; never waits. how: {flush: true} has the file threads tell the card to finish it, {mode} */
    put(file, text, how) { if (over) return; let j = jobs.get(file); if (!j) jobs.set(file, j = {text: null, busy: false, wrote: 0, failed: null, done: null, last: null}); j.gone = false; j.how = how; j.text = j.last = String(text); if (!j.busy) run(file, j); },
    /** this file is not wanted any more: gone now, and nothing on its way brings it back */
    drop(file) { const j = jobs.get(file); if (j) { j.gone = true; j.text = null; } clear(file); },
    /** when the program ends: every file gets its newest text now, on this thread. One on its way is called off (it looks before its rename) */
    atExit() { if (over) return; over = true; for (const [file, j] of jobs) { if (j.gone) { if (j.busy) clear(file); continue; } if (j.text === null && !j.busy) continue; try { io.writeNow(file + '.now', j.text !== null ? j.text : j.last, j.how); io.renameNow(file + '.now', file); j.wrote++; } catch {} j.text = null; } },
    /** (tests) all that was asked for is in place */
    idle() { return Promise.all([...jobs.values()].filter(j => j.busy).map(j => new Promise(y => { const was = j.done; j.done = () => { if (was) was(); y(); }; }))); },
    wrote: file => (jobs.get(file) || {wrote: 0}).wrote };
}
// THE CODE KEPT FOR THE NEXT START. Before: written once, 6 s after play began, in the middle of a drive (on the console the slowest picture of each of
// three recorded drives, 162 to 231 ms, at 6.7 to 6.8 s). Now: looked at every half second and written only when the game says it is not being played
// (its menu, a pause, the pits) or is parked behind the menu: once after the game's files are loaded, and once more after 6 s of play have been had.
// A program that is killed in the middle of an unbroken drive keeps what the first write had: the code it compiled in that drive is compiled again next time.
export function keepCode({playing, parked = () => false, played = () => 0, flush, log = () => {}, now = () => performance.now(), every = 500, settle = 2000, after = 6000, timer = (f, ms) => { const t = setTimeout(f, ms); if (t.unref) t.unref(); return t; }}) {
  let first = false, second = false, since = now(), stopped = false; const state = {writes: 0, ms: []};
  const write = why => { const a = now(); try { flush(); } catch {} const ms = Math.round(now() - a); state.writes++; state.ms.push(ms); log('code kept for the next start: ' + ms + ' ms, ' + why); };
  const look = () => { if (stopped) return; const still = !playing() || parked();
    if (still && !first && now() - since >= settle) { first = true; write('before play'); }
    else if (still && first && !second && played() >= after) { second = true; write('after play, not in a drive'); }
    if (!second) timer(look, every); };
  timer(look, every);
  return {state, stop: () => { stopped = true; }, /** (the program ends in the ordinary way: the engine writes the rest itself) */ done: () => first && second};
}
