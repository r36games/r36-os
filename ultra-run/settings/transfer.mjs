// Checked-against: ultra_settings.mjs (the Settings sheet: rows, pages, the sections registry), ultra_system.mjs (screenshots go to
// ULTRA_SHOTS, /games/Screenshots on a console, state/screenshots elsewhere) and ultra_net_server.mjs (the runtime's other HTTP server: node:http, no packages). 15 Dec 2026.
// Settings > Wi-Fi > Transfer files, Show on a TV or phone (the screen live, below) and Play over cable (two consoles, a USB-C cable).
// Transfer files. While this page is open the console serves a small web page on the Wi-Fi: a phone or computer
// opens the address (or scans the code), types the 6-digit PIN shown here, and sends or takes games, movies, music and photos, and
// takes screenshots. Uploads go straight to disk as they arrive (a 1 GB console never holds a file in memory) as ".<name>.part",
// renamed when whole; a broken upload leaves nothing. Leaving the page stops the server and ends every session.
import {setTimeout, clearTimeout, setInterval, clearInterval} from '../ultra_realtime.mjs';
import http from 'node:http';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync, createReadStream, createWriteStream, mkdirSync, readdirSync, statSync, renameSync, unlinkSync, existsSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {networkInterfaces} from '../ultra_netcards.mjs';
import path from 'node:path';
import {t, language} from '../lang/index.mjs';
import {THEME as T} from '../kit/ui/index.mjs';   /* (the console's colours, one place) */

export const PORT = +process.env.ULTRA_TRANSFER_PORT || 8765;
const MEDIA = process.env.ULTRA_MEDIA_ROOT || '/games';

// The folders a phone sees. games: the card drive's top level, the folder import-games.mjs reads (R36_DRIVE, /games); screenshots can only be taken off.
export function folders(HERE) {
  // (name is a getter: read when shown, in the language in use)
  return {games: {get name() { return t('xfer.f.games'); }, dir: MEDIA, up: true}, movies: {get name() { return t('xfer.f.movies'); }, dir: path.join(MEDIA, 'Movies'), up: true},   // i18n-ok
    music: {get name() { return t('xfer.f.music'); }, dir: path.join(MEDIA, 'Music'), up: true}, photos: {get name() { return t('xfer.f.photos'); }, dir: path.join(MEDIA, 'Photos'), up: true},   // i18n-ok
    // (the same rule as ultra_system.mjs shotDir: the games drive when there is one)
    screenshots: {get name() { return t('xfer.f.shots'); }, dir: process.env.ULTRA_SHOTS || (existsSync(MEDIA) ? path.join(MEDIA, 'Screenshots') : path.join(HERE, 'state', 'screenshots')), up: false}}; }   // i18n-ok

export function lanAddress() {
  const all = Object.entries(networkInterfaces()).flatMap(([n, l]) => (l || []).filter(a => a.family === 'IPv4' && !a.internal).map(a => ({n, a: a.address})));
  const w = all.find(a => /^(wl|ap|uap)/.test(a.n)) || all[0]; return w ? w.a : null; }

