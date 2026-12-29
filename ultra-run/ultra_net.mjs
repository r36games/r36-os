// Checked-against: ultra_net_server.mjs (the room server this talks to: on the server as the online relay, or inside the console
// that hosts a LAN room), ultra-run.mjs (host.HERE, host.launchGame, the player's name in ultra_settings.mjs) and
// kit/MAKING-A-GAME.md ("Multiplayer"). 12 Dec 2026.
// Ultra Net: the console's one networking door for games, window.ultraNet. The console gives rooms, a room list (LAN and
// online), names, ready-up, the version check and the hand-over from the lobby to the game; each game does its own sync
// on top, with the helpers at the end (host snapshots with interpolation, input delay, a shared clock).
//   ultraNet.list()                       -> [{code, game, name, players, max, ver, where: 'lan'|'online', ok, why}]
//   ultraNet.host({game, maxPlayers, name, mode, where})   -> room          ultraNet.join(code | listEntry) -> room
//   ultraNet.send(seat, bytes, {reliable}) ultraNet.broadcast(bytes, {reliable})   (bytes: Uint8Array / ArrayBuffer, <= 1 KB)
//   ultraNet.on('message'|'join'|'leave'|'room'|'launch'|'error'|'connected'|'lost', fn)
//   ultraNet.players  ultraNet.isHost  ultraNet.seat  ultraNet.room  ultraNet.ping  ultraNet.now()  ultraNet.inRoom
//   ultraNet.ready(v)  ultraNet.launch(game, query) (host: every console starts the game)  ultraNet.leave()
// "Unreliable" messages are dropped, not queued, when the link is backed up (more than 2 KB waiting): the newest state wins.
// Everything travels over one TCP WebSocket with no delay on small writes, so nothing arrives out of order.
import {setTimeout, clearTimeout, setInterval, setImmediate} from './ultra_realtime.mjs';
import {oneTile, notes} from './ultra_onetile.mjs';
import {title} from './kit/shell/names.mjs';
import {roomsShut, askGrownup, guardRooms, roomFor, kidsHere, cableIn, cableIp} from './ultra_kidnet.mjs';
import {forKids} from './settings/profiles.mjs';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import dgram from 'node:dgram';
import crypto from 'node:crypto';
import path from 'node:path';
import {readFileSync, writeFileSync, existsSync, unlinkSync, realpathSync, readdirSync} from 'node:fs';
import {networkInterfaces} from './ultra_netcards.mjs';
import {execFile} from 'node:child_process';
import {startRoomServer, LAN_PORT, LAN_BEACON_PORT, WEB_PORT} from './ultra_net_server.mjs';
import {qr} from './settings/transfer.mjs';   // (the one QR maker: Transfer files and the nearby phone codes)

const MAX_MSG = 1024, BACKLOG = 2048;

