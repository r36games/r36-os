// Checked-against: ultra_store_client.mjs (the device's store client: device id from devices.json, no people, no
// profiles) and tools/platform/ultra_accounts_server.mjs (the API this talks to). 12 Dec 2026.
// THE DEVICE'S ACCOUNT: this console paired to a family, and who is playing on it. Games that play online get
// window.ULTRA_ACCOUNT = {base, token, relay} from ultra-run (the shell's online flow reads it); tokens never leave the
// state folder (mode 600) and are never printed.
//   node ultra_account.mjs pair CODE --base=URL [--name=NAME] [--tier=T]   a parent's 6-letter pairing code (parent page: Pair a device)
//   node ultra_account.mjs who                                    the family's profiles and who is playing now
//   node ultra_account.mjs play NAME [PIN]                        play as that profile from now on
//   node ultra_account.mjs unpair
import {setTimeout, performance} from './ultra_realtime.mjs';
import {makeLater} from './ultra_later.mjs';
import {readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync, chmodSync, realpathSync, promises as P} from 'node:fs';
import {DISK, swap} from './ultra_saves.mjs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {t} from './lang/index.mjs';
import {mayTell, kidsSince, kidsAt, isKid} from './settings/profiles.mjs';
import {follow} from './ultra_carry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FILE = process.env.ULTRA_ACCOUNT_FILE || path.join(HERE, 'state', '_account.json');
const rd = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } };
const wr = v => { mkdirSync(path.dirname(FILE), {recursive: true}); writeFileSync(FILE + '.tmp', JSON.stringify(v)); try { chmodSync(FILE + '.tmp', 0o600); } catch {} writeFileSync(FILE, readFileSync(FILE + '.tmp')); try { chmodSync(FILE, 0o600); } catch {} unlinkSync(FILE + '.tmp'); };
// (28 Dec 2026: 6 s was too short for the website over a weak Wi-Fi, which answered in 1 to 6.4 s: every "is it allowed yet" was lost, the letting-in with it. The sign-in waits SLOW)
const SLOW = 20000;
async function call(base, m, p, body, tok, ms = 6000) { const r = await fetch(base + p, {method: m, headers: {'content-type': 'application/json', ...(tok ? {authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms)});   // i18n-ok
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'http ' + r.status); return j; }

/** the website's device token (Send to my R36, the unit code): the site pairing's, else this pairing's; never printed */
export function siteAuth() { const a = rd(); if (a.site && a.site.off) return null; if (a.site && a.site.base && a.site.token) return {base: a.site.base, token: a.site.token}; return a.base && a.device ? {base: a.base, token: a.device} : null; }
// THE WEBSITE DOES NOT TAKE THIS KEY ANY MORE (401: the console was taken off the account there; a site that is only busy answers 503). Noted in the account file, so every part of the console stops asking and says "Sign in again" (26 Dec 2026: it went on saying
// "Signed in" while nothing synced). The key stays until somebody signs in or out: at each sync the site is asked once whether it takes it again, so a mistake on the site's side signs nobody out for good
export function refuse(token) { const a = rd(); if (a.site && a.site.token === token && !a.site.off) wr({...a, site: {...a.site, off: Date.now()}}); }
/** {account} of a sign-in the website refused, else null */
export function siteAgain() { const s = rd().site; return s && s.off ? {account: said(s.account)} : null; }
export async function askAgain(F = globalThis.fetch) { const s = rd().site; if (!s || !s.off) return; const r = await F(s.base.replace(/\/$/, '') + '/api/account/mygames.json', {headers: {authorization: 'Bearer ' + s.token}, signal: AbortSignal.timeout(8000)});
  if (r.status === 200) { const a = rd(); if (a.site && a.site.token === s.token) { const {off, ...on} = a.site; wr({...a, site: on}); } } }
/** Sign out: no key stays here. last: which account it was, so one who signs in again goes on where it was */
export function signOut() { const a = rd(), k = keyOf(a); wr(k ? {last: k} : {}); }
/** FOR A PAIRED COMPUTER (the OS's link.mjs, 28 Dec 2026): {state, mark}. in: signed in; again: the website took it off the account; left: somebody signed out here, so nothing signs it in by itself; none. mark: whose account, made one way, so the app sees whether it is its own and learns nothing else */
export function linkedState() { const a = rd(), on = siteAuth(); return {state: on ? 'in' : siteAgain() ? 'again' : a.last ? 'left' : 'none', mark: on ? createHash('sha256').update('r36-account|' + accountOf(on.token)).digest('hex').slice(0, 16) : ''}; }
const keyOf = a => accountOf(a.site && a.site.token || a.device) || a.last || '';
/** a console paired the old way ({base, device}): its sign-in is written once where every one has it, and all that reads it from there finds it. What the player has on it stays. true when it was */
export function carryOver() { const a = rd(); if (a.site && a.site.base && a.site.token || !a.base || !a.device) return false; wr({...a, site: {base: a.base, token: a.device, account: a.name || '', ...(a.deviceId ? {deviceId: a.deviceId} : {})}}); return true; }
/** this console's id on the website (the device id inside its token): sent items must name it */
export function siteDeviceId() { const a = rd(); if (a.site && a.site.deviceId) return a.site.deviceId; const t = (a.site && a.site.token) || a.device;
  try { return String(JSON.parse(Buffer.from(String(t).split('.')[0], 'base64url').toString('utf8')).v || '') || a.deviceId || null; } catch { return a.deviceId || null; } }
// (28 Dec 2026: every console said "R36 Ultra", an R36S and a Raspberry Pi too, and the website chooses the games by it. The card says which console it is: devices/<id>/device.json)
// (other: what is said when the card does not say it)
export const modelIn = (file = path.join(process.env.R36_OS_ROOT || '/', 'etc/r36/device.json'), other = 'R36 Ultra') => { try { return {r36s: 'R36S', 'r36-ultra': 'R36 Ultra', rpi4: 'Raspberry Pi 4', rpi5: 'Raspberry Pi 5'}[JSON.parse(readFileSync(file, 'utf8')).id] || other; } catch { return other; } };   // i18n-ok
/** the name this console has on the network, as its owner gave it (the card's link writes it: "Ultra 3"); '' when it has none */
export const nameIn = (file = process.env.R36_NAME_FILE || '/opt/r36/state/console-name.json') => { try { return String(JSON.parse(readFileSync(file, 'utf8')).name || '').trim().slice(0, 40); } catch { return ''; } };
export const ABOUT = {name: 'R36', model: process.env.ULTRA_MODEL || modelIn()};
/** the website pairing (r36sgames.com /api/pair/start, /api/pair/poll): the device says its name and model, shown on the account */
export async function siteStart(base, {name = nameIn() || ABOUT.name, model = ABOUT.model} = {}) { return call(base, 'POST', '/api/pair/start', {name, model}, null, SLOW); }
/** the name a person has chosen as a player, for "Hi, NAME"; an e-mail address is never one (it stood on the screen for everybody in the room, 27 Dec 2026) */
const said = n => { const s = String(n || '').trim(); return s.includes('@') ? '' : s.slice(0, 40); };
export async function sitePoll(base, pairCode) { const r = await call(base, 'POST', '/api/pair/poll', {pair: pairCode}, null, SLOW);
  const account = said(r.account && typeof r.account === 'object' ? r.account.player : r.account);
  let other = false; if (r.status === 'approved' && r.token) { const {last, ...a} = rd(), was = keyOf({last, ...a}); other = !!was && was !== accountOf(r.token); wr({...a, site: {base, token: r.token, account}}); }   // (a site from before may still say the console is a child's: Kids is the switch on the console, so nothing comes of it)
  return {status: r.status, account, other}; }   // (other: somebody else's account was here before)
/** THE one answer to "is this console signed in" (23 Dec 2026: the Store asked again on a console that was already paired): the same pairing siteAuth uses. {account} or null; the token itself never leaves this file */
export function siteSignedIn() { const a = rd(); return !siteAuth() ? null : a.site && a.site.base && a.site.token ? {account: said(a.site.account)} : {account: said(a.name)}; }
/** "Start again like new" and signing out: the key that the website is still to be told is off, in a file with nothing else of anybody (state/_signed_out.json). Written before the account goes; one that waits already stays */
export function keyToTell(dir) { const k = siteAuth(); if (!k || !k.token) return false; writeFileSync(path.join(dir, '_signed_out.json'), JSON.stringify({base: k.base, token: k.token}), {mode: 0o600}); return true; }

/** what ultra-run gives a game: null when this console is not paired or nobody is chosen */
/** the account as a game's own online menu gets it (its key, where the rooms are). With Kids on: none. A game with no account opens no line to other people, whoever starts it and with a fence or without */
export function forGame() { if (!mayTell(path.dirname(FILE))) return null; const a = rd(); if (!a.base || !a.player) return null; return {base: a.base, token: a.player, relay: a.relay || null, profile: a.profileName || ''}; }

export async function pair(code, {base, name = 'DEVICE', tier = 'pc'} = {}) { if (!base) throw new Error(t('net.noServer'));
  const r = await call(base, 'POST', '/api/pair/redeem', {code, name, tier}); wr({base, device: r.token, deviceId: r.device.id}); return r.device; }
export async function who() { const a = rd(); if (!a.device) throw new Error('not paired'); const me = await call(a.base, 'GET', '/api/me', null, a.device); return {profiles: me.profiles, playing: a.profileName || null}; }
export async function playAs(name, pin = '') { const a = rd(); if (!a.device) throw new Error('not paired');
  const me = await call(a.base, 'GET', '/api/me', null, a.device), p = me.profiles.find(x => x.name === String(name).toUpperCase() || x.id === name); if (!p) throw new Error('no such profile');
  const r = await call(a.base, 'POST', '/api/play-as', {profile: p.id, pin}, a.device); const pm = await call(a.base, 'GET', '/api/me', null, r.token);
  wr(Object.assign(a, {player: r.token, profileName: p.name, relay: pm.relay || null})); return p; }

// ---- the Connect screen's door (window.ultraConnect in ultra-run for a game with "connect" in its settings) ----
// Everything shown comes from what answered: a hub's own announced name (its owner sets it), or its host name.
export function connectApi() {
  const tryHello = async url => { try { const r = await fetch(url + '/api/hello', {signal: AbortSignal.timeout(2500)}); const j = await r.json(); return j && j.service === 'ultra-accounts' ? Object.assign({url}, j) : null; } catch { return null; } };
  return {
    saved() { const a = rd(); return a.base ? {url: a.base, name: a.name || '', profile: a.profileName || null} : null; },
    /** every server this device can reach now: the one it knows, LAN hubs by mDNS, and cores a hub tells it about */
    async discover() { const {discover} = await import('./ultra_mdns.mjs'); const out = new Map(); const a = rd();
      if (a.base) { const h = await tryHello(a.base); if (h) out.set(a.base, {url: a.base, name: h.name, kind: h.kind, saved: true}); }
      for (const f of await discover({ms: 1800})) if (!out.has(f.url)) { const h = await tryHello(f.url); if (h) out.set(f.url, {url: f.url, name: h.name || f.name, kind: h.kind || f.kind});
        for (const c of (h && h.cores) || []) if (!out.has(c)) { const hc = await tryHello(c); if (hc) out.set(c, {url: c, name: hc.name, kind: 'core'}); } }
      return [...out.values()]; },
    async request(url, {name = 'DEVICE', tier = 'pc', model = ABOUT.model} = {}) { const r = await call(url, 'POST', '/api/pair/request', {name, tier, model}); return {id: r.id, code: r.code}; },
    /** -> {waiting} | {paired, profiles} */
    async check(url, id, hubName = '') { const r = await call(url, 'GET', '/api/pair/status?id=' + encodeURIComponent(id)); if (r.waiting) return {waiting: true};
      wr({base: url, name: hubName, device: r.token, deviceId: r.device.id}); const me = await call(url, 'GET', '/api/me', null, r.token); return {paired: true, profiles: me.profiles}; },
    profiles: async () => (await who()).profiles,
    playAs: (name, pin) => playAs(name, pin),
    /** after pairing: the games this profile can have (the progress screen counts them) */
    async summary() { const a = rd(); if (!a.player) return {games: 0, list: []}; const h = {authorization: 'Bearer ' + a.player};   // i18n-ok
      const cat = await fetch(a.base + '/api/catalog', {headers: h}).then(r => r.json()).catch(() => ({games: []}));
      return {games: (cat.games || []).length, list: (cat.games || []).map(g => ({id: g.id, name: g.name, size: g.size}))}; },
    forget() { if (existsSync(FILE)) unlinkSync(FILE); } }; }

// (real paths on both sides: on the Ultra this file is reached through the release's links)
const startedHere = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && startedHere()) {
  const [cmd, x, y] = process.argv.slice(2).filter(s => !s.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter(s => s.startsWith('--')).map(s => s.slice(2).split('=')));
  try {
    if (cmd === 'pair') console.log('paired as', (await pair(x, {base: opt.base, name: opt.name, tier: opt.tier})).name);
    else if (cmd === 'who') { const w = await who(); for (const p of w.profiles) console.log((p.name === w.playing ? '* ' : '  ') + p.name, p.kind); }
    else if (cmd === 'play') console.log('playing as', (await playAs(x, y || '')).name);
    else if (cmd === 'unpair') { if (existsSync(FILE)) unlinkSync(FILE); console.log('unpaired'); }
    else { console.log('usage: ultra_account.mjs pair CODE | who | play NAME [PIN] | unpair'); process.exit(2); }   // i18n-ok
  } catch (e) { console.error(e.message); process.exit(1); }
}

