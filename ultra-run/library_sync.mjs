// Checked-against: ultra_account.mjs (the console's pairing: state/_account.json {base, device, deviceId}; the device token is the
// Bearer), import-games.mjs in the card image (build/r36s-image/overlay/usr/local/lib/r36: it reads the R36GAMES drive, skips names
// starting with a dot, copies each folder with an index.html in as tile "my-<slug>", replaces it in place when its size or time
// changes, takes the tile away when the folder goes), ultra_newgames.mjs (markUpdated: the "Updated" mark), ultra_run_launcher.py and
// the card OS's pack/launcher.mjs, /proc/net/route (online: a default route and the library host answering), the library contract (16 Dec 2026). 16 Dec 2026.
// YOUR LIBRARY ON THIS CONSOLE: games made in your account land in the account's library on r36sgames.com; a console signed in to
// that account pulls new and updated ones over Wi-Fi by itself, in the background, never while a game is playing.
//   GET  <base>/api/account/library (Bearer device token) -> {games: [{id, title, version, ..., r36Ready, r36Reason, ready: {version, file, sha256, size, manifest, sig} | null}]}
//   each game: sig is base64 ed25519 over the exact UTF-8 bytes of manifest, checked with the key pinned in this build
//   (keys/store-key.json, the store's signing key, the same one that signs licences); only then is manifest read, and only its
//   fields are trusted: id, version, url, sha256, bytes, name. The zip's URL is public; its trust is the signed sha256.
//   One entry per game; only its `ready` version (newest that passed the full R36 check, own manifest and sig) is installed;
//   installed is told ready.version (an unready one gets 409).
//   download to <drive>/.staging/<id> (a dot folder: never a tile), check bytes and sha256, unpack, then one rename into <drive>/<id>
//   (the same id is replaced in place), then the importer makes or refreshes the tile, then POST /api/account/installed
// A game the account no longer has is never deleted here: Settings > Account asks the player first (remove ID).
//   node library_sync.mjs once | daemon | status | remove ID
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, statSync, statfsSync, readdirSync, rmSync, createWriteStream, createReadStream, openSync, closeSync, unlinkSync, realpathSync} from 'node:fs';
import {createHash, createPublicKey, verify as edVerify} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {roomFor} from './ultra_room.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENV = process.env;
export const STATE = ENV.ULTRA_LIBSYNC_STATE || path.join(HERE, 'state', '_library_sync.json');
const ACCOUNT = ENV.ULTRA_ACCOUNT_FILE || path.join(HERE, 'state', '_account.json');
const KEYFILE = ENV.ULTRA_LIBSYNC_KEY || path.join(HERE, 'keys', 'store-key.json');
export const DRIVE = ENV.ULTRA_LIBSYNC_DRIVE || (existsSync('/games') ? '/games' : path.join(HERE, 'state', 'library-games'));
const IMPORTER = ENV.ULTRA_LIBSYNC_IMPORTER || '/usr/local/lib/r36/import-games.mjs';
const SITE = ENV.ULTRA_LIBSYNC_SITE || ENV.R36_SITE || (existsSync('/opt/r36/games') ? '/opt/r36/games' : '/opt/games');
const NG = ENV.ULTRA_LIBSYNC_NEWGAMES || path.dirname(STATE);   // (the folder holding _newgames.json)
const LAUNCHER = 'http://127.0.0.1:' + (ENV.ULTRA_RUN_PORT || 8082);
const MARK = '.library.json', MARGIN = +(ENV.ULTRA_LIBSYNC_MARGIN || 300e6), MAXB = 600e6, EVERY = +(ENV.ULTRA_LIBSYNC_MINUTES || 15) * 6e4;
const NOT_PLAYING = new Set(['', '_home', 'home', 'store', 'ultra-settings', 'settings']);

