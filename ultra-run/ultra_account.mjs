// Checked-against: ultra_store_client.mjs (the device's store client: device id from devices.json, no people, no
// profiles) and tools/platform/ultra_accounts_server.mjs (the API this talks to). 12 Dec 2026.
// THE DEVICE'S ACCOUNT: this console paired to a family, and who is playing on it. Games that play online get
// window.ULTRA_ACCOUNT = {base, token, relay} from ultra-run (the shell's online flow reads it); tokens never leave the
// state folder (mode 600) and are never printed.
//   node ultra_account.mjs pair CODE --base=URL [--name=NAME] [--tier=T]   a parent's 6-letter pairing code (parent page: Pair a device)
//   node ultra_account.mjs who                                    the family's profiles and who is playing now
//   node ultra_account.mjs play NAME [PIN]                        play as that profile from now on
//   node ultra_account.mjs unpair
import {makeLater} from './ultra_later.mjs';
import {readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync, chmodSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {t} from './lang/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FILE = process.env.ULTRA_ACCOUNT_FILE || path.join(HERE, 'state', '_account.json');
const rd = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } };
const wr = v => { mkdirSync(path.dirname(FILE), {recursive: true}); writeFileSync(FILE + '.tmp', JSON.stringify(v)); try { chmodSync(FILE + '.tmp', 0o600); } catch {} writeFileSync(FILE, readFileSync(FILE + '.tmp')); try { chmodSync(FILE, 0o600); } catch {} unlinkSync(FILE + '.tmp'); };
async function call(base, m, p, body, tok) { const r = await fetch(base + p, {method: m, headers: {'content-type': 'application/json', ...(tok ? {authorization: 'Bearer ' + tok} : {})}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6000)});   // i18n-ok
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'http ' + r.status); return j; }

/** the website's device token (Send to my R36, the unit code): the site pairing's, else this pairing's; never printed */
export function siteAuth() { const a = rd(); if (a.site && a.site.base && a.site.token) return {base: a.site.base, token: a.site.token}; return a.base && a.device ? {base: a.base, token: a.device} : null; }
/** this console's id on the website (the device id inside its token): sent items must name it */
export function siteDeviceId() { const a = rd(); if (a.site && a.site.deviceId) return a.site.deviceId; const t = (a.site && a.site.token) || a.device;
  try { return String(JSON.parse(Buffer.from(String(t).split('.')[0], 'base64url').toString('utf8')).v || '') || a.deviceId || null; } catch { return a.deviceId || null; } }
export const ABOUT = {name: 'R36', model: process.env.ULTRA_MODEL || 'R36 Ultra'};
/** the website pairing (r36sgames.com /api/pair/start, /api/pair/poll): the device says its name and model, shown on the account */
export async function siteStart(base, {name = ABOUT.name, model = ABOUT.model} = {}) { return call(base, 'POST', '/api/pair/start', {name, model}); }
export async function sitePoll(base, pairCode) { const r = await call(base, 'POST', '/api/pair/poll', {pair: pairCode});
  const account = r.account && typeof r.account === 'object' ? String(r.account.name || '') : String(r.account || '');
  if (r.status === 'approved' && r.token) { wr(Object.assign(rd(), {site: {base, token: r.token, account}}));
    if (r.profile === 'kid') { const P = await import('./settings/profiles.mjs'); P.fromLink(path.dirname(FILE), r, FILE); } }   // (a child's console: settings/profiles.mjs fromLink)
  return {status: r.status, account, ...(r.status === 'approved' && r.profile === 'kid' ? {profile: 'kid'} : {})}; }
/** THE one answer to "is this console signed in" (23 Dec 2026: the Store asked again on a console that was already paired): the same pairing siteAuth uses. {account} or null; the token itself never leaves this file */
export function siteSignedIn() { const a = rd(); return !siteAuth() ? null : a.site && a.site.base && a.site.token ? {account: a.site.account || ''} : {account: a.name || ''}; }

/** what ultra-run gives a game: null when this console is not paired or nobody is chosen */
export function forGame() { const a = rd(); if (!a.base || !a.player) return null; return {base: a.base, token: a.player, relay: a.relay || null, profile: a.profileName || ''}; }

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