// ---- WHAT THE WEBSITE DID NOT TAKE (29 Dec 2026: a refused send was not in any log, so a list that never arrived looked like one nobody had sent) ----
/** did the website get it? Only a connection that never stood says no; a wait that ran out, or a line that broke, may have arrived */
export const reached = e => !['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'UND_ERR_CONNECT_TIMEOUT'].includes(((e && e.cause) || {}).code || (e && e.code));
export const answerOf = (a, ms = 0) => (typeof a === 'number' ? a + ' after ' : !reached(a) ? 'no connection after ' : /Timeout|Abort/.test((a && a.name) || '') ? 'no answer in ' : 'the line broke after ') + (ms / 1e3).toFixed(1) + ' s';   // i18n-ok
/** one line for each refused or late send: heard(what, the status or the error, ms). The same answer again to the same thing is not told again; its number is what counts, not how long it took */
export function refusals(log) { const was = new Map(); return (what, a, ms = 0) => { const ok = a === 200, k = typeof a === 'number' ? a : answerOf(a).split(' ')[1]; if (ok && ms > 10e3) log('late, taken:', what + ':', answerOf(a, ms)); if (ok) was.delete(what); else if (was.get(what) !== k) { was.set(what, k); log('not taken:', what + ':', answerOf(a, ms)); } }; }   // i18n-ok

// ---- the progress door (window.ultraProgress in ultra-run, every game): kit/progress hands its outbox here ----
// The site: POST /api/account/score.json {game, board, order, score, ghost?, achievements?}, GET board.json and ghost.json
// (&board=, board.json also &order=), all with
// the console's sign-in on the website, as saves (26 Dec 2026: it asked for the older pairing's fields, which that sign-in never writes, so nothing left a console). Only those fields are ever built (no profile names, so a kid profile sends no name; the site knows
// the profile from the device). The game never waits on it: every call answers quickly with what it has.
// Achievements without a score: the site needs a score in every post, so achievements ride with the game's next score
// post; with no score in the batch they go with the last score (and its board) the site already took for that game (re-posting a
// best changes nothing); a game the site has never had a score from holds them until its first score is sent.
// A door that answers 404 (switched off) is quiet and tried again after 30 minutes; offline or a 5xx is quiet and
// retried with backoff (5 s doubling to 5 min); a score the site refuses as bad (other 4xx) stays in the game's outbox and is
// not sent again for a day (29 Dec 2026: it was dropped, unseen; noted in _progress_sent.json). Every refused send is one line in the log.
export const GHOST_MAX = 192 * 1024;
const ACH_ID = /^[a-z0-9_.-]{1,40}$/, BOARD = /^[a-z0-9-]{1,40}$/;
const ord = o => o === 'asc' || o === 'desc' ? o : undefined;
const OUT = (...a) => console.log('[account]', ...a), DAY = 24 * 3600e3;
export function progressApi({fetch: F = globalThis.fetch, now = Date.now, dir = null, log = OUT} = {}) { const heard = refusals(log);
  const SENT = path.join(path.dirname(FILE), '_progress_sent.json');
  // (the last score the site took, for each account; a file from before belongs to the account signed in now)
  const sent = (() => { try { return JSON.parse(readFileSync(SENT, 'utf8')) || {}; } catch { return {}; } })(), all = sent.accounts || {}; let before = sent.accounts ? null : sent; const bestOf = a => { const id = accountOf(a.token); if (before) { all[id] = {...before, ...all[id]}; before = null; } return all[id] = all[id] || {}; };
  const no = sent.refused || {}, held = e => now() - (no[e.n] || -DAY) < DAY; const L = makeLater(); let folder = false; process.on('exit', () => L.atExit());   /* (in the middle of play: the file threads write it) */
  const keep = () => { try { if (!folder) { mkdirSync(path.dirname(SENT), {recursive: true}); folder = true; } for (const n of Object.keys(no)) if (now() - no[n] >= DAY) delete no[n]; L.put(SENT, JSON.stringify({accounts: all, refused: no}), {flush: true}); } catch {} };
  let closedUntil = 0, fails = 0, waitUntil = 0;
  // KIDS IS ON: nothing is asked or told about a game. A board shows what is on the console
  const st = () => dir || path.dirname(FILE), quiet = () => !mayTell(st());
  const ready = () => { const a = siteAuth(); return !quiet() && a && now() >= closedUntil && now() >= waitUntil ? a : null; };
  async function req(a, m, p, body) {   // -> {ok, j} | {gone} | {bad} | {later}
    const t0 = performance.now(), tell = x => { if (m === 'POST') heard('score ' + body.game, x, performance.now() - t0); }; let r; try { r = await F(a.base.replace(/\/$/, '') + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.token}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000)}); }
    catch (e) { tell(e); fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    tell(r.ok ? 200 : r.status); if (r.status === 401) refuse(a.token);
    if (r.status === 404) { closedUntil = now() + 30 * 60e3; return {gone: true}; }
    if (r.ok) { fails = 0; return {ok: true, j: await r.json().catch(() => ({}))}; }
    if (r.status >= 500 || r.status === 429 || r.status === 401 || r.status === 403) { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    return {bad: true};
  }
  return {
    /** events from kit/progress -> the ids the site took (or refused for good); the rest stay in the game's outbox */
    async send(events) { if (!Array.isArray(events)) return [];
      // KIDS IS ON: no score, no ghost, no achievement leaves. What was made since is taken out of the outbox unsent, for good; what waited from before stays there until Kids is off
      if (quiet()) { const s = kidsSince(st()); return events.filter(e => e && e.n && !(e.t < s)).map(e => e.n); }
      const own = events.filter(e => e && e.n && kidsAt(st(), e.t, e.t)).map(e => e.n); if (own.length) events = events.filter(e => !e || !own.includes(e.n));   /* (made with Kids on and not asked about until it was off: taken out unsent too) */
      const a = ready(); if (!a) return own; events = events.filter(e => !e || !held(e)); const done = [...own], best = bestOf(a);
      const games = new Map(); for (const e of events) if (e && e.n && e.game) { if (!games.has(e.game)) games.set(e.game, []); games.get(e.game).push(e); }
      for (const [game, list] of games) {
        let achs = list.filter(e => e.k === 'ach'); for (const e of achs) if (!ACH_ID.test(String(e.id))) done.push(e.n);
        achs = achs.filter(e => ACH_ID.test(String(e.id)));
        const posts = [];
        for (const e of list) if (e.k === 'score') { if (typeof e.v !== 'number' || !(e.v >= 0)) { done.push(e.n); continue; }
          if (!BOARD.test(String(e.id))) { done.push(e.n); continue; }
          posts.push({ids: [e.n], first: true, body: {game, board: e.id, ...(ord(e.order) ? {order: e.order} : {}), score: e.v, ...(typeof e.ghost === 'string' && e.ghost.length <= GHOST_MAX ? {ghost: e.ghost} : {})}}); }
        if (achs.length) { if (posts[0]) { posts[0].ids.push(...achs.map(e => e.n)); posts[0].body.achievements = achs.map(e => e.id); }
          else if (best[game] && typeof best[game].score === 'number') posts.push({ids: achs.map(e => e.n), body: {game, ...best[game], achievements: achs.map(e => e.id)}}); }
        for (const p of posts) { const r = await req(a, 'POST', '/api/account/score.json', p.body);
          if (r.ok) { done.push(...p.ids); const {board, order, score} = p.body; best[game] = {board, ...(order ? {order} : {}), score}; keep(); } else if (r.bad) { for (const n of p.first ? [p.ids[0]] : p.ids) no[n] = now(); keep(); } else return done; }
      }
      return done; },
    /** -> rows best first [{rank, id, player, name, score, at, ghost}], or null */
    async board(game, period = 'week', board = 'main', order) { const a = ready(); if (!a) return null;
      const r = await req(a, 'GET', '/api/account/board.json?game=' + encodeURIComponent(game) + '&board=' + encodeURIComponent(board) + '&period=' + encodeURIComponent(period) + (ord(order) ? '&order=' + order : '')); if (!r.ok) return null;
      return Array.isArray(r.j.rows) ? r.j.rows : []; },
    /** -> the ghost text (kit/replay parseTape reads it), or null */
    async ghost(game, player, board = 'main') { const a = ready(); if (!a || !/^[0-9a-f]{12}$/.test(String(player))) return null;
      const r = await req(a, 'GET', '/api/account/ghost.json?game=' + encodeURIComponent(game) + '&player=' + player + '&board=' + encodeURIComponent(board)); return r.ok && typeof r.j.ghost === 'string' ? r.j.ghost : null; } }; }

