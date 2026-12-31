// Checked-against: tools/store/ultra_store_server.mjs (the API), ultra-run.mjs (saves: HERE/state/<game>/, games from SITE),
// the Ultra (/opt/ultra-device.json, /opt/games, /opt/ultra-run, /opt/ultra-release/INSTALLED.json, launcher /running on :8082),
// the R36S card (EEROMS/ultra-device.json, ports/ultra-run/{games,state}, ultra-release/INSTALLED.json + INSTALL-MAP.json,
// vfat: no links, rename works inside the partition; card-launcher.mjs /running). Node 20+ on both. 12 Dec 2026.
// The console side of the ULTRA STORE: browse, download, update, remove, cloud saves, and new versions of games (at once at the menu). One file for
// every device. It never touches a game that belongs to the system release (that is the "system update", tools/release-*).
//   node ultra_store_client.mjs serve                 the service on 127.0.0.1:8083 (the STORE app and the launchers ask it)
//   node ultra_store_client.mjs state|install G|remove G|update-all|checkin     the same by hand (proofs)
// HTTP on 127.0.0.1:8083:  /store/state  /store/game?id=  /store/install?id=  /store/remove?id=  /store/update-all  /store/mine?id=  /store/after-quit?id=&relaunch=1
//                          /store/job  /store/new (new games: scan now, list the unopened; sent: Send to my R36 arrivals)
//                          /store/unit (the unit code for Settings > About)  /store/mygames[?id=[&open=1]] (My games from the website: ultra_mygames.mjs)
//                          /store/signin[?start=1[&new=1]|?cancel=1|?out=1] (signing this console in on r36sgames.com: the code, the QR address, the outcome)
// Install: every file downloaded (resuming a cut download with Range) into a staging folder, unchanged files copied from the
// installed version instead (delta), every sha256 checked, then one rename makes it live; the whole tree is checked again and a
// failure puts the old version straight back. Never while a game is being played (the STORE app, the home menu and Settings
// do not count). Saves (state/<game>) are never in a package and never touched by install, update or remove.
// 14 Dec 2026 (ultra_update.mjs): every package is signed and an unsigned or altered one is refused before a file is fetched;
// automatic updates follow the player's switch (Settings > System > Updates), the battery (over 30 % or charging) and the
// network (never a metered one); the system update is fetched and put on by the console itself: /store/system, /store/system-update.
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http'; import https from 'node:https'; import {execFile} from 'node:child_process';
import crypto from 'node:crypto';
if (process.env.NODE_TEST_CONTEXT) await import('./test_net_guard.mjs');   // (started by a test: this computer only)
import {fileURLToPath} from 'node:url';
import {scanNew, freshList, allowedOn, markUpdated, updatedList} from './ultra_newgames.mjs';
import {queued, privacy, toSend, takeHung, endsInARow, fileEnd} from './ultra_play.mjs'; import {check as saveCheck} from './ultra_saves.mjs'; import {saveFolder, giveOld} from './ultra_onetile.mjs';
import {mayTell} from './settings/profiles.mjs';
import {checkSigned, holdReason, makeSystemUpdater, makeBundleUpdater, isOsCard, updaterKind, autoUpdateOn, network, power, checkSiteSigned, osVersion, osModel, osRoot, steady, oneOfOurs, trustedKeys, osKeys} from './ultra_update.mjs';
import {liveSay, leftSay, oneBar} from './ultra_update_state.mjs';
import {pace} from './kit/shell/progress-look.mjs';
import {AGAIN, dayOf, makeNotes, systemRing} from './ultra_downloads.mjs';
import {makeLibrary} from './ultra_library.mjs';
import {makeMyGames} from './ultra_mygames.mjs';
import * as PROFILES from './settings/profiles.mjs';
import {t, langFromSettings} from './lang/index.mjs';
import zlib from 'node:zlib';
import {makeSet} from './ultra_set.mjs'; import {siteAuth, siteDeviceId, siteStart, sitePoll, siteSignedIn, siteAgain, askAgain, signOut, keyToTell, refuse, carryOver, modelIn, nameIn, linkedState, cloudApi} from './ultra_account.mjs'; import {carried, follow} from './ultra_carry.mjs';
import {makeSync, liveLine} from './ultra_sync.mjs'; import * as TAKE from './ultra_takeoff.mjs';
import {makePeople, shownName} from './ultra_people.mjs';
import {roomFor, usable, KEEP, places, driveRoom} from './ultra_room.mjs'; import {bigDir, bigReady, fileOf, listOf, writeList, ownOf, moveOut, hasBig, FILES_GONE, tidy as tidyBig, halves, toCard, LIST, NEXT} from './ultra_bigfiles.mjs';
import {fits, SYSTEM} from './ultra_fits.mjs'; import {heard} from './ultra_zone.mjs';
import {setTile} from './ultra_mygames.mjs'; import {makeRoad, isBusy, BUSY} from './ultra_own_road.mjs';
import {markDownload, onComputer} from './ultra_menu_dark.mjs'; import {askDrive, busy as holding} from './ultra_restart_count.mjs';

const CRASH_URL = process.env.ULTRA_CRASH_URL || 'https://r36sgames.com/api/crash/';   /* (crash reports: the public intake, tools/live/ultra-live-agent.py posts there too) */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
/** the name of a game or of a part of the system, as a request may say it: a folder's own name and nothing else */
export const plainName = s => /^_?[A-Za-z0-9][\w.-]{0,80}$/.test(s) && !s.includes('..');
const ID = /^[A-Za-z0-9][\w.-]{0,63}$/;   // (never _ or . first: those names are the system's own)
const sha = f => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** PLAIN ERRORS (UX Brief 4, 18 Dec): every raw stop ("checksum differs", "bad path in package", "staged copy differs" ...) is one of three
 * plain words for the console: 'space' (no room), 'memory' (this console has too little for it), 'net' (no internet) or 'retry' (try again). The raw message is logged for the report. */
export function plainError(msg) { const m = String(msg || '');
  if (/space|ENOSPC|disk full|card full/i.test(m)) return 'space';
  if (/more memory than this console|más memoria de la que/i.test(m)) return 'memory';
  if (/offline|internet|wi-?fi|network|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|fetch failed|socket hang up|timed? ?out|not answering|not reachable|abort/i.test(m)) return 'net';
  return 'retry'; }
/** the Undo window of a Remove made on the console: the files stay until it ends, so Undo loses nothing */
export const UNDO_MS = +(process.env.ULTRA_UNDO_MS || 6000);

// ---------- where things are on this device ----------
export function deviceLayout(env = process.env) {
  if (env.ULTRA_STORE_LAYOUT) return JSON.parse(fs.readFileSync(env.ULTRA_STORE_LAYOUT, 'utf8'));   // (tests and the PC simulation)
  // an R36 Games OS card, whatever console it is in (19 Dec 2026): the games folder the menu reads, the runtime's own state, and a store
  // folder on the same drive that an OS update carries across. Asked first: both cards also hold /opt/ultra-device.json, and were taken
  // for a stock Ultra, so every game from the Store, the website or account Sync went to /opt/games, where the menu never looks.
  // The device's one name is the card's id, r36s or r36-ultra (/etc/r36/device.json).
  if (isOsCard()) { const R = path.join(osRoot(), 'opt/r36'), st = path.join(osRoot(), 'opt/r36-store');
    return {kind: 'os', device: osModel(), profile: 'os', store: st, site: path.join(R, 'games'), state: path.join(R, 'state'), links: false, release: path.join(st, 'release'), installedRelease: path.join(st, 'release', 'INSTALLED.json')}; }
  if (fs.existsSync('/opt/ultra-device.json') || fs.existsSync('/opt/ultra-release')) {   // the R36 Ultra: ext4, links, eMMC store
    const dev = rj('/opt/ultra-device.json', {id: 'r36-ultra', profile: 'ultra'});
    return {kind: 'ultra', device: dev.id, profile: dev.profile || 'ultra', store: '/opt/ultra-store', site: '/opt/games', state: path.join('/opt/ultra-run', 'state'),
      links: true, release: '/opt/ultra-release', installedRelease: '/opt/ultra-release/INSTALLED.json'}; }
  const card = path.resolve(HERE, '..', '..');   // an R36S card: EEROMS/ports/ultra-run/<this file>
  const dev = rj(path.join(card, 'ultra-device.json'), {id: 'card', profile: 'r36s'});
  return {kind: 'card', device: dev.id, profile: dev.profile || 'r36s', store: path.join(card, 'ultra-store'), site: path.join(HERE, 'games'), state: path.join(HERE, 'state'),
    links: false, release: path.join(card, 'ultra-release'), installedRelease: path.join(card, 'ultra-release', 'INSTALLED.json')}; }

