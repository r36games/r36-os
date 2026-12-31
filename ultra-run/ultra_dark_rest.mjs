// Checked-against: ultra_realtime.mjs (rest, strike), ultra-run.mjs (tick, nextTick, host.pad's pump, pollKeys), ultra_settings.mjs (sleepNow, poke, the look every 2 s), ultra_system.mjs (the power button's own reader), ultra_pad.mjs (the pads of players), system r36-keys.py (a volume button in the dark leaves /run/ultra-wake). 29 Dec 2026.
// A DARK SCREEN COSTS NEXT TO NOTHING (an R36 Ultra, read asleep on the evening of 29 Dec: 69 to 89 % of a processor all night, of it 28 the menu's own program, which made no picture). While the screen is dark and nobody waits for anything, the short clocks of
// this program strike once a second instead of 230 times (ultra_realtime.mjs rest). What has to go on goes on: its longer clocks (a sync, a download, an update, the clock, the charger, the battery) are not touched, and the programs that do that work are others.
// A BUTTON IS HEARD AT ONCE ALL THE SAME. Node cannot wait for an input device, so while it is dark a small `cat` waits at each one that has buttons: it sleeps in the kernel, costs nothing, and says a word when something comes. Then every reader of this
// program looks at once, exactly as it always does (they hold the same press themselves), and they alone decide what it means. An ear that cannot be had, or that goes deaf: the short clocks strike every 50 ms, and nothing is ever later than that.
import {spawn as start} from 'node:child_process'; import {readdirSync, readFileSync, statSync} from 'node:fs'; import path from 'node:path'; import {performance, setTimeout, clearTimeout, rest, strike} from './ultra_realtime.mjs';
export const LONG = 1000, SHORT = 50, SETTLE = 1500;   // (SETTLE: so long the screen has been dark, or a press has woken nothing, before the rest begins)
const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
/** the input devices that have a button (a headphone switch or a motion sensor has none) */
export const withButtons = (SYS = '/sys/class/input') => { try { return readdirSync(SYS).filter(d => /^event\d+$/.test(d) && /[1-9a-f]/i.test(rd(path.join(SYS, d, 'device/capabilities/key')))).sort(); } catch { return []; } };
/** o: {dark(), may(), look(): the readers look now, log, ears: false in a test without devices, DEV, SYS, cat} */
export function makeDarkRest({dark, may = () => true, look: readers = () => {}, log = () => {}, ears: listen = true, DEV = '/dev/input', SYS = '/sys/class/input', cat = 'cat', spawn = start, now = () => performance.now(), settle = SETTLE} = {}) {
  const ears = new Map(); let names = '', since = 0, on = false, waitT = 0, again = [], n = 0;
  const heard = () => { n++; since = now(); if (again.length) return; readers(); if (ears.size) again = [60, 220].map(ms => { const t = setTimeout(() => { again.shift(); readers(); }, ms); if (t.unref) t.unref(); return t; }); };   // (twice more: a volume button is handled by the system's own program, which then leaves its mark)
  const ear = d => { const e = {well: true, c: null}; ears.set(d, e); try { const c = e.c = spawn(cat, [path.join(DEV, d)], {stdio: ['ignore', 'pipe', 'ignore']}); const gone = () => { e.well = false; if (on) rest(SHORT); }; c.on('error', gone); c.on('exit', gone); c.stdout.on('data', heard); c.stdout.on('error', gone); c.unref(); if (c.stdout.unref) c.stdout.unref(); } catch { e.well = false; } };
  const deaf = () => { names = ''; for (const [d, e] of ears) { ears.delete(d); if (e.c) { e.c.removeAllListeners(); e.c.on('error', () => {}); e.c.stdout.removeAllListeners('data'); try { e.c.stdout.destroy(); e.c.kill('SIGKILL'); } catch {} } } };
  /** the screen is lit, or something is going on: every clock its own time again */
  const up = () => { clearTimeout(waitT); waitT = 0; since = 0; for (const t of again) clearTimeout(t); again = []; if (on) { on = false; rest(0); } deaf(); };
  /** asked now and then (and when the screen goes dark): rest, go on resting, or not */
  const look = () => { if (!dark() || !may()) return up(); if (!since) since = now(); if (now() - since < settle) { if (!waitT) { waitT = setTimeout(() => { waitT = 0; look(); }, settle - (now() - since) + 20); if (waitT.unref) waitT.unref(); } return; }
    let L = ''; if (listen) try { L = readdirSync(SYS).join(); } catch {} if (listen && L !== names) { names = L; const D = withButtons(SYS);   /* (a device came or went) */
      for (const d of D) if (!ears.has(d)) ear(d); for (const [d, e] of ears) if (!D.includes(d)) { ears.delete(d); if (e.c) try { e.c.kill('SIGKILL'); } catch {} } }
    const well = listen && ears.size > 0 && [...ears.values()].every(e => e.well); if (!on) { on = true; log('dark: at rest, ' + (well ? ears.size + ' ears' : 'a look every ' + SHORT + ' ms')); } rest(well ? LONG : SHORT); };
  return {look, up, heard, resting: () => on, ears: () => [...ears].map(([d, e]) => [d, e.well]), heardTimes: () => n}; }
/** in the runtime: the readers are its short clocks and its picture loop */
export function mountDarkRest(host, dark, may) {
  const R = makeDarkRest({dark, may, log: host.log, ears: !(host.ARG && host.ARG.offscreen) || !!process.env.ULTRA_EARS_DEV, ...(process.env.ULTRA_EARS_DEV ? {DEV: process.env.ULTRA_EARS_DEV, SYS: process.env.ULTRA_EARS_SYS || process.env.ULTRA_EARS_DEV} : {}), look: () => { strike(); if (host.tickNow) host.tickNow(); }});
  process.on('exit', R.up); if (host.onFinish) host.onFinish.push(R.up); return R; }
/** a computer that looks at this screen (ultra_watch.mjs): it wants pictures, so nothing rests */
export const watched = (run = process.env.ULTRA_RUN_ROOT || '/run', now = Date.now()) => { try { return Math.abs(now - statSync(path.join(process.env.ULTRA_LINK_SCREEN || path.join(run, 'r36-link/screen'), 'want.json')).mtimeMs) < 15e3; } catch { return false; } };