// ---- the cloud door (window.ultraCloud in ultra-run, every game): cloud saves and stats with the device token ----
// Checked-against: the site's account doors (16 Dec 2026), behind the site's saves/scores switches:
//   GET  /api/account/save.json?game=   -> {version, data, at, device, conflicts}
//   POST /api/account/save.json {game, data (string, base64 for bytes, 64 KB at most), base: the version loaded} -> {ok, version, conflict}
//        last write wins; a post on an older base is kept by the site as a conflict copy.
//   POST /api/account/stat.json {game, counters: {name: +n}, unlock: [achievementId]}   (coming: a 404 means not merged yet)
// The page side is kit/modules/r36state (r36state.cloud / unlock / count) and the shell (title: load, title and pause: save).
// Rules: the token stays here (siteAuth: the website pairing, else this pairing); no token = local only, nothing queued;
// every call answers, never throws, and never waits on the network for the game: save and stat queue to disk
// (state/_cloud_queue.json, the newest save per game replaces an older queued one, counters add up) and send in the
// background; offline or 5xx backs off 5 s doubling to 5 min and retries; a 404 door waits 30 minutes; any other 4xx drops
// that item. The version each game last took or saved is kept (state/_cloud_ver.json, for each account) as the next save's base.
// A COPY IS NOTED ONLY ONCE THE GAME HAS IT (26 Dec 2026: Play pressed before the answer, and an empty save went over the account's for good). load() hands a copy out and remembers it. The next save that still holds everything in it says the game took it;
// any other save goes up on the version from before, so the site sees the clash and keeps both. Read from the save itself, for the games already on consoles carry a shell that cannot say it.
// 16 Dec, doors live (site 734bcde0): stat.json and playing.json are on (a 404 there is a refused item, not a switched-off door);
// a 401 means the site does not take this token: local only, quietly, until the pairing changes (never an error to the player).
// Friends: friends.json, room.json {friend, game, room} (room: 4 capital letters), rooms.json (GET the invites, POST {id} clears one).
export const CLOUD_MAX = 64 * 1024;
const isIn = (a, b) => a && typeof a === 'object' ? !!b && typeof b === 'object' && Object.keys(a).every(k => isIn(a[k], b[k])) : Object.is(a, b);
/** whose key this is: the account inside the website's (its first part is plain), else the key itself, never written down as it is */
const accountOf = token => { try { const a = JSON.parse(Buffer.from(String(token).split('.')[0], 'base64url').toString('utf8')).a; if (a) return String(a); } catch {} return token ? 'key-' + createHash('sha256').update(String(token)).digest('hex').slice(0, 16) : ''; };
/** does this save hold everything that copy held? (a shell's save is {v, at, data}, a flat one keeps v and at in _r36: when it was written does not count, and a game may have got new things to remember since) */
const took = (copy, save) => { if (copy === save) return true; try { const a = JSON.parse(copy), b = JSON.parse(save); const own = w => { if (!w || !w._r36) return w && w.data || w; const {_r36, ...d} = w; return d; }; return isIn(own(a), own(b)); } catch { return false; } };
const GAME_ID = /^[a-z0-9][a-z0-9_-]{0,49}$/, STAT_NAME = /^[a-z0-9][a-z0-9_.-]{0,39}$/i, STAT_KEYS = 50, STAT_PER_MIN = 30;   // (the site's limits, 16 Dec: 50 keys a call, 30 calls a minute an account)
// WHAT THE ACCOUNT KEEPS ON THE CARD, WRITTEN BY THE FILE THREADS (29 Dec 2026). Measured on an Ultra: one answer of the website after a save held the game's own thread for 234 ms: two files, each written twice, read back and taken away, in the middle of play.
//   note(who, 'ver' | 'queue')   comes back at once. What was noted in one go is written as it was at that moment, always the versions first and then the queue: a save is out of the queue on the card only when its version is there
//   now()                        what is not on the card yet goes there at once, on this thread: the program ends, or somebody is about to read the files
// Each file is whole at every moment: a new one, told to the card, takes the old one's place (ultra_saves.mjs). The other accounts in it stay as they are; it is not taken apart again while it is what was written here last. What could not be written goes with the next note.
const keepers = new Set();
export function accountKeeper({file, part, io = DISK, log = () => {}}) { const last = {}, KINDS = ['ver', 'queue']; let due = new Map(), on = null, gen = 0, running = null;
  const add = (to, L) => { for (const [m, n] of L) to.set(m, new Set([...(to.get(m) || []), ...n])); return to; };
  const cut = L => KINDS.map(k => [file(k), [...L].filter(([, n]) => n.has(k)).map(([m]) => [m.id, JSON.stringify(part(k, m))])]).filter(x => x[1].length);
  const join = (f, text, W) => { let of = {}; if (last[f] && last[f].text === text) of = last[f].of; else try { of = (JSON.parse(text) || {}).accounts || {}; } catch {} of = {...of}; for (const [id, t] of W) of[id] = JSON.parse(t); const out = JSON.stringify({accounts: of}); last[f] = {text: out, of}; return out; };
  async function run() { const g = ++gen, mine = () => g === gen; await null;
    while (mine() && due.size) { on = due; due = new Map(); let f = '';
      try { for (const [x, W] of cut(on)) { f = x; let was = ''; try { was = await io.readLater(f); } catch {} if (!mine()) return; const text = join(f, was, W);
          try { await io.putLater(f + '.new', text); } catch (e) { if (e.code !== 'ENOENT' || !mine()) throw e; io.mkdir(path.dirname(f)); await io.putLater(f + '.new', text); } if (!mine()) return;
          await io.renameLater(f + '.new', f); if (!mine()) return; await io.dirLater(path.dirname(f)).catch(() => {}); if (!mine()) return; } on = null; }
      catch (e) { if (!mine()) return; delete last[f]; due = add(on, due); on = null; log('account: could not write ' + path.basename(f) + ' ' + String(e && e.message || e)); break; } }
    if (mine()) running = null; }
  const K = {note(m, kind) { if (!m.id) return; add(due, [[m, [kind]]]); if (!running) running = run(); },
    now() { if (!due.size && !on) return; gen++; running = null; const L = add(on || new Map(), due); on = null; due = new Map(); let f = '';   // (one on its way in the background finds its new file gone, so its rename changes nothing)
      try { const C = cut(L); for (const [x] of C) try { io.unlink(x + '.new'); } catch {} for (const [x, W] of C) { f = x; let was = ''; try { was = io.read(f); } catch {} io.mkdir(path.dirname(f)); io.put(f + '.now', join(f, was, W)); io.rename(f + '.now', f); try { io.dir(path.dirname(f)); } catch {} } }
      catch (e) { delete last[f]; due = L; log('account: could not write ' + path.basename(f) + ' ' + String(e && e.message || e)); } },
    /** all of it is on the card (or could not be written) */ async idle() { while (running) await running; }};
  if (!keepers.size) process.on('exit', settleAccounts); keepers.add(K); return K; }
