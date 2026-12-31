// THE APP LINK: the R36 Games app on a computer joined by the USB cable finds this console, pairs once, and then lists, adds games
// and reads the start report. Checked-against: usb-drive.sh (the cable link: 10.55.0.2/30 here, the computer gets 10.55.0.1 from
// dnsmasq, /etc/r36/link-dnsmasq.conf), import-games.mjs (a .zip or .html on the games drive becomes a tile), devreport.py (the start
// report on BOOT) and the runtime's ultra_trust.mjs (the "Sync with this computer?" card in every program). 16 Dec 2026.
// The phone model: the first time a computer's app asks, the console asks "Sync with this computer? A"; after that it is silent.
// Only paired apps get answers (hello and pair are the only two doors without a signature). No login, no shell: four calls.
// PROTOCOL 1 (http on 10.55.0.2:8740 on the cable, and port 8740 on each Wi-Fi address, found by mDNS _r36games._tcp (link-mdns.mjs); keys Ed25519, public keys as base64url of the raw 32 bytes):
//   GET  /v1/hello   {proto, device_id, device_pub, time, trusted}        (trusted: X-R36-Key is a paired app)
//   POST /v1/pair    {app_pub, app_name} -> held while the console asks, at most 60 s: 200 {ok, name, model, device_id, device_pub,
//                    proof = device signature of "r36-link-v1 pair\n" + app_pub + "\n" + device_id}; 403 refused {why: no | none (nobody answered)}, 409 busy, 429 wait {wait_s}
//   signed: X-R36-Key, X-R36-Time (console ms), X-R36-Sig = signature of
//           "r36-link-v1\n" + METHOD + "\n" + path?query + "\n" + time + "\n" + hex sha256(body); 120 s window, each signature once
//   GET  /v1/info    {name, model, os, build, device_id, unit (0.3.14: the same with every card; left out when the chip has no number of its own), games_free, drive, hardware}  (hardware: hardware.py's board, lights, amp)
//   GET  /v1/games   {games: [{id, name, version, mine, bytes}]}   (bytes: the game's size on disk)
//   DELETE /v1/games/<id>  -> {ok: true}, 404 {error: "no such game"}: a store game through the store's own remove, a game of
//        the computer's or the drive's moved out (folder to SITE/.removed/, its drive file to DRIVE/.removed/); a system game is 409
//   POST /v1/name    {name} (1..40 chars, trimmed) -> {ok, name}: the name /v1/info, hello and mDNS show from then on
//   POST /v1/incoming {total, done} -> {ok}: games on their way; the home menu's "Getting N games" bar reads it (_incoming.json)
//   GET  /v1/computers {computers: [{pub, name, paired_at}]}; DELETE /v1/computers/<pub> -> {ok} (a computer may remove itself)
//   GET  /v1/screen  the newest screen picture, image/jpeg about 320 px (any paired computer, no developer mode; 2 a second per computer,
//        then 429). (18 Dec) Asking writes RUN/screen/want.json; the runtime's screen watch (ultra_watch.mjs) then writes
//        RUN/screen/live.jpg twice a second for 3 s, from the same chip read-back devkit's live screen uses. A devkit run's picture wins.
//   GET  /v1/games also {last_played (ISO or null), play_secs, update} per game (the runtime's state/_plays.json, _updates.json),
//        and {waiting: [{id, name, at}]}: games added on the console's Store with no Wi-Fi, synced when a computer connects (_wanted.json)
//   POST /v1/play    {id} -> {ok, id}: the game starts as if picked on Home (the launcher's /start); 404 no such game, 409 busy (a
//        game or a devkit run already on the screen), one per 3 s (429)
//   GET  /v1/info    also battery {percent, charging, charger_in} and wifi {up, addrs, signal 0-100 | null} (18 Dec)
//   CABLE PLAY LINK (18 Dec): the console-to-console NCM link (usb-drive.sh: 10.77.0.1 the host, 10.77.0.2 the other) is listened on and
//        advertised by mDNS like Wi-Fi, so Play with lists a cabled console the same way. R36_LINK_CABLE77 (tests) names the addresses.
//   GET  /v1/share/<id>  (the cable play link only, no signature needed: what it serves is the store's own signed package)
//        -> {manifest, sig}: the game's signed store manifest as installed (.ultra-store.sig.json); GET /v1/share/<id>/file/<path> one
//        file the manifest lists. The receiving console runs its normal check (signature, every hash) before anything is placed.
//   GET  /v1/saves   (25 Dec 2026) {saves: [{name, size, sha256, at}]}: every file under /games/Saves, to see that none was lost or changed. Names and sums only, never what is in one;
//        409 the drive is with the computer
//   GET  /v1/media   {items: [{name, kind: shot|clip, bytes, at}]} the console's screenshots and clips; GET /v1/media/<name> the file
//   PUT  /v1/games/<name.zip|name.html>  -> {state: installed, id} or {state: queued} (the drive is with the computer: added on return)
//        ?test=1 (28 Dec 2026): a copy put on only to try it. The menu says "Test" on it, it stands last, is never New and never joins the player's My games. Sent again without it, it is a game like any other
//   PUT  /v1/media/<movies|music|photos>/<name.ext>  (signed over the body, Content-Length) -> 200 {ok, kind, name, size, sha256};
//        streamed to a .part beside it then renamed into /games/Movies|Music|Photos (a file of that name is replaced); 400 bad kind
//        or name, 411, 413 over R36_LINK_MEDIA_MAX (8 GB), 507 no space (size + 64 MB), 409 the drive is with the computer
//   DELETE /v1/media/<kind>/<name.ext>  (signed, empty body) -> 200 {ok, freed, token}: moved to /games/.trash/<token>/ (the same
//        soft delete as the console's Remove, library.py; emptied at the next start), 404 no such file
//   POST /v1/update  {manifest, sig, sha256, size} -> {ok, id}; PUT /v1/update/<id> the bundle; GET /v1/update/status (0.3.7, ota-link.mjs,
//                    the desktop app's src/ota.rs contract)
//   POST /v1/time    {utc_time, timezone} (signed body, 0.3.7) -> 200 {ok, said}: timeset.py (the clock forward only, the RTC, the zone)
//   POST /v1/power   {action: restart|off} (signed body) -> 202 {ok, action, in_ms}; one per 60 s (429 wait); the menu's stop shows
//                    the off picture and a fade, so the screen says what is happening
//   (0.3.10) /v1/info also: can [what this console knows: ask this, not the version], playing (the game on the screen, or null), space {games {free, total}: what
//        games may really use, drive {free, total} or null while a computer has it}. A game sent while another is open: {state: "queued", playing}, put on when it is closed
//   (0.3.10) GET /v1/part/<sha256> and PUT ...?whole=&size=&from=  a file that was cut off goes on: see takeWhole()
//   GET  /v1/signin  (28 Dec 2026) {state: none | in | again (the website took it off) | left (somebody signed out here), mark: whose account, one way}
//   POST /v1/signin  {name: whose account, asked: true when a person pressed it in the app} -> the console's own card asks first and confirms itself after ten seconds; then {code, proof}: this console's sign-in has begun. 409 signed in | signed out here | not now | busy | no internet
//   GET  /v1/carry   a console with no internet of its own goes through this computer: carry-link.mjs. /v1/info says internet (there is a way out) and own_internet
//   GET  /v1/report  the start report (BOOT/r36-report.json)
//   GET  /v1/logs?unit=r36-x&n=300   our units' journal (r36-* when no unit) and the menu's log files
//   GET  /v1/heat    (0.3.10, every card, read only) what the console reads at this moment: {at, uptime_s, zones, cooling, cpu, gpu,
//        memory, power, reads, device, took_ms}: see heat(). Nothing is written, no limit or governor is touched, no service is started or stopped
//   PUT  /v1/runtime/<path under /opt/r36>  one runtime file (our own fixes from a paired computer, no ssh): the old copy is kept
//        in runtime-backup/; never state/, node/, out/ or the libraries -> {ok, path, sha256, backup}
//   DEVKIT (0.3.8, devkit-link.mjs, docs/devkit.md): POST /v1/launch, POST /v1/stop and /v1/dev/* (status, screen, screenshot, input,
//        sync, files, reload, frames, logs/stream, crashes, runs, recordings, ab, params, feel). Developer mode on in Settings only
//        (off: 404), signed, rate-limited, one computer at a time.
import http from 'node:http';
import crypto from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, readdirSync, statSync, statfsSync, unlinkSync, createWriteStream, createReadStream, realpathSync, copyFileSync, chmodSync, cpSync, rmSync} from 'node:fs';
import {open} from 'node:fs/promises';
import {execFile, execFileSync} from 'node:child_process';
import {testKey, makeTestDoor} from './test-door.mjs';
import {makeAi} from './ai-link.mjs';   // (0.3.14) your AI builds on this R36: /v1/ai/*
import {makeDevkit} from './devkit-link.mjs';   // (0.3.8) the devkit routes, developer mode only
import {makeCarry} from './carry-link.mjs';   // (28 Dec 2026) a console with no internet of its own goes through a paired computer
import {makeOta} from './ota-link.mjs';   // (0.3.7) POST /v1/update and GET /v1/update/status: the desktop app's Update
import path from 'node:path';
import os from 'node:os'; import {networkInterfaces} from './link-netcards.mjs';   // (25 Dec 2026: nothing here may wait for the kernel's network lock; node's own list and /carrier do)

const E = process.env, ADDR = E.R36_LINK_ADDR || '10.55.0.2', PORT = +(E.R36_LINK_PORT || 8740);
const DIR = E.R36_LINK_DIR || '/var/lib/r36/link', RUN = E.R36_LINK_RUN || '/run/r36-link', DRIVE = E.R36_DRIVE || '/games';
const SITE = E.R36_SITE || '/opt/r36/games', BOOT = E.R36_BOOT || '/boot/firmware', ETC = E.R36_ETC || '/etc/r36';
const GIVEN = E.R36_USB_DRIVE_FLAG || '/run/r36-usb-drive', IMPORT = E.R36_IMPORT || '/usr/local/lib/r36/import-games.mjs';
const RUNTIME = E.R36_RUNTIME || '/opt/r36', RTMAX = 64e6, RTNAME = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,200}$/;
const RTDENY = /^(state|node|node_modules|out|lib|vendor|fonts|licenses)\//, RTEXT = /\.(mjs|js|json|html|css|png|jpe?g|webp|glb|gltf|bin|wav|ogg|opus|mp3|ktx2|txt)$/i;
const JOURNALCTL = E.R36_JOURNALCTL || 'journalctl', LOGFILES = (E.R36_LOGFILES || '/run/r36-import.txt:/opt/r36/log.txt.1:/opt/r36/log.txt').split(':').filter(Boolean);
// (27 Dec 2026) WHY A NEW SYSTEM DID NOT STAY, readable from a paired computer: what the play check of this start said (trial-good.sh), and what it wrote on BOOT before it went back, which outlives the restart. Gone when a system has passed. Before this only the card in a reader could say it
const CHECKS = {[path.join(E.R36_RUN || '/run', 'r36-trial-good.txt')]: 'the play check of this start', [path.join(BOOT, 'r36-check.txt')]: 'why the last new version was not kept'};
// the home Wi-Fi as well as the cable (17 Dec 2026: the link is standard on every card, cable AND Wi-Fi, trust once with A):
// every IPv4 address on a Wi-Fi interface is listened on too, rebound as Wi-Fi comes and goes. R36_LINK_WIFI_FILE (tests) names them instead.
const WIFI_IF = new RegExp(E.R36_LINK_WIFI_IF || '^(wlan|wlp|wlx)'), WIFI_FILE = E.R36_LINK_WIFI_FILE, MDNS_PORT = +(E.R36_MDNS_PORT || 5353);
const SEEN_MS = +(E.R36_LINK_SEEN_MS || 45e3);   // a computer on Wi-Fi counts as there while it has spoken in the last 45 s (the app asks every 15 s)
// the media kinds a computer may add (the library service's folders and file types, library.py EXTS)
const MEDIA_KINDS = {movies: 'Movies', music: 'Music', photos: 'Photos'}, MEDIA_MAX = +(E.R36_LINK_MEDIA_MAX || 8e9), MNAME = /^[A-Za-z0-9(][^/\\\x00-\x1f]{0,150}$/;
const MEXT = {movies: /\.(mp4|mkv|webm|avi|mov)$/i, music: /\.(mp3|ogg|flac|wav|m4a|opus)$/i, photos: /\.(jpe?g|png|gif|webp|bmp)$/i};
const ASK_MS =+(E.R36_LINK_ASK_MS || 60e3), WINDOW = 120e3, MAX = 600e6, NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,80}\.(zip|html)$/;
export const SPKI = Buffer.from('302a300506032b6570032100', 'hex');   // (the fixed DER head of an Ed25519 public key)
export const b64u = b => Buffer.from(b).toString('base64url');
export const pubKey = s => { const r = Buffer.from(String(s || ''), 'base64url'); if (r.length !== 32) throw new Error('bad key'); return crypto.createPublicKey({key: Buffer.concat([SPKI, r]), format: 'der', type: 'spki'}); };
export const rawPub = k => crypto.createPublicKey(k).export({format: 'der', type: 'spki'}).subarray(12);
export const code = s => crypto.createHash('sha256').update(Buffer.from(s, 'base64url')).digest('hex').slice(0, 6).toUpperCase();
export const message = (m, p, t, h) => 'r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + h;
const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { writeFileSync(f + '.new', JSON.stringify(v, null, 1)); renameSync(f + '.new', f); };
const log = (...a) => console.log('[link]', ...a);
// POST /v1/power: one restart or switch-off per R36_LINK_POWER_GAP ms (default 60 s), whoever asks
const POWER_GAP = +(E.R36_LINK_POWER_GAP || 60e3); let lastPower = 0;

