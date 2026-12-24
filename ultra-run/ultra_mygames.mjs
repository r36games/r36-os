// Checked-against: ultra_store_client.mjs (makeClient: install(g, why, opt) -> installSigned, run(), busy(), site() with siteAuth,
// the catalogue /api/catalog?device=, job), ultra_update.mjs (network, power), settings/profiles.mjs (isKid, kidOk), the site's
// api/account/[action].js (needDevice: the console's Bearer token; inbox.json's shape and status codes), games/_home/home.mjs (the
// pending tiles and the connecting picture). 17 Dec 2026.
// MY GAMES: Store games the owner added with "+ Add to my games" on r36sgames.com come onto this console by themselves.
//   GET <site>/api/account/mygames.json   Bearer: the console's signed-in token (the one inbox.json takes)
//     -> {device, games: [{id, name?, addedAt?, ...}]}   this console reads only id and name; the rest is for the web page
// Which version, whether this console may have it, and its rating come from the Store's own catalogue for this device: the same
// answer the Store app gets. The install is the Store's own signed install (pkgsig manifest, every file's sha256), so nothing
// in the list is trusted but the ids.
// Quiet: never while a game is played (a running download stops when one starts and resumes later from its staged and .part
// files), never on a metered network or a low battery, one install at a time, at a lower CPU priority. A kid profile gets only
// kid-safe games. No room: that game waits as "full" (the home menu's CARD FULL card when it is opened) and the pass goes on.
// A game taken off My games on the site is never deleted here: an installed one stays until the player deletes it.
// Reported to the account with the existing door (POST /api/account/installed {id, version, target: 'console'}, the one
// library_sync.mjs uses) after each install and, for one already here, once per version; the store's /api/checkin goes on as before.
// The home menu reads <state>/_mygames.json {games: {id: {id, tile, name, phase, pct, error, at}}, last, ok, error}.
//   phase: queued | downloading | waiting (a game is playing) | full | error. A game that landed, or that this console may not
//   have (a kid profile, not offered to this device), has no entry, so no tile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as PROFILES from './settings/profiles.mjs';
import {network, power} from './ultra_update.mjs';
import {writeIncoming, markUpdated} from './ultra_newgames.mjs';   /* (the home top bar's "Syncing N games": the same file a computer's sync writes) */

const ID = /^[\w.-]{1,64}$/;
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const SHOWN = new Set(['queued', 'downloading', 'waiting', 'full', 'error']);
/** the entries that are tiles on the home menu (ultra-run.mjs ultraLibrary.pending) */
/** MINE (18 Dec): the creator's own games from the account's My games ({mine: true, state}), for the home menu's Mine row */
export const MINE_STATES = {in_progress: 'In progress', passed: 'Passed check', published: 'Published'};
export const mineOf = st => ((rj(path.join(st, '_mygames.json'), {}) || {}).mine || []).filter(m => m && ID.test(m.id));
/** a tile's state in the home menu's file (the sync engine's installs show the same pills, waiting, full and failed) */
export function setTile(st, id, v) { const f = path.join(st, '_mygames.json'), s = rj(f, {}) || {}; s.games = s.games || {};
  if (v === null) delete s.games[id]; else s.games[id] = Object.assign(s.games[id] || {id, tile: id}, v, {at: Date.now()}); wj(f, s); }
export const pendingOf = st => Object.values((rj(path.join(st, '_mygames.json'), {}) || {}).games || {}).filter(g => g && SHOWN.has(g.phase));

