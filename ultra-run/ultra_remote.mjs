// Checked-against: ultra_net.mjs (rooms between R36 consoles: its sockets are the runtime's own and are not handed to a game),
// ultra_video.mjs (plays a movie file full screen through GStreamer: how the decoder is chosen is taken from it; it reads no
// network stream and hands a game no picture), ultra-run.mjs (the runtime gives a game web requests and no UDP, TCP or TLS
// call of its own), settings/profiles.mjs (isKid), ultra_net_server.mjs (the console's own ports), our notes
// (the TV Remote app's needs) and the universal-remote folder beside it (the Universal Remote app's drone drivers). Nothing existing does this.
// THE REMOTE DOOR: window.ultraRemote. It lets ONE KIND of app, a remote control for the person's own things, talk to devices
// on the home Wi-Fi in the ways a web request cannot: UDP (and the multicast groups devices are found by), TCP, TLS, and a
// picture from an RTSP or UDP video stream through the console's own decoder.
// THE RULES (24 Dec 2026), every one tested in ultra_remote.test.mjs:
//  1. Only the apps in ultra_remote_apps.mjs, and only a copy that (a) came as OUR signed Store package: the package's signed
//     list of files is kept beside the game by the store (.ultra-store.sig.json), its signature is checked again here with
//     the console's trusted keys, it names this id, and every file is the one it lists; a folder that merely has the name is
//     nothing (an app sent from a person's account lands under a my- name and can never be here); and (b) is a reviewed
//     version: the sha256 of the unpacked folder is in the list. (The website hashes the zip, not the folder: each reviewed
//     version has two values, written side by side in the review record.) The app then runs only from the bytes that were
//     checked (pinPack: the runtime reads the app's files from that copy, and no module from outside it).
//  2. The person says yes on the console the first time an app uses the door; no is kept too. The question is the system's,
//     over the app, and takes only a fresh press made half a second or more after it appears. A run that was started with
//     keys of its own (the test flags: --keys, --prekeys, --autostart, a pilot) is never asked: a scripted press is not a
//     person's yes, so there the door refuses unless a person said yes on that console before. The question is drawn on a
//     layer of the runtime's own that is not in the app's page, with the runtime's own copies of the drawing calls, and read
//     by the runtime's own key reader (host.systemLayer and host.systemKeys, ultra-run.mjs). A yes counts only after the
//     screen has really drawn the question. Times are read from a clock taken when the runtime loads, which only goes forward.
//  3. Addresses: plain text and a whole-number port, made so once at the start. Only a private address inside the Wi-Fi's
//     own network: never the USB cable's network, never this console's own addresses, never a name on the internet, never a
//     number written with leading zeros, and by TCP never the network's own or broadcast address.
//  4. THE ROUTER IS SHUT, every port, TCP and UDP; and when the router is not known, everything is shut. Two narrow openings,
//     each decided by the system: (a) a device that is itself the network (a drone or camera car on its own Wi-Fi): only when
//     there is no internet through that Wi-Fi (asked at each new connection), the person has said yes for THAT network (by
//     name and access point; a network that ever had internet here loses its yes for good), and only on the ports in the
//     app's entry in the list; if internet appears, what is open to it is closed. (b) when this console hosts the hotspot,
//     its clients, on the same ports, never the console itself. Where the router is, which network this is and whether the
//     console hosts it are asked of the system AFRESH at each new connection and waited for; an answer that fails means shut.
//     If the Wi-Fi link changed while the system was being asked, it is asked again; after three tries, shut. When nothing of
//     the app is open any more, or internet appears, or the network changes, the device's network is forgotten: its gateway
//     is heard again only after the app is let through again.
//  5. (Kids mode changes nothing here since 25 Dec 2026: it only hides games and online play.)
//  6. Limits: 12 things open at once (a place is taken before the first wait), 400 sends and 1 MB a second, one video, only
//     a Uint8Array is sent and it is copied first. New addresses: 16 a minute; 40 a second for at most a minute after
//     search(), which works once a minute and only after a fresh press.
//  7. UDP ports: 0 or 1024 to 65535, never one of the console's own; shared with what already has it only for 5353 and 1900.
//  8. TLS: a device signs its own certificate, so it is kept at pairing and a different one is refused ever after.
//  9. The kept file (the yes, the pins, the kept values, the console's key) is the system's: folder 700, file 600, written
//     beside and renamed, never through a link; a file that cannot be read means refuse, never "nothing kept".
// 10. Video: the console's GStreamer never dials a device itself. An RTSP camera is reached through a relay that dials only
//     the checked address, refuses a redirect and keeps every address in the camera's answers on the relay. UDP video comes
//     in on the door's own socket, from the named device only, and is fed to the decoder.
// The door's calls take and
// give plain data only (text, numbers, bytes).
//   can() -> {udp, tcp, tls, video: 'hw' | 'sw' | null, identity}
//   udp({port, groups, broadcast}) -> sock   sock.port, sock.send(bytes, host, port) -> bool, sock.onmessage = (bytes, {host, port}) => {}, sock.close()
//   tcp(host, port, {timeout}) -> conn        conn.write(bytes) -> bool, conn.onmessage = bytes => {}, conn.onclose, conn.close()
//   tls(host, port, {timeout, pin, pairing, own}) -> conn + conn.peer {fingerprint, raw, n, e}
//   forget(pin)   identity() -> {cert, n, e}   keep(name, text) / kept(name)   open(host, port, ms)   alive(host, ms)   mac(host)
//   me(host) -> this console's address towards host      me() -> {address, netmask, broadcast} of the Wi-Fi, or null
//   search(ms) -> bool      video(source) -> {onframe: jpegBytes => {}, close()}
//       source: {kind: 'rtsp', url} | {kind: 'h264-udp' | 'h265-udp' | 'rtp-jpeg-udp', port, from}   (from: the device that sends it)
// Every refusal is an Error whose .refused says which rule.
import {setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import dgram from 'node:dgram';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';
import {spawn, execFile} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, lstatSync, renameSync, chmodSync, unlinkSync, realpathSync} from 'node:fs';
import {networkInterfaces} from './ultra_netcards.mjs';
import {fileURLToPath} from 'node:url';
import {makeIdentity, rsaNumbers} from './ultra_remote_cert.mjs';
import {checkSigned} from './ultra_update.mjs';
import {APPS} from './ultra_remote_apps.mjs';
export {APPS};

// (taken now, before any app's code runs: an app that later swaps these for its own does not change what the door does)
const hrNow = process.hrtime.bigint.bind(process.hrtime), mono = () => Number(hrNow() / 1000000n);   // (a clock that only goes forward, and not the app's Date.now)
const later = setTimeout, every = setInterval, unlater = clearTimeout, unevery = clearInterval, ownProp = Object.defineProperty;
const jsonRead = JSON.parse, jsonText = JSON.stringify, isInt = Number.isInteger, U8 = Uint8Array, copyOf = Buffer.from.bind(Buffer), isU8 = v => v instanceof U8;
const within = (list, v) => { for (let i = 0; i < list.length; i++) if (list[i] === v) return true; return false; };
export const GROUPS = Object.freeze(['224.0.0.251', '239.255.255.250']);   // mDNS; SSDP and ONVIF discovery
const SHARED = [5353, 1900];                                                // the only UDP ports taken alongside what already has them
const OWN_PORTS = [8740, 8080, 8081, 47800, 47801, 47810];                  // the console's own: the link, its game and pad servers, the room server, its beacon and relay
const CABLE = [{address: '10.55.0.1', netmask: '255.255.255.0'}, {address: '10.77.0.1', netmask: '255.255.255.0'}];   // the USB cable's networks: never
const MAX_OPEN = 12, MAX_SENDS = 400, MAX_BYTES = 1024 * 1024, MAX_PACKET = 2048, NEW_A_MINUTE = 16, NEW_A_SECOND = 40;