const cleanName = n => { const b = path.basename(String(n || '')).replace(/[\x00-\x1f/\\:*?"<>|]/g, '').trim().slice(0, 200); return b && !b.startsWith('.') ? b : null; };
import {freeRoom} from '../ultra_room.mjs'; const freeOf = d => freeRoom(d) || 0;
const newPin = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');

// The server. onChange() is called (at most 4 times a second) when something a person would see on the console has changed.
export function startTransfer({HERE, port = PORT, bind = '0.0.0.0', onChange = () => {}, log = () => {}} = {}) {
  const F = folders(HERE), tokens = new Set(), live = new Map();   // live: upload id -> {name, got, total}
  const st = {pin: newPin(), phones: 0, last: '', wrong: 0, lockUntil: 0, error: ''};
  let tm = 0; const changed = () => { if (!tm) tm = setTimeout(() => { tm = 0; onChange(); }, 250); };
  const json = (res, code, o) => { res.writeHead(code, {'content-type': 'application/json', 'cache-control': 'no-store'}); res.end(JSON.stringify(o)); };
  const authed = req => { const m = /(?:^|;\s*)t=([0-9a-f]{32})/.exec(req.headers.cookie || ''); return !!m && tokens.has(m[1]); };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), f = F[u.searchParams.get('f')];
    try {
      if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); res.end(phonePage()); return; }
      if (req.method === 'POST' && u.pathname === '/pin') {
        let b = ''; for await (const c of req) { b += c; if (b.length > 64) break; }
        if (Date.now() < st.lockUntil) return json(res, 429, {why: t('xfer.why.tries')});
        if (b.trim() !== st.pin) { if (++st.wrong >= 5) { st.wrong = 0; st.pin = newPin(); st.lockUntil = Date.now() + 30000; changed(); } return json(res, 403, {why: t('prof.wrongpin')}); }
        const k = crypto.randomBytes(16).toString('hex'); tokens.add(k); st.wrong = 0; st.phones = tokens.size; st.last = ''; changed();
        res.writeHead(200, {'content-type': 'application/json', 'set-cookie': 't=' + k + '; HttpOnly; SameSite=Strict; Path=/'}); res.end('{"ok":true}'); return; }
      if (!authed(req)) return json(res, 401, {why: t('xfer.why.pin')});
      if (req.method === 'GET' && u.pathname === '/folders') return json(res, 200, {folders: Object.entries(F).map(([id, v]) => ({id, name: v.name, up: v.up}))});
      if (!f) return json(res, 404, {why: t('xfer.why.folder')});
      if (req.method === 'GET' && u.pathname === '/list') {
        let files = []; try { files = readdirSync(f.dir, {withFileTypes: true}).filter(e => e.isFile() && !e.name.startsWith('.')).map(e => { const s = statSync(path.join(f.dir, e.name)); return {name: e.name, size: s.size, at: s.mtimeMs}; }); } catch {}
        files.sort((a, b) => b.at - a.at); return json(res, 200, {files, free: f.up ? freeOf(existsSync(f.dir) ? f.dir : MEDIA) : null}); }
      const name = cleanName(u.searchParams.get('n'));
      if (!name) return json(res, 400, {why: t('xfer.why.name')});
      if (req.method === 'GET' && u.pathname === '/get') {
        const p = path.join(f.dir, name); let s; try { s = statSync(p); } catch { return json(res, 404, {why: t('xfer.why.notfound')}); }
        res.writeHead(200, {'content-type': 'application/octet-stream', 'content-length': s.size, 'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name)});
        st.last = t('xfer.sent', {name}); changed(); await pipeline(createReadStream(p), res); return; }
      if (req.method === 'PUT' && u.pathname === '/put') {
        if (!f.up) return json(res, 403, {why: t('xfer.why.takeonly')});
        const total = +req.headers['content-length'] || 0; mkdirSync(f.dir, {recursive: true});
        if (total + 64 * 1048576 > freeOf(f.dir)) return json(res, 507, {why: t('xfer.why.space')});
        const part = path.join(f.dir, '.' + name + '.' + crypto.randomBytes(4).toString('hex') + '.part'), rec = {name, got: 0, total};
        live.set(part, rec); changed(); req.on('data', c => { rec.got += c.length; changed(); });
        try { await pipeline(req, createWriteStream(part)); }
        catch (e) { try { unlinkSync(part); } catch {} live.delete(part); st.last = t('xfer.stopped', {name}); changed(); log('transfer: upload broke', name, String(e.message || e)); if (!res.headersSent && !res.destroyed) json(res, 400, {why: t('xfer.why.broke')}); return; }
        if (total && rec.got !== total) { try { unlinkSync(part); } catch {} live.delete(part); changed(); return json(res, 400, {why: t('xfer.why.incomplete')}); }
        let to = path.join(f.dir, name); for (let i = 2; existsSync(to); i++) { const e = path.extname(name); to = path.join(f.dir, path.basename(name, e) + ' (' + i + ')' + e); }
        renameSync(part, to); live.delete(part); st.last = t('xfer.got', {name: path.basename(to), folder: f.name}); changed(); log('transfer: got', to, rec.got);
        return json(res, 200, {ok: true, name: path.basename(to)}); }
      json(res, 404, {why: t('xfer.why.nothing')});
    } catch (e) { log('transfer:', String(e.message || e)); if (!res.headersSent) json(res, 500, {why: t('xfer.why.wrong')}); else res.destroy(); } });
  server.requestTimeout = 0; server.on('error', e => { st.error = e.code === 'EADDRINUSE' ? t('xfer.portused', {port}) : String(e.message || e); changed(); log('transfer: server', st.error); });
  server.listen(port, bind); log('transfer: on, port', port);
  return {
    port, folders: F,
    status: () => ({...st, uploads: [...live.values()].map(r => ({...r}))}),
    stop() { clearTimeout(tm); tokens.clear(); server.close(); server.closeAllConnections(); log('transfer: off'); } }; }