mkdirSync(DIR, {recursive: true, mode: 0o700}); mkdirSync(path.join(DIR, 'incoming'), {recursive: true}); mkdirSync(RUN, {recursive: true});
// the console's own key, made on its first start and kept on the system drive
const KF = path.join(DIR, 'device.key');
if (!existsSync(KF)) { const {privateKey} = crypto.generateKeyPairSync('ed25519'); writeFileSync(KF + '.new', privateKey.export({format: 'pem', type: 'pkcs8'}), {mode: 0o600}); renameSync(KF + '.new', KF); }
chmodSync(KF, 0o600);
const KEY = crypto.createPrivateKey(readFileSync(KF)), PUB = b64u(rawPub(KEY));
const DEVICE_ID = crypto.createHash('sha256').update(rawPub(KEY)).digest('hex').slice(0, 16);
// (27 Dec 2026) CODE A COMPUTER SENDS WHILE SOMEBODY WORKS ON IT RUNS ON THREE CONSOLES ONLY, our three test Ultras.
// Shut everywhere else, whatever is paired, answered or switched on: a person's AI (/v1/ai/*, and its question at pairing) and Developer mode's sync, files and reload. A finished game still comes over the link and is played, as before.
// Which consoles: a mark of the id that is made from the console's own key. That key is made here and never leaves, so no computer, setting or file on a drive can say it; another console needs another system version. R36_LINK_LIVE (tests): other marks
const LIVE_ON = (E.R36_LINK_LIVE ?? '4f2e81aa5f4185dde48219ab3ca9ff4fb608edb25130ab218ec0fcf1a9ac1faf,305abd1240ea03ce6ec70591c373854cb5170ca4ec59f799d1fdc2116b2283d8,e273e68a658c3c039483f49ffbc9c6af385991ca75059d23c4aace8a3fa553d6').split(','), LIVE = LIVE_ON.includes(crypto.createHash('sha256').update('r36-live-v1|' + DEVICE_ID).digest('hex'));
// (27 Dec 2026) ONE CONSOLE IS ONE DEVICE, also with a new card: `unit` in /v1/info, a name made one way from the number the chip was made with, so the PC app sees that a new card sits in a console it knows. Only a paired
// computer gets it (its signed call), and nothing else holds it: not hello, not mDNS, not the log, not the start report. No number, or one that other consoles may have too, and there is no name: then a new card is a new console, as before.
// IT PROVES NOTHING and nothing is granted for it: the link is not encrypted, so somebody listening on the same Wi-Fi can read it. Who a console is, its key says (device_pub); this is for the app's list only
// Not a chip's own: too short or no hex (a word a maker typed), one digit over and over, a row that counts, a piece that repeats, the two an empty chip gives, one seen in a public board file, and any number that stands in a board file of this card
const NOTOWN = ['d3088d4f44660075', 'c3d9b8674f4b94f6'], COUNTS = '0123456789abcdef'.repeat(3) + ' ' + '0123456789'.repeat(5); let unitWas = null;
const unit = () => { let n = ''; try { n = readFileSync(E.R36_SERIAL_FILE || '/proc/device-tree/serial-number', 'utf8').replace(/[\0\s]/g, '').toLowerCase(); } catch {} if (unitWas && unitWas.n === n) return unitWas.unit;
  const bare = n.replace(/^0+/, ''), back = [...COUNTS].reverse().join(''), odd = !/^[0-9a-f]{12,32}$/.test(bare) || new Set(bare).size < 6 || COUNTS.includes(bare) || back.includes(bare) || /^(.{1,8})\1+$/.test(n) || NOTOWN.includes(bare);
  let inFile = false; if (!odd) try { const d = path.join(BOOT, 'dtb'); for (const f of readdirSync(d)) if (f.endsWith('.dtb') && readFileSync(path.join(d, f)).toString('latin1').toLowerCase().includes(bare)) inFile = true; } catch { return null; }   // (cannot look now: it says nothing this time, and looks again)
  unitWas = {n, unit: odd || inFile ? null : crypto.createHash('sha256').update('r36-unit-v1|' + bare).digest('hex').slice(0, 32)}; return unitWas.unit; };
// (24 Dec 2026) A NAME OF ITS OWN: every card came with the same network name and, until somebody names the console, the same shown name, so two of them could not be told apart. Four letters of the id go behind both. A name
// a person gave is never changed; a copied card, whose id is new, gets its own letters
const SUFFIX = DEVICE_ID.slice(0, 4), HOSTF = E.R36_HOSTNAME_FILE || '/etc/hostname';
try { const h = readFileSync(HOSTF, 'utf8').trim(), want = 'r36games-' + SUFFIX; if (/^r36games(-[0-9a-f]{4})?$/.test(h) && h !== want) { writeFileSync(HOSTF + '.new', want + '\n', {mode: 0o644}); renameSync(HOSTF + '.new', HOSTF); execFile(E.R36_HOSTNAME || 'hostname', [want], {timeout: 5e3}, () => {}); log('the network name is', want); } } catch (e) { log('network name:', e.code || e.message); }
const TF = path.join(DIR, 'trusted.json'), trusted = () => rj(TF, []), isTrusted = k => !!k && trusted().some(t => t.pub === k);
const HWFILE = E.R36_HW_STATE || '/var/lib/r36/hardware.json';
// (18 Dec) what hardware.py found: the board variant (unknown on a clone we do not know, and why), stick lights, speaker amplifier
const hardware = () => { const h = rj(HWFILE); if (!h || !h.board) return null; const b = h.board, d = h.defaults || {};
  return {board: b.variant, known: !!b.known, reason: b.reason || null, model: b.model || '', tf_slots: b.tf_slots ?? null, wifi: b.wifi ?? null,
    lights: !!(h.lights && h.lights.present), amp: !!(h.amp && h.amp.present), speaker: d.speaker || null, volume: d.volume ?? null}; };
const device = () => rj(path.join(ETC, 'device.json'), {}), build = () => rj(path.join(ETC, 'build.json'), {});
const NAMEF = E.R36_NAME_FILE || '/opt/r36/state/console-name.json', INF = E.R36_INCOMING_FILE || '/opt/r36/state/_incoming.json';
const consoleName = () => { const n = rj(NAMEF); if (n && n.name) return n.name; try { const g = readFileSync(path.join(ETC, 'name'), 'utf8').trim(); if (g) return g; } catch {} return (device().name || 'R36 console') + ' ' + SUFFIX.toUpperCase(); };
const drive = () => existsSync(GIVEN) ? 'computer' : (existsSync(path.join(DRIVE, '.r36games')) ? 'console' : 'none');

// ---- the trust question: one at a time, the answer comes from the card on the screen (ultra_trust.mjs) ----
// ONLY A PRESSED NO COUNTS (27 Dec 2026: three questions nobody answered shut every computer out for a minute, so a program that kept asking locked the person out): three in a row from one computer and that one waits a minute; the others are asked as before
let asking = null; const NOS = new Map(), noted = gk => { const n = NOS.get(gk) || {n: 0, until: 0}; if (++n.n >= 3) { n.n = 0; n.until = Date.now() + 60e3; } NOS.set(gk, n); if (NOS.size > 500) for (const [k, v] of NOS) if (v.until < Date.now() && k !== gk) NOS.delete(k); }, waits = gk => Math.max(0, (NOS.get(gk)?.until || 0) - Date.now());
const ASKF = path.join(RUN, 'ask.json'), ANSF = path.join(RUN, 'answer.json');
// ---- the link state for the menu's header (ultra_system.mjs statusBar): RUN/state.json {up, trusted, name, transport, at} ----
// up: the cable address is on an interface that has carrier, or a paired computer spoke over Wi-Fi in the last SEEN_MS;
// trusted/name: a paired computer has spoken (a signed call or a pair); transport: 'cable' or 'wifi', the way it last spoke (the
// cable when only the cable is up). Written only when it changes; the cable going, or Wi-Fi silence, forgets the computer.
const STF = path.join(RUN, 'state.json'); let linkKey = null, linkVia = null, linkAt = 0, linkSig = '';
const cableUp = () => { if (E.R36_LINK_UP) return E.R36_LINK_UP === '1' || existsSync(E.R36_LINK_UP);   // (tests: a file that is there while the cable is in)
  return Object.values(networkInterfaces()).flat().some(x => x.address === ADDR); };   // (only cards that are up and have a carrier are in the list)
let wasCable = false; function linkState() { const cable = cableUp(); if (cable && !wasCable) notNow = false; wasCable = cable; if (!cable) { cableSession = false; NOS.delete('cable'); }   // (another computer may be on it next)
 
  if (linkKey && ((linkVia === 'cable' && !cable) || (linkVia === 'wifi' && Date.now() - linkAt > SEEN_MS) || !isTrusted(linkKey))) linkKey = linkVia = null;
  const t = linkKey ? trusted().find(x => x.pub === linkKey) : null;
  const st = {up: cable || !!t, trusted: !!t, name: t ? t.name : null, transport: t ? linkVia : (cable ? 'cable' : null)}, sig = JSON.stringify(st);
  if (sig === linkSig) return; linkSig = sig;
  try { wj(STF, {...st, at: Date.now()}); log('state', sig); } catch (e) { log('state not written', e.message); } }
const sawKey = (k, via) => { if (!k) return; linkAt = Date.now(); if (via === 'cable' && isTrusted(k)) cableSession = true; if (k !== linkKey || via !== linkVia) { linkKey = k; linkVia = via; linkState(); } };
const via = req => req.socket.localAddress?.replace(/^::ffff:/, '') === ADDR ? 'cable' : 'wifi';

// ---- Settings, Computers: RUN/computers.json [{id, name, at}] for the list; the list's Forget writes RUN/forget.json {id} ----
// (the menu cannot read trusted.json: it is root's, mode 0600 under a 0700 folder; the id is a hash of the key, never the key)
const CF = path.join(RUN, 'computers.json'), FF = path.join(RUN, 'forget.json');
const cid = pub => crypto.createHash('sha256').update(Buffer.from(pub, 'base64url')).digest('hex').slice(0, 16);
let compSig = null;
try { wj(path.join(RUN, 'live-code.json'), {here: LIVE}); } catch (e) { log('live-code not written', e.message); }   // (for the words in Settings > About; it decides nothing)
function computers() { const f = rj(FF); if (f && f.id) { try { unlinkSync(FF); } catch {} const before = trusted(), after = before.filter(t => cid(t.pub) !== f.id);
    if (after.length !== before.length) { wj(TF, after); log('forgot', JSON.stringify(before.find(t => cid(t.pub) === f.id).name)); cableSession = false; } }
  const list = trusted().map(t => ({id: cid(t.pub), name: t.name, at: t.at, ...(LIVE && t.build ? {build: true} : {})})), sig = JSON.stringify(list);
  if (sig !== compSig) { compSig = sig; try { wj(CF, list); } catch (e) { log('computers not written', e.message); } } }

// ---- the doors without a signature (hello, pair) are open to anyone on the cable or the home network: per address, at most
// 30 hellos and R36_LINK_PAIR_MAX (5) trust questions a minute; more is 429 more is 429 {wait_s} (and a computer that was told No three times in a row waits a minute) ----
const hits = new Map();
// (0.3.7, 17 Dec: a command-line client could not pair beside the R36 Games app) a refused call is not counted, so a program polling faster
// than the limit is answered again once its last minute has room, never shut out for good; hello is counted per address AND key, so
// one program polling cannot starve another on the same computer, and a paired key is never limited on hello. (29 Dec 2026: 240 a minute from one address, whatever keys it says it has)
const tooMany = (req, kind, max) => { const k = kind + ' ' + req.socket.remoteAddress, now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < 60e3);
  if (h.length >= max) { hits.set(k, h); return true; }
  h.push(now); hits.set(k, h); if (hits.size > 2000) for (const [x, v] of hits) if (!v.some(t => now - t < 60e3)) hits.delete(x); return false; };