const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { mkdirSync(path.dirname(f), {recursive: true}); writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); renameSync(f + '.tmp', f); };
const okId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(id) && !id.includes('..');
// the tile the importer makes for <drive>/<id> (its slug rule, import-games.mjs)
export const tileId = id => 'my-' + (id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
const log = (...a) => console.log('[library]', ...a);   // (never a token)

export function status() { return rj(STATE, {games: {}}) || {games: {}}; }
function setStatus(f) { const s = status(); s.games = s.games || {}; f(s); wj(STATE, s); return s; }
const setGame = (id, v) => setStatus(s => { if (v === null) delete s.games[id]; else s.games[id] = Object.assign(s.games[id] || {}, v, {at: Date.now()}); });

// ---- plain words for what went wrong (shown in Settings > Account) ----
const WORDS = {offline: 'No internet. It tries again when Wi-Fi is back.', signin: 'This console is not signed in to an account.', auth: 'The account did not accept this console. Sign in again.',
  server: 'r36sgames.com is not answering. It tries again soon.', space: 'Not enough free space for this game.', bad: 'The download was damaged. It tries again.',
  sig: 'This game did not come from your library. It was not installed.', zip: 'This game could not be unpacked.', big: 'This game is too big (over 600 MB).', playing: 'Waiting until you stop playing.'};
class Plain extends Error { constructor(k, detail = '') { super(WORDS[k] || k); this.kind = k; this.detail = detail; } }

// ---- the pinned key: a file in this build, never fetched while running ----
let KEY = null;
export function key() { if (KEY) return KEY; const k = rj(KEYFILE); if (!k || !k.key) throw new Plain('sig', 'no pinned key');
  KEY = createPublicKey({key: Buffer.from(k.key, 'base64'), format: 'der', type: 'spki'}); return KEY; }
/** -> the manifest's trusted fields, or null when the signature does not check */
export function verified(g, k = key()) {
  if (!g || typeof g.manifest !== 'string' || typeof g.sig !== 'string') return null;
  let ok = false; try { ok = edVerify(null, Buffer.from(g.manifest, 'utf8'), k, Buffer.from(g.sig, 'base64')); } catch { ok = false; }
  if (!ok) return null; let m; try { m = JSON.parse(g.manifest); } catch { return null; }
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

async function api(acct, method, p, body) {
  let r; try { r = await fetch(acct.base + p, {method, headers: {'content-type': 'application/json', authorization: 'Bearer ' + acct.device}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)}); }   // i18n-ok
  catch (e) { throw new Plain('offline', (e.cause && e.cause.code) || e.name); }
  if (r.status === 401 || r.status === 403) throw new Plain('auth', 'http ' + r.status); if (!r.ok) throw new Plain('server', 'http ' + r.status);
  try { return await r.json(); } catch { throw new Plain('server', 'not json'); } }
// (one sign-in, ultra_account.mjs siteAuth's rule: the website's pairing when there is one, else the older one)
const account = () => { const a = rj(ACCOUNT, {}) || {}, s = a.site; return s && s.base && s.token ? {...a, base: s.base, device: s.token, name: s.account || a.name || '', deviceId: s.deviceId || a.deviceId || ''} : a.base && a.device ? a : null; };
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
        if (Date.now() - last > 1000) { last = Date.now(); setGame(m.id, {phase: 'downloading', pct: Math.floor(100 * got / m.bytes)}); if (await isPlaying()) { paused = true; break; } } } }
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

export function installedHere() { const out = {}; let names = []; try { names = readdirSync(DRIVE); } catch { return out; }
  for (const n of names) { if (n.startsWith('.')) continue; const m = rj(path.join(DRIVE, n, MARK)); if (m && m.id === n) out[n] = m; } return out; }

function importTiles() {
  if (!existsSync(IMPORTER)) { log('no importer here: the games are on the drive, their tiles come at the next start'); return; }
  try { const o = execFileSync(process.execPath, [IMPORTER], {env: Object.assign({}, ENV, {R36_DRIVE: DRIVE, R36_SITE: SITE}), timeout: 300000}).toString(); log('tiles:', o.trim().split('\n').pop());
    try { writeFileSync(ENV.ULTRA_LIBSYNC_CHANGED || '/run/r36-games-changed', '1'); } catch {} }   // (the menu reads its list again)
  catch (e) { log('importer failed:', String(e.message).split('\n')[0]); } }

async function installOne(m, opt) {
  const free = (() => { try { const f = statfsSync(DRIVE); return f.bavail * f.bsize; } catch { return Infinity; } })();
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
    catch { const pid = +(readFileSync(lock, 'utf8') || 0); let alive = false; try { process.kill(pid, 0); alive = pid !== process.pid; } catch {} if (alive) return {busy: true}; writeFileSync(lock, String(process.pid)); }
    return await pass(opt); }
  finally { running = false; try { if (+readFileSync(lock, 'utf8') === process.pid) unlinkSync(lock); } catch {} } }

