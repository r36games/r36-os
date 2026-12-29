// Checked-against: ultra_store_client.mjs (makeClient: install(g, why, opt) -> installSigned, run(), busy(), site() with siteAuth,
// the catalogue /api/catalog?device=, job), ultra_update.mjs (network, power), settings/profiles.mjs (mayTell), the site's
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
// ONE LIST ON EVERY CONSOLE. THE ACCOUNT HOLDS THE LIST, a console shows it:
//   the same answer has  played: {id: ms} when each game was last played on any console of the account, and  versions: {id: v} the newest version one of them has.
//   What was played here is told with POST /api/account/played.json {games: {id: ms}}; the site tells the others to look (the live line). A game of the Store that is on this console and not on the list joins it, once: what somebody
//   added as a guest is theirs. A website without these doors changes nothing: this console then goes by itself, as before.
// YOUR OWN GAMES COME BY THEMSELVES TOO. One you made is not in the Store's catalogue: it stood in the menu as "Not installed" until somebody pressed. Now it comes in the same pass and
//   by the road a press takes (d.installMine: the package the site signs for this account). Only what the person ADDED (addedAt); library_sync.mjs brings nothing new, it looks after what it brought itself.
//   THE ORDER, for all of them: played last comes first, then the newest; of several with one name the best comes in its turn and the earlier tries after everything else.
//   THE WEBSITE IS BUSY OR HAS A GAME NOT READY: it is asked again after a wait (ultra_own_road.mjs) and the tile says Syncing under the game's name, for a day at most (soon); then the game stands there as before, with "Get it now".
import {setTimeout, clearTimeout, setInterval, clearInterval, performance} from './ultra_realtime.mjs'; import {refusals, answerOf, reached} from './ultra_account.mjs'; import {BOOT} from './ultra_update_state.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as PROFILES from './settings/profiles.mjs'; import {BUILTIN} from './ultra_fits.mjs';
import {tileId} from './library_sync.mjs'; import {isBusy, BUSY} from './ultra_own_road.mjs'; import {isOff} from './ultra_takeoff.mjs'; import {network, power} from './ultra_update.mjs'; import {KEEP} from './ultra_room.mjs';
import {writeIncoming, markUpdated} from './ultra_newgames.mjs';   /* (the home top bar's "Syncing N games": the same file a computer's sync writes) */

const ID = /^[A-Za-z0-9][\w.-]{0,63}$/;   // (never _ or . first: those names are the system's own)
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const SHOWN = new Set(['queued', 'downloading', 'waiting', 'full', 'error']);
/** the entries that are tiles on the home menu (ultra-run.mjs ultraLibrary.pending) */
/** MINE (18 Dec): the creator's own games from the account's My games ({mine: true, state}), for the home menu's Mine row */
export const MINE_STATES = {in_progress: 'In progress', passed: 'Passed check', published: 'Published'};
export const mineOf = st => ((rj(path.join(st, '_mygames.json'), {}) || {}).mine || []).filter(m => m && ID.test(m.id));
/** a tile's state in the home menu's file (the sync engine's installs show the same pills, waiting, full and failed) */
export function setTile(st, id, v) { const f = path.join(st, '_mygames.json'), s = rj(f, {}) || {}; s.games = s.games || {};
  if (v === null) delete s.games[id]; else tileIn(s, id, v); wj(f, s); }
const DAY = 24 * 3600e3;
/** did the person add this game of their own to their R36? The website's word alone (addedAt), never that it is ready or passed a check: a project that is merely in the account stays there (main's rule, 29 Dec 2026). No word: nothing comes */
export const isAdded = e => Date.parse((e && e.addedAt) || '') > 0;
/** a copy somebody put on by hand (import-games.mjs marks it) says itself which game it is, sometimes without the four letters the website puts behind a name: the game does not come a second time beside it. A press still brings it */
export function byHand(site, id) { const short = id.replace(/-[0-9a-f]{4}$/, ''); let l = []; try { l = fs.readdirSync(site); } catch {}
  return l.some(n => { if (n[0] === '.' || !fs.existsSync(path.join(site, n, '.from-my-drive.json')) || fs.existsSync(path.join(site, n, '.library.json'))) return false; const c = rj(path.join(site, n, 'ultra-game.json'), null); return !!c && !!c.id && (c.id === id || c.id === short); }); }
/** a tile's entry: with the game's name when the account has said it, never its id in place of one. soon: the website has not got it ready yet; after a day of that it is no tile any more ('gone') */
function tileIn(s, id, v) { const e = Object.assign(s.games[id] || {id, tile: id}, v.phase && !v.soon && v.phase !== 'downloading' ? {soon: undefined, since: undefined} : {}, v, {at: Date.now()}); named(s, e);
  if (v.soon) { e.since = e.since || Date.now(); if (Date.now() - e.since > DAY) e.phase = 'gone'; } s.games[id] = e; }