/** d: from the store client {L, site, api, install, run, busy, installed, systemGames, job, log} */
export function makeMyGames(d) {
  const F = path.join(d.L.state, '_mygames.json'), every = +(process.env.ULTRA_MYGAMES_MINUTES || 15) * 60e3;
  const read = () => { const s = rj(F, {}) || {}; s.games = s.games || {}; return s; };
  const write = f => { const s = read(); f(s); wj(F, s); return s; };
  const set = (id, v) => write(s => { if (v === null) delete s.games[id]; else s.games[id] = Object.assign(s.games[id] || {id, tile: id}, v, {at: Date.now()}); });
  let inPass = false, offUntil = 0;
  // (told once per version: reported in _mygames.json; a refusal is tried again at the next pass)
  const report = async (id, version) => { if (!version || (read().reported || {})[id] === version) return;
    try { const r = await d.site('/api/account/installed', {method: 'POST', body: JSON.stringify({id, version, target: 'console'})});
      if (r.status === 200) write(s => { s.reported = Object.assign(s.reported || {}, {[id]: version}); }); else d.log('my games: installed report for', id, 'not taken:', r.status); }   // i18n-ok
    catch (e) { d.log('my games: installed report:', e.message); } };   // i18n-ok
  const lower = () => { try { const was = os.getPriority(0); os.setPriority(0, Math.max(was, 10)); return () => { try { os.setPriority(0, was); } catch {} }; } catch { return () => {}; } };

  // one install through the Store's own job, stopped (what landed is kept) the moment a game starts
  async function installQuiet(id) {
    const ac = new AbortController(), w = setInterval(async () => { const j = d.job(); if (j.game === id && j.pct != null) set(id, {phase: 'downloading', pct: j.pct});
      if (!ac.signal.aborted && await d.busy()) ac.abort(); }, +(process.env.ULTRA_MYGAMES_WATCH_MS || 2000));
    try { return await d.run(() => d.install(id, 'mygames', {signal: ac.signal})); }
    catch (e) { if (ac.signal.aborted) return {ok: false, why: 'playing'}; throw e; }
    finally { clearInterval(w); } }

  /** one pass -> {skipped: why} | {installed, waiting, full, failed, hidden} */
  async function pass(force = false, {first} = {}) {
    if (inPass) return {skipped: 'busy'}; if (!force && Date.now() < offUntil) return {skipped: 'later'};
    const b = await d.busy(); if (b) return {skipped: b};
    const n = network(); if (!n.ok) return {skipped: n.why}; if (!power().ok) return {skipped: 'battery'};
    inPass = true; const undo = lower(), res = {installed: [], waiting: [], full: [], failed: [], hidden: []};
    const stop = (why, ms) => { if (ms) offUntil = Date.now() + ms; write(s => { s.last = Date.now(); s.ok = false; s.error = why; }); return {skipped: why}; };
    try {
      let r; try { r = await d.site('/api/account/mygames.json'); } catch { return stop('offline'); }   // (an offline start: last time's tiles stay)
      if (!r.status) return {skipped: 'not paired'};
      if (r.status === 404) return stop('off', 30 * 60e3); if (r.status === 503 || r.status === 429) return stop('later', 10 * 60e3);
      if (r.status === 401 || r.status === 403) return stop('signin');
      if (r.status !== 200 || !r.j || !Array.isArray(r.j.games)) return stop('server ' + r.status);
      write(s => { s.mine = r.j.games.filter(e => e && e.mine && ID.test(String(e.id || ''))).map(e => ({id: String(e.id), name: String(e.name || e.id).slice(0, 40), version: String(e.version || ''),
        state: MINE_STATES[e.state] ? e.state : 'in_progress', visibility: ['private', 'friends', 'link', 'store'].includes(e.visibility) ? e.visibility : (e.state === 'published' ? 'store' : ''), passed: !!e.passed}));
        s.shared = r.j.games.filter(e => e && e.shared && ID.test(String(e.id || ''))).map(e => ({id: String(e.id), name: String(e.name || e.id).slice(0, 40), from: String(e.from || '').slice(0, 30)})); });
      let cat; try { cat = await d.api('/api/catalog?device=' + encodeURIComponent(d.L.device)); } catch { return stop('offline'); }
      const kid = PROFILES.isKid(d.L.state), sys = d.systemGames(), have = d.installed(), want = [];
      for (const e of r.j.games) { const id = String((e && e.id) || ''); if (!ID.test(id) || want.some(w => w.id === id)) continue;
        const c = (cat.games || []).find(g => g.id === id);
        if (sys.has(id)) continue;
        if (d.kept && d.kept(id, c && c.version)) { if (have[id]) await report(id, have[id].version); else res.hidden.push(id); continue; }   // (too much memory for this console: it keeps the version it has)
        if (have[id]) { await report(id, have[id].version); continue; }   // (here already: it has its own tile)
        if (!c || c.needsSystem || (kid && !PROFILES.kidOk(c))) { res.hidden.push(id); continue; }
        want.push({id, name: String(c.name || e.name || id).slice(0, 40)}); }
      // every new game is a tile at once, before the first byte; one cut off last time starts again (and resumes its files)
      const ids = new Set(want.map(w => w.id));
      write(s => { for (const id of Object.keys(s.games)) if (!ids.has(id)) delete s.games[id];
        for (const w of want) s.games[w.id] = Object.assign(s.games[w.id] || {id: w.id, tile: w.id}, {name: w.name, phase: 'queued', at: Date.now()}); });
      const order = first ? want.filter(w => w.id === first).concat(want.filter(w => w.id !== first)) : want;
      let got = 0; const arriving = () => { try { writeIncoming(d.L.state, order.length, got); } catch {} };
      if (order.length) arriving();
      for (const w of order) {
        if (got) arriving();
        if (await d.busy()) { res.waiting.push(w.id); set(w.id, {phase: 'waiting'}); continue; }
        set(w.id, {phase: 'downloading', pct: 0, error: null});
        try { const x = await installQuiet(w.id);
          if (x && x.ok) { set(w.id, null); res.installed.push(w.id); got++; d.log('my games: added', w.id, x.version || ''); await report(w.id, x.version || (d.installed()[w.id] || {}).version); }   // i18n-ok
          else { res.waiting.push(w.id); set(w.id, {phase: 'waiting', error: (x && x.why) || null}); } }
        catch (e) { const m = String(e.message || e);
          if (/space|ENOSPC/i.test(m)) { res.full.push(w.id); set(w.id, {phase: 'full', error: m, need: e.need || 0}); }
          else if (/not now|busy|already/i.test(m)) { res.waiting.push(w.id); set(w.id, {phase: 'waiting', error: m}); }
          else { res.failed.push(w.id); set(w.id, {phase: 'error', error: m}); }
          d.log('my games:', w.id, 'not yet:', m); } }   // i18n-ok
      if (order.length) try { writeIncoming(d.L.state, 0, 0); } catch {}   // (the pass is over: nothing arriving; a game left waiting keeps its own tile)
      write(s => { s.last = Date.now(); s.ok = !res.waiting.length && !res.full.length && !res.failed.length; s.error = null; });
      return res;
    } finally { inPass = false; undo(); } }

  const menuUpNow = async () => { try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); return !j.running || ['_home', 'home', ''].includes(String(j.game || '')); } catch { return false; } };
  /** the background: the first pass once the menu is up, then every N minutes, every 2 while something waits */
  function start({menuUp = menuUpNow, tick = +(process.env.ULTRA_MYGAMES_TICK || 60e3)} = {}) {
    let next = 0, up = false, looping = false;
    const loop = async () => { if (looping) return; looping = true; try {
      if (!up) { up = await menuUp(); if (!up) return; }
      if (Date.now() < next) return;
      const r = await pass(), quiet = r.skipped && ['later', 'off', 'signin', 'not paired'].includes(r.skipped);
      next = Date.now() + (quiet ? every : r.skipped || pendingOf(d.L.state).length ? 2 * 60e3 : every);
    } catch (e) { d.log('my games:', e.message); } finally { looping = false; } };   // i18n-ok
    const a = setTimeout(loop, Math.min(tick, 20e3)), t = setInterval(loop, tick); a.unref(); t.unref();
    return {now: () => { next = 0; up = true; return loop(); }, stop: () => { clearTimeout(a); clearInterval(t); }}; }

  /** a tile on its way: its entry, with the live job's percent while it downloads; {phase: 'ready'} once it is installed */
  function view(id) { const e = read().games[id] || null, j = d.job();
    if (!e) return d.installed()[id] ? {id, phase: 'ready'} : null;
    if (j.game === id && ['downloading', 'updating', 'checking', 'switching'].includes(j.phase)) return Object.assign({}, e, {phase: 'downloading', pct: j.pct});
    return e; }
  /** the player opened that tile: it goes first (when nothing is installing now) */
  const front = id => { if (ID.test(id) && read().games[id] && !inPass) pass(true, {first: id}).catch(e => d.log('my games:', e.message)); return view(id); };   // i18n-ok
  // LIVE SYNC ON WI-FI (18 Dec): one light connection to the account while on Wi-Fi (a long poll, the site holds it up to ~55 s):
  //   GET <site>/api/account/mygames/live?since=<cursor>   Bearer: the console's token
  //     -> 200 {cursor, changed: [{id, version}]} the moment one of the owner's games has a new version saved (the MCP's write_file,
  //        publish, a check passing); 204 when nothing changed in the wait (ask again at once); 404 the site has no live door (every 15 min)
  // A changed game: not open, it is pulled at once (the pills on its tile, then "Updated"); open, the update waits for the game to close
  // (the store's after-quit queue, relaunch) and state/_reload.json {id, version, at} asks the game's runtime for the toast
  // "New version ready", reloaded from the hold START menu (a normal quit keeps saves, then the new version starts).
  const running = async () => { try { const j = await (await fetch((process.env.ULTRA_RUN_URL || 'http://127.0.0.1:8082') + '/running', {signal: AbortSignal.timeout(2000)})).json(); return j.running ? String(j.game || '') : ''; } catch { return ''; } };
  async function pull(c) { const id = String((c && c.id) || ''); if (!ID.test(id)) return null; if (d.kept && d.kept(id, c.version ? String(c.version) : undefined)) { d.log('my games live:', id, 'not changed: the new version needs more memory than this console has'); return 'kept'; }   // i18n-ok
    const open = await (d.running || running)();
    if (open === id) { try { d.queueAfterQuit && d.queueAfterQuit(id, true); } catch {} wj(path.join(d.L.state, '_reload.json'), {id, version: String(c.version || ''), at: Date.now()}); d.log('my games live: new version of the open game', id); return 'reload'; }   // i18n-ok
    set(id, {phase: 'downloading', pct: 0, name: (read().mine || []).find(m => m.id === id)?.name || id});
    const mine = (read().mine || []).some(m => m.id === id) && d.installMine;   /* the owner's own game: from the account, signed by the site */
    try { const x = await d.run(() => mine ? d.installMine(id, 'mygames-live') : d.install(id, 'mygames-live')); set(id, null); if (x && x.ok !== false) { try { markUpdated(d.L.state, id, {version: x.version || c.version || ''}); } catch {} d.log('my games live: updated', id, x.version || c.version || ''); return 'updated'; } return 'not'; }   // i18n-ok
    catch (e) { if (e.kept) { set(id, null); return 'kept'; } set(id, {phase: /space|ENOSPC/i.test(String(e.message)) ? 'full' : 'error', error: String(e.message || e)}); return 'error'; } }
  const nap = ms => new Promise(r => { const t = setTimeout(r, ms); t.unref?.(); });   /* (never keeps the program up by itself) */
  function live({wifi = () => network().ok, gap = +(process.env.ULTRA_LIVE_GAP_MS || 15e3)} = {}) {
    let stop = false, cursor = read().liveCursor || '';
    const loop = async () => { while (!stop) {
      if (!wifi()) { await nap(gap); continue; }
      let r = null; try { r = await d.site('/api/account/mygames/live?since=' + encodeURIComponent(cursor), {signal: AbortSignal.timeout(70e3)}); } catch {}
      if (stop) break;
      if (!r || !r.status || r.status >= 500 || r.status === 429 || r.status === 401 || r.status === 403) { await nap(gap); continue; }
      if (r.status === 404) { await nap(15 * 60e3); continue; }
      if (r.status === 204 || !r.j) continue;
      if (r.j.cursor != null) { cursor = String(r.j.cursor); write(s => { s.liveCursor = cursor; }); }
      for (const c of (Array.isArray(r.j.changed) ? r.j.changed : [])) await pull(c);
      if ((r.j.changed || []).length) pass(true).catch(() => {}); } };
    const p = loop().catch(e => d.log('my games live:', e.message));   // i18n-ok
    return {stop: () => { stop = true; }, done: p}; }
  return {pass, start, view, front, state: read, live, pull}; }