// ---- the Settings section: a row at the end of Wi-Fi and its page ----
export function section(k) {
  let srv = null, code = null, codeFor = '';
  const url = () => { const a = lanAddress(); return a ? 'http://' + a + ':' + (srv ? srv.port : PORT) + '/' : null; };
  const pct = r => r.total ? Math.floor(100 * r.got / r.total) + '%' : Math.round(r.got / 1048576) + ' MB';
  const now = () => { if (!srv) return t('bt.off'); const s = srv.status(); if (s.error) return s.error; if (s.uploads.length) return t('xfer.getting', {list: s.uploads.map(r => r.name + ' ' + pct(r)).join(', ')});
    return s.last || (s.phones ? (s.phones > 1 ? t('xfer.phones', {n: s.phones}) : t('xfer.phones1')) : t('xfer.waiting')); };
  // (the picture area at the top of the page: the QR on the left, what it is for and the PIN beside it)
  const paintQr = (x, b, a, big, small) => { if (a && a !== codeFor) { code = qr(a); codeFor = a; } if (!a || !code) return; const n = code.length, q = 4, cell = Math.floor((b.h - 20) / (n + 2 * q)), side = cell * (n + 2 * q), X = b.x + 12, Y = b.y + (b.h - side) / 2;
    x.fillStyle = '#ffffff'; x.fillRect(X, Y, side, side); x.fillStyle = '#05090c'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (code[r][c]) x.fillRect(X + (c + q) * cell, Y + (r + q) * cell, cell, cell);
    const L = X + side + 20, w = b.x + b.w - L - 14; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillStyle = T.text; x.font = '700 19px ' + k.FONT; const ls = ['']; for (const wd of String(small).split(' ')) { const t2 = ls[ls.length - 1] ? ls[ls.length - 1] + ' ' + wd : wd; if (ls[ls.length - 1] && x.measureText(t2).width > w) ls.push(wd); else ls[ls.length - 1] = t2; }
    ls.forEach((l, i) => x.fillText(l, L, b.y + 40 + i * 25)); if (big) { x.fillStyle = T.gold; x.font = '700 38px ' + k.FONT; x.fillText(big, L, b.y + 70 + ls.length * 25, w); } };
  const page = () => { if (!srv) srv = startTransfer({HERE: k.HERE, onChange: k.draw, log: k.log});
    return {title: t('xfer.title'),
      rows: () => [k.info(t('xfer.address'), url() || t('xfer.joinwifi')), k.info(t('xfer.pin'), srv.status().pin), k.info(t('bt.now'), now()),
        k.info(t('xfer.gamesto'), srv.folders.games.dir), k.info(t('xfer.mediato'), path.dirname(srv.folders.movies.dir) + '/…'), k.action(t('xfer.stopback'), () => k.back())],
      leave() { if (srv) srv.stop(); srv = null; code = null; codeFor = ''; },
      get hole() { return url() ? 230 : 0; }, artKey: () => url() + srv.status().pin, art: (x, b) => paintQr(x, b, url(), srv.status().pin.replace(/(\d{3})/, '$1 '), t('xfer.scanpin'))}; };

  // Show on a TV or phone: the screen, live, in any browser on the same Wi-Fi. It keeps going after this page is left (the point is to
  // play while the TV shows it) until Stop is pressed here or the program that started it ends. The code holds a secret address.
  let str = null;
  const sUrl = () => { const a = lanAddress(); return a && str ? 'http://' + a + ':' + str.port + '/' + str.key : null; };
  const sNow = () => { if (!str) return t('bt.off'); const s = str.status(); return s.error || (s.viewers ? t(s.viewers > 1 ? 'xfer.showing' : 'xfer.showing1', {n: s.viewers, fps: s.fps}) : t('xfer.waitingtv')); };
  const stream = () => { if (!str) str = startStream({onChange: k.draw, log: k.log});
    return {title: t('xfer.streamtitle'),
      rows: () => [k.info(t('xfer.address'), sUrl() || t('xfer.joinwifi')), k.info(t('bt.now'), sNow()), k.info(t('xfer.sound'), t('xfer.soundv')),
        k.action(t('xfer.stopshow'), () => { if (str) str.stop(); str = null; k.back(); }), k.action(t('xfer.backkeep'), () => k.back())],
      leave() { code = null; codeFor = ''; },
      get hole() { return sUrl() ? 230 : 0; }, artKey: () => String(sUrl()), art: (x, b) => paintQr(x, b, sUrl(), '', t('xfer.scantv'))}; };

  // Play over cable: two consoles and a USB-C cable (usb-drive.sh in the image does the port; ultra_net.mjs finds rooms on it).
  const RUN = process.env.ULTRA_CABLE_RUN || '/run', HOSTF = path.join(RUN, 'r36-cable-host'), STATEF = path.join(RUN, 'r36-cable');
  const leading = () => existsSync(HOSTF), linked = () => { try { return readFileSync(STATEF, 'utf8').trim(); } catch { return ''; } };
  const cNow = () => { const l = linked(); if (l) return t(l === 'host' ? 'xfer.cable.host' : 'xfer.cable.joined');
    return leading() ? t('xfer.cable.waiting') : t('bt.off'); };
  const cable = () => ({title: t('xfer.cabletitle'),
    rows: () => [k.info(t('xfer.how'), t('xfer.howv')),
      k.info(t('bt.now'), cNow()), leading() ? k.action(t('xfer.stop'), () => { try { unlinkSync(HOSTF); } catch {} k.draw(); }) : k.action(t('xfer.start'), () => { try { writeFileSync(HOSTF, '1'); } catch (e) { k.toast(t('xfer.cablefail')); k.log('cable:', e.message); } k.draw(); }),
      k.info(t('xfer.then'), t('xfer.thenv'))]});
  if (onCable) clearInterval(onCable); onCable = setInterval(() => { const s = linked(); if (s !== cableWas) { cableWas = s; k.draw(); } }, 1000); onCable.unref();

  return [{id: 'transfer', under: 'wifi', page, row: () => k.sub(t('xfer.row'), page, () => srv ? t('bt.on') : '')},
    {id: 'stream', under: 'wifi', page: stream, row: () => k.sub(t('xfer.streamrow'), stream, () => str ? t('bt.on') : '')},
    {id: 'cable', under: process.env.ULTRA_NOWIFI === '1' ? 'main' : 'wifi', page: cable, row: () => k.sub(t('xfer.cablerow'), cable, () => linked() ? t('bt.connected') : leading() ? t('bt.on') : '')}]; }
