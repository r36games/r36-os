// Checked-against: ultra-run.mjs (layers: canvases marked data-ultra-layer / data-ultra-top drawn over the picture, host.NC,
// host.sound, host.SITE, host.screen), ultra_store_client.mjs (deviceLayout: store/installed.json, release INSTALL-MAP.json,
// state folder), games/_home/home.mjs (tile list from the launcher's /menu, which lists every folder with ultra-game.json
// except home/settings/needsWifi/menu:false), releases/profiles/r36s.json (games it leaves out), 12 Dec 2026.
// NEW GAMES, console style, on every device. One small file kept in the device's state folder (state/_newgames.json):
//   seen   every game folder this device has had (the first look only learns, it never announces)
//   fresh  {id: {name, at, via}}: games that arrived and were not opened yet (the NEW label, the STORE tile's count)
//   queue  arrivals not yet read by watchNew (no card over the picture since 18 Dec: the home menu shows NEW and the NEWEST GAME tile)
// A game is new when its folder first appears (a store install, a store auto-update, a system release, a USB or card update).
// Its mark goes the first time it is launched. A device for a kid (the r36s profile, or a store profile with a maxRating)
// never announces a game its profile does not give it, nor a teen / mature / city game.
import {setTimeout} from './ultra_realtime.mjs';
import {swap as swapFile} from './ultra_saves.mjs';
import {readFileSync, writeFileSync, renameSync, readdirSync, existsSync, mkdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {t} from './lang/index.mjs'; import {everyOf} from './ultra_report.mjs';

const FILE = '_newgames.json';   // (inside the device's state folder)
const NOT_GAMES = new Set(['_home', 'store', 'ultra-settings', 'together', 'art']);
const KID_NEVER = new Set(['strike', 'last-fare', 'lastfare', 'seaside-taxi']);   // (games for grown-ups)
const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { try { mkdirSync(path.dirname(f), {recursive: true}); swapFile(f, JSON.stringify(v)); return true; } catch { return false; } };
const load = root => { const s = rj(path.join(root, FILE), null); return s && Array.isArray(s.seen) ? Object.assign({fresh: {}, queue: [], gone: {}, updated: {}}, s) : null; };

// Renamed game ids, old -> new, the one place they are kept. A device that had the old id keeps its saves and NEW marks:
// migrateIds moves state/<old> to state/<new> (only when the new one is missing) and rewrites _newgames.json, once.
export const ID_RENAMES = {'demo': 'duskwing', 'heave': 'barrel-bay', 'last-fare': 'seaside-taxi', 'hollow': 'surf-break', 'ranges': 'hills-rally'};
export function migrateIds(root) {
  for (const [o, n] of Object.entries(ID_RENAMES)) try { if (existsSync(path.join(root, o)) && !existsSync(path.join(root, n))) renameSync(path.join(root, o), path.join(root, n)); } catch {}
  const s = load(root); if (!s) return; const m = id => ID_RENAMES[id] || id; const key = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [m(k), v]));
  if (!s.seen.some(id => ID_RENAMES[id]) && !Object.keys(s.fresh).concat(Object.keys(s.gone)).some(id => ID_RENAMES[id]) && !s.queue.some(q => ID_RENAMES[q.id])) return;
  s.seen = [...new Set(s.seen.map(m))]; s.fresh = key(s.fresh); s.gone = key(s.gone); s.queue = s.queue.map(q => ({...q, id: m(q.id)})); wj(path.join(root, FILE), s); }

