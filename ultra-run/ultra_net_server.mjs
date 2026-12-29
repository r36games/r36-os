// Checked-against: an earlier room server of ours ( room codes and a WebSocket handshake,
// but no frames, no relaying, no limits and one game only) and ultra-run.mjs (Node 22 on the console, Node 20 on the build machine,
// no npm packages on either for this). 12 Dec 2026.
// Ultra Net room server: rooms, a room list and relaying, nothing else (no game logic, no personal data, no IPs listed).
// The same file runs in two places:
//   - online relay on the server:  node ultra_net_server.mjs --port=47810 --bind=ADDR[,ADDR]   (systemd user service ultra-net-relay)
//   - inside a console that hosts a LAN room: ultra_net.mjs imports startRoomServer({port: 47800, lan: true}) and
//     announces the room on UDP 47801 (broadcast) so consoles on the same Wi-Fi find it.
// Protocol (WebSocket, one connection per player):
//   connect  /ws?op=host&game=G&ver=V&name=N&max=M&mode=X   or   /ws?op=join&code=ABCD&game=G&ver=V&name=N[&token=T]
//   text  server -> client: {"t":"welcome",seat,token,room} {"t":"room",room} {"t":"pong",c,s} {"t":"launch",game,query}
//                           {"t":"error",why}  (why: full | update | gone | game | host-left | limit | bad | friends)
//   text  client -> server: {"t":"ping",c} {"t":"ready",v} {"t":"launch",game,query} (host) {"t":"state",v} (host)
//                           {"t":"open",v} (host: the game takes players while it runs; a late player gets welcome, then launch)
//   binary client -> server: [to u8][payload]  (to 255 = everyone else)   server -> client: [from u8][payload]
// Limits: 4 KB a message, 120 messages and 32 KB a second per player (over that, messages are dropped; a player who keeps
// at it is closed), 12 connections per address (--maxperip=N) and 60 new ones a minute, --maxconns=N in all (4000), browser pages
// only from --origins=https://a,*.b (none: any), 64 rooms (--maxrooms=N on the relay), 8 new rooms a minute per address, 8 players a room.
import {setTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import http from 'node:http';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import {readFileSync, statSync, createReadStream, realpathSync} from 'node:fs';
import path from 'node:path';

// WHO A KEY IS, ASKED ONCE (28 Dec 2026): every line that opened was a request to the website, and a console that was refused came back every second. The answer is kept by the key's own sum: an hour when it is somebody, five minutes when it is not
const KNOWN = new Map(); export function siteDevice(tok, ask = askSite, now = Date.now) { const k = crypto.createHash('sha256').update(String(tok)).digest('hex'), h = KNOWN.get(k); if (h && now() < h.until) return h.p; if (KNOWN.size > 5000) KNOWN.clear();
  const e = {until: now() + 3600e3, p: ask(tok)}; KNOWN.set(k, e); const soon = () => { e.until = now() + 300e3; }; e.p.then(v => v || soon(), soon); return e.p; }
/** the console a site token belongs to: GET <site>/api/account/mygames.json with it says {device}; anything else is no one */
async function askSite(tok) {
  const r = await fetch((process.env.LIVE_SITE || 'https://r36sgames.com') + '/api/account/mygames.json', {headers: {authorization: 'Bearer ' + tok}, signal: AbortSignal.timeout(8000)});
  if (!r.ok) throw new Error('not signed in'); const j = await r.json(); return String(j.device || ''); }
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // (no I or O: read off a screen and typed with a pad)
const clean = (s, n) => String(s || '').toUpperCase().replace(/[^A-Z0-9 ._-]/g, '').trim().slice(0, n);
const cleanId = (s, n) => String(s || '').replace(/[^\w.-]/g, '').slice(0, n);   // (release versions and game folders keep their case)
export const LAN_PORT = 47800, LAN_BEACON_PORT = 47801, RELAY_PORT = 47810, WEB_PORT = 8080;

// Locked rooms (PLATFORM.md sec. 3): with ticketKey set, a host that shows a "host" ticket from the accounts service gets a
// locked room: never listed, and only a player with a "pass" ticket for that host (an accepted, unpaused friend) gets in.
// A kid's room is always locked. Tickets: base64url(json).base64url(hmac-sha256(key, json)), json {k, p|h, kid, exp}.
export function readTicket(key, t) {
  if (!key || !t) return null; const [a, b] = String(t).split('.'); if (!a || !b) return null;
  const want = crypto.createHmac('sha256', key).update(a).digest('base64url');
  if (want.length !== b.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(b))) return null;
  try { const v = JSON.parse(Buffer.from(a, 'base64url').toString()); return v.exp > Date.now() ? v : null; } catch { return null; } }
