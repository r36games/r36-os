// Checked-against: ultra_watchdog.mjs (reads childPids from its own thread), ultra_wifiscan.mjs (the Wi-Fi scan helpers).
// THE MENU'S HELPER PROCESSES (17 Dec 2026, on the R36 Ultra, 0.3.4: Settings > Wi-Fi > Look again, the console got hot and froze).
// Every helper the menu starts through run() gets its own process group, so a timeout or the watchdog ends the whole group (the
// shell and every wpa_cli under it), never only the shell while its children carry on. The group ids sit in a shared array, so the
// watchdog thread can end them even while the menu's own thread is stuck.
import {setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {spawn} from 'node:child_process';

const SLOTS = 32;
export const childPids = new Int32Array(new SharedArrayBuffer(SLOTS * 4));
const put = pid => { for (let i = 0; i < SLOTS; i++) if (Atomics.compareExchange(childPids, i, 0, pid) === 0) return; };
const drop = pid => { for (let i = 0; i < SLOTS; i++) Atomics.compareExchange(childPids, i, pid, 0); };
export const killGroup = (pid, sig = 'SIGKILL') => { if (!pid) return false; try { process.kill(-pid, sig); return true; } catch { return false; } };   /* (the group only: a bare pid may be reused) */
export const groupAlive = pid => { if (!pid) return false; try { process.kill(-pid, 0); return true; } catch { return false; } };
export function killAll() { let n = 0; for (let i = 0; i < SLOTS; i++) { const p = Atomics.exchange(childPids, i, 0); if (p) { killGroup(p); n++; } } return n; }
export const live = () => [...childPids].filter(Boolean);

// run(cmd, args, {timeoutMs}) -> Promise<{code, out, err, timedOut, pid}>: never blocks the caller's thread. On the timeout the group is
// killed and the promise answers at once, even if a process is stuck in the kernel (a wedged driver) and cannot die yet.
export function run(cmd, args, {timeoutMs = 10000, env} = {}) {
  return new Promise(res => {
    let ch; try { ch = spawn(cmd, args, {detached: true, stdio: ['ignore', 'pipe', 'pipe'], env}); } catch (e) { return res({code: -1, out: '', err: String(e.message), timedOut: false, pid: 0}); }
    const pid = ch.pid || 0; if (pid) put(pid);
    let out = '', err = '', done = false;
    const end = (code, timedOut = false) => { if (done) return; done = true; clearTimeout(T); if (timedOut) killGroup(pid); drop(pid); res({code, out, err, timedOut, pid}); };
    const T = setTimeout(() => end(null, true), timeoutMs);
    ch.stdout.on('data', d => { if (out.length < 1e5) out += d; }); ch.stderr.on('data', d => { if (err.length < 1e4) err += d; });
    ch.on('error', e => { err += e.message; end(-1); });
    ch.on('close', code => { killGroup(pid); end(code); });   /* (anything the shell left behind in its group goes with it) */
  });
}
