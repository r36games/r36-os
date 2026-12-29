// Checked-against: ultra-run.mjs (closeWindow, tick), ultra_hung.mjs (the second thread that takes a report's line), ultra_gpucounters.mjs window, ultra_sound_watch.mjs, ultra_later.mjs, play_window.test.mjs. 26 Dec 2026.
// THE REPORT OF EVERY 5 SECONDS NEVER HOLDS A PICTURE. It was made whole in one go on the game's own thread: the averages, the sound thread's files, the line, the live file, a request to the console's server. In ten minutes of Sunny
// Rally 53 of 108 late pictures stood on it. Now only the numbers are taken at the end of a window, all at one moment, and the rest is done in small pieces, one after a picture that left time, never two together. Files are read
// and written by the file threads or the second thread. The figures are the same ones; they reach the log a few pictures later.
import {performance, setTimeout, setInterval} from './ultra_realtime.mjs';
/** steps: [[name, (r, last) => void, true (that was all) or a promise]] in order. last: the program ends, all of it now, nothing may wait. spare: a piece needs this many ms before the next picture; after `waits` turns without them it is done anyway */
export function makeReporter({steps, spare = 5, waits = 60, now = () => performance.now(), wrong = () => {}}) {
  const line = [], ms = {}; let was = {}, busy = null, turns = 0;
  const run = (j, last) => { const [name, f] = steps[j.at], a = now(); let p = null; try { p = f(j.r, last); } catch (e) { wrong(e); } if (last) return p; const d = now() - a, m = ms[name] = ms[name] || {n: 0, sum: 0, max: 0}; m.n++; m.sum += d; m.max = Math.max(m.max, d); was[name] = +d.toFixed(1); return p; };
  const on = (j, p) => { j.at++; if (p === true || j.at >= steps.length) line.shift(); };   // (true: nothing more to do for this one)
  return {
    add(r) { line.push({r, at: 0}); },
    /** after a picture: left, the ms before the next one. One piece at the most */
    turn(left) { if (!line.length || busy || (left < spare && ++turns < waits)) return false; turns = 0; const j = line[0], p = run(j, false); if (p && p.then) { busy = j; p.catch(wrong).then(() => { if (busy !== j) return; busy = null; on(j); }); } else on(j, p); return true; },
    /** everything that is still open, now and in order */
    end() { busy = null; while (line.length) { run(line[0], true); on(line[0]); } },
    get open() { return line.length; }, took(name, d) { const m = ms[name] = ms[name] || {n: 0, sum: 0, max: 0}; m.n++; m.sum += d; m.max = Math.max(m.max, d); was[name] = +d.toFixed(1); },
    /** what the report before this one cost, piece by piece, ms: said in the next one */
    last() { const w = was; was = {}; return w; },
    /** what each piece cost the game's thread: {name: [mean ms, longest ms]} */
    cost: () => Object.fromEntries(Object.entries(ms).map(([k, m]) => [k, [+(m.sum / m.n).toFixed(2), +m.max.toFixed(2)]]))}; }
// THE RUNTIME'S OWN LOOKS. Eight parts of it look at a small file once a second or every two (the cable, the wireless, an update, the heat, a second pad...). Their clocks began together, so they all fell in the same picture: in ten minutes of
// Sunny Rally 79 of 100 late pictures stood on one beat of a second. Now a look that is due waits for a picture that left time, one a picture, and is done by itself after a quarter of a second without one.
export function makeLooks({spare = 5, soon = 250, now = () => performance.now(), wrong = () => {}, clock = setInterval, wait = setTimeout} = {}) {
  const due = [], ms = {}, run = j => { j.due = false; const a = now(); try { j.f(); } catch (e) { wrong(e); } const d = now() - a, m = ms[j.name] = ms[j.name] || {n: 0, sum: 0, max: 0}; m.n++; m.sum += d; m.max = Math.max(m.max, d); };
  return {
    every(name, f, period) { const j = {name, f, due: false}, t = clock(() => { if (j.due) return; j.due = true; due.push(j); const w = wait(() => { const i = due.indexOf(j); if (i >= 0) { due.splice(i, 1); run(j); } }, soon); if (w && w.unref) w.unref(); }, period); if (t && t.unref) t.unref(); return t; },
    turn(left) { if (!due.length || left < spare) return false; run(due.shift()); return true; }, get open() { return due.length; },
    cost: () => Object.fromEntries(Object.entries(ms).map(([k, m]) => [k, [+(m.sum / m.n).toFixed(2), +m.max.toFixed(2)]]))}; }
/** for a module that is handed the runtime's host, or in a test one that has no looks */
export const everyOf = host => host && host.every || ((name, f, period) => { const t = setInterval(f, period); if (t.unref) t.unref(); return t; });
