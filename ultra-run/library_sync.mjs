// Checked-against: ultra_account.mjs (the console's pairing: state/_account.json {base, device, deviceId}; the device token is the
// Bearer), import-games.mjs in the card image (build/r36s-image/overlay/usr/local/lib/r36: it reads the R36GAMES drive, skips names
// starting with a dot, copies each folder with an index.html in as tile "my-<slug>", replaces it in place when its size or time
// changes, takes the tile away when the folder goes), ultra_newgames.mjs (markUpdated: the "Updated" mark), ultra_run_launcher.py and
// the card OS's pack/launcher.mjs, /proc/net/route (online: a default route and the library host answering), the library contract (16 Dec 2026). 16 Dec 2026.
// YOUR LIBRARY ON THIS CONSOLE: games made in your account land in the account's library on r36sgames.com; a console signed in to
// that account pulls new and updated ones over Wi-Fi by itself, in the background, never while a game is playing.
//   GET  <base>/api/account/library (Bearer device token) -> {games: [{id, title, version, ..., r36Ready, r36Reason, ready: {version, file, sha256, size, manifest, sig} | null}]}
//   each game: sig is base64 ed25519 over the exact UTF-8 bytes of manifest, checked as every other way in checks it (ultra_update.mjs
//   checkSiteSigned: the website's key stands in the code). Until 29 Dec 2026 this program alone read that key from a file of its own, which no
//   card ever had: every round broke at the first own game, in silence, and began again 20 seconds later. Only then is manifest read, and only its
//   fields are trusted: id, version, url, sha256, bytes, name. The zip's URL is public; its trust is the signed sha256.
//   One entry per game; only its `ready` version (newest that passed the full R36 check, own manifest and sig) is installed;
//   installed is told ready.version (an unready one gets 409).
//   download to <drive>/.staging/<id> (a dot folder: never a tile), check bytes and sha256, unpack, then one rename into <drive>/<id>
//   (the same id is replaced in place), then the importer makes or refreshes the tile, then POST /api/account/installed
// A game the account no longer has is never deleted here: Settings > Account asks the player first (remove ID).
// IT BRINGS NOTHING NEW (29 Dec 2026). A game the person added to their R36 comes by the one road every added game takes (ultra_mygames.mjs, installMine), into the same folder on every console, so it keeps one save on all of them; this program's
// folders are named otherwise and would have made two of both. It looks after what it brought itself: new versions, and what the account no longer has. A console with nothing of its own does not ask the website at all.
// NO ROOM: the round stops there, the tile says how much is missing, nothing is taken off to make room. What an update of the system needs stays free (ultra_room.mjs KEEP, the one rule for every way in).
// WHAT WENT WRONG IS SAID: each line goes into the menu's log (log.txt, the one the link shows), and the same thing is tried again after 12 s, 30 s, 2 and 10 minutes, then once at a moment, ten minutes apart at the least.
//   node library_sync.mjs once | daemon | status | remove ID
import {setTimeout} from './ultra_realtime.mjs';
import {mayTell} from './settings/profiles.mjs';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, statSync, readdirSync, rmSync, appendFileSync, createWriteStream, createReadStream, openSync, closeSync, unlinkSync, realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {roomFor, freeRoom} from './ultra_room.mjs'; import {isOff} from './ultra_takeoff.mjs'; import {refuse} from './ultra_account.mjs'; import {checkSiteSigned} from './ultra_update.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENV = process.env;
export const STATE = ENV.ULTRA_LIBSYNC_STATE || path.join(HERE, 'state', '_library_sync.json');
const ACCOUNT = ENV.ULTRA_ACCOUNT_FILE || path.join(HERE, 'state', '_account.json');
export const DRIVE = ENV.ULTRA_LIBSYNC_DRIVE || (existsSync('/games') ? '/games' : path.join(HERE, 'state', 'library-games'));
const IMPORTER = ENV.ULTRA_LIBSYNC_IMPORTER || '/usr/local/lib/r36/import-games.mjs';
const SITE = ENV.ULTRA_LIBSYNC_SITE || ENV.R36_SITE || (existsSync('/opt/r36/games') ? '/opt/r36/games' : '/opt/games');
const NG = ENV.ULTRA_LIBSYNC_NEWGAMES || path.dirname(STATE);   // (the folder holding _newgames.json)
const LAUNCHER = 'http://127.0.0.1:' + (ENV.ULTRA_RUN_PORT || 8082);
const MARK = '.library.json', MARGIN = +(ENV.ULTRA_LIBSYNC_MARGIN || 300e6), MAXB = 600e6;
const NOT_PLAYING = new Set(['', '_home', 'home', 'store', 'ultra-settings', 'settings']);

