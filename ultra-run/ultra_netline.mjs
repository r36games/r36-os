// Checked-against: ultra_system.mjs (toast, the note that a look at the radio in play held a game 3 to 8 ms), ultra_settings.mjs (a game's WebSocket), ultra_net.mjs (rooms with friends), ultra_wifi_state.mjs. 25 Dec 2026.
// WI-FI DROPS WHILE SOMETHING ONLINE IS ON: one line, and one when it is back. Nothing online, nothing said.
//   use(k, fn)   somebody who may be online: fn() is true while they are. A game's sockets and rooms are counted by open(url) -> a function that ends it
// The look is one small file of the kernel's (operstate), every 3 s, and only while something is online: no program started, nothing in a game that plays alone.
import {setInterval} from './ultra_realtime.mjs';
import {readFileSync} from 'node:fs'; import {networkInterfaces} from './ultra_netcards.mjs'; import {pickRadio} from './ultra_wifi_state.mjs';
const NET = '/sys/class/net/', rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
/** this console itself, or a cable, or two consoles side by side: not the internet */
export const near = url => { try { const h = new URL(String(url)).hostname; return /^(localhost|127\.|10\.77\.|\[::1\])/.test(h); } catch { return true; } };
/** {say(up), up() -> true | false | null (no radio), now, every: 0 no clock of its own} */
export function netLine({say, up, now = Date.now, every = 3000}) { const uses = new Map(), open1 = new Set(); let down = 0, lost = 0, last = -1e9;
  const on = () => { if (open1.size) return true; for (const f of uses.values()) try { if (f()) return true; } catch {} return false; };
  const tick = () => { const t = now(); if (on()) last = t; if (!lost && t - last > 9000) { down = 0; return; }   /* (a socket that closed because the line went: 9 s) */
    const u = up(); if (u === null) return; if (!lost) { down = u ? 0 : down + 1; if (down >= 2) { lost = t; down = 0; say(false); } return; }   /* (seen twice: a radio that changes channel is no drop) */
    if (u) { lost = 0; if (on()) last = t; say(true); } else if (t - lost > 15 * 60e3) lost = 0; };   /* (a quarter of an hour on, nobody waits for it) */
  if (every) setInterval(tick, every).unref?.();
  return {tick, use: (k, f) => { uses.set(k, f); }, open: url => { if (near(url)) return () => {}; const k = {}; open1.add(k); return () => open1.delete(k); }, lost: () => !!lost}; }
let card = '';
/** the console's own radio. file (tests): a file that says up or down */
export function radioUp(file = process.env.ULTRA_NETLINE_FILE) { if (file) { const s = rd(file); return s ? s === 'up' : null; }
  if (!card || rd(NET + card + '/operstate') !== 'up') card = pickRadio(); if (!card) return null;   /* (another radio may be the connected one: a Wi-Fi stick) */
  if (rd(NET + card + '/operstate') !== 'up') return false; return (networkInterfaces()[card] || []).some(a => a.family === 'IPv4'); }