const refuse = (why, text) => Object.assign(new Error('ultraRemote: ' + text), {refused: why});
// (an address is read with nothing an app could swap for its own: no pattern, no method of a text or a list; only the letters themselves)
const quad = h => { if (typeof h !== 'string') return null; const n = h.length; if (n < 7 || n > 15) return null; const p = [0, 0, 0, 0]; let k = 0, digits = 0, v = 0, first = '';
  for (let i = 0; i <= n; i++) { const c = i < n ? h[i] : '.';
    if (c === '.') { if (!digits || (digits > 1 && first === '0') || v > 255 || k > 3) return null; p[k++] = v; digits = 0; v = 0; }
    else if (c >= '0' && c <= '9') { if (!digits) first = c; if (++digits > 3) return null; v = v * 10 + (+c); } else return null; }
  return k === 4 ? p : null; };
/** a name on the home network: letters, digits and dashes, then .local (read the same plain way) */
const localName = h => { if (typeof h !== 'string') return false; const n = h.length, lo = '.local', up = '.LOCAL'; if (n < 7 || n > 69) return false;
  for (let i = 0; i < 6; i++) { const c = h[n - 6 + i]; if (c !== lo[i] && c !== up[i]) return false; }
  for (let i = 0; i < n - 6; i++) { const c = h[i]; if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '-')) return false; } return true; };
const num = p => ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
/** a private IPv4 address written the one plain way: never loopback, never the open internet, never with leading zeros */
export function isPrivate(ip) { const p = quad(ip); if (!p) return false; const a = p[0], b = p[1]; return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254); }
/** is ip inside one of these networks ({address, netmask})? */
export function onNet(ip, nets) { const p = quad(ip); if (!p || !nets) return false; for (let i = 0; i < nets.length; i++) { const n = nets[i], a = n && quad(n.address), m = n && quad(n.netmask); if (a && m && ((num(p) & num(m)) >>> 0) === ((num(a) & num(m)) >>> 0)) return true; } return false; }
/** is ip a network's own first or last (broadcast) address? */
export function edgeOf(ip, nets) { const p = quad(ip); if (!p || !nets) return false; for (let i = 0; i < nets.length; i++) { const n = nets[i], a = n && quad(n.address), m = n && quad(n.netmask); if (!a || !m) continue; const base = (num(a) & num(m)) >>> 0, last = (base | (~num(m) >>> 0)) >>> 0; if (num(p) === base || num(p) === last) return true; } return false; }
/** the Wi-Fi's own IPv4 networks: only interfaces named wl..., never the USB cable or loopback */
export const ownNets = (all = networkInterfaces()) => { const out = []; try { for (const name of Object.keys(all)) if (/^wl/.test(name)) for (const a of all[name] || []) if (a.family === 'IPv4' && !a.internal) out.push({address: a.address, netmask: a.netmask, name}); } catch {} return out; };
/** the MAC the system has learnt for ip, from the kernel's table text */
export function macFrom(table, ip) { for (const l of String(table).split('\n')) { const f = l.trim().split(/\s+/); if (f[0] === ip && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(f[3] || '') && f[3] !== '00:00:00:00:00:00') return f[3].toLowerCase(); } return null; }

// ---- the app's own bytes: read once, checked, and served from that copy (rule 1) ----
const SIGNED = '.ultra-store.sig.json', STORE_FILES = ['.ultra-store.json', SIGNED];   // the store's two records beside a game: not the game's own files
const sha256 = b => createHash('sha256').update(b).digest('hex');
const walk = (dir, rel, out) => { for (const n of readdirSync(dir).sort()) { const f = path.join(dir, n), r = rel ? rel + '/' + n : n, st = lstatSync(f); if (!rel && within(STORE_FILES, n)) continue; if (st.isSymbolicLink()) throw refuse('pack', 'a link inside the app'); if (st.isDirectory()) walk(f, r, out); else out.push(r); } return out; };
const hashOf = (files, read) => { const h = createHash('sha256'); for (const r of files) { h.update(r + '\0'); h.update(createHash('sha256').update(read(r)).digest()); } return h.digest('hex'); };
/** the sha256 of a game's unpacked folder as it stands: every file's path and bytes, in path order (the store's two records
 *  beside the game are not part of it). This is the value the list holds; the website's value for the same version is of the zip. */
export function packHash(dir) { return hashOf(walk(dir, '', []), r => readFileSync(path.join(dir, r))); }
/** did this copy come as our signed Store package? The version it is, or null. env: what the store kept ({manifest, sig});
 *  bytes: the game's files as read (path -> bytes); check: the console's own signature check (ultra_update.mjs checkSigned). */
export function signedPack(env, game, bytes, check = checkSigned) {
  try { if (!env || typeof env.manifest !== 'string' || check('package', copyOf(env.manifest, 'utf8'), env.sig) !== null) return null;
    const pkg = jsonRead(env.manifest); if (!pkg || pkg.id !== game || typeof pkg.version !== 'string' || !pkg.files || typeof pkg.files !== 'object') return null;
    const names = Object.keys(pkg.files); if (names.length !== bytes.size) return null;
    for (let i = 0; i < names.length; i++) { const b = bytes.get(names[i]), f = pkg.files[names[i]]; if (!b || !f || b.length !== f.size || sha256(b) !== f.sha256) return null; }
    return pkg.version; } catch { return null; }
}
/** pinPack(site, game, apps) -> null for a game that is not a signed, reviewed copy of a listed app; else the pinned copy:
 *  {hash, version, entry, covers(file), readFileSync(file), readFile(file), mayLoad(url, here)}: every later read of a file under
 *  the games folder comes from the bytes that were checked, and a file outside the app's own folder there (another game's) is "not found". */