const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { mkdirSync(path.dirname(f), {recursive: true}); writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); renameSync(f + '.tmp', f); };
const okId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(id) && !id.includes('..');
// the tile the importer makes for <drive>/<id> (its slug rule, import-games.mjs)
export const tileId = id => 'my-' + (id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
// (never a token. alone: this program runs by itself, and what it prints goes nowhere: then the line goes into the menu's log, which the launcher keeps open to add to)
let alone = false; const LOGF = ENV.ULTRA_LIBSYNC_LOG || path.join(HERE, 'log.txt'), log = (...a) => { console.log('[library]', ...a); if (alone && existsSync(LOGF)) try { appendFileSync(LOGF, '[library] ' + a.join(' ').replace(/\s+/g, ' ').slice(0, 400) + '\n'); } catch {} };
export const aloneNow = () => { alone = true; };

export function status() { return rj(STATE, {games: {}}) || {games: {}}; }
function setStatus(f) { const s = status(); s.games = s.games || {}; f(s); wj(STATE, s); return s; }
const setGame = (id, v) => setStatus(s => { if (v === null) delete s.games[id]; else s.games[id] = Object.assign(s.games[id] || {}, v, {at: Date.now()}); });

// ---- plain words for what went wrong (shown in Settings > Account) ----
const WORDS = {offline: 'No internet. It tries again when Wi-Fi is back.', signin: 'This console is not signed in to an account.', auth: 'The account did not accept this console. Sign in again.',
  server: 'r36sgames.com is not answering. It tries again soon.', space: 'Not enough free space for this game.', bad: 'The download was damaged. It tries again.',
  sig: 'This game did not come from your library. It was not installed.', zip: 'This game could not be unpacked.', big: 'This game is too big (over 600 MB).', playing: 'Waiting until you stop playing.'};
class Plain extends Error { constructor(k, detail = '') { super(WORDS[k] || k); this.kind = k; this.detail = detail; } }

/** -> the manifest's trusted fields, or null when it is not signed by the website's key (the console's one check for it) */
export function verified(g, check = checkSiteSigned) {
  if (!g || typeof g.manifest !== 'string' || typeof g.sig !== 'string') return null;
  if (check(g.manifest, g.sig)) return null; let m; try { m = JSON.parse(g.manifest); } catch { return null; }
  const out = {id: m.id, version: String(m.version ?? ''), url: m.url, sha256: String(m.sha256 || '').toLowerCase(), bytes: +m.bytes, name: String(m.name || m.id || '').slice(0, 40)};
  if (!okId(out.id) || !/^https?:\/\//.test(out.url || '') || !/^[0-9a-f]{64}$/.test(out.sha256) || !(out.bytes > 0)) return null;
  return out; }

// ---- is a game playing? An ultra-run program whose game is not the menu, Settings or the Store, read from /proc: the launchers'
// /running differ (the card OS's pack/launcher.mjs says running while the menu itself runs). Off Linux: never playing.
export async function playingNow() {
  if (ENV.ULTRA_LIBSYNC_PLAYING_FILE) return existsSync(ENV.ULTRA_LIBSYNC_PLAYING_FILE);
  let pids = []; try { pids = readdirSync('/proc').filter(n => /^\d+$/.test(n)); } catch { return false; }
  for (const p of pids) { let a; try { a = readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0'); } catch { continue; }
    const i = a.findIndex(x => /(^|\/)ultra-run\.mjs$/.test(x)); if (i < 0) continue;
    const g = a.slice(i + 1).find(x => x && !x.startsWith('-')) || ''; if (!NOT_PLAYING.has(g)) return true; }
  return false; }
// ONLINE means a real way out, not an address: the USB gadget link and the console-to-console play link always have an IPv4
// address and no internet. So: a default route in /proc/net/route (any interface: Wi-Fi, or the USB link when a PC shares its
// internet), then the library's own host answers (any HTTP answer counts) within 4 s. Off Linux the route check is skipped.
export function defaultRoute(file = ENV.ULTRA_LIBSYNC_ROUTES || '/proc/net/route') {
  let t; try { t = readFileSync(file, 'utf8'); } catch { return null; }   // (no such file: not Linux, unknown)
  return t.split('\n').slice(1).some(l => { const f = l.trim().split(/\s+/); return f.length > 7 && f[0] !== 'lo' && f[1] === '00000000' && f[7] === '00000000' && (parseInt(f[3], 16) & 1); }); }
export async function wifiUp() {
  if (ENV.ULTRA_NOWIFI === '1') return false; if (ENV.ULTRA_LIBSYNC_WIFI) return ENV.ULTRA_LIBSYNC_WIFI !== '0';
  if (defaultRoute() === false) return false;
  const a = account(); if (!a) return false;
  try { await fetch(a.base + '/', {method: 'HEAD', signal: AbortSignal.timeout(4000)}); return true; } catch { return false; } }

// AN UNCHANGED LIBRARY COSTS NOTHING (29 Dec 2026): the website's mark (ETag) lies in one file with the list it came with and whose it is; it is sent back, and 304 means that list is right. Lost, another account or a website without marks: the whole list, as before
const ANSWER = path.join(path.dirname(STATE), '_library_answer.json'), whose = a => createHash('sha256').update(a.base + ' ' + a.device).digest('hex').slice(0, 16);
async function libraryOf(acct) { const k = rj(ANSWER, null), was = k && k.who === whose(acct) && k.tag && k.lib && Array.isArray(k.lib.games) ? k : null; let tag = '';
  const lib = await api(acct, 'GET', '/api/account/library', undefined, {tag: was && was.tag, same: () => was.lib, mark: t => { tag = t || ''; }}); if (was && lib === was.lib) return lib;
  try { if (tag && lib && Array.isArray(lib.games)) wj(ANSWER, {who: whose(acct), tag, lib}); else unlinkSync(ANSWER); } catch {} return lib; }
async function api(acct, method, p, body, list = null) {
  let r; try { r = await fetch(acct.base + p, {method, headers: {'content-type': 'application/json', authorization: 'Bearer ' + acct.device, ...(list && list.tag ? {'if-none-match': list.tag} : {})}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)}); }   // i18n-ok
  catch (e) { throw new Plain('offline', (e.cause && e.cause.code) || e.name); }
  if (list && list.tag && r.status === 304) return list.same(); if (list && r.ok) list.mark(r.headers.get('etag'));
  if (r.status === 401) refuse(acct.device); if (r.status === 401 || r.status === 403) throw new Plain('auth', 'http ' + r.status); if (!r.ok) throw new Plain('server', 'http ' + r.status);
  try { return await r.json(); } catch { throw new Plain('server', 'not json'); } }
// (one sign-in, ultra_account.mjs siteAuth's rule: the website's pairing when there is one, else the older one)
const account = () => { const a = rj(ACCOUNT, {}) || {}, s = a.site; if (s && s.off) return null; return s && s.base && s.token ? {...a, base: s.base, device: s.token, name: s.account || a.name || '', deviceId: s.deviceId || a.deviceId || ''} : a.base && a.device ? a : null; };
export const signedIn = () => { const a = account(); return a ? {base: a.base, name: a.name || '', deviceId: a.deviceId || ''} : null; };

// ---- the account's other calls (the device token is the Bearer), for the menu's later friends and saves lanes ----
export function accountApi() {
  const a = () => { const x = account(); if (!x) throw new Plain('signin'); return x; };
  const A = (m, p, b) => api(a(), m, '/api/account/' + p, b);
  return {library: () => A('GET', 'library'), installed: (id, version) => A('POST', 'installed', {id, version, target: 'console'}),
    stats: () => A('GET', 'stats.json'), playing: game => A('POST', 'playing.json', {game: game || null}),
    code: (fresh = false) => fresh ? A('POST', 'code.json', {new: true}) : A('GET', 'code.json'), befriend: code => A('POST', 'befriend.json', {code}),
    presence: share => share === undefined ? A('GET', 'presence.json') : A('POST', 'presence.json', {share: !!share}),
    rooms: () => A('GET', 'rooms.json'), clearRoom: id => A('POST', 'rooms.json', {id}),
    saveGet: game => A('GET', 'save.json' + (game ? '?game=' + encodeURIComponent(game) : '')), savePut: body => A('POST', 'save.json', body)}; }

/** a game starts (its id), or the menu is back (null): the account hears it for the friends' list. A game's name only while Kids is off and play reports are on: the rule of cloudApi.playing, for this road too (25 Dec 2026: it asked neither) */
export async function tellPlaying(st, game) { if (game && !(mayTell(st) && (rj(path.join(st, 'privacy.json'), {}) || {}).reports !== false)) return false; await accountApi().playing(game); return true; }

// ---- one download: resumable, paused while a game plays, checked against the signed bytes and sha256 ----
async function download(m, file, {isPlaying = playingNow} = {}) {
  let have = existsSync(file) ? statSync(file).size : 0; if (have > m.bytes) { unlinkSync(file); have = 0; }
  if (have < m.bytes) {
    let r; try { r = await fetch(m.url, {headers: have ? {range: 'bytes=' + have + '-'} : {}, signal: AbortSignal.timeout(30 * 6e4)}); } catch (e) { throw new Plain('offline', (e.cause && e.cause.code) || e.name); }
    if (!r.ok) throw new Plain('server', 'download http ' + r.status);
    if (have && r.status !== 206) have = 0;   // (no ranges here: start again)
    const out = createWriteStream(file, {flags: have ? 'a' : 'w'}); let got = have, last = 0, paused = false, err = null;
    try { for await (const c of r.body) { got += c.length; if (got > m.bytes) { err = new Plain('bad', 'longer than signed'); break; }
        if (!out.write(c)) await new Promise(q => out.once('drain', q));
        if (Date.now() - last > 1000) { last = Date.now(); setGame(m.id, {phase: 'downloading', pct: Math.floor(100 * got / m.bytes), got, size: m.bytes}); if (await isPlaying()) { paused = true; break; } } } }
    catch (e) { err = new Plain('offline', e.name); }
    finally { await new Promise(q => out.end(q)); }
    if (err) { if (err.kind === 'bad') unlinkSync(file); throw err; }
    if (paused) throw new Plain('playing'); }
  if (statSync(file).size !== m.bytes) { unlinkSync(file); throw new Plain('bad', 'size'); }
  const h = createHash('sha256'); for await (const c of createReadStream(file)) h.update(c);
  if (h.digest('hex') !== m.sha256) { unlinkSync(file); throw new Plain('bad', 'sha256'); } }

// the folder that holds the game (index.html, at most two folders down): the importer's rule
const homeOf = (d, deep = 0) => { if (existsSync(path.join(d, 'index.html'))) return d; if (deep > 1) return null;
  for (const n of readdirSync(d)) if (!n.startsWith('.') && statSync(path.join(d, n)).isDirectory()) { const h = homeOf(path.join(d, n), deep + 1); if (h) return h; } return null; };
// (this program clears only its own folders inside <drive>/.staging)
const clearOwn = p => { if (!path.resolve(p).startsWith(path.resolve(DRIVE, '.staging') + path.sep)) throw new Error('refusing to clear outside staging'); rmSync(p, {recursive: true, force: true}); };

/** the games drive is with a computer, or not there: nothing on it can be seen, and what is written lands in the folder underneath */
export function driveAway(flag = ENV.ULTRA_LIBSYNC_AWAY || '/run/r36-usb-drive', mounts = ENV.ULTRA_LIBSYNC_MOUNTS || '/proc/mounts') { if (existsSync(flag)) return true; if (DRIVE !== '/games' || !existsSync('/etc/r36/version')) return false; try { return !/^\S+ \/games /m.test(readFileSync(mounts, 'utf8')); } catch { return true; } }
export function installedHere() { const out = {}; let names = []; try { names = readdirSync(DRIVE); } catch { return out; }
  for (const n of names) { if (n.startsWith('.')) continue; const m = rj(path.join(DRIVE, n, MARK)); if (m && m.id === n) out[n] = m; } return out; }

function importTiles() {
  if (!existsSync(IMPORTER)) { log('no importer here: the games are on the drive, their tiles come at the next start'); return; }
  try { const o = execFileSync(process.execPath, [IMPORTER], {env: Object.assign({}, ENV, {R36_DRIVE: DRIVE, R36_SITE: SITE}), timeout: 300000}).toString(); log('tiles:', o.trim().split('\n').pop());
    try { writeFileSync(ENV.ULTRA_LIBSYNC_CHANGED || '/run/r36-games-changed', '1'); } catch {} }   // (the menu reads its list again)
  catch (e) { log('importer failed:', String(e.message).split('\n')[0]); } }

async function installOne(m, opt) {
  const free = freeRoom(DRIVE) ?? Infinity;
  if (m.bytes > MAXB) throw new Plain('big'); if (free < m.bytes * 3 + MARGIN) { const e = new Plain('space', Math.round(free / 1e6) + ' MB free'); e.need = Math.ceil(m.bytes * 3 + MARGIN - free); e.where = 'drive'; throw e; }
  // (19 Dec: the game is played from the system drive, so there must be room for it there too, less what its old copy gives back: import-games.mjs asks the same)
  const sized = p => { let n = 0; try { for (const e of readdirSync(p, {withFileTypes: true})) { const f = path.join(p, e.name); n += e.isDirectory() ? sized(f) : statSync(f).size; } } catch {} return n; };
  const room = bytes => { const was = sized(path.join(SITE, tileId(m.id))), r = roomFor(SITE, bytes - was, {temp: bytes}); if (!r.ok) { const e = new Plain('space', Math.round(r.free / 1e6) + ' MB free'); e.need = r.need; throw e; } }; room(m.bytes);
  const stg = path.join(DRIVE, '.staging', m.id), zip = path.join(DRIVE, '.staging', m.id + '.zip'); mkdirSync(path.dirname(zip), {recursive: true});
  setGame(m.id, {phase: 'downloading', pct: 0, name: m.name, version: m.version, tile: tileId(m.id), error: null});
  await download(m, zip, opt);
  clearOwn(stg); const raw = path.join(stg, 'raw'); mkdirSync(raw, {recursive: true});
  try { const l = /(\d+) bytes uncompressed/.exec(execFileSync('unzip', ['-Zt', zip]).toString()); if (l && +l[1] > MAXB) throw new Plain('big'); if (l) room(+l[1]);
    execFileSync('unzip', ['-qq', '-o', zip, '-d', raw], {stdio: 'ignore'}); } catch (e) { clearOwn(stg); try { unlinkSync(zip); } catch {} if (e instanceof Plain) throw e; throw new Plain('zip'); }
  const h = homeOf(raw); if (!h) { clearOwn(stg); try { unlinkSync(zip); } catch {} throw new Plain('zip', 'no index.html'); }
  const cf = path.join(h, 'ultra-game.json'), c = rj(cf); if (c && !c.name) { c.name = m.name; writeFileSync(cf, JSON.stringify(c, null, 1)); }
  writeFileSync(path.join(h, MARK), JSON.stringify({id: m.id, version: m.version, sha256: m.sha256, name: m.name, at: Date.now()}));
  // the switch: the old copy goes aside, the new one takes the same name, the old one is cleared (one rename each)
  const live = path.join(DRIVE, m.id), old = path.join(DRIVE, '.staging', m.id + '.old'), had = existsSync(live);
  clearOwn(old); if (had) renameSync(live, old); renameSync(h, live); clearOwn(old); clearOwn(stg); try { unlinkSync(zip); } catch {}
  return had; }

let running = false;
/** one pass: list, verify, fetch what changed, make the tiles, tell the account. -> {checked, installed, updated, waiting, removedOnAccount, error} */
export async function syncOnce(opt = {}) {
  if (running) return {busy: true}; running = true; const lock = path.join(path.dirname(STATE), '_library_sync.lock');
  try { mkdirSync(path.dirname(lock), {recursive: true}); try { const fd = openSync(lock, 'wx'); writeFileSync(fd, String(process.pid)); closeSync(fd); }
    catch { const pid = +(readFileSync(lock, 'utf8') || 0); if (pid && pid !== process.pid && alive(pid)) return {busy: true};   /* (a round that is really on. The lock of one cut off by the power button stays on the card, and its number is another program's after the next start: no game came any more, 26 Dec 2026) */
      writeFileSync(lock, String(process.pid)); }
    return await pass(opt); }
  finally { running = false; try { if (+readFileSync(lock, 'utf8') === process.pid) unlinkSync(lock); } catch {} } }

// on an R36 Games OS card: is this game the Store client's? (installed by it, or on its list to come)
const byStore = id => { const inst = rj(ENV.ULTRA_LIBSYNC_INSTALLED || '/opt/r36-store/installed.json', null), q = rj(path.join(path.dirname(STATE), '_queue.json'), null);
  return !!((inst && inst[id]) || (q && q.games && q.games[id] && q.games[id].op !== 'remove')); };
const HOPELESS = ['zip', 'big'];   // (the same file would fail the same way: not fetched again until there is another one)
async function pass(opt) {
  const res = {checked: 0, installed: [], updated: [], waiting: [], removedOnAccount: [], failed: [], error: null, kind: null}, isPlaying = opt.isPlaying || playingNow;
  const fail = e => { res.error = e.message; res.kind = e.kind || 'server'; setStatus(s => { s.last = Date.now(); s.ok = false; s.error = e.message; s.errorKind = e.kind || 'server'; }); log('stopped:', e.kind || '', e.detail || e.message); return res; };
  const acct = account(); if (!acct) return fail(new Plain('signin'));
  if (await isPlaying()) { res.waiting.push('*'); return fail(new Plain('playing')); }
  if (driveAway()) { res.waiting.push('*'); return res; }   // (25 Dec 2026: every game looked gone and would have been brought again)
  const here = installedHere(); for (const [id, g] of Object.entries(status().games || {})) if (!here[id] && g.phase !== 'removed') setGame(id, null);   // (a tile that waited for something that does not come this way)
  if (!Object.keys(here).length) { setStatus(s => { s.last = Date.now(); s.ok = true; s.error = s.errorKind = null; s.count = 0; }); return res; }
  let lib; try { lib = await libraryOf(acct); /* '/api/account/library' */ } catch (e) { return fail(e); }
  if (!lib || !Array.isArray(lib.games)) return fail(new Plain('server', 'no games list'));
  const seen = new Set(), pick = new Map(); let stop = null;
  // ONE entry per game (site PR 34): the top level is the newest version; `ready` is the newest that passed the full R36 check
  // (null: none yet). Only `ready` is ever installed: its own manifest and sig. A game with no ready version counts as kept (never
  // "removed"), but nothing downloads; r36Reason says why its newest is not ready.
  for (const e of lib.games) {
    if (e && okId(e.id)) seen.add(e.id); const r = e && e.ready; if (!r) continue;
    if (e.source === 'store' || byStore(e.id)) continue;   // (the Store client brings this one: one game, one tile, 19 Dec)
    if (!okId(e.id) || !here[e.id]) continue;   // (not brought by this program: see the head)
    const m = verified(r); if (!m || m.id !== e.id) { log('not installed: the signature does not check for', e.id); continue; }
    pick.set(m.id, {g: Object.assign({}, e, {ready: undefined}), m}); }
  for (const {g, m} of pick.values()) {
    if (!here[m.id] && isOff(path.dirname(STATE), m.id, g.addedAt)) { setGame(m.id, null); continue; }   // (taken off this console, and not added again since)
    res.checked++;
    const have = here[m.id]; if (have && have.sha256 === m.sha256) { const s = status().games[m.id]; if (!s || s.phase !== 'ready') setGame(m.id, {phase: 'ready', name: m.name, version: m.version, tile: tileId(m.id), pct: null, error: null, errorKind: null});
      if (!(g.installedOn && acct.deviceId && String(g.installedOn[acct.deviceId]) === m.version)) api(acct, 'POST', '/api/account/installed', {id: m.id, version: m.version, target: 'console'}).catch(() => {});
      continue; }
    const bad = (status().games[m.id] || {}).bad; if (bad && bad.sha256 === m.sha256 && HOPELESS.includes(bad.kind)) continue;   /* (its tile says why) */
    if (stop || await isPlaying()) { if (!stop || stop.kind === 'playing') res.game = true; res.waiting.push(m.id); setGame(m.id, {phase: 'waiting', name: m.name, version: m.version, tile: tileId(m.id), error: stop ? stop.message : WORDS.playing}); continue; }
    try { const was = await installOne(m, {isPlaying}); importTiles(); (was ? res.updated : res.installed).push(m.id);
      setGame(m.id, {phase: 'ready', pct: null, error: null, errorKind: null, bad: undefined, version: m.version, name: m.name, updatedFrom: was ? (have && have.version) || '' : undefined});
      if (was) try { const ng = await import('./ultra_newgames.mjs'); ng.markUpdated(NG, tileId(m.id), {from: have && have.version, to: m.version, notes: 'Update'}); } catch {}
      log(was ? 'updated' : 'added', m.id, 'version', m.version);
      await api(acct, 'POST', '/api/account/installed', {id: m.id, version: m.version, target: 'console'}).catch(e => log('could not tell the account:', e.message)); }
    catch (e) { const k = e.kind || 'error'; if (k === 'playing') res.game = true; if (k === 'playing' || k === 'space') res.waiting.push(m.id);   /* (no room: the tile says "Needs 61 MB more" and it tries again in 2 minutes) */
      setGame(m.id, {phase: k === 'playing' ? 'waiting' : k === 'space' ? 'full' : 'error', error: e.message, errorKind: k, need: e.need || 0, where: e.where || null, bad: HOPELESS.includes(k) ? {sha256: m.sha256, kind: k} : undefined}); log('not yet', m.id + ':', e.message, e.detail || '');
      if (!(e instanceof Plain)) log('error:', e.stack || e.message);
      if (k === 'offline' || k === 'auth' || k === 'playing' || k === 'space') { stop = e; if (k !== 'playing' && k !== 'space') { res.error = e.message; res.kind = k; } } else if (!HOPELESS.includes(k)) res.failed.push(m.id); } }
  for (const id of Object.keys(here)) if (!seen.has(id)) { res.removedOnAccount.push(id); setGame(id, {phase: 'removed', name: here[id].name, tile: tileId(id)}); }
  const all = Object.values(status().games), anyErr = all.find(x => x && x.phase === 'error'), full = all.find(x => x && x.phase === 'full');
  setStatus(s => { s.last = Date.now(); s.ok = !res.error && !res.waiting.length && !anyErr; s.error = res.error || (full ? full.error : res.waiting.length ? WORDS.playing : anyErr ? anyErr.error : null); s.errorKind = res.error ? (stop && stop.kind) || 'server' : full ? 'space' : res.waiting.length ? 'playing' : anyErr ? anyErr.errorKind : null; s.count = res.checked; });
  return res; }

/** the player said yes on the console: take a game the account removed off this console (its saves stay) */
export function removeConfirmed(id) {
  if (!okId(id)) return false; const s = status().games[id]; if (!s || s.phase !== 'removed') return false;
  const live = path.join(DRIVE, id); if (!rj(path.join(live, MARK))) return false;   // (only a folder this program put there)
  const old = path.join(DRIVE, '.staging', id + '.gone'); mkdirSync(path.dirname(old), {recursive: true}); clearOwn(old); renameSync(live, old); clearOwn(old);
  setGame(id, null); importTiles(); log('removed', id, 'after the player said yes'); return true; }

/** Settings > Account: run a pass now in its own process (the menu never waits on the network) */
export function syncNowDetached() { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'once'], {detached: true, stdio: 'ignore', env: ENV}); c.unref(); }