function named(s, e) { if (e.name) return e; const m = [...(s.mine || []), ...(s.list || []), ...(s.shared || [])].find(x => x.id === e.id && x.name && x.name !== e.id); if (m) e.name = m.name; else delete e.name; return e; }
/** is this error "not yet" and nothing worse? The website is busy, or has not got the game ready, or does not know it (yet) */
export const notYet = m => String(m || '').includes(BUSY) || /not in this account|not offered to this device/.test(String(m || ''));
/** THE ORDER games come in, the same on every console. l: [{id, name, at?, store?, state?, passed?}] as the account lists them (newest first); played: {id: ms}; here: ids on this console already */
export function inOrder(l, {played = {}, here = []} = {}) { const on = new Set(here), k = e => String(e.name || e.id).trim().toLowerCase().replace(/\s+/g, ' '), all = l.map((e, i) => ({e, w: [on.has(e.id) ? 1 : 0, e.store || e.state === 'published' ? 2 : e.passed || e.state === 'passed' ? 1 : 0, +played[e.id] || 0, +e.at || 0, -i]}));
  const cmp = (a, b) => { for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return b[n] - a[n]; return 0; }, best = new Map(); for (const x of all) { const b = best.get(k(x.e)); if (!b || cmp(x.w, b.w) < 0) best.set(k(x.e), x); }
  return all.sort((a, b) => (best.get(k(a.e)) !== a) - (best.get(k(b.e)) !== b) || cmp(a.w.slice(2), b.w.slice(2))).map(x => x.e); }
export const pendingOf = st => Object.values((rj(path.join(st, '_mygames.json'), {}) || {}).games || {}).filter(g => g && SHOWN.has(g.phase));