export function pinPack(site, game, apps = APPS, log = () => {}, check = checkSigned) {
  if (!Object.prototype.hasOwnProperty.call(apps, game)) return null;
  const real = f => { try { return realpathSync(f); } catch { return f; } }, root = path.resolve(site), dir = path.resolve(site, game), realDir = real(dir), bytes = new Map(); let hash = '', env = null;   // (on the console the game's folder is a link into the store: both names are the app's own)
  try { const files = walk(dir, '', []); for (const r of files) bytes.set(r, readFileSync(path.join(dir, r))); hash = hashOf(files, r => bytes.get(r));
    const st = lstatSync(path.join(dir, SIGNED)); if (!st.isSymbolicLink() && st.isFile()) env = jsonRead(readFileSync(path.join(dir, SIGNED), 'utf8')); } catch (e) { if (!bytes.size) { log('remote: ' + game + ' could not be read whole: no door'); return null; } }
  const version = signedPack(env, game, bytes, check); if (version === null) { log('remote: this copy of ' + game + ' did not come as a signed Store package: no door'); return null; }
  if (!within(apps[game].versions, hash)) { log('remote: this copy of ' + game + ' is not a reviewed version (' + hash.slice(0, 12) + '): no door'); return null; }
  const asPath = f => { if (f instanceof URL) return fileURLToPath(f); const t = String(f); return path.resolve(t.startsWith('file:') ? fileURLToPath(t) : t); };
  const under = (top, f) => { const rel = path.relative(top, f); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : null; };
  const mine = p => under(dir, p) || under(realDir, p), find = f => { const rel = mine(asPath(f)); return rel ? bytes.get(rel.split(path.sep).join('/')) || null : null; };
  const miss = f => Object.assign(new Error('ENOENT: not in the reviewed copy, ' + path.basename(String(f))), {code: 'ENOENT'});
  return Object.freeze({hash, version, game, entry: apps[game],
    covers(f) { try { const p = asPath(f); return p === root || under(root, p) !== null || p === realDir || under(realDir, p) !== null; } catch { return false; } },
    readFileSync(f, enc) { const b = find(f); if (!b) throw miss(f); return enc ? b.toString(typeof enc === 'string' ? enc : enc.encoding || 'utf8') : copyOf(b); },
    readFile(f, enc) { try { return Promise.resolve(this.readFileSync(f, enc)); } catch (e) { return Promise.reject(e); } },
    /** may a module at this address be loaded while the app runs? Only the app's own files and the runtime's own (under here,
     *  by its real path, and never its state folder, where a game may write). Never anything else in the games folder (by its
     *  name or its real path, wherever that folder is), a folder that merely is called node_modules, a made-up module
     *  (data: or blob:) or one from the network. */
    mayLoad(url, here) { const u = String(url); if (u.startsWith('node:')) return true; if (!u.startsWith('file:')) return false;
      try { const p = asPath(u.split(/[?#]/)[0]); if (mine(p)) return true; const rp = real(p), rh = real(path.resolve(here)), games = real(root); if (mine(rp)) return true;
        if (p === root || under(root, p) !== null || rp === games || under(games, rp) !== null) return false;   // (anything else in the games folder, by its name or its real path: another game's, never)
        return under(rh, rp) !== null && rp !== path.join(rh, 'state') && under(path.join(rh, 'state'), rp) === null && under(real(path.join(rh, 'state')), rp) === null; } catch { return false; } }});
}

// ---- the system's own kept file (rule 9) ----
/** fileStore(file) -> {read(), write(v)}. read() gives {} only when there is no file; anything else that is not a whole,
 *  plain file of ours throws, so the door refuses and never mistakes a damaged file for "nothing kept". */
export function fileStore(file) {
  const dir = path.dirname(file), bad = t => refuse('store', 'the door\'s kept file ' + t);
  const sure = () => { mkdirSync(dir, {recursive: true, mode: 0o700}); const d = lstatSync(dir); if (d.isSymbolicLink() || !d.isDirectory()) throw bad('folder is not a plain folder'); try { chmodSync(dir, 0o700); } catch {} };
  return {
    read() { let st; try { st = lstatSync(file); } catch (e) { if (e.code === 'ENOENT') return {}; throw bad('cannot be looked at'); }
      if (st.isSymbolicLink() || !st.isFile()) throw bad('is not a plain file');
      let v; try { v = jsonRead(readFileSync(file, 'utf8')); } catch { throw bad('cannot be read'); } if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('cannot be read'); return v; },
    write(v) { sure(); const tmp = file + '.' + process.pid + '.' + randomBytes(6).toString('hex') + '.new';
      try { writeFileSync(tmp, jsonText(v), {mode: 0o600, flag: 'wx'}); try { chmodSync(tmp, 0o600); } catch {} renameSync(tmp, file); } catch (e) { try { unlinkSync(tmp); } catch {} throw bad('cannot be written'); } }};
}

/** cuts GStreamer's multipart output into JPEG pictures (start mark to end mark) */
export function jpegCutter(max = 4 * 1024 * 1024) {
  let buf = Buffer.alloc(0); const SOI = Buffer.from([0xFF, 0xD8]), EOI = Buffer.from([0xFF, 0xD9]);
  return chunk => { const out = []; buf = buf.length ? Buffer.concat([buf, chunk]) : chunk; if (buf.length > max) { buf = Buffer.alloc(0); return out; }
    for (;;) { const s = buf.indexOf(SOI); if (s < 0) { buf = buf.subarray(Math.max(0, buf.length - 1)); break; } const e = buf.indexOf(EOI, s + 2); if (e < 0) { if (s) buf = buf.subarray(s); break; }
      out.push(new U8(buf.subarray(s, e + 2))); buf = buf.subarray(e + 2); }
    return out; };
}
const KINDS = ['rtsp', 'h264-udp', 'h265-udp', 'rtp-jpeg-udp'], RTSP = /^rtsp:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?(\/[A-Za-z0-9/._~%?=&+-]*)?$/i;
/** the GStreamer line for a source. Video bytes come in on the decoder's own input (fd 0), fed by the door, or, for RTSP,
 *  from the door's relay ({kind: 'rtsp', relay: its port on 127.0.0.1, path}): the decoder itself dials no device, and this
 *  takes no address at all, so it cannot be handed a camera's.
 *  dec: {h264, h265} decoder element names (null when the console has none). Throws when it cannot be shown. */
export function videoPipeline(source, dec = {}) {
  const tail = ['!', 'videoconvert', '!', 'videorate', 'drop-only=true', 'max-rate=20', '!', 'jpegenc', 'quality=70', '!', 'multipartmux', 'boundary=frame', '!', 'fdsink', 'fd=1'];
  if (!source || !within(KINDS, source.kind)) throw refuse('source', 'not a video source this door knows');
  if (source.kind === 'rtsp') { const port = source.relay, at = source.path === undefined ? '/' : source.path;
    if (!isInt(port) || port < 1 || port > 65535 || typeof at !== 'string' || !/^\/[A-Za-z0-9/._~%?=&+-]*$/.test(at)) throw refuse('address', 'the camera is reached through the door\'s relay only');
    return ['-q', 'rtspsrc', 'location=rtsp://127.0.0.1:' + port + at, 'latency=100', 'protocols=tcp', '!', 'decodebin', ...tail]; }
  if (source.kind === 'h264-udp') { if (!dec.h264) throw refuse('no-decoder', 'this console has no H.264 decoder'); return ['-q', 'fdsrc', 'fd=0', '!', 'h264parse', '!', dec.h264, ...tail]; }
  if (source.kind === 'h265-udp') { if (!dec.h265) throw refuse('no-decoder', 'this console has no H.265 decoder'); return ['-q', 'fdsrc', 'fd=0', '!', 'h265parse', '!', dec.h265, ...tail]; }
  return ['-q', 'fdsrc', 'fd=0', '!', 'application/x-rtp-stream,media=video,clock-rate=90000,encoding-name=JPEG,payload=26', '!', 'rtpstreamdepay', '!', 'rtpjpegdepay', '!', 'multipartmux', 'boundary=frame', '!', 'fdsink', 'fd=1'];
}
/** rtspRelay(ip, port) -> Promise<{port, close()}>: a listener on 127.0.0.1 for the console's own decoder. Each connection is
 *  passed on to ip:port and nowhere else. A camera's answer that would send the decoder elsewhere is refused (a redirect) or
 *  rewritten to the relay (an address in its Content-Base, Content-Location or a=control lines that names the camera itself);
 *  an address that names anything else ends the connection. connect: how to dial (net.connect unless a test hands one in). */
export function rtspRelay(ip, port, log = () => {}, connect = o => net.connect(o)) {
  return new Promise((ok, no) => { const live = new Set(); let me = 0;
    const srv = net.createServer(c => { const from = String(c.remoteAddress || '').replace('::ffff:', ''); if (from !== '127.0.0.1' || live.size >= 4) return c.destroy();
      const up = connect({host: ip, port}), end = () => { live.delete(c); c.destroy(); up.destroy(); }; live.add(c); let buf = Buffer.alloc(0);
      c.on('data', d => { try { up.write(d); } catch {} }); c.on('error', end); c.on('close', end); up.on('error', end); up.on('close', end);
      const mineOnly = t => { let ok2 = true; const out = t.replace(/rtsp:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?/gi, (all, h, p) => { if (h === ip && (Number(p) || 554) === port) return 'rtsp://127.0.0.1:' + me; ok2 = false; return all; }); return ok2 ? out : null; };
      up.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d;
        for (;;) { if (!buf.length) return;
          if (buf[0] === 0x24) { if (buf.length < 4) return; const n = 4 + buf.readUInt16BE(2); if (buf.length < n) return; c.write(buf.subarray(0, n)); buf = buf.subarray(n); continue; }   // a video packet inside the same connection
          const e = buf.indexOf('\r\n\r\n'); if (e < 0) { if (buf.length > 65536) end(); return; }
          let head = buf.subarray(0, e + 4).toString('latin1'); const m = /^content-length:\s*(\d+)/im.exec(head), size = m ? Number(m[1]) : 0, n = e + 4 + size; if (size > 262144) return end(); if (buf.length < n) return;
          let body = buf.subarray(e + 4, n).toString('latin1'); buf = buf.subarray(n);
          if (/^RTSP\/\d\.\d\s+3\d\d/.test(head) || /^location:/im.test(head)) { log('remote: the camera tried to send the picture elsewhere: refused'); return end(); }
          const h2 = mineOnly(head), b2 = mineOnly(body); if (h2 === null || b2 === null) { log('remote: the camera named another address: refused'); return end(); }
          head = m ? h2.replace(/^content-length:\s*\d+/im, 'Content-Length: ' + Buffer.byteLength(b2, 'latin1')) : h2; c.write(Buffer.from(head + b2, 'latin1')); } }); });
    srv.on('error', () => no(refuse('failed', 'the relay could not start'))); srv.listen(0, '127.0.0.1', () => { me = srv.address().port; ok({port: me, close() { for (const c of [...live]) c.destroy(); try { srv.close(); } catch {} }}); }); });
}

/** createDoor(o) -> the door. Everything outside it is handed in, so each rule can be tested by itself:
 *  o.listed (a reviewed copy of a listed app); o.entry (the app's entry: {device: {udp, tcp}});
 *  o.consent {get() -> true | false | undefined, set(v), ask() -> Promise<bool>}; o.store and o.netStore {read(), write(v)}
 *  (the app's kept file; the system's kept answers about networks); o.nets() -> the Wi-Fi's networks; o.gateway() -> the
 *  router's address or null; o.hosting() -> this console hosts the hotspot; o.internet() -> (a promise of) internet through
 *  the Wi-Fi now; o.network() -> {name, ap} or null; o.askNetwork(name) -> Promise<bool>; o.pressed() -> when a real button
 *  was last pressed; o.moved() -> a mark that changes when the Wi-Fi link changes; o.lookup(name); o.rule(ip) and o.own() (only the tests replace these, to use loopback);
 *  o.identity {get(), make()}; o.arp(); o.gst {launch, h264, h265, hw}; o.spawn; o.tlsConnect; o.now; o.watchMs; o.log. */
export function createDoor(o = {}) {
  const log = o.log || (() => {}), open = new Set(), now = o.now || mono, nets = () => (o.nets ? o.nets() : ownNets());
  const rule = o.rule || (ip => isPrivate(ip) && onNet(ip, nets()) && !onNet(ip, CABLE)), own = o.own || (() => { const out = ['127.0.0.1']; for (const n of nets()) out.push(n.address); return out; });
  const lookup = o.lookup || (n => new Promise((ok, no) => dns.lookup(n, {family: 4}, (e, a) => e ? no(e) : ok(a))));
  const mem = () => { let v = {}; return {read: () => v, write: x => { v = x; }}; }, store = o.store || mem(), netStore = o.netStore || mem(), entry = (o.entry && o.entry.device) || {udp: [], tcp: []};
  let asking = null, askingNet = null, sends = 0, bytes = 0, tick = now(), videoBusy = false, held = 0, searchUntil = 0, searchAt = -1e12, pressUsed = 0, watch = null, heardKey = null;
  const known = new Set(), minute = [], second = [];
  // rule 4: what the system says about the Wi-Fi. Asked afresh and waited for at each new connection (age 0); a UDP packet to an
  // address already checked on that socket, or a packet coming in, may use a look up to age milliseconds old. A failed answer is "not known".
  // o.moved() is a mark the system changes whenever the Wi-Fi link drops or joins (null: not known): an older look is used only while the mark stands.
  let seen = null, seenAt = -1e12, shared = null;
  const mark = () => { try { return o.moved ? o.moved() : undefined; } catch { return null; } };
  const lookNow = async () => {
    for (let tries = 0; tries < 3; tries++) { let gw = null, nw = null, host = false; const token = mark();
      try { gw = o.gateway ? await o.gateway() : null; } catch { gw = null; } try { nw = o.network ? await o.network() : null; } catch { nw = null; } try { host = o.hosting ? (await o.hosting()) === true : false; } catch { host = false; }
      if (mark() !== token) continue;   // (the Wi-Fi link changed while the system was being asked: what it said may be about the place just left)
      seen = {gw: quad(gw) ? gw : null, net: nw, key: netKey(nw), hosting: host, token}; seenAt = now(); return seen; }
    seen = {gw: null, net: null, key: null, hosting: false, token: null}; seenAt = -1e12; return seen; };   // (three tries and the link was never still: not known, so shut)
  const facts = age => { if (!(age > 0)) return lookNow(); const token = mark(); if (seen && token !== null && token === seen.token && now() - seenAt <= age) return Promise.resolve(seen); return shared || (shared = lookNow().then(f => { shared = null; return f; }, e => { shared = null; throw e; })); };
  const kept = () => { try { return store.read(); } catch (e) { throw e && e.refused ? e : refuse('store', 'the door\'s kept file cannot be read'); } };
  // rules 1 and 2, asked before anything is opened
  async function gate() {
    if (!o.listed) throw refuse('not-listed', 'this app may not use the remote door');
    kept();
    let said = o.consent ? o.consent.get() : false;
    if (said === undefined) { asking = asking || Promise.resolve().then(() => o.consent.ask()).then(v => { if (v === true || v === false) o.consent.set(v); asking = null; return v === true; }, () => { asking = null; return false; }); said = await asking; }   // (only a plain yes or a plain no is kept; anything else is "not now": refused, and asked again next time)
    if (said !== true) throw refuse('no-consent', 'the person has not said yes');
  }
  // rule 6, places: taken at once, given back once
  const take = () => { if (held >= MAX_OPEN) throw refuse('too-many', 'too many things open'); held++; let done = false; return () => { if (!done) { done = true; held--; } }; };
  const spend = n => { const t = now(); if (t - tick >= 1000) { tick = t; sends = 0; bytes = 0; } if (sends >= MAX_SENDS || bytes + n > MAX_BYTES) return false; sends++; bytes += n; return true; };
  // rule 6, new addresses: slowly, faster only while the person is searching
  function knock(ip) { if (known.has(ip)) return; const t = now(); while (minute.length && t - minute[0] >= 60000) minute.shift(); while (second.length && t - second[0] >= 1000) second.shift();
    if (t < searchUntil ? second.length >= NEW_A_SECOND : minute.length >= NEW_A_MINUTE) throw refuse('too-fast', 'too many new addresses at once'); minute.push(t); second.push(t); known.add(ip); }
  // rule 4: the router, and the two openings
  const netKey = n => n && typeof n.name === 'string' && typeof n.ap === 'string' && n.name && n.ap ? n.ap.toLowerCase() + '|' + n.name : null;
  const online = async () => { try { return (await (o.internet ? o.internet() : true)) !== false; } catch { return true; } };   // (not known counts as internet: shut)
  const ports = how => (how === 'udp' ? entry.udp : entry.tcp) || [];
  async function router(ip, port, how, age) {
    const f = await facts(age);
    if (f.hosting) { if (!within(ports(how), port)) throw refuse('router-port', 'not a port this app may use on the console\'s own hotspot'); return false; }
    if (!f.gw) throw refuse('router-unknown', 'the router is not known');
    if (ip !== f.gw) return false;
    const n = f.net, key = f.key, v = netStore.read(), had = v.hadInternet || {}, yes = v.device || {};
    if (await online()) { if (key && !had[key]) netStore.write({...v, hadInternet: {...had, [key]: true}, device: {...yes, [key]: false}}); throw refuse('router', 'not the router'); }
    if (!key || had[key]) throw refuse('router', 'not the router');
    if (!within(ports(how), port)) throw refuse('router-port', 'not a port this app may use on a device\'s own network');
    let said = yes[key];
    if (said === undefined) { if (!o.askNetwork) throw refuse('router', 'not the router'); askingNet = askingNet || Promise.resolve().then(() => o.askNetwork(n.name)).then(a => { if (a === true || a === false) { const w = netStore.read(); netStore.write({...w, device: {...(w.device || {}), [key]: a}}); } askingNet = null; return a === true; }, () => { askingNet = null; return false; }); said = await askingNet;
      const g = await facts(0); if (g.key !== key || g.gw !== ip || g.hosting) throw refuse('router', 'not the router'); }   // (the question may have stood for a while: is this still that network?)
    if (said !== true) throw refuse('router', 'not the router');
    if (await online()) throw refuse('router', 'not the router');
    heardKey = key; mind(); return true;   // (from now on this network's gateway is also heard, on every socket of the app: a drone sends its state and picture to ports the app only listens on)
  }
  // rule 3, then rule 4. host and port arrive already plain (see plain()). Gives the checked address and whether it is the device-network's own gateway.
  async function address(host, port, how, age = 0) {
    let ip = host; if (!quad(ip)) { if (!localName(ip)) throw refuse('address', 'not an address on the home Wi-Fi'); ip = String(await lookup(ip)); if (!quad(ip)) throw refuse('address', 'not an address on the home Wi-Fi'); }
    if (how === 'udp' && within(GROUPS, ip)) return {ip, gate: false};
    if (!rule(ip)) throw refuse('address', 'not an address on the home Wi-Fi');
    if (within(own(), ip)) throw refuse('own', 'not this console itself');
    if (how !== 'udp' && edgeOf(ip, nets())) throw refuse('address', 'not a device\'s own address');
    const g = await router(ip, port, how, age);
    knock(ip); return {ip, gate: g};
  }
  /** host as plain text and port as a whole number, read ONCE: what is checked is what is used */
  const plain = (host, port) => { const h = typeof host === 'string' ? host : String(host), p = typeof port === 'number' ? port : Number(String(port)); if (!isInt(p) || p < 1 || p > 65535) throw refuse('port', 'not a port'); return [h, p]; };
  // (rule 4a: while a device's network is remembered and anything of the app is open, even a socket that only listens, the system is
  // asked every 5 s. Internet appeared, or the network changed: forget it and close what was open to its gateway. Nothing open: forget it.)
  const mind = () => { if (watch || !heardKey) return; watch = every(async () => { const stop = () => { unevery(watch); watch = null; };
    if (!heardKey) return stop(); if (!open.size) { heardKey = null; return stop(); }
    if ((await facts(0)).key !== heardKey || await online()) { log('remote: internet appeared, or the network changed: closing what was open to its gateway'); heardKey = null; for (const x of [...open]) if (x.gateway) try { x.close(); } catch {} stop(); } }, o.watchMs || 5000); if (watch.unref) watch.unref(); };
  const wrap = (sock, ip, port, give, gateway) => { const c = {gateway, onmessage: null, onclose: null, write(b) { if (!isU8(b)) return false; const d = copyOf(b); if (!spend(d.length)) return false; sock.write(d); return true; }, close() { open.delete(c); give(); sock.destroy(); }};
    sock.on('data', d => { if (c.onmessage) c.onmessage(new U8(d)); }); sock.on('close', () => { open.delete(c); give(); if (c.onclose) c.onclose(); }); sock.on('error', () => {}); open.add(c); log('remote: open', ip + ':' + port); return c; };
  const dial = (make, ready, ip, port, timeout, give, gateway, check) => new Promise((ok, no) => { let s; try { s = make(); } catch { return no(refuse('failed', 'could not connect')); }   // (the error itself is not passed on: it may hold what was handed to it)
    const t = later(() => { s.destroy(); no(refuse('timeout', 'no answer')); }, timeout);
    s.once(ready, () => { unlater(t); if (s.remoteAddress && String(s.remoteAddress).replace('::ffff:', '') !== ip) { s.destroy(); return no(refuse('address', 'the connection went somewhere else')); }
      let extra = null; if (check) { try { extra = check(s); } catch (e) { s.destroy(); return no(e && e.refused ? e : refuse('failed', 'could not connect')); } } ok(Object.assign(wrap(s, ip, port, give, gateway), extra || {})); });
    s.once('error', e => { unlater(t); no(Object.assign(refuse('failed', 'could not connect'), {code: e && typeof e.code === 'string' ? e.code : undefined})); }); });
  const pinName = n => { if (typeof n !== 'string' || !/^[a-z0-9-]{1,40}$/.test(n)) throw refuse('pin', 'a kept certificate needs a short name'); return n; };
  const reach = async (how, host, port, timeout, make, ready, check) => { const give = take(); try { const [h, p] = plain(host, port); await gate(); const a = await address(h, p, how); return await dial(() => make(a.ip, p), ready, a.ip, p, timeout, give, a.gate, check); } catch (e) { give(); throw e; } };
  const door = {
    can: () => ({udp: true, tcp: true, tls: true, video: o.gst && o.gst.launch ? (o.gst.hw ? 'hw' : 'sw') : null, identity: !!o.identity}),
    async udp({port = 0, groups = [], broadcast = false} = {}) {
      const give = take(); try {
        const p = typeof port === 'number' ? port : Number(String(port)); if (!isInt(p) || !(p === 0 || (p >= 1024 && p <= 65535)) || within(OWN_PORTS, p)) throw refuse('port', 'not a port an app may listen on');
        const gs = []; for (const g of Array.isArray(groups) ? groups : []) { if (!within(GROUPS, g)) throw refuse('address', 'not a group devices are found by'); gs.push(g); }
        await gate();
        const s = dgram.createSocket({type: 'udp4', reuseAddr: within(SHARED, p)}); await new Promise((ok, no) => { s.once('error', () => no(refuse('port-in-use', 'that port is already used'))); s.bind(p, ok); });
        for (const g of gs) { let any = false; for (const n of nets()) try { s.addMembership(g, n.address); any = true; } catch {} if (!any) try { s.addMembership(g); } catch {} }
        if (broadcast === true) try { s.setBroadcast(true); } catch {}
        let going = 0, shut = false; const told = new Set(), end = () => { if (shut && !going) try { s.close(); } catch {} };
        const sock = {port: s.address().port, onmessage: null, gateway: false,
          send(b, host, sp) { if (shut || !isU8(b)) return false; let h, q; try { [h, q] = plain(host, sp); } catch { return false; } const d = copyOf(b); if (d.length > MAX_PACKET || !spend(d.length)) return false; going++; const to = h + ' ' + q, age = told.has(to) ? 1000 : 0; told.add(to);
            address(h, q, 'udp', age).then(a => { if (a.gate) sock.gateway = true; s.send(d, q, a.ip, () => { going--; end(); }); }, () => { going--; end(); }); return true; },
          close() { open.delete(sock); if (!shut) { shut = true; give(); } end(); }};
        // only the home network is heard: a packet from anywhere else is dropped; so is one from the router unless the app was let
        // through to it on THIS network; and when the router is not known, every packet is (what the system says may be 2 s old here)
        s.on('message', (m, r) => { if (!sock.onmessage) return; facts(2000).then(f => { if (shut || !sock.onmessage || !rule(r.address) || within(own(), r.address)) return;
          if (!f.hosting && (!f.gw || (r.address === f.gw && !(heardKey && heardKey === f.key)))) return; sock.onmessage(new U8(m), {host: r.address, port: r.port}); }, () => {}); });
        s.on('error', () => {}); open.add(sock); log('remote: udp', sock.port); return sock;
      } catch (e) { give(); throw e; }
    },
    tcp: (host, port, {timeout = 3000} = {}) => reach('tcp', host, port, timeout, (ip, p) => net.connect({host: ip, port: p}), 'connect'),
    async tls(host, port, {timeout = 4000, pin, pairing = false, own: mine = false} = {}) {
      const name = pinName(pin); let id = null;
      if (mine === true) { await gate(); try { id = o.identity ? (o.identity.get() || await o.identity.make()) : null; } catch { id = null; } if (!id) throw refuse('no-identity', 'this console has no identity of its own yet'); }
      return reach('tls', host, port, timeout, (ip, p) => (o.tlsConnect || tls.connect)({host: ip, port: p, cert: id ? id.cert : undefined, key: id ? id.key : undefined, rejectUnauthorized: false}), 'secureConnect',
        s => { const c = s.getPeerCertificate(true) || {}, fp = String(c.fingerprint256 || ''); if (!fp) throw refuse('certificate', 'the device showed no certificate');
          const v = kept(), pins = v.pins || {};
          if (pins[name] && pins[name] !== fp) throw refuse('changed-certificate', 'this is not the same device as the one paired before: pair it again if it is yours');
          if (!pins[name]) { if (pairing !== true) throw refuse('not-paired', 'pair with this device first'); store.write({...v, pins: {...pins, [name]: fp}}); }
          let rsa = null; try { rsa = c.raw ? rsaNumbers(copyOf(c.raw)) : null; } catch {}   // (the device's two RSA numbers, for a pairing sum: an app cannot read a certificate itself)
          return {peer: {fingerprint: fp, raw: c.raw ? new U8(c.raw) : null, n: rsa ? new U8(rsa.n) : null, e: rsa ? new U8(rsa.e) : null}}; });
    },
    async forget(pin) { const name = pinName(pin); await gate(); const v = kept(), pins = {...(v.pins || {})}; delete pins[name]; store.write({...v, pins}); return true; },
    async identity() { await gate(); let id = null; try { id = o.identity ? (o.identity.get() || await o.identity.make()) : null; } catch { id = null; } if (!id) throw refuse('no-identity', 'this console has no identity of its own yet'); const p = id.public; return {cert: new U8(p.cert), n: new U8(p.n), e: new U8(p.e)}; },
    async keep(name, text) { await gate(); if (typeof name !== 'string' || !/^[a-z0-9-]{1,32}$/.test(name) || typeof text !== 'string' || text.length > 4096) throw refuse('keep', 'a kept value is a short name and up to 4096 letters');
      const v = kept(), k = {...(v.kept || {})}; if (!Object.prototype.hasOwnProperty.call(k, name) && Object.keys(k).length >= 16) throw refuse('keep', 'sixteen kept values at most'); k[name] = text; store.write({...v, kept: k}); return true; },
    async kept(name) { await gate(); const k = kept().kept || {}; return typeof name === 'string' && Object.prototype.hasOwnProperty.call(k, name) ? k[name] : null; },
    open: (host, port, ms = 800) => door.tcp(host, port, {timeout: ms}).then(c => { c.close(); return true; }, e => { if (e.refused && e.refused !== 'timeout' && e.refused !== 'failed') throw e; return false; }),
    /** something is at that address: a connection to a port nothing uses is made or turned away at once */
    alive: (host, ms = 800) => door.tcp(host, 9, {timeout: ms}).then(c => { c.close(); return true; }, e => { if (e.refused && e.refused !== 'timeout' && e.refused !== 'failed') throw e; return e.code === 'ECONNREFUSED'; }),
    /** this console's own address as the device at host sees it: nothing is sent, the system is only asked which way it would go.
     *  With no host: the Wi-Fi's own network, {address, netmask, broadcast}, or null when there is none (where to look, and where a wake packet goes). */
    async me(host) { if (host === undefined) { await gate(); const n = nets()[0], a = n && quad(n.address), m = n && quad(n.netmask); if (!a || !m) return null; const b = (num(a) | (~num(m) >>> 0)) >>> 0; return {address: n.address, netmask: n.netmask, broadcast: [b >>> 24, (b >>> 16) & 255, (b >>> 8) & 255, b & 255].join('.')}; }
      const [h] = plain(host, 9); await gate(); if (!quad(h) || !rule(h) || within(own(), h)) throw refuse('address', 'not an address on the home Wi-Fi'); return new Promise((ok, no) => { const s = dgram.createSocket('udp4'); s.once('error', () => { try { s.close(); } catch {} no(refuse('failed', 'no way to that address')); });
      s.connect(9, h, () => { const a = s.address().address; s.close(); ok(a); }); }); },
    /** the MAC of a device the console has already talked to (to wake it later), or null */
    async mac(host) { const [h] = plain(host, 9); await gate(); if (!quad(h) || !rule(h) || within(own(), h)) throw refuse('address', 'not an address on the home Wi-Fi'); let t = ''; try { t = o.arp ? o.arp() : readFileSync('/proc/net/arp', 'utf8'); } catch {} return macFrom(t, h); },
    /** the person has just pressed the app's search button: new addresses may be tried faster, for a minute at most.
     *  true when the faster time was opened: once a minute, and only after a real button press that has not been used for this before. */
    async search(ms = 15000) { try { await gate(); } catch { return false; } const t = now(), at = o.pressed ? Number(o.pressed()) || 0 : 0;
      if (t - searchAt < 60000 || !(at > pressUsed) || t - at > 3000) return false; pressUsed = at; searchAt = t; searchUntil = t + Math.max(0, Math.min(60000, Number(ms) || 0)); return true; },
    async video(source) {
      if (videoBusy) throw refuse('too-many', 'one video at a time'); videoBusy = true; const give = take(); let relay = null, sock = null, p = null, on = true;
      const v = {gateway: false, onframe: null, close() { if (!on) return; on = false; videoBusy = false; open.delete(v); give(); try { p && p.kill('SIGKILL'); } catch {} if (relay) relay.close(); if (sock) try { sock.close(); } catch {} }};
      try {
        await gate(); if (!o.gst || !o.gst.launch) throw refuse('no-decoder', 'this console cannot decode video'); if (!source || !within(KINDS, source.kind)) throw refuse('source', 'not a video source this door knows');
        const kind = source.kind; let line, feed = null;
        if (kind === 'rtsp') { const m = RTSP.exec(String(source.url)); if (!m) throw refuse('address', 'not an rtsp address'); const [h, q] = plain(m[1], m[2] ? Number(m[2]) : 554), a = await address(h, q, 'tcp');
          relay = await rtspRelay(a.ip, q, log); v.gateway = a.gate; line = videoPipeline({kind, relay: relay.port, path: m[3] || '/'}, o.gst); }
        else { const [h, q] = plain(source.from, source.port); if (q < 1024 || within(OWN_PORTS, q)) throw refuse('port', 'a video port is 1024 to 65535 and not one of the console\'s own');
          const a = await address(h, q, 'udp'); v.gateway = a.gate; line = videoPipeline({kind}, o.gst);
          sock = dgram.createSocket({type: 'udp4', reuseAddr: false}); await new Promise((ok, no) => { sock.once('error', () => no(refuse('port-in-use', 'that port is already used'))); sock.bind(q, ok); }); sock.on('error', () => {});
          // (only the named device's packets reach the decoder; RTP goes in with its length in front, as RFC 4571 has it)
          feed = (m, r) => { if (r.address !== a.ip || !p || !p.stdin || p.stdin.writableLength > 2 * 1024 * 1024) return; if (kind === 'rtp-jpeg-udp') { if (m.length > 65535) return; const n = Buffer.allocUnsafe(2); n.writeUInt16BE(m.length, 0); p.stdin.write(n); } p.stdin.write(m); }; sock.on('message', feed); }
        const cut = jpegCutter(), start = () => { if (!on) return; p = (o.spawn || spawn)(o.gst.launch, line, {stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'ignore']}); if (p.stdin && p.stdin.on) p.stdin.on('error', () => {});
          p.stdout.on('data', d => { for (const f of cut(d)) if (v.onframe) v.onframe(f); }); p.on('exit', () => { p = null; if (on) later(start, 1000); }); p.on('error', () => {}); };
        open.add(v); start(); log('remote: video', kind); return v;
      } catch (e) { v.close(); throw e; }
    },
    /** how many things are open, and shut them all (the game ending) */
    left: () => open.size,
    closeAll() { for (const x of [...open]) try { x.close(); } catch {} heardKey = null; if (watch) { unevery(watch); watch = null; } },
  };
  return door;
}