// ---- a small WebSocket client over a plain socket (Node 20 has none built in; this one also turns Nagle off) ----
function connectWs(url, {timeout = 4000} = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), key = crypto.randomBytes(16).toString('base64');
    const secure = u.protocol === 'wss:';   // (13 Dec: the cloud relay wss://net.r36sgames.com is TLS)
    const sock = secure ? tls.connect({host: u.hostname, port: +u.port || 443, servername: u.hostname}) : net.connect({host: u.hostname, port: +u.port || 80}); sock.setNoDelay(true);
    const to = setTimeout(() => { sock.destroy(); reject(new Error('timed out')); }, timeout);
    let buf = Buffer.alloc(0), up = false;
    const ws = {onmessage: null, onclose: null, open: false,
      send(op, payload) { if (!ws.open) return false; const n = payload.length, mask = crypto.randomBytes(4);
        const h = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : Buffer.from([0x80 | op, 0x80 | 126, n >> 8, n & 255]);
        const out = Buffer.allocUnsafe(h.length + 4 + n); h.copy(out); mask.copy(out, h.length); for (let i = 0; i < n; i++) out[h.length + 4 + i] = payload[i] ^ mask[i & 3];
        sock.write(out); return true; },
      text(s) { return ws.send(1, Buffer.from(s, 'utf8')); }, bin(b) { return ws.send(2, b); },
      get buffered() { return sock.writableLength; },
      close() { if (ws.open) { try { ws.send(8, Buffer.alloc(0)); } catch {} } ws.open = false; sock.end(); setTimeout(() => sock.destroy(), 300).unref(); }};
    sock.on(secure ? 'secureConnect' : 'connect', () => sock.write('GET ' + u.pathname + u.search + ' HTTP/1.1\r\nHost: ' + u.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n'));
    sock.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d;
      if (!up) { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; const head = buf.subarray(0, i).toString();
        if (!/^HTTP\/1\.1 101/.test(head)) { clearTimeout(to); sock.destroy(); reject(new Error('refused')); return; }
        up = true; ws.open = true; ws.line = globalThis.__ultraNetLine ? globalThis.__ultraNetLine.open(url) : null; buf = buf.subarray(i + 4); clearTimeout(to); resolve(ws); setImmediate(pump); return; }   // (frames that came with the answer wait until the caller has its handler on)
      pump(); });
    const pump = () => { while (buf.length >= 2) { const op = buf[0] & 15; let n = buf[1] & 127, o = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { sock.destroy(); return; }
        if (buf.length < o + n) return; const data = Buffer.from(buf.subarray(o, o + n)); buf = buf.subarray(o + n);
        if (op === 8) { ws.close(); return; } if (op === 9) { ws.send(10, data); continue; }
        if ((op === 1 || op === 2) && ws.onmessage) ws.onmessage(data, op === 1); } };
    let gone = false; const end = () => { if (gone) return; gone = true; clearTimeout(to); ws.open = false; if (ws.line) ws.line(); if (!up) reject(new Error('could not connect')); else if (ws.onclose) ws.onclose(); };
    sock.on('close', end); sock.on('error', end);
  });
}

const getJson = (url, ms = 1500) => new Promise(res => { const r = (url.startsWith('https:') ? https : http).get(url, {timeout: ms}, s => { let b = ''; s.on('data', d => b += d); s.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); });
  r.on('timeout', () => r.destroy()); r.on('error', () => res(null)); });

