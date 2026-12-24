// Checked-against: ultra_net.mjs (connectWs, host, join, nearby, play, the hand-over), each game's shell/net.mjs connectRoom (new WebSocket(<rooms server>/ws?op=...)), settings/profiles.mjs mayChange (kid mode, and
// the ten minutes a parent's PIN opens), ultra_trust.mjs grownup. 24 Dec 2026
// PLAYING WITH OTHER CONSOLES IS A GROWN-UP'S YES. In kid mode, with no parent's PIN given, no room is opened and none is joined: online, on the same Wi-Fi, on the console's own small Wi-Fi or by cable.
// Asked again at every try, so kid mode turned on meanwhile holds. Two players on one console never come here.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {mayChange} from './settings/profiles.mjs';
export const isRoom = u => { try { const q = new URL(String(u)); return /\/ws$/.test(q.pathname) && /^(host|join|open)$/.test(q.searchParams.get('op') || ''); } catch { return false; } };
export function roomsShut(host) { const st = process.env.ULTRA_STATE_ROOT || path.join(host.HERE || '.', 'state'); let kid = null;
  // (settings that are there and cannot be read: whether Kid mode is on is not known, so it counts as on)
  try { kid = (JSON.parse(readFileSync(process.env.ULTRA_SETTINGS || path.join(st, 'settings.json'), 'utf8')).access || {}).kid; } catch (e) { if (e.code !== 'ENOENT') kid = 'on'; } return !mayChange(st, kid); }
const say = (host, G) => { host.log && host.log('net: a child is playing, no line to other players opened');
  try { host.system && host.system.toast && host.system.toast(G.ultraT ? G.ultraT('tog.why.kid') : 'Ask a grown-up to turn on playing online', '#ffce41', 4000); } catch {} };
/** throws, and says why on the screen, when a child is playing with no parent's yes */
export function askGrownup(host, G = globalThis) { if (!roomsShut(host)) return; say(host, G); throw new Error('kid'); }
/** a line that never opened, as a server that cannot be reached looks to a game: error, then close, a moment later. It never touches the network */
class Shut extends EventTarget { constructor(u) { super(); this.url = u; this.readyState = 0; this.bufferedAmount = 0; this.extensions = this.protocol = ''; this.binaryType = 'blob'; this.onopen = this.onmessage = this.onerror = this.onclose = null;
    setTimeout(() => { if (this.readyState === 3) return; this.readyState = 3; this.#tell('error', {}); this.#tell('close', {code: 1006, reason: 'kid', wasClean: false}); }, 0); }
  #tell(type, more) { const e = new Event(type); for (const k in more) Object.defineProperty(e, k, {value: more[k], enumerable: true}); try { if (typeof this['on' + type] === 'function') this['on' + type](e); } finally { this.dispatchEvent(e); } }
  send() { if (this.readyState === 0) throw new Error('InvalidStateError'); } close() { this.readyState = 3; } }
/** EVERY line a game opens by itself is asked too, whatever its address: our rooms server (BLACKLINE, Lantern League by their 4 letters) and a server of the game's own (Glam to Slam's) alike. The runtime needs none in a game:
 *  the live line belongs to the store service. The address is read once, so what was asked about is what is opened */
export function guardRooms(host, G = globalThis) { const W = G.WebSocket; if (!W || W.__asks) return; let last = -1e9;
  const Asked = class extends W { constructor(u, ...a) { const url = String(u); if (roomsShut(host)) { if (isRoom(url)) askGrownup(host, G); const n = performance.now(); if (n - last > 30e3) { last = n; say(host, G); } return new Shut(url); } super(url, ...a); } }; Asked.__asks = true;   /* (a game that tries again and again: told twice a minute at most) */
  Object.defineProperty(G, 'WebSocket', {value: Asked, configurable: true, writable: true}); }