let onCable = 0, cableWas = '';

// ---- the screen as a live picture (MJPEG): one ffmpeg however many are watching, started by the first viewer and stopped after the
// last. The capture is the s2-overlay recording's own (kmsgrab reads the screen, so the game pays nothing); a JPEG per frame instead
// of H.264 because a browser shows multipart JPEG in a plain <img> on any TV or phone with no player and no buffering, and a JPEG
// encode costs less CPU than x264 at this size. 480 lines high at most, 30 a second. A viewer still sending the last frame misses the
// next one, so a slow phone never builds up delay. Sound stays on the console (it would need an ALSA loopback and a second stream).
export const STREAM_PORT = +process.env.ULTRA_STREAM_PORT || 8766;
export const GRAB = ['ffmpeg', '-loglevel', 'error', '-device', '/dev/dri/card0', '-f', 'kmsgrab', '-framerate', '30', '-i', '-',
  '-vf', "hwdownload,format=bgr0,scale=-2:'min(480,ih)',format=yuvj420p", '-c:v', 'mjpeg', '-q:v', '7', '-f', 'image2pipe', '-'];
export function startStream({port = STREAM_PORT, bind = '0.0.0.0', onChange = () => {}, log = () => {}} = {}) {
  const key = crypto.randomBytes(9).toString('base64url'), viewers = new Set(), st = {viewers: 0, fps: 0, error: ''};
  let ff = null, buf = Buffer.alloc(0), frames = 0, fpsT = 0;
  const cmd = process.env.ULTRA_STREAM ? JSON.parse(process.env.ULTRA_STREAM) : GRAB;
  const changed = () => { st.viewers = viewers.size; onChange(); };
  const send = jpg => { frames++; const head = '--f\r\nContent-Type: image/jpeg\r\nContent-Length: ' + jpg.length + '\r\n\r\n';
    for (const res of viewers) if (res.writableLength < jpg.length) { res.write(head); res.write(jpg); res.write('\r\n'); } };
  const grab = () => { if (ff) return; buf = Buffer.alloc(0);
    try { ff = spawn(cmd[0], cmd.slice(1), {stdio: ['ignore', 'pipe', 'pipe']}); } catch (e) { st.error = t('xfer.noscreen'); log('stream:', e.message); return changed(); }
    let err = ''; ff.stderr.on('data', d => { err = (err + d).slice(-400); });
    // (frames are cut at the JPEG end mark: inside a JPEG's data every 0xFF is followed by 0x00, so 0xFFD9 is only ever the end)
    ff.stdout.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d; let e;
      while ((e = buf.indexOf(EOI)) >= 0) { const s = buf.indexOf(SOI); const jpg = buf.subarray(s >= 0 && s < e ? s : 0, e + 2); buf = buf.subarray(e + 2); send(jpg); }
      if (buf.length > 4 << 20) buf = Buffer.alloc(0); });
    const me = ff; ff.on('error', e => { st.error = t('xfer.noscreen'); log('stream:', e.message); changed(); });
    ff.on('exit', c => { if (ff === me) { ff = null; if (viewers.size) { st.error = t('xfer.capstop'); log('stream: ffmpeg ended', c, err.trim()); changed(); } } });
    fpsT = setInterval(() => { if (st.fps !== frames) { st.fps = frames; onChange(); } frames = 0; }, 1000); fpsT.unref(); };
  const drop = () => { if (viewers.size || !ff) return; clearInterval(fpsT); st.fps = 0; try { ff.kill('SIGTERM'); } catch {} ff = null; };
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' + key) { res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); res.end(screenPage(key)); return; }
    if (p === '/' + key + '/live') {
      res.writeHead(200, {'content-type': 'multipart/x-mixed-replace; boundary=f', 'cache-control': 'no-store', connection: 'close'});
      res.socket.setNoDelay(true); viewers.add(res); st.error = ''; changed(); grab();
      res.on('close', () => { viewers.delete(res); changed(); drop(); }); return; }
    res.writeHead(404); res.end(); });
  server.on('error', e => { st.error = e.code === 'EADDRINUSE' ? t('xfer.already') : String(e.message || e); changed(); log('stream: server', st.error); });
  server.listen(port, bind); log('stream: on, port', port);
  return {port, key, status: () => ({...st}),
    stop() { for (const r of viewers) r.destroy(); viewers.clear(); drop(); server.close(); server.closeAllConnections(); log('stream: off'); } }; }
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
// (the phone pages are built per request: words through t() in the language in use, <html lang> to match; h() escapes for HTML,
// js() makes a script string)
const h = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';'), js = s => JSON.stringify(String(s)).replace(/</g, '\\u003c');
const screenPage = KEY => `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(t('xfer.web.screen'))}</title>
<style>html,body{margin:0;height:100%;background:#000}img{display:block;width:100vw;height:100vh;object-fit:contain;image-rendering:pixelated}
p{position:fixed;left:0;right:0;bottom:8px;margin:0;text-align:center;font:15px system-ui,sans-serif;color:#ffb27a}</style></head>
<body><img id="s" src="/${KEY}/live" alt="${h(t('xfer.web.alt'))}"><p id="m"></p>
<script>const i=document.getElementById('s'),m=document.getElementById('m');i.onerror=()=>{m.textContent=${js(t('xfer.web.lost'))};setTimeout(()=>{i.src='/${KEY}/live?'+Date.now()},2000)};i.onload=()=>{m.textContent=''};
document.body.ondblclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()</script></body></html>`;