export function makeClient(L = deviceLayout(), opt = {}) {
  const S = L.store, log = opt.log || ((...a) => console.log('[store]', ...a));
  fs.mkdirSync(S, {recursive: true});
  const cfg = rj(path.join(S, 'store.json'), {}) || {};
  const URLS = (process.env.ULTRA_STORE_URL || '').split(',').filter(Boolean).concat(cfg.urls || [], ['https://r36sgames.com']);
  const NAP1 = opt.nap;   /* (tests: the waits between two tries, shorter) */ const NOTES = makeNotes(path.join(S, 'downloads.json')); let base = null, job = {phase: 'idle'}, lastCat = null, lastBusyAt = Date.now();
  const OS = L.kind === 'os', platform = () => OS ? osVersion() : (rj(L.installedRelease, {}) || {}).version || '';
  // THE GAMES THAT CAME ON THE CARD (19 Dec): they are installed too. The Store must not offer them again, and a newer version replaces them
  // in place. Not the ones sent as a folder (.ultra-sent.json)
  // (24 Dec 2026) NOR IS IT ONE THE DESKTOP APP PUT ON, or the player (.from-my-drive.json): one that says its own id and version is the same game. It is updated in its own folder, so it stays one tile with its saves, only ever
  // forward. The mark stays with it: the file on the games drive is then known and not put back over it. at(id): the folder a game lives in
  // (25 Dec 2026: our own packs said "blackline-public" inside until 1.9.38: the same game as "blackline", as builtinOf in ultra_onetile.mjs has it. Without this a lone copy stayed old, and the Store put a second one beside it without its save)
  const HAND = '.from-my-drive.json', at = g => (preloads()[g] || {}).hand || g;
  const preloads = () => { const out = {}; if (!OS) return out; const sys = systemGames(); let ns = []; try { ns = fs.readdirSync(L.site); } catch {}
    for (const g of ns) { if (!ID.test(g) || sys.has(g)) continue; const d = path.join(L.site, g), c = rj(path.join(d, 'ultra-game.json'), null);
      if (!c || ['.ultra-sent.json', '.ultra-store.json'].some(f => fs.existsSync(path.join(d, f)))) { if (!c || !fs.existsSync(path.join(d, HAND))) continue; }
      const m = rj(path.join(d, HAND), null) || (/^my-/.test(g) && c.id && c.version && !fs.existsSync(path.join(d, '.library.json')) ? {} : null); if (m) {   /* (a folder copied straight in has no mark, and is the same game all the same) */ const id = /^my-/.test(g) ? String(c.id || '').replace(/-public$/, '') : g; if (!ID.test(id) || !c.version || sys.has(id) || (id !== g && fs.existsSync(path.join(L.site, id)))) continue;
        out[id] = {version: String(c.version), name: c.name || id, size: 0, preload: true, hand: g, from: m.from || null, own: !m.over, signed: fs.existsSync(path.join(d, '.ultra-store.json'))}; continue; }
      out[g] = {version: String(c.version || '0'), name: c.name || g, size: 0, preload: true}; } return out; };
  const storeId = g => /^my-/.test(g) ? (Object.entries(preloads()).find(([, x]) => x.hand === g) || [g])[0] : g;
  const stored = () => rj(path.join(S, 'installed.json'), {}) || {}, installed = () => { const a = preloads(), b = stored(); for (const g of Object.keys(b)) if (!(a[g] && a[g].hand) && !(b[g].hand && !fs.existsSync(path.join(L.site, b[g].hand)))) a[g] = b[g]; return a; };   // (what is in a hand-put folder now says more than what was noted)
  // is the Store's version news for this game? A preload only moves forward; a Store game follows the Store
  // TOO MUCH MEMORY FOR THIS CONSOLE (ultra_fits.mjs, the one rule; every way in asks here): the console keeps the version it has. What a version needs is in the Store's list, in its signed package
  // or in the game's own file; one found out only there is noted (held.json), so it is not offered or fetched again. A newer version is a new question
  const HELD = path.join(S, 'held.json'), inCat = id => lastCat && Array.isArray(lastCat.games) ? lastCat.games.find(x => x.id === id) : null;
  const noted = id => (rj(HELD, {}) || {})[id] || {};
  const tooBig = (id, v) => { const h = noted(id), e = inCat(id), want = v || (e && e.version) || h.version; return (!!h.need && h.version === want && !fits({memoryMB: h.need}).ok) || !fits({...(e && e.version === want ? e : {}), id, version: want}).ok; };
  const hold = (id, v, c) => { const f = fits({...c, id, version: v}); if (f.ok) return; const h = rj(HELD, {}) || {}; if (noted(id).version !== v || noted(id).need !== f.need) { h[id] = {version: v || '', need: f.need}; wj(HELD, h); }
    log(id, v || '', 'not put on: it needs', f.need, 'MB of memory, this console has', f.there); throw Object.assign(new Error(t('store.err.memory', {name: (c && c.name) || id})), {kept: true, game: id}); };   // i18n-ok
  // (0.3.14) A game put on by hand at the Store's OWN version is taken over too, once: after it the folder holds the Store's signed copy (signed) and the Store looks after it. A newer one by hand stays as it is
  const isUpdate = (inst, v, id) => { if (!inst || !v || tooBig(id, v)) return false; if (inst.preload && inst.hand && !inst.signed && inst.version === v) return true; return inst.version !== v && (!inst.preload || String(v).localeCompare(String(inst.version), 'en', {numeric: true}) > 0); };
  const setInstalled = (g, v) => { const i = stored(); if (v) { i[g] = v; if (OS) TAKE.clearOff(L.state, [g]); } else delete i[g]; wj(path.join(S, 'installed.json'), i); };
  // the games the system release owns on this device: the store never installs over, updates or removes them (ultra_fits.mjs SYSTEM, and what a release's own map says)
  const systemGames = () => { const map = rj(path.join(L.release, L.kind === 'ultra' ? 'current' : '', 'INSTALL-MAP.json'), null);   // (release path -> device path, for this device's profile)
    const out = new Set(SYSTEM);
    if (map) for (const k of Object.keys(map.files || map)) { const x = /^games\/([^/]+)\//.exec(k); if (x) out.add(x[1]); }
    return out; };
  const gameDir = g => L.links ? path.join(S, 'games', g + '@' + installed()[g]?.version) : path.join(L.site, at(g));

  // ---------- the store server ----------
  // THE STORE'S PICTURES of a game that is not here: fetched when a page first shows it, kept under its own sha256, let go when the Store's list has it no more. null: the menu draws the plain card
  const COVERS = path.join(L.state, '_covers'), PIX = b => b.length > 12 && ((b[0] === 0xff && b[1] === 0xd8) || b.toString('latin1', 1, 4) === 'PNG' || b.toString('latin1', 8, 12) === 'WEBP');
  async function cover(id, wide) { const a = (inCat(id) || {}).art || {}, u = String((wide && a.background) || a.cover || a.background || ''), sha = (/^https?:\/\/[^?#]+\/([0-9a-f]{64})$/.exec(u) || [])[1]; if (!sha) return null; const f = path.join(COVERS, sha); try { return fs.readFileSync(f); } catch {}
    const r = await fetch(u, {signal: AbortSignal.timeout(20000)}); if (!r.ok || +r.headers.get('content-length') > 2e6) return null; const b = Buffer.from(await r.arrayBuffer()); if (b.length > 2e6 || !PIX(b) || crypto.createHash('sha256').update(b).digest('hex') !== sha) return null;
    try { fs.mkdirSync(COVERS, {recursive: true}); const keep = new Set((lastCat.games || []).flatMap(g => Object.values(g.art || {})).map(x => String(x).slice(-64))); for (const n of fs.readdirSync(COVERS)) if (!keep.has(n)) fs.unlinkSync(path.join(COVERS, n)); fs.writeFileSync(f + '.tmp', b); fs.renameSync(f + '.tmp', f); } catch (e) { log('a picture was not kept:', e.message); } return b; }   // i18n-ok
  async function api(p, init = {}, tries = URLS) { let none = false;
    for (const u of base ? [base].concat(tries.filter(x => x !== base)) : tries) for (let nth = 0, from = Date.now(); nth < 2; nth++) {   // (29 Dec 2026: a question that is lost at once is asked once more. A kept connection the other side has just closed, one lost packet: it ended a whole loading)
      try { const me = OS && /^\/api\/(catalog|pkgsig|os\/[a-z0-9-]+\/latest)/.test(p) ? siteAuth() : null, mine = me && me.base.replace(/\/$/, '') === u.replace(/\/$/, '');   // (19 Dec: a signed-in console says who it is, only to the site it signed in to)
        const r = await fetch(u + p, Object.assign({signal: AbortSignal.timeout(init.timeout || 8000)}, init, {headers: {...(mine ? {authorization: 'Bearer ' + me.token} : {}), ...(init.tag && init.tag.v ? {'if-none-match': init.tag.v} : {}), ...init.headers}})); const place = OS && r.headers.get('x-r36-zone'); if (place) heard(place, {metered: network().metered}).then(z => z && log('the time zone set itself:', z), () => {});   /* (29 Dec 2026: ultra_zone.mjs) */   // i18n-ok
        if (r.status === 304) { base = u; return undefined; } if (r.status >= 500) throw new Error('server ' + r.status);
        base = u; if (r.status === 404) none = true; const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || ('store says ' + r.status)), {soft: true, status: r.status}); if (init.tag) init.tag.v = r.headers.get('etag') || undefined; return j; }   // (tag: {v}: what the last answer was marked with; the same one again comes back as undefined)
      catch (e) { if (e.soft) throw e; if (!nth && !init.method && Date.now() - from < 2500 && /fetch failed|terminated/.test(e.message)) continue; if (u === base) base = null; break; } }
    throw Object.assign(new Error('store not reachable'), none ? {status: 404} : {}); }
  async function download(url, dst, size, want, onBytes, signal, spans = null) {   // resumes a .part left by a cut download. spans [[from, bytes], ...]: only these pieces of it, one behind the other (ultra_update.mjs)
    const part = dst + '.part'; let have = 0; try { have = fs.statSync(part).size; } catch {} if (have > size) { fs.renameSync(part, part + '.bad-' + Date.now()); have = 0; }
    if (have < size || size === 0) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 600000), stop = () => ac.abort(); if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', stop, {once: true}); }
      try {
      for (let at = 0, one = 0; one < (spans || [0]).length; one++) { const [from, n] = spans ? spans[one] : [0, size]; if (spans && have >= at + n) { at += n; continue; }
      let r = await fetch(url, {headers: spans ? {range: 'bytes=' + (from + have - at) + '-' + (from + n - 1)} : have ? {range: 'bytes=' + have + '-'} : {}, signal: ac.signal}); const came = r.status === 206 && /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(r.headers.get('content-range') || '');
      if (came && (+came[1] !== (spans ? from + have - at : have) || !spans && came[2] !== '*' && +came[2] !== size)) { r.body && r.body.cancel().catch(() => {}); if (spans) throw new Error('a piece of another place'); have = 0; r = await fetch(url, {signal: ac.signal}); }   // i18n-ok (29 Dec 2026: other bytes than the ones asked for are not written behind what is here: all of it once more)
      if (spans && r.status === 200) { ac.abort(); throw Object.assign(new Error('this address gives no pieces'), {checksum: true}); }   // i18n-ok
      if (r.status === 200 && have) have = 0; else if (r.status !== 206 && r.status !== 200) throw Object.assign(new Error('download ' + r.status + ' ' + url), {after: +r.headers.get('retry-after') || 0});
      const out = fs.createWriteStream(part, {flags: have ? 'a' : 'w'});
      let werr = null; out.on('error', e => { werr = e; out.emit('drain'); });   // (19 Dec: a drive that fills up stops this download, never the Store itself)
      try { for await (const c of r.body) { if (werr) throw werr; markDownload(); onBytes(c.length); have += c.length; if (!out.write(c)) await new Promise(k => out.once('drain', k)); if (werr) throw werr; } }   // (counted as it arrives: a card that pauses is not a dead line)
      finally { if (!werr) await new Promise(k => { out.once('error', k); out.end(k); }); } if (werr) throw werr;   // (a cut or stopped download keeps what landed: the next try resumes from it)
      if (spans && have !== (at += n)) throw new Error('the line was cut'); }   // i18n-ok
      } finally { clearTimeout(to); if (signal) signal.removeEventListener('abort', stop); } }
    if (want !== null && await sha(part) !== want) { fs.renameSync(part, part + '.bad-' + Date.now()); throw Object.assign(new Error(t('store.err.checksum', {file: path.basename(dst)})), {checksum: true}); }
    fs.renameSync(part, dst); }
  /** the game being fetched, how far it really is and whether the Wi-Fi is away; null: none */
  const libLive = () => { for (const [, e] of Object.entries((rj(process.env.ULTRA_LIBSYNC_STATE || path.join(L.state, '_library_sync.json'), {}) || {}).games || {})) if (e.phase === 'downloading' && e.size && Date.now() - e.at < 20e3) return {id: e.tile, step: 'loading', got: e.got, size: e.size, pct: e.got * 100 / e.size}; return null; };   // (library_sync.mjs, a program of its own)
  const gameLive = () => job && job.game && ['downloading', 'updating', 'checking', 'switching'].includes(job.phase) ? {id: job.game, step: job.phase === 'checking' || job.phase === 'switching' ? 'checking' : 'loading', pct: job.exact ?? job.pct ?? 0, got: job.at || 0, size: job.total || 0, ...(job.play ? {play: true} : {}), ...(job.wait ? {wait: job.wait} : {})} : libLive(), GPACE = pace(), BAR = oneBar(), gameNow = () => { const l = gameLive(); if (!l) BAR(null); if (!l || l.step !== 'loading' || l.wait) GPACE.clear(); else GPACE.add(l.got, Date.now()); return l && {...l, pct: BAR(l), say: liveSay(l, t), sub: l.step === 'loading' && !l.wait ? leftSay(t, GPACE.left(l.size)) : ''}; };

  // ---------- is someone playing? (never install, update, remove or restore a save then) ----------
  const NOT_PLAY = new Set(['', '_home', 'store', 'studio', 'ultra-settings', 'together']);
  // (25 Dec 2026: a game run for its shaders alone, no screen and nobody at it, is not somebody playing. What puts files in its way asks warming() as well)
  const WARMS = / --warmshaders\b/;
  function warming() { if (process.env.ULTRA_STORE_NOPROC) return false; try { for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p)) { let c = ''; try { c = fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0').join(' '); } catch { continue; } if (/ultra-run\.mjs /.test(c) && WARMS.test(c)) return true; } } catch {} return false; }
  async function busy() {
    try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); if (j.running && !NOT_PLAY.has(String(j.game || ''))) return t('store.busy.playing', {game: j.game}); } catch {}
    if (!process.env.ULTRA_STORE_NOPROC) try { for (const p of fs.readdirSync('/proc')) {   /* (ULTRA_STORE_NOPROC=1: tests on a build box, whose other runs are not this device's) */ if (!/^\d+$/.test(p)) continue; let c = ''; try { c = fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0').join(' '); } catch { continue; }
      const m = /ultra-run\.mjs ([\w.-]+)/.exec(c); if (m && !NOT_PLAY.has(m[1]) && !WARMS.test(c) && !/\.mjs$/.test(m[1]) && !/ultra-run\.mjs (check|prof) /.test(c))   /* (a .mjs after it is a file name on somebody else's command line, home.sh's warm-up look: Install was refused because that file was taken for a game) */ return t('store.busy.playing', {game: m[1]});
      if (/MiniBrowser.*127\.0\.0\.1:8080\/[^ ]/.test(c)) return t('store.busy.browser'); } } catch {}
    return null; }
  const roomDir = () => L.kind === 'ultra' ? S : L.site, free = () => usable(roomDir());   // (what games may use: the room kept for updates is not theirs, ultra_room.mjs)
  const dirSize = d => { let n = 0; const w = p => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else if (e.isFile()) n += fs.statSync(f).size; } }; try { w(d); } catch {} return n; };
  const used = () => Object.entries(installed()).reduce((n, [, x]) => n + (x.size || 0), 0);

  // ---------- state for the STORE app ----------
  // THE STORE'S LIST, asked for as a whole and answered with "the same" when it is: at each look, at a press that needs it, and else at most when the site says ("again", seconds; 5 minutes without it)
  const catTag = {}; let catAt = -1e12, catKey = '', catErr = null;
  // (v: the number of the system this console runs, so the site knows which versions it can take. Only that number: nothing about the player or this one console)
  /* (the whole list, whatever Kids says: the menu hides by the one rating rule, and every game that is here is kept up to date) */
  // (25 Dec 2026: no clock. The list is fetched at a moment (ultra_sync.mjs), when a person does something that needs it, and at most every 5 minutes then; whoever only wants to show it gets the one that is here)
  const LIST_AGE = opt.listAge ?? 5 * 60e3; async function catalog(fresh = true) { const key = L.device + !!siteSignedIn(), n = performance.now(); if (key !== catKey) { catKey = key; delete catTag.v; catAt = -1e12; }
    if (!fresh || fresh === 'lately' && lastCat && !catErr && n - catAt < LIST_AGE) { if (!lastCat) lastCat = rj(CATF(), null); if (lastCat && lastCat.games) return lastCat; if (!fresh) throw catErr || new Error('store not reachable'); }
    catAt = n; catErr = null; if (!lastCat || !lastCat.games) delete catTag.v; try { const j = await api('/api/catalog?device=' + encodeURIComponent(L.device) + (platform() ? '&v=' + encodeURIComponent(platform()) : ''), {tag: catTag}); if (j) lastCat = j; return lastCat; } catch (e) { catErr = e; catAt = n - 240e3; throw e; } }   // (away: asked again in a minute, the last list stays)
  async function state(fresh = false) {
    scan();   // (new games: the STORE tile's count follows the folders now)
    // (the first time after a start it asks, whoever wants it; afterwards the list that is here will do. Whether there is a connection is said by the last try, not by there being a list)
    let cat = null, err = null; try { cat = await catalog(fresh || (catAt < -1e11 && !dark() ? 'lately' : false)); if (catErr) err = catErr.message; else saveCat(cat); } catch (e) { err = e.message; cat = lastCat || (lastCat = rj(CATF(), null)); }
    const inst = installed(), sys = systemGames();
    const games = (cat ? cat.games : []).filter(g => !sys.has(g.id) && (inst[g.id] || !tooBig(g.id, g.version))).map(g => Object.assign({}, g, {installed: inst[g.id]?.version || null, ...(inst[g.id]?.hand && inst[g.id].hand !== g.id ? {folder: inst[g.id].hand} : {}), update: isUpdate(inst[g.id], g.version, g.id) && !g.needsSystem && badV()[g.id] !== g.version}));
    for (const [g, x] of Object.entries(inst)) if (!x.preload && !games.find(y => y.id === g)) games.push({id: g, name: x.name || g.toUpperCase(), version: x.version, installed: x.version, size: x.size, gone: true, tagline: t('store.gone')});
    const su = SYS.able() ? SYS.note(cat && cat.system) : null;   // (a console that updates itself: only a NEWER signed version counts, and what it is doing shows)
    const s = {device: L.device, name: cat?.device?.name || L.device, online: !err, error: err, why: err ? plainError(err) : null, saved: !!(err && cat), platform: platform(), system: cat ? cat.system : null, featured: feat(cat), sys: su,
      systemUpdate: su ? su.update : !!(cat && cat.system && cat.system.latest && platform() && cat.system.latest !== platform()), storage: {used: used(), free: free()},
      updates: games.filter(g => g.update).length, games, job, removable: canGo(), signedIn: !!siteSignedIn(), account: (siteSignedIn() || {}).account || '', auto: autoUpdateOn(L.state), updated: updatedList(L.state)};
    badge(s); try { wj(path.join(L.state, '_updates.json'), {ids: games.filter(g => g.update).map(g => g.id), at: Date.now()}); } catch {} return s; }
  // (the featured list, as the site last said it: an answer that could not read it, or none, keeps the list from before)
  let featSaved = null; const FEATF = () => path.join(L.state, '_featured.json'), feat = c => { if (featSaved === null) featSaved = rj(FEATF(), null) || []; if (c && Array.isArray(c.featured) && JSON.stringify(c.featured) !== JSON.stringify(featSaved)) { featSaved = c.featured.map(String).filter(x => ID.test(x)); try { wj(FEATF(), featSaved); } catch {} } return featSaved; };
  let lastS = null, catSaved = '';
  // (the last catalogue, kept on the card: the Store with no internet shows it, greyed, not a wall)
  const CATF = () => path.join(L.state, '_catalog.json'), saveCat = c => { try { const j = JSON.stringify(c); if (j !== catSaved) { wj(CATF(), c); catSaved = j; } } catch {} };
  const WANTF = () => path.join(L.state, '_wanted.json'), wantedList = () => { const w = rj(WANTF(), {}) || {}; return {games: (Array.isArray(w.games) ? w.games : []).filter(x => x && x.id && !fs.existsSync(path.join(L.site, x.id)))}; };
  // (20 Dec 2026: written only when what it says changed. The look for new games comes by every 5 s, and each one wrote this file to the card again, in games too)
  let badgeSaid = null;
  function badge(s = lastS) {   // the launchers show this as the STORE tile's line: updates, then new games not opened yet
    if (!s) return; lastS = s; const nNew = Object.keys(freshList(L.state)).length;
    const nGet = s.games.filter(g => !g.installed).length;
    const rest = s.updates ? (s.updates === 1 ? t('store.badge.updates1') : t('store.badge.updates', {n: s.updates})) : s.online ? (nGet === 1 ? t('store.badge.games1') : t('store.badge.games', {n: nGet})) : t('store.badge.offline');
    const tn = nNew ? (nNew === 1 ? t('store.badge.new1', {rest}) : t('store.badge.new', {n: nNew, rest})) : rest;
    const b = {updates: s.updates, auto: s.auto, systemReady: !!(s.sys && (s.sys.dot ?? s.sys.staged)), newGames: nNew, tagline: s.systemUpdate ? t('store.badge.sys', {rest: tn}) : tn}, F = path.join(S, 'badge.json'), said = JSON.stringify(b);
    if (said === badgeSaid && fs.existsSync(F)) return; try { wj(F, Object.assign(b, {at: Date.now()})); badgeSaid = said; } catch {} }
  // NEW GAMES (ultra_newgames.mjs): a game folder that first appears is recorded as new (the notice, the NEW label, this count)
  // (the index: one look at the games folder's time while nothing changed, not every game's settings read again; the menu's own look uses the same file)
  const scan = (via = 'update') => { try { const a = scanNew(L.site, L.state, {allowed: allowedOn(L), via, index: path.join(L.state, '_games-index.json')}); if (a.length) log('new games:', a.join(', ')); badge(); return a; } catch (e) { log('new games scan:', e.message); return []; } };   // i18n-ok

  // ---------- install / update ----------
  // THE OWNER'S OWN GAMES (18 Dec): a Private or in-progress game made with the MCP comes from the account, never the Store catalogue:
  //   GET <site>/api/account/pkg.json?game=<id>   this console's Bearer token -> {manifest, sig, urls: {path: url}}
  // the manifest is the Store package shape (id, version, size, files: {path: {sha256, size}}) signed by the site's pinned key over the
  // exact string (checkSiteSigned); then the same install as a Store game: per-file sha256, unchanged files copied (delta), one switch.
  const ROAD = makeRoad({file: path.join(L.state, '_own_road.json')});   /* (how often the website is asked for one: ultra_own_road.mjs) */
  async function installMine(g, why = 'mine', opt = {}) {
    if (!ID.test(g)) throw new Error(t('store.err.badGame')); if (systemGames().has(g)) throw new Error(t('store.err.system'));
    const b = await inWay(g); if (b) throw new Error(t('store.err.notNow', {why: b}));
    const later = s => Object.assign(new Error(BUSY + ' (' + s + ')'), {later: true, game: g});
    if (why !== 'mine' && ROAD.wait(g)) throw later('asked a moment ago');   // i18n-ok
    const r = await site('/api/account/pkg.json?game=' + encodeURIComponent(g), {signal: AbortSignal.timeout(60000)}).catch(() => ({status: 0})), j = r.j || {};
    if (r.status !== 200 || !j.manifest) { const s = r.status === 200 ? 503 : r.status; ROAD.refused(g, s, {after: +j.retry_after || r.after, making: j.making === true}); log(g, 'does not come now:', j.making ? 'the website is packing it' : s || 'no answer', 'by itself again in', Math.round(ROAD.wait(g) / 1e3), 's at the earliest');   // i18n-ok
      if (isBusy(s)) throw later(j.making ? 'packing' : s || 'no answer'); throw Object.assign(new Error(s === 404 || s === 403 ? 'not in this account (' + s + ')' : 'the website: ' + String(j.error || s).slice(0, 160)), {game: g}); }   // i18n-ok
    ROAD.ok(g);
    const urls = r.j.urls || {};
    try { return await installSigned(g, r.j, null, (v, rel) => { const u = urls[rel]; if (!u) throw new Error('refused: no address for ' + rel); return u; }, why, {...opt, siteSigned: true}); }
    catch (e) { if (!/^download 429/.test(e.message)) throw e; ROAD.refused(g, 429); throw later(429); } }
  // from the account's list (19 Dec): a game of the owner's own that the Store does not have comes from the account, any other from the Store
  // A GAME THAT IS STILL ARRIVING (25 Dec 2026): a new game may be played as soon as what its own file calls "first" is here and checked; the rest comes behind it, played or not. Its folder says what is on its way (.coming.json, read by
  // ultra-run.mjs, which waits for a file in it), installed.json says coming. Only its own play does not stop its loading; another game's does, as ever
  const COMING = '.coming.json', WANTED = new Map(), playingId = opt.playingId || (async () => { try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); return j.running ? String(j.game || '') : ''; } catch { return ''; } });
  let ownPlay = ''; const inWay = async g => { const b = await (opt.busy || busy)(), own = !!b && !!(installed()[g] || {}).coming && await playingId() === g; ownPlay = own ? g : ''; return own ? null : b; };   // (ownPlay: the game that is played while the rest of it still arrives)
  /** what the first screen needs, in its order, from the package or from the game's own file; null: load it whole */
  const firstOf = (pkg, d) => { const f = pkg.first || (rj(path.join(d, 'ultra-game.json'), {}) || {}).first, l = Array.isArray(f) ? f : f && (f[/ultra/i.test(L.device) ? 'ultra' : /^rpi/.test(L.device) ? L.device : 'r36s'] || null); if (!Array.isArray(l) || !l.length) return null; const no = l.find(r => !pkg.files[r]); if (no !== undefined) { log(pkg.id, 'loads whole: its first list names', no, 'which is not in the package'); return null; } return [...new Set([...l, ...Object.keys(pkg.files).filter(r => /\.(m?js|json|html|css|wasm|ttf|otf|woff2?)$/i.test(r) && pkg.files[r].size < 4e6)])].filter(r => pkg.files[r]); };   // (its code and words always: a game cannot wait for those)
  /** the game asks for a file that is on its way: it comes next. Loading that had stopped goes on */
  function want(g, rel) { const i = stored()[g]; if (!i || !i.coming) return false; const w = WANTED.get(g) || []; if (!w.includes(rel)) w.unshift(rel); WANTED.set(g, w); if (job.game !== g || !LOADS.includes(job.phase)) goOn(g); return true; }
  let halt = ''; const stopLoading = async g => { if (job.game !== g || !LOADS.includes(job.phase)) return; halt = g; await Promise.race([Promise.resolve(loading).catch(() => {}), new Promise(r => setTimeout(r, 10e3))]); halt = ''; if (job.game === g && LOADS.includes(job.phase)) job = {phase: 'idle'}; };   // (taken off again while it is still arriving)
  const LOADS = ['downloading', 'updating', 'checking', 'switching'], went = {}, LANES = 6, LANES_PLAY = 2;   // (files of one game at once; and while that game is played already)
  function goOn(g) { if (LOADS.includes(job.phase) || Date.now() - (went[g] || 0) < 15e3) return; went[g] = Date.now(); run(() => installAny(g, 'coming')).catch(e => log(g, 'goes on loading later:', e.message)); }   // i18n-ok
  const rest = async () => { const g = Object.entries(stored()).find(([id, x]) => x.coming && !NOTES.held(id)); if (g && !LOADS.includes(job.phase)) await run(() => installAny(g[0], 'coming')).catch(e => log(g[0], 'goes on loading later:', e.message)); };   // (after a start, a game that ended, a look: one at a time)
  async function installAny(g, why) {
    let cat = null; try { cat = await catalog(); } catch {}
    if (cat && cat.games.some(x => x.id === g)) return install(g, why);
    // (the list of own games may not be here yet on the first sync: the account itself says whether the game is the owner's)
    try { return await installMine(g, why); } catch (e) { if (cat && /not in this account/.test(e.message)) throw Object.assign(new Error('not offered to this device'), {game: g}); throw e; } }
  // A GAME'S BIG FILES (25 Dec 2026, ultra_bigfiles.mjs): pictures, sounds and models over 256 KB lie on the games drive, named by their sum. where(): where one file of a game folder is; bigOn(): may more go there now
  const BIGD = opt.big || bigDir(), bigOn = () => OS && (opt.bigOn ? opt.bigOn() : bigReady()), listed = d => { try { return listOf(d); } catch { return null; } };
  const where = (d, rel, l = listed(d)) => { const b = l && l.get(rel); return b ? fileOf(BIGD, b.sha256) : path.join(d, rel); };
  /** nothing names them any more: they go. The game folders of the menu, what is arriving, what is kept for the way back, and what was taken off count; never while the drive is away or a system is on trial */
  const freeBig = () => { if (!bigOn()) return; const x = tidyBig([L.site, path.join(S, 'incoming'), path.join(S, 'old'), path.join(S, 'failed'), path.join(S, 'adopted'), path.join(process.env.R36_DRIVE || '/games', '.removed')], {big: BIGD, log}); if (x && x.n) log('games drive:', x.n, 'files no game needs any more,', Math.round(x.bytes / 1e6), 'MB'); };   // i18n-ok
  /** what a power cut left half written on the games drive goes once at every start: no Store has to answer for it (an R36S has no Wi-Fi). As soon as the drive may be used, never while a game is played or games move */
  let halvesDone = false; async function startTidy() { if (halvesDone || !bigOn() || moving || LOADS.includes(job.phase) || await (opt.busy || busy)()) return null; halvesDone = true; const x = halves({big: BIGD}); if (x.n) log('games drive:', x.n, 'half-written files from before the last start taken away,', Math.round(x.bytes / 1e6), 'MB'); return x; }   // i18n-ok
  /** the room version v of a game needs: what has arrived already is on the drive and is not asked for twice. A game that is added leaves KEEP free. A new version of one that is here may go into that, but always leaves 450 MB, more if the newest system update takes more: also when that one is here already, for the one after it may be many times as big, and a console with no room for it would be cut off for good */
  const floorRoom = () => KEEP ? Math.max(450e6, SYS.room ? SYS.room() : 0) : 0;
  function roomOf(g, v, total, more = 0, files = null) { const P = files ? places(files, {on: bigOn()}) : null; if (P && P.bigBytes) { let left = 0; for (const rel of P.big) { try { if (fs.statSync(fileOf(BIGD, files[rel].sha256)).size === files[rel].size) continue; } catch {} left += files[rel].size; } const d = driveRoom(left, {dir: path.dirname(path.dirname(BIGD))}); if (!d.ok) return {...d, drive: true}; total = P.sysBytes; }
    const cur = installed()[g], same = !!(cur && cur.coming && cur.version === v), was = cur ? dirSize(gameDir(g)) : 0, here = same ? was : dirSize(path.join(S, 'incoming', g + '@' + v)), f = usable(roomDir(), {keep: 0}); return roomFor(roomDir(), total - here - (same ? 0 : was), {temp: Math.max(0, total * 1.05 - here), free: f == null ? null : f + more, ...(cur && !cur.coming ? {keep: floorRoom()} : {})}); }
  const BYSELF = new Set(['auto-update', 'set']);   // (nobody pressed for it: it gives way to whoever does)
  /** where the Store keeps its files by their sum, as the pictures of its own list say it (29 Dec 2026). A game of ours is fetched there; its door on the website answered 0.3 to 1.1 s for every single file, and stays the second way */
  const bySum = () => { for (const x of (lastCat && lastCat.games) || []) { const m = x.origin === 'house' && /^(https?:\/\/[^?#]+\/f\/)[0-9a-f]{64}$/.exec(String((x.art || {}).cover || (x.art || {}).background || '')); if (m) return m[1]; } return ''; };
  async function install(g, why = 'install', opt = {}) { if (!BYSELF.has(why)) SET.on(g);
    if (!ID.test(g)) throw new Error(t('store.err.badGame')); if (systemGames().has(g)) throw new Error(t('store.err.system'));
    const b = await inWay(g); if (b) throw new Error(t('store.err.notNow', {why: b}));
    const cat = await catalog(), entry = cat.games.find(x => x.id === g); if (!entry) throw new Error('not offered to this device');
    hold(g, entry.version, entry);
    if (entry.needsSystem) throw new Error('needs system ' + entry.minPlatform + ' first');
    // the signed manifest, exactly as it was signed: its file list (sha256 of every file) is the only one trusted from here on
    const sg = await api('/api/pkgsig/' + g + '/' + entry.version + '?device=' + encodeURIComponent(L.device));
    const here = entry.origin === 'house' ? bySum() : '';
    return installSigned(g, sg, entry.version, (v, rel, f) => [...(here ? [here + f.sha256] : []), base + '/api/file/' + g + '/' + v + '/' + rel.split('/').map(encodeURIComponent).join('/')], why, {...opt, rated: {rating: entry.rating, kidSafe: entry.kidSafe}}); }   // (the Store's own word on its age travels with it)
  const sizeOf = p => { try { return fs.statSync(p).size; } catch { return -1; } };
  // one signed package, from the store or sent from the website (Send to my R36): refused unless our store key signed it
  async function installSigned(g, sg, want, fileUrl, why, opt = {}) {   // opt.signal stops the download (what landed stays, for the next try)
    const raw = Buffer.from(String((sg && sg.manifest) || ''), 'utf8'), bySite = !!opt.siteSigned || (OS && typeof (sg && sg.sig) === 'string'), bad0 = bySite ? checkSiteSigned(String((sg && sg.manifest) || ''), sg && sg.sig) : checkSigned('package', raw, sg && sg.sig);   /* opt.siteSigned: the owner's own game from the account (installMine) */
    if (bad0) { log(g, want || '', 'REFUSED: this package', bad0); throw new Error('refused: this game ' + bad0); }
    const pkg = JSON.parse(raw.toString('utf8')), cur = installed()[g];
    if (pkg.id !== g || (want && pkg.version !== want)) throw new Error('refused: the signed package is ' + pkg.id + ' ' + pkg.version);
    hold(g, pkg.version, pkg); if (noted(g).version === pkg.version) hold(g, pkg.version, {name: pkg.name, memoryMB: noted(g).need});
    // WHO MAY REPLACE WHAT (19 Dec): the website's key signs people's own and creators' games. It may put on a game this console does not have,
    // or a newer copy of one it put on itself; never one that came on the card or carries the release key's signature, so whoever held the
    // website's key alone could not push a changed BLACKLINE to every console. own: the player's own file, put on by the app or by hand, not over a game that came on the card
    if (OS && bySite && cur && cur.by !== 'site' && !cur.own) { log(g, 'REFUSED: signed by the website, this console has the release copy'); throw new Error('refused: this game is signed by a key that may not replace it'); }   // i18n-ok
    if (cur && cur.version === pkg.version && !cur.coming) { const bad = await verify(g); if (!bad.length) return {ok: true, already: true, version: pkg.version}; }
    const oldMan = cur ? rj(path.join(gameDir(g), '.ultra-store.json'), null) : null, oldDir = cur ? gameDir(g) : null;
    const need = Object.entries(pkg.files), total = pkg.size, ask = () => roomOf(g, pkg.version, total, 0, pkg.files); let room = ask();
    if (!room.ok && Object.values(stored()).some(x => x.before)) { for (const x of Object.keys(stored())) dropBefore(x); room = ask(); }   // (versions kept for the way back make room first)
    if (!room.ok) { const e = new Error(t(room.drive ? 'store.err.spaceDrive' : 'store.err.space', {need: Math.round(total / 1e6), free: Math.round(room.free / 1e6)})); e.game = g; e.need = room.need; e.needTotal = room.free + room.need; e.drive = !!room.drive; throw e; }
    // here: the game is on the menu already (it is still arriving), and what is missing goes straight to its place
    let here = !!(cur && cur.coming && cur.version === pkg.version), stage = here ? path.join(L.site, at(g)) : path.join(S, 'incoming', g + '@' + pkg.version), first = null, stuck = false; fs.mkdirSync(stage, {recursive: true});
    let big = here ? listed(stage) || new Map() : null; const putAt = rel => big && big.has(rel) ? fileOf(BIGD, pkg.files[rel].sha256) : path.join(stage, rel);   // (settled once the game's own file is here: it names the pictures the menu shows. Written into the folder before the first of them comes, so tidy() leaves them alone)
    const settle = () => { if (big) return; const P = places(pkg.files, {on: bigOn(), own: ownOf(stage)}); big = new Map([...P.big].map(rel => [rel, {sha256: pkg.files[rel].sha256, size: pkg.files[rel].size}])); writeList(stage, Object.fromEntries(big)); };
    let done = 0, got = 0; job = {phase: cur && !here ? 'updating' : 'downloading', game: g, version: pkg.version, pct: 0, bytes: 0, total, why, ...(here ? {play: true} : {})};
    const todo = new Set(need.map(([r]) => r)), mark = no => { stuck = no; try { wj(path.join(stage, COMING), {left: [...todo], stuck: no}); } catch {} }, by = bySite ? 'site' : 'release';
    // SEVERAL FILES AT ONCE (29 Dec 2026). One behind the other, each of a game's hundreds of files waited for its own first byte, whatever the Wi-Fi could carry. Now LANES of them come side by side; each keeps its own half file, its own check and its own pause when the line drops
    const flying = new Map(), bells = [], tick = () => { let n = 0, all = flying.size > 0; for (const x of flying.values()) { n += x.n; if (!x.wait) all = false; } job.bytes = got + n; job.at = done + n; job.exact = Math.min(99.9, job.at * 100 / Math.max(1, total)); job.pct = Math.floor(job.exact); if (all) { job.wait = 'net'; if (here && !stuck) mark(true); } else { delete job.wait; if (here && stuck) mark(false); } };   // (what this console had already counts as done: it is on the drive. The Wi-Fi is away when no file gets anything)
    let missed = 0, fail = null, word = '', asked = 0, looks = 0, pause = null, quiet = 0, told = [Date.now(), 0]; const [HUSH, FIRST] = opt.quiet || [5e3, 10e3];
    /** a file from the first of its addresses that answers. The download place is asked before the website's door, until it has said nothing three times in a row. A line that brought something and is silent for five seconds is dead, whatever it says: a new one goes on from there at once. The first byte may take ten (7 s were seen behind busy Wi-Fi). Other bytes than the signed ones: once more, past every copy kept on the way */
    const byWay = async (urls, dst, size, sum, on, signal) => { for (let i = 0, again = false; ;) { const k = (i + (missed > 2 ? 1 : 0)) % urls.length, u = urls[k], ac = new AbortController(), end = () => ac.abort(); let any = false, dead = false, last = Date.now(); if (signal.aborted) end(); else signal.addEventListener('abort', end, {once: true});
      const w = setInterval(() => { if (!dead && Date.now() - last > (any ? HUSH : FIRST)) { dead = true; quiet++; end(); } }, Math.min(1000, HUSH / 3));
      try { await download(again ? u + '?again=' + Date.now() : u, dst, size, sum, n => { any = true; last = Date.now(); on(n); }, ac.signal); if (!k) missed = 0; return; }
      catch (e) { if (e.checksum && !again && u.endsWith('/' + sum)) { again = true; for (const n of fs.readdirSync(path.dirname(dst))) if (n.startsWith(path.basename(dst) + '.part.bad-')) fs.unlinkSync(path.join(path.dirname(dst), n)); log(g, 'a file came wrong and is fetched again:', path.basename(dst)); continue; }   // i18n-ok
        if (dead && any && !signal.aborted) continue; if (opt.siteSigned && /^download 429/.test(e.message)) fail = fail || e;   // (the account's road keeps its own times: ultra_own_road.mjs)
        if (any || signal.aborted || e.checksum || /ENOSPC/.test(e.message) || (k || missed++, ++i >= urls.length)) throw e; } finally { clearInterval(w); signal.removeEventListener('abort', end); } } };
    const get = steady({download: byWay, network, nap: NAP1});
    /** one look a second for all of them: stopped by somebody, or is another game played (that asks the console, so every third time)? Once a minute the log says how it goes */
    const see = async () => { const now = Date.now(); if (!fail && now - asked > 900) { asked = now; if (stopped()) fail = new Error(t('store.err.notNow', {why: 'stopped'})); else if (++looks % 3 === 0) word = await inWay(g) ? 'play' : '';
      if (now - told[0] > 60e3) { log(g, pkg.version, 'loads:', need.length - todo.size, 'of', need.length, 'files,', Math.round(job.at / 1e5) / 10, 'of', Math.round(total / 1e5) / 10, 'MB,', Math.round((job.bytes - told[1]) / (now - told[0])), 'KB a second,', flying.size, 'at once,', quiet, 'given up; now', [...flying.keys()].slice(0, 2).join(', ')); told = [now, job.bytes]; quiet = 0; } }   // i18n-ok
      return fail ? 'stop' : word; };
    const over = () => pause = pause || (async () => { while (!fail && !stopped() && await inWay(g)) await new Promise(r => setTimeout(r, 2000)); word = ''; pause = null; })();   // (another game is played: it goes on after it)
    const notes = () => { wj(path.join(stage, '.ultra-store.json'), {...pkg, from: opt.siteSigned ? 'mine' : why === 'share' || why === 'sent' ? why : 'store', rated: opt.rated || null}); wj(path.join(stage, '.ultra-store.sig.json'), {manifest: raw.toString('utf8'), sig: sg.sig}); };   // (18 Dec: kept so Share over the cable can hand on the signed package; ultra_remote.mjs checks it again before a listed app gets the remote door)
    const fitsHere = () => { try { hold(g, pkg.version, rj(path.join(stage, 'ultra-game.json'), null)); } catch (e) { removeTree(stage, pkg); throw e; } };   // (a package that did not say: its own file does)
    /** all its first screen needs is here, every file checked as it came: on the menu now, the rest behind it */
    const early = async () => { fitsHere(); notes(); mark(false); await swapIn(g, {...pkg, files: Object.fromEntries(need.filter(([r]) => !todo.has(r)))}, stage, null, by, {size: pkg.size, coming: true, ...cameWith(null, why)}); if (OS) oneTile(g); stage = path.join(L.site, at(g)); here = true; job.play = true; scan('store'); log(g, pkg.version, 'can be played,', todo.size, 'files still to come'); };
    const stopped = () => halt === g || opt.signal && opt.signal.aborted || BYSELF.has(why) && (askFirst() || halted()) || why === 'set' && !power().charging, T1 = Date.now(); if (cur && !here) log('game update:', g, pkg.version, 'started (' + (why === 'auto-update' ? lookWhy : 'asked') + ')'); if (here) mark(false);   // i18n-ok
    const one = async (rel, my) => { const f = pkg.files[rel], dst = putAt(rel), o = here || !oldDir ? null : oldMan ? (oldMan.files[rel] && oldMan.files[rel].sha256 === f.sha256 ? where(oldDir, rel) : null) : sizeOf(where(oldDir, rel)) === f.size ? where(oldDir, rel) : null;   /* (a copy with no list of its own, put on by hand or with the card: a file of the same size is looked at; its sha decides below) */
      fs.mkdirSync(path.dirname(dst), {recursive: true});
      let has = fs.existsSync(dst) && fs.statSync(dst).size === f.size && await sha(dst) === f.sha256;   // (a resumed install)
      if (!has && o && o !== dst && fs.existsSync(o) && await sha(o) === f.sha256) { fs.copyFileSync(o, dst + '.part'); if (has = await sha(dst + '.part') === f.sha256) fs.renameSync(dst + '.part', dst); }
      const aside = path.join(stage, rel); if (dst !== aside && fs.existsSync(aside)) { if (!has && fs.statSync(aside).size === f.size && await sha(aside) === f.sha256) { fs.copyFileSync(aside, dst + '.part'); if (has = await sha(dst + '.part') === f.sha256) fs.renameSync(dst + '.part', dst); } fs.unlinkSync(aside); }   // (half a loading from before the games drive was used)
      while (!has) { if (stopped()) throw new Error(t('store.err.notNow', {why: 'stopped'}));
        const how = await get([].concat(fileUrl(pkg.version, rel, f)), dst, f.size, f.sha256, {at: n => { if (n > my.n) my.wait = false; my.n = n; tick(); }, ask: see, waiting: () => { my.wait = true; tick(); }});
        if (how === 'ok') { has = true; got += f.size; } else if (how !== 'play') throw new Error(t('store.err.notNow', {why: 'stopped'})); else { if (cur) tell(g, pkg.version, 'waits: play'); await over(); } }
      flying.delete(rel); todo.delete(rel); done += f.size; tick(); if (WANTED.has(g)) WANTED.set(g, WANTED.get(g).filter(r => todo.has(r))); };
    /** all of a list: what the game asks for while it is played comes before it, and has a line kept for it alone, so it never waits behind big files. Two names of the same bytes never come at the same moment: they may be one file on the games drive. The first fault ends the others too, and nothing goes on behind */
    const free = r => todo.has(r) && !flying.has(r) && ![...flying.values()].some(x => x.sum === pkg.files[r].sha256), ring = () => { for (const r of bells.splice(0)) r(); };
    const all = async (list, ahead = true) => { await Promise.all(Array.from({length: LANES + (here ? 1 : 0)}, async (_, i) => { while (!fail && list.some(r => todo.has(r))) { const no = await see(); if (no === 'stop') break; if (no) { if (cur) tell(g, pkg.version, 'waits: play'); await over(); continue; }   // (asked between two files as well: small ones are here before a second is over, and loading went on beside a game that was played)
        const rel = (ahead && WANTED.get(g) || []).find(free) || (i < (ownPlay === g ? LANES_PLAY : LANES) ? list.find(free) : null); if (!rel) { await Promise.race([new Promise(r => bells.push(r)), new Promise(r => setTimeout(r, 1000))]); continue; }
        const my = {n: 0, sum: pkg.files[rel].sha256, wait: false}; flying.set(rel, my); try { await one(rel, my); } catch (e) { fail = fail || e; } finally { flying.delete(rel); ring(); } } })); if (fail) throw fail; };
    // the order: the game's own file, what its first screen needs, then the rest
    try { for (const r of todo) if (r.includes('..') || path.isAbsolute(r)) throw new Error(t('store.err.badPath', {path: r}));
      if (todo.has('ultra-game.json')) await all(['ultra-game.json'], false); settle(); first = cur && !here ? [] : firstOf(pkg, stage) || []; await all(first, false);
      if (why !== 'set' && !cur && !here && first.length && todo.size) await early();   // (a game of the set shows once it is whole: nobody waits for it, and a half one would be loaded to its end on battery or a phone)
      await all(here ? [...todo] : [...todo].sort((a, b) => pkg.files[b].size - pkg.files[a].size));   // (while nobody can play it, the biggest first: no big file is left alone on one line at the end)
    } catch (e) { if (here) mark(true); throw e; }
    settle(); if (big.size) toCard([...big.values()].map(f => fileOf(BIGD, f.sha256)));   // (flushed, and read from the card itself below, not from what memory remembers)
    job.phase = 'checking'; job.exact = job.pct = 0; const bad = await verifyDir(stage, pkg.files, n => { job.exact = n * 95 / Math.max(1, total); job.pct = Math.floor(job.exact); }); if (bad.length) { if (here) for (const r of bad) { todo.add(r); try { fs.unlinkSync(putAt(r)); } catch {} } if (here) mark(true); throw Object.assign(new Error(t('store.err.staged', {files: bad.slice(0, 3).join(', ')})), {checksum: true}); }
    if (here) { const {coming, ...whole} = stored()[g]; WANTED.delete(g); setInstalled(g, whole); try { fs.unlinkSync(path.join(stage, COMING)); } catch {} } else {   // (whole now)
    fitsHere(); notes();
    const b2 = await busy(); if (b2) { job = {phase: 'waiting', game: g, version: pkg.version, pct: 100, why: b2}; return {ok: false, staged: true, why: b2}; }   // (switched next time)
    job.phase = 'switching'; await swapIn(g, pkg, stage, cur, by, cameWith(cur, why)); if (OS) oneTile(g); }
    noteAsked(g, null); NOTES.free(g); NOTES.unwant(g); NOTES.done({id: g, name: pkg.name || '', size: total, ...(cur && cur.version !== pkg.version ? {from: cur.version} : {})}); if (cur && cur.version !== pkg.version) markUpdated(L.state, g, {from: cur.version, to: pkg.version, notes: String(pkg.changelog || '').slice(0, 200), notes_es: String(pkg.changelog_es || '').slice(0, 200), auto: why === 'auto-update'});   // (the NEW mark and "Updated: ..." on the home menu)
    job = {phase: 'done', game: g, version: pkg.version, pct: 100, msg: t(cur ? 'store.updatedTo' : 'store.installedV', {v: pkg.version})}; scan(why === 'auto-update' ? 'auto-update' : why === 'sent' ? 'sent' : 'store');
    log(g, cur ? cur.version + ' -> ' + pkg.version : 'installed ' + pkg.version, '(' + Math.round(got / 1e6) + ' MB downloaded of ' + Math.round(total / 1e6) + ')');
    if (cur) log('game update:', g, pkg.version, 'on (' + got + ' bytes, ' + Math.round((Date.now() - T1) / 1000) + ' s)');   // i18n-ok
    checkin().catch(() => {}); status().catch(() => {});   /* (the account hears of it now, and its other consoles from it) */ return {ok: true, version: pkg.version, downloaded: got, total}; }
  /** quick: a file on the games drive that was summed a moment ago is asked for its size alone */
  async function verifyDir(d, files, at = null, quick = false) { const bad = [], l = listed(d); let n = 0; for (const [rel, f] of Object.entries(files)) { try { const p = where(d, rel, l), b = l && l.get(rel); if (b && b.sha256 !== f.sha256 || fs.statSync(p).size !== f.size || !(quick && b) && await sha(p) !== f.sha256) bad.push(rel); } catch { bad.push(rel); } if (at) at(n += f.size); } return bad; }
  async function verify(g) { const m = rj(path.join(gameDir(g), '.ultra-store.json'), null); return m ? verifyDir(gameDir(g), m.files) : ['(no manifest)']; }
  function adopt(g) {   // a folder copied by hand before the store owned this game: kept aside (never deleted), the store copy replaces it
    const live = path.join(L.site, g); let st; try { st = fs.lstatSync(live); } catch { return; } if (st.isSymbolicLink() || fs.existsSync(path.join(live, '.ultra-store.json'))) return;
    const to = path.join(S, 'adopted', g + '-' + stamp()); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(live, to); log(g, 'hand-copied folder kept at', to); }
  // one game, one tile (19 Dec): the same game brought earlier by the account's library (library_sync.mjs, drive folder <id>, tile my-<id>) goes
  function oneTile(g) { const d = path.join('/games', g), m = rj(path.join(d, '.library.json'), null); if (!m || m.id !== g) return;   // (only a folder that program put there)
    const t = path.join(L.site, 'my-' + g.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)), drop = x => fs.rmSync(x, {recursive: true, force: true});
    try { drop(d); if (fs.existsSync(path.join(t, '.from-my-drive.json'))) drop(t); log(g, 'the copy from the account library went: one tile'); } catch (e) { log(g, 'the older copy stays:', e.message); } }   // i18n-ok
  /** it came with the console: a newer version of it did too (ultra_mygames.mjs join: such a game never joins an account by itself) */
  const cameWith = (cur, why) => (cur ? cur.came || (cur.preload && !cur.hand) : why === 'set') ? {came: true} : {};
  async function swapIn(g, pkg, stage, cur, by = 'release', more = {}) {
    const live = path.join(L.site, at(g)), hand = cur && cur.hand ? {hand: cur.hand} : {}, mark = path.join(live, HAND), was = cur && cur.hand && fs.existsSync(mark) ? fs.readFileSync(mark) : null;
    if (L.links) {   // the Ultra: games/<g>@<v> in the store, /opt/games/<g> a link to it; the switch is one rename of the link
      const dir = path.join(S, 'games', g + '@' + pkg.version); if (fs.existsSync(dir)) { fs.mkdirSync(path.join(S, 'old'), {recursive: true}); const o = path.join(S, 'old', g + '@' + pkg.version + '-' + stamp()); fs.renameSync(dir, fs.existsSync(o) ? o + '-' + Date.now() : o); }   // (two in one second: never ENOTEMPTY)
      fs.mkdirSync(path.join(S, 'games'), {recursive: true}); fs.renameSync(stage, dir); adopt(g);
      const tmp = live + '.store-new'; try { fs.unlinkSync(tmp); } catch {} fs.symlinkSync(dir, tmp); fs.renameSync(tmp, live);
      setInstalled(g, {version: pkg.version, size: pkg.size, name: pkg.name, at: new Date().toISOString(), by, ...more});
      const bad = await verifyDir(live, pkg.files, null, true);
      if (bad.length) { if (cur) { const back = path.join(S, 'games', g + '@' + cur.version); const t2 = live + '.store-back'; fs.symlinkSync(back, t2); fs.renameSync(t2, live); setInstalled(g, cur); }
        throw new Error('installed copy differs (' + bad.length + ' files): ' + (cur ? 'rolled back to ' + cur.version : 'not started')); }
      if (cur) setInstalled(g, {...stored()[g], ...keepBefore(cur, path.join('games', g + '@' + cur.version))}); return; }
    // a card (vfat, no links): the old folder moves into the store's old/, the staged one takes its place (both renames in one partition)
    let old = null; if (cur && fs.existsSync(live)) { old = aside(g, cur.version); fs.renameSync(live, old); } else adopt(g);
    if (was) { let m = null; try { m = JSON.parse(was); } catch {} if (m && m.test) { delete m.test; fs.writeFileSync(path.join(stage, HAND), JSON.stringify(m)); } else fs.writeFileSync(path.join(stage, HAND), was); }   /* (the Store's own copy over one that was only tried: no Test any more) */
    fs.renameSync(stage, live); setInstalled(g, {version: pkg.version, size: pkg.size, name: pkg.name, at: new Date().toISOString(), by, ...hand, ...more});
    const bad = await verifyDir(live, pkg.files, null, true);
    if (bad.length) { fs.mkdirSync(path.join(S, 'failed'), {recursive: true}); fs.renameSync(live, path.join(S, 'failed', g + '@' + pkg.version + '-' + stamp())); if (old) { fs.renameSync(old, live); setInstalled(g, cur.preload ? null : cur); } else setInstalled(g, null);
      throw new Error('installed copy differs (' + bad.length + ' files): ' + (old ? 'rolled back to ' + cur.version : 'removed')); }
    if (old) setInstalled(g, {...stored()[g], ...keepBefore(cur, path.relative(S, old))}); }
  /** a place under old/ that nothing has yet: one kept there may be of the same version and the same second */
  function aside(g, v) { fs.mkdirSync(path.join(S, 'old'), {recursive: true}); const d = path.join(S, 'old', g + '@' + v + '-' + stamp()); let n = 0, f = d; while (fs.existsSync(f)) f = d + '-' + ++n; return f; }
  // THE WAY BACK (25 Dec 2026): the version before stays beside the new one until the new one has started. before: {dir, was}: where it is under the store's folder, and what was noted of it.
  // A version that never started is not worth keeping: the one before it, which did start, stays the one to go back to
  function keepBefore(cur, dir) { if (!cur || !dir) return {}; if (cur.coming) { drop({dir, was: cur}); return {}; } if (cur.before) { drop({dir, was: cur}); return {before: cur.before}; } return {before: {dir, was: cur}}; }
  function drop(b) { const d = path.join(S, b.dir); if (b.was && b.was.preload) fs.rmSync(d, {recursive: true, force: true}); else removeTree(d, rj(path.join(d, '.ultra-store.json'), null)); }   // (a preload has no file list of its own)
  function dropBefore(g) { const i = stored()[g]; if (!i || !i.before) return; const {before, ...rest} = i; setInstalled(g, rest); drop(before); freeBig(); }
  /** a game has ended (the menu says it, back on the screen): played for a while and closed in order, the new version stands and the one before goes; ended by itself in its first seconds, the one before is back and this version is not put on by itself again */
  const STARTED_S = 20;
  function ended(g, code, secs) { if (code === FILES_GONE || code === 97 || code === PROFILES.HIDDEN) return {}; if (!code && secs >= STARTED_S) zipGone(g); const i = stored()[g], b = i && i.before; if (!b) return {};   // (its files on the games drive were away: that says nothing about the version. 97: its fence could not be put up, so it never ran)
    if (!code && secs >= STARTED_S) { dropBefore(g); return {}; } if (!code || secs >= STARTED_S) return {};
    const live = path.join(L.site, at(g)), dir = path.join(S, b.dir); if (!fs.existsSync(dir)) return {}; let bad;
    if (L.links) { bad = path.join('games', g + '@' + i.version); const t2 = live + '.store-back'; try { fs.unlinkSync(t2); } catch {} fs.symlinkSync(dir, t2); fs.renameSync(t2, live); }
    else { bad = path.relative(S, aside(g, i.version)); fs.renameSync(live, path.join(S, bad)); fs.renameSync(dir, live); }
    setInstalled(g, b.was.preload ? null : b.was); drop({dir: bad}); const v = badV(); v[g] = i.version; wj(BV, v); markUpdated(L.state, g, null); log(g, i.version, 'did not start, back on', b.was.version); return {back: b.was.version}; }
  /** what the menu is told of a game that has just ended: back, the version before is on again; and of one that ended by itself: hung, how often in a row (again), and whether its save can be read (save: ok, none, bad) */
  async function gameEnded(g, code, secs) { const own = path.join(savesDir(), saveFolder(savesDir(), L.site, g)), c = rj(path.join(L.site, at(g), 'ultra-game.json'), {}) || {}, h = await takeHung(L.state, own, g, c.name || g).catch(e => { log('hung:', e.message); return null; });
    const bad = !!h && !!code || code === 1 || code > 128 && code < 160, i = stored()[g], again = endsInARow(L.state, g, (i && i.version) || c.version || '', bad); return {...ended(g, code, h && h.loading ? 0 : secs), ...(bad ? {hung: !!h, again, save: saveCheck(path.join(own, 'localStorage.json'))} : {})}; }
  function removeTree(d, man) {   // only the files the package listed (and its own manifest), then the folders left empty; anything else stays
    if (!man || !fs.existsSync(d)) return 0; let n = 0;
    for (const rel of Object.keys(man.files).concat(['.ultra-store.json', '.ultra-store.sig.json', COMING, LIST, NEXT])) { try { fs.unlinkSync(path.join(d, rel)); n++; } catch {} try { fs.unlinkSync(path.join(d, rel) + '.part'); } catch {} }
    const dirs = new Set(); for (const rel of Object.keys(man.files)) { let p = path.dirname(rel); while (p && p !== '.') { dirs.add(p); p = path.dirname(p); } }
    for (const p of [...dirs].sort((a, b) => b.length - a.length).concat([''])) { try { fs.rmdirSync(path.join(d, p)); } catch {} }
    return n; }
  // EVERY GAME THAT IS NOT THE SYSTEM'S CAN GO (25 Dec 2026, ultra_takeoff.mjs): g is the Store's name for it or its folder. What the Store can give again goes at once; of any other the files are kept on the games drive first, compared, or it stays
  const again = (g, v) => { const e = inCat(g); return !!e && !e.gone && !e.needsSystem && e.channel !== 'pulled' && !tooBig(g, e.version) && String(e.version).localeCompare(String(v || '0'), 'en', {numeric: true}) >= 0; };
  const canGo = () => OS ? TAKE.takeable(L.site, x => systemGames().has(x)) : Object.keys(installed()).filter(g => !systemGames().has(g));
  const stays = (e, name) => e.kind === 'room' ? Object.assign(new Error(t('store.err.takeRoom', {name, need: e.need})), {stays: true}) : Object.assign(new Error(t(e.kind === 'computer' ? 'store.err.takeAway' : e.kind === 'gone' ? 'store.err.takeGone' : 'store.err.takeKept', {name})), {stays: true});
  const goes = g => { const all = installed(), id = all[g] ? g : (Object.entries(all).find(([, x]) => x.hand === g) || [g])[0], cur = all[id], folder = (cur && cur.hand) || g, live = path.join(L.site, folder), c = rj(path.join(live, 'ultra-game.json'), {}) || {}, from = (rj(path.join(live, HAND), {}) || {}).from || null; if (!OS || (!from && again(id, c.version || (cur && cur.version)))) return null; const no = TAKE.mayKeep(live, {from}); return no && stays(no, c.name || id); };   // (asked before the Undo time starts, so a game that has to stay says so at once)
  async function remove(g) { NOTES.unwant(g); SET.off(g);
    const all = installed(), cur = all[g] || Object.values(all).find(x => x.hand === g), id = all[g] ? g : (Object.entries(all).find(([, x]) => x.hand === g) || [g])[0], folder = (cur && cur.hand) || g, live = path.join(L.site, folder); if (path.dirname(path.resolve(live)) !== path.resolve(L.site)) throw new Error('no such game here');
    if (systemGames().has(g) || systemGames().has(folder)) throw new Error(t('store.err.system')); if (!cur && !(OS && canGo().includes(folder))) throw new Error('no such game here');
    const b = await busy(); if (b) throw Object.assign(new Error(t('store.err.notNow', {why: b})), {later: true});
    const from = String((rj(path.join(live, HAND), {}) || {}).from || ''), c = rj(path.join(live, 'ultra-game.json'), {}) || {}, name = c.name || (cur && cur.name) || id, own = [id, folder, String(c.id || '').replace(/-public$/, ''), from && (rj(path.join(TAKE.DRIVE(), path.basename(from), '.library.json'), {}) || {}).id].filter(x => x && ID.test(x)); let n = 1, kept = null;
    if (OS && (!cur || cur.preload)) {
      try { if (from || !again(id, c.version)) kept = await TAKE.keepFiles(live, {from}); } catch (e) { if (e.kind) { log(id, 'stays:', e.message, e.detail || ''); throw stays(e, name); } throw e; }   // i18n-ok
      TAKE.drop(L.site, folder); if (cur && cur.before) drop(cur.before); }
    else { const d = gameDir(id), man = rj(path.join(d, '.ultra-store.json'), null); if (OS && !again(id, cur.version)) try { kept = await TAKE.keepFiles(live); } catch (e) { if (e.kind) throw stays(e, name); throw e; }
      if (L.links) { try { if (fs.lstatSync(live).isSymbolicLink()) fs.unlinkSync(live); } catch {} } n = removeTree(d, man); if (cur.before) drop(cur.before); if (OS && fs.existsSync(live)) TAKE.drop(L.site, folder); }
    setInstalled(id, null); freeBig(); if (OS) TAKE.setOff(L.state, own); scan(); job = {phase: 'done', game: id, pct: 100, msg: 'Removed (saves kept)'}; log(id, 'removed', kept ? '(its files are in the games drive .removed)' : '', 'saves kept in', path.join(savesDir(), folder)); roomCheck();   // i18n-ok
    checkin().catch(() => {}); return {ok: true, files: n, kept: kept ? path.basename(kept) : null, savesKept: fs.existsSync(path.join(savesDir(), folder))}; }

  // ---------- cloud saves: the game's state folder as one JSON bundle ----------
  // the saves of the profile now playing (settings/profiles.mjs). They go to the account from the game itself (ultra_account.mjs cloudApi); the older road, whole folders to /api/saves, is gone (26 Dec 2026)
  const savesDir = () => PROFILES.savesRoot(L.state, PROFILES.active(L.state));

  // ---------- check-in and the look ----------
  async function checkin() {
    const inst = {}, log = {}; for (const [g, x] of Object.entries(installed())) inst[g] = {version: x.version, ok: true, faults: faultsOf(g, log)};
    return api('/api/checkin', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({device: L.device, platform: platform(), installed: inst, storage: {used: used(), free: free()}})}); }   // (faults: how often a game went wrong is about play, so 0 with reports off or where a child plays)
  function faultsOf(g, had = {}) { if (!privacy(L.state).reports || !mayTell(L.state)) return 0;   // the runtime's own log lines for this game since the last check-in (telemetry reads the same logs; had: their ends, read once for all games)
    const logs = L.logs || (L.kind === 'ultra' ? ['/root/ultra-run.log'] : [path.join(HERE, 'log.txt')]); let n = 0;
    for (const f of logs) { try { const t = had[f] ??= fileEnd(f, 400000); const re = new RegExp('\\b' + g.replace(/[.]/g, '\\.') + '\\b[^\\n]*FAULT|FAULT[^\\n]*\\b' + g.replace(/[.]/g, '\\.') + '\\b', 'g'); n += (t.match(re) || []).length; } catch {} }
    const seen = rj(path.join(S, 'faults-seen.json'), {}) || {}; had.quiet ??= !seen._at || PROFILES.kidsAt(L.state, seen._at);   /* (Kids was on since the last check-in, or it is not known: counted as seen, never sent) */
    const d = had.quiet ? 0 : Math.max(0, n - (seen[g] || 0)); seen[g] = n; seen._at = Date.now(); try { wj(path.join(S, 'faults-seen.json'), seen); } catch {} return d; }
  // ---------- A GAME'S NEW VERSION (25 Dec 2026 ----------
  // Looked for when Wi-Fi comes up, at the start, on every return to the menu and every 15 minutes there (ultra_sync.mjs), and put on at once. Never while a game runs: the download waits when one starts and goes on when it is left.
  // On a phone's hotspot, or with automatic updates off, nothing is fetched unasked: the menu shows one card with the size, on return to it and on opening the game. What the player said yes to is finished, whatever the network says later (asked.json)
  const ASKED = path.join(S, 'asked.json'), askedV = () => rj(ASKED, {}) || {}, noteAsked = (g, v) => { const a = askedV(); if (v) a[g] = v; else if (!(g in a)) return; else delete a[g]; wj(ASKED, a); };
  const newer = () => { const inst = installed(), sys = systemGames(), bad = badV(); return ((lastCat && lastCat.games) || []).filter(e => inst[e.id] && !inst[e.id].coming && !sys.has(e.id) && !e.needsSystem && isUpdate(inst[e.id], e.version, e.id) && bad[e.id] !== e.version); };
  /** nothing is fetched unasked: automatic updates are off, or the network counts data */
  const askFirst = () => !autoUpdateOn(L.state) || network().metered;
  // fixed lines for whoever reads the log of a run on a real console, once per version and reason
  const told = new Set(), tell = (g, v, what) => { const k = g + v + what; if (!told.has(k)) { told.add(k); log('game update:', g, v, what); } };   // i18n-ok
  const heldBy = () => !autoUpdateOn(L.state) ? 'off' : askFirst() || !network().ok ? 'net' : 'battery';
  // what one would really fetch (files that did not change are taken from the copy that is here, and what has arrived stays), and the room it lacks
  const GET = new Map();
  async function sizeUp(u) { const k = u.id + '@' + u.version, from = (installed()[u.id] || {}).version, kk = k + '<' + from; if (!GET.has(kk)) { const sg = await api('/api/pkgsig/' + u.id + '/' + u.version + '?device=' + encodeURIComponent(L.device)), p = JSON.parse(String(sg.manifest)), old = (rj(path.join(gameDir(u.id), '.ultra-store.json'), null) || {}).files || {}; GET.set(kk, {files: Object.entries(p.files).filter(([r, f]) => !(old[r] && old[r].sha256 === f.sha256)), total: p.size, all: p.files, big: new Map([...places(p.files, {on: bigOn()}).big].map(r => [r, p.files[r].sha256]))}); }
    const m = GET.get(kk), d = path.join(S, 'incoming', k), at = r => { for (const q of [path.join(d, r), ...(m.big.has(r) ? [fileOf(BIGD, m.big.get(r))] : [])]) for (const x of ['', '.part']) try { return fs.statSync(q + x).size; } catch {} return 0; }, kept = Object.values(stored()).reduce((n, x) => n + (x.before ? dirSize(path.join(S, x.before.dir)) : 0), 0);
    const room = roomOf(u.id, u.version, m.total, kept, m.all); return {get: m.files.reduce((n, [r, f]) => n + Math.max(0, f.size - at(r)), 0), need: room.ok ? 0 : room.need}; }
  const cardOf = async u => { const z = await sizeUp(u).catch(() => ({get: u.size || 0, need: 0})); return {id: u.id, name: u.name, version: u.version, news: String(u.changelog || ''), news_es: String(u.changelog_es || ''), ...z}; };
  const within = (p, ms) => Promise.race([p.catch(() => null), new Promise(r => { const x = setTimeout(r, ms, null); x.unref && x.unref(); })]);
  /** opening a game: its new version, or null at once: none, no Wi-Fi, no answer within a second */
  const opening = g => within((async () => { if (!ID.test(g) || !network().up) return null; await catalog('lately'); const u = newer().find(x => x.id === g); return u ? cardOf(u) : null; })(), 900);
  /** the menu is back: what to ask about. On Wi-Fi with automatic updates on they are on their way already, and only one that lacks room is named */
  async function waiting() { if (!network().up) return []; try { await catalog('lately'); } catch { return []; } const ask = askFirst(), a = askedV(); const l = []; for (const u of newer()) { const x = await cardOf(u); if (a[u.id] !== u.version || x.need) l.push(x); } return ask ? l : l.filter(x => x.need); }
  /** one word for the menu that stands there: which new versions wait for a yes ('' is none). By the list that is here, no network, looked at every few seconds at most */
  let asksAt = -1e9, asksWas = ''; const asksNow = () => { const n = performance.now(); if (n - asksAt > 4000) { asksAt = n; const a = askedV(); asksWas = network().up && askFirst() ? newer().filter(u => a[u.id] !== u.version).map(u => u.id + ' ' + u.version).sort().join(', ') : ''; } return asksWas; };
  // a player's press comes before what the console does by itself: that stops where it is, and goes on after it
  let looking = null, loading = null, lookWhy = 'look'; const asks = [], nap = ms => new Promise(r => setTimeout(r, ms)), jobNow = () => asks.length && !LOADS.includes(job.phase) ? {phase: 'starting', game: asks[0].g, pct: 0} : job;
  function askFor(g, why = 'install') { if (!ID.test(g)) throw new Error(t('store.err.badGame')); NOTES.free(g); if (FAILED && FAILED.id === g) FAILED = null; const w = SOON.get(g); if (w) clearTimeout(w.t); if (asks.some(x => x.g === g) || LOADS.includes(job.phase) && job.game === g) { const u = newer().find(x => x.id === g); if (u) noteAsked(g, u.version); return; } NOTES.want(g, {why}); asks.push({g, why}); if (asks.length === 1) serveAsks(); }
  async function serveAsks() { while (asks.length) { const {g, why} = asks[0], was = LOADS.includes(job.phase) ? {g: job.game, why: job.why} : null;
      if (was) { halt = was.g; await Promise.resolve(loading).catch(() => {}); halt = ''; if (!BYSELF.has(was.why) && !(job.phase === 'done' && job.game === was.g)) asks.push(was); }
      job = {phase: 'starting', game: g, pct: 0}; await catalog(true).catch(() => {}); if (NOTES.held(g)) { job = {phase: 'idle'}; asks.shift(); continue; }   /* (paused before its first byte) */
      try { const u = newer().find(x => x.id === g); if (u) noteAsked(g, u.version); await run(() => installAny(g, why)); SOON.delete(g); NOTES.unwant(g); } catch (e) { log(g, e.message); if (!halt && !NOTES.held(g) && (e.later || job.phase === 'failed')) later(g, why, e); } asks.shift(); } }
  // ---------- DOWNLOADS (29 Dec 2026, ultra_downloads.mjs; ----------
  // A game that was asked for and stopped is tried again by itself, quietly: after 1, 2, 5 and 15 minutes, and at once when a look finds the Wi-Fi back. Only then is the person told, once (FAILED). Without Wi-Fi nothing is counted: it waits for it. No room is said at once, for only a person can make some, and it goes on by itself once there is enough. What was asked for is written down (NOTES.want), so a power cut forgets nothing
  const SOON = new Map(); let FAILED = null; function later(g, why, e) { const k = plainError(e.message); if (k === 'space') { NOTES.want(g, {why, all: e.needTotal || 0, ...(e.drive ? {drive: true} : {})}); return; } if (/refused|not offered|needs system/.test(e.message)) { NOTES.unwant(g); return; } const n = (SOON.get(g) || {n: 0}).n, set = opt.again || AGAIN; if (!network().up) { SOON.set(g, {n, why, waits: true}); job = {phase: 'waiting', game: g, pct: 0, soon: true}; log(g, 'waits for the Wi-Fi'); return; } if (n >= set.length) { SOON.delete(g); FAILED = {id: g, name: nameIt(g)}; return; } const ms = Math.max(set[n], ROAD.wait(g)), x = setTimeout(() => askFor(g, why), ms); x.unref && x.unref(); SOON.set(g, {n: n + 1, why, t: x, waits: true}); job = {phase: 'waiting', game: g, pct: 0, soon: true}; log(g, 'is tried again in', Math.round(ms / 6e3) / 10, 'min'); }   // i18n-ok
  const againNow = () => { for (const [g, w] of SOON) if (w.waits && !ROAD.wait(g) && !asks.some(x => x.g === g)) { w.waits = false; askFor(g, w.why); }
    for (const w of NOTES.wants()) if (!NOTES.held(w.id) && !SOON.has(w.id) && !(FAILED && FAILED.id === w.id) && !asks.some(x => x.g === w.id) && !(LOADS.includes(job.phase) && job.game === w.id) && lacks(w) <= 0) askFor(w.id, w.why); };
  /** the room still missing for one that found none, in bytes */ const lacks = w => { if (!(w.all > 0)) return 0; const f = w.drive ? (driveRoom(0, {dir: path.dirname(path.dirname(BIGD))}) || {}).free : usable(roomDir(), {keep: 0}); return f == null ? 0 : Math.max(0, w.all - f); };
  /** a game's name, never its id: '' when nobody knows it (the menu says Game) */ const nameIt = g => (inCat(g) || {}).name || (installed()[g] || {}).name || (MG.state().games[g] || {}).name || ((MG.state().mine || []).find(m => m.id === g) || {}).name || '';
  const SRING = systemRing(), onNow = g => LOADS.includes(job.phase) && job.game === g;
  /** what waits its turn or is paused, for the tiles: {id, pct, paused} */ const queued1 = () => { const p = NOTES.paused().filter(h => !onNow(h.id)).map(h => ({id: h.id, pct: h.pct || 0, got: h.got || 0, all: h.size || 0, paused: true})), l = [...asks.map(x => x.g), ...[...SOON].filter(([, w]) => w.waits).map(([g]) => g)].filter((g, i, a) => !onNow(g) && a.indexOf(g) === i && !p.some(h => h.id === g)); return [...p, ...l.map(id => ({id, pct: 0}))]; };
  function downloads() { const s = SYS.live ? SYS.live() : null, g = gameNow(), st = SYS.status ? SYS.status() : {}, last = (SYS.state() || {}).last, now1 = [], sizeOf1 = id => (inCat(id) || {}).size || 0; if (!s) SRING(null);
    if (g) now1.push({id: g.id, name: nameIt(g.id), step: g.step, pct: g.pct, got: g.got || 0, size: g.size || 0, left: g.sub || '', wait: g.wait || ''}); if (s && !s.full) now1.push({id: 'system', name: '', version: s.version || '', step: s.step, pct: SRING(s), got: s.got || 0, size: s.size || 0, left: s.step === 'loading' ? s.sub || '' : '', wait: s.wait || '', fixed: s.step !== 'loading'});
    const next = queued1().map(q => ({id: q.id, name: nameIt(q.id), size: q.all || sizeOf1(q.id), got: q.got || 0, pct: q.pct, paused: !!q.paused})); for (const e of Object.values(MG.state().games || {})) if (['queued', 'waiting', 'downloading'].includes(e.phase) && !(g && g.id === e.id) && !next.some(x => x.id === e.id)) next.push({id: e.id, name: nameIt(e.id), size: sizeOf1(e.id), pct: 0, paused: false}); else if (e.phase === 'full' && !next.some(x => x.id === e.id)) next.push({id: e.id, name: nameIt(e.id), size: sizeOf1(e.id), pct: 0, paused: false, wait: 'room', need: e.need || 0});
    for (const w of NOTES.wants()) if (w.all > 0 && !(g && g.id === w.id) && !next.some(x => x.id === w.id)) next.push({id: w.id, name: nameIt(w.id), size: sizeOf1(w.id), pct: 0, paused: false, wait: 'room', need: lacks(w)}); if (!g && !s && next.length) { const n = network(), w = !n.up ? 'net' : ''; if (w) for (const x of next) if (!x.paused && !x.wait) x.wait = w; }   /* (why nothing moves: the same word on each) */
    if (!s && st.state === 'available' && st.stop) next.unshift({id: 'system', name: '', version: st.version || '', size: st.size || 0, pct: 0, paused: true}); else if (!s && st.state === 'held') next.unshift({id: 'system', name: '', version: st.version || '', size: st.size || 0, pct: 0, paused: false, wait: st.why || 'net', need: st.need || 0, fixed: true});
    const today = NOTES.today(); if (last && last.at && dayOf(Date.parse(last.at) || +last.at) === dayOf(Date.now())) today.push({id: 'system', name: '', version: last.version || '', at: Date.parse(last.at) || +last.at, from: last.from || ' '}); return {now: now1, next, today: today.sort((a, b) => b.at - a.at)}; }
  /** pause: it stops where it is, over a restart too. go: on from the byte it had. cancel: off the list, and what had arrived goes; a game that is here keeps the version it has */
  async function downloadDo(what, g) { if (g === 'system') return SYS.press ? SYS.press(what === 'go' ? 'get' : 'stop') : {ok: false}; if (!ID.test(g)) return {ok: false}; if (what === 'go') { askFor(g); return {ok: true}; } if (what !== 'pause' && what !== 'cancel') return {ok: false};
    const l = gameNow(), mine1 = l && l.id === g ? {pct: l.pct, got: l.got, size: l.size} : {}, i = asks.findIndex(x => x.g === g), w = SOON.get(g), cur = installed()[g]; if (w) { clearTimeout(w.t); SOON.delete(g); } if (what === 'cancel') NOTES.unwant(g); NOTES.hold(g, {...mine1, v: (inCat(g) || {}).version || ''}); if (i > 0) asks.splice(i, 1); await stopLoading(g); if (what === 'pause') return {ok: true};
    noteAsked(g, null); if (cur && !cur.coming) NOTES.hold(g, {v: (inCat(g) || {}).version || '', skip: true}); else { NOTES.free(g); if (cur) await run(() => remove(g)); else { SET.off(g); TAKE.setOff(L.state, [g]); setTile(L.state, g, null); } }
    try { for (const n of fs.readdirSync(path.join(S, 'incoming'))) if (n.startsWith(g + '@')) drop({dir: path.join('incoming', n), was: {preload: true}}); freeBig(); } catch {} return {ok: true}; }
  /** an update replaces: half a download of a version nobody offers any more, a copy that came wrong, an older version that is not the one to go back to. Only the Store's own folders, never a save, never a folder somebody put there by hand (adopted) */
  function tidy() { const all = stored(), keep = new Set(Object.values(all).filter(x => x.before).map(x => path.join(S, x.before.dir))), list = d => { try { return fs.readdirSync(path.join(S, d)); } catch { return []; } }, of = n => { const m = /^([\w.-]+)@(.+)$/.exec(n); return m ? {g: m[1], v: m[2]} : null; }, cat = (lastCat && lastCat.games) || [], bad = badV(); let bytes = 0;
    const go = (...p) => { const dir = path.join(...p), n = dirSize(path.join(S, dir)); try { drop({dir, was: {preload: true}}); bytes += n; } catch (e) { log('stays for now:', dir, e.message); } };   // i18n-ok
    for (const n of list('incoming')) { const x = of(n), e = x && cat.find(c => c.id === x.g), i = x && all[x.g] || {}; if (e && (e.version !== x.v || bad[x.g] === x.v || i.version === x.v && !i.coming)) go('incoming', n); }
    for (const n of list('failed')) if (of(n)) go('failed', n); for (const n of list('old')) if (of(n) && !keep.has(path.join(S, 'old', n))) go('old', n);
    if (L.links) for (const n of list('games')) { const x = of(n), p = path.join(S, 'games', n), i = x && all[x.g]; if (!i || i.version === x.v || keep.has(p)) continue; let live = ''; try { live = fs.realpathSync(path.join(L.site, at(x.g))); } catch { continue; } if (live !== fs.realpathSync(p)) go('games', n); }
    freeBig(); if (bytes) log('older versions taken off the card:', Math.round(bytes / 1e6), 'MB'); return bytes; }   // i18n-ok
  const twice = new Map(), noteBad = (g, v, e) => { if (!v || !e.checksum && !/checksum differs|refused|staged copy differs|installed copy differs/.test(e.message)) return false; const b = badV(); b[g] = v; wj(BV, b); return true; };
  const SET = makeSet({state: L.state, api, log, number: opt.number});   // ("comes with every game": ultra_set.mjs)
  /* the games this console comes with, one at a time, after every update of what is here. ONLY ON THE CHARGER and never on a connection that costs (25 Dec), never during play, and only while there is room. It hangs on the looks
     there are, the one asleep on the charger included, and has no clock of its own. Cut off, it goes on at the next look with the same game from the byte it had: what has arrived lies in incoming/<game>@<version> */
  async function setLook() { if (!OS && !opt.number) return []; const came = [], not = new Set(NOTES.paused().map(h => h.id)); await SET.ask(); if (!SET.games().length) return came;
    for (;;) { while (asks.length || LOADS.includes(job.phase)) await nap(300); if (await (opt.busy || busy)() || holdReason(L.state) || !power().charging || !lastCat) break; const g = SET.next(Object.keys(installed()), lastCat.games.filter(x => !x.needsSystem && !tooBig(x.id, x.version) && badV()[x.id] !== x.version).map(x => x.id), not); if (!g) break; not.add(g);
      try { const r = await run(() => install(g, 'set')); if (r.ok) came.push(g); } catch (e) { if (asks.length) { not.delete(g); continue; } log(g, 'did not come this time:', e.message); if (plainError(e.message) === 'space' || !network().up) break; } }   // i18n-ok
    return came; }
  const gamesLook = (why = 'look') => looking || (looking = lookOnce(why).finally(() => { looking = null; }));
  async function lookOnce(why) { if (await (opt.busy || busy)()) return {skipped: 'play'}; if (!network().up) return {skipped: 'net'};
    try { await catalog(true); await state(); } catch (e) { log('new versions: no answer:', e.message); return {answered: false}; }   // i18n-ok
    againNow(); if (!asks.length && !LOADS.includes(job.phase)) tidy(); const done = [], tried = new Set(), room = [], inst = installed(); lookWhy = why; for (const u of newer()) tell(u.id, (inst[u.id] || {}).version + ' -> ' + u.version, 'found');
    for (;;) { while (asks.length || LOADS.includes(job.phase)) await nap(300); if (await (opt.busy || busy)()) { for (const x of newer()) if (!tried.has(x.id)) tell(x.id, x.version, 'waits: play'); break; } const a = askedV(), hold = holdReason(L.state), l = newer().filter(x => !tried.has(x.id) && !NOTES.held(x.id, x.version)); if (hold) for (const x of l) if (a[x.id] !== x.version) tell(x.id, x.version, 'waits: ' + heldBy());   // i18n-ok
      const u = l.find(x => !hold || a[x.id] === x.version && network().up); if (!u) break; tried.add(u.id);
      try { const r = await run(() => install(u.id, a[u.id] === u.version ? 'asked' : 'auto-update')); if (r.ok) done.push(u.id); }
      catch (e) { if (asks.length) { tried.delete(u.id); continue; } log(u.id, u.version, 'did not go on this time:', e.message); if (plainError(e.message) === 'space') { room.push(u.id); tell(u.id, u.version, 'waits: room'); } const k = u.id + '@' + u.version, n = (twice.get(k) || 0) + 1; twice.set(k, n); if (n > 1 && noteBad(u.id, u.version, e)) log(u.id, u.version, 'came wrong twice: left out until a newer one'); } }   // i18n-ok
    for (const u of newer()) await sizeUp(u).catch(() => {});   // (sized now, so the card is there at once when the game is opened)
    const came = await setLook().catch(e => { log('the games it comes with:', e.message); return []; });   // i18n-ok
    // a game newly in My games comes at the same moments, by the pass it always had (ultra_mygames.mjs)
    await MG.pass(true).catch(e => log('my games:', e.message)); return {answered: true, why, done, room, ...(came.length ? {came} : {})}; }   // i18n-ok
  // ---------- play reports and ratings (ultra_play.mjs queues them in state/_play/queue): sent in batches, removed once stored ----------
  async function sendPlay() {
    const files = queued(L.state); if (!files.length || !mayTell(L.state)) return {sent: 0};   // (Kids is on: what a grown-up's play left here waits until the console is open again)
    const pv = privacy(L.state); let sent = 0, gone = false;
    for (let i = 0; i < files.length; i += 40) { const part = files.slice(i, i + 40), items = [];
      for (const f of part) { const x = toSend(L.state, rj(f), pv); if (x) items.push(x); }   // (the switches, and a child's, as they are now: ultra_play.mjs toSend)
      // (crash reports go to the one public intake, the same one the live agent posts to; play reports and ratings to the store)
      for (const cr of items.filter(x => x.kind === 'crash')) { const r = await fetch(CRASH_URL, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({device: L.device, ...cr, message: String(cr.error || cr.message || 'crash').slice(0, 2000)}), signal: AbortSignal.timeout(20000)});
        if (!r.ok && r.status !== 404) throw new Error('crash intake ' + r.status); }
      items.splice(0, items.length, ...items.filter(x => x.kind !== 'crash'));
      if (items.length && !gone) try { await api('/api/play', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({items}), timeout: 20000}); sent += items.length; } catch (e) { if (e.status !== 404) throw e; gone = true; log('play reports: nobody takes them, thrown away'); }   // i18n-ok (404: not kept and not tried again every ten minutes)
      for (const f of part) { try { fs.unlinkSync(f); } catch {} } }
    if (sent) log('play reports sent:', sent); return {sent}; }   // i18n-ok
  let ticking = false;
  async function tick(why = 'look') { langFromSettings(process.env.ULTRA_SETTINGS || path.join(L.state, 'settings.json'));   // the look (ultra_sync.mjs says when): check in, the games, then the system. (Saves go to the account from the game itself: ultra_account.mjs)
    if (ticking) return; ticking = true; let answered = true;
    try { if (await busy()) { lastBusyAt = Date.now(); return; }
      // every step on its own (19 Dec): the check-in had no answer on r36sgames.com, and nothing after it ever ran, the system update included
      let r = {}; try { r = await checkin() || {}; } catch (e) { log('check-in waits:', e.message); }   // i18n-ok
      // the games first: a new version of one is small and wanted now, the system's can take an hour
      await rest();   // (a game that was asked for and is not whole yet: whatever the switch for updates says)
      const games = await gamesLook(why), online = games.answered !== false;
      try { await inbox(); } catch (e) { log('sent items:', e.message); }   // i18n-ok
      try { await sendPlay(); } catch (e) { log('play reports wait:', e.message); }   // i18n-ok
      // the system (ultra_update.mjs): fetched and written to the spare side; it starts when the player says so
      let sys = true; try { await SYS.tick(r.system); } catch (e) { sys = false; answered = online; log('system update:', e.message); }   // i18n-ok
      // a newer menu, by the same switch as every update that nobody pressed for (ultra_live_menu.mjs). It is taken at the menu's next start (pack/launcher.mjs), so nothing is seen of it now
      if (OS && !askFirst() && !halted()) { const M = await import('./ultra_live_menu.mjs').catch(() => null); if (M) await M.look({here: HERE, log, stop: () => !network().up, room: free, ...(process.env.ULTRA_MENU_FEED ? {feed: process.env.ULTRA_MENU_FEED} : {}), ...(process.env.R36_MENU_STORE ? {store: process.env.R36_MENU_STORE} : {})}); }
      // (one line for every look, on this console only: a look that found nothing said nothing, and nobody could show when it had looked)
      const s = SYS.able && SYS.able() ? SYS.state() : null; log('looked (' + why + '):', !online || !sys ? 'nobody answered' : [...(games.done || []), ...(games.came || [])].length || s && s.update ? 'something new' : 'nothing new');   // i18n-ok
    } catch (e) { log('tick:', e.message); } finally { ticking = false; } return answered; }

  // ---------- Send to my R36 (15 Dec): what the owner sent from the website (r36sgames.com, /api/account/inbox.json) ----------
  // Fetched at every check-in and every 2 minutes, never while a game is played, never on a metered network, never on a low
  // battery (ultra_update.mjs). 404: the door is off, nothing said, asked again in 30 minutes; 503: the site is not signing yet,
  // nothing said, asked again in 10 minutes. An item is {id, kind: builder|community|game, name, url, bytes, sha256, device,
  // sentAt, manifest, sig}: manifest is the exact JSON string the site signed, sig its ed25519 signature (base64). Before a byte
  // is fetched: the signature by a PINNED site key (ultra_update.mjs SITE_SEND_KEYS; a key served by the site is never trusted),
  // and the manifest's id, kind, url, sha256, bytes and device equal the item's and this console's. Then the file is downloaded,
  // its sha256 and size checked, and by kind:
  //   game: the file is a store package ({manifest, sig} as /api/pkgsig, files beside it): the store's own signed install;
  //   builder, community: a zip with index.html is a game folder (GAMES/<id>, the home menu's NEW list); any other zip or a
  //     single file goes into GAMES/library, as the Library's downloads.
  // Marked received (POST /api/account/received.json) only after a verified install; a refused item stays in the inbox, tried
  // again only when it changes (sent-bad.json). Arrivals show in /store/new (sent).
  const SENT = path.join(S, 'sent.json'), SBAD = path.join(S, 'sent-bad.json'), KINDS = new Set(['game', 'builder', 'community']);
  let inboxOffUntil = 0, inboxBusy = false;
  const libDir = () => process.env.ULTRA_LIBRARY_DIR || (fs.existsSync('/games') ? '/games/library' : path.join(path.dirname(S), 'library'));
  // A LIST THAT HAS NOT CHANGED COSTS NOTHING (29 Dec 2026): the website puts a mark (ETag) on it, the next look sends the mark back, and 304 means the one that is here is right. The mark and its list lie together in memory, for one door and one sign-in:
  // a new start asks for the whole list once. A website that sends no mark gets none back
  const KEPT = new Map(), LISTS = new Set(['/api/account/mygames.json', '/api/account/library']);
  async function site(p, init = {}) {
    const a = siteAuth(); if (!a) { KEPT.clear(); return {status: 0, j: null}; } const list = LISTS.has(p) && !init.method, k = list && KEPT.get(p), was = k && k.token === a.token && k.base === a.base ? k : null;
    const r = await fetch(a.base.replace(/\/$/, '') + p, Object.assign({}, init, {headers: Object.assign({authorization: 'Bearer ' + a.token}, init.body ? {'content-type': 'application/json'} : {}, was ? {'if-none-match': was.tag} : {}), signal: init.signal || AbortSignal.timeout(init.timeout || 10000)}));
    if (was && r.status === 304) return {status: 200, j: JSON.parse(was.text), after: 0, same: true};
    const j = await r.json().catch(() => null); if (r.status === 401 && j && j.error) { refuse(a.token); log('the website does not take this sign-in any more:', String(j.error).slice(0, 80)); }   // i18n-ok
    if (list) { const tag = r.headers.get('etag'); if (r.status === 200 && j && tag) KEPT.set(p, {tag, token: a.token, base: a.base, text: JSON.stringify(j)}); else if (r.status === 200 || r.status === 401 || r.status === 403) KEPT.delete(p); }
    return {status: r.status, j, after: +r.headers.get('retry-after') || 0}; }   // (after: "come back in so many seconds")
  // Per-console status (17 Dec): the account page and the desktop app show this console's OS version, its games and when it last
  // checked in. Posted with a sync and when something changed (POST /api/account/status.json); never on a clock, never with the screen off (25 Dec 2026).
  // model (28 Dec 2026): a console that signed in as "R36 Ultra" and is none says so here, and the account's list is put right with no new sign-in. Only what the card says, never a guess
  let lastStatus = {at: 0, body: '', said: ''}; const MODEL = modelIn(undefined, null);
  async function status() {
    const games = Object.entries(installed()).map(([id, v]) => ({id, version: typeof v === 'string' ? v : (v && v.version) || null}));
    // (18 Dec) playing {game, fps} while a game runs (state/_playing.json, fresh in the last 15 s), else null
    const pl = rj(path.join(L.state, '_playing.json'), null), kid = PROFILES.isKid(L.state), playing = pl && pl.game && privacy(L.state).reports && mayTell(L.state) && Date.now() - (+pl.at || 0) < 15e3 ? {game: String(pl.game), fps: +pl.fps || 0} : null;
    const name = kid ? '' : nameIn();   /* (28 Dec 2026: every console was "R36" at the website. The name this one has on the network; one that signed in before is put right here) */
    const body = JSON.stringify({os: osVersion() || platform() || null, games, playing, ...(MODEL ? {model: MODEL} : {}), ...(name ? {name} : {}), ...(kid ? {kid: true} : {})});   /* (kid: a child is playing, so the site writes down nothing of it. No name, no age, no number) */
    const said = JSON.stringify({games, playing: playing && playing.game, kid, os: osVersion(), name}); if (said === lastStatus.said) return;   /* (only when a game was put on, taken off, opened or left: no clock, and not for every change of its pictures a second) */
    try { const r = await site('/api/account/status.json', {method: 'POST', body}); if (r.status === 200) lastStatus = {at: Date.now(), body, said}; }
    catch (e) { log('status not posted:', e.message); } }
  async function inbox(force = false) {
    if (inboxBusy || (!force && Date.now() < inboxOffUntil)) return {skipped: true};
    const b = await busy(); if (b) return {skipped: b};
    const n = network(); if (!n.ok) return {skipped: n.why}; const pw = power(); if (!pw.ok) return {skipped: 'battery'};
    inboxBusy = true; const done = [];   // (the removes are the sync's own step, before this one: done here too, one marked in this very sync went at once and Undo was only a word)
    try {
      const r = await site('/api/account/inbox.json'); if (!r.status) return {skipped: 'not paired'};
      if (r.status === 404) { inboxOffUntil = Date.now() + 30 * 60e3; return {off: true}; }
      if (r.status === 503) { inboxOffUntil = Date.now() + 10 * 60e3; return {notSigning: true}; }
      if (r.status !== 200 || !r.j || !Array.isArray(r.j.items)) throw new Error('inbox ' + r.status);
      for (const it of r.j.items) {
        if (!it || !/^[a-z0-9]{6,30}$/.test(String(it.id))) continue;
        const bad = rj(SBAD, {}) || {}, mark = 'no:' + String(it.sig || '') + String(it.sha256 || ''); if (bad[it.id] === mark) continue;
        if (await busy()) break;
        try { const got = it.kind === 'remove' ? removeNote(it) : await receive(it); const ok = await site('/api/account/received.json', {method: 'POST', body: JSON.stringify({id: it.id})});
          if (ok.status !== 200) log('sent item', it.id, 'installed; received not taken yet:', ok.status);
          const list = rj(SENT, []) || []; list.unshift(Object.assign({id: it.id, name: String(it.name || ''), at: Date.now()}, got)); wj(SENT, list.slice(0, 30)); done.push(it.id); }
        catch (e) { log('sent item', it.id, String(it.name || ''), 'not installed:', e.message); if (/^refused/.test(e.message) || e.checksum) {   /* (given up only when it can never be right: refused, or a wrong sum. All else is tried at the next sync: a site that was busy, no room, a game being played. 26 Dec 2026: anything but the English "not now" was final, and what a person sent never came) */
          bad[it.id] = mark; wj(SBAD, bad); } } }
      await status();   // after the items, so what just arrived is in it
    } finally { inboxBusy = false; }
    return {done}; }
  // ---------- signing in (15 Dec): the Store's Sign in and Settings > Account ----------
  // ?start=1 asks the site for a code (POST /api/pair/start {name, model}): {code, pair, verification_uri, verification_uri_complete,
  // interval, expires_in}. The page gets the code and the two addresses only; the pair secret and the token stay in this process and
  // the account file. Every call after that (the page asks about once a second) polls the site at most once per its interval
  // (POST /api/pair/poll) and says pending, approved, denied or expired; approved saves the token (ultra_account.mjs sitePoll) and
  // checks the inbox at once, so anything already sent arrives. The site is ULTRA_SITE_URL (tests), else https://r36sgames.com
  // (never the family hub of the older pairing).
  let signin = null;
  const siteBase = () => (process.env.ULTRA_SITE_URL || 'https://r36sgames.com').replace(/\/$/, '');
  const signinView = () => { const me = siteSignedIn();
    if (!signin || signin.status === 'approved' && !me) { const again = me ? null : siteAgain(); return {status: me ? 'signed-in' : again ? 'again' : 'none', account: (me || again || {account: ''}).account}; }   // (again: the website does not take it any more)
    const left = Math.max(0, Math.round((signin.until - Date.now()) / 1000));
    return {status: signin.status, code: signin.code, uri: signin.uri, uriComplete: signin.uriComplete, left, account: signin.account || (me ? me.account : ''), error: signin.error || '', quiet: signin.status === 'pending' && Date.now() - signin.heard > beat(signin) + 10e3}; };   // (quiet: the website has not answered for a while; the page says so)
  // THE CODE OUTLIVES THE PAGE (27 Dec 2026, flow 13): leaving Sign in keeps it, coming back shows the same one (New code: fresh), and this process asks the site by itself until it is answered or over
  // A NEW CODE IN ITS PLACE leaves the one before good until it ends (at first start the code on the screen renews itself): a phone that opened it is let in
  // HOW OFTEN (28 Dec 2026): the website's own 5 s for the first three minutes of a page somebody has just opened, then every 15 s, and the code before it every 30 s. A console left standing on the page asked 1,440 times an hour
  const beat = s => s.every * (before.includes(s) ? 6 : s.renewed || Date.now() - s.from > 36 * s.every ? 3 : 1);
  // A SLOW LINK (28 Dec 2026, a Pi whose answers took up to 6.4 s): one question at a time, whoever asks; a code that ran out while the website could not be heard is asked for LATE more, and a yes counts whenever it comes
  const LATE = 120e3, open = o => o.until + (o.missed ? LATE : 0) > Date.now();
  let before = [], asker = null, polling = false, starter = null; const askOn = () => { clearTimeout(asker); if (!signin || signin.status !== 'pending' && !before.some(open)) return; asker = setTimeout(() => { signinPoll().then(askOn, askOn); }, Math.max(1000, beat(signin))); if (asker.unref) asker.unref(); };
  // (Brief 1) the QR is the way in
  const signinStart = (fresh = false) => starter ||= startNow(fresh).finally(() => { starter = null; });   /* (the page asks again every few seconds: never two codes at once) */
  async function startNow(fresh) { follow(); if (!fresh && signin && signin.status === 'pending' && signin.until - Date.now() > 30e3) return signinView(); const base = siteBase(); if (fs.existsSync(OFFKEY)) await Promise.race([tellOut(), nap(4000)]);   /* (the one who was here before is off first) */ const was = signin && signin.status === 'pending' && signin.until > Date.now() ? signin : null; if (!was) signin = {status: 'starting', base};
    try { const r = await siteStart(base); if (!r || !r.pair || !r.code) throw new Error('the site gave no code');
      signin = {status: 'pending', base, pair: String(r.pair), code: String(r.code), uri: String(r.verification_uri || base + '/setup/'),
        uriComplete: String(r.verification_uri_complete || base + '/setup/?code=' + encodeURIComponent(r.code)), every: Math.max(0, Number(r.interval ?? 5)) * 1000, next: 0, from: Date.now(), heard: Date.now(), missed: 0, renewed: !!was,
        until: Date.now() + Math.max(1, Number(r.expires_in ?? 600)) * 1000};
      before = [...before, ...(was ? [was] : [])].filter(open).slice(-2); askOn(); log('sign-in: code shown, waiting for the website'); }
    catch (e) { if (was) signin = was; else { const early = (e.cause && e.cause.code) === 'CERT_NOT_YET_VALID'; signin = {status: early ? 'clock' : 'error', base, error: e.message, until: 0}; if (early) siteTime(base); } log('sign-in: no code:', e.message, (e.cause && e.cause.code) || ''); }
    return signinView(); }
  async function signinPoll() { const s = signin; if (!s) return signinView();
    if (s.status === 'pending' && Date.now() >= s.until) { s.status = 'expired'; if (open(s)) before = [...before, s]; log('sign-in: the code ran out'); }
    before = before.filter(open); if (polling || !/^(pending|expired|starting|error)$/.test(s.status)) return signinView(); polling = true;
    try { for (const o of [...(s.status === 'pending' ? [s] : []), ...before]) { if (Date.now() < o.next || o.gone) continue; o.next = Date.now() + beat(o); await signinAsk(o); if (!signin || signin.status === 'approved') break; } } finally { polling = false; }
    return signinView(); }
  async function signinAsk(s) { const old = before.includes(s);
    try { const r = await sitePoll(s.base, s.pair); s.heard = Date.now(); s.missed = 0; if (s.gone || r.status !== 'approved' && signin !== s && !(old && before.includes(s))) return;
      if (old && (r.status === 'denied' || r.status === 'expired')) before = before.filter(x => x !== s); else if (['approved', 'denied', 'expired'].includes(r.status)) { signin = s; before = []; s.status = r.status; s.account = r.account || ''; log('sign-in:', r.status); if (r.other) newAccount(); if (r.status === 'approved' && RUN) RUN.kick();
        if (r.status === 'approved') { inbox(true).catch(e => log('sent items after sign-in:', e.message)); MG.pass(true).catch(e => log('my games after sign-in:', e.message)); } } }
    catch (e) { s.missed++; s.next = Date.now() + beat(s); log('sign-in poll:', e.message); } }
  // THE CLOCK BEFORE THE CODE: a new console may stand on a date from before the website's certificate, and then no secure address opens. The network's time usually comes first (NTP); where a network lets none through, the date the
  // website itself says is taken, forwards only (timeset.py), and only while no network time has come. Nothing else is read from that answer
  let timeAsked = 0; const siteTime = base => { if (Date.now() - timeAsked < 10e3 && Date.now() >= timeAsked || fs.existsSync(process.env.R36_NTP_MARK || '/run/systemd/timesync/synchronized')) return; timeAsked = Date.now(); const q = https.request(base + '/', {method: 'HEAD', rejectUnauthorized: false, timeout: 8000}, r => { r.resume(); const at = Date.parse(r.headers.date || ''); if (!(at > Date.now())) return;
    execFile('python3', ['-B', process.env.ULTRA_TIMESET || '/usr/local/lib/r36/timeset.py', '--utc_time', String(at)], {timeout: 15e3}, (e, o) => log('sign-in: the time from the website:', e ? e.message : String(o).trim())); }); q.on('timeout', () => q.destroy()); q.on('error', () => {}); q.end(); };
  const forget = () => { for (const o of [signin, ...before]) if (o) o.gone = true; signin = null; before = []; };
  const signinCancel = () => { forget(); return signinView(); };
  // SIGN OUT takes the console off the account on the website too (27 Dec 2026): it stood in the account's list of devices for ever. Its own key takes off only itself. The key is gone from the account file at once; until the website has answered it waits in a file of its own, and is asked again at each start and each quarter of an hour
  const OFFKEY = path.join(L.state, '_signed_out.json'); let telling = null; const tellOut = () => telling ||= (async () => { const o = rj(OFFKEY); if (!o || !o.token) return; const r = await fetch(o.base.replace(/\/$/, '') + '/api/account/signoff.json', {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + o.token}, body: '{}', signal: AbortSignal.timeout(8000)});
    if (r.status === 200 || r.status === 401) { /* (off, or known no more: done. Anything else is asked again) */ const n = rj(OFFKEY); if (n && n.token === o.token) fs.rmSync(OFFKEY, {force: true}); } log('signed out: the website said', r.status); })().catch(e => log('signed out: the website is told later:', e.message)).finally(() => { telling = null; });
  setTimeout(tellOut, 20e3).unref(); setInterval(tellOut, 15 * 60e3).unref();
  const signinOut = () => { if (keyToTell(L.state)) setTimeout(tellOut, 0); forget(); signOut(); MG.out(); log('signed out on this console'); return signinView(); };
  // somebody else signs in: what waited for the account before (notes, its list, what this console still had to tell it) is not theirs. The games and the saves stay
  const newAccount = () => { MG.other(); for (const n of ['_queue.json', '_mylist.json', '_mygames.json', '_played.json', '_library_answer.json']) try { fs.unlinkSync(path.join(L.state, n)); } catch {} };
  // the item's signed manifest: who signed it, and that it is exactly this item for this console
  // A REMOVE NOTE (18 Dec, the MCP's remove_from_r36): {id, kind: 'remove', game, device, manifest, sig}, the site's signature over the
  // manifest as for every inbox item. Shown at once as a Remove from the console (the tile greyed "Removed", Undo on Y), and done at
  // the next sync unless undone: the Store's own remove, saves kept. state/_removing.json {games: {id: {at, by, note}}}.
  const RMF = () => path.join(L.state, '_removing.json'), removing = () => (rj(RMF(), {}) || {}).games || {};
  const setRemoving = f => { const g = removing(); f(g); wj(RMF(), {games: g}); return g; };
  function removeNote(it) {
    const why = checkSiteSigned(it.manifest, it.sig); if (why) throw new Error('refused: this item ' + why);
    let m; try { m = JSON.parse(it.manifest); } catch { throw new Error('refused: unreadable manifest'); }
    for (const k of ['id', 'kind', 'game', 'device']) if (String(m[k] ?? '') !== String(it[k] ?? '')) throw new Error('refused: the signed ' + k + ' differs');
    const me = siteDeviceId(); if (!me || m.device !== me) throw new Error('refused: sent to another console');
    const g = String(m.game || ''); if (!ID.test(g)) throw new Error('refused: bad game'); if (systemGames().has(g)) throw new Error('refused: part of the system');
    if (!installed()[g] && !fs.existsSync(path.join(L.site, g))) return {kind: 'remove', game: g, gone: true};
    if (Date.parse((installed()[g] || {}).at || '') > Date.parse(m.sentAt || '')) return {kind: 'remove', game: g, later: true};   // (put on here after it was sent: that is the newer word)
    setRemoving(x => { x[g] = {at: Date.now(), by: 'account', note: m.id}; }); log('remove note for', g, ': removed at the next sync unless undone'); return {kind: 'remove', game: g, pending: true}; }
  // a Remove made on the console whose Undo window is over is done now, not at the next sync: the room is there at once (Undo deletes the mark)
  const removeDue = () => { const due = Object.entries(removing()).filter(([, e]) => e.by === 'console' && e.at <= Date.now() - UNDO_MS);
    return due.length ? removePending(Math.max(...due.map(([, e]) => e.at)) + 1, 'console') : Promise.resolve(); };
  // the next sync: every remove marked before this pass and not undone is done now (the Store's remove keeps saves). One that cannot be done just now (another game loads, a game is played) stays marked and is done after: serve() looks every 3 seconds (26 Dec 2026: the mark went, the game stayed)
  async function removePending(before, by = null) { for (const [g, e] of Object.entries(removing())) { if (!(e.at < before) || (by && e.by !== by)) continue;
      try { await run(() => remove(g)); } catch (e2) { if (e2.later) continue; log('remove', g, e2.message); }
      setRemoving(x => { delete x[g]; }); } }
  /** SHARE over the cable: the signed package from the console at the other end, through the same signed install as the Store */
  async function receiveShare(g, from, port = process.env.R36_LINK_PORT || 8740) { if (!ID.test(g || '') || !/^10\.77\.0\.\d{1,3}$|^127\.0\.0\.\d{1,3}$/.test(from)) return {ok: false, error: 'bad request'};
    const base = 'http://' + from + ':' + port + '/v1/share/' + encodeURIComponent(g);
    const sg = await (await fetch(base, {signal: AbortSignal.timeout(10000)})).json(); job = {phase: 'starting', game: g, pct: 0};
    return run(() => installSigned(g, sg, null, (v, rel) => base + '/file/' + rel.split('/').map(encodeURIComponent).join('/'), 'share')); }
  function trusted(it) {
    const why = checkSiteSigned(it.manifest, it.sig); if (why) throw new Error('refused: this item ' + why);
    let m; try { m = JSON.parse(it.manifest); } catch { throw new Error('refused: unreadable manifest'); }
    const me = siteDeviceId();
    for (const k of ['id', 'kind', 'url', 'sha256', 'device']) if (String(m[k] ?? '') !== String(it[k] ?? '')) throw new Error('refused: the signed ' + k + ' differs');
    if (Number(m.bytes) !== Number(it.bytes) || !(Number(m.bytes) > 0)) throw new Error('refused: the signed size differs');
    if (!me || m.device !== me) throw new Error('refused: sent to another console');
    if (!KINDS.has(m.kind) || !/^[a-f0-9]{64}$/.test(String(m.sha256))) throw new Error('refused: unknown kind');
    return m; }
  function unzip(buf) {   // (the site's own reader, api/community/_folder.js: stored and deflated entries)
    let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65600); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) return null;
    const n = buf.readUInt16LE(e + 10), out = {}; let p = buf.readUInt32LE(e + 16), total = 0;
    for (let k = 0; k < n; k++) {
      const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
      const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8'); p += 46 + nl + xl + cl; if (name.endsWith('/')) continue;
      if (name.includes('..') || path.isAbsolute(name) || name.includes('\\')) throw new Error('refused: bad path in the zip: ' + name);
      if ((total += usize) > 200e6) throw new Error('refused: over 200 MB unpacked');
      const lo = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.subarray(lo, lo + csize);
      out[name] = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data) : null; if (!out[name]) throw new Error('refused: a zip packing this console cannot open'); }
    return out; }
  const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  async function receive(it) {
    const m = trusted(it), url = new URL(m.url); if (!/^https?:$/.test(url.protocol)) throw new Error('refused: bad address');
    const dir = path.join(S, 'incoming', 'sent-' + m.id); fs.mkdirSync(dir, {recursive: true});
    const name = decodeURIComponent(path.basename(url.pathname)) || 'item', file = path.join(dir, name.replace(/[^\w.-]/g, '_'));
    await download(url.href, file, m.bytes, m.sha256, () => {});   // (checksum differs: refused, nothing marked)
    if (fs.statSync(file).size !== m.bytes) { fs.unlinkSync(file); throw new Error('refused: size differs'); }
    const tidy = () => { try { fs.unlinkSync(file); } catch {} try { fs.rmdirSync(dir); } catch {} };
    if (m.kind === 'game') {   // a store package: our store key's signature or nothing
      let sg = null, g = ''; try { sg = JSON.parse(fs.readFileSync(file, 'utf8')); g = String(JSON.parse(String(sg.manifest)).id || ''); } catch {}
      if (!sg || !ID.test(g)) throw new Error('refused: this game is not a signed store package');
      if (systemGames().has(g)) throw new Error('refused: part of the system');
      const b = await busy(); if (b) throw new Error('not now: ' + b);
      const r = await run(() => installSigned(g, sg, null, (v, rel) => new URL(rel.split('/').map(encodeURIComponent).join('/'), url).href, 'sent'));
      if (!r.ok) throw new Error('not now: ' + (r.why || 'waiting'));
      tidy(); return {kind: 'game', game: g, version: r.version}; }
    // (a packed one waits until no game is open: it is unpacked in one go, up to 200 MB, and meanwhile this service would answer no game's question)
    { const h = fs.openSync(file), b4 = Buffer.alloc(4); fs.readSync(h, b4, 0, 4, 0); fs.closeSync(h); const b = b4.readUInt32LE(0) === 0x04034b50 && await busy(); if (b) throw new Error('not now: ' + b); }
    let files; try { files = unzip(fs.readFileSync(file)); } catch (e) { throw /^refused/.test(e.message) ? e : new Error('refused: this zip cannot be opened: ' + e.message); }
    if (files) {
      const names = Object.keys(files), tops = new Set(names.map(x => x.split('/')[0])), wrap = tops.size === 1 && names.every(x => x.includes('/')) ? [...tops][0] + '/' : '';
      let meta = {}; try { meta = JSON.parse(files[wrap + 'ultra-game.json'].toString('utf8')) || {}; } catch {}
      if (files[wrap + 'index.html']) {   // a whole game folder: GAMES/<id>, never over a store or system game or a folder not sent here
        const g = slug(meta.id || meta.name || m.name) || 'sent-' + m.id, live = path.join(L.site, g), own = path.join(live, '.ultra-sent.json');
        hold(g, meta.version, meta); if (!ID.test(g) || systemGames().has(g) || installed()[g] || (fs.existsSync(live) && !fs.existsSync(own))) throw new Error('refused: a game called ' + g + ' is already on this console');
        const b = await busy(); if (b) throw new Error('not now: ' + b);
        const stage = path.join(S, 'incoming', 'sent-' + m.id + '-folder');
        for (const [rel, data] of Object.entries(files)) { if (!rel.startsWith(wrap)) continue; const f = path.join(stage, rel.slice(wrap.length)); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, data); }
        fs.writeFileSync(path.join(stage, '.ultra-sent.json'), JSON.stringify({id: m.id, kind: m.kind, name: m.name, sha256: m.sha256, at: new Date().toISOString()}));
        if (fs.existsSync(live)) { const old = path.join(S, 'old', g + '-sent-' + stamp()); fs.mkdirSync(path.dirname(old), {recursive: true}); fs.renameSync(live, old); }
        fs.renameSync(stage, live); tidy(); scan('sent'); return {kind: m.kind, game: g}; }
      const D = path.join(libDir(), slug(m.name) || m.id);   // a pack of assets: its own folder in the library
      for (const [rel, data] of Object.entries(files)) { const f = path.join(D, rel); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, data); }
      wj(path.join(libDir(), (slug(m.name) || m.id) + '.json'), {id: slug(m.name) || m.id, title: m.name, folder: path.basename(D), sha256: m.sha256, bytes: m.bytes, source: 'sent', kind: m.kind, at: new Date().toISOString()});
      tidy(); return {kind: m.kind, library: path.basename(D)}; }
    const D = libDir(); fs.mkdirSync(D, {recursive: true}); const id = path.basename(file).replace(/\.[^.]+$/, ''), fin = path.join(D, path.basename(file));
    fs.renameSync(file, fin); try { fs.rmdirSync(dir); } catch {}
    wj(path.join(D, id + '.json'), {id, title: String(m.name || id), file: path.basename(fin), sha256: m.sha256, bytes: m.bytes, source: 'sent', kind: m.kind, at: new Date().toISOString()});
    return {kind: m.kind, file: path.basename(fin)}; }
  // the unit's sticker code for Settings > About: the card's own file first, then the account, then what was last known
  const UNIT = path.join(S, 'unit.json'), CODE = /^[A-Z]{5}-[A-Z]{5}$/;
  async function unit() {
    const f = rj(process.env.ULTRA_UNIT_FILE || '/boot/r36/unit.json', null);
    if (f && CODE.test(String(f.code))) { const v = Object.assign({}, rj(UNIT, {}) || {}, {code: f.code, from: 'file'}); wj(UNIT, v); return v; }
    try { const r = await site('/api/account/mine.json');
      if (r.status === 200 && r.j && r.j.code) { const v = {code: r.j.code, product: r.j.product || null, warranty: r.j.warranty || null, from: 'account'}; wj(UNIT, v); return v; } } catch {}
    const c = rj(UNIT, null); return c && c.code ? Object.assign(c, {from: 'cache'}) : {code: null}; }

  // ---------- self-update (15 Dec): the game being played asks; its update waits until the player has quit ----------
  // the shell's pause menu asks /store/mine; /store/after-quit queues the game; once nobody plays it is the same signed
  // delta install as any update (changed files only, sha checked, one rename, rollback), then with relaunch the launcher starts it again
  // the queue is kept in the store folder (after-quit.json, temp then rename) so a store client restart does not lose it;
  // an entry leaves the queue only once its install has been tried
  const AQ = path.join(S, 'after-quit.json'), after = new Map(Object.entries(rj(AQ, {}) || {}).filter(([g]) => ID.test(g)));
  const saveAfter = () => wj(AQ, Object.fromEntries(after));
  // a version that failed its checksum or signature is not tried again after every play: it is skipped (and no "Update ready")
  // until the catalogue offers a newer one (bad-versions.json in the store folder)
  const BV = path.join(S, 'bad-versions.json'), badV = () => rj(BV, {}) || {};
  const offered = g => { const e = lastCat && lastCat.games.find(x => x.id === g); return e ? e.version : null; };
  async function mine(g) { const inst = installed()[g]; if (!ID.test(g) || !inst) return {update: false};
    let cat = lastCat; try { cat = await catalog(); } catch {}
    const e = cat && cat.games.find(x => x.id === g); return {update: !!(e && isUpdate(inst, e.version, g) && !e.needsSystem && badV()[g] !== e.version), version: e ? e.version : null, installed: inst.version}; }
  const queueAfterQuit = (g, relaunch) => { if (!ID.test(g)) throw new Error('bad game'); after.set(g, {relaunch: !!relaunch || !!after.get(g)?.relaunch, at: new Date().toISOString()}); saveAfter(); return {ok: true, queued: g, relaunch: after.get(g).relaunch}; };
  async function afterQuit(start = g => fetch('http://127.0.0.1:8082/start?game=' + encodeURIComponent(g), {signal: AbortSignal.timeout(3000)})) {
    if (!after.size || await busy()) return [];
    const done = [];
    for (const [g, a] of [...after]) {
      if (!a.relaunch && holdReason(L.state)) { after.delete(g); saveAfter(); continue; }   // (not picked by the player: the auto-update setting still rules)
      try { await catalog(); } catch {}
      const v = offered(g);
      if (v && badV()[g] === v) log(g, v, 'failed its check before: skipped until a newer version is offered');
      else try { await run(() => install(g, 'after-quit')); done.push(g); } catch (e) { log(g, 'after-quit update did not happen:', e.message);
        noteBad(g, v, e); }
      after.delete(g); saveAfter();
      if (a.relaunch) try { await start(g); } catch (e) { log(g, 'restart after update:', e.message); } }
    return done; }

  // (the R36 Ultra takes releases into slots; the R36 Games OS card takes signed bundles: the same state() either way)
  const SYS = (updaterKind() === 'bundle' ? makeBundleUpdater : makeSystemUpdater)({L, api, base: () => base, download, sha, busy: opt.busy || busy, halted: () => halted(), quiet: () => !fs.existsSync(process.env.ULTRA_NOW_PLAYING || '/run/ultra-now-playing') && (h => { if (h === 'drive') askDrive(process.env.ULTRA_RUN_ROOT || '/run'); return !h; })(holding({state: L.state, run: process.env.ULTRA_RUN_ROOT || '/run'})), warming, log, platform, lastBusyAt: () => lastBusyAt, first: cfg.ring === 'first' || oneOfOurs(L.state, platform()), reports: () => privacy(L.state).reports, post: async (p, j) => (await fetch((base || URLS[0]) + p, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(j), signal: AbortSignal.timeout(15000)})).status});
  async function run(fn) {   // one job at a time; its outcome stays in job for the app
    if (['downloading', 'updating', 'checking', 'switching'].includes(job.phase)) throw Object.assign(new Error(t('store.err.busy', {game: job.game})), {later: true});
    try { return await (loading = fn()); } catch (e) { if (halt || e.later) throw e; const why = plainError(e.message), game = e.game || job.game;
      job = {phase: 'failed', game, msg: e.message, error: e.message, why, need: e.need || 0, kept: KEEP, ...(e.drive ? {where: 'drive'} : {})}; log(game || '', 'stopped (' + why + '):', e.message);
      if (why === 'space' && e.needTotal && game && !e.drive) roomWait = {g: game, needTotal: e.needTotal}; throw e; } }
  // A GAME WAITING FOR ROOM: when a Remove leaves enough free space, it syncs by itself (the tile goes from "Needs 61 MB more" to Syncing)
  let roomWait = null;
  // ---------- GAMES THAT ARE HERE ALREADY move their big files to the games drive (25 Dec 2026) ----------
  // By itself, one game at a time, at the menu, when nobody has pressed anything for two minutes, on the charger or above half. A game that is opened, a button, a loading: it stops at once and goes on later. Cut off anywhere the game is whole (moveOut).
  // Blackline as it came with the console stays as it is, so that one game always opens. state/_moving.json {done, total}: the quiet line in Settings, Storage
  const MOVES = path.join(L.state, '_moving.json'), notMoved = new Set(), looked = new Map(), idle = opt.idle || (() => { const p = power(); return quietFor() >= 120 && (p.charging || p.pct == null || p.pct > 50); });
  const tiles = () => { try { return fs.readdirSync(L.site).filter(n => /^[a-z0-9]/i.test(n) && !systemGames().has(n)); } catch { return []; } }, came = n => n === 'blackline' && !['.ultra-store.json', HAND].some(f => fs.existsSync(path.join(L.site, n, f)));
  const mustMove = n => { const d = path.join(L.site, n); if (notMoved.has(n) || came(n) || fs.existsSync(path.join(d, COMING))) return false; let k = ''; try { k = fs.statSync(d).mtimeMs + ' ' + (fs.existsSync(path.join(d, LIST)) ? fs.statSync(path.join(d, LIST)).mtimeMs : 0); } catch { return false; } const w = looked.get(n); if (w && w.k === k) return w.yes; const yes = hasBig(d); looked.set(n, {k, yes}); return yes; };
  let moving = false; async function moveGames() { if (moving || !bigOn() || !idle() || LOADS.includes(job.phase) || asks.length || await (opt.busy || busy)()) return null; moving = true;
    try { const all = tiles(), left = all.filter(mustMove), total = all.filter(n => left.includes(n) || listed(path.join(L.site, n))).length; if (!left.length) { try { fs.unlinkSync(MOVES); } catch {} return null; }
      const n = left[0], d = path.join(L.site, n), m = rj(path.join(d, '.ultra-store.json'), null), sizes = d2 => { let b = 0; try { for (const e of fs.readdirSync(d2, {recursive: true, withFileTypes: true})) if (e.isFile()) { const s = fs.statSync(path.join(e.parentPath || e.path, e.name)).size; if (mayBig(e.name, s)) b += s; } } catch {} return b; }, room = driveRoom(sizes(d), {dir: path.dirname(path.dirname(BIGD))});
      wj(MOVES, {done: total - left.length, total, at: Date.now()}); if (!room.ok) { notMoved.add(n); log('moving games: no room on the games drive for', n); return {n, why: 'room'}; }   // i18n-ok
      const t0 = Date.now(), x = await moveOut(d, m && m.files, {big: BIGD, ...(opt.back ? {back: opt.back} : {}), go: async () => idle() && bigOn() && !asks.length && !LOADS.includes(job.phase) && !await (opt.busy || busy)()}); looked.delete(n); if (x.stopped) return {n, why: 'stopped'};
      wj(MOVES, {done: total - left.length + 1, total, at: Date.now()}); log('moving games:', n, x.n, 'files,', Math.round(x.bytes / 1e6), 'MB in', Math.round((Date.now() - t0) / 1000), 's,', left.length - 1, 'to go'); return {n, ...x};   // i18n-ok
    } catch (e) { const n = left0(); if (n) notMoved.add(n); log('moving games: stopped:', e.message); return {why: e.message}; } finally { moving = false; } }   // i18n-ok
  const left0 = () => tiles().filter(mustMove)[0], mayBig = (name, size) => places({[name]: {size}}, {on: true}).big.size > 0;
  /** the zip a game came in is not needed any more once the game has moved, was played for a while, and is still the very file it was made from: two copies of everything would lie on the card for ever. Only a zip, never a folder or a page somebody put there. stays: from now on the console holds the game itself; without that word the importer takes a file that is gone for a game taken off (import-games.mjs) */
  function zipGone(g) { if (!OS || !bigOn()) return; const c = installed()[g], n = c && c.hand || g, f = path.join(L.site, n, HAND), h = rj(f, null); if (!h || h.stays || !/\.zip$/i.test(h.from || '') || hasBig(path.join(L.site, n))) return; const z = path.join(process.env.R36_DRIVE || '/games', path.basename(h.from)); let s; try { s = fs.statSync(z); } catch { return; }
    if (h.sig !== '2|' + h.from + '|' + s.size + '|' + Math.floor(s.mtimeMs)) return; try { wj(f, {...h, stays: true}); fs.unlinkSync(z); log(n, 'its zip on the games drive went:', Math.round(s.size / 1e6), 'MB; the game stays'); } catch (e) { log(n, 'its zip stays for now:', e.message); } }   // i18n-ok
  /** a game whose files on the games drive are gone or were changed: a Store game fetches just those again; one from a computer has to come from there again */
  function repair(g) { const c = installed()[g], n = c && c.hand || g; if (!c || !ID.test(g)) return {ok: false, why: 'none'}; if (!rj(path.join(L.site, n, '.ultra-store.json'), null)) return {ok: false, why: 'computer'}; if (!network().up) return {ok: false, why: 'net'}; askFor(g, 'repair'); return {ok: true}; }
  function roomCheck() { const w = roomWait, f = free(); if (!w || f == null || f < w.needTotal) return false; roomWait = null; log(w.g, 'there is room now: syncing');
    setTimeout(() => { job = {phase: 'starting', game: w.g, pct: 0}; run(() => install(w.g)).catch(e => log(w.g, e.message)); }, 300); return true; }

  // MY GAMES (ultra_mygames.mjs): Store games added on the website come on by themselves, one at a time, never during play
  const notPaused = async () => { throw new Error(t('store.err.notNow', {why: 'paused'})); };   // (paused by the player: it waits for them)
  const MG = makeMyGames({L, boot: opt.boot, remove: g => remove(g), forget: (g, at) => SYNC.forget(g, at), catalog, kept: (g, v) => tooBig(g, v), site, api, install: (g, ...a) => NOTES.held(g) ? notPaused() : install(g, ...a), installMine: (g, ...a) => NOTES.held(g) ? notPaused() : installMine(g, ...a), run, busy: opt.busy || busy, inWay, installed, systemGames, job: () => job, log, queueAfterQuit: (g, r) => queueAfterQuit(g, r), running: opt.running, road: ROAD, still: () => dark() && !atRest()});   // (opt.busy: tests)
  // (24 Dec 2026: with no name given, four letters of this console's own network name go behind it, the same ones the app link shows, so two consoles nearby can be told apart)
  const consoleName = () => nameIn() || shownName(cat0name()), cat0name = () => (lastCat && lastCat.device && lastCat.device.name) || '';
  try { if (carryOver()) log('the sign-in from the older pairing was carried over'); } catch (e) { log('the older sign-in stays where it is:', e.message); }   // i18n-ok
  try { fs.unlinkSync(path.join(L.state, '_kidask_queue.json')); } catch {}   // (questions to a parent that were still waiting: nobody is asked any more, 0.3.14)
  const PEOPLE = makePeople({state: L.state, device: () => siteDeviceId() || L.device, name: consoleName, site, log, dark: () => dark(), cableOnly: () => PROFILES.isKid(L.state), forKids: g => { const dir = gameDir(g), c = rj(path.join(dir, 'ultra-game.json'), null); return !!c && PROFILES.forKids(c, dir); }});
  /** seconds since a button was pressed in the menu, by the time since power-on (hold.sh reads the same note) */
  const quietFor = () => { try { return parseFloat(fs.readFileSync('/proc/uptime', 'utf8')) - (+fs.readFileSync('/run/r36-last-press', 'utf8') || 0); } catch { return 1e9; } };
  const dark = () => fs.existsSync(process.env.ULTRA_DARK_FLAG || '/run/ultra-screen-off');   // (the screen is off: ultra_settings.mjs writes it. Nobody is at the console, and nothing asks the network)
  // asleep on the charger, on Wi-Fi that costs nothing: a look now and then, and what it finds goes on by itself (ultra_sync.mjs). A computer on the cable counts as the charger here.
  // enough: dark, and the battery has what an update needs. Then what was begun is finished and a system that is ready is started, charger or not (29 Dec 2026). Nothing new is looked for on battery. halted: dark, with less than that
  const enough = () => dark() && power().ok, atRest = () => { const n = network(); return enough() && (power().charging || onComputer()) && n.ok && !n.metered; }, halted = () => dark() && !power().ok;
  // SAVES BOTH WAYS AT A SYNC, not only while their game is open (28 Dec 2026): an R36S is played with no internet and has it only on a computer's cable, at the menu. What waited goes up first, then what another console saved since is fetched, so
  // the game finds it when it is opened. Never beside a game: that one keeps the same list itself
  const saves = async () => { if (!siteAuth() || await (opt.busy || busy)()) return; const C = cloudApi({retry: false, dir: L.state, log}); await C.flush(); const on = installed(), p = (rj(path.join(L.state, '_mygames.json'), {}) || {}).played || {};
    const n = await C.ahead(Object.fromEntries(Object.entries(p).filter(([g]) => on[g]))); if (n) log('newer saves fetched:', n); await giveOld({saves: savesDir(), site: L.site, ids: Object.keys(on), give: (g, d, t) => C.keep(g, d, t), inUse: g => C.inUse(g), log}); };
  const SYNC = makeSync({L, site, who: () => (siteAuth() || {}).token, signin: () => askAgain(), status: () => status(), installed, install: (g, why) => NOTES.held(g) ? notPaused() : run(() => installAny(g, why)), busy: opt.busy || busy, running: opt.running || (async () => { try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); return j.running ? String(j.game || '') : ''; } catch { return ''; } }),
    remove: g => run(() => remove(g)), removing: () => removing(), setRemoving: f => setRemoving(f), removePending: t => removePending(t), removeDue: () => removeDue(), roomWait: () => roomWait, inbox: f => inbox(f), mygames: MG, tick: w => tick(w), ...(OS && SYS.card ? {system: async () => { try { await SYS.tick(null); log('looked (system): ' + (SYS.state().update ? 'something new' : 'nothing new')); return true; } catch (e) { log('system update:', e.message); return false; } }} : {}), network, carried, saves, log, playing: () => fs.existsSync(process.env.R36_GAME_FLAG || '/run/r36-game'), dark, rest: atRest, enough, asleep: () => SYS.whileAsleep && SYS.whileAsleep(), over: () => SYS.over && SYS.over(), off: (g, at) => OS && TAKE.isOff(L.state, g, new Date(at).toISOString()), wait: g => ROAD.wait(g), still: () => dark() && !atRest(), setTile: (g, v) => setTile(L.state, g, v && nameOf(g) ? {name: nameOf(g), ...v} : v)});

  /** a game's name as the Store or the console knows it, '' when neither does. The account's own list is asked by setTile itself */
  function nameOf(g) { const c = lastCat && (lastCat.games || []).find(x => x.id === g); return (c && c.name) || (installed()[g] || {}).name || ''; }
  let RUN = null; const OF_STORE = new Set(['opening', 'install', 'update', 'remove'].map(x => '/store/' + x));   // (the menu knows a game by its folder; these ask about the Store's game in it)
  function serve(port = 8083) { 
    const send = (r, c, b) => { r.writeHead(c, {'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store'}); r.end(JSON.stringify(b)); };
    // (the door for fenced games, ultra_game_door.mjs: only on a console whose launcher has made its folder, so off everywhere else)
    { const D = path.join(process.env.R36_DOOR_RUN || '/run', 'r36-door'), V = path.join(process.env.R36_DOOR_RUN || '/run', 'r36-view'); let t = null; const see = () => { if (!fs.existsSync(D)) return; clearInterval(t); import('./ultra_game_door.mjs').then(m => m.openDoors({dir: D, views: V, state: L.state, log: (...a) => log(...a)})).catch(e => log('door:', e.message)); }; if (process.platform === 'linux') { t = setInterval(see, 2000); t.unref(); see(); } }
    const LIB = makeLibrary(L, {log: (...a) => log('library:', ...a)});   // the Library section and Studio (ultra_library.mjs)
    const srv = http.createServer(async (q, r) => { langFromSettings(process.env.ULTRA_SETTINGS || path.join(L.state, 'settings.json'));   // (messages in the player's language)
      const u = new URL(q.url, 'http://x'), g0 = String(u.searchParams.get('id') || ''), g = OF_STORE.has(u.pathname) ? storeId(g0) : g0;
      try { 
        if (g0 && !plainName(g0)) return send(r, 400, {ok: false, error: 'bad name'});   // (29 Dec 2026: looked at once, before any of them)
        if (await LIB.handle(q, r, u, send)) return; switch (u.pathname) {
        case '/store/state': return send(r, 200, await state(u.searchParams.get('fresh') === '1'));
        case '/store/job': return send(r, 200, jobNow());
        case '/store/opening': return send(r, 200, {update: await opening(g)});   // (a game is being opened: its new version, or null)
        case '/store/repair': return send(r, 200, repair(g));   // (its files on the games drive are gone)
        case '/store/waiting': return send(r, 200, {games: await waiting()});   // (the menu is back)
        case '/store/live': return send(r, 200, {live: SYS.live ? SYS.live() : null, game: gameNow(), done: job && job.phase === 'done' && job.game ? job.game + ' ' + (job.version || '') : '', tell: SYS.tell ? SYS.tell() : '', count: SYS.counts ? SYS.counts() : '', asks: asksNow(), queue: queued1(), failed: FAILED});   // how far the work under way really is (kit/shell/progress-look.mjs draws it); null: nothing is going on
        case '/store/downloads': { const what = u.searchParams.get('do'); if (what === 'seen') FAILED = null; else if (what) { const did = await downloadDo(what, g0 === 'system' ? g0 : storeId(g0)); if (!did.ok) return send(r, 409, {...downloads(), ok: false}); } return send(r, 200, downloads()); }   // THE PAGE Downloads: {now, next, today}. do=pause|go|cancel&id=
        case '/store/system': return send(r, 200, SYS.state());
        case '/store/updates': {   // THE CARD (ultra_update_state.mjs): what to say to the player now, or null. do=restart|get|seen|off: a press on it. asked=1: opened from Settings
          if (!SYS.press) return send(r, 200, {card: null}); const what = u.searchParams.get('do');
          const did = what ? await SYS.press(what) : null; return send(r, did && !did.ok ? 409 : 200, {...did, card: SYS.card(u.searchParams.get('asked') === '1'), ...SYS.status(), line: SYS.state().line, live: SYS.live ? SYS.live() : null, game: gameNow()}); }
        case '/store/badge': return send(r, 200, Object.assign({updates: 0}, rj(path.join(S, 'badge.json'), {}) || {}, {auto: autoUpdateOn(L.state)}));   // (Settings: the count on Updates)
        case '/store/system-update': {   // "Check for updates now": asks the store, then fetches and installs without the idle wait (still never during play)
          const go = u.searchParams.get('install') === '1';
          // a card (19 Dec): the OS feed is asked by itself, with or without the Store, and answered before this does, so "up to date" is never said unasked
          if (SYS.ask) { let e = null; try { await SYS.ask(); } catch (x) { e = x.message; } if (e) return send(r, 200, Object.assign(SYS.state(), {online: false, error: e}));
            SYS.tick(null, go).catch(x => log('system update:', x.message)); return send(r, 200, Object.assign(SYS.state(), {online: true, started: go})); }   // i18n-ok
          let c2 = null; try { c2 = await catalog(); } catch (e) { return send(r, 200, Object.assign(SYS.state(), {online: false, error: e.message})); }
          SYS.note(c2.system); SYS.tick(c2.system, go).catch(e => log('system update:', e.message));   // i18n-ok
          return send(r, 200, Object.assign(SYS.state(), {online: true, started: go})); }
        case '/store/new': return send(r, 200, {added: scan(u.searchParams.get('via') || 'update'), fresh: freshList(L.state), sent: rj(SENT, []) || []});
        case '/store/unit': return send(r, 200, await unit());
        case '/store/mygames': { if (!g) { const n = network(); return send(r, 200, {...MG.state(), here: Object.keys(TAKE.notHere(L.state)), wifi: !n.ok}); } if (u.searchParams.get('open') === '1' && TAKE.notHere(L.state)[g] && !installed()[g]) { TAKE.clearOff(L.state, [g]); NOTES.free(g); setTile(L.state, g, {phase: 'queued'}); run(() => installAny(g, 'mine')).catch(e => log(g, 'not added again yet:', e.message)).then(() => setTile(L.state, g, null)); }   /* (taken off here, and now wanted again) */ const v = (u.searchParams.get('open') === '1' ? MG.front(g) : MG.view(g)) || {id: g, phase: 'none'}; return send(r, 200, v.error ? Object.assign({}, v, {why: plainError(v.error)}) : v); }
        case '/store/played': { if (u.searchParams.get('clear') === '1') { MG.clearPlayed(); return send(r, 200, {ok: true}); } const m = {}; for (const x of String(u.searchParams.get('g') || '').split(',')) { const [id, at] = x.split(':'); if (id && +at) m[id] = +at; } MG.played(m); return send(r, 200, {ok: true}); }   // (what was played here, from the menu: the account's list goes by it on every console)
        case '/store/signoff': tellOut(); return send(r, 200, {ok: true});   // (the settings wrote the key down: "Start again like new")
        case '/store/signin': return send(r, 200, u.searchParams.get('start') === '1' ? await signinStart(u.searchParams.get('new') === '1') : u.searchParams.get('cancel') === '1' ? signinCancel() : u.searchParams.get('out') === '1' ? (o => u.searchParams.get('wait') === '1' && telling ? telling.then(() => o) : o)(signinOut()) : await signinPoll());
        case '/store/linked': return send(r, 200, linkedState());   // (a paired computer asks, through the app link)
        case '/store/game': return send(r, 200, await api('/api/game/' + encodeURIComponent(g) + '?device=' + encodeURIComponent(L.device)));
        case '/store/mylist-off': return send(r, 200, {ok: !!siteSignedIn() && !!MG.change(g, 'off')});   // ("Remove from My games": off the account's list, so off every console)
        case '/store/install': if (siteSignedIn() && inCat(g)) MG.change(g, 'add', inCat(g).name);
        case '/store/update': TAKE.clearOff(L.state, [g]); askFor(g); return send(r, 200, {ok: true, started: true});
        case '/store/mine': return send(r, 200, await mine(g));
        case '/store/ended': setTimeout(rest, 2000).unref(); return send(r, 200, ID.test(g || '') && !(job.game === g && ['downloading', 'updating', 'checking', 'switching'].includes(job.phase)) ? await gameEnded(g, +u.searchParams.get('code') || 0, +u.searchParams.get('secs') || 0) : {});   // (the menu, after a game: the way back)
        case '/store/after-quit': return send(r, 200, queueAfterQuit(g, u.searchParams.get('relaunch') === '1'));
        // wait=1 (the menu): not possible this moment is not a no: it stays told to go, shown as going, and goes after (removeDue). Without it the answer says why not
        case '/store/remove': await stopLoading(g); try { return send(r, 200, await run(() => remove(g))); } catch (e) { if (!e.later || u.searchParams.get('wait') !== '1') throw e; setRemoving(x => { x[g] = {at: Date.now() - UNDO_MS, by: 'console', said: Date.now()}; }); return send(r, 200, {ok: true, later: true}); }
        // (18 Dec) Add on a console with no Wi-Fi: on the list, greyed "Syncs when connected to your computer", taken by the desktop app over the cable
        case '/store/wanted': return send(r, 200, wantedList());
        // PLAY WITH (ultra_people.mjs): nearby and remembered people; pressing one asks to host and starts the game; an invite's Join
        case '/store/cover': { const b = await cover(g, u.searchParams.get('wide') === '1').catch(() => null); if (!b) return send(r, 404, {error: 'no picture'}); r.writeHead(200, {'content-type': 'application/octet-stream', 'content-length': b.length}); return r.end(b); }
        case '/store/people': if (u.searchParams.get('look') === '1' && !dark()) await PEOPLE.look(); return send(r, 200, {people: PEOPLE.playable(), played: PEOPLE.played(), invites: PEOPLE.invites(), kid: PROFILES.isKid(L.state)});
        case '/store/play-with': case '/store/join': { const x = u.pathname === '/store/join' ? PEOPLE.join(g, u.searchParams.get('code')) : PEOPLE.playWith(g, u.searchParams.get('to'));
          if (!x.ok) return send(r, 400, x); let s = null; try { s = await (await fetch('http://127.0.0.1:' + (process.env.ULTRA_RUN_PORT || 8082) + '/start?game=' + encodeURIComponent(g), {signal: AbortSignal.timeout(3000)})).json(); } catch { s = {ok: false, why: 'away'}; }
          return send(r, 200, s && s.ok === false ? {ok: false, why: s.why || 'away'} : x); }   // (it did not start: the menu says why)
        // SHARE over the cable (18 Dec): the other console's link serves the signed package (link.mjs /v1/share); this console's normal check decides
        case '/store/cable': return send(r, 200, {cable: (() => { try { return fs.readFileSync(process.env.R36_CABLE_FLAG || '/run/r36-cable', 'utf8').trim(); } catch { return ''; } })()});
        case '/store/receive-share': { const x = await receiveShare(g, String(u.searchParams.get('from') || '')); return send(r, x.ok === false && x.error === 'bad request' ? 400 : 200, x); }
        case '/store/share': { const x = PEOPLE.share(g); return send(r, x.ok ? 200 : 400, x); }
        case '/store/sync-now': SYNC.poke('press').catch(e => log('sync:', e.message)); return send(r, 200, {ok: true});   // (a press on the console)
        case '/store/sync': return send(r, 200, rj(path.join(L.state, '_sync.json'), {}) || {});
        case '/store/removing': return send(r, 200, {games: removing()});
        case '/store/remove-later': { if (!ID.test(g || '') || systemGames().has(g)) return send(r, 400, {error: 'not removable'}); const no = goes(g); if (no) return send(r, 200, {ok: false, stays: true, error: no.message}); setRemoving(x => { x[g] = {at: Date.now(), by: 'console'}; }); setTimeout(() => removeDue().catch(e => log('remove:', e.message)), UNDO_MS + 100); return send(r, 200, {ok: true}); }   // (Settings > Storage: Removed, Undo until the next sync)
        case '/store/undo-remove': { const had = !!removing()[g]; setRemoving(x => { delete x[g]; }); return send(r, 200, {ok: had}); }
        case '/store/want': { const file = u.searchParams.get('file'); if (file !== null) return send(r, want(g, file) ? 200 : 404, {});   // (a game that is still arriving asks for a file; without one it is a game to add later)
          if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(g || '')) return send(r, 400, {error: 'bad id'}); const w = wantedList(); if (!w.games.some(x => x.id === g)) w.games.push({id: g, name: String(u.searchParams.get('name') || g).slice(0, 80), at: Date.now()}); wj(WANTF(), w); return send(r, 200, {ok: true}); }
        case '/store/unwant': { const w = wantedList(); w.games = w.games.filter(x => x.id !== g); wj(WANTF(), w); return send(r, 200, {ok: true}); }
        case '/store/update-all': { const s = await state(); for (const x of s.games.filter(y => y.update)) askFor(x.id, 'update-all'); return send(r, 200, {ok: true, started: s.updates}); }
        default: return send(r, 404, {error: 'not found'}); } }
      catch (e) { return send(r, 200, {ok: false, error: e.message, ...(e.stays ? {stays: true} : {})}); } });
    srv.on('error', e => log('cannot listen on 127.0.0.1:' + port, e.message)).listen(port, '127.0.0.1', () => { log('store client on 127.0.0.1:' + port, 'device', L.device, 'store folder', S); log('asks', URLS[0], 'with', trustedKeys().length, 'game keys and', osKeys().length, 'system keys'); });   // i18n-ok
    // THE SYNC ENGINE (18 Dec, ultra_sync.mjs): one loop in place of the 10 minute tick, the stamp poll, the inbox and My games timers
    if (process.env.ULTRA_PEOPLE !== '0') PEOPLE.start();
    setInterval(() => { if (!dark() && network().up) status().catch(() => {}); }, 15e3).unref();   /* (a game starting or stopping, and its fps, reach the site within seconds; the post is skipped when nothing changed) */
    const heardOf = {}; RUN = SYNC.start({live: poke => { const a = siteAuth(); return liveLine({url: process.env.ULTRA_LIVE_URL || 'wss://net.r36sgames.com/live', token: a && a.token, device: siteDeviceId(), os: OS && SYS.card ? osModel() : '', mind: heardOf, onPoke: poke, log,
      // (28 Dec 2026: it was a long poll, asked again the moment it ended: 65 requests an hour from each console, each one holding the website for 55 s while it listed the account's files every 3 s. Now the list, once in 15 minutes)
      fallback: () => { const t = setInterval(() => MG.look().then(more => more && poke('live')).catch(() => {}), +(process.env.ULTRA_LOOK_MS || 15 * 60e3)); t.unref(); return {stop: () => clearInterval(t)}; }}); }});
    if (OS) setInterval(() => startTidy().then(moveGames).catch(e => log('moving games:', e.message)), 20e3).unref();   // i18n-ok
    let goingNow = false; setInterval(async () => { if (goingNow) return; goingNow = true; try { await removeDue(); } catch (e) { log('remove:', e.message); } finally { goingNow = false; } }, 3000).unref();   // (what was told to go and could not yet)
    setInterval(() => afterQuit().catch(e => log('after-quit:', e.message)), 3000).unref(); setTimeout(scan, 3000); setInterval(scan, 5000).unref(); return srv; }
  return {tellOut, signinOut, startTidy, installMine, receiveShare, sync: () => SYNC, status, removePending, setRemoving, removing, undoRemove: g => setRemoving(x => { delete x[g]; }), state, inbox, unit, signinStart, signinPoll, signinCancel, sentList: () => rj(SENT, []) || [], mine, queueAfterQuit, afterQuit, afterQueue: () => Object.fromEntries(after), install, remove, stopLoading, ended, gameEnded, want, checkin, sendPlay, verify, busy, serve, tick, gamesLook, tidy, moveGames, repair, opening, waiting, askFor, downloads, downloadDo, live: gameNow, failed: () => FAILED, jobNow, scan, layout: L, installed, system: SYS, mygames: MG, removeDue, roomWait: () => roomWait, job: () => job}; }