// ONE CARD PER COMPUTER (0.3.6): every program on one computer has its own key (the R36 Games app, a test client), so they are
// grouped by where they come from: the cable (one USB host on a point-to-point link) or, on Wi-Fi, the source address. A key that
// asks while that computer's card is up joins the card (ask.json count/codes grow), one A trusts every key in it, B refuses them all.
// Another computer asking meanwhile still gets 409 and its own card after. A NEW key over the cable while a trusted key has already
// spoken over this same cable (carrier never dropped since) is trusted without a card: the same physical computer is still plugged
// in. Never on Wi-Fi: a source address is no proof of a computer (any device on the network can take or spoof one), so on Wi-Fi a
// new key is always asked; the card shows every code, so a stranger who joins a card shows up as an extra code.
let cableSession = false;   // a trusted key has spoken over the cable since it was last plugged in
const groupOf = req => via(req) === 'cable' ? 'cable' : 'wifi ' + String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const trustAll = (keys, build = false) => { const now = Date.now(), had = trusted(), list = had.filter(t => !keys.has(t.pub)); for (const [pub, name] of keys) list.push({pub, name, at: now, ...(build || had.find(t => t.pub === pub)?.build ? {build: now} : {})}); wj(TF, list); computers(); };   // (build: this computer's AI may build here, flow 24)
const hasRight = k => LIVE && !!k && trusted().some(t => t.pub === k && t.build);
function ask(app_pub, app_name, gk, build = false) {
  if (asking && asking.gk === gk && !build && !asking.build) { asking.keys.set(app_pub, app_name); asking.write(); log('joins the card:', JSON.stringify(app_name), code(app_pub)); return asking.p; }
  const g = asking = {id: crypto.randomBytes(8).toString('hex'), gk, name: app_name, keys: new Map([[app_pub, app_name]]), until: Date.now() + ASK_MS, build};   // (build: "Let your AI build on this R36?": one key on its card, and the card may stay up to a minute more while a parent types the PIN)
  g.write = () => wj(ASKF, {id: g.id, app_name: g.name, code: code([...g.keys.keys()][0]), codes: [...g.keys.keys()].map(code), count: g.keys.size, until: g.until, ...(build ? {build: true} : {})});
  try { unlinkSync(ANSF); } catch {} g.write(); log('asking: trust', JSON.stringify(app_name), code(app_pub), 'over', gk);
  g.p = new Promise(resolve => { const iv = setInterval(() => { const a = rj(ANSF);
    const done = (v, busy = false, why = 'none') => { clearInterval(iv); asking = null; try { unlinkSync(ASKF); } catch {} try { unlinkSync(ANSF); } catch {}
      if (v) { NOS.delete(gk); trustAll(g.keys, build); log('trusted', g.keys.size, 'key(s) of', JSON.stringify(g.name), 'over', gk); if (gk === 'cable') cableSession = true; }
      else if (busy) { log('a film is on, nobody was asked:', JSON.stringify(g.name)); return resolve('busy'); }   // (26 Dec 2026: no refusal, so it counts for none)
      else { if (why === 'no' && !build) noted(gk); log(why === 'none' ? 'nobody answered:' : 'not trusted', g.keys.size, 'key(s) of', JSON.stringify(g.name)); }
      resolve(v || why); };
    if (a && a.id === g.id) done(a.yes === true, a.yes !== true && a.why === 'busy', ['none', 'pin'].includes(a.why) ? a.why : 'no'); else if (Date.now() > g.until + (build ? ASK_MS : 0)) done(false); }, 200); });
  return g.p;
}

// ---- "Sign in as SAM?" (29 Dec 2026 ----
// The same card as above, on this console's own screen (ultra_trust.mjs), and it confirms itself after ten seconds. Nothing of a sign-in begins before its yes. NOT NOW holds until the cable is plugged in again or the console starts again; only a person who presses the
// button in the app is asked once more. Nobody could see it (a film, a dark screen, an open page, another question): 'busy', and the app asks again later. The app goes while it is up: the card goes, and nothing is done
const SIGN_MS = +(E.R36_SIGN_ASK_MS || 15e3); let notNow = false;
function askSign(who, req) { if (asking || AI().asking()) return Promise.resolve('busy'); const g = asking = {id: crypto.randomBytes(8).toString('hex'), gk: 'signin', keys: new Map()}, until = Date.now() + SIGN_MS;
  try { unlinkSync(ANSF); } catch {} wj(ASKF, {id: g.id, signin: true, ...who, until}); log('asking: may a paired computer sign this console in');
  return new Promise(resolve => { const end = v => { clearInterval(iv); req.socket.off('close', gone); asking = null; for (const f of [ASKF, ANSF]) try { unlinkSync(f); } catch {} log('sign in:', v); resolve(v); }, gone = () => end('gone');
    const iv = setInterval(() => { const a = rj(ANSF); if (a && a.id === g.id) end(a.yes === true ? 'yes' : a.why === 'no' ? 'no' : 'busy'); else if (Date.now() > until) end('busy'); }, 200); if (req.socket.destroyed) gone(); else req.socket.once('close', gone); }); }

// ---- adding games: onto the games drive, then the same import as a game put on by hand ----
const slug = n => 'my-' + (n.toLowerCase().replace(/\.(html?|zip)$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
let importing = false;
// WHICH GAME IS BEING PLAYED: the launcher's own word; null at the menu, in the console's own programs, and when it does not answer
const OWNAPP = new Set(['ultra-settings', 'store', 'connect', 'together', 'studio']);
const playingNow = async () => { const r = await askLauncher('/running', 800), g = r && r.running ? String(r.now ?? r.game ?? '') : ''; return g && !g.startsWith('_') && !OWNAPP.has(g) ? g : null; };
// THE ROOM: what games may really use is on the drive they are unpacked to (the runtime's one rule keeps some of it for updates); the games drive holds the files people copy
const onDrive = d => { try { const s = statfsSync(d); return {free: s.bavail * s.bsize, total: s.blocks * s.bsize}; } catch { return null; } };
const space = async () => { const g = onDrive(SITE), {usable} = await import(path.join(RUNTIME, 'ultra_room.mjs')).catch(() => ({})); return {games: g && {free: usable ? usable(SITE) : g.free, total: g.total}, drive: drive() === 'console' ? onDrive(DRIVE) : null}; };
// What this console can do, so a computer asks this and not the version number
const CAN = ['play', 'remove', 'remove-any', 'screen', 'playing', 'space', 'resume', 'heat', 'card-update', 'one-game', 'saves', 'signin', 'signin-asks', 'carry'];
// THE SAVES, COUNTED: read one after another in pieces, so the menu and a game beside it do not feel it. A link is not followed; a file that goes away meanwhile is left out
const SAVES = path.join(DRIVE, 'Saves'); async function savesList() { const out = []; const walk = d => { let l = []; try { l = readdirSync(d, {withFileTypes: true}); } catch {} return l.sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : []); };
  for (const f of walk(SAVES)) try { const st = statSync(f), h = crypto.createHash('sha256'); for await (const b of createReadStream(f, {highWaterMark: 65536})) h.update(b); out.push({name: path.relative(SAVES, f).split(path.sep).join('/'), size: st.size, sha256: h.digest('hex'), at: new Date(st.mtimeMs).toISOString()}); } catch {} return out; }
let savesNow = null;
async function place() {   // never over a game that is being played (0.3.10): the file waits, and goes on once the menu is back
  if (importing || drive() !== 'console' || !readdirSync(path.join(DIR, 'incoming')).some(n => NAME.test(n)) || await playingNow()) return false;
  return placeNow(); }
// (24 Dec 2026) ONE GAME, ONE TILE: a pack of a game that is here from another file takes that file's name, so its tile and its saves stay. The packs' ids decide when both have one, else their names
const packOf = f => { try { const l = execFileSync('unzip', ['-Z1', f], {maxBuffer: 16 << 20}).toString().split('\n').filter(x => /(^|\/)ultra-game\.json$/.test(x) && !/[*?[\]\\]/.test(x)).sort((a, b) => a.split('/').length - b.split('/').length)[0]; return l ? JSON.parse(execFileSync('unzip', ['-p', f, l]).toString()) : null; } catch { return null; } };
const plainName = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), sameGame = (a, b) => a.id && b.id ? a.id === b.id : !!plainName(a.name) && plainName(a.name) === plainName(b.name);
const stemOf = n => n.replace(/\.(zip|html?)$/i, '');
function placeOf(n, f) { const c = /\.zip$/i.test(n) ? packOf(f) : null; if (!c) return n; let to = n;
  for (const d of readdirSync(SITE)) { if (/^[._]/.test(d)) continue; const m = rj(path.join(SITE, d, '.from-my-drive.json')); if (!m || !m.from) continue; if (m.from === n) return n; if (to === n && sameGame(c, rj(path.join(SITE, d, 'ultra-game.json')) || {})) to = stemOf(m.from) + '.zip'; }
  if (to !== n && NAME.test(to)) { log('the same game is here from', to, 'so', n, 'takes its place'); return to; } return n; }
// what the tile came from when that was a folder or a page of the same name: kept in .removed, the pack stands for it now
function makeWay(n) { const s = stemOf(n), from = readdirSync(SITE).map(d => rj(path.join(SITE, d, '.from-my-drive.json'))?.from).find(x => x && x !== n && stemOf(x) === s); if (!from || !existsSync(path.join(DRIVE, from))) return;
  mkdirSync(path.join(DRIVE, '.removed'), {recursive: true}); renameSync(path.join(DRIVE, from), path.join(DRIVE, '.removed', Date.now() + '-' + from)); }
async function placeNow() {   // every file waiting in incoming/ goes onto the drive while the console has it, then one import run
  if (importing || drive() !== 'console') return false;
  const wait = readdirSync(path.join(DIR, 'incoming')).filter(n => NAME.test(n)); if (!wait.length) return false;
  importing = true; writing(); const mark = setInterval(writing, 5000);
  try {
    let placed = false;
    for (const n of wait) {
      if (drive() !== 'console') break;
      const f = path.join(DIR, 'incoming', n), part = path.join(DRIVE, n + '.part');
      // Keep the complete upload and the previous game until the replacement is ready.
      // A failed copy stays in incoming/ for the next pass without blocking the other games.
      try { copyFileSync(f, part); makeWay(n); renameSync(part, path.join(DRIVE, n)); placed = true; unlinkSync(f); log('placed', n); }
      catch (e) { log('still queued', n, e.code); }
    }
    if (!placed || drive() !== 'console') return false;
    return await new Promise(r => execFile(process.execPath, [IMPORT], {env: {...E, R36_DRIVE: DRIVE, R36_SITE: SITE}}, (e, out) => {
      log('import:', String(out || e).trim().split('\n').pop()); if (!e) try { writeFileSync(CHANGED, '1'); } catch {} r(!e);   // (24 Dec 2026: the menu reads its list again; a game sent from a computer had no tile until the menu's next start)
    }));
  } finally { importing = false; clearInterval(mark); }
}
setInterval(() => place().then(() => letterBox()).catch(e => log('place:', e.message)), 5000).unref();
// THE LETTER BOX, R36GAMES/.r36 (24 Dec 2026): what a computer with the card in it can know and ask, on Windows and Linux alike (it cannot read the system side). console.json: the system's version, the memory a
// game can have, what this system can do (can) and EVERY game on it, the ones that came with it too. take-off/<id>: take that game off; its files go to R36GAMES/.removed, saves stay. update/: a signed system
// update (ota-link.mjs fromDrive). Looked at once the menu is up and no game is played; a few names looked for, nothing read while nothing is asked
const BOX = path.join(DRIVE, '.r36'), MENU = E.R36_MENU_UP || '/run/r36-menu-up', CHANGED = E.R36_GAMES_CHANGED || '/run/r36-games-changed'; let boxing = false, boxKey = '', boxText = '';
async function letterBox() {
  if (boxing || importing || drive() !== 'console' || !existsSync(MENU) || await playingNow()) return false; boxing = true;
  try { let asks = []; try { asks = readdirSync(path.join(BOX, 'take-off')).filter(n => GAMEID.test(n) && !n.includes('..')); } catch {}
    for (const id of asks) { if (drive() !== 'console') break; const f = path.join(BOX, 'take-off', id); let r = {ok: true}; if (games().some(g => g.id === id)) { r = await removeGame(id); if (!r.ok) { log('not taken off', id, r.error); if (r.code === 503) continue; } }
      try { unlinkSync(f); } catch {} took[id] = r.ok ? '' : r.error; if (r.ok) try { writeFileSync(CHANGED, '1'); } catch {} }
    await say(); await OTA().fromDrive(path.join(BOX, 'update')); return true;
  } finally { boxing = false; } }
