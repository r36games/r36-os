// Checked-against: tools/store/ultra_store_server.mjs (the API), ultra-run.mjs (saves: HERE/state/<game>/, games from SITE),
// the Ultra (/opt/ultra-device.json, /opt/games, /opt/ultra-run, /opt/ultra-release/INSTALLED.json, launcher /running on :8082),
// the R36S card (EEROMS/ultra-device.json, ports/ultra-run/{games,state}, ultra-release/INSTALLED.json + INSTALL-MAP.json,
// vfat: no links, rename works inside the partition; card-launcher.mjs /running). Node 20+ on both. 12 Dec 2026.
// The console side of the ULTRA STORE: browse, download, update, remove, cloud saves, and the idle auto-update. One file for
// every device. It never touches a game that belongs to the system release (that is the "system update", tools/release-*).
//   node ultra_store_client.mjs serve                 the service on 127.0.0.1:8083 (the STORE app and the launchers ask it)
//   node ultra_store_client.mjs state|install G|remove G|update-all|backup G|restore G|checkin     the same by hand (proofs)
// HTTP on 127.0.0.1:8083:  /store/state  /store/game?id=  /store/install?id=  /store/remove?id=  /store/update-all  /store/mine?id=  /store/after-quit?id=&relaunch=1
//                          /store/backup?id=  /store/restore?id=  /store/save-sync?id=&key=[&push=1]  /store/job  /store/new (new games: scan now, list the unopened; sent: Send to my R36 arrivals)
//                          /store/unit (the unit code for Settings > About)  /store/mygames[?id=[&open=1]] (My games from the website: ultra_mygames.mjs)
//                          /store/signin[?start=1|?cancel=1] (signing this console in on r36sgames.com: the code, the QR address, the outcome)
// Install: every file downloaded (resuming a cut download with Range) into a staging folder, unchanged files copied from the
// installed version instead (delta), every sha256 checked, then one rename makes it live; the whole tree is checked again and a
// failure puts the old version straight back. Never while a game is being played (the STORE app, the home menu and Settings
// do not count). Saves (state/<game>) are never in a package and never touched by install, update or remove.
// 14 Dec 2026 (ultra_update.mjs): every package is signed and an unsigned or altered one is refused before a file is fetched;
// automatic updates follow the player's switch (Settings > System > Updates), the battery (over 30 % or charging) and the
// network (never a metered one); the system update is fetched and put on by the console itself: /store/system, /store/system-update.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
if (process.env.NODE_TEST_CONTEXT) await import('./test_net_guard.mjs');   // (started by a test: this computer only)
import {fileURLToPath} from 'node:url';
import {scanNew, freshList, allowedOn, markUpdated, updatedList} from './ultra_newgames.mjs';
import {queued, privacy} from './ultra_play.mjs';
import {checkSigned, holdReason, makeSystemUpdater, makeBundleUpdater, isOsCard, updaterKind, autoUpdateOn, network, power, checkSiteSigned, osVersion, osModel, osRoot} from './ultra_update.mjs';
import {makeLibrary} from './ultra_library.mjs';
import {makeMyGames} from './ultra_mygames.mjs';
import * as PROFILES from './settings/profiles.mjs';
import {t, langFromSettings} from './lang/index.mjs';
import zlib from 'node:zlib';
import {siteAuth, siteDeviceId, siteStart, sitePoll, siteSignedIn, cloudApi} from './ultra_account.mjs';
import {makeSync, liveLine} from './ultra_sync.mjs';
import {makePeople, shownName} from './ultra_people.mjs';
import {roomFor, usable} from './ultra_room.mjs';
import {fits, SYSTEM} from './ultra_fits.mjs';
import {setTile} from './ultra_mygames.mjs';
import {markDownload} from './ultra_menu_dark.mjs';