// ---- QR code (byte mode, error level L, mask 0, versions 1 to 5: up to 106 bytes, plenty for an address) ----
export function qr(text) {
  const data = Buffer.from(text, 'utf8'), CAP = [0, 19, 34, 55, 80, 108], ECC = [0, 7, 10, 15, 20, 26];
  let v = 1; while (v <= 5 && data.length + 2 > CAP[v]) v++; if (v > 5) return null;
  const bits = [], put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(data.length, 8); for (const b of data) put(b, 8); put(0, Math.min(4, CAP[v] * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = b << 1 | bits[i + j]; cw.push(b); }
  for (let p = 0xec; cw.length < CAP[v]; p ^= 0xec ^ 0x11) cw.push(p);
  const exp = new Array(512), lg = new Array(256); for (let i = 0, z = 1; i < 255; i++) { exp[i] = z; lg[z] = i; z <<= 1; if (z & 256) z ^= 0x11d; } for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a, b) => a && b ? exp[lg[a] + lg[b]] : 0, ne = ECC[v];
  let gen = [1]; for (let i = 0; i < ne; i++) { const g = new Array(gen.length + 1).fill(0); for (let j = 0; j < gen.length; j++) { g[j] ^= gen[j]; g[j + 1] ^= mul(gen[j], exp[i]); } gen = g; }
  const rem = new Array(ne).fill(0); for (const b of cw) { const f = b ^ rem.shift(); rem.push(0); for (let j = 0; j < ne; j++) rem[j] ^= mul(gen[j + 1], f); }
  const all = [...cw, ...rem], N = 17 + 4 * v, M = [...Array(N)].map(() => new Array(N).fill(0)), FN = [...Array(N)].map(() => new Array(N).fill(false));
  const set = (r, c, d) => { M[r][c] = d ? 1 : 0; FN[r][c] = true; };
  const finder = (r0, c0) => { for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) { const r = r0 + i, c = c0 + j; if (r < 0 || c < 0 || r >= N || c >= N) continue;
    set(r, c, i >= 0 && i <= 6 && j >= 0 && j <= 6 && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4))); } };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  if (v > 1) { const a = 4 * v + 10; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(a + i, a + j, Math.max(Math.abs(i), Math.abs(j)) !== 1); }
  for (let i = 0; i < 9; i++) { FN[8][i] = FN[i][8] = true; } for (let i = 0; i < 8; i++) { FN[8][N - 1 - i] = FN[N - 1 - i][8] = true; }
  let k = 0; const total = all.length * 8;
  for (let right = N - 1; right >= 1; right -= 2) { if (right === 6) right = 5; const up = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < N; vert++) for (let j = 0; j < 2; j++) { const c = right - j, r = up ? N - 1 - vert : vert; if (FN[r][c]) continue;
      let d = 0; if (k < total) { d = (all[k >> 3] >> (7 - (k & 7))) & 1; k++; } M[r][c] = d ^ ((r + c) % 2 === 0 ? 1 : 0); } }
  const fd = 1 << 3; let rm = fd; for (let i = 0; i < 10; i++) rm = (rm << 1) ^ ((rm >>> 9) * 0x537); const fb = ((fd << 10) | rm) ^ 0x5412, bit = i => (fb >>> i) & 1;
  for (let i = 0; i <= 5; i++) M[i][8] = bit(i); M[7][8] = bit(6); M[8][8] = bit(7); M[8][7] = bit(8); for (let i = 9; i < 15; i++) M[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) M[8][N - 1 - i] = bit(i); for (let i = 8; i < 15; i++) M[N - 15 + i][8] = bit(i); M[N - 8][8] = 1;
  return M; }

