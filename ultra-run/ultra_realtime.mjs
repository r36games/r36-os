// Checked-against: ultra_gameclock.mjs, ultra-run.mjs (the swap just before a game's page runs), 26 Dec 2026.
// THE RUNTIME'S OWN CLOCK. A game's performance.now and timers stand still under the Home card (ultra_gameclock.mjs), so in a game's process the bare names are the game's. Every module of the runtime that reads a clock or sets a
// timer imports it from here: the card, the watchers, the save writer and the network go on. The one that does not on purpose: ultra_audio.mjs (the end of a sound is on the game's clock, as the sound itself stops). gameclock.test.mjs looks.
export {performance} from 'node:perf_hooks';
// (asked for at each call, so that a test's pretended time, t.mock.timers, reaches the runtime's modules as it did when they used the bare names)
import T from 'node:timers';
export const setTimeout = (...a) => T.setTimeout(...a), clearTimeout = h => T.clearTimeout(h), setInterval = (...a) => T.setInterval(...a), clearInterval = h => T.clearInterval(h), setImmediate = (...a) => T.setImmediate(...a), clearImmediate = h => T.clearImmediate(h);