/** d: from the store client {L, site, api, install, run, busy, installed, systemGames, job, log} */
export function makeMyGames(d) {
  const F = path.join(d.L.state, '_mygames.json'), every = +(process.env.ULTRA_MYGAMES_MINUTES || 15) * 60e3;
  const read = () => { const s = rj(F, {}) || {}; s.games = s.games || {}; return s; };
  const write = f => { const s = read(); f(s); wj(F, s); return s; };
  const set = (id, v) => write(s => { if (v === null) delete s.games[id]; else tileIn(s, id, v); });
  let inPass = false, offUntil = 0, wish = '', nextT = null; const said = new Set();   // (wish: a tile somebody opened while others come: it is the next)
  const wait = g => d.road ? d.road.wait(g) : 0;
  /** what the website could not give yet is asked for again when its wait is over, once, and only if somebody is at the menu then (pass itself asks for a game being played, the network and the battery) */
  const later = ms => { clearTimeout(nextT); nextT = setTimeout(() => { if (!d.still || !d.still()) pass(true).catch(e => d.log('my games:', e.message)); }, ms + 1000); nextT.unref?.(); };   // i18n-ok
  // (told once per version: reported in _mygames.json. The website said no to this version (409: it is not one it hands out): not asked again until another version is here. No answer, or "not now": the next pass, after a pause)
  const calm = {n: 0, at: 0}, report = async (id, version) => { const st = read(); if (!version || (st.reported || {})[id] === version || (st.refused || {})[id] === version || performance.now() < calm.at) return; const t0 = performance.now(); let r;
    try { r = await d.site('/api/account/installed', {method: 'POST', body: JSON.stringify({id, version, target: 'console'})}); } catch (e) { r = {status: 0, no: e}; } if (!r.status && !r.no) return; heard('installed ' + id + ' ' + version, r.no || r.status, performance.now() - t0);
    if (r.status === 200) { calm.n = calm.at = 0; write(s => { s.reported = Object.assign(s.reported || {}, {[id]: version}); if (s.refused) delete s.refused[id]; }); } else if (r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status)) write(s => { s.refused = Object.assign(s.refused || {}, {[id]: version}); });
    else calm.at = performance.now() + PAUSES[Math.min(calm.n++, PAUSES.length - 1)]; };
  const lower = () => { try { const was = os.getPriority(0); os.setPriority(0, Math.max(was, 10)); return () => { try { os.setPriority(0, was); } catch {} }; } catch { return () => {}; } };

  // one install through the Store's own job, stopped (what landed is kept) the moment a game starts
  async function installQuiet(id, own = false, asked = false) {
    const ac = new AbortController(), w = setInterval(async () => { const j = d.job(); if (j.game === id && j.pct != null) set(id, {phase: 'downloading', pct: j.pct});
      if (!ac.signal.aborted && await (d.inWay || d.busy)(id)) ac.abort(); }, +(process.env.ULTRA_MYGAMES_WATCH_MS || 2000));
    try { return await d.run(() => (own ? d.installMine : d.install)(id, own && asked ? 'mine' : 'mygames', {signal: ac.signal})); }
    catch (e) { if (ac.signal.aborted) return {ok: false, why: 'playing'}; throw e; }
    finally { clearInterval(w); } }

  // THIS CONSOLE CHANGES THE LIST (25 Dec 2026): Add in the menu and "Remove from My games" are told to the account, at once or at the next look when there is no internet. What the account will not have (a child's console, a game it does not know) is not asked again
  // HOW OFTEN (29 Dec 2026: the website answered an add after 12 s, the console had stopped listening after 10, and sent it again every 12 s for hours): one is sent at a time and waited for, 45 s. Not answered, or "not now": again after 12 s, 30 s, 2 and 10 minutes, then once at each wake (the screen is lit again), 10 minutes apart at the least, and at the next start.
  // Before one goes a second time the list is read: what is on it already has arrived. One that is stuck never holds up those behind it. The player is told nothing: it just arrives
  const TF = path.join(d.L.state, '_mylist.json'), book = () => { const b = rj(TF, {}) || {}; return {games: b.games || {}, tries: b.tries || {}}; }, told = () => book().games, PAUSES = String(process.env.ULTRA_SEND_PAUSES || '12,30,120,600').split(',').map(x => x * 1e3), WAIT = (+process.env.ULTRA_SEND_WAIT || 45) * 1e3;
  const boot = d.boot || (BOOT === 'here' ? 'pid ' + process.pid : BOOT), due = new Map(), sentAt = new Map(), heard = refusals((...a) => d.log('my games:', ...a));   // (tries: {op, n: sent since this start, boot}; n 0 and an entry: it was sent before, so the list is read first)
  const tryOf = (id, op) => { const x = book().tries[id]; return !x || x.op !== op ? null : x.boot === boot ? x : {op, n: 0, boot}; }, note = (id, op, n) => { const b = book(); if (b.games[id] !== op) return; b.tries[id] = {op, n, boot}; wj(TF, b); };
  const tell = (id, op) => { const b = book(), x = op && tryOf(id, op); if (op) b.games[id] = op; else delete b.games[id]; if (!x) { delete b.tries[id]; due.delete(id); } else if (x.n > PAUSES.length) { b.tries[id] = {op, n: 0, boot}; due.delete(id); } wj(TF, b); };   // (pressed again by a person after the last try: it goes again)
  const nextAt = (id, x) => { if (!x || !x.n) return due.get(id) || 0; if (x.n > PAUSES.length) { if (!sentAt.has(id)) sentAt.set(id, performance.now()); return wokeAt > sentAt.get(id) ? sentAt.get(id) + PAUSES.at(-1) : Infinity; } if (!due.has(id)) due.set(id, performance.now() + PAUSES[x.n - 1]); return due.get(id); };
  /** the account's list was read: what was sent and is on it (or gone from it) has arrived, whatever was answered */ const arrived = l => { for (const [id, op] of Object.entries(told())) if (tryOf(id, op) && l.some(e => e && e.id === id) === (op === 'add')) { tell(id, null); heard(op + ' ' + id, 200, 0); d.log('my games: the account has it already:', op, id); } };   // i18n-ok
  let saying = null, wakeT = null, away = false, wokeAt = -1; /** the screen is lit again (ultra_sync.mjs) */ const woke = () => { wokeAt = performance.now(); }; const sayList = () => saying || (saying = sayAll().finally(() => { saying = null; clearTimeout(wakeT); const l = Object.entries(told()).map(([id, op]) => nextAt(id, tryOf(id, op))).filter(x => x < Infinity); if (away || !l.length) return;
    wakeT = setTimeout(async () => { if (d.still && d.still() || await d.busy()) return; sayList().catch(() => {}); }, Math.max(50, Math.min(...l) - performance.now())); wakeT.unref?.(); }));   /* (nothing with the screen off, in a game or with no internet: the next look goes on with it) */
  /** whoever is about to read the list waits for what is being told, but never longer than for any other answer */ const toldFirst = () => { let w; return Promise.race([sayList().catch(() => {}), new Promise(k => { w = setTimeout(k, Math.min(WAIT, 10e3)); })]).finally(() => clearTimeout(w)); };
  async function sayAll() { const did = new Set(); let read1 = false; away = false; for (;;) { const e = Object.entries(told()).find(([id, op]) => !did.has(id + op) && nextAt(id, tryOf(id, op)) <= performance.now()); if (!e) return; const [id, op] = e, x = tryOf(id, op); did.add(id + op);   /* (read anew each time: one pressed meanwhile goes too) */
      if (x && read1 === false) { const t0 = performance.now(); try { read1 = await ask(); } catch (er) { read1 = {status: 0, no: er}; } if (read1.status === 200 && read1.j && Array.isArray(read1.j.games)) arrived(read1.j.games); else if (read1.no || read1.status) heard('the list, asked for', read1.no || read1.status, performance.now() - t0); if (told()[id] !== op) continue; }
      if (x && !(read1.status === 200 && read1.j)) { if (!read1.status && !(read1.no && reached(read1.no))) { away = true; due.set(id, 0); return; } due.set(id, performance.now() + PAUSES[Math.min(x.n, PAUSES.length - 1)]); continue; }   // (the list cannot be read: nothing is sent, and that costs none of the tries)
      const n = (x ? x.n : 0) + 1, t0 = performance.now(); note(id, op, n); sentAt.set(id, t0); let r; try { r = await d.site('/api/account/mygames.json', {method: op === 'off' ? 'DELETE' : 'POST', body: JSON.stringify({id}), timeout: WAIT}); } catch (er) { r = {status: 0, no: er}; } const ms = performance.now() - t0;
      if (!r.status && !(r.no && reached(r.no))) { if (x) note(id, op, x.n); else { const b = book(); delete b.tries[id]; wj(TF, b); } if (r.no) heard(op + ' ' + id, r.no, ms); due.set(id, 0); away = true; return; }   // (no internet, or signed out: the website never saw it, so it is no try, and the next look sends it)
      if (r.status === 200 || [400, 403, 404, 405, 409].includes(r.status)) { if (told()[id] === op) tell(id, null); if (r.status !== 200) d.log('my games: the account did not take', op, id + ':', r.status); else heard(op + ' ' + id, 200, ms); continue; }   // i18n-ok
      const p = n > PAUSES.length ? 0 : Math.max(PAUSES[n - 1], (r.after || 0) * 1e3); due.set(id, performance.now() + p); d.log('my games: not taken:', op, id + ':', answerOf(r.no || r.status, ms) + ', try', n, p ? 'again in ' + Math.round(p / 1e3) + ' s' : 'again at the next wake or start'); } }   // i18n-ok
  const change = (id, op, name) => { if (!ID.test(id)) return false; tell(id, op); write(s => { s.list = (s.list || []).filter(x => x.id !== id); if (op === 'add') s.list.push({id, name: String(name || id).slice(0, 40), at: Date.now()}); }); const said = sayList(); if (op === 'off') goesHere(id).catch(e => d.log('my games:', id, 'stays for now:', e.message)); return said.then(() => true); };
  /** it came with the console, also when a newer version of it is here: the account's list neither gets it nor takes it away */ const stands = (id, c) => !!c.came || BUILTIN.has(id);
  /* (the copy the Store put here goes with it, at once and with no internet too) */ const goesHere = async id => { write(s => { s.leaving = [...new Set([...(s.leaving || []), id])]; }); const c = d.installed()[id]; if (c && !c.preload && !c.hand && !stands(id, c) && d.remove && !await d.busy()) { try { await d.run(() => d.remove(id)); } catch (e) { if (e.later) return again([{id, at: new Date().toISOString()}]); throw e; } } write(s => { s.leaving = (s.leaving || []).filter(x => x !== id); }); };
  /* (something else is coming down just now: its turn comes, and until then the menu does not show it) */ let turn = null; const waits = new Map(), again = l => { for (const x of l) waits.set(x.id, x); turn ||= setTimeout(() => { turn = null; const w = [...waits.values()]; waits.clear(); takenOff(w).catch(() => {}); }, 2000); turn.unref && turn.unref(); };
  // taken off My games somewhere else: the copy the Store put here goes too, its save stays. Only on the account's own note, never because a game is missing from the list; never one put on by hand or that came with the console
  async function takenOff(l) { const done = read().off || {}; for (const x of l) { const id = String((x && x.id) || ''), at = Date.parse(x && x.at) || 0; if (!ID.test(id) || !at || done[id] === at) continue; d.forget && d.forget(id, at); const c = d.installed()[id]; if (c && !c.preload && !stands(id, c) && !(Date.parse(c.at || '') > at) && d.remove) { if (await d.busy()) return; try { await d.run(() => d.remove(id)); d.log('my games: taken off in the account, so here too:', id); } catch (e) { if (e.later) again([x]); else d.log('my games:', id, 'stays for now:', e.message); continue; } } write(s => { s.off = Object.assign(s.off || {}, {[id]: at}); s.leaving = (s.leaving || []).filter(y => y !== id); }); } }   // i18n-ok

  /** what was taken off the list in the account since: an Add from before that is not a wish any more (ultra_sync.mjs asks before it loads one, so nothing is loaded only to go again) */
  async function takenBack() { const r = await d.site('/api/account/mygames.json'); if (r.status === 200 && r.j && Array.isArray(r.j.removed)) for (const x of r.j.removed) { const at = Date.parse(x && x.at) || 0; if (at && d.forget) d.forget(String(x.id || ''), at); } }

  // WHAT WAS PLAYED, AND WHEN: kept here for a guest too, and told as soon as there is an account to tell. A website that does not know the door is asked again at the next look
  const PF = path.join(d.L.state, '_played.json'), playedHere = () => { const p = rj(PF, {}) || {}; return {games: p.games || {}, clear: +p.clear || 0}; };
  async function played(m = {}) { if (!PROFILES.mayTell(d.L.state)) return false; /* (Kids is on: not written down here either, so it cannot be told later) */ const p = playedHere(); let n = false; for (const [id, v] of Object.entries(m)) { const at = Math.min(Math.floor(+v) || 0, Date.now()); if (ID.test(id) && at > (p.games[id] || 0)) { p.games[id] = at; n = true; } } if (n) wj(PF, p); return sayPlayed(); }
  const clearPlayed = () => { wj(PF, {games: {}, clear: Date.now()}); write(s => { if (s.played) { s.played = {}; s.cleared = Date.now(); } }); return sayPlayed(); };   // ("Clear play history" is for all of them)
  let sayingP = null; const calmP = {n: 0, at: 0}; const sayPlayed = () => sayingP || (sayingP = sayP().catch(() => false).finally(() => { sayingP = null; }));
  async function sayP() { const p = playedHere(), acc = read(), has = acc.played || {}, g = Object.fromEntries(Object.entries(p.games).filter(([id, at]) => at > (has[id] || 0) && at > (+acc.cleared || 0)).slice(0, 200)); if (!Object.keys(g).length && !p.clear || !PROFILES.mayTell(d.L.state)) return false;   /* (against what the account says it has, not what was sent once: one that was lost there is told again) */
    if (performance.now() < calmP.at) return false; const t0 = performance.now(); let r; try { r = await d.site('/api/account/played.json', {method: 'POST', body: JSON.stringify({games: g, ...(p.clear ? {clear: p.clear} : {})})}); } catch (e) { r = {status: 0, no: e}; } if (r.status || r.no) heard('played', r.no || r.status, performance.now() - t0); if (r.status !== 200) { if (r.status || reached(r.no)) calmP.at = performance.now() + PAUSES[Math.min(calmP.n++, PAUSES.length - 1)]; return false; } calmP.n = 0;
    if (p.clear) { const now = playedHere(); if (now.clear === p.clear) wj(PF, {...now, clear: 0}); } if (acc.played) write(s => { for (const [id, at] of Object.entries(g)) if (s.played && at > (s.played[id] || 0)) s.played[id] = at; }); return true; }
  const newer = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  /** what the account says, written down for the menu. Small, so it is read at every word from the live line, also while something is loading or the battery is low */
  let lastAsk = null; const ask = () => lastAsk || (lastAsk = d.site('/api/account/mygames.json').finally(() => { lastAsk = null; }));
  function keep(j) { arrived(j.games); const h = theirs(); if (h.out) wj(HF, {games: h.games, out: false}); write(s => { s.mine = j.games.filter(e => e && e.mine && ID.test(String(e.id || ''))).map(e => ({id: String(e.id), name: String(e.name || e.id).slice(0, 40), version: String(e.version || ''),
        state: MINE_STATES[e.state] ? e.state : 'in_progress', visibility: ['private', 'friends', 'link', 'store'].includes(e.visibility) ? e.visibility : (e.state === 'published' ? 'store' : ''), passed: !!e.passed, ...(isAdded(e) ? {at: Date.parse(e.addedAt)} : {})}));
      s.list = j.games.filter(e => e && !e.mine && !e.shared && ID.test(String(e.id || '')) && told()[e.id] !== 'off').map(e => ({id: String(e.id), name: String(e.name || e.id).slice(0, 40), at: Date.parse(e.addedAt) || 0}));   /* (the Store games on it, for My games on this console) */
      for (const [id, op] of Object.entries(told())) if (op === 'add' && !s.list.some(x => x.id === id)) s.list.push({id, name: id, at: Date.now()});
      s.shared = j.games.filter(e => e && e.shared && ID.test(String(e.id || ''))).map(e => ({id: String(e.id), name: String(e.name || e.id).slice(0, 40), from: String(e.from || '').slice(0, 30)}));
      if (j.played && typeof j.played === 'object') s.played = Object.fromEntries(Object.entries(j.played).filter(([id, at]) => ID.test(id) && +at > 0)); else delete s.played; s.cleared = +j.cleared || 0; s.signed = true;
      s.leaving = (j.removed || []).filter(x => x && !j.games.some(e => e && e.id === x.id)).filter(x => { const c = d.installed()[x.id], at = Date.parse(x.at) || 0; return c && !c.preload && !c.hand && !stands(x.id, c) && (s.off || {})[x.id] !== at && !(Date.parse(c.at || '') > at); }).map(x => String(x.id)); }); }
  // WHOSE A GAME IS (28 Dec 2026): only what a guest put on joins an account. What stands here when somebody signs out is that account's: it stays on the console and never joins the next one's list (_theirs.json: the game and when it was put on). outAt: signed out since, so what came after is a guest's
  const HF = path.join(d.L.state, '_theirs.json'), theirs = () => { const t = rj(HF, {}) || {}; return {games: t.games || {}, out: !!t.out}; }, keepTheirs = now => { const t = theirs(); if (now || !t.out) for (const [id, c] of Object.entries(d.installed())) t.games[id] = Date.parse(c.at || '') || 1; wj(HF, {games: t.games, out: now}); };
  /** somebody else signed in: without a sign-out before it (the website had taken the key back) all that is here is the first one's */ const other = () => keepTheirs(false);
  const out = () => { if (read().signed) keepTheirs(true); write(s => { s.signed = false; delete s.played; s.cleared = 0; s.leaving = []; }); };   // (signed out here: this console goes by itself again)
  async function look() { await toldFirst(); await sayPlayed(); const r = await ask(); if (r.status !== 200 || !r.j || !Array.isArray(r.j.games)) return false; keep(r.j); if (!inPass) await takenOff(Array.isArray(r.j.removed) ? r.j.removed : []);
    return Object.entries(r.j.versions || {}).some(([id, v]) => { const h = d.installed()[id]; return h && newer(v, h.version); }); }   /* (true: another console has a newer version of a game than this one) */
  /** the Store's games a guest put on here join the list, once for each time one was put on. Never a copy from a computer, one of a friend's or one that came with the console (also after a newer version of it came: came, or BUILTIN
   *  for the consoles that had one before that was noted), and none the account took off since */
  function join(j, cat) { if (!PROFILES.mayTell(d.L.state)) return false; const on = new Set(j.games.map(e => String((e && e.id) || ''))), off = Object.fromEntries((j.removed || []).map(x => [String(x.id), Date.parse(x.at) || 0])), did = read().joined || {}, not = theirs().games; let n = 0;
    for (const [id, c] of Object.entries(d.installed())) { const at = Date.parse(c.at || '') || 1; if (on.has(id) || c.preload || c.hand || stands(id, c) || did[id] === at || not[id] === at || off[id] >= at || told()[id] || d.systemGames().has(id) || !(cat.games || []).some(g => g.id === id && !g.gone)) continue; write(s => { s.joined = Object.assign(s.joined || {}, {[id]: at}); }); tell(id, 'add'); n++; }
    if (n) d.log('my games: joins the account:', n); return n > 0; }   // i18n-ok

  /** one pass -> {skipped: why} | {installed, waiting, full, failed, hidden} */
  async function pass(force = false, {first} = {}) {
    if (inPass) return {skipped: 'busy'}; if (!force && Date.now() < offUntil) return {skipped: 'later'};
    const b = await d.busy(); if (b) return {skipped: b};
    const n = network(); if (!n.ok) return {skipped: n.why}; if (!power().ok) return {skipped: 'battery'};
    await toldFirst(); await sayPlayed(); inPass = true; const undo = lower(), res = {installed: [], waiting: [], full: [], failed: [], hidden: []};
    const stop = (why, ms) => { if (ms) offUntil = Date.now() + ms; write(s => { s.last = Date.now(); s.ok = false; s.error = why; }); return {skipped: why}; };
    try {
      let r; try { r = await ask(); } catch { return stop('offline'); }   // (an offline start: last time's tiles stay)
      if (!r.status) return {skipped: 'not paired'};
      if (r.status === 404) return stop('off', 30 * 60e3); if (r.status === 503 || r.status === 429) return stop('later', 10 * 60e3);
      if (r.status === 401 || r.status === 403) return stop('signin');
      if (r.status !== 200 || !r.j || !Array.isArray(r.j.games)) return stop('server ' + r.status);
      keep(r.j);
      await takenOff(Array.isArray(r.j.removed) ? r.j.removed : []);
      let cat; try { cat = d.catalog ? await d.catalog() : await d.api('/api/catalog?device=' + encodeURIComponent(d.L.device)); } catch { return stop('offline'); }
      if (join(r.j, cat)) { await toldFirst(); try { const again = await ask(); if (again.status === 200 && again.j && Array.isArray(again.j.games)) keep((r = again).j); } catch {} }
      const sys = d.systemGames(), have = d.installed(), want = [], all = [];
      for (const e of r.j.games) { const id = String((e && e.id) || ''); if (!ID.test(id) || all.some(w => w.id === id)) continue;
        const c = (cat.games || []).find(g => g.id === id), own = !c && !!e.mine, x = {id, name: String((c && c.name) || e.name || id).slice(0, 40), at: Date.parse(e.addedAt || e.updatedAt || '') || 0, store: !e.mine, state: e.state, passed: !!e.passed, own};
        if (sys.has(id)) continue; all.push(x);
        if (d.kept && d.kept(id, c ? c.version : own ? String(e.version || '') : undefined)) { if (have[id]) await report(id, have[id].version); else res.hidden.push(id); continue; }   // (too much memory for this console: it keeps the version it has)
        if (have[id]) { await report(id, have[id].version); continue; }   // (here already: it has its own tile)
        if (own ? !d.installMine || fs.existsSync(path.join(d.L.site, tileId(id))) || id !== first && (!isAdded(e) || byHand(d.L.site, id)) : !c || c.needsSystem) { res.hidden.push(id); continue; }   // (own: nobody added it; or it is here by another door)
        if (isOff(d.L.state, id, e.addedAt)) { res.hidden.push(id); continue; }   // (taken off this console: it comes back when somebody adds it again, here or on the website)
        want.push(x); }
      // every new game is a tile at once, before the first byte; one cut off last time starts again (and resumes its files)
      const ids = new Set(want.map(w => w.id)), order = inOrder(all, {played: read().played || {}, here: Object.keys(have)}).filter(w => ids.has(w.id)); if (first) wish = first;
      write(s => { const was = s.games; s.games = {}; for (const w of order) s.games[w.id] = Object.assign(was[w.id] || {id: w.id, tile: w.id}, {name: w.name, ...((was[w.id] || {}).phase === 'gone' ? {} : {phase: 'queued'}), at: Date.now()});   /* (in the order they come) */
        for (const [id, g] of Object.entries(was)) if (!ids.has(id) && g.soon && !have[id] && Date.now() - g.since < 30 * DAY) s.games[id] = named(s, g); });   /* (one the website has not got ready: ultra_sync.mjs asks for it) */
      let got = 0, noRoom = ''; const arriving = () => { try { writeIncoming(d.L.state, order.length, got); } catch {} };
      if (order.length) arriving();
      for (const left = [...order]; left.length;) { const w = left.splice(Math.max(0, left.findIndex(x => x.id === wish)), 1)[0], asked = w.id === wish; if (asked) wish = '';
        if (got) arriving();
        if (d.installed()[w.id]) { set(w.id, null); continue; }   /* (it came another way while the ones before it were loading) */
        if (await d.busy()) { res.waiting.push(w.id); set(w.id, {phase: 'waiting'}); continue; }
        if (w.own && !asked && noRoom) { res.waiting.push(w.id); set(w.id, {phase: 'waiting', error: noRoom}); continue; }   /* (one had no room: the ones behind it wait, nothing goes round it and nothing is taken off) */
        if (w.own && !asked && wait(w.id)) { const was = read().games[w.id] || {}; res.waiting.push(w.id); set(w.id, was.failed ? {phase: 'error', error: was.failed} : {phase: 'queued', soon: true, error: null}); continue; }   /* (the website said later, or this one failed: its pause is not over) */
        if ((read().games[w.id] || {}).phase !== 'gone' || asked) set(w.id, {phase: 'downloading', pct: 0, error: null});
        try { const x = await installQuiet(w.id, w.own, asked);
          if (x && x.ok) { set(w.id, null); res.installed.push(w.id); got++; d.log('my games: added', w.id, x.version || ''); await report(w.id, x.version || (d.installed()[w.id] || {}).version); }   // i18n-ok
          else { res.waiting.push(w.id); set(w.id, {phase: 'waiting', error: (x && x.why) || null}); } }
        catch (e) { const m = String(e.message || e); if (e.later) said.add(w.id); else said.delete(w.id);
          if (e.kept) { res.hidden.push(w.id); set(w.id, null); }
          else if (w.own && notYet(m)) { res.waiting.push(w.id); set(w.id, {phase: 'queued', soon: true, error: null}); }
          else if (/space|ENOSPC/i.test(m)) { res.full.push(w.id); set(w.id, {phase: 'full', error: m, need: e.need || 0, kept: KEEP}); if (w.own) noRoom = m; }
          else if (/not now|busy|already/i.test(m)) { res.waiting.push(w.id); set(w.id, {phase: 'waiting', error: m}); }
          else { res.failed.push(w.id); set(w.id, {phase: 'error', error: m, failed: m}); if (w.own && d.road) d.road.refused(w.id, 422); }   /* (this one alone waits longer each time: ultra_own_road.mjs) */
          d.log('my games:', w.id, 'not yet:', m); } }   // i18n-ok
      if (order.length) try { writeIncoming(d.L.state, 0, 0); } catch {}   // (the pass is over: nothing arriving; a game left waiting keeps its own tile)
      write(s => { s.last = Date.now(); s.ok = !res.waiting.length && !res.full.length && !res.failed.length; s.error = null; });
      const w = order.filter(x => x.own && res.waiting.includes(x.id) && !noRoom && (said.has(x.id) || wait(x.id))).map(x => wait(x.id) || 60e3); if (w.length) later(Math.min(...w));   /* (said: "come back". One it does not know is asked for at the next moment, not by the clock) */
      return res;
    } finally { inPass = false; wish = ''; undo(); } }

  const menuUpNow = async () => { try { const j = await (await fetch('http://127.0.0.1:8082/running', {signal: AbortSignal.timeout(2000)})).json(); return !j.running || ['_home', 'home', ''].includes(String(j.game || '')); } catch { return false; } };
  /** a background of its own, for a console without the sync engine only (tests). On ours a pass is made at the moments ultra_sync.mjs names */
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
  /** the player opened that tile: it goes first, or next when one is coming in just now */
  const front = id => { if (ID.test(id) && read().games[id]) { if (inPass) wish = id; else pass(true, {first: id}).catch(e => d.log('my games:', e.message)); } return view(id); };   // i18n-ok
  // LIVE SYNC ON WI-FI (18 Dec): one light connection to the account while on Wi-Fi (a long poll, the site holds it up to ~55 s):
  //   GET <site>/api/account/mygames/live?since=<cursor>   Bearer: the console's token
  //     -> 200 {cursor, changed: [{id, version}]} the moment one of the owner's games has a new version saved (the MCP's write_file,
  //        publish, a check passing); 204 when nothing changed in the wait (ask again at once); 404 the site has no live door (every 15 min)
  // A changed game: not open, it is pulled at once (the pills on its tile, then "Updated"); open, the update waits for the game to close
  // (the store's after-quit queue, relaunch) and state/_reload.json {id, version, at} asks the game's runtime for the toast
  // "New version ready", reloaded from the hold START menu (a normal quit keeps saves, then the new version starts).
  const running = async () => { try { const j = await (await fetch((process.env.ULTRA_RUN_URL || 'http://127.0.0.1:8082') + '/running', {signal: AbortSignal.timeout(2000)})).json(); return j.running ? String(j.game || '') : ''; } catch { return ''; } };
  async function pull(c) { const id = String((c && c.id) || ''); if (!ID.test(id)) return null; if (d.kept && d.kept(id, c.version ? String(c.version) : undefined)) { d.log('my games live:', id, 'not changed: the new version needs more memory than this console has'); return 'kept'; }   // i18n-ok
    if (isOff(d.L.state, id) && !d.installed()[id]) return 'off';   // (a new version is no reason to bring back what was taken off)
    if (c.version && (d.installed()[id] || {}).version === String(c.version)) return 'same';
    const open = await (d.running || running)();
    if (open === id) { try { d.queueAfterQuit && d.queueAfterQuit(id, true); } catch {} wj(path.join(d.L.state, '_reload.json'), {id, version: String(c.version || ''), at: Date.now()}); d.log('my games live: new version of the open game', id); return 'reload'; }   // i18n-ok
    set(id, {phase: 'downloading', pct: 0});
    const mine = (read().mine || []).some(m => m.id === id) && d.installMine;   /* the owner's own game: from the account, signed by the site */
    try { const x = await d.run(() => mine ? d.installMine(id, 'mygames-live') : d.install(id, 'mygames-live')); set(id, null); if (x && x.ok !== false) { try { markUpdated(d.L.state, id, {version: x.version || c.version || ''}); } catch {} d.log('my games live: updated', id, x.version || c.version || ''); return 'updated'; } return 'not'; }   // i18n-ok
    catch (e) { if (e.kept) { set(id, null); return 'kept'; } if (mine && notYet(e.message)) { set(id, {phase: 'queued', soon: true, error: null}); return 'later'; } set(id, {phase: /space|ENOSPC/i.test(String(e.message)) ? 'full' : 'error', error: String(e.message || e)}); return 'error'; } }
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
  return {woke, look, out, other, clearPlayed, played, playedHere, takenBack, pass, start, change, view, front, state: read, live, pull}; }