// ---- the background program: a pass at each moment the sync engine names (state/_moment.json, ultra_sync.mjs), no clock of its own (25 Dec 2026). What waited for a game to end goes on once it has ended ----
// The home menu starts it (ensureDaemon) on every launcher; it runs on, detached, while games play, and pauses itself for them.
const PIDF = path.join(path.dirname(STATE), '_library_sync.pid');
const alive = pid => { try { process.kill(pid, 0); const c = readFileSync('/proc/' + pid + '/cmdline', 'utf8'); return c.includes('library_sync.mjs'); } catch (e) { return e.code === 'EPERM'; } };
export function ensureDaemon() { if (ENV.ULTRA_NOWIFI === '1' || !account()) return false; const pid = +(rj(PIDF, {}) || {}).pid || 0; if (pid && alive(pid)) return false;
  const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'daemon'], {detached: true, stdio: 'ignore', env: ENV}); c.unref(); return true; }
/** WHEN A ROUND THAT FAILED IS MADE AGAIN: the pauses of the account's list (ultra_mygames.mjs), then at a moment only, and never sooner than the last pause. In here, so a test needs no clock */
export const AGAIN = (ENV.ULTRA_SEND_PAUSES || '12,30,120,600').split(',').map(s => +s * 1e3);
export function due({fails, at, moment, done, now}) { return !fails ? moment !== done : now - at >= AGAIN[Math.min(fails, AGAIN.length) - 1] && (fails <= AGAIN.length || moment !== done); }
const madeIt = r => !r || r.busy || r.game || r.kind === 'playing' || r.kind === 'signin' || (!r.error && !(r.failed || []).length);   // (a game in its way, somebody else's round, nobody signed in: nothing failed)
export async function daemon({tick = +(ENV.ULTRA_LIBSYNC_TICK || 10000)} = {}) {
  const MOM = path.join(path.dirname(STATE), '_moment.json'), moment = () => { const m = rj(MOM, null); return m ? m.at + ' ' + m.n : ''; }; let done = null, again = false, fails = 0, at = 0; wj(PIDF, {pid: process.pid, at: Date.now()}); aloneNow();
  for (;;) { try {
    if (!account()) { log('this console signed out: the library stops'); try { unlinkSync(PIDF); } catch {} process.exit(0); }
    const m = moment(); if ((again || due({fails, at, moment: m, done, now: Date.now()})) && !existsSync(ENV.ULTRA_DARK_FLAG || '/run/ultra-screen-off') && !existsSync(ENV.R36_GAME_FLAG || '/run/r36-game') && !(again && await playingNow()) && await wifiUp()) { again = false; at = Date.now(); done = m;
      let r = null, e = null; try { r = await syncOnce(); } catch (x) { e = x; }
      if (e || !madeIt(r)) { fails++; log('the round failed (' + fails + '):', e ? e.stack || e.message : r.error || r.failed.join(', '), fails <= AGAIN.length ? '| again in ' + AGAIN[fails - 1] / 1e3 + ' s' : '| again at the next moment'); }
      else { if (fails) log('the round went well after', fails, 'that failed'); fails = 0; if (r.busy || r.game || r.kind === 'playing') again = true; } } } catch (e) { log('pass failed:', e.stack || e.message); }   /* (a game was in its way: once it has ended. No room: the next moment) */
    await new Promise(q => setTimeout(q, tick)); } }

const startedHere = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && startedHere()) {
  const [cmd, x] = process.argv.slice(2);
  if (cmd === 'once') { aloneNow(); const r = await syncOnce(); console.log(JSON.stringify(r)); process.exit(r.error ? 1 : 0); }
  else if (cmd === 'daemon') await daemon();
  else if (cmd === 'status') console.log(JSON.stringify(status(), null, 1));
  else if (cmd === 'remove') { const ok = removeConfirmed(x); console.log(ok ? 'removed' : 'not removed'); process.exit(ok ? 0 : 1); }
  else { console.log('usage: library_sync.mjs once | daemon | status | remove ID'); process.exit(2); }   // i18n-ok
}