// ---- the page a phone or computer opens (purple and sunset, one small file, no packages) ----
const phonePage = () => `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(t('xfer.web.title'))}</title>
<style>*{box-sizing:border-box}body{margin:0;font:16px system-ui,sans-serif;background:linear-gradient(160deg,#1a0f2e,#2b1446 60%,#4a1d3f);color:#f4f1ea;min-height:100vh}
main{max-width:720px;margin:0 auto;padding:18px}h1{font-size:22px;margin:4px 0 16px;background:linear-gradient(90deg,#ffb27a,#ff7a1a,#ff3d7f);-webkit-background-clip:text;background-clip:text;color:transparent}
.card{background:#24133aee;border:1px solid #4b2a6b;border-radius:14px;padding:16px;margin-bottom:14px}input{font:28px monospace;letter-spacing:6px;width:100%;padding:10px;border-radius:10px;border:2px solid #7a3cff;background:#140a24;color:#fff;text-align:center}
button,.tab{font:inherit;border:0;border-radius:10px;padding:10px 14px;color:#160c04;background:linear-gradient(90deg,#ff7a1a,#ff3d7f);font-weight:700;cursor:pointer}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.tab{background:#3a2058;color:#e8dcff}.tab.on{background:linear-gradient(90deg,#ff7a1a,#ff3d7f);color:#160c04}
#drop{border:2px dashed #ff7a1a;border-radius:14px;padding:26px;text-align:center;color:#ffb27a;margin-bottom:12px}#drop.over{background:#ff7a1a22}
.f{display:flex;justify-content:space-between;gap:8px;padding:9px 2px;border-bottom:1px solid #3a2058;word-break:break-all}.f a{color:#ffb27a}.s{color:#a99bc4;white-space:nowrap}
/* (the one loader: the coloured pills, 18 Dec 2026, the same five as the console's drawPillRow) */.bar{position:relative;width:244px;height:9px;margin:6px 0 10px;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='244' height='9'%3E%3Crect x='0' width='40' height='9' rx='4.5'/%3E%3Crect x='51' width='40' height='9' rx='4.5'/%3E%3Crect x='102' width='40' height='9' rx='4.5'/%3E%3Crect x='153' width='40' height='9' rx='4.5'/%3E%3Crect x='204' width='40' height='9' rx='4.5'/%3E%3C/svg%3E");mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='244' height='9'%3E%3Crect x='0' width='40' height='9' rx='4.5'/%3E%3Crect x='51' width='40' height='9' rx='4.5'/%3E%3Crect x='102' width='40' height='9' rx='4.5'/%3E%3Crect x='153' width='40' height='9' rx='4.5'/%3E%3Crect x='204' width='40' height='9' rx='4.5'/%3E%3C/svg%3E")}.bar::before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#ff5fa2 0px 40px,transparent 40px 51px,#ff9a3c 51px 91px,transparent 91px 102px,#ffd23f 102px 142px,transparent 142px 153px,#39c6ff 153px 193px,transparent 193px 204px,#a78bfa 204px 244px);opacity:.2}.bar i{position:absolute;left:0;top:0;display:block;height:100%;width:0;background:linear-gradient(90deg,#ff5fa2 0px 40px,transparent 40px 51px,#ff9a3c 51px 91px,transparent 91px 102px,#ffd23f 102px 142px,transparent 142px 153px,#39c6ff 153px 193px,transparent 193px 204px,#a78bfa 204px 244px) 0 0/244px 9px no-repeat;filter:drop-shadow(0 0 3px rgba(255,255,255,.35))}.err{color:#ff8a8a}</style></head>
<body><main><h1>${h(t('xfer.web.title'))}</h1>
<div id="login" class="card" hidden><p>${h(t('xfer.web.typepin'))}</p><form id="pf"><input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"><p><button>${h(t('bt.connect'))}</button> <span id="pe" class="err"></span></p></form></div>
<div id="app" hidden><div class="tabs" id="tabs"></div><div id="drop" class="card"><p>${h(t('xfer.web.drop'))}</p><button id="pick">${h(t('xfer.web.choose'))}</button><input id="file" type="file" multiple hidden></div><div id="q"></div><div class="card" id="list"></div></div>
<p class="s" style="white-space:normal">${h(t('xfer.web.foot'))}</p></main>
<script>const $=s=>document.querySelector(s);let F=[],cur='games';const W={free:${js(t('xfer.web.free'))},none:${js(t('xfer.web.none'))},wait:${js(t('xfer.web.wait'))},of:${js(t('xfer.web.of'))},done:${js(t('xfer.web.done'))},fail:${js(t('xfer.web.fail'))},lost:${js(t('xfer.web.connlost'))}},w=(k,v)=>W[k].replace(/\\{(\\w+)\\}/g,(_,n)=>v[n]);
const mb=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
const esc=s=>s.replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
async function start(){const r=await fetch('/folders');if(r.status===401){$('#login').hidden=false;$('#app').hidden=true;return}F=(await r.json()).folders;$('#login').hidden=true;$('#app').hidden=false;tabs();list()}
function tabs(){$('#tabs').innerHTML=F.map(f=>'<button class="tab'+(f.id===cur?' on':'')+'" data-f="'+f.id+'">'+f.name+'</button>').join('');$('#drop').hidden=!F.find(f=>f.id===cur).up}
$('#tabs').onclick=e=>{const b=e.target.closest('[data-f]');if(b){cur=b.dataset.f;tabs();list()}};
async function list(){const r=await fetch('/list?f='+cur);if(r.status===401)return start();const d=await r.json();
$('#list').innerHTML=(d.free!=null?'<p class="s">'+w('free',{size:mb(d.free)})+'</p>':'')+(d.files.length?d.files.map(f=>'<div class="f"><a href="/get?f='+cur+'&n='+encodeURIComponent(f.name)+'" download>'+esc(f.name)+'</a><span class="s">'+mb(f.size)+'</span></div>').join(''):'<p class="s">'+W.none+'</p>')}
$('#pf').onsubmit=async e=>{e.preventDefault();const r=await fetch('/pin',{method:'POST',body:$('#pin').value.trim()});if(r.ok)start();else $('#pe').textContent=(await r.json()).why};
let busy=Promise.resolve();
function send(files){for(const f of files){const row=document.createElement('div');row.className='card';row.innerHTML='<div class="f"><span>'+esc(f.name)+'</span><span class="s">'+W.wait+'</span></div><div class="bar"><i></i></div>';$('#q').prepend(row);const to=cur;
busy=busy.then(()=>new Promise(ok=>{const x=new XMLHttpRequest(),s=row.querySelector('.s'),b=row.querySelector('i');x.open('PUT','/put?f='+to+'&n='+encodeURIComponent(f.name));
x.upload.onprogress=e=>{if(e.lengthComputable){b.style.width=(100*e.loaded/e.total)+'%';s.textContent=w('of',{p:Math.floor(100*e.loaded/e.total),size:mb(e.total)})}};
x.onload=()=>{let y='';try{y=JSON.parse(x.responseText).why||''}catch{}s.textContent=x.status===200?W.done:y||W.fail;if(x.status===200)b.style.width='100%';else s.className='err';if(to===cur)list();ok()};
x.onerror=()=>{s.textContent=W.lost;s.className='err';ok()};x.send(f)}))}}
$('#pick').onclick=()=>$('#file').click();$('#file').onchange=e=>{send(e.target.files);e.target.value=''};
const d=$('#drop');['dragenter','dragover'].forEach(t=>d.addEventListener(t,e=>{e.preventDefault();d.classList.add('over')}));['dragleave','drop'].forEach(t=>d.addEventListener(t,e=>{e.preventDefault();d.classList.remove('over')}));
d.addEventListener('drop',e=>send(e.dataTransfer.files));start();</script></body></html>`;