// on an R36 Games OS card: is this game the Store client's? (installed by it, or on its list to come)
const byStore = id => { const inst = rj(ENV.ULTRA_LIBSYNC_INSTALLED || '/opt/r36-store/installed.json', null), q = rj(path.join(path.dirname(STATE), '_queue.json'), null);
  return !!((inst && inst[id]) || (q && q.games && q.games[id] && q.games[id].op !== 'remove')); };
async function pass(opt) {
  const res = {checked: 0, installed: [], updated: [], waiting: [], removedOnAccount: [], error: null}, isPlaying = opt.isPlaying || playingNow;
  const fail = e => { res.error = e.message; setStatus(s => { s.last = Date.now(); s.ok = false; s.error = e.message; s.errorKind = e.kind || 'server'; }); log('stopped:', e.kind || '', e.detail || e.message); return res; };
  const acct = account(); if (!acct) return fail(new Plain('signin'));
  if (await isPlaying()) { res.waiting.push('*'); return fail(new Plain('playing')); }
  let lib; try { lib = await api(acct, 'GET', '/api/account/library'); } catch (e) { return fail(e); }
  if (!lib || !Array.isArray(lib.games)) return fail(new Plain('server', 'no games list'));
  const here = installedHere(), seen = new Set(), pick = new Map(); let stop = null;
  // ONE entry per game (site PR 34): the top level is the newest version; `ready` is the newest that passed the full R36 check
  // (null: none yet). Only `ready` is ever installed: its own manifest and sig. A game with no ready version counts as kept (never
  // "removed"), but nothing downloads; r36Reason says why its newest is not ready.
  for (const e of lib.games) {
    if (e && okId(e.id)) seen.add(e.id); const r = e && e.ready; if (!r) continue;
    if (e.source === 'store' || byStore(e.id)) continue;   // (the Store client brings this one: one game, one tile, 19 Dec)
    const m = verified(r); if (!m || m.id !== e.id) { log('not installed: the signature does not check for', okId(e.id) ? e.id : 'a game'); continue; }
    pick.set(m.id, {g: Object.assign({}, e, {ready: undefined}), m}); }
  for (const {g, m} of pick.values()) {
    res.checked++;
    const have = here[m.id]; if (have && have.sha256 === m.sha256) { const s = status().games[m.id]; if (!s || s.phase !== 'ready') setGame(m.id, {phase: 'ready', name: m.name, version: m.version, tile: tileId(m.id), pct: null, error: null, errorKind: null});
      if (!(g.installedOn && acct.deviceId && String(g.installedOn[acct.deviceId]) === m.version)) api(acct, 'POST', '/api/account/installed', {id: m.id, version: m.version, target: 'console'}).catch(() => {});
      continue; }
    if (stop || await isPlaying()) { res.waiting.push(m.id); setGame(m.id, {phase: 'waiting', name: m.name, version: m.version, tile: tileId(m.id), error: stop ? stop.message : WORDS.playing}); continue; }
    try { const was = await installOne(m, {isPlaying}); importTiles(); (was ? res.updated : res.installed).push(m.id);
      setGame(m.id, {phase: 'ready', pct: null, error: null, errorKind: null, version: m.version, name: m.name, updatedFrom: was ? (have && have.version) || '' : undefined});
      if (was) try { const ng = await import('./ultra_newgames.mjs'); ng.markUpdated(NG, tileId(m.id), {from: have && have.version, to: m.version, notes: 'Update'}); } catch {}
      log(was ? 'updated' : 'added', m.id, 'version', m.version);
      await api(acct, 'POST', '/api/account/installed', {id: m.id, version: m.version, target: 'console'}).catch(e => log('could not tell the account:', e.message)); }
    catch (e) { const k = e.kind || 'error'; if (k === 'playing' || k === 'space') res.waiting.push(m.id);   /* (no room: the tile says "Needs 61 MB more" and it tries again in 2 minutes) */
      setGame(m.id, {phase: k === 'playing' ? 'waiting' : k === 'space' ? 'full' : 'error', error: e.message, errorKind: k, need: e.need || 0, where: e.where || null}); log('not yet', m.id + ':', e.detail || e.message);
      if (!(e instanceof Plain)) log('error:', e.stack || e.message);
      if (k === 'offline' || k === 'auth' || k === 'playing') { stop = e; if (k !== 'playing') res.error = e.message; } } }
  for (const id of Object.keys(here)) if (!seen.has(id)) { res.removedOnAccount.push(id); setGame(id, {phase: 'removed', name: here[id].name, tile: tileId(id)}); }
  const anyErr = Object.values(status().games).find(x => x && x.phase === 'error');
  setStatus(s => { s.last = Date.now(); s.ok = !res.error && !res.waiting.length && !anyErr; s.error = res.error || (res.waiting.length ? WORDS.playing : anyErr ? anyErr.error : null); s.errorKind = res.error ? (stop && stop.kind) || 'server' : res.waiting.length ? 'playing' : anyErr ? anyErr.errorKind : null; s.count = res.checked; });
  return res; }