export function startRoomServer({port = RELAY_PORT, bind = ['0.0.0.0'], lan = false, log = () => {}, restore = null, holdMs = 30000, ticketKey = null, maxRooms = 64, maxPerIp = 12, maxConns = 4000, origins = null, liveKey = null, liveCheck = null, cable = false} = {}) {
  const live = new Map();   // device id -> the live-line sockets of that console
  const rooms = new Map(), perIp = new Map(), madeBy = new Map(), triedBy = new Map(); let conns = 0, refused = 0;
  const newCode = () => { for (let k = 0; k < 50; k++) { let c = ''; for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(c)) return c; } return null; };
  const pub = r => ({code: r.code, game: r.game, mode: r.mode, ver: r.ver, state: r.state, open: !!r.open, max: r.max, name: r.name, lan, ...(cable ? {cable: true} : {}),
    players: r.seats.filter(Boolean).map(s => ({seat: s.seat, name: s.name, ready: s.ready, on: !!s.ws, ping: s.ping}))});
  const tell = (r, msg) => { const t = JSON.stringify(msg); for (const s of r.seats) if (s && s.ws) s.ws.text(t); };
  const roomChanged = r => tell(r, {t: 'room', room: pub(r)});
  const close = (r, why) => { for (const s of r.seats) if (s && s.ws) { s.ws.text(JSON.stringify({t: 'error', why})); s.ws.end(); } rooms.delete(r.code); log('room', r.code, 'closed:', why); };
  if (restore && restore.code) {   // (a console that hosts a LAN room and has just started the game: the room carries on, every seat keeps its token)
    const r = {code: restore.code, game: restore.game, mode: restore.mode || '', ver: restore.ver, max: restore.max, name: restore.name, state: restore.state || 'playing', seats: [], made: Date.now()};
    for (const s of restore.seats || []) if (s) r.seats[s.seat] = {seat: s.seat, name: s.name, token: s.token, ready: !!s.ready, ws: null, ping: 0, goneAt: Date.now()};
    rooms.set(r.code, r); }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/rooms') {
      const list = [...rooms.values()].filter(r => (r.state === 'lobby' || r.open) && !r.hidden && r.seats.filter(Boolean).length < r.max).map(pub);
      res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*'}); res.end(JSON.stringify({rooms: list})); return; }
    // THE LIVE LINE (18 Dec, system-design-final 5.1): the site pokes a console that holds /live: POST /live/poke {device}, header
    // x-live-key = LIVE_POKE_KEY (the site's env and this service's). Answers {sent: n}: the consoles told "sync" (0: not connected).
    if (u.pathname === '/live/poke' && req.method === 'POST') {
      let body = ''; req.on('data', c => { body += c; if (body.length > 2048) req.destroy(); });
      req.on('end', () => { const key = process.env.LIVE_POKE_KEY || liveKey;
        const ok = key && typeof req.headers['x-live-key'] === 'string' && req.headers['x-live-key'].length === key.length && crypto.timingSafeEqual(Buffer.from(req.headers['x-live-key']), Buffer.from(key));
        if (!ok) { res.writeHead(403); return res.end(); }
        let dev = ''; try { dev = String(JSON.parse(body).device || ''); } catch {}
        let sent = 0; for (const w of live.get(dev) || []) { try { w.text('{"t":"sync"}'); sent++; } catch {} }
        res.writeHead(200, {'content-type': 'application/json'}); res.end(JSON.stringify({sent})); });
      return; }
    if (u.pathname === '/health') { res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*'}); res.end(JSON.stringify({ok: true, rooms: rooms.size, players: [...rooms.values()].reduce((a, r) => a + r.seats.filter(s => s && s.ws).length, 0), maxRooms, connections: conns, refused, up: Math.round(process.uptime())})); return; }   // (counts only: no names, no addresses)
    if (web && webFile(req, res, u)) return;
    res.writeHead(404); res.end(); });

  server.on('upgrade', (req, socket) => {
    const ip = (/^(127\.|::1|::ffff:127\.)/.test(socket.remoteAddress || '') && req.headers['x-forwarded-for']) ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : (socket.remoteAddress || '?');   // (behind the local HTTPS front the client's own address comes in the header)
    const bad = () => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch {} };   // i18n-ok
    const key = req.headers['sec-websocket-key'], u = new URL(req.url, 'http://x');
    if (!key || (u.pathname !== '/ws' && u.pathname !== '/live')) return bad();
    // launch limits (14 Dec): a browser page must come from one of our sites (--origins; consoles and tests send no Origin),
    // 60 connections a minute per address, and a ceiling on connections so a flood cannot take the box's memory
    const from = req.headers.origin;
    if (origins && from && !origins.some(o => o === from || (o.startsWith('*.') && from.endsWith(o.slice(1))))) { refused++; return bad(); }
    { const now = Date.now(), tr = (triedBy.get(ip) || []).filter(t => now - t < 60000); tr.push(now); triedBy.set(ip, tr); if (triedBy.size > 20000) triedBy.clear(); if (tr.length > 60 || conns >= maxConns) { refused++; return bad(); } }
    conns++; socket.once('close', () => { conns--; });
    if ((perIp.get(ip) || 0) >= maxPerIp) return bad();   // (12 since 14 Dec: a house or a classroom of 8 behind one address fills one room)
    perIp.set(ip, (perIp.get(ip) || 0) + 1); socket.once('close', () => { const n = (perIp.get(ip) || 1) - 1; n ? perIp.set(ip, n) : perIp.delete(ip); });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +   // i18n-ok
      crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    socket.setNoDelay(true);
    const ws = wrap(socket);
    if (u.pathname === '/live') {   // a console's live line: who it is comes from the site (the token is checked there, never trusted here)
      const dev = String(u.searchParams.get('device') || ''), tok = String(u.searchParams.get('t') || '');
      if (!/^[\w-]{1,64}$/.test(dev) || !tok) { ws.end(); return; }
      (liveCheck || siteDevice)(tok).then(who => {
        if (who !== dev) { ws.text(JSON.stringify({t: 'error', why: 'bad'})); ws.end(); return; }
        const set = live.get(dev) || new Set(); set.add(ws); live.set(dev, set);
        socket.once('close', () => { set.delete(ws); if (!set.size) live.delete(dev); });
        ws.text('{"t":"hello"}'); }, () => ws.end());
      return; }
    const q = u.searchParams, op = q.get('op'), game = cleanId(q.get('game'), 24), ver = cleanId(q.get('ver'), 24), name = clean(q.get('name'), 12) || 'PLAYER';
    const fail = why => { ws.text(JSON.stringify({t: 'error', why})); ws.end(); };
    let r, me;
    if (q.get('kid') === '1' && !cable) return fail('friends');   // (Kids is on there: only a server that serves the end of a cable and nobody else)
    if (op === 'host') {
      const now = Date.now(), made = (madeBy.get(ip) || []).filter(t => now - t < 60000);
      if (rooms.size >= maxRooms || made.length >= 8) return fail('limit');
      made.push(now); madeBy.set(ip, made);
      const code = newCode(); if (!code || !game) return fail('bad');
      r = {code, game, ver, mode: clean(q.get('mode'), 16).toLowerCase(), max: Math.max(2, Math.min(8, +q.get('max') || 4)), name, state: 'lobby', seats: [], made: now};
      const ht = readTicket(ticketKey, q.get('lock')); if (q.get('lock') && !ht) return fail('bad');
      if (ht && ht.k === 'host') { r.lock = ht.p; r.hidden = true; } if (q.get('hidden') === '1') r.hidden = true;
      rooms.set(code, r); me = r.seats[0] = {seat: 0, name, token: crypto.randomBytes(8).toString('hex'), ready: false, ws, ping: 0, goneAt: 0};
      log('room', code, 'made for', game, ver);
    } else if (op === 'join') {
      r = rooms.get(clean(q.get('code'), 4));
      if (!r) return fail('gone');
      if (r.ver !== ver) return fail('update');
      if (game && r.game !== game) return fail('game');
      const pt = readTicket(ticketKey, q.get('pass'));
      if (r.lock && !(pt && pt.k === 'pass' && pt.h === r.lock)) return fail('friends');   // a locked room: friends of the host only
      if (pt && pt.kid && !r.lock) return fail('friends');                                 // a kid never enters an unlocked room
      const tok = String(q.get('token') || '');
      me = tok && r.seats.find(s => s && s.token === tok);
      if (me) { if (me.ws) me.ws.end(); me.ws = ws; me.goneAt = 0; }
      else {
        if (r.state !== 'lobby' && !r.open) return fail('gone');   // (an open game, 14 Dec: players may arrive while it runs)
        let seat = -1; for (let i = 0; i < r.max; i++) if (!r.seats[i]) { seat = i; break; }
        if (seat < 0) return fail('full');
        me = r.seats[seat] = {seat, name, token: crypto.randomBytes(8).toString('hex'), ready: false, ws, ping: 0, goneAt: 0}; }
    } else return fail('bad');
    ws.text(JSON.stringify({t: 'welcome', seat: me.seat, token: me.token, room: pub(r)}));
    if (op === 'join' && r.state === 'playing' && r.open) ws.text(JSON.stringify({t: 'launch', game: r.game, query: r.query || '', late: true}));   // (arrived in a running open game: start it here too)
    roomChanged(r);
    // per player: 120 messages and 32 KB a second, with that much again as a burst
    let tokM = 240, tokB = 65536, last = Date.now(), dropped = 0;
    const allow = n => { const t = Date.now(), dt = (t - last) / 1000; last = t; tokM = Math.min(240, tokM + dt * 120); tokB = Math.min(65536, tokB + dt * 32768);
      if (tokM < 1 || tokB < n) { if (++dropped > 600) { log('room', r.code, 'seat', me.seat, 'closed: over the limit'); fail('limit'); } return false; } tokM -= 1; tokB -= n; return true; };
    ws.onmessage = (data, isText) => {
      if (!allow(data.length) || !rooms.has(r.code)) return;
      if (!isText) {   // relayed as is, the sender's seat in front
        if (data.length < 2) return; const to = data[0], out = Buffer.allocUnsafe(data.length); data.copy(out); out[0] = me.seat;
        if (to === 255) { for (const s of r.seats) if (s && s.ws && s !== me) s.ws.bin(out); } else { const s = r.seats[to]; if (s && s.ws && s !== me) s.ws.bin(out); }
        return; }
      let m; try { m = JSON.parse(data.toString('utf8')); } catch { return; }
      if (m.t === 'ping') { ws.text(JSON.stringify({t: 'pong', c: m.c, s: Date.now()})); if (m.rtt >= 0 && m.rtt < 10000) me.ping = Math.round(m.rtt); }
      else if (m.t === 'ready') { me.ready = !!m.v; roomChanged(r); }
      else if (m.t === 'launch' && me.seat === 0) { r.state = 'playing'; r.query = String(m.query || '').slice(0, 200); tell(r, {t: 'launch', game: cleanId(m.game, 24) || r.game, query: r.query}); roomChanged(r); }
      else if (m.t === 'open' && me.seat === 0) { r.open = !!m.v; roomChanged(r); }
      else if (m.t === 'state' && me.seat === 0 && (m.v === 'lobby' || m.v === 'playing')) { r.state = m.v; if (m.v === 'lobby') for (const s of r.seats) if (s) s.ready = false; roomChanged(r); }
      else if (m.t === 'leave') { me.token = ''; ws.end(); } };
    ws.onclose = () => { if (me.ws !== ws) return; me.ws = null; me.goneAt = Date.now();
      if (!me.token || r.state === 'lobby') { if (me.seat === 0) return close(r, 'host-left'); r.seats[me.seat] = undefined; }   // (left on purpose, or from the lobby: the seat is free again)
      if (rooms.has(r.code)) roomChanged(r); };
  });

  // seats held for a player who is between the lobby and the game; a room whose host has gone for good closes
  const sweep = setInterval(() => { const now = Date.now();
    for (const r of [...rooms.values()]) { let changed = false;
      for (const s of r.seats) if (s && !s.ws && s.goneAt && now - s.goneAt > holdMs) { if (s.seat === 0) { close(r, 'host-left'); changed = false; break; } r.seats[s.seat] = undefined; changed = true; }
      if (!rooms.has(r.code)) continue;
      if (!r.seats.some(s => s)) { rooms.delete(r.code); continue; }
      if (changed) roomChanged(r); } }, 2000); sweep.unref();

  // LAN: the room is announced every second on the Wi-Fi's broadcast address (the code, game, version and count only)
  let beacon = null;
  if (lan) { try { beacon = dgram.createSocket({type: 'udp4', reuseAddr: true}); beacon.bind(() => { try { beacon.setBroadcast(true); } catch {} }); } catch { beacon = null; }
    const bt = setInterval(() => { if (!beacon) return; for (const r of rooms.values()) { if (r.state !== 'lobby') continue;
      const b = Buffer.from(JSON.stringify({u: 'ultra-net', port, ...pub(r)})); for (const a of cable ? ['10.77.0.255'] : broadcastAddrs()) beacon.send(b, LAN_BEACON_PORT, a, () => {}); } }, 1000); bt.unref(); }

  const ready = new Promise((res, rej) => { let n = 0; const addrs = [].concat(bind);
    for (const a of addrs) { const s = a === addrs[0] ? server : http.createServer(); if (s !== server) s.on('request', (q, w) => server.emit('request', q, w)).on('upgrade', (q, k, h) => server.emit('upgrade', q, k, h));
      s.once('error', rej); s.listen(port, a, () => { if (++n === addrs.length) res(); }); } });
  // The games' own web files (router-free play, 15 Dec 2026): while a console hosts a nearby or cable game, a phone on that
  // network has no internet, so this server also serves each game's folder at http://<console>:8080/<game>/ (GET only, inside
  // the folder, no listing but a page of links at /). serveFiles({port, dirOf: id -> folder | null, list: () => [{id, name}]})
  // starts it on its own port with this same handler; stopFiles() ends it. The page's net code finds the relay on this host.
  let web = null, webSrv = null;
  const MIME = {html: 'text/html; charset=utf-8', mjs: 'text/javascript', js: 'text/javascript', json: 'application/json', css: 'text/css', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
    glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', wasm: 'application/wasm', ktx2: 'image/ktx2', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8'};
  function webFile(req, res, u) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let p; try { p = decodeURIComponent(u.pathname); } catch { return false; }
    if (p === '/') { const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
      const list = (web.list && web.list()) || []; res.writeHead(200, {'content-type': MIME.html, 'cache-control': 'no-store'});
      res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>R36 Games: Local game</title><body style="margin:0;font:20px system-ui,sans-serif;background:linear-gradient(160deg,#1a0f2e,#2b1446 60%,#4a1d3f);color:#f4f1ea;min-height:100vh;padding:20px"><h1 style="font-size:24px">Games on this Wi-Fi</h1>' +   // i18n-ok (the phone page; its own process has no language yet)
        list.map(g => '<p><a style="display:block;padding:16px;border-radius:12px;background:linear-gradient(90deg,#ff7a1a,#ff3d7f);color:#160c04;font-weight:700;text-decoration:none" href="/' + encodeURIComponent(g.id) + '/">' + esc(g.name) + '</a></p>').join('') + '</body>'); return true; }
    const m = /^\/([\w.-]+)(\/.*)?$/.exec(p); if (!m) return false;
    const dir = web.dirOf(m[1]); if (!dir) return false;
    if (!m[2]) { res.writeHead(301, {location: '/' + m[1] + '/'}); res.end(); return true; }
    let f = path.join(dir, m[2]); if (m[2].endsWith('/')) f = path.join(f, 'index.html');
    let real, st; try { real = realpathSync(f); st = statSync(real); } catch { return false; }
    const root = realpathSync(dir); if (!(real === root || real.startsWith(root + path.sep)) || !st.isFile()) return false;
    res.writeHead(200, {'content-type': MIME[path.extname(real).slice(1).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache'});
    if (req.method === 'HEAD') { res.end(); return true; }
    createReadStream(real).on('error', () => res.destroy()).pipe(res); return true; }
  const serveFiles = o => { if (webSrv) return webSrv.ready; web = o; const s = http.createServer((q, w) => server.emit('request', q, w));
    webSrv = {s, ready: new Promise((res, rej) => { s.once('error', e => { webSrv = null; web = null; rej(e); }); s.listen(o.port || WEB_PORT, o.bind || '0.0.0.0', () => { log('files: on, port', o.port || WEB_PORT); res(); }); })};
    return webSrv.ready; };
  const stopFiles = () => { if (!webSrv) return; try { webSrv.s.close(); webSrv.s.closeAllConnections && webSrv.s.closeAllConnections(); } catch {} webSrv = null; web = null; log('files: off'); };
  return {ready, rooms, server, cable, serveFiles, stopFiles, get files() { return !!webSrv; }, roomOf: code => rooms.get(code), snapshot: code => { const r = rooms.get(code); return r && {code: r.code, game: r.game, mode: r.mode, ver: r.ver, max: r.max, name: r.name, state: r.state, seats: r.seats.filter(Boolean).map(s => ({seat: s.seat, name: s.name, token: s.token, ready: s.ready}))}; },
    close: () => { clearInterval(sweep); try { beacon && beacon.close(); } catch {} for (const r of [...rooms.values()]) for (const s of r.seats) if (s && s.ws) s.ws.end(); stopFiles(); server.close(); }};
}

export function broadcastAddrs() {
  const out = new Set(['255.255.255.255']);
  try { for (const list of Object.values(os.networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal && a.netmask) {
    const ip = a.address.split('.').map(Number), m = a.netmask.split('.').map(Number); out.add(ip.map((v, i) => (v & m[i]) | (~m[i] & 255)).join('.')); } } catch {}
  return [...out];
}

// ---- a small WebSocket end (server side): text and binary frames, ping/pong, close; no extensions, no fragments ----
function wrap(socket) {
  let buf = Buffer.alloc(0), open = true;
  const ws = {onmessage: null, onclose: null,
    send(op, payload) { if (!open) return; const n = payload.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : null; if (!h) return; socket.write(Buffer.concat([h, payload])); },
    text(s) { ws.send(1, Buffer.from(s, 'utf8')); }, bin(b) { ws.send(2, b); },
    end() { if (!open) return; try { socket.write(Buffer.from([0x88, 0])); } catch {} open = false; setTimeout(() => socket.destroy(), 200).unref(); },
    get buffered() { return socket.writableLength; }};
  socket.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80; let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { socket.destroy(); return; }
      if (!masked || n > 4096 || !fin) { socket.destroy(); return; }
      if (buf.length < o + 4 + n) return;
      const mask = buf.subarray(o, o + 4), data = Buffer.from(buf.subarray(o + 4, o + 4 + n)); buf = buf.subarray(o + 4 + n);
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      if (op === 8) { ws.end(); return; } if (op === 9) { ws.send(10, data); continue; } if (op === 10) continue;
      if ((op === 1 || op === 2) && ws.onmessage) ws.onmessage(data, op === 1); } });
  const gone = () => { if (ws._closed) return; ws._closed = true; open = false; if (ws.onclose) ws.onclose(); };
  socket.on('close', gone); socket.on('error', gone); socket.setTimeout(30000, () => socket.destroy());   // (players ping once a second)
  return ws;
}

// ---- run on its own: the online relay ----
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const A = Object.fromEntries(process.argv.slice(2).map(a => /^--([a-z]+)=(.*)$/.exec(a)).filter(Boolean).map(m => [m[1], m[2]]));
  let ticketKey = null; if (A.ticketkey) { try { ticketKey = readFileSync(A.ticketkey.replace(/^~/, os.homedir())); } catch (e) { console.error('no ticket key:', e.message); } }   // i18n-ok
  const srv = startRoomServer({port: +A.port || RELAY_PORT, bind: (A.bind || '127.0.0.1').split(','), ticketKey, maxRooms: +A.maxrooms || 64, maxPerIp: +A.maxperip || 12, maxConns: +A.maxconns || 4000, origins: A.origins ? A.origins.split(',') : null, log: (...a) => console.log(new Date().toISOString(), ...a)});
  srv.ready.then(() => console.log('ultra-net relay listening on', A.bind || '127.0.0.1', 'port', +A.port || RELAY_PORT), e => { console.error('could not listen:', e.message); process.exit(1); });   // i18n-ok
}