/** everything of every account that is not on the card yet, now */
export const settleAccounts = () => { for (const k of keepers) k.now(); };
export function cloudApi({fetch: F = globalThis.fetch, now = Date.now, auth = siteAuth, dir = null, retry = true, queue = '_cloud_queue.json', log = OUT, disk = DISK} = {}) { const heard = refusals(log);
  const D = () => dir || path.dirname(FILE), QF = () => path.join(D(), queue), VF = () => path.join(D(), '_cloud_ver.json');
  const rj = (f, d) => { try { const v = JSON.parse(readFileSync(f, 'utf8')); return v && typeof v === 'object' ? v : d; } catch { return d; } };
  // ONE LIST FOR EACH ACCOUNT (26 Dec 2026: the versions of the first account hid the second one's save and an empty one went over it). A file from before belongs to the account this console is signed in to
  // saves: waiting to go; stats: the same; unsent: games saved with Kids on (the save is on the console only; the next one after Kids is off takes it to the account); ver: the version taken or saved last; given: the copy handed to a game and not yet seen in a save of its own
  const doubt = new Set();   // (saves that went out and whose answer never came: the site is asked first whether it has them, or this one would go over what another console sent after it)
  let me = {id: '', saves: {}, stats: {}, unsent: {}, ver: {}, given: {}};
  const book = f => { const b = rj(f, {}); return b.accounts ? b.accounts : null; }, write = (f, id, v) => { if (id) try { mkdirSync(D(), {recursive: true}); swap(f, JSON.stringify({accounts: {...book(f), [id]: v}}), disk); } catch {} };   // (only ahead(), in the menu)
  const CARD = accountKeeper({file: k => k === 'ver' ? VF() : QF(), part: (k, m) => k === 'ver' ? m.ver : {saves: m.saves, stats: m.stats, unsent: m.unsent}, io: disk, log});
  const keepQ = (m = me) => CARD.note(m, 'queue'), keepV = (m = me) => CARD.note(m, 'ver');
  const turn = token => { const id = accountOf(token); if (!id || id === me.id) return; settleAccounts(); const old = [!book(QF()) && existsSync(QF()), !book(VF()) && existsSync(VF())], q = old[0] ? rj(QF(), {}) : (book(QF()) || {})[id] || {};
    doubt.clear(); for (const [g, s] of Object.entries(q.saves || {})) if (s && s.out) doubt.add(g);
    me = {id, saves: q.saves || {}, stats: q.stats || {}, unsent: q.unsent || {}, ver: old[1] ? rj(VF(), {}) : (book(VF()) || {})[id] || {}, given: {}}; if (old[0]) keepQ(); if (old[1]) keepV(); };
  const off = {save: 0, stat: 0, playing: 0}, calls = []; let playingSent = {g: undefined, t: 0}, playEvery = 120e3;   /* (28 Dec 2026: the website says how often it wants to hear it, every: seconds; until it does it forgets after 3 minutes, so 2 it stays) */
  const room = () => { const t = now(); while (calls.length && t - calls[0] > 60e3) calls.shift(); return calls.length < STAT_PER_MIN; }; let fails = 0, waitUntil = 0, busy = null, timer = null;
  let refused = null;   // (the token the site answered 401 to)
  const tok = () => { try { const a = auth(); if (a && a.token) turn(a.token); return a && a.base && a.token && a.token !== refused ? a : null; } catch { return null; } };
  const HF = () => path.join(D(), '_cloud_here.json'), here = () => (book(HF()) || {})[me.id] || {};   // (ahead(): what the account had that was newer, fetched while there was internet)
  async function req(a, m, p, body) {   // -> {ok, j} | {gone} | {bad} | {later}
    follow();   // (a console with no internet of its own: through the computer on its cable, ultra_carry.mjs)
    const t0 = performance.now(), tell = x => { if (m === 'POST') heard(p.replace(/^.*\/|\.json.*$/g, '') + (body && body.game ? ' ' + body.game : ''), x, performance.now() - t0); };
    let r; try { r = await F(a.base.replace(/\/$/, '') + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.token}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000)}); }
    catch (e) { tell(e); fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true, lost: true}; }
    tell(r.ok ? 200 : r.status); if (r.status === 401) { refused = a.token; refuse(a.token); return {local: true}; }
    if (r.status === 404 && /save\.json/.test(p)) return {gone: true};
    if (r.ok) { fails = 0; return {ok: true, j: await r.json().catch(() => ({}))}; }
    if (r.status === 429 && !/save\.json|stat\.json/.test(p)) return {bad: true, status: 429, why: (await r.json().catch(() => ({}))).error || ''};   // (friends doors: shown once, not retried)
    if (r.status >= 500 || r.status === 429 || r.status === 403) { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    return {bad: true, status: r.status, why: (await r.json().catch(() => ({}))).error || ''};
  }
  const pending = () => { tok(); return Object.keys(me.saves).length + Object.keys(me.stats).length; }, quiet = () => !mayTell(D());   // (quiet: Kids is on. Nothing is sent, nothing is written down to send and nothing is asked about a game; what waited from before waits on)
  function later() { if (!retry || timer || !pending() || quiet()) return;
    timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, Math.max(1000, waitUntil - now())); timer.unref?.(); }
  async function flushNow() {
    const a = tok(), Q = me, ver = Q.ver; if (!a || now() < waitUntil || quiet()) return pending();   // (Q: the account it was sent to, also when another one signs in meanwhile)
    for (const game of Object.keys(Q.saves)) { if (now() < off.save) break; const s = Q.saves[game];
      if (doubt.has(game) && Q === me) { const g = await req(a, 'GET', '/api/account/save.json?game=' + encodeURIComponent(game)); if (g.later || g.local) break; doubt.delete(game);
        if (g.ok && g.j && g.j.data === s.data && +g.j.version > (s.base ?? 0) && Q.saves[game] === s) { ver[game] = +g.j.version; delete Q.saves[game]; keepV(Q); keepQ(Q); continue; } if (Q.saves[game] !== s) continue; }
      if (!s.out) { s.out = 1; keepQ(Q); }
      const r = await req(a, 'POST', '/api/account/save.json', {game, data: s.data, base: s.base ?? ver[game] ?? 0}); if (r.later && Q.saves[game] === s) { if (!r.lost) { delete s.out; keepQ(Q); } else if (Q === me) doubt.add(game); }   // (no answer at all: it may have arrived)
      if (r.gone) { off.save = now() + 30 * 60e3; break; } if (r.later || r.local) break;
      if (r.ok && Q.saves[game] === s) { delete Q.saves[game]; if (Number.isFinite(+r.j.version)) { ver[game] = +r.j.version; keepV(Q); } }
      else if (r.ok) { if (Number.isFinite(+r.j.version)) { ver[game] = +r.j.version; Q.saves[game].base = ver[game]; keepV(Q); } }   // (a newer save arrived meanwhile: it goes next, on this version)
      else if (r.bad && Q.saves[game] === s) delete Q.saves[game];
      keepQ(Q); }
    for (const game of Object.keys(Q.stats)) { if (now() < off.stat || now() < waitUntil) break; const s = Q.stats[game];
      // 50 keys a call (counters and unlocks together): the first 50 go now, the rest stay queued for the next call
      const keys = Object.keys(s.counters).slice(0, STAT_KEYS), ul = s.unlock.slice(0, Math.max(0, STAT_KEYS - keys.length));
      if (!room()) break; calls.push(now());
      const r = await req(a, 'POST', '/api/account/stat.json', {game, counters: Object.fromEntries(keys.map(k => [k, s.counters[k]])), unlock: ul});
      if (r.later || r.local) break;
      const cur = Q.stats[game]; if (cur) { const c = {...cur.counters}; if (cur === s) for (const k of keys) delete c[k]; else for (const k of keys) { c[k] -= s.counters[k]; if (!(c[k] > 0)) delete c[k]; }
        const u = cur.unlock.filter(x => !ul.includes(x)); if (Object.keys(c).length || u.length) Q.stats[game] = {counters: c, unlock: u}; else delete Q.stats[game]; }
      keepQ(Q); }
    await CARD.idle(); return pending();
  }
  function flush() { if (!busy) busy = flushNow().catch(() => pending()).finally(() => { busy = null; later(); }); return busy; }
  return {
    /** the server copy when its version is newer than the one this console last took or saved: {version, last, data, at, device, conflicts}, else null (last: that one, 0 when this console never had any).
     *  null too with no token, offline, a switched-off door or a slow site (6 s). Never throws. */
    async load(game) { try { const a = tok(); if (!a || !GAME_ID.test(String(game)) || quiet()) return null; const Q = me;   // (Kids is on: the save on the console is the one that counts, and the site is not asked for this game's)
      const r = await req(a, 'GET', '/api/account/save.json?game=' + encodeURIComponent(game)); if (r.later && here()[game]) Object.assign(r, {ok: true, j: here()[game]}); if (!r.ok || !r.j || typeof r.j.data !== 'string') return null;   // (no internet now: the one that was fetched before)
      const v = +r.j.version; if (!Number.isFinite(v) || v <= (Q.ver[game] ?? 0) || Q.saves[game] || Q.unsent[game]) return null;   // (a save of ours still queued, or made with Kids on, is newer than anything we have taken)
      Q.given[game] = {version: v, data: r.j.data}; return {last: Q.ver[game] ?? 0, version: v, data: r.j.data, at: r.j.at, device: r.j.device, conflicts: r.j.conflicts || 0}; } catch { return null; } },
    /** THE ACCOUNT'S SAVES, FETCHED BEFORE THEY ARE ASKED FOR (28 Dec 2026: an R36S has internet only while its cable is in a computer, and is played without it). games: {id: when it was last played on any console}: each is asked for once after
     *  it was played, and kept only when it is newer than what this console has. load() hands it out when there is no internet; whose save stays is settled there as always, so one that was played on here is never replaced */
    async ahead(games = {}) { try { const a = tok(); if (!a || quiet()) return 0; const Q = me; let n = 0;
      for (const [game, at] of Object.entries(games)) { if (!GAME_ID.test(game) || !(+at > 0) || +((here()[game] || {}).asked) >= +at || Q !== me) continue;
        const r = await req(a, 'GET', '/api/account/save.json?game=' + encodeURIComponent(game)); if (r.later || r.local) break; const v = r.ok && r.j ? +r.j.version : 0, has = v > (Q.ver[game] ?? 0) && typeof r.j.data === 'string';
        write(HF(), Q.id, {...here(), [game]: {asked: +at, ...(has ? {version: v, data: r.j.data, at: r.j.at, device: r.j.device} : {})}}); if (has) n++; } return n; } catch { return 0; } },
    /** queue this game's save (a string, 64 KB at most) and send it in the background -> {queued} | {local: why}. Never throws. */
    save(game, data) { try { if (!GAME_ID.test(String(game))) return {local: 'bad game id'}; if (typeof data !== 'string') return {local: 'data must be a string'};
      if (Buffer.byteLength(data, 'utf8') > CLOUD_MAX) return {local: 'over 64 KB'}; if (!tok()) return {local: 'not paired'}; const Q = me;
      if (quiet()) { if (!Q.unsent[game]) { Q.unsent[game] = 1; keepQ(); } return {local: 'kids'}; } delete Q.unsent[game];
      const g = Q.given[game]; delete Q.given[game]; if (g && took(g.data, data)) { Q.ver[game] = g.version; keepV(); }
      Q.saves[game] = {data, base: Q.ver[game] ?? 0, at: now()}; keepQ(); flush(); return {queued: true}; } catch (e) { return {local: 'error'}; } },
    /** A SECOND SAVE OF THIS GAME, BESIDE THE ONE IN USE (29 Dec 2026, ultra_onetile.mjs giveOld): it never becomes the one in use by itself; the person is asked in their account, as after two consoles that were played apart. A door of its own: a website
     *  that does not know it yet says 404 and nothing has happened. true: the account has it. Never throws. */
    async keep(game, data, at = 0) { try { if (!GAME_ID.test(String(game)) || typeof data !== 'string' || !data || Buffer.byteLength(data, 'utf8') > CLOUD_MAX) return false; const a = tok(); if (!a || quiet() || now() < waitUntil) return false;
      const r = await req(a, 'POST', '/api/account/savekept.json', {game, data, ...(at > 0 ? {at: new Date(at).toISOString()} : {})}); return !!(r.ok && r.j && r.j.ok && !r.j.inUse); } catch { return false; } },   // (inUse: it is the one in use there, and another one is on its way to take that place: asked again at a later sync, when it is one of the older ones)
    /** the save the account has in use for this game, or null: only a look, nothing here is changed by it */
    async inUse(game) { try { const a = tok(); if (!a || !GAME_ID.test(String(game)) || quiet()) return null; const r = await req(a, 'GET', '/api/account/save.json?game=' + encodeURIComponent(game)); return r.ok && r.j && typeof r.j.data === 'string' ? r.j.data : null; } catch { return null; } },
    /** counters {name: n} add up, unlock [ids] join; queued to disk, sent by the next flush. Never throws. */
    stat(game, counters = {}, unlock = []) { try { if (!GAME_ID.test(String(game)) || !tok() || quiet()) return {local: true}; const Q = me;
      const s = Q.stats[game] = Q.stats[game] ? {...Q.stats[game]} : {counters: {}, unlock: []};   // (a fresh object: a send in flight drops only what it sent)
      s.counters = {...s.counters}; for (const [k, n] of Object.entries(counters || {})) if (STAT_NAME.test(k) && Number.isFinite(+n) && +n > 0) s.counters[k] = (s.counters[k] || 0) + Math.round(+n);
      s.unlock = [...new Set([...s.unlock, ...(Array.isArray(unlock) ? unlock : []).map(String).filter(x => ACH_ID.test(x))])];
      if (!Object.keys(s.counters).length && !s.unlock.length) delete Q.stats[game]; keepQ(); return {queued: true}; } catch { return {local: true}; } },   // (sent by the next flush: the shell flushes on pause and title, and every save flushes)
    /** friends: who is playing what (POST /api/account/playing.json {game|null}; the site keeps nothing unless the player opted in).
     *  On title (null) and every 2 minutes in play, or as seldom as the website asks (every): the same game again inside that time is not sent. Fire and forget, never throws. */
    playing(game = null) { try { let g = game == null ? null : String(game); if (g !== null && !GAME_ID.test(g)) return {local: 'bad game id'};
      if (!(rj(path.join(D(), 'privacy.json'), {}).reports !== false && mayTell(D()))) { if (!playingSent.g) return {local: 'off'}; g = null; }   /* (Settings: play reports off, or Kids is on: nothing goes out, except once that nothing is played any more) */
      const a = tok(); if (!a) return {local: 'not paired'}; if (now() < off.playing || now() < waitUntil) return {local: 'later'};
      if (playingSent.g === g && now() - playingSent.t < playEvery) return {local: 'sent'}; if (!room()) return {local: 'limit'};
      playingSent = {g, t: now()}; calls.push(now());
      req(a, 'POST', '/api/account/playing.json', {game: g, ...(isKid(D()) ? {kid: true} : {})}).then(r => { if (r.ok && r.j && r.j.every > 0) playEvery = Math.min(900e3, Math.max(120e3, r.j.every * 1000)); if (!r.ok && !r.bad) playingSent = {g: undefined, t: 0}; }).catch(() => {}); return {queued: true}; } catch { return {local: 'error'}; } },
    /** the account's friends [{id, name, playing?}], or null (no token, offline). Never throws. */
    async friends() { try { const a = tok(); if (!a || quiet()) return null;   // (Kids is on: nothing to do with other people, here and in the three below)
      const r = await req(a, 'GET', '/api/account/friends.json'); return r.ok ? (Array.isArray(r.j) ? r.j : r.j.friends || []) : null; } catch { return null; } },
    /** invite a friend to this room -> {ok} | {error: the site's words, shown once} | {local}. Never throws. */
    async invite(friend, game, room) { try { if (!/^[A-Z]{4}$/.test(String(room)) || !GAME_ID.test(String(game)) || !friend) return {error: 'bad invite'};
      const a = tok(); if (!a) return {local: 'not paired'}; if (quiet()) return {local: 'kids'}; const r = await req(a, 'POST', '/api/account/room.json', {friend: String(friend), game: String(game), room: String(room)});
      return r.ok ? {ok: true} : r.bad ? {error: r.why || t('Could not send the invite')} : {local: 'offline'}; } catch { return {local: 'error'}; } },
    /** invites to this console [{id, from: {name}, game, room, url?}], or null. Never throws. */
    async rooms() { try { const a = tok(); if (!a || quiet()) return null; const r = await req(a, 'GET', '/api/account/rooms.json'); return r.ok ? (Array.isArray(r.j) ? r.j : r.j.rooms || []).filter(x => x && /^[A-Z]{4}$/.test(String(x.room))) : null; } catch { return null; } },
    /** clear one invite (accepted or declined) */
    async clearRoom(id) { try { const a = tok(); if (!a || !id || quiet()) return false; return !!(await req(a, 'POST', '/api/account/rooms.json', {id: String(id)})).ok; } catch { return false; } },
    flush, pending, version: game => { tok(); return me.ver[game] ?? 0; } }; }