/** the console's own identity for an app, made once (a few seconds on the console) and kept in the system's file: {get, make} for createDoor */
export function identityIn(store, name, make = makeIdentity) {
  const pub = id => { const der = copyOf(String(id.cert).replace(/-----[^-]+-----|\s/g, ''), 'base64'), r = rsaNumbers(id.cert); return {key: id.key, cert: id.cert, public: {cert: new U8(der), n: new U8(r.n), e: new U8(r.e)}}; };
  let making = null;
  return {get: () => { const id = store.read().identity; try { return id && id.key && id.cert ? pub(id) : null; } catch { return null; } },
    make: () => making || (making = make('R36 ' + name).then(id => { store.write({...store.read(), identity: {key: id.key, cert: id.cert}}); making = null; return pub(id); }, () => { making = null; throw refuse('no-identity', 'the console\'s identity could not be made'); }))};
}

const ask1 = (bin, args, ms = 1500) => new Promise(res => { try { execFile(bin, args, {encoding: 'utf8', timeout: ms}, (e, out) => res(e ? null : String(out))); } catch { res(null); } });
/** what the system says about the Wi-Fi, for mountRemote. Each answer is looked up afresh when it is asked for and is "not known"
 *  (null) when its tool is missing or fails; not known means shut. Nothing is remembered from one question to the next: a console
 *  that has just moved from a drone's Wi-Fi to the home's must not be told about the place it left. ask: how a tool is run (tests). */