// ---- the progress door (window.ultraProgress in ultra-run, every game): kit/progress hands its outbox here ----
// The site: POST /api/account/score.json {game, board, order, score, ghost?, achievements?}, GET board.json and ghost.json
// (&board=, board.json also &order=), all with
// the device token. Only those fields are ever built (no profile names, so a kid profile sends no name; the site knows
// the profile from the device). The game never waits on it: every call answers quickly with what it has.
// Achievements without a score: the site needs a score in every post, so achievements ride with the game's next score
// post; with no score in the batch they go with the last score (and its board) the site already took for that game (re-posting a
// best changes nothing); a game the site has never had a score from holds them until its first score is sent.
// A door that answers 404 (switched off) is quiet and tried again after 30 minutes; offline or a 5xx is quiet and
// retried with backoff (5 s doubling to 5 min); a post the site refuses as bad (other 4xx) is dropped, not retried.
export const GHOST_MAX = 192 * 1024;
const ACH_ID = /^[a-z0-9_.-]{1,40}$/, BOARD = /^[a-z0-9-]{1,40}$/;
const ord = o => o === 'asc' || o === 'desc' ? o : undefined;
export function progressApi({fetch: F = globalThis.fetch, now = Date.now} = {}) {
  const SENT = path.join(path.dirname(FILE), '_progress_sent.json');
  const best = (() => { try { return JSON.parse(readFileSync(SENT, 'utf8')) || {}; } catch { return {}; } })();
  const L = makeLater(); let folder = false; process.on('exit', () => L.atExit());   /* (in the middle of play: the file threads write it) */
  const keep = () => { try { if (!folder) { mkdirSync(path.dirname(SENT), {recursive: true}); folder = true; } L.put(SENT, JSON.stringify(best), {flush: true}); } catch {} };
  let closedUntil = 0, fails = 0, waitUntil = 0;
  const ready = () => { const a = rd(); return a.base && a.device && now() >= closedUntil && now() >= waitUntil ? a : null; };
  async function req(a, m, p, body) {   // -> {ok, j} | {gone} | {bad} | {later}
    let r; try { r = await F(a.base + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.device}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000)}); }
    catch { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    if (r.status === 404) { closedUntil = now() + 30 * 60e3; return {gone: true}; }
    if (r.ok) { fails = 0; return {ok: true, j: await r.json().catch(() => ({}))}; }
    if (r.status >= 500 || r.status === 429 || r.status === 401 || r.status === 403) { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    return {bad: true};
  }
  return {
    /** events from kit/progress -> the ids the site took (or refused for good); the rest stay in the game's outbox */
    async send(events) { const a = ready(); if (!a || !Array.isArray(events)) return []; const done = [];
      const games = new Map(); for (const e of events) if (e && e.n && e.game) { if (!games.has(e.game)) games.set(e.game, []); games.get(e.game).push(e); }
      for (const [game, list] of games) {
        let achs = list.filter(e => e.k === 'ach'); for (const e of achs) if (!ACH_ID.test(String(e.id))) done.push(e.n);
        achs = achs.filter(e => ACH_ID.test(String(e.id)));
        const posts = [];
        for (const e of list) if (e.k === 'score') { if (typeof e.v !== 'number' || !(e.v >= 0)) { done.push(e.n); continue; }
          if (!BOARD.test(String(e.id))) { done.push(e.n); continue; }
          posts.push({ids: [e.n], body: {game, board: e.id, ...(ord(e.order) ? {order: e.order} : {}), score: e.v, ...(typeof e.ghost === 'string' && e.ghost.length <= GHOST_MAX ? {ghost: e.ghost} : {})}}); }
        if (achs.length) { if (posts[0]) { posts[0].ids.push(...achs.map(e => e.n)); posts[0].body.achievements = achs.map(e => e.id); }
          else if (best[game] && typeof best[game].score === 'number') posts.push({ids: achs.map(e => e.n), body: {game, ...best[game], achievements: achs.map(e => e.id)}}); }
        for (const p of posts) { const r = await req(a, 'POST', '/api/account/score.json', p.body);
          if (r.ok) { done.push(...p.ids); const {board, order, score} = p.body; best[game] = {board, ...(order ? {order} : {}), score}; keep(); } else if (r.bad) done.push(...p.ids); else return done; }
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
// Checked-against: the platform lead's account doors (agent a4cb612dbb883efe0, 16 Dec 2026), behind the site's saves/scores switches:
//   GET  /api/account/save.json?game=   -> {version, data, at, device, conflicts}
//   POST /api/account/save.json {game, data (string, base64 for bytes, 64 KB at most), base: the version loaded} -> {ok, version, conflict}
//        last write wins; a post on an older base is kept by the site as a conflict copy.
//   POST /api/account/stat.json {game, counters: {name: +n}, unlock: [achievementId]}   (coming: a 404 means not merged yet)
// The page side is kit/modules/r36state (r36state.cloud / unlock / count) and the shell (title: load, title and pause: save).
// Rules: the token stays here (siteAuth: the website pairing, else this pairing); no token = local only, nothing queued;
// every call answers, never throws, and never waits on the network for the game: save and stat queue to disk
// (state/_cloud_queue.json, the newest save per game replaces an older queued one, counters add up) and send in the
// background; offline or 5xx backs off 5 s doubling to 5 min and retries; a 404 door waits 30 minutes; any other 4xx drops
// that item. The version each game last loaded or saved is kept (state/_cloud_ver.json) as the next save's base.
// 16 Dec, doors live (site 734bcde0): stat.json and playing.json are on (a 404 there is a refused item, not a switched-off door);
// a 401 means the site does not take this token: local only, quietly, until the pairing changes (never an error to the player).
// Friends: friends.json, room.json {friend, game, room} (room: 4 capital letters), rooms.json (GET the invites, POST {id} clears one).
export const CLOUD_MAX = 64 * 1024;
const GAME_ID = /^[a-z0-9][a-z0-9_-]{0,49}$/, STAT_NAME = /^[a-z0-9][a-z0-9_.-]{0,39}$/i, STAT_KEYS = 50, STAT_PER_MIN = 30;   // (the site's limits, platform lead 16 Dec: 50 keys a call, 30 calls a minute an account)
export function cloudApi({fetch: F = globalThis.fetch, now = Date.now, auth = siteAuth, dir = null, retry = true, queue = '_cloud_queue.json'} = {}) {
  const D = () => dir || path.dirname(FILE), QF = () => path.join(D(), queue), VF = () => path.join(D(), '_cloud_ver.json');
  const rj = (f, d) => { try { const v = JSON.parse(readFileSync(f, 'utf8')); return v && typeof v === 'object' ? v : d; } catch { return d; } };
  const wj = (f, v) => { try { mkdirSync(D(), {recursive: true}); writeFileSync(f + '.tmp', JSON.stringify(v)); writeFileSync(f, readFileSync(f + '.tmp')); unlinkSync(f + '.tmp'); } catch {} };
  const Q = rj(QF(), {}); Q.saves = Q.saves || {}; Q.stats = Q.stats || {}; Q.asks = Array.isArray(Q.asks) ? Q.asks : [];
  const ver = rj(VF(), {});
  const off = {save: 0, stat: 0, playing: 0, ask: 0}, calls = []; let playingSent = {g: undefined, t: 0};
  const room = () => { const t = now(); while (calls.length && t - calls[0] > 60e3) calls.shift(); return calls.length < STAT_PER_MIN; }; let fails = 0, waitUntil = 0, busy = null, timer = null;
  let refused = null;   // (the token the site answered 401 to)
  const tok = () => { try { const a = auth(); return a && a.base && a.token && a.token !== refused ? a : null; } catch { return null; } };
  const keepQ = () => wj(QF(), Q), keepV = () => wj(VF(), ver);
  async function req(a, m, p, body) {   // -> {ok, j} | {gone} | {bad} | {later}
    let r; try { r = await F(a.base.replace(/\/$/, '') + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.token}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000)}); }
    catch { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    if (r.status === 401) { refused = a.token; return {local: true}; }
    if (r.status === 404 && /save\.json/.test(p)) return {gone: true};
    if (r.ok) { fails = 0; return {ok: true, j: await r.json().catch(() => ({}))}; }
    if (r.status === 429 && !/save\.json|stat\.json/.test(p)) return {bad: true, status: 429, why: (await r.json().catch(() => ({}))).error || ''};   // (friends doors: shown once, not retried)
    if (r.status >= 500 || r.status === 429 || r.status === 403) { fails++; waitUntil = now() + Math.min(300e3, 5e3 * 2 ** (fails - 1)); return {later: true}; }
    return {bad: true, status: r.status, why: (await r.json().catch(() => ({}))).error || ''};
  }
  const pending = () => Object.keys(Q.saves).length + Object.keys(Q.stats).length + Q.asks.length;
  function later() { if (!retry || timer || !pending()) return; const onlyAsks = Q.asks.length === pending();
    timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, Math.max(1000, waitUntil - now(), onlyAsks ? off.ask - now() : 0)); timer.unref?.(); }
  async function flushNow() {
    const a = tok(); if (!a || now() < waitUntil) return pending();
    // a kid's Share (Brief 1): POST /api/account/kidask.json {game, people}; a 404 (the door not there yet) keeps it for 30 minutes
    for (const it of Q.asks.slice()) { if (now() < off.ask || now() < waitUntil) break;
      const r = await req(a, 'POST', '/api/account/kidask.json', {game: it.game, people: it.people}); if (r.later || r.local) break;
      if (r.bad && r.status === 404) { off.ask = now() + 30 * 60e3; break; }
      if (r.bad) { it.refused = r.why || 'refused'; } Q.asks.splice(Q.asks.indexOf(it), 1); keepQ(); }
    for (const game of Object.keys(Q.saves)) { if (now() < off.save) break; const s = Q.saves[game];
      const r = await req(a, 'POST', '/api/account/save.json', {game, data: s.data, base: s.base ?? ver[game] ?? 0});
      if (r.gone) { off.save = now() + 30 * 60e3; break; } if (r.later || r.local) break;
      if (r.ok && Q.saves[game] === s) { delete Q.saves[game]; if (Number.isFinite(+r.j.version)) { ver[game] = +r.j.version; keepV(); } }
      else if (r.ok) { if (Number.isFinite(+r.j.version)) { ver[game] = +r.j.version; Q.saves[game].base = ver[game]; keepV(); } }   // (a newer save arrived meanwhile: it goes next, on this version)
      else if (r.bad && Q.saves[game] === s) delete Q.saves[game];
      keepQ(); }
    for (const game of Object.keys(Q.stats)) { if (now() < off.stat || now() < waitUntil) break; const s = Q.stats[game];
      // 50 keys a call (counters and unlocks together): the first 50 go now, the rest stay queued for the next call
      const keys = Object.keys(s.counters).slice(0, STAT_KEYS), ul = s.unlock.slice(0, Math.max(0, STAT_KEYS - keys.length));
      if (!room()) break; calls.push(now());
      const r = await req(a, 'POST', '/api/account/stat.json', {game, counters: Object.fromEntries(keys.map(k => [k, s.counters[k]])), unlock: ul});
      if (r.later || r.local) break;
      const cur = Q.stats[game]; if (cur) { const c = {...cur.counters}; if (cur === s) for (const k of keys) delete c[k]; else for (const k of keys) { c[k] -= s.counters[k]; if (!(c[k] > 0)) delete c[k]; }
        const u = cur.unlock.filter(x => !ul.includes(x)); if (Object.keys(c).length || u.length) Q.stats[game] = {counters: c, unlock: u}; else delete Q.stats[game]; }
      keepQ(); }
    return pending();
  }
  function flush() { if (!busy) busy = flushNow().catch(() => pending()).finally(() => { busy = null; later(); }); return busy; }
  return {
    /** the server copy when its version is newer than the one this console last loaded or saved: {version, data, at, device, conflicts}, else null.
     *  null too with no token, offline, a switched-off door or a slow site (6 s). Never throws. */
    async load(game) { try { const a = tok(); if (!a || !GAME_ID.test(String(game))) return null;
      const r = await req(a, 'GET', '/api/account/save.json?game=' + encodeURIComponent(game)); if (!r.ok || !r.j || typeof r.j.data !== 'string') return null;
      const v = +r.j.version; if (!Number.isFinite(v) || v <= (ver[game] ?? 0) || Q.saves[game]) return null;   // (a save of ours still queued is newer than anything we have loaded)
      ver[game] = v; keepV(); return {version: v, data: r.j.data, at: r.j.at, device: r.j.device, conflicts: r.j.conflicts || 0}; } catch { return null; } },
    /** queue this game's save (a string, 64 KB at most) and send it in the background -> {queued} | {local: why}. Never throws. */
    save(game, data) { try { if (!GAME_ID.test(String(game))) return {local: 'bad game id'}; if (typeof data !== 'string') return {local: 'data must be a string'};
      if (Buffer.byteLength(data, 'utf8') > CLOUD_MAX) return {local: 'over 64 KB'}; if (!tok()) return {local: 'not paired'};
      Q.saves[game] = {data, base: ver[game] ?? 0, at: now()}; keepQ(); flush(); return {queued: true}; } catch (e) { return {local: 'error'}; } },
    /** counters {name: n} add up, unlock [ids] join; queued to disk, sent by the next flush. Never throws. */
    stat(game, counters = {}, unlock = []) { try { if (!GAME_ID.test(String(game)) || !tok()) return {local: true};
      const s = Q.stats[game] = Q.stats[game] ? {...Q.stats[game]} : {counters: {}, unlock: []};   // (a fresh object: a send in flight drops only what it sent)
      s.counters = {...s.counters}; for (const [k, n] of Object.entries(counters || {})) if (STAT_NAME.test(k) && Number.isFinite(+n) && +n > 0) s.counters[k] = (s.counters[k] || 0) + Math.round(+n);
      s.unlock = [...new Set([...s.unlock, ...(Array.isArray(unlock) ? unlock : []).map(String).filter(x => ACH_ID.test(x))])];
      if (!Object.keys(s.counters).length && !s.unlock.length) delete Q.stats[game]; keepQ(); return {queued: true}; } catch { return {local: true}; } },   // (sent by the next flush: the shell flushes on pause and title, and every save flushes)
    /** friends: who is playing what (POST /api/account/playing.json {game|null}; the site keeps nothing unless the player opted in).
     *  On title (null) and every 2 minutes in play: the same game again inside 2 minutes is not sent. Fire and forget, never throws. */
    playing(game = null) { try { const g = game == null ? null : String(game); if (g !== null && !GAME_ID.test(g)) return {local: 'bad game id'};
      const a = tok(); if (!a) return {local: 'not paired'}; if (now() < off.playing || now() < waitUntil) return {local: 'later'};
      if (playingSent.g === g && now() - playingSent.t < 120e3) return {local: 'sent'}; if (!room()) return {local: 'limit'};
      playingSent = {g, t: now()}; calls.push(now());
      req(a, 'POST', '/api/account/playing.json', {game: g}).then(r => { if (!r.ok && !r.bad) playingSent = {g: undefined, t: 0}; }).catch(() => {}); return {queued: true}; } catch { return {local: 'error'}; } },
    /** the account's friends [{id, name, playing?}], or null (no token, offline). Never throws. */
    async friends() { try { const a = tok(); if (!a) return null; const r = await req(a, 'GET', '/api/account/friends.json'); return r.ok ? (Array.isArray(r.j) ? r.j : r.j.friends || []) : null; } catch { return null; } },
    /** invite a friend to this room -> {ok} | {error: the site's words, shown once} | {local}. Never throws. */
    async invite(friend, game, room) { try { if (!/^[A-Z]{4}$/.test(String(room)) || !GAME_ID.test(String(game)) || !friend) return {error: 'bad invite'};
      const a = tok(); if (!a) return {local: 'not paired'}; const r = await req(a, 'POST', '/api/account/room.json', {friend: String(friend), game: String(game), room: String(room)});
      return r.ok ? {ok: true} : r.bad ? {error: r.why || t('Could not send the invite')} : {local: 'offline'}; } catch { return {local: 'error'}; } },
    /** invites to this console [{id, from: {name}, game, room, url?}], or null. Never throws. */
    async rooms() { try { const a = tok(); if (!a) return null; const r = await req(a, 'GET', '/api/account/rooms.json'); return r.ok ? (Array.isArray(r.j) ? r.j : r.j.rooms || []).filter(x => x && /^[A-Z]{4}$/.test(String(x.room))) : null; } catch { return null; } },
    /** clear one invite (accepted or declined) */
    async clearRoom(id) { try { const a = tok(); if (!a || !id) return false; return !!(await req(a, 'POST', '/api/account/rooms.json', {id: String(id)})).ok; } catch { return false; } },
    /** a kid profile's Share: ask the parent to let these people have this game (people: device ids from Play with's list).
     *  -> {ok} sent | {queued} offline, sent later by itself | {error} refused | {local} not linked. Never throws. */
    async ask(game, people) { try { if (!GAME_ID.test(String(game))) return {error: 'bad game id'};
      const ps = [...new Set((Array.isArray(people) ? people : [people]).map(String).filter(p => /^[\w.:-]{1,64}$/.test(p)))].slice(0, 20); if (!ps.length) return {error: 'nobody picked'};
      if (!tok()) return {local: 'not paired'}; const it = {game: String(game), people: ps, at: now()}; Q.asks.push(it); keepQ(); await flush();
      return Q.asks.includes(it) ? {queued: true} : it.refused ? {error: it.refused} : {ok: true}; } catch { return {local: 'error'}; } },
    flush, pending, version: game => ver[game] ?? 0 }; }