// the release this console runs: a game only joins a room made on the same release (VERSION beside the runtime's slot)
export function releaseVersion(here) {
  if (process.env.ULTRA_NET_VERSION_FILE) try { return readFileSync(process.env.ULTRA_NET_VERSION_FILE, 'utf8').trim(); } catch {}
  let d; try { d = realpathSync(here); } catch { d = here; }
  for (let i = 0; i < 3; i++) { for (const f of ['VERSION', 'ultra-release.json']) { const p = path.join(d, f); if (existsSync(p)) try { const t = readFileSync(p, 'utf8').trim(); return f === 'VERSION' ? t : (JSON.parse(t).version || 'dev'); } catch {} } d = path.dirname(d); }
  return 'dev';
}
const lanIp = () => { for (const [n, list] of Object.entries(networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal && !/^(docker|br-|tailscale|veth)/.test(n)) return a.address; return ''; };

// THE ONE SWITCH for playing nearby with no router (29 Dec 2026). Off until the run between two real consoles has passed (open, find, join, play, leave, the home Wi-Fi back): then this word becomes true and nothing else changes. Even then it is offered only
// where the radio itself says it can make a network (nearby.sh able). Off, no word of it is on any screen and nothing here touches the Wi-Fi. For that run: /run/r36-nearby-try, gone with the next start; ULTRA_NEARBY_PLAY=1 in tests.
// The play cable and games on the same Wi-Fi do not use it
const NEARBY_PLAY = false, nearbyWanted = () => NEARBY_PLAY || process.env.ULTRA_NEARBY_PLAY === '1' || existsSync('/run/r36-nearby-try');
// Nearby play (net/nearby.sh): a console that starts a nearby game is 192.168.77.1 on its own small Wi-Fi network and runs the
// room server; on that network every console, the starter too, finds rooms and the relay there, so games need no change.
const NEARBY = '192.168.77.1', NEARBY_SH = process.env.ULTRA_NEARBY_SH || new URL('./net/nearby.sh', import.meta.url).pathname;   // (tests: a stand-in script)
const onNearby = () => process.env.ULTRA_NEARBY === '1' || lanIp().startsWith('192.168.77.');   // (ULTRA_NEARBY=1 stands in for the network in tests, as ULTRA_CABLE_IP does for the cable)
// (through sh: the files of a card are not marked to be run. What went wrong is one line of the log, a script that is not there too)
const sh = (...a) => new Promise((res, rej) => execFile('sh', [NEARBY_SH, ...a], {timeout: 30000}, (e, out, err) => { if (!e) return res(String(out).trim()); console.log('[ultra-net] nearby ' + a[0] + ': ' + (String(err || '').trim().split('\n').pop() || e.message).slice(0, 160)); rej(new Error('nearby')); }));
let ABLE = false, asked = null; const nearbyCan = () => !nearbyWanted() ? Promise.resolve(false) : (asked ||= sh('able').then(() => (ABLE = true), () => false)), nearbyAble = () => { nearbyCan(); return ABLE && nearbyWanted(); };   // (the radio is asked once)
// Cable play (usb-drive.sh in the image): two consoles joined by a USB-C cable are 10.77.0.1 (the one where the player chose Play
// over cable; it runs the room server) and 10.77.0.2. On the cable both find rooms and the relay at 10.77.0.1, as nearby play does
// on its own Wi-Fi, so games need no change. It works on a console with no Wi-Fi too (the R36S). ULTRA_CABLE_IP stands in for the link.
export const CABLE = process.env.ULTRA_CABLE_HOST || '10.77.0.1';   // (the end that serves the rooms; ULTRA_CABLE_HOST stands in for it in tests)
export {cableIp};

export function mountNet(host) {
  const {G, log} = host, HERE = host.HERE, STATE = process.env.ULTRA_STATE_ROOT || path.join(HERE, 'state'), SESSION = path.join(STATE, 'net-session.json');
  const V = host.ARG.verbose ? (...a) => log('net:', ...a) : () => {};
  const VERSION = releaseVersion(HERE);
  const relays = () => { if (onNearby()) return ['ws://' + NEARBY + ':' + LAN_PORT]; if (cableIp()) return ['ws://' + CABLE + ':' + LAN_PORT]; const env = process.env.ULTRA_NET_RELAY; if (env) return env.split(',').filter(Boolean);
    try { return [].concat(JSON.parse(readFileSync(path.join(STATE, 'net.json'), 'utf8')).relay || []); } catch { return []; } };
  const lanHosts = () => String(process.env.ULTRA_NET_LAN || (G.ultraSettings && G.ultraSettings.get('network.lanHost')) || '').split(',').map(h => h.trim().replace(/[^\w.:-]/g, '')).filter(Boolean).concat(onNearby() ? [NEARBY] : []).concat(cableIp() && cableIp() !== CABLE ? [CABLE] : []);
  const subs = {}; const emit = (ev, ...a) => { for (const f of subs[ev] || []) try { f(...a); } catch (e) { host.fault ? host.fault(e) : log('net: handler', e); } };
  let ws = null, room = null, seat = -1, token = '', url = '', lanServer = null, where = '', pingMs = 0, clockOff = 0, clockBest = 1e9, pingT = 0, wanted = false, reconnectT = 0;
  const stats = {up: 0, down: 0, upMsgs: 0, downMsgs: 0, dropped: 0, t0: Date.now()};
  const available = () => !!cableIp() || (process.env.ULTRA_NOWIFI !== '1' && !!lanIp());
  const myName = () => String((G.ultraSettings && G.ultraSettings.get('network.name')) || process.env.ULTRA_NET_NAME || 'PLAYER').toUpperCase().slice(0, 12);

  const onText = m => {
    if (m.t === 'welcome') { seat = m.seat; token = m.token; setRoom(m.room); emit('connected', {seat, room}); }
    else if (m.t === 'room') setRoom(m.room);
    else if (m.t === 'pong') { const now = Date.now(), rtt = now - m.c; pingMs = pingMs ? pingMs * .7 + rtt * .3 : rtt;
      if (rtt <= clockBest * 1.5 + 2) { clockBest = Math.min(clockBest, rtt); clockOff = clockOff && Math.abs(m.s + rtt / 2 - now - clockOff) < 50 ? clockOff * .8 + (m.s + rtt / 2 - now) * .2 : m.s + rtt / 2 - now; } }
    else if (m.t === 'launch') emit('launch', {game: m.game, query: m.query});
    else if (m.t === 'error') { V('error', m.why); wanted = false; emit('error', m.why); } };
  const setRoom = r => { const before = new Map((room ? room.players : []).map(p => [p.seat, p])); room = r;
    for (const p of r.players) { const b = before.get(p.seat); if (!b || (!b.on && p.on)) { if (p.seat !== seat) emit('join', p); } before.delete(p.seat); }
    for (const p of before.values()) emit('leave', p);
    emit('room', r); };
  const ask = (cable = false) => askGrownup(host, G, cable);   // (Kids on: no room is opened or joined by any way below, but at the cable: ultra_kidnet.mjs)
  const open = async (u, q) => { const to = roomFor(host, u + (u.endsWith('/') ? '' : '/') + 'ws?' + new URLSearchParams(q)); if (!to) ask();
    const s = await connectWs(to);
    return new Promise((res, rej) => { let done = false;
      s.onmessage = (d, isText) => { if (isText) { let m; try { m = JSON.parse(d.toString('utf8')); } catch { return; }
          if (!done && (m.t === 'welcome' || m.t === 'error')) { done = true; if (m.t === 'error') { rej(new Error(m.why)); s.close(); return; } ws = s; url = u; onText(m); res(); return; }
          onText(m); }
        else { stats.down += d.length; stats.downMsgs++; if (d.length > 1) emit('message', d[0], d.subarray(1)); } };
      s.onclose = () => { if (!done) { done = true; rej(new Error('closed')); return; } if (ws !== s) return; ws = null; emit('lost'); if (wanted) retry(); };
      setTimeout(() => { if (!done) { done = true; s.close(); rej(new Error('no answer')); } }, 4000); }); };
  const retry = () => { if (reconnectT || !room) return; const t0 = Date.now();
    const go = () => { reconnectT = 0; if (!wanted || ws) return;
      open(url, {op: 'join', code: room.code, game: room.game, ver: VERSION, name: myName(), token}).then(() => V('back in room', room.code), () => { if (Date.now() - t0 < 30000) reconnectT = setTimeout(go, 700); else emit('error', 'gone'); }); };
    reconnectT = setTimeout(go, 300); };
  // a ping a second: round trip and the shared clock (the room server's)
  pingT = setInterval(() => { if (ws) ws.text(JSON.stringify({t: 'ping', c: Date.now(), rtt: Math.round(pingMs)})); }, 1000); pingT.unref();

  const startLan = async restore => {
    // (with a console at the end of the cable the rooms here are the cable's alone: a child may be at either end, and nobody on a Wi-Fi may come in. A server from before the cable went in, with nobody in a room, is made again)
    const cable = cableIn(); if (lanServer && lanServer.cable !== cable && !(room && ws)) { lanServer.close(); lanServer = null; await new Promise(r => setTimeout(r, 50)); }
    if (!lanServer) { lanServer = startRoomServer({port: LAN_PORT, bind: cable ? ['127.0.0.1', cableIp()].filter((a, i, l) => l.indexOf(a) === i) : ['0.0.0.0'], cable, lan: true, log: (...a) => V(...a), restore}); await lanServer.ready; }
    // a phone on the nearby Wi-Fi or a cable has no internet: this console serves the games that play together, the same web
    // games, at http://<this console>:8080/<game>/ while the room server runs here (ultra_net_server.mjs serveFiles; tests may
    // listen elsewhere with ULTRA_NET_WEB_PORT behind a stand-in network, the address shown stays :8080)
    if ((onNearby() || cableIp() === CABLE) && !lanServer.files && !kidsHere(host)) await lanServer.serveFiles({port: +process.env.ULTRA_NET_WEB_PORT || WEB_PORT, list: () => api.games(), dirOf: id => gameDir(id)}).catch(e => log('net: files', e.message)); };
  const gameDir = id => { const g = api.games().find(x => x.id === id); if (!g) return null;
    for (const d of [path.join(host.SITE, id), path.join(HERE, 'games', id)]) if (existsSync(path.join(d, 'index.html'))) return d; return null; };
  // what a phone needs, drawn by the lobby: the network, its password and the page, each as a QR code (WIFI: joins the network)
  const phone = (game = '') => { const ip = onNearby() ? NEARBY : cableIp() === CABLE ? CABLE : ''; if (!ip) return null; const url = 'http://' + ip + ':' + WEB_PORT + '/' + (game ? game + '/' : '');
    return {url, urlQr: qr(url)}; };

  const api = {
    get version() { return VERSION; }, get available() { return available(); }, get name() { return myName(); },
    get inRoom() { return !!room && !!ws; }, get shut() { return roomsShut(host); }, /** Kids is on: only the console at the other end of the cable */ get kids() { return kidsHere(host); }, get room() { return room; }, get seat() { return seat; }, get isHost() { return seat === 0; },
    get players() { return room ? room.players : []; }, get ping() { return Math.round(pingMs); }, get where() { return where; },
    now: () => Date.now() + clockOff,
    stats: () => { const s = (Date.now() - stats.t0) / 1000; return {...stats, secs: s, upBps: Math.round(stats.up / s), downBps: Math.round(stats.down / s)}; },
    resetStats: () => { Object.assign(stats, {up: 0, down: 0, upMsgs: 0, downMsgs: 0, dropped: 0, t0: Date.now()}); },
    on(ev, fn) { (subs[ev] = subs[ev] || []).push(fn); return () => { subs[ev] = subs[ev].filter(f => f !== fn); }; },
    async list({timeout = 1200} = {}) { if (roomsShut(host)) return [];
      if (cableIp() === CABLE) await startLan(null);   // (the cable's host console is the room server for both)
      const kids = kidsHere(host), out = [], seen = new Set(), one = onNearby() || !!cableIp();   // (nearby and cable: the lan and relay doors are the same room server, list a room once)
      const add = (r, w, u) => { if (kids && !(r.cable && /^ws:\/\/10\.77\.0\.|^ws:\/\/127\./.test(u))) return; const k = (one ? '' : w) + r.code; if (seen.has(k)) return; seen.add(k); out.push({...r, where: w, url: u, ok: r.ver === VERSION, why: r.ver === VERSION ? '' : 'update', players: r.players.length, who: r.players.filter(p => p.on !== false).map(p => p.name)}); };
      const lan = new Promise(res => { let s; try { s = dgram.createSocket({type: 'udp4', reuseAddr: true}); } catch { return res(); }
        s.on('message', (b, from) => { try { const r = JSON.parse(b.toString()); if (r.u === 'ultra-net') add(r, 'lan', 'ws://' + from.address + ':' + r.port); } catch {} });
        s.on('error', () => { try { s.close(); } catch {} res(); }); s.bind(LAN_BEACON_PORT, () => setTimeout(() => { try { s.close(); } catch {} res(); }, timeout)); });
      // (a console named in Settings, Network, LAN host: asked directly, for a Wi-Fi that does not pass broadcasts)
      const direct = Promise.all(lanHosts().map(async h => { const j = await getJson('http://' + h + ':' + LAN_PORT + '/rooms', timeout); if (j && j.rooms) for (const r of j.rooms) add(r, 'lan', 'ws://' + h + ':' + LAN_PORT); }));
      const online = Promise.all(relays().map(async u => { const j = await getJson(u.replace(/^ws/, 'http').replace(/\/$/, '') + '/rooms', timeout); if (j && j.rooms) for (const r of j.rooms) add(r, 'online', u); }));
      await Promise.all([lan, direct, online]); return out; },
    // the games on this console that play together ("multiplayer" in their ultra-game.json)
    // (room: the name a game has between consoles. A newer version in a folder of its own is the same game: ultra_onetile.mjs)
    games() { let out = []; const cfgOf = g => { for (const d of [path.join(host.SITE, g), path.join(HERE, 'games', g)]) try { return JSON.parse(readFileSync(path.join(d, 'ultra-game.json'), 'utf8')); } catch {} return null; };
      let names = []; try { names = readdirSync(host.SITE); } catch {}
      for (const g of names) { if (/[^\w.-]/.test(g)) continue;
        for (const d of [path.join(host.SITE, g), path.join(HERE, 'games', g)]) { let c; try { c = JSON.parse(readFileSync(path.join(d, 'ultra-game.json'), 'utf8')); } catch { continue; }
          if (c.multiplayer && c.menu !== false) out.push({id: g, name: c.name || g.toUpperCase(), color: c.color || '', tagline: c.tagline || '', multiplayer: c.multiplayer}); break; } }
      const state = process.env.ULTRA_STATE_ROOT || path.join(HERE, 'state'); if (kidsHere(host)) out = out.filter(g => forKids(cfgOf(g.id), path.join(host.SITE, g.id)));   // (the games the menu shows)
      return oneTile(out, cfgOf, notes(state)).map(g => ({...g, room: g.builtin || g.id, name: title(g.name)})).sort((a, b) => a.name < b.name ? -1 : 1); },
    /** a game that has servers of its own: it starts and goes onto the one the query names */
    play(game, query = '') { ask(); if (ws) api.leave(); log('net: starting', game, query); host.launchGame(game, query); },
    // nearby play: start() makes this console the network others join (returns {name, code}); scan() lists R36-* networks;
    // join(name, code) joins one; stop() goes back to normal Wi-Fi. On the network, list/host/join work as on any Wi-Fi.
    nearby: {
      get on() { return onNearby(); }, /** may it be offered here: the switch, and what the radio says */ get able() { return nearbyAble(); },
      async start() { ask(); if (!await nearbyCan()) throw new Error('nearby'); const [name, code, pass] = (await sh('start')).split(' '); await startLan(null);
        return {name, code, pass, wifiQr: qr('WIFI:T:WPA;S:' + name + ';P:' + pass + ';;'), ...phone()}; },
      async stop() { api.leave(); if (lanServer) lanServer.stopFiles(); await sh('stop'); },
      // the page and its QR for one game while this console runs the room server on a nearby network or a cable (else null)
      phone(game) { return lanServer && lanServer.files ? phone(game) : null; },
      async scan() { if (!await nearbyCan()) return []; return (await sh('scan')).split('\n').filter(n => /^R36-[A-Z]+$/.test(n)); },
      async join(name, code) { ask(); if (!await nearbyCan()) throw new Error('nearby'); if (!/^R36-[A-Z]+$/.test(name) || !/^\d{4}$/.test(String(code))) throw new Error('bad'); await sh('join', name, String(code));
        for (let i = 0; i < 40 && !onNearby(); i++) await new Promise(r => setTimeout(r, 250)); if (!onNearby()) { await sh('stop').catch(() => {}); throw new Error('nearby'); } } },   // (no address: back to the home Wi-Fi, never left between two)
    async relayUp() { for (const u of relays()) { const j = await getJson(u.replace(/^ws/, 'http').replace(/\/$/, '') + '/health', 1500); if (j && j.ok) return u; } return ''; },
    async host({game, maxPlayers = 4, name, mode = '', where: w = 'lan'} = {}) { ask(true); if (kidsHere(host)) w = cableIp() === CABLE ? 'lan' : 'online';   /* (both are the cable: this console's own server, or the one at the other end) */
      if (ws) api.leave(); wanted = true; where = w; if (cableIp() === CABLE) await startLan(null);
      const q = {op: 'host', game: (api.games().find(g => g.id === game) || {}).room || game, ver: VERSION, name: name || myName(), max: maxPlayers, mode};
      if (w === 'online') { const u = await api.relayUp(); if (!u) throw new Error('relay'); await open(u, q); }
      else { await startLan(null); await open('ws://127.0.0.1:' + LAN_PORT, q); }
      return room; },
    async join(target) { ask(true);
      if (ws) api.leave(); wanted = true;
      let e = typeof target === 'object' ? target : null;
      if (!e) { const code = String(target).toUpperCase(); e = (await api.list()).find(r => r.code === code);
        if (!e) { let why = 'gone'; for (const u of relays()) { try { where = 'online'; await open(u, {op: 'join', code, ver: VERSION, name: myName()}); return room; } catch (x) { if (x.message !== 'gone') why = x.message; } } throw new Error(why); } }   // (a room not listed, such as a full one: the relay says why)
      if (!e.ok && e.ver && e.ver !== VERSION) throw new Error('update');
      where = e.where; await open(e.url, {op: 'join', code: e.code, game: e.game, ver: VERSION, name: myName()}); return room; },
    leave() { wanted = false; clearTimeout(reconnectT); reconnectT = 0; if (ws) { ws.text(JSON.stringify({t: 'leave'})); ws.close(); } ws = null; room = null; seat = -1; token = '';
      if (lanServer) { lanServer.close(); lanServer = null; } try { unlinkSync(SESSION); } catch {} },
    ready(v = true) { if (ws) ws.text(JSON.stringify({t: 'ready', v: !!v})); },
    setState(v) { if (ws && seat === 0) ws.text(JSON.stringify({t: 'state', v})); },
    launch(game, query = '') { if (ws && seat === 0) ws.text(JSON.stringify({t: 'launch', game, query})); },
    open(v = true) { if (ws && seat === 0) ws.text(JSON.stringify({t: 'open', v: !!v})); },   // (14 Dec: the game takes players while it runs)
    // the lobby hands the room to the game: this console starts GAME in the same runtime process and rejoins with its seat
    go(name, query = '') { const game = (api.games().find(g => g.room === name) || {}).id || name;
      const s = {at: Date.now(), game, room: name, url: where === 'lan' && seat === 0 ? 'ws://127.0.0.1:' + LAN_PORT : url, where, seat, token, code: room && room.code,
        lan: lanServer && seat === 0 ? lanServer.snapshot(room.code) : null};
      writeFileSync(SESSION, JSON.stringify(s)); log('net: starting', game, 'in room', s.code, 'seat', seat);
      host.launchGame(game, query); },
    send(to, data, {reliable = true} = {}) { return sendTo(to, data, reliable); },
    broadcast(data, {reliable = true} = {}) { return sendTo(255, data, reliable); },
  };
  const sendTo = (to, data, reliable) => { if (!ws) return false;
    const b = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength);
    if (b.length > MAX_MSG) throw new Error('ultraNet: messages are 1 KB at most');
    if (!reliable && ws.buffered > BACKLOG) { stats.dropped++; return false; }
    const out = Buffer.allocUnsafe(b.length + 1); out[0] = to; out.set(b, 1); stats.up += out.length; stats.upMsgs++; return ws.bin(out); };

  // ---- the hand-over: a game started by the lobby rejoins its room by itself ----
  let session = null; try { session = JSON.parse(readFileSync(SESSION, 'utf8')); } catch {}
  if (session && (Date.now() - session.at > 120000 || session.game !== host.game || roomsShut(host))) session = null;
  api.session = session;
  api.joined = !session ? Promise.resolve(false) : (async () => { wanted = true; where = session.where; seat = session.seat; token = session.token;
    if (session.lan) await startLan(session.lan);
    room = {code: session.code, game: session.room || session.game, players: []};
    for (let i = 0; i < 40; i++) { try { await open(session.url, {op: 'join', code: session.code, game: session.room || session.game, ver: VERSION, name: myName(), token}); return true; } catch (e) { if (/update|gone|game/.test(e.message)) break; await new Promise(r => setTimeout(r, 500)); } }
    emit('error', 'gone'); return false; })();
  host.onFinish && host.onFinish.push(() => { if (ws) ws.close(); });

  Object.assign(api, helpers(api));
  G.ultraNet = api; log('net: ready, release', VERSION, session ? 'room ' + session.code + ' seat ' + session.seat : '');
  return api;
}