const CRASH_URL = process.env.ULTRA_CRASH_URL || 'https://r36sgames.com/api/crash/';   /* (crash reports: the public intake, tools/live/ultra-live-agent.py posts there too) */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const ID = /^[\w.-]{1,64}$/;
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
  let base = null, job = {phase: 'idle'}, lastCat = null, lastBusyAt = Date.now();
  const OS = L.kind === 'os', platform = () => OS ? osVersion() : (rj(L.installedRelease, {}) || {}).version || '';
  // THE GAMES THAT CAME ON THE CARD (19 Dec): they are installed too. The Store must not offer them again, and a newer version replaces them
  // in place. Not the ones sent as a folder (.ultra-sent.json)
  // (24 Dec 2026) NOR IS IT ONE THE DESKTOP APP PUT ON, or the player (.from-my-drive.json): one that says its own id and version is the same game. It is updated in its own folder, so it stays one tile with its saves, only ever
  // forward. The mark stays with it: the file on the games drive is then known and not put back over it. at(id): the folder a game lives in
  const HAND = '.from-my-drive.json', at = g => (preloads()[g] || {}).hand || g;
  const preloads = () => { const out = {}; if (!OS) return out; const sys = systemGames(); let ns = []; try { ns = fs.readdirSync(L.site); } catch {}
    for (const g of ns) { if (!ID.test(g) || sys.has(g)) continue; const d = path.join(L.site, g), c = rj(path.join(d, 'ultra-game.json'), null);
      if (!c || ['.ultra-sent.json', '.ultra-store.json'].some(f => fs.existsSync(path.join(d, f)))) { if (!c || !fs.existsSync(path.join(d, HAND))) continue; }
      const m = rj(path.join(d, HAND), null); if (m) { const id = /^my-/.test(g) ? String(c.id || '') : g; if (!ID.test(id) || !c.version || sys.has(id) || (id !== g && fs.existsSync(path.join(L.site, id)))) continue;
        out[id] = {version: String(c.version), name: c.name || id, size: 0, preload: true, hand: g, from: m.from || null, own: !m.over}; continue; }
      out[g] = {version: String(c.version || '0'), name: c.name || g, size: 0, preload: true}; } return out; };
  const stored = () => rj(path.join(S, 'installed.json'), {}) || {}, installed = () => { const a = preloads(), b = stored(); for (const g of Object.keys(b)) if (!(a[g] && a[g].hand) && !(b[g].hand && !fs.existsSync(path.join(L.site, b[g].hand)))) a[g] = b[g]; return a; };   // (what is in a hand-put folder now says more than what was noted)
  // is the Store's version news for this game? A preload only moves forward; a Store game follows the Store
  // TOO MUCH MEMORY FOR THIS CONSOLE (ultra_fits.mjs, the one rule; every way in asks here): the console keeps the version it has. What a version needs is in the Store's list, in its signed package
  // or in the game's own file; one found out only there is noted (held.json), so it is not offered or fetched again. A newer version is a new question
  const HELD = path.join(S, 'held.json'), inCat = id => lastCat && Array.isArray(lastCat.games) ? lastCat.games.find(x => x.id === id) : null;
  const noted = id => (rj(HELD, {}) || {})[id] || {};
  const tooBig = (id, v) => { const h = noted(id), e = inCat(id), want = v || (e && e.version) || h.version; return (!!h.need && h.version === want && !fits({memoryMB: h.need}).ok) || !fits({...(e && e.version === want ? e : {}), id, version: want}).ok; };
  const hold = (id, v, c) => { const f = fits({...c, id, version: v}); if (f.ok) return; const h = rj(HELD, {}) || {}; if (noted(id).version !== v || noted(id).need !== f.need) { h[id] = {version: v || '', need: f.need}; wj(HELD, h); }
    log(id, v || '', 'not put on: it needs', f.need, 'MB of memory, this console has', f.there); throw Object.assign(new Error(t('store.err.memory', {name: (c && c.name) || id})), {kept: true, game: id}); };   // i18n-ok
  const isUpdate = (inst, v, id) => !!(inst && v && !tooBig(id, v) && inst.version !== v && (!inst.preload || String(v).localeCompare(String(inst.version), 'en', {numeric: true}) > 0));
  const setInstalled = (g, v) => { const i = stored(); if (v) i[g] = v; else delete i[g]; wj(path.join(S, 'installed.json'), i); };
  // the games the system release owns on this device: the store never installs over, updates or removes them (ultra_fits.mjs SYSTEM, and what a release's own map says)
  const systemGames = () => { const map = rj(path.join(L.release, L.kind === 'ultra' ? 'current' : '', 'INSTALL-MAP.json'), null);   // (release path -> device path, for this device's profile)
    const out = new Set(SYSTEM);
    if (map) for (const k of Object.keys(map.files || map)) { const x = /^games\/([^/]+)\//.exec(k); if (x) out.add(x[1]); }
    return out; };
  const gameDir = g => L.links ? path.join(S, 'games', g + '@' + installed()[g]?.version) : path.join(L.site, at(g));

  // ---------- the store server ----------
  async function api(p, init = {}, tries = URLS) {
    for (const u of base ? [base].concat(tries.filter(x => x !== base)) : tries) {
      try { const me = OS && /^\/api\/(catalog|pkgsig)/.test(p) ? siteAuth() : null, mine = me && me.base.replace(/\/$/, '') === u.replace(/\/$/, '');   // (19 Dec: a signed-in console says who it is, so a child's console is offered what its family allows; only to the site it signed in to)
        const r = await fetch(u + p, Object.assign({signal: AbortSignal.timeout(init.timeout || 8000)}, mine ? {headers: {authorization: 'Bearer ' + me.token}} : {}, init)); if (r.status >= 500) throw new Error('server ' + r.status);
        base = u; const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || ('store says ' + r.status)), {soft: true, status: r.status}); return j; }
      catch (e) { if (e.soft) throw e; if (u === base) base = null; } }
    throw new Error('store not reachable'); }
  async function download(url, dst, size, want, onBytes, signal) {   // resumes a .part left by a cut download
    const part = dst + '.part'; let have = 0; try { have = fs.statSync(part).size; } catch {} if (have > size) { fs.renameSync(part, part + '.bad-' + Date.now()); have = 0; }
    if (have < size || size === 0) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 600000), stop = () => ac.abort(); if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', stop, {once: true}); }
      try {
      const r = await fetch(url, {headers: have ? {range: 'bytes=' + have + '-'} : {}, signal: ac.signal});
      if (r.status === 200 && have) have = 0; else if (r.status !== 206 && r.status !== 200) throw new Error('download ' + r.status + ' ' + url);
      const out = fs.createWriteStream(part, {flags: have ? 'a' : 'w'});
      let werr = null; out.on('error', e => { werr = e; out.emit('drain'); });   // (19 Dec: a drive that fills up stops this download, never the Store itself)
      try { for await (const c of r.body) { if (werr) throw werr; if (!out.write(c)) await new Promise(k => out.once('drain', k)); if (werr) throw werr; markDownload(); onBytes(c.length); } }
      finally { if (!werr) await new Promise(k => { out.once('error', k); out.end(k); }); } if (werr) throw werr;   // (a cut or stopped download keeps what landed: the next try resumes from it)
      } finally { clearTimeout(to); if (signal) signal.removeEventListener('abort', stop); } }
    if (await sha(part) !== want) { fs.renameSync(part, part + '.bad-' + Date.now()); throw new Error(t('store.err.checksum', {file: path.basename(dst)})); }
    fs.renameSync(part, dst); }

  // ---------- is someone playing? (never install, update, remove or restore a save then) ----------
  const NOT_PLAY = new Set(['', '_home', 'store', 'studio', 'ultra-settings', 'together']);
  async function busy() {
    try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); if (j.running && !NOT_PLAY.has(String(j.game || ''))) return t('store.busy.playing', {game: j.game}); } catch {}
    if (!process.env.ULTRA_STORE_NOPROC) try { for (const p of fs.readdirSync('/proc')) {   /* (ULTRA_STORE_NOPROC=1: tests on a build box, whose other runs are not this device's) */ if (!/^\d+$/.test(p)) continue; let c = ''; try { c = fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0').join(' '); } catch { continue; }
      const m = /ultra-run\.mjs ([\w.-]+)/.exec(c); if (m && !NOT_PLAY.has(m[1]) && !/\.mjs$/.test(m[1]) && !/ultra-run\.mjs (check|prof) /.test(c))   /* (a .mjs after it is a file name on somebody else's command line, home.sh's warm-up look: Install was refused because that file was taken for a game) */ return t('store.busy.playing', {game: m[1]});
      if (/MiniBrowser.*127\.0\.0\.1:8080\/[^ ]/.test(c)) return t('store.busy.browser'); } } catch {}
    return null; }
  const roomDir = () => L.kind === 'ultra' ? S : L.site, free = () => usable(roomDir());   // (what games may use: the room kept for updates is not theirs, ultra_room.mjs)
  const dirSize = d => { let n = 0; const w = p => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else if (e.isFile()) n += fs.statSync(f).size; } }; try { w(d); } catch {} return n; };
  const used = () => Object.entries(installed()).reduce((n, [, x]) => n + (x.size || 0), 0);

  // ---------- state for the STORE app ----------
  async function state() {
    scan();   // (new games: the STORE tile's count follows the folders now)
    let cat = null, err = null; try { cat = await api('/api/catalog?device=' + encodeURIComponent(L.device)); lastCat = cat; saveCat(cat); } catch (e) { err = e.message; cat = lastCat || (lastCat = rj(CATF(), null)); }
    const inst = installed(), sys = systemGames(), sent = rj(path.join(S, 'saves-sent.json'), {}) || {}, ptag = prof().tag;   // (saves: this game's save is backed up to the account, for the game's page on the console)
    const kid = !mayChange();   // (a kid profile sees only kid-safe games: settings/profiles.mjs kidOk, PLATFORM.md sec. 2)
    const games = (cat ? cat.games : []).filter(g => !sys.has(g.id) && (!kid || PROFILES.kidOk(g)) && (inst[g.id] || !tooBig(g.id, g.version))).map(g => Object.assign(g, {installed: inst[g.id]?.version || null, update: isUpdate(inst[g.id], g.version, g.id) && !g.needsSystem, saves: !OS && !!sent[sentKey(g.id, ptag)]}));
    for (const [g, x] of Object.entries(inst)) if (!x.preload && !games.find(y => y.id === g)) games.push({id: g, name: x.name || g.toUpperCase(), version: x.version, installed: x.version, size: x.size, gone: true, tagline: t('store.gone')});
    const su = SYS.able() ? SYS.note(cat && cat.system) : null;   // (a console that updates itself: only a NEWER signed version counts, and what it is doing shows)
    const s = {device: L.device, name: cat?.device?.name || L.device, online: !err, error: err, why: err ? plainError(err) : null, saved: !!(err && cat), platform: platform(), system: cat ? cat.system : null, sys: su,
      systemUpdate: su ? su.update : !!(cat && cat.system && cat.system.latest && platform() && cat.system.latest !== platform()), storage: {used: used(), free: free()},
      updates: games.filter(g => g.update).length, games, job, signedIn: !!siteSignedIn(), auto: autoUpdateOn(L.state), updated: updatedList(L.state)};
    badge(s); try { wj(path.join(L.state, '_updates.json'), {ids: games.filter(g => g.update).map(g => g.id), at: Date.now()}); } catch {} return s; }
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
    const b = {updates: s.updates, auto: s.auto, systemReady: !!(s.sys && s.sys.staged), newGames: nNew, tagline: s.systemUpdate ? t('store.badge.sys', {rest: tn}) : tn}, F = path.join(S, 'badge.json'), said = JSON.stringify(b);
    if (said === badgeSaid && fs.existsSync(F)) return; try { wj(F, Object.assign(b, {at: Date.now()})); badgeSaid = said; } catch {} }
  // NEW GAMES (ultra_newgames.mjs): a game folder that first appears is recorded as new (the notice, the NEW label, this count)
  // (the index: one look at the games folder's time while nothing changed, not every game's settings read again; the menu's own look uses the same file)
  const scan = (via = 'update') => { try { const a = scanNew(L.site, L.state, {allowed: allowedOn(L), via, index: path.join(L.state, '_games-index.json')}); if (a.length) log('new games:', a.join(', ')); badge(); return a; } catch (e) { log('new games scan:', e.message); return []; } };   // i18n-ok

  // ---------- install / update ----------
  // THE OWNER'S OWN GAMES (18 Dec): a Private or in-progress game made with the MCP comes from the account, never the Store catalogue:
  //   GET <site>/api/account/pkg.json?game=<id>   this console's Bearer token -> {manifest, sig, urls: {path: url}}
  // the manifest is the Store package shape (id, version, size, files: {path: {sha256, size}}) signed by the site's pinned key over the
  // exact string (checkSiteSigned); then the same install as a Store game: per-file sha256, unchanged files copied (delta), one switch.
  async function installMine(g, why = 'mine') {
    if (!ID.test(g)) throw new Error(t('store.err.badGame')); if (systemGames().has(g)) throw new Error(t('store.err.system'));
    const b = await busy(); if (b) throw new Error(t('store.err.notNow', {why: b}));
    const r = await site('/api/account/pkg.json?game=' + encodeURIComponent(g), {signal: AbortSignal.timeout(60000)});
    if (r.status !== 200 || !r.j || !r.j.manifest) throw new Error('not in this account (' + (r.status || 'offline') + ')');
    const urls = r.j.urls || {};
    return installSigned(g, r.j, null, (v, rel) => { const u = urls[rel]; if (!u) throw new Error('refused: no address for ' + rel); return u; }, why, {siteSigned: true}); }
  // from the account's list (19 Dec): a game of the owner's own that the Store does not have comes from the account, any other from the Store
  async function installAny(g, why) {
    let cat = null; try { cat = await api('/api/catalog?device=' + encodeURIComponent(L.device)); } catch {}
    if (cat && cat.games.some(x => x.id === g)) return install(g, why);
    // (the list of own games may not be here yet on the first sync: the account itself says whether the game is the owner's)
    try { return await installMine(g, why); } catch (e) { if (cat && /not in this account/.test(e.message)) throw new Error('not offered to this device'); throw e; } }
  async function install(g, why = 'install', opt = {}) {
    if (!ID.test(g)) throw new Error(t('store.err.badGame')); if (systemGames().has(g)) throw new Error(t('store.err.system'));
    const b = await busy(); if (b) throw new Error(t('store.err.notNow', {why: b}));
    const cat = await api('/api/catalog?device=' + encodeURIComponent(L.device)), entry = cat.games.find(x => x.id === g); if (!entry) throw new Error('not offered to this device');
    hold(g, entry.version, entry);
    if (entry.needsSystem) throw new Error('needs system ' + entry.minPlatform + ' first');
    // the signed manifest, exactly as it was signed: its file list (sha256 of every file) is the only one trusted from here on
    const sg = await api('/api/pkgsig/' + g + '/' + entry.version + '?device=' + encodeURIComponent(L.device));
    return installSigned(g, sg, entry.version, (v, rel) => base + '/api/file/' + g + '/' + v + '/' + rel.split('/').map(encodeURIComponent).join('/'), why, {...opt, rated: {rating: entry.rating, kidSafe: entry.kidSafe}}); }   // (the Store's own word on its age travels with it)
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
    if (cur && cur.version === pkg.version) { const bad = await verify(g); if (!bad.length) return {ok: true, already: true, version: pkg.version}; }
    const oldMan = cur ? rj(path.join(gameDir(g), '.ultra-store.json'), null) : null, oldDir = cur ? gameDir(g) : null;
    const need = Object.entries(pkg.files), total = pkg.size, room = roomFor(roomDir(), total - (cur ? dirSize(oldDir) : 0), {temp: total * 1.05});
    if (!room.ok) { const e = new Error(t('store.err.space', {need: Math.round(total / 1e6), free: Math.round(room.free / 1e6)})); e.game = g; e.need = room.need; e.needTotal = room.free + room.need; throw e; }
    const stage = path.join(S, 'incoming', g + '@' + pkg.version); fs.mkdirSync(stage, {recursive: true});
    let done = 0, flight = 0, got = 0; job = {phase: cur ? 'updating' : 'downloading', game: g, version: pkg.version, pct: 0, bytes: 0, total, why};
    const tick = n => { flight += n; got += n; job.bytes = got; job.pct = Math.min(99, Math.floor((done + flight) * 100 / Math.max(1, total))); };
    for (const [rel, f] of need) {
      if (rel.includes('..') || path.isAbsolute(rel)) throw new Error(t('store.err.badPath', {path: rel}));
      const dst = path.join(stage, rel); fs.mkdirSync(path.dirname(dst), {recursive: true});
      if (fs.existsSync(dst) && fs.statSync(dst).size === f.size && await sha(dst) === f.sha256) { done += f.size; tick(0); continue; }   // (a resumed install)
      const o = oldMan && oldMan.files[rel] && oldMan.files[rel].sha256 === f.sha256 ? path.join(oldDir, rel) : null;
      if (o && fs.existsSync(o)) { fs.copyFileSync(o, dst + '.part'); if (await sha(dst + '.part') === f.sha256) { fs.renameSync(dst + '.part', dst); done += f.size; tick(0); continue; } }
      if (opt.signal && opt.signal.aborted) throw new Error(t('store.err.notNow', {why: 'stopped'}));
      await download(fileUrl(pkg.version, rel), dst, f.size, f.sha256, tick, opt.signal);
      flight = 0; done += f.size; tick(0); }
    job.phase = 'checking'; const bad = await verifyDir(stage, pkg.files); if (bad.length) throw new Error(t('store.err.staged', {files: bad.slice(0, 3).join(', ')}));
    try { hold(g, pkg.version, rj(path.join(stage, 'ultra-game.json'), null)); } catch (e) { removeTree(stage, pkg); throw e; }   // (a package that did not say: its own file does)
    wj(path.join(stage, '.ultra-store.json'), {...pkg, from: opt.siteSigned ? 'mine' : why === 'share' || why === 'sent' ? why : 'store', rated: opt.rated || null}); wj(path.join(stage, '.ultra-store.sig.json'), {manifest: raw.toString('utf8'), sig: sg.sig});   // (18 Dec: kept so Share over the cable can hand on the signed package; ultra_remote.mjs checks it again before a listed app gets the remote door)
    const b2 = await busy(); if (b2) { job = {phase: 'waiting', game: g, version: pkg.version, pct: 100, why: b2}; return {ok: false, staged: true, why: b2}; }   // (switched next time)
    job.phase = 'switching'; await swapIn(g, pkg, stage, cur, bySite ? 'site' : 'release'); if (OS) oneTile(g);
    if (cur) markUpdated(L.state, g, {from: cur.version, to: pkg.version, notes: String(pkg.changelog || '').slice(0, 200), auto: why === 'auto-update'});   // (the NEW mark and "Updated: ..." on the home menu)
    job = {phase: 'done', game: g, version: pkg.version, pct: 100, msg: t(cur ? 'store.updatedTo' : 'store.installedV', {v: pkg.version})}; scan(why === 'auto-update' ? 'auto-update' : why === 'sent' ? 'sent' : 'store');
    log(g, cur ? cur.version + ' -> ' + pkg.version : 'installed ' + pkg.version, '(' + Math.round(got / 1e6) + ' MB downloaded of ' + Math.round(total / 1e6) + ')');
    checkin().catch(() => {}); return {ok: true, version: pkg.version, downloaded: got, total}; }
  async function verifyDir(d, files) { const bad = []; for (const [rel, f] of Object.entries(files)) { try { if (fs.statSync(path.join(d, rel)).size !== f.size || await sha(path.join(d, rel)) !== f.sha256) bad.push(rel); } catch { bad.push(rel); } } return bad; }
  async function verify(g) { const m = rj(path.join(gameDir(g), '.ultra-store.json'), null); return m ? verifyDir(gameDir(g), m.files) : ['(no manifest)']; }
  function adopt(g) {   // a folder copied by hand before the store owned this game: kept aside (never deleted), the store copy replaces it
    const live = path.join(L.site, g); let st; try { st = fs.lstatSync(live); } catch { return; } if (st.isSymbolicLink() || fs.existsSync(path.join(live, '.ultra-store.json'))) return;
    const to = path.join(S, 'adopted', g + '-' + stamp()); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(live, to); log(g, 'hand-copied folder kept at', to); }
  // one game, one tile (19 Dec): the same game brought earlier by the account's library (library_sync.mjs, drive folder <id>, tile my-<id>) goes
  function oneTile(g) { const d = path.join('/games', g), m = rj(path.join(d, '.library.json'), null); if (!m || m.id !== g) return;   // (only a folder that program put there)
    const t = path.join(L.site, 'my-' + g.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)), drop = x => fs.rmSync(x, {recursive: true, force: true});
    try { drop(d); if (fs.existsSync(path.join(t, '.from-my-drive.json'))) drop(t); log(g, 'the copy from the account library went: one tile'); } catch (e) { log(g, 'the older copy stays:', e.message); } }   // i18n-ok
  async function swapIn(g, pkg, stage, cur, by = 'release') {
    const live = path.join(L.site, at(g)), hand = cur && cur.hand ? {hand: cur.hand} : {}, mark = path.join(live, HAND), was = cur && cur.hand ? fs.readFileSync(mark) : null;
    if (L.links) {   // the Ultra: games/<g>@<v> in the store, /opt/games/<g> a link to it; the switch is one rename of the link
      const dir = path.join(S, 'games', g + '@' + pkg.version); if (fs.existsSync(dir)) { fs.mkdirSync(path.join(S, 'old'), {recursive: true}); const o = path.join(S, 'old', g + '@' + pkg.version + '-' + stamp()); fs.renameSync(dir, fs.existsSync(o) ? o + '-' + Date.now() : o); }   // (two in one second: never ENOTEMPTY)
      fs.mkdirSync(path.join(S, 'games'), {recursive: true}); fs.renameSync(stage, dir); adopt(g);
      const tmp = live + '.store-new'; try { fs.unlinkSync(tmp); } catch {} fs.symlinkSync(dir, tmp); fs.renameSync(tmp, live);
      setInstalled(g, {version: pkg.version, size: pkg.size, name: pkg.name, at: new Date().toISOString(), previous: cur?.version || null, by});
      const bad = await verifyDir(live, pkg.files);
      if (bad.length) { if (cur) { const back = path.join(S, 'games', g + '@' + cur.version); const t2 = live + '.store-back'; fs.symlinkSync(back, t2); fs.renameSync(t2, live); setInstalled(g, cur); }
        throw new Error('installed copy differs (' + bad.length + ' files): ' + (cur ? 'rolled back to ' + cur.version : 'not started')); }
      if (cur && cur.previous && cur.previous !== pkg.version) removeTree(path.join(S, 'games', g + '@' + cur.previous), rj(path.join(S, 'games', g + '@' + cur.previous, '.ultra-store.json'), null));   // keep one version back
      return; }
    // a card (vfat, no links): the old folder moves into the store's old/, the staged one takes its place (both renames in one partition)
    let old = null; if (cur && fs.existsSync(live)) { old = path.join(S, 'old', g + '@' + cur.version + '-' + stamp()); fs.mkdirSync(path.dirname(old), {recursive: true}); fs.renameSync(live, old); } else adopt(g);
    if (was) fs.writeFileSync(path.join(stage, HAND), was);
    fs.renameSync(stage, live); setInstalled(g, {version: pkg.version, size: pkg.size, name: pkg.name, at: new Date().toISOString(), previous: cur?.version || null, by, ...hand});
    const bad = await verifyDir(live, pkg.files);
    if (bad.length) { fs.mkdirSync(path.join(S, 'failed'), {recursive: true}); fs.renameSync(live, path.join(S, 'failed', g + '@' + pkg.version + '-' + stamp())); if (old) { fs.renameSync(old, live); setInstalled(g, cur.preload ? null : cur); } else setInstalled(g, null);
      throw new Error('installed copy differs (' + bad.length + ' files): ' + (old ? 'rolled back to ' + cur.version : 'removed')); }
    if (old && cur.preload) fs.rmSync(old, {recursive: true, force: true}); else if (old) removeTree(old, rj(path.join(old, '.ultra-store.json'), null)); }   // (a preload has no file list of its own; the new copy is checked by now)
  function removeTree(d, man) {   // only the files the package listed (and its own manifest), then the folders left empty; anything else stays
    if (!man || !fs.existsSync(d)) return 0; let n = 0;
    for (const rel of Object.keys(man.files).concat(['.ultra-store.json', '.ultra-store.sig.json'])) { try { fs.unlinkSync(path.join(d, rel)); n++; } catch {} }
    const dirs = new Set(); for (const rel of Object.keys(man.files)) { let p = path.dirname(rel); while (p && p !== '.') { dirs.add(p); p = path.dirname(p); } }
    for (const p of [...dirs].sort((a, b) => b.length - a.length).concat([''])) { try { fs.rmdirSync(path.join(d, p)); } catch {} }
    return n; }
  async function remove(g) {
    const cur = installed()[g]; if (!cur) throw new Error('not installed from the store'); if (systemGames().has(g)) throw new Error('part of the system');
    const b = await busy(); if (b) throw new Error(t('store.err.notNow', {why: b}));
    if (cur.from && cur.hand) { const f = path.join(process.env.R36_DRIVE || '/games', path.basename(cur.from)); if (fs.existsSync(f)) { const to = path.join(path.dirname(f), '.removed', Date.now() + '-' + path.basename(f)); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(f, to); } }   // (its file waits in the games drive's .removed, or the next start would put it back)
    const live = path.join(L.site, g), d = gameDir(g), man = rj(path.join(d, '.ultra-store.json'), null);
    if (L.links) { try { if (fs.lstatSync(live).isSymbolicLink()) fs.unlinkSync(live); } catch {} }
    const n = cur.preload ? 1 : removeTree(d, man); if (cur.preload) fs.rmSync(d, {recursive: true, force: true});   /* (a game that came on the card: its folder goes, its saves stay on the games drive) */ if (cur.previous && L.links) removeTree(path.join(S, 'games', g + '@' + cur.previous), rj(path.join(S, 'games', g + '@' + cur.previous, '.ultra-store.json'), null));
    setInstalled(g, null); scan(); job = {phase: 'done', game: g, pct: 100, msg: 'Removed (saves kept)'}; log(g, 'removed', n, 'files; saves kept in', path.join(prof().dir, g)); roomCheck();
    checkin().catch(() => {}); return {ok: true, files: n, savesKept: fs.existsSync(path.join(prof().dir, g))}; }

  // ---------- cloud saves: the game's state folder as one JSON bundle ----------
  // (each profile has its own saves, settings/profiles.mjs: the playing profile's folder, tagged ?profile= on the store; the first profile
  // keeps the untagged place it always had, so saves backed up before profiles still restore)
  const prof = () => { const d = PROFILES.load(L.state), p = PROFILES.active(L.state); return {dir: PROFILES.savesRoot(L.state, p), tag: p && d.list[0].id !== p.id ? p.id : ''}; };
  const sentKey = (g, t) => t ? t + '/' + g : g, tagQ = (t, first) => t ? (first ? '?' : '&') + 'profile=' + encodeURIComponent(t) : '';
  function bundle(g) { const d = path.join(prof().dir, g), files = {}; let n = 0;
    const w = p => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else if (e.isFile() && !e.name.endsWith('.tmp')) { const b = fs.readFileSync(f); n += b.length; if (n > 48e6) throw new Error('save too big'); files[path.relative(d, f).split(path.sep).join('/')] = b.toString('base64'); } } };
    if (!fs.existsSync(d)) return null; w(d); const h = crypto.createHash('sha256'); for (const k of Object.keys(files).sort()) h.update(k + '\0' + files[k] + '\0'); return {files, sha: h.digest('hex'), bytes: n, at: new Date().toISOString(), platform: platform()}; }
  async function backup(g, force = false) {
    if (OS) return {ok: false, why: 'account'};   // (19 Dec: /api/saves files a save under the console's model name, which every console of that model shares. A card's saves go to the account, ultra_account.mjs)
    const {tag} = prof(), b = bundle(g); if (!b || !Object.keys(b.files).length) return {ok: false, why: 'no save yet'}; const sent = rj(path.join(S, 'saves-sent.json'), {}) || {};
    if (!force && sent[sentKey(g, tag)] === b.sha) return {ok: true, same: true};
    await api('/api/saves/' + encodeURIComponent(L.device) + '/' + g + tagQ(tag, true), {method: 'PUT', body: JSON.stringify(b), headers: {'content-type': 'application/json'}, timeout: 60000});
    sent[sentKey(g, tag)] = b.sha; wj(path.join(S, 'saves-sent.json'), sent); log(g, 'save backed up', b.bytes, 'bytes'); return {ok: true, bytes: b.bytes}; }
  async function restore(g, name) {
    if (OS) throw new Error('not here: saves come back with the account');   // i18n-ok
    const b0 = await busy(); if (b0) throw new Error(t('store.err.notNow', {why: b0}));
    const {dir, tag} = prof(), b = await api('/api/saves/' + g + (name ? '?name=' + encodeURIComponent(name) : '') + tagQ(tag, !name), {timeout: 60000}); if (!b || !b.files || typeof b.files !== 'object') throw new Error('the cloud save could not be read'); const d = path.join(dir, g);
    if (fs.existsSync(d)) { const keep = path.join(S, 'saves-before-restore', g + '-' + stamp()); fs.mkdirSync(path.dirname(keep), {recursive: true}); fs.renameSync(d, keep); log(g, 'save on this device kept at', keep); }
    for (const [rel, b64] of Object.entries(b.files)) { if (rel.includes('..') || path.isAbsolute(rel)) continue; const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, Buffer.from(b64, 'base64')); }
    const sent = rj(path.join(S, 'saves-sent.json'), {}) || {}; sent[sentKey(g, tag)] = b.sha; wj(path.join(S, 'saves-sent.json'), sent);
    job = {phase: 'done', game: g, pct: 100, msg: t('store.restoredFrom', {device: b.device})}; return {ok: true, from: b.device, at: b.at, files: Object.keys(b.files).length}; }

  // ---------- check-in and the idle auto-update ----------
  async function checkin() {
    const inst = {}; for (const [g, x] of Object.entries(installed())) inst[g] = {version: x.version, ok: true, faults: faultsOf(g)};
    return api('/api/checkin', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({device: L.device, platform: platform(), installed: inst, storage: {used: used(), free: free()}})}); }
  function faultsOf(g) {   // the runtime's own log lines for this game since the last check-in (telemetry reads the same logs)
    const logs = L.kind === 'ultra' ? ['/root/ultra-run.log'] : [path.join(HERE, 'log.txt')]; let n = 0;
    for (const f of logs) { try { const t = fs.readFileSync(f, 'utf8').slice(-400000); const re = new RegExp('\\b' + g.replace(/[.]/g, '\\.') + '\\b[^\\n]*FAULT|FAULT[^\\n]*\\b' + g.replace(/[.]/g, '\\.') + '\\b', 'g'); n += (t.match(re) || []).length; } catch {} }
    const seen = rj(path.join(S, 'faults-seen.json'), {}) || {}, d = Math.max(0, n - (seen[g] || 0)); seen[g] = n; try { wj(path.join(S, 'faults-seen.json'), seen); } catch {} return d; }
  // ---------- play reports and ratings (ultra_play.mjs queues them in state/_play/queue): sent in batches, removed once stored ----------
  async function sendPlay() {
    const files = queued(L.state); if (!files.length) return {sent: 0}; const pv = privacy(L.state), on = pv.reports; let sent = 0;
    for (let i = 0; i < files.length; i += 40) { const part = files.slice(i, i + 40), items = [];
      for (const f of part) { const x = rj(f); if (x && (x.kind === 'rating' || (x.kind === 'crash' ? pv.crashes === true : on))) items.push(x); }   // (a crash report only when the player said yes)
      // (crash reports go to the one public intake, the same one the live agent posts to; play reports and ratings to the store)
      for (const cr of items.filter(x => x.kind === 'crash')) { const r = await fetch(CRASH_URL, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({device: L.device, ...cr, message: String(cr.error || cr.message || 'crash').slice(0, 2000)}), signal: AbortSignal.timeout(20000)});
        if (!r.ok) throw new Error('crash intake ' + r.status); }
      items.splice(0, items.length, ...items.filter(x => x.kind !== 'crash'));
      if (items.length) await api('/api/play', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({device: L.device, items}), timeout: 20000});
      for (const f of part) { try { fs.unlinkSync(f); } catch {} } sent += items.length; }
    if (sent) log('play reports sent:', sent); return {sent}; }   // i18n-ok
  let ticking = false;
  async function tick() { langFromSettings(process.env.ULTRA_SETTINGS || path.join(L.state, 'settings.json'));   // every 10 minutes: check in, back up changed saves, and when idle 5 minutes install updates
    if (ticking) return; ticking = true;
    try { const b = await busy(); if (b) { lastBusyAt = Date.now(); return; }
      // every step on its own (19 Dec): the check-in had no answer on r36sgames.com, and nothing after it ever ran, the system update included
      let r = {}, st = null; try { r = await checkin() || {}; } catch (e) { log('check-in waits:', e.message); }   // i18n-ok
      try { st = await state(); } catch (e) { log('store list waits:', e.message); }   // i18n-ok
      // (a card decides by its own list what has an update; a stock console is told by its check-in)
      const updates = OS ? (st && st.online ? st.games.filter(g => g.update && badV()[g.id] !== g.version) : []) : r.updates || [];
      try { await inbox(); } catch (e) { log('sent items:', e.message); }   // i18n-ok
      try { await sendPlay(); } catch (e) { log('play reports wait:', e.message); }   // i18n-ok
      for (const g of Object.keys(installed()).concat(opt.saveAlso || [])) { try { await backup(g); } catch (e) { log(g, 'save backup:', e.message); } }   // i18n-ok
      // the system update first (ultra_update.mjs): fetched in the background now, put on at power-on or after five idle minutes
      try { await SYS.tick(r.system); } catch (e) { log('system update:', e.message); }   // i18n-ok
      if (Date.now() - lastBusyAt < 5 * 60e3) return;
      const hold = holdReason(L.state); if (hold) { if (updates.length) log('game updates wait:', hold); return; }   // i18n-ok
      for (const u of updates) { if (u.needsSystem) continue; if (await busy()) break; try { await install(u.id, 'auto-update'); } catch (e) { log(u.id, 'auto-update did not happen:', e.message); job = {phase: 'failed', game: u.id, msg: e.message}; } }   // i18n-ok
    } catch (e) { log('tick:', e.message); } finally { ticking = false; } }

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
  async function site(p, init = {}) {
    const a = siteAuth(); if (!a) return {status: 0, j: null};
    const r = await fetch(a.base.replace(/\/$/, '') + p, Object.assign({}, init, {headers: Object.assign({authorization: 'Bearer ' + a.token}, init.body ? {'content-type': 'application/json'} : {}), signal: init.signal || AbortSignal.timeout(init.timeout || 10000)}));
    return {status: r.status, j: await r.json().catch(() => null)}; }
  // Per-console status (17 Dec): the account page and the desktop app show this console's OS version, its games and when it last
  // checked in. Posted with the inbox check, at most every 10 minutes unless something changed (POST /api/account/status.json).
  let lastStatus = {at: 0, body: ''};
  async function status() {
    const games = Object.entries(installed()).map(([id, v]) => ({id, version: typeof v === 'string' ? v : (v && v.version) || null}));
    // (18 Dec) playing {game, fps} while a game runs (state/_playing.json, fresh in the last 15 s), else null
    const pl = rj(path.join(L.state, '_playing.json'), null), playing = pl && pl.game && Date.now() - (+pl.at || 0) < 15e3 ? {game: String(pl.game), fps: +pl.fps || 0} : null;
    const body = JSON.stringify({os: osVersion() || platform() || null, games, playing});
    if (body === lastStatus.body && Date.now() - lastStatus.at < 10 * 60e3) return;
    if (body !== lastStatus.body && lastStatus.lite === (playing && playing.game) && Date.now() - lastStatus.at < 30e3) return;   /* (only the fps moved: at most every 30 s) */
    try { const r = await site('/api/account/status.json', {method: 'POST', body}); if (r.status === 200) lastStatus = {at: Date.now(), body, lite: playing && playing.game}; }
    catch (e) { log('status not posted:', e.message); } }
  async function inbox(force = false) {
    if (inboxBusy || (!force && Date.now() < inboxOffUntil)) return {skipped: true};
    const b = await busy(); if (b) return {skipped: b};
    const n = network(); if (!n.ok) return {skipped: n.why}; const pw = power(); if (!pw.ok) return {skipped: 'battery'};
    inboxBusy = true; const done = [], passAt = Date.now();
    try {
      await removePending(passAt);
      const r = await site('/api/account/inbox.json'); if (!r.status) return {skipped: 'not paired'};
      if (r.status === 404) { inboxOffUntil = Date.now() + 30 * 60e3; return {off: true}; }
      if (r.status === 503) { inboxOffUntil = Date.now() + 10 * 60e3; return {notSigning: true}; }
      if (r.status !== 200 || !r.j || !Array.isArray(r.j.items)) throw new Error('inbox ' + r.status);
      for (const it of r.j.items) {
        if (!it || !/^[a-z0-9]{6,30}$/.test(String(it.id))) continue;
        const bad = rj(SBAD, {}) || {}, mark = String(it.sig || '') + String(it.sha256 || ''); if (bad[it.id] === mark) continue;
        if (await busy()) break;
        try { const got = it.kind === 'remove' ? removeNote(it) : await receive(it); const ok = await site('/api/account/received.json', {method: 'POST', body: JSON.stringify({id: it.id})});
          if (ok.status !== 200) log('sent item', it.id, 'installed; received not taken yet:', ok.status);
          const list = rj(SENT, []) || []; list.unshift(Object.assign({id: it.id, name: String(it.name || ''), at: Date.now()}, got)); wj(SENT, list.slice(0, 30)); done.push(it.id); }
        catch (e) { log('sent item', it.id, String(it.name || ''), 'not installed:', e.message); if (!/^not now/.test(e.message)) { bad[it.id] = mark; wj(SBAD, bad); } } }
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
    if (!signin) return {status: me ? 'signed-in' : 'none', account: me ? me.account : ''};
    const left = Math.max(0, Math.round((signin.until - Date.now()) / 1000));
    return {status: signin.status, code: signin.code, uri: signin.uri, uriComplete: signin.uriComplete, left, account: signin.account || (me ? me.account : ''), error: signin.error || ''}; };
  // (Brief 1) the QR is the way in; on a kid profile the address names the child (&kid=, the parent's pick from the link, else the profile's name)
  const withKid = u => { const p = PROFILES.active(L.state); if (!p || !p.kid) return u; try { const x = new URL(u); x.searchParams.set('kid', p.link || p.name); return x.href; } catch { return u; } };
  async function signinStart() { const base = siteBase(); signin = {status: 'starting', base};
    try { const r = await siteStart(base); if (!r || !r.pair || !r.code) throw new Error('the site gave no code');
      signin = {status: 'pending', base, pair: String(r.pair), code: String(r.code), uri: String(r.verification_uri || base + '/setup/'),
        uriComplete: withKid(String(r.verification_uri_complete || base + '/setup/?code=' + encodeURIComponent(r.code))), every: Math.max(0, Number(r.interval ?? 5)) * 1000, next: 0,
        until: Date.now() + Math.max(1, Number(r.expires_in ?? 600)) * 1000};
      log('sign-in: code shown, waiting for the website'); }
    catch (e) { signin = {status: 'error', base, error: e.message, until: 0}; log('sign-in: no code:', e.message); }
    return signinView(); }
  async function signinPoll() { const s = signin; if (!s || s.status !== 'pending') return signinView();
    if (Date.now() >= s.until) { s.status = 'expired'; log('sign-in: the code ran out'); return signinView(); }
    if (Date.now() < s.next || s.asking) return signinView();
    s.asking = true; s.next = Date.now() + s.every;
    try { const r = await sitePoll(s.base, s.pair); if (signin !== s) return signinView();
      if (['approved', 'denied', 'expired'].includes(r.status)) { s.status = r.status; s.account = r.account || ''; log('sign-in:', r.status);
        if (r.status === 'approved') { inbox(true).catch(e => log('sent items after sign-in:', e.message)); MG.pass(true).catch(e => log('my games after sign-in:', e.message)); } } }
    catch (e) { log('sign-in poll:', e.message); }
    finally { s.asking = false; }
    return signinView(); }
  const signinCancel = () => { signin = null; return signinView(); };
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
    setRemoving(x => { x[g] = {at: Date.now(), by: 'account', note: m.id}; }); log('remove note for', g, ': removed at the next sync unless undone'); return {kind: 'remove', game: g, pending: true}; }
  // a Remove made on the console whose Undo window is over is done now, not at the next sync: the room is there at once (Undo deletes the mark)
  const removeDue = () => { const due = Object.entries(removing()).filter(([, e]) => e.by === 'console' && e.at <= Date.now() - UNDO_MS);
    return due.length ? removePending(Math.max(...due.map(([, e]) => e.at)) + 1, 'console') : Promise.resolve(); };
  // the next sync: every remove marked before this pass and not undone is done now (the Store's remove keeps saves)
  async function removePending(before, by = null) { for (const [g, e] of Object.entries(removing())) { if (!(e.at < before) || (by && e.by !== by)) continue;
      try { const r = await run(() => remove(g)); log('removed', g, 'from the account note', r && r.ok === false ? '(not: ' + (r.error || '') + ')' : ''); } catch (e2) { log('remove', g, e2.message); }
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
    const files = unzip(fs.readFileSync(file));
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
    let cat = lastCat; try { cat = await api('/api/catalog?device=' + encodeURIComponent(L.device)); lastCat = cat; } catch {}
    const e = cat && cat.games.find(x => x.id === g); return {update: !!(e && isUpdate(inst, e.version, g) && !e.needsSystem && badV()[g] !== e.version), version: e ? e.version : null, installed: inst.version}; }
  const queueAfterQuit = (g, relaunch) => { if (!ID.test(g)) throw new Error('bad game'); after.set(g, {relaunch: !!relaunch || !!after.get(g)?.relaunch, at: new Date().toISOString()}); saveAfter(); return {ok: true, queued: g, relaunch: after.get(g).relaunch}; };
  async function afterQuit(start = g => fetch('http://127.0.0.1:8082/start?game=' + encodeURIComponent(g), {signal: AbortSignal.timeout(3000)})) {
    if (!after.size || await busy()) return [];
    const done = [];
    for (const [g, a] of [...after]) {
      if (!a.relaunch && holdReason(L.state)) { after.delete(g); saveAfter(); continue; }   // (not picked by the player: the auto-update setting still rules)
      try { await api('/api/catalog?device=' + encodeURIComponent(L.device)).then(c => { lastCat = c; }); } catch {}
      const v = offered(g);
      if (v && badV()[g] === v) log(g, v, 'failed its check before: skipped until a newer version is offered');
      else try { await run(() => install(g, 'after-quit')); done.push(g); } catch (e) { log(g, 'after-quit update did not happen:', e.message);
        if (v && /checksum differs|refused|staged copy differs|installed copy differs/.test(e.message)) { const b = badV(); b[g] = v; wj(BV, b); } }
      after.delete(g); saveAfter();
      if (a.relaunch) try { await start(g); } catch (e) { log(g, 'restart after update:', e.message); } }
    return done; }

  // (the R36 Ultra takes releases into slots; the R36 Games OS card takes signed bundles: the same state() either way)
  const SYS = (updaterKind() === 'bundle' ? makeBundleUpdater : makeSystemUpdater)({L, api, base: () => base, download, sha, busy, log, platform, lastBusyAt: () => lastBusyAt});
  async function run(fn) {   // one job at a time; its outcome stays in job for the app
    if (['downloading', 'updating', 'checking', 'switching'].includes(job.phase)) throw new Error(t('store.err.busy', {game: job.game}));
    try { return await fn(); } catch (e) { const why = plainError(e.message), game = e.game || job.game;
      job = {phase: 'failed', game, msg: e.message, error: e.message, why, need: e.need || 0}; log(game || '', 'stopped (' + why + '):', e.message);
      if (why === 'space' && e.needTotal && game) roomWait = {g: game, needTotal: e.needTotal}; throw e; } }
  // A GAME WAITING FOR ROOM: when a Remove leaves enough free space, it syncs by itself (the tile goes from "Needs 61 MB more" to Syncing)
  let roomWait = null;
  function roomCheck() { const w = roomWait, f = free(); if (!w || f == null || f < w.needTotal) return false; roomWait = null; log(w.g, 'there is room now: syncing');
    setTimeout(() => { job = {phase: 'starting', game: w.g, pct: 0}; run(() => install(w.g)).catch(e => log(w.g, e.message)); }, 300); return true; }

  // MY GAMES (ultra_mygames.mjs): Store games added on the website come on by themselves, one at a time, never during play
  const MG = makeMyGames({L, kept: (g, v) => tooBig(g, v), site, api, install, installMine, run, busy: opt.busy || busy, installed, systemGames, job: () => job, log, queueAfterQuit: (g, r) => queueAfterQuit(g, r), running: opt.running});   // (opt.busy: tests)
  // (24 Dec 2026: with no name given, four letters of this console's own network name go behind it, the same ones the app link shows, so two consoles nearby can be told apart)
  const consoleName = () => (rj(process.env.R36_NAME_FILE || '/opt/r36/state/console-name.json', {}) || {}).name || shownName(cat0name()), cat0name = () => (lastCat && lastCat.device && lastCat.device.name) || '';
  let asker = null; const ASK = () => asker || (asker = cloudApi({queue: '_kidask_queue.json'}));   // (its own queue file: ultra-run's cloud door keeps _cloud_queue.json)
  if (PROFILES.isKid(L.state)) setTimeout(() => ASK().flush().catch(() => {}), 5000).unref?.();   // (asks left from before a restart)
  const PEOPLE = makePeople({state: L.state, device: () => siteDeviceId() || L.device, name: consoleName, site, log, nearbyOnly: () => PROFILES.isKid(L.state)});
  const SYNC = makeSync({L, site, status: () => status(), installed, install: (g, why) => run(() => installAny(g, why)), busy: opt.busy || busy, running: opt.running || (async () => { try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); return j.running ? String(j.game || '') : ''; } catch { return ''; } }),
    remove: g => run(() => remove(g)), removing: () => removing(), setRemoving: f => setRemoving(f), removePending: t => removePending(t), removeDue: () => removeDue(), roomWait: () => roomWait, inbox: f => inbox(f), mygames: MG, tick: () => tick(), network, log, setTile: (g, v) => setTile(L.state, g, v)});

  // EACH DOOR ASKS FOR ITSELF (20 Dec 2026): what is on this console, and who sees a game, is never changed by a child, whatever the screen offered. A grown-up who gave the PIN may (Settings).
  // The console's own updates, the account's sync and a parent's Allow do not come through these doors
  const mayChange = () => PROFILES.mayChange(L.state, ((rj(process.env.ULTRA_SETTINGS || path.join(L.state, 'settings.json'), {}) || {}).access || {}).kid);
  const GROWNUP = new Set(['install', 'update', 'update-all', 'remove', 'remove-later', 'undo-remove', 'want', 'unwant', 'share', 'receive-share', 'restore'].map(x => '/store/' + x));
  // A PAIRED COMPUTER IS A GROWN-UP'S: only a grown-up can trust one (ultra_trust.mjs), and it may do its work while a child plays. The OS's app link shows it with a word it reads from a file
  // only the system can read, made new at every start; a game's page can ask this service, but cannot know the word
  const PASSF = process.env.R36_STORE_PASS || '/run/r36-store-pass', PASS = crypto.randomBytes(24).toString('hex'); const fromLink = q => q.headers['x-r36-pass'] === PASS;
  function serve(port = 8083) { try { fs.writeFileSync(PASSF + '.new', PASS, {mode: 0o600}); fs.renameSync(PASSF + '.new', PASSF); } catch {}
    const send = (r, c, b) => { r.writeHead(c, {'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store'}); r.end(JSON.stringify(b)); };
    // (the door for fenced games, ultra_game_door.mjs: only on a console whose launcher has made its folder, so off everywhere else)
    { const D = path.join(process.env.R36_DOOR_RUN || '/run', 'r36-door'), V = path.join(process.env.R36_DOOR_RUN || '/run', 'r36-view'); let t = null; const see = () => { if (!fs.existsSync(D)) return; clearInterval(t); import('./ultra_game_door.mjs').then(m => m.openDoors({dir: D, views: V, state: L.state, log: (...a) => log(...a)})).catch(e => log('door:', e.message)); }; if (process.platform === 'linux') { t = setInterval(see, 2000); t.unref(); see(); } }
    const LIB = makeLibrary(L, {log: (...a) => log('library:', ...a)});   // the Library section and Studio (ultra_library.mjs)
    const srv = http.createServer(async (q, r) => { langFromSettings(process.env.ULTRA_SETTINGS || path.join(L.state, 'settings.json'));   // (messages in the player's language)
      const u = new URL(q.url, 'http://x'), g = String(u.searchParams.get('id') || '');
      try { if (GROWNUP.has(u.pathname) && !fromLink(q) && !mayChange()) { log('refused, a child is playing:', u.pathname, g); return send(r, 403, {ok: false, error: 'kid', why: 'kid'}); }
        if (await LIB.handle(q, r, u, send)) return; switch (u.pathname) {
        case '/store/state': return send(r, 200, await state());
        case '/store/job': return send(r, 200, job);
        case '/store/system': return send(r, 200, SYS.state());
        case '/store/badge': return send(r, 200, Object.assign({updates: 0}, rj(path.join(S, 'badge.json'), {}) || {}, {auto: autoUpdateOn(L.state)}));   // (Settings: the count on Updates)
        case '/store/system-update': {   // "Check for updates now": asks the store, then fetches and installs without the idle wait (still never during play)
          const go = u.searchParams.get('install') === '1';
          // a card (19 Dec): the OS feed is asked by itself, with or without the Store, and answered before this does, so "up to date" is never said unasked
          if (SYS.ask) { let e = null; try { await SYS.ask(); } catch (x) { e = x.message; } if (e) return send(r, 200, Object.assign(SYS.state(), {online: false, error: e}));
            SYS.tick(null, go).catch(x => log('system update:', x.message)); return send(r, 200, Object.assign(SYS.state(), {online: true, started: go})); }   // i18n-ok
          let c2 = null; try { c2 = await api('/api/catalog?device=' + encodeURIComponent(L.device)); lastCat = c2; } catch (e) { return send(r, 200, Object.assign(SYS.state(), {online: false, error: e.message})); }
          SYS.note(c2.system); SYS.tick(c2.system, go).catch(e => log('system update:', e.message));   // i18n-ok
          return send(r, 200, Object.assign(SYS.state(), {online: true, started: go})); }
        case '/store/new': return send(r, 200, {added: scan(u.searchParams.get('via') || 'update'), fresh: freshList(L.state), sent: rj(SENT, []) || []});
        case '/store/unit': return send(r, 200, await unit());
        case '/store/mygames': { if (!g) return send(r, 200, MG.state()); const v = (u.searchParams.get('open') === '1' ? MG.front(g) : MG.view(g)) || {id: g, phase: 'none'}; return send(r, 200, v.error ? Object.assign({}, v, {why: plainError(v.error)}) : v); }
        case '/store/signin': return send(r, 200, u.searchParams.get('start') === '1' ? await signinStart() : u.searchParams.get('cancel') === '1' ? signinCancel() : await signinPoll());
        case '/store/game': return send(r, 200, await api('/api/game/' + encodeURIComponent(g) + '?device=' + encodeURIComponent(L.device)));
        case '/store/install': case '/store/update': run(() => install(g)).catch(e => log(g, e.message)); job = Object.assign({phase: 'starting', game: g, pct: 0}); return send(r, 200, {ok: true, started: true});
        case '/store/mine': return send(r, 200, await mine(g));
        case '/store/after-quit': return send(r, 200, queueAfterQuit(g, u.searchParams.get('relaunch') === '1'));
        case '/store/remove': return send(r, 200, await run(() => remove(g)));
        // (18 Dec) Add on a console with no Wi-Fi: on the list, greyed "Syncs when connected to your computer", taken by the desktop app over the cable
        case '/store/wanted': return send(r, 200, wantedList());
        // PLAY WITH (ultra_people.mjs): nearby and remembered people; pressing one asks to host and starts the game; an invite's Join
        case '/store/people': return send(r, 200, {people: PEOPLE.playable(), played: PEOPLE.played(), invites: PEOPLE.invites(), kid: PROFILES.isKid(L.state)});
        // SHARE ON A KID PROFILE (Brief 1, 9.4): no publish; the child picks people played with and the parent gets one Allow
        case '/store/kidask': { if (!PROFILES.isKid(L.state)) return send(r, 400, {error: 'not a kid profile'});
          return send(r, 200, await ASK().ask(g, String(u.searchParams.get('to') || '').split(',').filter(Boolean))); }
        case '/store/play-with': case '/store/join': { const x = u.pathname === '/store/join' ? PEOPLE.join(g, u.searchParams.get('code')) : PEOPLE.playWith(g, u.searchParams.get('to'));
          if (x.ok) fetch('http://127.0.0.1:8082/start?game=' + encodeURIComponent(g)).catch(() => {}); return send(r, x.ok ? 200 : 400, x); }
        // SHARE over the cable (18 Dec): the other console's link serves the signed package (link.mjs /v1/share); this console's normal check decides
        case '/store/cable': return send(r, 200, {cable: (() => { try { return fs.readFileSync(process.env.R36_CABLE_FLAG || '/run/r36-cable', 'utf8').trim(); } catch { return ''; } })()});
        case '/store/receive-share': { const x = await receiveShare(g, String(u.searchParams.get('from') || '')); return send(r, x.ok === false && x.error === 'bad request' ? 400 : 200, x); }
        case '/store/share': { const x = PEOPLE.share(g); return send(r, x.ok ? 200 : 400, x); }
        case '/store/sync-now': SYNC.poke('press').catch(e => log('sync:', e.message)); return send(r, 200, {ok: true});   // (a press on the console)
        case '/store/sync': return send(r, 200, rj(path.join(L.state, '_sync.json'), {}) || {});
        case '/store/removing': return send(r, 200, {games: removing()});
        case '/store/remove-later': { if (!ID.test(g || '') || systemGames().has(g)) return send(r, 400, {error: 'not removable'}); setRemoving(x => { x[g] = {at: Date.now(), by: 'console'}; }); setTimeout(() => removeDue().catch(e => log('remove:', e.message)), UNDO_MS + 100); return send(r, 200, {ok: true}); }   // (Settings > Storage: Removed, Undo until the next sync)
        case '/store/undo-remove': { const had = !!removing()[g]; setRemoving(x => { delete x[g]; }); return send(r, 200, {ok: had}); }
        case '/store/want': { if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(g || '')) return send(r, 400, {error: 'bad id'}); const w = wantedList(); if (!w.games.some(x => x.id === g)) w.games.push({id: g, name: String(u.searchParams.get('name') || g).slice(0, 80), at: Date.now()}); wj(WANTF(), w); return send(r, 200, {ok: true}); }
        case '/store/unwant': { const w = wantedList(); w.games = w.games.filter(x => x.id !== g); wj(WANTF(), w); return send(r, 200, {ok: true}); }
        case '/store/update-all': { const s = await state(); (async () => { for (const x of s.games.filter(y => y.update)) await run(() => install(x.id, 'update-all')).catch(e => log(x.id, e.message)); })(); return send(r, 200, {ok: true, started: s.updates}); }
        case '/store/backup': return send(r, 200, await backup(g, true));
        case '/store/save-sync': {   // the shared shell's save sync ("saves": "sync"), two calls:
          // push=1&key=K&want=H (on quit, after 5 idle minutes): answered at once; the backup runs only once the runtime has written that
          // save (key K hashing to H) to state/<game>/localStorage.json, and is skipped, never sent stale, if it is not there within 10 s.
          // no push: the cloud copy of the game's localStorage.json, which ultra-run.mjs merges in before the page loads (adoptNewer).
          if (u.searchParams.get('push') === '1') { const k = String(u.searchParams.get('key') || ''), want = String(u.searchParams.get('want') || '');
            onDisk(path.join(L.state, g, 'localStorage.json'), k, want).then(ok => ok ? backup(g).then(x => log(g, 'save sync: on disk, backed up', JSON.stringify(x))) : log(g, 'save sync: the save never reached the disk, nothing sent')).catch(e => log(g, 'save sync:', e.message));
            return send(r, 200, {ok: true, queued: true}); }
          const b = await api('/api/saves/' + g, {timeout: 15000}), f = b && b.files && b.files['localStorage.json'];
          let store = null; if (f) try { store = JSON.parse(Buffer.from(f, 'base64').toString('utf8')); } catch {}
          return send(r, 200, {ok: true, at: b && b.at, from: b && b.device, store}); }
        case '/store/restore': return send(r, 200, await run(() => restore(g, u.searchParams.get('name'))));
        default: return send(r, 404, {error: 'not found'}); } }
      catch (e) { return send(r, 200, {ok: false, error: e.message}); } });
    srv.on('error', e => log('cannot listen on 127.0.0.1:' + port, e.message)).listen(port, '127.0.0.1', () => log('store client on 127.0.0.1:' + port, 'device', L.device, 'store folder', S));   // i18n-ok
    // THE SYNC ENGINE (18 Dec, ultra_sync.mjs): one loop in place of the 10 minute tick, the stamp poll, the inbox and My games timers
    if (process.env.ULTRA_PEOPLE !== '0') PEOPLE.start();
    setInterval(() => status().catch(() => {}), 15e3).unref();   /* (a game starting or stopping, and its fps, reach the site within seconds; the post is skipped when nothing changed) */
    if (process.env.ULTRA_SYNC_ENGINE !== '0') SYNC.start({live: poke => { const a = siteAuth(); return liveLine({url: process.env.ULTRA_LIVE_URL || 'wss://net.r36sgames.com/live', token: a && a.token, device: siteDeviceId(), onPoke: poke, log,
      fallback: () => process.env.ULTRA_LIVE_SYNC !== '0' ? MG.live() : null}); }});
    // 13 Dec: a published game used to wait up to 10 minutes for the next tick; the store's stamp is polled every minute
    // (one tiny GET) and a change runs the tick at once (installs still wait for 5 idle minutes, never during play)
    setInterval(() => afterQuit().catch(e => log('after-quit:', e.message)), 3000).unref(); setTimeout(scan, 3000); setInterval(scan, 5000).unref(); if (process.env.ULTRA_SYNC_ENGINE === '0') { setTimeout(tick, 60e3); setInterval(tick, 10 * 60e3); setInterval(() => inbox().catch(() => {}), 2 * 60e3).unref(); MG.start(); } return srv; }
  return {installMine, receiveShare, sync: () => SYNC, status, removePending, setRemoving, removing, undoRemove: g => setRemoving(x => { delete x[g]; }), state, inbox, unit, signinStart, signinPoll, signinCancel, sentList: () => rj(SENT, []) || [], mine, queueAfterQuit, afterQuit, afterQueue: () => Object.fromEntries(after), install, remove, backup, restore, checkin, sendPlay, verify, busy, serve, tick, scan, layout: L, installed, system: SYS, mygames: MG, removeDue, roomWait: () => roomWait, job: () => job}; }