// the games this device lists in its menu (the same rule as the launchers)
// THE GAME INDEX (index: a file, 0.3.6): the list kept with the games folder's change time, in memory and in that file. A game added,
// taken off or swapped (the store's .store-new rename, the own-games copy) changes that time, and only then are the folders read again;
// the menu's look every 2 s and its first look at start read one stat instead of every game's settings. (A settings file edited in place,
// a game's own folder, is seen at the next change of the folder list; the menu's list itself comes from the launcher, never from here.)
const IDX = new Map();
export function menuGames(site, index = null) {
  let mt = 0; if (index) { try { mt = statSync(site).mtimeMs; } catch { return {}; } const m = IDX.get(index); if (m && m.site === site && m.mt === mt) return m.games;
    const j = rj(index); if (j && j.site === site && j.mt === mt && j.games && typeof j.games === 'object') { IDX.set(index, j); return j.games; } }
  const out = scanGames(site); if (index) { const j = {site, mt, games: out}; IDX.set(index, j); wj(index, j); } return out; }
function scanGames(site) {
  const out = {}; let names = []; try { names = readdirSync(site); } catch { return out; }
  for (const id of names) { if (id.startsWith('_') || id.startsWith('.') || /\.store-(new|back)$/.test(id) || NOT_GAMES.has(id)) continue;
    const c = rj(path.join(site, id, 'ultra-game.json')); if (!c || c.menu === false || c.home || c.settingsApp || c.storeApp || c.needsWifi) continue;
    out[id] = c; }
  return out; }