export function systemFacts(wifi = () => (ownNets()[0] || {}).name || 'wlan0', ask = ask1) {
  return {
    gateway: async () => { const t = await ask('ip', ['-4', 'route', 'show', 'default', 'dev', wifi()]), m = t && /default via (\d+\.\d+\.\d+\.\d+)/.exec(t); return m ? m[1] : null; },
    network: async () => { const t = await ask('iw', ['dev', wifi(), 'link']), a = t && /Connected to ([0-9a-f:]{17})/i.exec(t), n = t && /^\s*SSID: (.+)$/m.exec(t); return a && n ? {ap: a[1].toLowerCase(), name: n[1]} : null; },
    hosting: async () => { const t = await ask('iw', ['dev', wifi(), 'info']); return !!t && /^\s*type AP\b/m.test(t); },
    internet: async () => { const t = await ask('nmcli', ['-t', '-f', 'CONNECTIVITY', 'general']); return t === null ? true : !/^(none|limited)\s*$/.test(t.trim()); },
    /** the kernel's count of the times the Wi-Fi link went down or came up: it changes with every move to another network. null when it cannot be read. */
    moved: () => { try { return readFileSync('/sys/class/net/' + wifi() + '/carrier_changes', 'utf8').trim(); } catch { return null; } }};
}