const took = {}, stamp = d => { try { return statSync(d).mtimeMs; } catch { return 0; } };
async function say() { const p = path.join(BOX, 'problems.json'), key = [stamp(SITE), stamp(p), JSON.stringify(took), stamp(path.join(BOX, 'console.json')) > 0].join(); if (key === boxKey) return; boxKey = key;
  const F = await import(path.join(RUNTIME, 'ultra_fits.mjs')).catch(() => null), problems = rj(p, []), os_ = (() => { try { return readFileSync(path.join(ETC, 'version'), 'utf8').trim(); } catch { return ''; } })();
  const v = {v: 1, os: os_, version: os_.split(/\s+/).pop() || '', device: (rj(path.join(ETC, 'device.json')) || {}).id || '', memory_mb: F ? F.memoryThere() : null, can: ['take-off', 'update'], space: await (async () => { const s = (await space()).games; return {games: s && {free: Math.floor(s.free / 1e7) * 1e7, total: s.total}}; })(), games: games().map(({last_played, play_secs, update, ...g}) => ({...g, from: g.mine ? 'drive' : existsSync(path.join(SITE, g.id, '.ultra-store.json')) ? 'store' : 'console'})), problems: Array.isArray(problems) ? problems : [], not_taken_off: Object.fromEntries(Object.entries(took).filter(([, e]) => e))};
  const t = JSON.stringify(v); if (t === boxText && existsSync(path.join(BOX, 'console.json'))) return; try { mkdirSync(BOX, {recursive: true}); writeFileSync(path.join(BOX, 'console.json.new'), t); renameSync(path.join(BOX, 'console.json.new'), path.join(BOX, 'console.json')); boxText = t; } catch (e) { log('letter box:', e.message); } }

// (24 Dec 2026) the memory a game needs, in MB, as the Store on this console reckons it; 0: nobody measured it. memoryThere(): what a game can have here (ultra_fits.mjs)
let FITS = null; import(path.join(RUNTIME, 'ultra_fits.mjs')).then(m => { FITS = m; }, () => {});
const games = () => { const out = [], P0 = plays(), U0 = updates(); let ds = []; try { ds = readdirSync(SITE); } catch {}
  for (const d of ds) { if (/^[._]/.test(d)) continue; const j = rj(path.join(SITE, d, 'ultra-game.json')); if (!j || j.home || j.settingsApp || j.storeApp) continue;
    const pl = P0[d] || {};
    out.push({id: d, name: j.name || d, version: j.version || '', mine: existsSync(path.join(SITE, d, '.from-my-drive.json')), bytes: sizeOf(d),
      last_played: pl.last ? new Date(pl.last).toISOString() : null, play_secs: Math.max(0, Math.round(+pl.secs || 0)), update: U0.has(d), ...(FITS ? {need_mb: FITS.memoryNeeded({...j, id: j.id || d}) || 0} : {})}); }
  return out.sort((a, b) => a.name.localeCompare(b.name)); };
// (26 Dec 2026) A game's size is counted once and kept until its folder or its ultra-game.json is another one: every list walked through every file of every game, half a second of the console's processor beside a game that is played.
// The letter box makes the list while the menu is up, so it is counted before the first game starts
const sizes = new Map(), sizeOf = d => { const p = path.join(SITE, d), k = [p, path.join(p, 'ultra-game.json'), path.join(p, '.big.json')].map(f => { try { const s = statSync(f); return s.ino + ' ' + s.mtimeMs + ' ' + s.size; } catch { return ''; } }).join('|'), h = sizes.get(d);
  if (h && h.k === k) return h.n; const n = dirBytes(p) + bigBytes(p); sizes.set(d, {k, n}); return n; };
// a game's size: its files, folders followed at most 12 deep (a store game's tile is a link to its folder: that folder is counted)
// (its big files may lie on the games drive, ultra_bigfiles.mjs: {rel: {sha256, size}})
const bigList = d => (rj(path.join(d, '.big.json'), null) || {}).files || {}, bigBytes = d => Object.values(bigList(d)).reduce((n, f) => n + (+f.size || 0), 0);
function dirBytes(p, deep = 0) { let n = 0, es = []; try { es = readdirSync(p, {withFileTypes: true}); } catch { return 0; }
  for (const e of es) { const f = path.join(p, e.name); if (e.isDirectory()) { if (deep < 12) n += dirBytes(f, deep + 1); } else if (e.isFile()) { try { n += statSync(f).size; } catch {} } }
  return n; }
// taking a game off: the store's own remove for a store game; otherwise the folder (and the drive file it came from) moved out, never deleted
const STORE = E.R36_STORE_URL || 'http://127.0.0.1:8083';
// what the system itself is made of: never a game to take off (the runtime's list, the same one updates go by)
const isSystem = async id => { const F = await import(path.join(RUNTIME, 'ultra_fits.mjs')).catch(() => null); return F ? F.isSystem(id) : /^(_.*|store|studio|ultra-settings|art|together|connect)$/.test(id); };
// (written out to the card before it is compared: the console may be switched off right after)
const same = (a, b) => { try { execFileSync('sync'); execFileSync('diff', ['-rq', a, b], {stdio: 'ignore'}); return true; } catch { return false; } };
async function removeGame(id) {
  const live = path.join(SITE, id), aside = path.join(SITE, '.builtin-' + id);
  if (await isSystem(id)) return {code: 409, error: 'part of the system'};
  if (existsSync(path.join(live, '.ultra-store.json')) && !existsSync(path.join(live, '.from-my-drive.json'))) { try { const r = await fetch(STORE + '/store/remove?id=' + encodeURIComponent(id), {signal: AbortSignal.timeout(30e3)}); const j = await r.json();
      if (j && j.ok) return {ok: true}; return {code: 409, error: String((j && j.error) || 'not removed')}; } catch (e) { return {code: 503, error: 'the store is not answering'}; } }
  const m = rj(path.join(live, '.from-my-drive.json'));
  // (24 Dec 2026) A GAME THAT CAME WITH THE CONSOLE goes off like any other: copied to the games drive's .removed first, every file compared, then taken off here. Its name is noted, so it comes back as the same tile with
  // the same saves, whichever way (the desktop app's Put back, the Library, a zip). Its copy here is the only one, so without room on the games drive it stays
  if (!m && !/^my-/.test(id)) { if (drive() !== 'console') return {code: 409, error: 'the drive is with the computer'}; const d = onDrive(DRIVE), n = dirBytes(live); if (d && d.free < n * 1.1 + 64e6) return {code: 507, error: 'no room on the games drive to keep it: ' + Math.ceil(n / 1e6) + ' MB'};
    const to = path.join(DRIVE, '.removed', Date.now() + '-' + id); try { mkdirSync(to, {recursive: true}); cpSync(live, to, {recursive: true, dereference: true}); if (!same(live, to)) throw new Error('the copy is not the same'); } catch (e) { rmSync(to, {recursive: true, force: true}); return {code: 500, error: 'it could not be kept on the games drive (' + (e.code || e.message) + ')'}; }
    const W = path.join(SITE, '.was.json'); wj(W, {...rj(W, {}), [id]: (rj(path.join(live, 'ultra-game.json')) || {}).id || id}); rmSync(live, {recursive: true, force: true}); log('removed', id, '(it came with the console; its files are in the games drive .removed, saves kept)'); return {ok: true}; }
  let kept = false;
  if (m && m.from) { const src = path.join(DRIVE, path.basename(String(m.from)));
    if (existsSync(src)) { kept = true; if (drive() !== 'console') return {code: 409, error: 'the drive is with the computer'};
      mkdirSync(path.join(DRIVE, '.removed'), {recursive: true}); renameSync(src, path.join(DRIVE, '.removed', Date.now() + '-' + path.basename(src))); } }
  // (19 Dec: the copy on the system drive really goes, so its room comes back; what it came from waits in the games drive's .removed. With no such file the copy itself goes there first)
  if (!kept) { if (drive() !== 'console') return {code: 409, error: 'the drive is with the computer'}; const to = path.join(DRIVE, '.removed', Date.now() + '-' + id); mkdirSync(path.dirname(to), {recursive: true}); cpSync(live, to, {recursive: true}); }
  rmSync(live, {recursive: true, force: true}); if (existsSync(aside)) renameSync(aside, live);   // (a newer copy stood over the one that came with the console: that one is back)
  log('removed', id, '(its file is in the games drive .removed, saves kept)'); return {ok: true}; }
const GAMEID = /^[a-z0-9][a-z0-9._-]{0,80}$/i;
// a signed call with a small JSON body: the body read, hashed and checked; null when an answer was already sent
async function signedBody(req, res, max = 1024) {
  let raw = Buffer.alloc(0); try { raw = await new Promise((ok, no) => { const c = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { no(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); }); }
  catch { send(res, 413, {error: 'too big'}); return null; }
  const why = check(req, crypto.createHash('sha256').update(raw).digest('hex')); if (why) { send(res, 401, {error: why}); return null; }
  try { const j = JSON.parse(raw.toString() || '{}'); return j && typeof j === 'object' ? j : {}; } catch { send(res, 400, {error: 'bad json'}); return null; } }
const STATE = E.R36_STATE_DIR || '/opt/r36/state', LAUNCHER = E.R36_LAUNCHER_URL || 'http://127.0.0.1:8082';
const SCR = path.join(RUN, 'screen'), SCRLIVE = path.join(SCR, 'live.jpg');
try { mkdirSync(SCR, {recursive: true}); chmodSync(SCR, 0o777); } catch {}
// (18 Dec) play history, game updates and the no-Wi-Fi Store list, written by the runtime in its state folder
const plays = () => rj(path.join(STATE, '_plays.json'), {}) || {}, updates = () => new Set(((rj(path.join(STATE, '_updates.json'), {}) || {}).ids) || []);
const wanted = () => (((rj(path.join(STATE, '_wanted.json'), {}) || {}).games) || []).filter(g => g && g.id).map(g => ({id: String(g.id), name: String(g.name || g.id), at: g.at || null}));
// battery and charger (the same power_supply files devkit and slot.sh read); Wi-Fi signal from /proc/net/wireless (link quality of 70)
const POWER = E.R36_POWER_SUPPLY || '/sys/class/power_supply', WIRELESS = E.R36_WIRELESS || '/proc/net/wireless';
const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
function battery() { let percent = null, charging = false, charger_in = false; let ds = []; try { ds = readdirSync(POWER); } catch {}
  for (const d of ds) { if (rd(path.join(POWER, d, 'scope')) === 'Device') continue;   // (27 Dec 2026) a pad's own battery is a device's, not the console's
    const t = rd(path.join(POWER, d, 'type')), c = rd(path.join(POWER, d, 'capacity')), st = rd(path.join(POWER, d, 'status')), on = rd(path.join(POWER, d, 'online'));
    if ((t === 'Battery' || (!t && c)) && c && percent == null) { percent = Math.max(0, Math.min(100, +c)); if (/^(charging|full)/i.test(st)) charging = charger_in = true; }
    else if (on === '1') charger_in = true; }
  return {percent, charging, charger_in}; }
function wifi() { const addrs = wifiAddrs(); let signal = null;
  for (const l of rd(WIRELESS).split('\n').slice(2)) { const m = /^\s*(\w+):\s+\S+\s+([\d.]+)/.exec(l); if (m && WIFI_IF.test(m[1])) signal = Math.max(signal || 0, Math.min(100, Math.round(+m[2] * 100 / 70))); }   // (two radios: the connected one has the signal)
  return {up: addrs.length > 0, addrs, signal: addrs.length ? signal : null}; }
// ---- GET /v1/heat (0.3.10): the temperature sensors, the clocks and their ceilings, the cooling steps and the power supplies, as sysfs
// says at this moment, so a computer can see without starting a game which sensor is read, what the clock ceiling is and whether a heat
// cap landed (the runtime logs "heat: cap policy0 816000" and never reads it back). READ ONLY: only readdirSync and readFileSync, no
// program run, no wait. A file that is not there is null; one that cannot be read or is not a number is null with a word in errors
// (a zone's temperature: error). R36_SYS (tests) is the /sys root. On every card: it tells a paired computer nothing private, and the
// other read calls (/v1/info, /v1/logs) are on every card too.
// reads: the one value the runtime takes for "the temperature" (ultra_system.mjs tempNow: every thermal_zone*/temp that is a number, the
// highest, in whole degrees; the launcher counts only readings above zero, so that is what valid means here)
const SYS = E.R36_SYS || '/sys', HEAT_POWER = E.R36_POWER_SUPPLY || path.join(SYS, 'class', 'power_supply');
const sysList = (d, re) => { try { return readdirSync(d).filter(n => re.test(n)).sort((a, b) => a.localeCompare(b, 'en', {numeric: true})); } catch { return []; } };
function heat() {
  const t0 = performance.now(), INT = /^-?\d+$/;
  const item = (dir, make) => { const errors = {};
    const txt = n => { try { return readFileSync(path.join(dir, n), 'utf8').trim(); } catch (e) { if (e.code !== 'ENOENT') errors[n] = e.code || 'unreadable'; return null; } };
    const num = n => { const v = txt(n); if (v == null) return null; if (!INT.test(v)) { errors[n] = 'not a number'; return null; } return +v; };
    const nums = n => { const v = txt(n); return v == null ? null : v.split(/[\s,]+/).filter(x => INT.test(x)).map(Number); };
    const o = make({txt, num, nums}); if (Object.keys(errors).length) o.errors = errors; return o; };
  const all = (d, re, make) => sysList(d, re).map(id => item(path.join(d, id), r => ({id, ...make(r, path.join(d, id))})));
  const TH = path.join(SYS, 'class', 'thermal');
  const zones = all(TH, /^thermal_zone\d+$/, (r, dir) => { let temp_c = null, error = null;
    try { const v = readFileSync(path.join(dir, 'temp'), 'utf8').trim(); if (INT.test(v)) temp_c = +v / 1000; else error = v ? 'not a number' : 'empty'; } catch (e) { error = e.code || 'unreadable'; }
    const trips = sysList(dir, /^trip_point_\d+_temp$/).map(n => { const k = +n.split('_')[2], c = r.num(n); return {n: k, type: r.txt('trip_point_' + k + '_type'), temp_c: c == null ? null : c / 1000}; });
    return {type: r.txt('type'), temp_c, ...(error ? {error} : {}), mode: r.txt('mode'), policy: r.txt('policy'), trips}; });
  const cooling = all(TH, /^cooling_device\d+$/, r => ({type: r.txt('type'), cur_state: r.num('cur_state'), max_state: r.num('max_state')}));
  const cpu = all(path.join(SYS, 'devices', 'system', 'cpu', 'cpufreq'), /^policy\d+$/, r => ({governor: r.txt('scaling_governor'), cur_khz: r.num('scaling_cur_freq'), min_khz: r.num('scaling_min_freq'), max_khz: r.num('scaling_max_freq'),
    hw_min_khz: r.num('cpuinfo_min_freq'), hw_max_khz: r.num('cpuinfo_max_freq'), available_khz: r.nums('scaling_available_frequencies'), related_cpus: r.nums('related_cpus')}));
  const DF = path.join(SYS, 'class', 'devfreq'), clock = re => all(DF, re, r => ({governor: r.txt('governor'), cur_hz: r.num('cur_freq'), min_hz: r.num('min_freq'), max_hz: r.num('max_freq'), available_hz: r.nums('available_frequencies')}))[0] || null;
  const power = all(HEAT_POWER, /^[^.]/, r => ({type: r.txt('type'), status: r.txt('status'), online: r.num('online'), capacity: r.num('capacity'), voltage_now: r.num('voltage_now') ?? r.num('voltage_avg'), current_now: r.num('current_now') ?? r.num('current_avg') /* (24 Dec 2026: our battery chip's driver has only the _avg ones, so both were empty) */, temp: r.num('temp')}));
  const valid = zones.filter(z => z.temp_c != null && z.temp_c > 0), top = valid.reduce((a, z) => !a || z.temp_c > a.temp_c ? z : a, null);
  const d = device() || {}, h = rj(HWFILE), n = v => v != null && Number.isFinite(+v) ? +v : null;
  return {at: Date.now(), uptime_s: Math.round(os.uptime()), zones, cooling, cpu, gpu: clock(/gpu/), memory: clock(/dmc/), power,
    reads: {rule: 'highest valid zone', zone: top ? top.id : null, type: top ? top.type : null, temp_c: top ? top.temp_c : null, shown_c: top ? Math.round(top.temp_c) : null, valid: valid.map(z => z.id),
      how: 'the runtime reads every thermal_zone*/temp, keeps the readings that are numbers above zero and takes the highest, in whole degrees'},
    device: {id: d.id || null, model: d.name || null, board: (h && h.board && h.board.variant) || null, board_model: (h && h.board && h.board.model) || null, clock_max_khz: n(d.clock_max_khz), gpu_max_mhz: n(d.gpu_max_mhz), thermal_c: Array.isArray(d.thermal_c) ? d.thermal_c : null},
    took_ms: Math.round((performance.now() - t0) * 100) / 100};
}
// screenshots and clips: /games/Screenshots on a console (the runtime's ULTRA_SHOTS), clips beside them in /games/Clips
const MEDIA_DIRS = (E.R36_MEDIA_DIRS || path.join(DRIVE, 'Screenshots') + ':' + path.join(DRIVE, 'Clips')).split(':').filter(Boolean);
const MEDIANAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,120}\.(png|jpe?g|webp|mp4|webm|gif)$/i, CLIP = /\.(mp4|webm|gif)$/i;
const TYPES = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif'};
function media() { const out = []; for (const d of MEDIA_DIRS) { let ns = []; try { ns = readdirSync(d); } catch {}
    for (const n of ns) { if (!MEDIANAME.test(n)) continue; try { const s = statSync(path.join(d, n)); if (s.isFile()) out.push({name: n, kind: CLIP.test(n) ? 'clip' : 'shot', bytes: s.size, at: s.mtime.toISOString(), dir: d}); } catch {} } }
  return out.sort((a, b) => b.at.localeCompare(a.at)); }