// ---------- save sync helpers (the shell's "saves": "sync"; ultra-run.mjs runs adoptNewer before a game's page loads) ----------
// saveHash: the same 32-bit FNV-1a as saveHash in kit/shell/ultra-shell.mjs, so the game can name the exact save it wrote
export const saveHash = s => { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
// onDisk: true once the file holds key k whose value hashes to want; false after the timeout (the caller then sends nothing)
export const onDisk = (file, k, want, ms = 10000, every = 100) => new Promise(res => { const end = Date.now() + ms;
  const look = () => { let v; try { v = JSON.parse(fs.readFileSync(file, 'utf8'))[k]; } catch {} if (typeof v === 'string' && saveHash(v) === want) return res(true); if (Date.now() >= end) return res(false); setTimeout(look, every); }; look(); });
// adoptNewer: for every shell save (a {v, at, data} value) the newest copy wins and the other stays as <key>-bak: a newer cloud copy
// replaces this device's (taken), an older one is kept as this device's -bak (kept); equal times change nothing. Runs before the page
// loads, so a game never holds values that change under it.
const atOf = v => { try { const w = JSON.parse(v); return w && typeof w === 'object' && w.data ? +w.at || 0 : -1; } catch { return -1; } };
export function adoptNewer(local, cloud) { const took = [], kept = [];
  for (const [k, v] of Object.entries(cloud || {})) { if (k.endsWith('-bak') || typeof v !== 'string') continue; const c = atOf(v), m = atOf(local[k] ?? ''); if (c <= 0 || c === m) continue;
    if (c < m) { if (local[k + '-bak'] !== v) { local[k + '-bak'] = v; kept.push(k); } continue; }
    if (typeof local[k] === 'string' && local[k]) local[k + '-bak'] = local[k]; local[k] = v; took.push(k); }
  return {took, kept}; }

// (15 Dec 2026: on the Ultra this file is started through the release's links, /opt/ultra-run -> /opt/ultra-release/current, while import.meta.url
// is the real path: the two never matched, so it ended at once with no word and the console had no updates, counts or cloud saves)
const startedHere = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && startedHere()) {
  const [cmd, g, x] = process.argv.slice(2), c = makeClient();
  const out = v => console.log(JSON.stringify(v, null, 1));
  const f = {serve: () => c.serve(+(process.env.ULTRA_STORE_PORT || 8083)), state: () => c.state().then(out), install: () => c.install(g).then(out), update: () => c.install(g).then(out),
    remove: () => c.remove(g).then(out), backup: () => c.backup(g, true).then(out), restore: () => c.restore(g, x).then(out), checkin: () => c.checkin().then(out), play: () => c.sendPlay().then(out), new: async () => out({added: c.scan(g || 'update'), fresh: freshList(c.layout.state)}), verify: () => c.verify(g).then(out),
    'update-all': async () => { const s = await c.state(); for (const y of s.games.filter(z => z.update)) out(await c.install(y.id)); }}[cmd];
  if (!f) { console.log('usage: node ultra_store_client.mjs serve|state|install G|update G|remove G|backup G|restore G [name]|checkin|new [via]|verify G|update-all'); process.exit(2); }   // i18n-ok
  Promise.resolve(f()).catch(e => { console.error('[store]', e.message); process.exit(1); });
}