// (15 Dec 2026: on the Ultra this file is started through the release's links, /opt/ultra-run -> /opt/ultra-release/current, while import.meta.url
// is the real path: the two never matched, so it ended at once with no word and the console had no updates, counts or cloud saves)
const startedHere = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && startedHere()) {
  const [cmd, g] = process.argv.slice(2), c = makeClient();
  const out = v => console.log(JSON.stringify(v, null, 1));
  const f = {serve: () => c.serve(+(process.env.ULTRA_STORE_PORT || 8083)), state: () => c.state().then(out), install: () => c.install(g).then(out), update: () => c.install(g).then(out),
    remove: () => c.remove(g).then(out), checkin: () => c.checkin().then(out), play: () => c.sendPlay().then(out), new: async () => out({added: c.scan(g || 'update'), fresh: freshList(c.layout.state)}), verify: () => c.verify(g).then(out),
    'update-all': async () => { const s = await c.state(); for (const y of s.games.filter(z => z.update)) out(await c.install(y.id)); }}[cmd];
  if (!f) { console.log('usage: node ultra_store_client.mjs serve|state|install G|update G|remove G|checkin|new [via]|verify G|update-all'); process.exit(2); }   // i18n-ok
  Promise.resolve(f()).catch(e => { console.error('[store]', e.message); process.exit(1); });
}