let lastPlay = 0;
const askLauncher = (p, ms = 4000) => new Promise(r => { const q = http.get(LAUNCHER + p, {timeout: ms}, s => { let b = ''; s.on('data', d => b += d); s.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
  q.on('error', () => r(null)); q.on('timeout', () => { q.destroy(); r(null); }); });
const fresh = (f, ms) => { try { return Date.now() - statSync(f).mtimeMs < ms; } catch { return false; } };
const shotAt = new Map();   // computer -> times of its last /v1/screen asks (2 a second)
const SHOT = path.join(RUN, 'dev', 'screen', 'live.jpg');   // (the same picture devkit-link.mjs /v1/dev/screenshot answers with)
const free = () => { try { const s = statfsSync(drive() === 'console' ? DRIVE : DIR); return s.bavail * s.bsize; } catch { return 0; } };

// ---- how long a call may take (0.3.10) ----
// Until 0.3.10 every call had to arrive whole within 90 s, and its signature was looked at after the last byte with a 120 s window:
// on slow Wi-Fi a 47 MB game needed half a megabyte a second or it was cut off, and a film or a system update could not be sent at all.
// Now a small call still has 90 s. A file from a trusted computer has as long as it needs while it keeps coming: STALL_MS without a
// byte ends it, and so does an average under SLOWEST. The signature's time is judged when the call arrives.
const BODY_MS = +(E.R36_LINK_BODY_MS || ASK_MS + 30e3), STALL_MS = +(E.R36_LINK_STALL_MS || 30e3), SLOWEST = 20e3;   // bytes a second
const coming = new Set();   // calls whose body is still on its way
const FILE_IN = /^\/v1\/(games|media|update|runtime|dev\/files|dev\/runtime|dev\/recordings)\/./;
function watchBody(req) {
  req.came = Date.now(); if (!(+req.headers['content-length'] > 0) && !req.headers['transfer-encoding']) return;
  const file = req.method === 'PUT' && FILE_IN.test(req.url) && isTrusted(req.headers['x-r36-key']);
  const most = file ? BODY_MS + (+req.headers['content-length'] || 0) / SLOWEST * 1000 : BODY_MS; let n = -1, at = Date.now();
  coming.add(req); const t = setInterval(() => { const now = Date.now(), got = req.socket ? req.socket.bytesRead : n; if (got !== n) { n = got; at = now; }
    if (req.complete) return end(); if (now - req.came > most || (file && now - at > STALL_MS)) { log('a call stopped coming', req.method, req.url.slice(0, 80)); end(); req.destroy(new Error("stopped coming")); } }, Math.min(1000, STALL_MS / 4));
  const end = () => { clearInterval(t); coming.delete(req); }; req.once('end', () => clearInterval(t)); req.once('close', end); }

// ---- signatures ----
const seen = new Map();   // signature -> the later of when it was used and the time it carries. Kept while any call that came early enough to repeat it is still on its way
function check(req, hash) {
  const k = req.headers['x-r36-key'], t = +req.headers['x-r36-time'], s = req.headers['x-r36-sig'];
  if (!isTrusted(k)) return 'not paired';
  if (!Number.isFinite(t) || Math.abs((req.came || Date.now()) - t) > WINDOW) return 'stale';
  let ok = false; try { ok = crypto.verify(null, Buffer.from(message(req.method, req.url, t, hash)), pubKey(k), Buffer.from(String(s || ''), 'base64url')); } catch {}
  if (!ok) return 'bad signature';
  const first = Math.min(Date.now(), ...[...coming].map(r => r.came)); for (const [x, at] of seen) if (first - at > WINDOW) seen.delete(x);
  if (seen.has(s)) return 'replay'; seen.set(s, Math.max(Date.now(), t)); sawKey(k, via(req)); return null;
}
const EMPTY = crypto.createHash('sha256').digest('hex');
let CARRY = null;   // (made below, where send is)

// ---- a file that was cut off goes on from where it stopped (0.3.10) ----
//   GET /v1/part/<sha256 of the whole file>            signed  -> {have}: the bytes this console already holds of it, 0 when none
//   PUT /v1/games/<name>?whole=<sha256>&size=<bytes>&from=<bytes>   (and /v1/media/...)   body: the file from that byte on
// The signature is over the WHOLE file's sha256, so it is checked before a byte is taken. The whole file is read back and must have that
// sha256 before anything is replaced; if not, it is thrown away. 409 {have}: the console holds another number of bytes. With from=0 a
// console before 0.3.10 takes the same call as a plain send. A part nobody finished is gone after a day, or when a third one starts.
const KEPT = /^\.keep-([0-9a-f]{64})\.part$/, DAY = 864e5, filling = new Set();
// THE DRIVE IS BEING WRITTEN (29 Dec 2026): the menu's restart card stays away meanwhile, as it does for a download (the runtime's ultra_menu_dark.mjs holds, the same note; it counts for a minute). Only for a file whose signature was right
const WRITING = E.ULTRA_DOWNLOAD_MARK || '/run/r36-downloading'; let wrote = 0; const writing = () => { const t = Date.now(); if (Math.abs(t - wrote) < 5000) return; wrote = t; try { writeFileSync(WRITING, String(t)); } catch {} };
const keptIn = dir => { let l = []; try { l = readdirSync(dir).filter(n => KEPT.test(n)).map(n => { const f = path.join(dir, n), st = statSync(f); return {f, sha: KEPT.exec(n)[1], size: st.size, at: st.mtimeMs}; }); } catch {} return l; };
const keptDirs = () => [path.join(DIR, 'incoming'), ...(drive() === 'console' ? Object.values(MEDIA_KINDS).map(k => path.join(DRIVE, k)) : [])];
function tidyKept(dir, but) { const l = keptIn(dir).filter(x => x.sha !== but && !filling.has(x.sha)).sort((a, b) => b.at - a.at); l.forEach((x, i) => { if (i >= 1 || Date.now() - x.at > DAY) try { unlinkSync(x.f); } catch {} }); }
const wholeOf = (req, u) => { const w = u.searchParams.get('whole'); if (w === null) return null; const size = +u.searchParams.get('size'), from = +(u.searchParams.get('from') || 0), len = +req.headers['content-length'];
  return /^[0-9a-f]{64}$/.test(w) && Number.isSafeInteger(size) && size > 0 && Number.isSafeInteger(from) && from >= 0 && from < size && len === size - from ? {sha: w, size, from} : false; };
/** the rest of a file: {part} when it is all here and right, {code, body} for any other end */
async function takeWhole(req, W, dir, mode) {
  const why = check(req, W.sha); if (why) { req.resume(); return {code: 401, body: {error: why}}; }
  if (filling.has(W.sha)) { req.resume(); return {code: 409, body: {error: 'busy'}}; }
  const part = path.join(dir, '.keep-' + W.sha + '.part'); let have = 0; try { have = statSync(part).size; } catch {}
  if (have !== W.from && W.from !== 0) { req.resume(); return {code: 409, body: {error: 'another part is here', have: have < W.size ? have : 0}}; }
  filling.add(W.sha);
  try { tidyKept(dir, W.sha); const w = createWriteStream(part, {flags: W.from ? 'a' : 'w', mode}); let bad = null;
    await new Promise(r => { w.on('close', r); w.on('error', e => { bad = e; req.resume(); r(); }); req.on('error', () => w.end()); req.on('data', writing); req.pipe(w); });
    if (bad) { try { unlinkSync(part); } catch {} return {code: bad.code === 'ENOSPC' ? 507 : 400, body: {error: bad.code === 'ENOSPC' ? 'no space' : 'could not be saved'}}; }
    have = statSync(part).size; if (have < W.size) { log('kept', have, 'of', W.size, 'bytes for the next try'); return {code: 400, body: {error: 'bad request', have}}; }
    const h = crypto.createHash('sha256'); for await (const c of createReadStream(part, {highWaterMark: 1 << 20})) { h.update(c); writing(); }
    if (have !== W.size || h.digest('hex') !== W.sha) { try { unlinkSync(part); } catch {} return {code: 400, body: {error: 'the file does not match', have: 0}}; }
    // A retry of this hash can start while the caller checks space. Give it a fresh path.
    const ready = path.join(dir, '.' + crypto.randomBytes(12).toString('hex') + '.part');
    renameSync(part, ready); return {part: ready}; } finally { filling.delete(W.sha); } }
const send = (res, code, body) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(code, {'Content-Type': 'application/json', 'Content-Length': b.length}); res.end(b); };
CARRY = makeCarry({cable: cableUp, via, E, RUN, log, check, send, EMPTY});
makeTestDoor({E, RUN, ETC, log, check, send});   // (at every start of the console: what the last one was sent to try is taken away, whether or not developer mode is used again)
const noUntil = new Map(), NO_MS = +(E.R36_LINK_NO_MS || 60e3); let ai = null; const AI = () => ai || (ai = makeAi({E, RUN, SITE, ETC, log, check, send, nameOf: k => trusted().find(t => t.pub === k)?.name || '', hasRight, guard: DK().guard, benchOn: () => DK().running(), changed: () => { try { writeFileSync(CHANGED, '1'); } catch {} }}));
let dk = null; const DK = () => dk || (dk = makeDevkit({E, RUN, DIR, SITE, ETC, log, check, send, KEY, PUB, DEVICE_ID, transport: via,
  nameOf: k => (trusted().find(t => t.pub === k) || {}).name || 'a computer', codeHere: LIVE}));
let ota = null; const OTA =() => ota || (ota = makeOta({RUN, log, check, send}));   // (made at first use: check and send are above)
// THE END OF A LOG, never the whole of it (26 Dec 2026). A start's log holds every line since the console went on, 120 MB after a day of play: read whole for its last 200,000 letters it took 2 to 4 seconds of a
// processor and 250 MB of memory beside the game. Only the end is read, from a whole line on
const TAIL = 200e3; async function tail(f) { const h = await open(f, 'r'); try { const {size} = await h.stat(), from = Math.max(0, size - TAIL), b = Buffer.alloc(size - from), {bytesRead: n} = await h.read(b, 0, b.length, from);
  return b.subarray(from ? b.indexOf(10) + 1 : 0, n).toString('utf8'); } finally { await h.close(); } }
// ONE LOG ANSWER AT A TIME (26 Dec 2026): calls that ask the same while it is being made get that one, another waits its turn. Only the answer on its way is held, none is kept
const logsNow = new Map(); let logsLast = Promise.resolve(); const oneLogs = (k, make) => { let p = logsNow.get(k); if (!p) { p = logsLast.then(make); logsLast = p.catch(() => {}); logsNow.set(k, p); p.finally(() => logsNow.delete(k)).catch(() => {}); } return p; };
const readJson = (req, max = 4096) => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > max) { no(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { no(e); } }); });