// ---- helpers a game builds its sync on ----
function helpers(net) {
  // Snapshots: keeps the last states of each player (or object) by the shared clock and gives the state at any moment:
  // between two snapshots it interpolates, past the newest it extrapolates by velocity for at most `extrapolate` ms.
  // A state is a flat array of numbers; `angles` lists the indices that wrap at +-PI, `quat` the start index of a quaternion.
  function snapshots({size = 16, extrapolate = 250, angles = [], quat = -1, vel = null} = {}) {
    const ring = new Map();
    return {
      push(id, t, state) { let r = ring.get(id); if (!r) ring.set(id, r = []); if (r.length && t <= r[r.length - 1].t) return; r.push({t, s: Array.from(state)}); if (r.length > size) r.shift(); },
      has: id => !!(ring.get(id) || []).length, ids: () => [...ring.keys()], drop: id => ring.delete(id), latest: id => { const r = ring.get(id); return r && r.length ? r[r.length - 1] : null; },
      sample(id, t, out = []) { const r = ring.get(id); if (!r || !r.length) return null;
        let a = r[0], b = null; for (let i = r.length - 1; i >= 0; i--) if (r[i].t <= t) { a = r[i]; b = r[i + 1] || null; break; }
        if (t <= r[0].t) { a = r[0]; b = null; }
        if (b) { const k = (t - a.t) / (b.t - a.t); for (let i = 0; i < a.s.length; i++) { let d = b.s[i] - a.s[i]; if (angles.includes(i)) d = Math.atan2(Math.sin(d), Math.cos(d)); out[i] = a.s[i] + d * k; }
          if (quat >= 0) slerp(a.s, b.s, quat, k, out); }
        else { for (let i = 0; i < a.s.length; i++) out[i] = a.s[i];
          if (vel) { const dt = Math.min(extrapolate, Math.max(0, t - a.t)) / 1000; for (let i = 0; i < vel.length; i += 2) out[vel[i]] += a.s[vel[i + 1]] * dt; } }
        return out; }}; }
  function slerp(a, b, o, k, out) { let ax = a[o], ay = a[o + 1], az = a[o + 2], aw = a[o + 3], bx = b[o], by = b[o + 1], bz = b[o + 2], bw = b[o + 3], d = ax * bx + ay * by + az * bz + aw * bw;
    if (d < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; d = -d; } let x = ax + (bx - ax) * k, y = ay + (by - ay) * k, z = az + (bz - az) * k, w = aw + (bw - aw) * k; const n = Math.hypot(x, y, z, w) || 1;
    out[o] = x / n; out[o + 1] = y / n; out[o + 2] = z / n; out[o + 3] = w / n; }

  // Authoritative host: the host calls write(view) `rate` times a second and its bytes go to everyone (unreliable: newest
  // wins); the others get read(view, hostTime) for each one, to push into snapshots() and draw `delay` ms in the past.
  function hostSync({rate = 15, write, read, delay = 100} = {}) {
    const buf = new ArrayBuffer(1024), dv = new DataView(buf); let acc = 0, last = 0;
    const off = net.on('message', (from, b) => { if (from !== 0 || net.isHost || b[0] !== 0xA1) return; const v = new DataView(b.buffer, b.byteOffset, b.byteLength); read(v, v.getFloat64(1, true), 9); });
    return {renderTime: () => net.now() - delay, stop: off,
      tick(dtMs) { if (!net.isHost) return; acc += dtMs; if (acc < 1000 / rate) return; acc %= 1000 / rate;
        dv.setUint8(0, 0xA1); dv.setFloat64(1, net.now(), true); const n = write(dv, 9); if (n > 9) net.broadcast(new Uint8Array(buf, 0, n), {reliable: false}); last = net.now(); }}; }

  // Input delay (lockstep-lite) for action games: everyone sends its input for frame f + delay; step(f) runs only when every
  // player's input for frame f is in (or repeats a player's last input after `grace` frames, so one late packet never freezes it).
  function inputDelay({delay = 3, size = 4, grace = 6} = {}) {
    const got = new Map(), lastIn = new Map(); let waited = 0;
    net.on('message', (from, b) => { if (b[0] !== 0xA2) return; const f = b[1] | (b[2] << 8) | (b[3] << 16); got.set(from + ':' + f, b.slice(4, 4 + size)); });
    return {delay,
      local(f, bytes) { const p = new Uint8Array(4 + size); p[0] = 0xA2; const g = f + delay; p[1] = g & 255; p[2] = (g >> 8) & 255; p[3] = (g >> 16) & 255; p.set(bytes.subarray(0, size), 4); got.set(net.seat + ':' + g, p.slice(4)); net.broadcast(p); },
      inputs(f) { const ps = net.players, zero = new Uint8Array(size);
        if (ps.some(p => !got.has(p.seat + ':' + f)) && ++waited < grace) return null;
        waited = 0; const out = [];
        for (const p of ps) { const k = p.seat + ':' + f, v = got.get(k) || lastIn.get(p.seat) || zero; got.delete(k); lastIn.set(p.seat, v); out[p.seat] = v; }
        return out; }}; }

  return {snapshots, hostSync, inputDelay};
}