// who may be told about a game on this device (layout: ultra_store_client.mjs deviceLayout)
export function allowedOn(L) {
  const kid = L && L.kind !== 'os' && (L.profile === 'r36s' || L.kids);   // (a card is never a kid's console by its model: the kid profile decides, settings/profiles.mjs)
  if (!kid) return () => true;
  const map = rj(path.join(L.release, L.kind === 'ultra' ? 'current' : '', 'INSTALL-MAP.json'), null), given = new Set();
  if (map) for (const k of Object.keys(map.files || map)) { const x = /^games\/([^/]+)\//.exec(k); if (x) given.add(x[1]); }
  const prof = rj(path.join(L.release, 'profile.json'), null); if (prof && prof.games) for (const g of prof.games) given.add(g);
  const store = rj(path.join(L.store, 'installed.json'), {}) || {};
  return (id, c = {}) => !KID_NEVER.has(ID_RENAMES[id] || id) && !c.private && !['teen', 'mature'].includes(c.rating) && !c.city && (given.has(id) || !!store[id]); }

// look at the game folders; record what arrived. Returns the ids that are new this time.
export function scanNew(site, root, {allowed = () => true, via = 'update', now = Date.now(), index = null} = {}) {
  const games = menuGames(site, index), ids = Object.keys(games); let s = load(root);
  if (!s) { wj(path.join(root, FILE), {seen: ids, fresh: {}, queue: [], gone: {}, since: now}); return []; }   // (first look: learn only)
  const seen = new Set(s.seen), added = []; let changed = false;
  for (const id of ids) { if (seen.has(id)) continue; seen.add(id); changed = true;
    if (s.gone[id] && now - s.gone[id] < 10 * 60e3) { delete s.gone[id]; continue; }   // (back within minutes: the same game swapped in place, not a new one)
    delete s.gone[id]; if (!allowed(id, games[id])) continue;
    const c = games[id]; s.fresh[id] = {name: c.name || id.toUpperCase(), at: now, via}; s.queue.push({id, name: c.name || id.toUpperCase(), cover: c.art && c.art.cover || null, at: now, via}); added.push(id); }
  for (const id of [...seen]) if (!games[id]) { seen.delete(id); s.gone[id] = now; delete s.fresh[id]; s.queue = s.queue.filter(q => q.id !== id); changed = true; }   // (removed: forgotten, so a later install is new again)
  for (const [id, t] of Object.entries(s.gone)) if (now - t > 864e5) { delete s.gone[id]; changed = true; }
  if (changed) { s.seen = [...seen]; wj(path.join(root, FILE), s); }
  return added; }

// UPDATED (14 Dec): a game a store update replaced shows NEW on its tile and "Updated: what's new" in its details,
// for UPDATED_MS or until it is played (markLaunched). {id: {at, from, to, notes, auto}}
// GAMES ARRIVING (18 Dec, device journey): <state>/_incoming.json {total, done, at, from}, written by the OS link (POST /v1/incoming: a
// computer syncing games) and by ultra_mygames.mjs (the account's My games on Wi-Fi). The top line shows one still arrow while
// any is coming (29 Dec 2026); Downloads says which. total 0, all done, or a file older than 2 minutes: nothing arriving.
export const INCOMING_FILE = '_incoming.json', INCOMING_STALE = 120e3;
export function syncingOf(j, now = Date.now()) {
  if (!j || !(+j.total > 0) || !Number.isFinite(+j.at) || now - +j.at > INCOMING_STALE) return null;
  const total = Math.floor(+j.total), done = Math.min(total, Math.max(0, Math.floor(+j.done || 0))); if (done >= total) return null;
  return {total, done, left: total - done, frac: done / total}; }
export const readIncoming = (root, now = Date.now()) => syncingOf(rj(path.join(root, INCOMING_FILE)), now);
// (0.3.10) a new card, or one just updated, makes its games ready in the background (the OS's shader-warm.sh writes how far it is): {total, done, at}; nothing when it has not been heard of for ten minutes
export const readReady = (f = process.env.ULTRA_GETTING_READY || '/run/r36-getting-ready.json', now = Date.now()) => { const j = rj(f); const n = j && +j.total, d = j && +j.done; return n > 0 && d >= 0 && d < n && Math.abs(now - (+j.at || 0)) < 600e3 ? {ready: true, total: n, done: d, left: n - d, frac: d / n, ...(j.held ? {held: true} : {})} : null; };
export const readyText = g => g ? t(g.held ? 'sys.ready.held' : 'sys.ready', {d: g.done, n: g.total}) : '';
export const writeIncoming = (root, total, done, from = 'account') => wj(path.join(root, INCOMING_FILE), {total, done, at: Date.now(), from});
export const UPDATED_MS = 3 * 864e5;
export function markUpdated(root, id, info = {}, now = Date.now()) { const s = load(root); if (!s) return false; if (!info) delete s.updated[id]; else s.updated[id] = Object.assign({}, info, {at: now}); return wj(path.join(root, FILE), s); }
export function updatedList(root, now = Date.now()) { const s = load(root); return s ? Object.fromEntries(Object.entries(s.updated).filter(([, v]) => v && now - v.at < UPDATED_MS)) : {}; }
export function freshList(root) { const s = load(root); return s ? s.fresh : {}; }
export function markLaunched(root, id) { const s = load(root); if (!s || (!s.fresh[id] && !s.updated[id] && !s.queue.some(q => q.id === id))) return false;
  delete s.fresh[id]; delete s.updated[id]; s.queue = s.queue.filter(q => q.id !== id); return wj(path.join(root, FILE), s); }
export function takeQueue(root) { const s = load(root); if (!s || !s.queue.length) return []; const q = s.queue; s.queue = []; wj(path.join(root, FILE), s); return q; }

// ---------- watching for new games (every ultra-run program) ----------
// No card over the picture (18 Dec 2026: "the latest game thing is slop ... its a popup that just gets in the way and the progress
// loader loads backwards"). A new game shows on the home menu itself: its NEW tile mark, and the NEWEST GAME tile (games/_home/home.mjs).
// This only looks at the game folders (the home menu) and empties the old notice queue, then asks a program that draws on change for a frame.
export function watchNew(host, root, opt = {}) {
  const redraw = () => { const f = globalThis.ultraNewGames && globalThis.ultraNewGames.redraw; if (typeof f === 'function') try { f(); } catch {} };
  const poll = () => { try { if (opt.scan) opt.scan(); const q = takeQueue(root); if (q.length) { host.log('new games:', q.map(n => n.id).join(', ')); redraw(); } } catch (e) { host.fault(e); } };   // i18n-ok
  setTimeout(poll, opt.first ?? 1500); everyOf(host)('games', poll, opt.every || 2000);
  return {poll}; }