/** mounts window.ultraRemote for a reviewed, pinned copy of a listed app (host.PIN, from pinPack in ultra-run.mjs). Any other game gets nothing: the name is not even defined. */
export async function mountRemote(host, facts = null) {
  const {G, log, game} = host, pin = host.PIN; if (!pin || pin.game !== game || !pin.entry) return null;
  const gstLaunch = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync) || null, inspect = el => new Promise(res => { try { execFile(gstLaunch.replace('launch', 'inspect'), [el], {timeout: 4000}, e => res(!e)); } catch { res(false); } });
  const gst = {launch: gstLaunch, h264: null, h265: null, hw: false};
  if (gstLaunch) (async () => { for (const el of ['v4l2slh264dec', 'v4l2h264dec', 'avdec_h264', 'openh264dec']) if (await inspect(el)) { gst.h264 = el; gst.hw = el.startsWith('v4l2'); break; } for (const el of ['v4l2slh265dec', 'avdec_h265']) if (await inspect(el)) { gst.h265 = el; break; } })();
  // ONE state folder: where the profiles are kept .
  // The door's own files sit in it; only a run that was handed a state folder of its own (--state: tests) keeps its files there instead.
  const root = path.join(host.HERE || '.', 'state'), mine = path.join(host.STATE || root, '_remote'), store = fileStore(path.join(mine, game + '.json')), netStore = fileStore(path.join(mine, '_networks.json'));
  const es = () => { try { return ((G.ultraSettings && G.ultraSettings.get('access')) || {}).lang === 'es'; } catch { return false; } };
  // (a run that presses keys by itself: no question is put, nothing is kept, and the answer is no)
  const A = host.ARG || {}, scripted = !!(A.keys || A.prekeys || A.autostart || A.rekeys || A.reauto || A.netkeys || A.pilot), notAsked = () => Promise.reject(new Error('a scripted run is not asked'));
  const consent = {get: () => { const v = store.read().yes; return v === true || v === false ? v : undefined; }, set: v => store.write({...store.read(), yes: v === true}),
    ask: () => scripted ? notAsked() : askOnScreen(host, [pin.entry.name, es() ? 'quiere hablar con dispositivos de tu Wi-Fi.' : 'wants to talk to devices on your Wi-Fi.', es() ? 'Solo cosas de tu casa. Nunca internet.' : 'Only things in your home. Never the internet.'], es())};   // i18n-ok
  let pressAt = 0; if (host.keyFilters) host.keyFilters.push(e => { if (e && e.type === 'keydown' && !e.repeat) pressAt = mono(); return false; });
  const F = facts || systemFacts();
  const door = createDoor({listed: true, entry: pin.entry, log, store, netStore, consent, identity: identityIn(store, pin.entry.name), gst,
    gateway: F.gateway, hosting: F.hosting, network: F.network, internet: F.internet, moved: F.moved, pressed: () => pressAt, now: mono,
    askNetwork: name => scripted ? notAsked() : askOnScreen(host, [String(name).replace(/[^\x20-\x7e]/g, '?').slice(0, 32), es() ? '¿Es el Wi-Fi de tu dron o auto con cámara?' : 'Is this the Wi-Fi of your drone or camera car?', es() ? 'Di que no si es el Wi-Fi de tu casa.' : 'Say no if it is your home Wi-Fi.'], es())});   // i18n-ok
  const out = {}; for (const k of ['can', 'udp', 'tcp', 'tls', 'forget', 'identity', 'keep', 'kept', 'open', 'alive', 'me', 'mac', 'search', 'video']) out[k] = door[k]; G.ultraRemote = Object.freeze(out);
  host.onFinish && host.onFinish.push(() => door.closeAll());
  log('remote: door mounted for', game, pin.hash.slice(0, 12));
  return door;
}

