// Checked-against: ultra_gameclock.mjs, ultra-run.mjs (the swap just before a game's page runs), 26 Dec 2026; every module that sets a clock under a second, 29 Dec 2026.
// THE RUNTIME'S OWN CLOCK. A game's performance.now and timers stand still under the Home card (ultra_gameclock.mjs), so in a game's process the bare names are the game's. Every module of the runtime that reads a clock or sets a
// timer imports it from here: the card, the watchers, the save writer and the network go on. The one that does not on purpose: ultra_audio.mjs (the end of a sound is on the game's clock, as the sound itself stops). gameclock.test.mjs looks.
export {performance} from 'node:perf_hooks';
// (asked for at each call, so that a test's pretended time, t.mock.timers, reaches the runtime's modules as it did when they used the bare names)
import T from 'node:timers'; import net from 'node:net';
// (29 Dec 2026, for every program of ours that asks the network: node gives an address a quarter of a second to answer and then drops it for the next one. Behind busy Wi-Fi an answer took 0.2 to 2.8 s on an R36 Ultra, so good addresses were dropped one after the other)
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2500);
export const setTimeout = (...a) => T.setTimeout(...a), clearTimeout = h => { if (h instanceof Beat) h.close(); else T.clearTimeout(h); }, setImmediate = (...a) => T.setImmediate(...a), clearImmediate = h => T.clearImmediate(h);
// THE SHORT CLOCKS CAN REST (29 Dec 2026, read on an R36 Ultra: dark at its menu it woke 232 times a second and used 25 to 30 % of a processor for nothing, the same as with the screen on. No picture was made; some fifteen clocks of 10 to 100 ms
// went on looking at buttons, sticks and small files). Every clock under a second is a beat: rest(1000) lets all of them strike once a second, together, and rest(0) gives each its own time back at once. strike() is one look of all of
// them now. The longer clocks and every single wait go on as they are. ultra_dark_rest.mjs says when
const QUICK = 1000, beats = new Set(); let slow = 0;
class Beat {
  constructor(f, ms, a) { this.f = f; this.ms = ms; this.a = a; this.holds = true; this.t = null; beats.add(this); this.arm(); }
  arm() { T.clearInterval(this.t); this.t = T.setInterval(this.f, Math.max(this.ms, slow), ...this.a); if (!this.holds && this.t.unref) this.t.unref(); return this; }
  ref() { this.holds = true; if (this.t.ref) this.t.ref(); return this; }
  unref() { this.holds = false; if (this.t.unref) this.t.unref(); return this; }
  hasRef() { return beats.has(this) && this.holds; }
  refresh() { return beats.has(this) ? this.arm() : this; }
  close() { beats.delete(this); T.clearInterval(this.t); return this; }
}
export const setInterval = (f, ms, ...a) => ms < QUICK ? new Beat(f, ms, a) : T.setInterval(f, ms, ...a), clearInterval = h => { if (h instanceof Beat) h.close(); else T.clearInterval(h); };
/** ms: from now on every short clock strikes only so often; 0: each has its own time again */
export const rest = ms => { if (ms === slow) return; const was = slow; slow = ms; for (const b of beats) if (b.ms < Math.max(was, ms)) b.arm(); };
export const resting = () => slow;
/** one look of every clock that rests, now (a fault goes the way it goes from a clock) */
export const strike = () => { for (const b of [...beats]) if (b.ms < slow && beats.has(b)) try { b.f(...b.a); } catch (e) { T.setImmediate(() => { throw e; }); } };
