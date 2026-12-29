// Checked-against: ultra_net.mjs (connectWs, host, join, nearby, play, the hand-over), each game's shell/net.mjs connectRoom (new WebSocket(<rooms server>/ws?op=...)), settings/profiles.mjs isKid. 24 Dec 2026
// KIDS IS ON: A CHILD PLAYS WITH WHO SITS BESIDE THEM (25 Dec 2026): two players on this console, which never comes here, and one more console at the other end of a cable. Nothing else is opened or joined: not online, not on
// the same Wi-Fi, not on a console's own small Wi-Fi. A room at the cable is taken only from a console that serves it to the cable alone (kid=1 below, ultra_net_server.mjs), so nobody from a Wi-Fi can be in it.
// Asked again at every try, so Kids turned on meanwhile holds
import {performance, setTimeout} from './ultra_realtime.mjs';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {networkInterfaces} from './ultra_netcards.mjs';
import {isKid} from './settings/profiles.mjs';
export const isRoom = u => { try { const q = new URL(String(u)); return /\/ws$/.test(q.pathname) && /^(host|join|open)$/.test(q.searchParams.get('op') || ''); } catch { return false; } };
export const cableIp = () => { if (process.env.ULTRA_CABLE_IP) return process.env.ULTRA_CABLE_IP; for (const l of Object.values(networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && a.address.startsWith('10.77.0.')) return a.address; return ''; };
/** a CONSOLE is at the other end (usb-drive.sh says so in /run/r36-cable; with a computer there it says nothing). ULTRA_CABLE_IP stands in for it in tests */
export const cableIn = () => { if (process.env.ULTRA_CABLE_IP) return true; try { return !!readFileSync(process.env.R36_CABLE_FLAG || '/run/r36-cable', 'utf8').trim() && !!cableIp(); } catch { return false; } };
export const kidsHere = host => { try { return isKid(process.env.ULTRA_STATE_ROOT || path.join(host.HERE || '.', 'state')); } catch { return true; } };
/** no room at all just now: Kids is on and no console is at the end of a cable */
export const roomsShut = host => kidsHere(host) && !cableIn();
/** the address to open, or '' when a child may not: the cable's room server, or this console's own that serves the cable */
export const roomFor = (host, u) => { const url = String(u); if (!kidsHere(host)) return url; if (!cableIn() || !isRoom(url)) return ''; const q = new URL(url); if (!/^(10\.77\.0\.\d{1,3}|127\.0\.0\.1)$/.test(q.hostname)) return ''; q.searchParams.set('kid', '1'); return q.href; };
const say = (host, G) => { host.log && host.log('net: Kids is on, no line to other players opened');
  try { host.system && host.system.toast && host.system.toast(G.ultraT ? G.ultraT('tog.why.kid') : 'Online play is off in Kids mode. Play on this console or by cable.', '#ffce41', 4000); } catch {} };
/** the account a game's own online menu gets while Kids is on. That menu shuts every door to a child with no account, the cable's too; so while a console is at the end of the cable this one says there is an account. It names nobody and holds no key,
 *  and its address answers nothing: whatever asks for friends or a room by the internet fails, and what opens a line is asked by guardRooms, which lets the cable through and nothing else. No cable: no account, and the menu says playing online is off */
export const cableAccount = () => ({get base() { return cableIn() ? 'http://127.0.0.1:9' : ''; }, get token() { return cableIn() ? 'cable' : ''; }, relay: null, profile: ''});
/** throws, and says why on the screen, when a child may not. cable: true for what may go over the cable */
export function askGrownup(host, G = globalThis, cable = false) { if (cable ? !roomsShut(host) : !kidsHere(host)) return; say(host, G); throw new Error('kid'); }
/** a line that never opened, as a server that cannot be reached looks to a game: error, then close, a moment later. It never touches the network */
class Shut extends EventTarget { constructor(u) { super(); this.url = u; this.readyState = 0; this.bufferedAmount = 0; this.extensions = this.protocol = ''; this.binaryType = 'blob'; this.onopen = this.onmessage = this.onerror = this.onclose = null;
    setTimeout(() => { if (this.readyState === 3) return; this.readyState = 3; this.#tell('error', {}); this.#tell('close', {code: 1006, reason: 'kid', wasClean: false}); }, 0); }
  #tell(type, more) { const e = new Event(type); for (const k in more) Object.defineProperty(e, k, {value: more[k], enumerable: true}); try { if (typeof this['on' + type] === 'function') this['on' + type](e); } finally { this.dispatchEvent(e); } }
  send() { if (this.readyState === 0) throw new Error('InvalidStateError'); } close() { this.readyState = 3; } }
/** EVERY line a game opens by itself is asked too, whatever its address: our rooms server (BLACKLINE, Lantern League by their 4 letters) and a server of the game's own (Glam to Slam's) alike. The runtime needs none in a game:
 *  the live line belongs to the store service. The address is read once, so what was asked about is what is opened */
export function guardRooms(host, G = globalThis) { const W = G.WebSocket; if (!W || W.__asks) return; let last = -1e9;
  const Asked = class extends W { constructor(u, ...a) { let url = String(u); const to = roomFor(host, url); if (!to) { if (isRoom(url)) askGrownup(host, G); const n = performance.now(); if (n - last > 30e3) { last = n; say(host, G); } return new Shut(url); } url = to; super(url, ...a); const L = host.lines || (host.lines = new Set()); L.add(this); this.addEventListener('close', () => L.delete(this)); } };   /* (lines: which are open now; a game in a room with others keeps its clock under the Home card, ultra-run.mjs standStill) */ Asked.__asks = true;   /* (a game that tries again and again: told twice a minute at most) */
  Object.defineProperty(G, 'WebSocket', {value: Asked, configurable: true, writable: true}); }