/** the player said yes on the console: take a game the account removed off this console (its saves stay) */
export function removeConfirmed(id) {
  if (!okId(id)) return false; const s = status().games[id]; if (!s || s.phase !== 'removed') return false;
  const live = path.join(DRIVE, id); if (!rj(path.join(live, MARK))) return false;   // (only a folder this program put there)
  const old = path.join(DRIVE, '.staging', id + '.gone'); mkdirSync(path.dirname(old), {recursive: true}); clearOwn(old); renameSync(live, old); clearOwn(old);
  setGame(id, null); importTiles(); log('removed', id, 'after the player said yes'); return true; }

/** Settings > Account: run a pass now in its own process (the menu never waits on the network) */
export function syncNowDetached() { const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'once'], {detached: true, stdio: 'ignore', env: ENV}); c.unref(); }

// ---- the background program: when Wi-Fi comes up, then every 15 minutes; a failure waits 1, 2, 4 ... 60 minutes ----
// The home menu starts it (ensureDaemon) on every launcher; it runs on, detached, while games play, and pauses itself for them.
const PIDF = path.join(path.dirname(STATE), '_library_sync.pid');
const alive = pid => { try { process.kill(pid, 0); const c = readFileSync('/proc/' + pid + '/cmdline', 'utf8'); return c.includes('library_sync.mjs'); } catch (e) { return e.code === 'EPERM'; } };
export function ensureDaemon() { if (ENV.ULTRA_NOWIFI === '1' || !account()) return false; const pid = +(rj(PIDF, {}) || {}).pid || 0; if (pid && alive(pid)) return false;
  const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'daemon'], {detached: true, stdio: 'ignore', env: ENV}); c.unref(); return true; }
export async function daemon({every = EVERY, tick = +(ENV.ULTRA_LIBSYNC_TICK || 20000)} = {}) {
  let wasUp = false, next = 0, fails = 0; wj(PIDF, {pid: process.pid, at: Date.now()});
  for (;;) { try {
    if (!account()) { log('this console signed out: the library stops'); try { unlinkSync(PIDF); } catch {} process.exit(0); }
    const up = await wifiUp();
    if (up && (!wasUp || Date.now() >= next)) { const r = await syncOnce();
      if (r.busy) next = Date.now() + tick;
      else if (r.waiting && r.waiting.length) next = Date.now() + 2 * 6e4;
      else if (r.error && !/signed in/.test(r.error)) { fails++; next = Date.now() + Math.min(60, 2 ** (fails - 1)) * 6e4; }
      else { fails = 0; next = Date.now() + every; } }
    wasUp = up; } catch (e) { log('pass failed:', e.message); }
    await new Promise(q => setTimeout(q, tick)); } }

const startedHere = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && startedHere()) {
  const [cmd, x] = process.argv.slice(2);
  if (cmd === 'once') { const r = await syncOnce(); console.log(JSON.stringify(r)); process.exit(r.error ? 1 : 0); }
  else if (cmd === 'daemon') await daemon();
  else if (cmd === 'status') console.log(JSON.stringify(status(), null, 1));
  else if (cmd === 'remove') { const ok = removeConfirmed(x); console.log(ok ? 'removed' : 'not removed'); process.exit(ok ? 0 : 1); }
  else { console.log('usage: library_sync.mjs once | daemon | status | remove ID'); process.exit(2); }   // i18n-ok
}