async function handle(req, res) {
  const u = new URL(req.url, 'http://x'), P = u.pathname, M = req.method;
  if (M === 'GET' && P === '/v1/hello') { const hk = String(req.headers['x-r36-key'] || '').slice(0, 64); if (!isTrusted(hk) && (tooMany(req, 'hello', 240) || tooMany(req, 'hello ' + hk, 30))) return send(res, 429, {error: 'wait'}); return send(res, 200, {proto: 1, resume: true, ...(LIVE ? {ai: 1} : {}), device_id: DEVICE_ID, device_pub: PUB, name: consoleName(), time: Date.now(), trusted: isTrusted(req.headers['x-r36-key'])}); }
  if (P === '/v1/ai' || P.startsWith('/v1/ai/')) if (!LIVE) { req.resume(); return send(res, 403, {error: 'not here'}); } else return AI().handle(req, res, u);
  if (M === 'POST' && P === '/v1/pair') {
    let j; try { j = await readJson(req); pubKey(j.app_pub); } catch { return send(res, 400, {error: 'bad request'}); }
    const name = String(typeof j.app_name === 'string' ? j.app_name : '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40) || 'A computer';
    const build = j.build === true, from = groupOf(req); if (build && !LIVE) return send(res, 403, {error: 'refused', why: 'not here'});   // (no question on the screen, and it is not paired by it)
    const yes = () => send(res, 200, {ok: true, ...(build ? {build: true} : {}), name: consoleName(), model: device().name || '', device_id: DEVICE_ID, device_pub: PUB,
      proof: b64u(crypto.sign(null, Buffer.from('r36-link-v1 pair\n' + j.app_pub + '\n' + DEVICE_ID), KEY))});
    if (build ? hasRight(j.app_pub) : isTrusted(j.app_pub)) { sawKey(j.app_pub, via(req)); return yes(); }
    if (build) { const n = Date.now(), w = Math.max((noUntil.get(from) || 0) - n, (noUntil.get(j.app_pub) || 0) - n, waits(from)); if (w > 0) return send(res, 429, {error: 'wait', wait_s: Math.ceil(w / 1000)});
      if (asking || AI().asking()) return send(res, 409, {error: 'busy'}); if (tooMany(req, 'pair', +(E.R36_LINK_PAIR_MAX || 5))) return send(res, 429, {error: 'wait', wait_s: 60});
      const known = trusted().find(t => t.pub === j.app_pub), got = await ask(j.app_pub, known ? known.name : name, from, true); if (got === true) { sawKey(j.app_pub, via(req)); return yes(); } if (got === 'busy') return send(res, 409, {error: 'busy'});
      if (got && got !== 'none') for (const k of [from, j.app_pub]) noUntil.set(k, Date.now() + NO_MS);   /* (nobody answered: that is no No, it may ask again) */
      if (noUntil.size > 500) for (const [k, t] of noUntil) if (t < n) noUntil.delete(k); return send(res, 403, {error: 'refused', why: got || 'none'}); }   // (a computer that is known is shown by the name it was paired with)
    const gk = from, left = waits(gk); if (left) return send(res, 429, {error: 'wait', wait_s: Math.ceil(left / 1000)});
    if (!(asking && asking.gk === gk && asking.keys.has(j.app_pub)) && tooMany(req, 'pair', +(E.R36_LINK_PAIR_MAX || 5))) return send(res, 429, {error: 'wait', wait_s: 60});   // (its own question is on the screen: asking again is no new question)
    if (gk === 'cable' && cableSession && cableUp()) { trustAll(new Map([[j.app_pub, name]])); log('trusted', JSON.stringify(name), 'over cable: the computer already trusted on this cable'); sawKey(j.app_pub, 'cable'); return yes(); }
    if (asking && (asking.gk !== gk || asking.build) || AI().asking()) return send(res, 409, {error: 'busy'});
    const got = await ask(j.app_pub, name, gk); if (got === true) { sawKey(j.app_pub, via(req)); return yes(); }
    if (got === 'busy') return send(res, 409, {error: 'busy'});   // (a film has the screen: ask again later)
    return send(res, 403, {error: 'refused', why: got});   // (no: B was pressed; none: nobody answered)
  }
  if (!P.startsWith('/v1/')) return send(res, 404, {error: 'not found'});
  // SHARE over the cable play link: a store game's signed package for the console at the other end (its own check decides)
  if (M === 'GET' && P.startsWith('/v1/share/')) { const local = String(req.socket.localAddress || '').replace(/^::ffff:/, '');
    if (!CABLE77.test(local) && !(E.R36_LINK_CABLE77 || '').split(',').includes(local)) return send(res, 404, {error: 'not found'});
    const [id, kind, ...rest] = P.slice('/v1/share/'.length).split('/').map(x => { try { return decodeURIComponent(x); } catch { return ''; } });
    if (!GAMEID.test(id || '') || id.includes('..')) return send(res, 404, {error: 'no such game'});
    const dir = (() => { try { return realpathSync(path.join(SITE, id)); } catch { return null; } })(), sg = dir ? rj(path.join(dir, '.ultra-store.sig.json')) : null;
    if (!sg || !sg.manifest || !sg.sig) return send(res, 404, {error: 'not a store game'});
    if (!kind) return send(res, 200, {manifest: sg.manifest, sig: sg.sig});
    let man = {}; try { man = JSON.parse(sg.manifest); } catch {} const rel = rest.join('/');
    if (kind !== 'file' || !rel || rel.split('/').some(x => !x || x === '..' || x.startsWith('.')) || !(man.files && man.files[rel])) return send(res, 404, {error: 'no such file'});
    const b = bigList(dir)[rel], f = b && /^[0-9a-f]{64}$/.test(b.sha256) ? path.join(DRIVE, '.r36/big', b.sha256.slice(0, 2), b.sha256) : path.join(dir, rel); let st; try { st = statSync(f); } catch { return send(res, 404, {error: 'no such file'}); }
    res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': st.size}); return createReadStream(f).pipe(res); }
  // every other door is signed: the body is hashed as it comes (a game straight to incoming/, never into memory)
  // a runtime file from a paired computer (our own fixes, no ssh): written beside the live one, checked, the old copy kept in
  // runtime-backup/, then one rename puts it in place. Only under the runtime folder, never state/, node/, out/ or the libraries.
  // (0.3.10: only on a test card, in developer mode. Until 0.3.9 any trusted computer could put its own program into a customer's runtime. A trusted computer adds games, saves, media, settings and signed updates, nothing else)
  if (M === 'PUT' && P.startsWith('/v1/runtime/')) {
    if (!testKey(ETC) || rj(E.R36_DEVMODE_FILE || '/opt/r36/state/developer.json')?.on !== true) { req.resume(); return send(res, 404, {error: 'not found'}); }
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    let rel; try { rel = decodeURIComponent(P.slice('/v1/runtime/'.length)); } catch { rel = ''; }
    const seg = rel.split('/');
    if (!RTNAME.test(rel) || seg.some(s => !s || s === '.' || s === '..' || s.startsWith('.')) || RTDENY.test(rel) || !RTEXT.test(rel)) { req.resume(); return send(res, 400, {error: 'bad path'}); }
    const len = +req.headers['content-length']; if (!Number.isFinite(len) || len <= 0) { req.resume(); return send(res, 411, {error: 'length required'}); }
    if (len > RTMAX) { req.resume(); return send(res, 413, {error: 'too big'}); }
    const dest = path.join(RUNTIME, rel), tmp = dest + '.link-new';
    if (!path.resolve(dest).startsWith(path.resolve(RUNTIME) + path.sep)) { req.resume(); return send(res, 400, {error: 'bad path'}); }
    mkdirSync(path.dirname(dest), {recursive: true});
    const h = crypto.createHash('sha256'), w = createWriteStream(tmp, {mode: 0o644}); let got = 0;
    req.on('data', c => { got += c.length; h.update(c); if (got > len) req.destroy(); }); req.pipe(w);
    await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
    const sum = h.digest('hex'), why = got !== len ? 'bad request' : check(req, sum);
    if (why) { try { unlinkSync(tmp); } catch {} return send(res, why === 'bad request' ? 400 : 401, {error: why}); }
    let backup = null; if (existsSync(dest)) { backup = path.join(DIR, 'runtime-backup', rel + '.' + Date.now()); mkdirSync(path.dirname(backup), {recursive: true}); copyFileSync(dest, backup); }
    renameSync(tmp, dest); log('runtime file', rel, got, 'bytes', sum.slice(0, 12), backup ? 'old copy kept' : 'new');
    return send(res, 200, {ok: true, path: rel, sha256: sum, backup: backup ? path.relative(DIR, backup) : null});
  }
  if (M === 'PUT' && P.startsWith('/v1/games/')) {
    const pre = isTrusted(req.headers['x-r36-key']) ? null : 'not paired'; if (pre) { req.resume(); return send(res, 401, {error: pre}); }
    let n; try { n = decodeURIComponent(P.slice('/v1/games/'.length)); } catch { n = ''; }
    if (!NAME.test(n) || n.includes('/')) { req.resume(); return send(res, 400, {error: 'bad name'}); }
    const len = +req.headers['content-length']; if (!Number.isFinite(len) || len <= 0) { req.resume(); return send(res, 411, {error: 'length required'}); }
    const W = wholeOf(req, u); if (W === false) { req.resume(); return send(res, 400, {error: 'bad request'}); }
    if ((W ? W.size : len) > MAX) { req.resume(); return send(res, 413, {error: 'too big'}); }
    try { const s = statfsSync(DIR); if (s.bavail * s.bsize < len + 64e6) { req.resume(); return send(res, 507, {error: 'no space'}); } } catch {}
    let part = path.join(DIR, 'incoming', '.' + crypto.randomBytes(6).toString('hex') + '.part'), got = 0;
    if (W) { const k = await takeWhole(req, W, path.join(DIR, 'incoming'), 0o600); if (!k.part) return send(res, k.code, k.body); part = k.part; got = W.size; }
    else { const h = crypto.createHash('sha256'), w = createWriteStream(part, {mode: 0o600});
    req.on('data', c => { got += c.length; h.update(c); if (got > len) req.destroy(); }); req.pipe(w);
    await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
    const why = got !== len ? 'bad request' : check(req, h.digest('hex'));
    if (why) { try { unlinkSync(part); } catch {} return send(res, why === 'bad request' ? 400 : 401, {error: why}); } }
    // (19 Dec) no room for it beside what updates need: said now, not found out by the importer later (the runtime's one rule, ultra_room.mjs)
    { let un = got; if (/\.zip$/i.test(n)) try { un = +((execFileSync('unzip', ['-Zt', part]).toString().match(/(\d+) bytes uncompressed/) || [])[1] || got); } catch {}
      const tree = p => { let k = 0; try { for (const e of readdirSync(p, {withFileTypes: true})) { const f = path.join(p, e.name); k += e.isDirectory() ? tree(f) : statSync(f).size; } } catch {} return k; };
      const {roomFor} = await import(path.join(RUNTIME, 'ultra_room.mjs')).catch(() => ({roomFor: () => ({ok: true})})), room = roomFor(SITE, un - tree(path.join(SITE, slug(n))), {temp: un * 2});
      if (!room.ok) { try { unlinkSync(part); } catch {} log('no room for', n, room.need); return send(res, 507, {error: 'no space', need: room.need}); } }
    // (24 Dec 2026) more memory than this console has: said now (the runtime's one rule, ultra_fits.mjs)
    if (/\.zip$/i.test(n)) { const F = await import(path.join(RUNTIME, 'ultra_fits.mjs')).catch(() => null); let c = null; if (F) try { const l = execFileSync('unzip', ['-Z1', part], {maxBuffer: 16 << 20}).toString().split('\n').filter(x => /(^|\/)ultra-game\.json$/.test(x) && !/[*?[\]\\]/.test(x)).sort((a, b) => a.split('/').length - b.split('/').length)[0]; if (l) c = JSON.parse(execFileSync('unzip', ['-p', part, l], {maxBuffer: 1 << 20}).toString()); } catch {}
      const f = c && F.fits({...c, id: c.id || n.replace(/\.zip$/i, '')}); if (f && !f.ok) { try { unlinkSync(part); } catch {} log('too much memory for this console:', n, f.need); return send(res, 409, {error: 'needs more memory than this console has', need_mb: f.need, there_mb: f.there}); } }
    n = placeOf(n, part); { const f = path.join(SITE, '.tests.json'), t = rj(f) || {}, on = u.searchParams.get('test') === '1'; if (on !== !!t[n]) { if (on) t[n] = true; else delete t[n]; try { writeFileSync(f, JSON.stringify(t)); } catch (e) { log('the test mark:', e.message); } } }
    renameSync(part, path.join(DIR, 'incoming', n)); log('received', n, got, 'bytes');
    if (drive() !== 'console') return send(res, 200, {state: 'queued'});
    const on = await playingNow(); if (on) return send(res, 200, {state: 'queued', playing: on});
    // (24 Dec 2026: a game that was on the console before is put on under its own name, not my-...: the tile this file made is the one that says so)
    const done = await place(), id = readdirSync(SITE).find(d => !/^[._]/.test(d) && rj(path.join(SITE, d, '.from-my-drive.json'))?.from === n) || slug(n);
    const installed = done && !existsSync(path.join(DIR, 'incoming', n)) && existsSync(path.join(SITE, id, 'ultra-game.json'));
    return send(res, 200, installed ? {state: 'installed', id} : {state: 'queued'});
  }
  // MEDIA (18 Dec): a movie, song or photo from the desktop app straight into the drive's Movies/Music/Photos (the library service
  // indexes it within 5 s); DELETE moves it to /games/.trash/<token>/ with .orig.json, the same as the console's Remove
  if ((M === 'PUT' || M === 'DELETE') && P.startsWith('/v1/media/')) {
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    let kind = '', n = ''; try { [kind, n] = P.slice('/v1/media/'.length).split('/').map(decodeURIComponent); } catch {}
    const dirOf = MEDIA_KINDS[kind], rest = P.slice('/v1/media/'.length).split('/').length;
    if (!dirOf || rest !== 2 || !MNAME.test(n || '') || n.includes('..') || !MEXT[kind].test(n)) { req.resume(); return send(res, 400, {error: 'bad name'}); }
    if (drive() !== 'console') { req.resume(); return send(res, 409, {error: 'the drive is with the computer'}); }
    const dir = path.join(DRIVE, dirOf), dest = path.join(dir, n);
    if (path.dirname(path.resolve(dest)) !== path.resolve(dir)) { req.resume(); return send(res, 400, {error: 'bad name'}); }
    if (M === 'DELETE') { req.resume(); const why = check(req, EMPTY); if (why) return send(res, 401, {error: why});
      let st; try { st = statSync(dest); } catch {} if (!st || !st.isFile()) return send(res, 404, {error: 'no such file'});
      const token = crypto.randomBytes(8).toString('hex'), td = path.join(DRIVE, '.trash', token); mkdirSync(td, {recursive: true});
      renameSync(dest, path.join(td, n)); wj(path.join(td, '.orig.json'), {files: [[n, dest]], size: st.size, at: Date.now()});
      log('media to .trash', kind, n, st.size, 'bytes'); return send(res, 200, {ok: true, freed: st.size, token}); }
    const len = +req.headers['content-length']; if (!Number.isFinite(len) || len <= 0) { req.resume(); return send(res, 411, {error: 'length required'}); }
    const W = wholeOf(req, u); if (W === false) { req.resume(); return send(res, 400, {error: 'bad request'}); }
    if ((W ? W.size : len) > MEDIA_MAX) { req.resume(); return send(res, 413, {error: 'too big'}); }
    try { const s = statfsSync(DRIVE); if (s.bavail * s.bsize < len + 64e6) { req.resume(); return send(res, 507, {error: 'no space'}); } } catch {}
    mkdirSync(dir, {recursive: true});
    if (W) { const k = await takeWhole(req, W, dir, 0o644); if (!k.part) return send(res, k.code, k.body); renameSync(k.part, dest); log('media received', kind, n, W.size, 'bytes'); return send(res, 200, {ok: true, kind, name: n, size: W.size, sha256: W.sha}); }
    const part = path.join(dir, '.' + crypto.randomBytes(6).toString('hex') + '.part'), h = crypto.createHash('sha256'), w = createWriteStream(part, {mode: 0o644});
    let got = 0; req.on('data', c => { got += c.length; h.update(c); if (got > len) req.destroy(); }); req.pipe(w);
    await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
    const sum = h.digest('hex'), why = got !== len ? 'bad request' : check(req, sum);
    if (why) { try { unlinkSync(part); } catch {} return send(res, why === 'bad request' ? 400 : 401, {error: why}); }
    renameSync(part, dest); log('media received', kind, n, got, 'bytes'); return send(res, 200, {ok: true, kind, name: n, size: got, sha256: sum});
  }
  if (M === 'POST' && P === '/v1/update') { if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); } return OTA().post(req, res); }   // (0.3.7: ota-link.mjs)
  if (M === 'PUT' && P.startsWith('/v1/update/')) { if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); } return OTA().put(req, res, P.slice('/v1/update/'.length)); }
  if (M === 'POST' && P === '/v1/time') {   // (0.3.7) the time from the trusted desktop app: {"utc_time": ..., "timezone": "Australia/Sydney"}
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    let raw = Buffer.alloc(0); try { raw = await new Promise((ok, no) => { const c = []; let n = 0;
      req.on('data', d => { n += d.length; if (n > 512) { no(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); }); }
    catch { return send(res, 413, {error: 'too big'}); }
    const why = check(req, crypto.createHash('sha256').update(raw).digest('hex')); if (why) return send(res, 401, {error: why});
    let j = {}; try { j = JSON.parse(raw.toString() || '{}'); } catch {}
    // (29 Dec 2026) a time zone somebody chose on the console itself is theirs: a computer sets the time, never that zone. The runtime's ultra_zone.mjs writes the mark, 'hand <zone>'; it counts while that zone is the one in use
    const own = () => { const rd = f => { try { return readFileSync((E.R36_ROOT || '') + f, 'utf8').trim(); } catch { return ''; } }, m = /^hand (\S+)$/.exec(rd('/var/lib/r36/zone-by')); return !!m && m[1] === rd('/etc/timezone'); };
    const mine = j.timezone && own(); if (mine && (j.utc_time == null || j.utc_time === '')) return send(res, 200, {ok: true, said: 'the time zone was chosen on the console'});
    const args = []; if (j.timezone && !mine) args.push('--timezone', String(j.timezone)); if (j.utc_time != null && j.utc_time !== '') args.push('--utc_time', String(j.utc_time));
    if (!args.length) return send(res, 400, {error: 'utc_time or timezone'});
    const out = await new Promise(r => execFile(E.R36_PYTHON || 'python3', [path.join(E.R36_LIB || import.meta.dirname, 'timeset.py'), ...args], {timeout: 30e3}, (e, o) => r({ok: !e, line: String(o || '').trim()})));
    log('time from a paired computer:', out.line); return send(res, out.ok ? 200 : 400, {ok: out.ok, said: out.line});
  }
  if (M === 'POST' && P === '/v1/power') {   // restart or switch off, paired computers only (timing runs, the desktop app)
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    let raw = Buffer.alloc(0); try { raw = await new Promise((ok, no) => { const c = []; let n = 0;
      req.on('data', d => { n += d.length; if (n > 256) { no(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); }); }
    catch { return send(res, 413, {error: 'too big'}); }
    const why = check(req, crypto.createHash('sha256').update(raw).digest('hex')); if (why) return send(res, 401, {error: why});
    let a = ''; try { a = String(JSON.parse(raw.toString() || '{}').action || ''); } catch {}
    if (a !== 'restart' && a !== 'off') return send(res, 400, {error: 'action is restart or off'});
    if (Date.now() - lastPower < POWER_GAP) return send(res, 429, {error: 'wait'});
    lastPower = Date.now(); log('power', a, 'asked by a paired computer');
    // (the screen shows it: the menu's stop runs power-dark.py, the off picture then a fade; the menu may also read power.json)
    try { wj(path.join(RUN, 'power.json'), {action: a, at: Date.now()}); } catch {}
    send(res, 202, {ok: true, action: a, in_ms: 1500});
    setTimeout(() => execFile(E.R36_SYSTEMCTL || 'systemctl', [a === 'off' ? 'poweroff' : 'reboot'], () => {}), 1500);
    return;
  }
  if (M === 'POST' && P === '/v1/play') {   // (18 Dec) Play on R36: the game starts as if picked on Home
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    const j = await signedBody(req, res); if (!j) return;
    const id = String(j.id || ''); if (!GAMEID.test(id) || id.includes('..') || !games().some(g => g.id === id)) return send(res, 404, {error: 'no such game'});
    if (Date.now() - lastPlay < 3000) return send(res, 429, {error: 'wait'});
    const run = await askLauncher('/running'); if (!run) return send(res, 503, {error: 'the menu is not answering'});
    { const on = await playingNow(); if (on) return send(res, 409, {error: 'busy', playing: on}); }
    if (existsSync(path.join(RUN, 'dev', 'launch.json')) && fresh(SHOT, 3000)) return send(res, 409, {error: 'busy'});
    lastPlay = Date.now(); const r = await askLauncher('/start?game=' + encodeURIComponent(id)); if (!r) return send(res, 503, {error: 'the menu is not answering'});
    if (r.ok === false) { log('not played:', id, r.why || ''); return send(res, 403, {error: 'not_started', message: 'The game did not start.'}); }
    log('play', id, 'asked by a paired computer'); return send(res, 200, {ok: true, id}); }
  if (M === 'POST' && (P === '/v1/name' || P === '/v1/incoming')) {
    if (!isTrusted(req.headers['x-r36-key'])) { req.resume(); return send(res, 401, {error: 'not paired'}); }
    const j = await signedBody(req, res); if (!j) return;
    if (P === '/v1/name') { const name = String(j.name ?? '').replace(/[\x00-\x1f]/g, '').trim();
      if (!name || name.length > 40) return send(res, 400, {error: 'name is 1 to 40 characters'});
      mkdirSync(path.dirname(NAMEF), {recursive: true}); wj(NAMEF, {name, at: Date.now()}); log('renamed', JSON.stringify(name)); mdns?.announce(); return send(res, 200, {ok: true, name}); }
    const total = Math.floor(+j.total), done = Math.floor(+j.done);
    if (!Number.isFinite(total) || !Number.isFinite(done) || total < 0 || done < 0 || total > 10000) return send(res, 400, {error: 'total and done are counts'});
    mkdirSync(path.dirname(INF), {recursive: true}); wj(INF, {total, done: Math.min(done, total), at: Date.now(), from: 'computer'}); return send(res, 200, {ok: true}); }
  // (28 Dec 2026) THE APP SIGNS THE CONSOLE IN. The console begins its own sign-in at the website, as its Account page does, and tells a paired computer the code; the app says yes to it there with the account it is signed in to, and the console's
  // next question brings its own key. The key never comes this way. What the console will not have: another account (it is signed in), somebody who signed out here (unless a person pressed it in the app: asked), a game on the screen. And it always asks on its own screen first (askSign).
  // Kids is not looked at and not touched: it is this console's own switch. The code is signed with the console's key, so nobody on the Wi-Fi can put another one in its place. It is never written to the log
  if (P === '/v1/signin' && (M === 'GET' || M === 'POST')) {
    const j = M === 'POST' ? await signedBody(req, res) : (req.resume(), (w => w ? (send(res, 401, {error: w}), null) : {})(check(req, EMPTY))); if (!j) return;
    const store = async (p, ms) => { try { const r = await fetch(STORE + p, {signal: AbortSignal.timeout(ms)}); return r.ok ? await r.json() : null; } catch { return null; } };
    const me = await store('/store/linked', 3000); if (!me || !me.state) return send(res, 503, {error: 'the store is not answering'}); const {state, mark = ''} = me; if (M === 'GET') return send(res, 200, {state, mark});
    if (state === 'in') return send(res, 409, {error: 'signed in', mark}); if (state !== 'none' && j.asked !== true) return send(res, 409, {error: 'signed out here'});
    if (await playingNow()) return send(res, 409, {error: 'busy'}); if (!CARRY.own() && !CARRY.up()) return send(res, 409, {error: 'no internet'});
    if (notNow && j.asked !== true) return send(res, 409, {error: 'not now'}); const name = String(typeof j.name === 'string' ? j.name : '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40), pc = trusted().find(t => t.pub === req.headers['x-r36-key']);
    const said = await askSign(name && !name.includes('@') ? {account: name} : {app_name: pc ? pc.name : ''}, req); if (said === 'gone') return; if (said === 'no') { notNow = true; return send(res, 409, {error: 'not now'}); } if (said !== 'yes') return send(res, 409, {error: 'busy'});
    const now = await store('/store/linked', 3000); if (!now || now.state === 'in') return send(res, now ? 409 : 503, now ? {error: 'signed in', mark: now.mark || ''} : {error: 'the store is not answering'}); if (req.socket.destroyed) return;   /* (somebody signed in by hand meanwhile; or the app went) */
    const v = await store('/store/signin?start=1', 20e3); if (!v || v.status !== 'pending' || !/^[A-Z]{6}$/.test(String(v.code))) return send(res, 503, {error: v && v.status === 'clock' ? 'clock' : 'no answer from the website'});
    log('a paired computer signs this console in'); return send(res, 200, {code: v.code, proof: b64u(crypto.sign(null, Buffer.from('r36-link-v1 signin\n' + req.headers['x-r36-key'] + '\n' + DEVICE_ID + '\n' + v.code), KEY))}); }
  if (M === 'GET' && (P === '/v1/carry' || P.startsWith('/v1/carry/'))) return CARRY.handle(req, res, u);
  if (P === '/v1/launch' || P === '/v1/stop' || P.startsWith('/v1/dev/')) return DK().handle(req, res, u);   // (0.3.8: devkit-link.mjs, developer mode only)
  req.resume(); const why = check(req, EMPTY); if (why) return send(res, 401, {error: why});
  if (M === 'GET' && P === '/v1/info') return send(res, 200, {name: consoleName(), model: device().name || '', os: (() => { try { return readFileSync(path.join(ETC, 'version'), 'utf8').trim(); } catch { return ''; } })(),
    build: build().build || '', device_id: DEVICE_ID, ...(unit() ? {unit: unit()} : {}), games_free: free(), drive: drive(), transport: via(req), hardware: hardware(), battery: battery(), wifi: wifi(), can: CAN, internet: CARRY.own() || CARRY.up(), own_internet: CARRY.own(), playing: await playingNow(), ...(LIVE ? {ai: 1} : {live_code: false}), space: await space(), ...(FITS ? {memory_mb: FITS.memoryThere()} : {})});
  if (M === 'GET' && P === '/v1/games') return send(res, 200, {games: games(), waiting: wanted()});
  if (M === 'GET' && P === '/v1/media') return send(res, 200, {items: media().map(({dir, ...m}) => m)});
  if (M === 'GET' && P.startsWith('/v1/media/')) { let n; try { n = decodeURIComponent(P.slice('/v1/media/'.length)); } catch { n = ''; }
    const m = MEDIANAME.test(n) && !n.includes('/') ? media().find(x => x.name === n) : null; if (!m) return send(res, 404, {error: 'no such file'});
    res.writeHead(200, {'Content-Type': TYPES[n.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Content-Length': m.bytes, 'Content-Disposition': 'attachment; filename="' + n.replace(/"/g, '') + '"'});
    return createReadStream(path.join(m.dir, n)).pipe(res); }
  if (M === 'DELETE' && P.startsWith('/v1/games/')) { let id; try { id = decodeURIComponent(P.slice('/v1/games/'.length)); } catch { id = ''; }
    if (!GAMEID.test(id) || id.includes('..') || !games().some(g => g.id === id)) return send(res, 404, {error: 'no such game'});
    const r = await removeGame(id); if (r.ok) try { writeFileSync(CHANGED, '1'); } catch {}   /* (24 Dec 2026: the menu reads its list again; a game taken off from a computer stayed there as a tile until the next start) */
    return r.ok ? send(res, 200, {ok: true}) : send(res, r.code, {error: r.error}); }
  if (M === 'GET' && P === '/v1/computers') return send(res, 200, {computers: trusted().map(t => ({pub: t.pub, name: t.name, paired_at: t.at}))});
  if (M === 'DELETE' && P.startsWith('/v1/computers/')) { const k = P.slice('/v1/computers/'.length), before = trusted(), after = before.filter(t => t.pub !== k);
    if (after.length === before.length) return send(res, 404, {error: 'no such computer'});
    wj(TF, after); log('removed a computer', JSON.stringify(before.find(t => t.pub === k).name)); if (k === linkKey) cableSession = false; computers(); linkState(); return send(res, 200, {ok: true}); }
  if (M === 'GET' && P === '/v1/screen') { const k = String(req.headers['x-r36-key']), now = Date.now(), a = (shotAt.get(k) || []).filter(x => now - x < 1000);
    if (a.length >= 2) return send(res, 429, {error: 'wait'}); a.push(now); shotAt.set(k, a);
    try { wj(path.join(SCR, 'want.json'), {at: now}); } catch {}
    // a devkit run's picture first (fresh), then the screen watch's; a first ask waits up to 1.5 s for the watch to start writing
    let f = fresh(SHOT, 2000) ? SHOT : fresh(SCRLIVE, 2000) ? SCRLIVE : null;
    for (let i = 0; !f && i < 15; i++) { await new Promise(r => setTimeout(r, 100)); if (fresh(SCRLIVE, 2000)) f = SCRLIVE; }
    if (!f) return send(res, 404, {error: 'no picture'});   /* (never an old one: it showed the last game long after it had ended, 20 Dec) */
    try { const b = readFileSync(f); res.writeHead(200, {'Content-Type': 'image/jpeg', 'Content-Length': b.length, 'Cache-Control': 'no-store'}); return res.end(b); } catch { return send(res, 404, {error: 'no picture'}); } }
  if (M === 'GET' && P === '/v1/update/status') return OTA().get(res);
  if (M === 'GET' && P === '/v1/logs') {   // the console's own logs for a paired computer: our units' journal and the menu's log files
    const n = Math.min(Math.max(parseInt(u.searchParams.get('n') || '300', 10) || 300, 1), 5000), unit = u.searchParams.get('unit') || '';
    if (unit && !/^r36-[a-z0-9@._-]{1,60}$/.test(unit)) return send(res, 400, {error: 'bad unit'});
    return send(res, 200, await oneLogs(n + ' ' + unit, async () => {
    const journal = await new Promise(r => { const c = execFile(JOURNALCTL, ['-u', unit || 'r36-*', '-n', String(n), '-o', 'short-iso', '--no-pager'], {maxBuffer: 4e6, timeout: 20e3}, (e, out, err) => r(String(out || err || (e && e.message) || ''))); try { os.setPriority(c.pid, 19); } catch {} });   // (last in the queue for a processor: a game goes first)
    const files = {}; for (const f of [...Object.keys(CHECKS), ...LOGFILES]) { try { files[f] = await tail(f); } catch {} }
    return {unit: unit || 'r36-*', n, journal: journal.slice(-2e6), files, about: Object.fromEntries(Object.keys(files).map(f => [f, CHECKS[f] || (/log\.txt$/.test(f) ? 'this start' : /log\.txt\.1$/.test(f) ? 'the start before this one' : '')]))}; }));
  }
  if (M === 'GET' && P === '/v1/saves') { if (drive() === 'computer') return send(res, 409, {error: 'the drive is with the computer'}); savesNow = savesNow || savesList().finally(() => { savesNow = null; }); return send(res, 200, {saves: await savesNow}); }
  if (M === 'GET' && P === '/v1/heat') return send(res, 200, heat());   // (0.3.10) read only, every card
  if (M === 'GET' && P.startsWith('/v1/part/')) { const sha = P.slice('/v1/part/'.length); if (!/^[0-9a-f]{64}$/.test(sha)) return send(res, 400, {error: 'bad request'});
    const k = keptDirs().flatMap(keptIn).find(x => x.sha === sha); return send(res, 200, {have: k ? k.size : 0}); }
  if (M === 'GET' && P === '/v1/report') { const r = rj(path.join(BOOT, 'r36-report.json')); return r ? send(res, 200, r) : send(res, 404, {error: 'no report'}); }
  return send(res, 404, {error: 'not found'});
}

// the cable and the home Wi-Fi: one server per address (the cable address, each Wi-Fi IPv4 address), never 0.0.0.0, so no other
// network (a hotspot's second interface, a USB Ethernet dongle) is ever listened on. Every 2 s the addresses are looked at again:
// a new one (Wi-Fi joined, the cable plugged) gets a server, a gone one has its server closed. The same port on every address.
const handler = (req, res) => { watchBody(req); dk?.asked(req, res); return handle(req, res).catch(e => { log('error', e.message); const ro = e.code === 'EROFS'; try { send(res, ro ? 409 : 500, {error: ro ? 'the games drive needs a repair: turn the console off and on' : 'error'}); } catch {} }); };   // (25 Dec 2026: a drive the kernel has locked was "500 error", and nobody knew why)
const servers = new Map(); let port = PORT, ready = false;
const wifiAddrs = () => WIFI_FILE ? (() => { try { return readFileSync(WIFI_FILE, 'utf8').split(/[\s,]+/).filter(Boolean); } catch { return []; } })()
  : Object.entries(networkInterfaces()).filter(([d]) => WIFI_IF.test(d)).flatMap(([, a]) => (a || []).filter(x => x.family === 'IPv4' && !x.internal).map(x => x.address));
const CABLE77 = /^10\.77\.0\.\d+$/, cable77 = () => E.R36_LINK_CABLE77 ? E.R36_LINK_CABLE77.split(',').filter(Boolean)
  : Object.values(networkInterfaces()).flat().filter(x => x && x.family === 'IPv4' && CABLE77.test(x.address)).map(x => x.address);
const cableAddrs = () => E.R36_LINK_UP === '1' || Object.values(networkInterfaces()).flat().some(x => x && x.address === ADDR) ? [ADDR] : [];
function bind() {
  const want = new Set([...cableAddrs(), ...wifiAddrs(), ...cable77()]);
  for (const [a, s] of servers) if (!want.has(a)) { servers.delete(a); s.close(); s.closeAllConnections?.(); log('stopped on', a); }
  for (const a of want) { if (servers.has(a)) continue; if (!port && servers.size) break;   // (port 0, tests: the first one picks it, the rest share it)
    const s = http.createServer(handler); s.on('upgrade', (q, k, h) => { q.came = Date.now(); CARRY.upgrade(q, k, h); }); s.requestTimeout = 0; /* watchBody has the limits */ s.headersTimeout = 10e3; servers.set(a, s);
    s.on('error', e => { log('not listening on', a, e.code || e.message); servers.delete(a); });
    s.listen(port, a, () => { if (!port) { port = s.address().port; setImmediate(bind); } log('listening on', a + ':' + port, a === ADDR ? '(cable)' : '(wifi)', 'device', DEVICE_ID);
      if (!ready && E.R36_LINK_READY) { ready = true; writeFileSync(E.R36_LINK_READY, String(port)); } }); }
  mdns?.announce();
}
// the home network finds the console by name (mDNS, _r36games._tcp), only on the Wi-Fi addresses: the cable has its own fixed address
const mdns = E.R36_LINK_MDNS === '0' ? null : (await import('./link-mdns.mjs')).advertise({name: consoleName, model: () => device().name || '', id: DEVICE_ID,
  port: () => port, addrs: () => [...wifiAddrs(), ...cable77()].filter(a => servers.has(a)), mport: MDNS_PORT, log});
bind(); setInterval(bind, 2000);
linkState(); computers(); setInterval(() => { linkState(); computers(); }, 2000);