/** puts one reader first in a list of key readers, and gives back how to take it out, without the list's own methods (used only
 *  where the runtime has no reader of its own, host.systemKeys: a test) */
const keysFirst = (list, f) => { const put = (i, v) => ownProp(list, i, {value: v, writable: true, enumerable: true, configurable: true}); for (let i = list.length; i > 0; i--) put(i, list[i - 1]); put(0, f);
  return () => { const n = list.length; let at = -1; for (let i = 0; i < n; i++) if (list[i] === f) { at = i; break; } if (at < 0) return; for (let i = at; i < n - 1; i++) put(i, list[i + 1]); list.length = n - 1; }; };
/** a question on the system's own layer. host.systemLayer() (ultra-run.mjs) gives a picture that is not in the app's page, drawn
 *  after every layer the page has, with the runtime's own copies of the drawing calls; host.systemKeys(reader) gives it every
 *  key before any filter. The bottom button (job A) is yes, the right one (job B) is no. A press counts only when it is fresh: made wait milliseconds or more after the
 *  question appeared, by a clock taken at load, and not a button already held. A YES counts only after the screen has really
 *  drawn the question (L.shownAt()): a question nobody could have seen is never a yes. The answer is true, false, or null for
 *  a B pressed before the wait was over (not now: nothing is kept). No such layer: no question, and no.
 *  This keeps a person from a mistake and holds for an app that behaves; see the header for what it is not. */
