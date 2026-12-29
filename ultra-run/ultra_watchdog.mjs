// Checked-against: ultra-run.mjs tick() (the frame loop calls beat() every tick), ultra_children.mjs (the helpers the menu started),
// the OS: pack/launcher.mjs runs the menu again after it exits non-zero, r36-home.service (Restart=always) starts home.sh again.
// THE MENU'S FRAME WATCHDOG (17 Dec 2026, on the R36 Ultra, 0.3.4: Settings > Wi-Fi > Look again, hot and frozen).
// A second thread watches the frame loop's heartbeat. No tick for 5 s:
//  1. it logs the stall and kills every helper the menu started (a Wi-Fi scan stuck in the driver, a hung wpa_cli), which also
//     frees a menu thread waiting on one;
//  2. if the menu thread is alive but its loop stopped (a broken timer chain), the menu's own check starts the loop again;
//  3. still no tick after 12 s: the program exits non-zero (SIGKILL from this thread, the menu thread cannot answer) and the
//     launcher starts the menu again.
// A stopped program (the menu parked behind a game gets SIGSTOP; the console asleep) stops this thread too: a jump in its own
// clock is not counted as a stall. Armed by the first tick, so loading before the first frame never counts.
import {setTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {Worker} from 'node:worker_threads';
import {childPids, killAll} from './ultra_children.mjs';

const WORKER = `
const {workerData: d} = process.getBuiltinModule('node:worker_threads'), fs = process.getBuiltinModule('node:fs');   /* (the same as a script or a module) */
const say = s => { try { fs.writeSync(1, '[ultra-run] watchdog: ' + s + '\\n'); } catch {} };
let seen = Date.now(), killed = false, stalled = 0;
setInterval(() => { const t = Date.now(), jump = t - seen > 2000; seen = t;
  if (Atomics.load(d.beat, 1)) return;
  if (jump) { Atomics.store(d.beat, 0, t - d.base); return; }   /* (this thread was stopped too: start counting again) */
  const gap = t - d.base - Atomics.load(d.beat, 0);
  if (gap < d.stallMs) { if (stalled) say(d.name + ' frame loop back after ' + stalled + ' ms'); stalled = 0; killed = false; return; }
  stalled = gap;
  if (!killed) { killed = true; let n = 0; for (let i = 0; i < d.pids.length; i++) { const p = Atomics.exchange(d.pids, i, 0); if (p) { try { process.kill(-p, 'SIGKILL'); } catch {} n++; } }
    say(d.name + ' frame loop stalled: no frame tick for ' + gap + ' ms; ended ' + n + ' helper(s) it started'); }
  if (gap >= d.exitMs) { say(d.name + ' still stalled after ' + gap + ' ms: exits non-zero so it is started again'); Atomics.store(d.beat, 1, 1); process.kill(d.pid, 'SIGKILL'); }
}, 250);`;

export function startWatchdog({name = 'menu', stallMs = 5000, exitMs = 12000, log = () => {}, restart = () => {}} = {}) {
  const base = Date.now(), beat = new Int32Array(new SharedArrayBuffer(8)); Atomics.store(beat, 1, 1);   /* (armed by the first tick) */
  const w = new Worker(WORKER, {eval: true, workerData: {beat, pids: childPids, base, stallMs, exitMs, name, pid: process.pid}}); w.unref();
  const gap = () => Date.now() - base - Atomics.load(beat, 0);
  // (the menu thread's own look: a loop that stopped while this thread still runs is started again. Seen once, then looked at again
  // 500 ms later, after the timers have had their turn: a thread that was only held up ticks by itself in that time)
  let kicked = 0; const own = setInterval(() => { if (Atomics.load(beat, 1) || gap() < stallMs || Date.now() - kicked < stallMs) return;
    setTimeout(() => { const g = gap(); if (Atomics.load(beat, 1) || g < stallMs) return; kicked = Date.now(); const n = killAll();
      log('watchdog: ' + name + ' frame loop stopped for ' + g + ' ms; ended ' + n + ' helper(s); loop started again'); try { restart(); } catch (e) { log('watchdog:', e.message); } }, 500).unref(); }, 1000); own.unref();
  return {beat: () => { Atomics.store(beat, 0, Date.now() - base); Atomics.store(beat, 1, 0); }, off: () => Atomics.store(beat, 1, 1),
    stop: () => { Atomics.store(beat, 1, 1); clearInterval(own); w.terminate(); } };
}