const OURS = {A: 'B', B: 'A'};   // (what is printed on both our consoles: the bottom button and the right one)
export function askOnScreen(host, lines, es = false, wait = 500) {
  return new Promise(done => {
    const L = host && typeof host.systemLayer === 'function' ? host.systemLayer() : null, keys = host && (typeof host.systemKeys === 'function' ? host.systemKeys : host.keyFilters ? f => keysFirst(host.keyFilters, f) : null);
    if (!L || typeof L.fill !== 'function' || typeof L.text !== 'function' || !keys) return done(false);
    const W = L.w, H = L.h, u = (W < H ? W : H) / 720, px = n => (n * u + 0.5) | 0, line = (t, y, size, col, w = 700) => L.text(String(t), W / 2, y * u, w + ' ' + px(size) + 'px "DejaVu Sans", sans-serif', col);
    L.fill('rgb(14,8,34)');   // (the whole screen: what is on it is the question and only the question)
    line(lines[0], 230, 40, '#b9a2ff'); line(lines[1], 300, 26, '#f3efff', 400); line(lines[2], 344, 22, '#c9c0e8', 400);
    const on = (typeof host.systemFaces === 'function' && host.systemFaces()) || OURS;   // (what is on the two buttons of the pad in the hand, from the runtime and not from anything the app can write)
    line(on.A + (es ? '  Sí' : '  Yes'), 450, 30, '#ffd34d'); line(on.B + '  No', 506, 30, '#f3efff');   // i18n-ok
    L.touch(); const drawn = mono(); let off = null, over = false;
    const end = v => { if (over) return; over = true; if (off) off(); try { L.remove(); } catch {} done(v); };
    const reader = e => { if (over || !e || e.type !== 'keydown' || e.repeat === true) return true; const t = mono();
      if (e.key === ' ') { end(t - drawn >= wait ? false : null); return true; }   // (B: no. A B pressed as the question appears ends it too, as "not now": nothing is kept, and it is asked again next time)
      if (e.key === 'Enter') { const at = typeof L.shownAt === 'function' ? L.shownAt() : 0; if (at > 0 && t - at >= wait && t - drawn >= wait) end(true); }
      return true; };   // (every key is taken while the question shows)
    off = keys(reader);
  });
}
