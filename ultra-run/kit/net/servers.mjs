// Checked-against: shell/net.mjs (openSession rejoins a lost link by its seat token and then gives up; zoneSession, listRooms and
// onlineNow each know half of a server list), shell/online.mjs (rooms by code, a lobby, ready, quick games: what this replaces) and the
// relay that runs on net.r36sgames.com (services/net-relay/ultra_net_server.mjs: op=open is one always-open session for each name, made
// when its first driver comes; a seat that sends no game data for 60 s is thrown out as "idle"; /rooms?game= lists rooms and counts).
// THE LIST OF SERVERS, for every game (BLACKLINE's own, 23 Dec 2026; the kit's since 25 Dec 2026). One list, one press, playing. No codes,
// no lobby, no ready.
// - STANDING servers, {id, name, ...}, are the game's own list and the same on every device. Each is a fixed session name on the relay, made
//   when somebody joins it, so two people who pick the same one meet. An id is fixed for good: older versions of the game are met there.
// - A HOSTED server is a listed room under its player's name.
// - KEEP: once on a server the player stays on it. A lost link, a hidden tab, a paused game: the seat is held, and if the seat is lost all
//   the same the same server is joined again. Only the player's own Leave, or a long time away, ends it.
import {openSession, listRooms, relayHttp} from './index.mjs';

const HOSTED = 'server';           // (the mode a hosted server is listed under)
const AWAY_MS = 10 * 60e3;         // (nobody touched a control for this long, or the page stayed hidden: the seat is given up quietly; the player's return joins again)
const WAITS = [400, 1000, 2000, 4000, 6000];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const titled = s => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());   // (FROG 42 -> Frog 42)
const on = r => (r.players || []).filter(p => p.on !== false);

/**
 * The rows of the server list from what the relay says. Busiest first, then the standing ones in their own order.
 * rooms: /rooms?game= rooms of this game version; zones: drivers in each standing name, full sessions too (a full one is not in rooms).
 */
export function serverRows(rooms, zones = {}, words = {}, standing = [], seats = 8) {
  const rows = [], who = r => on(r).map(p => titled(p.name));
  for (const S of standing) {
    const open = rooms.filter(r => r.zone && r.mode === S.id).sort((a, b) => on(b).length - on(a).length)[0], n = open ? on(open).length : 0;
    const elsewhere = Math.max(0, (zones[S.id] || 0) - rooms.filter(r => r.zone && r.mode === S.id).reduce((k, r) => k + on(r).length, 0));
    // everybody who is on this name but in no listed session is in a full one: joining opens the next, so the row says what a press gives
    rows.push({...S, key: S.id, who: open ? who(open) : [], n, max: seats, more: elsewhere});
  }
  for (const r of rooms) if (!r.zone && r.mode === HOSTED) rows.push({key: 'r' + r.code, code: r.code, name: hostedName(r.name, words), who: who(r), n: on(r).length, max: r.max || seats, hosted: true});
  return rows.map((r, i) => [r, i]).sort((a, b) => b[0].n - a[0].n || (b[0].hosted ? 1 : 0) - (a[0].hosted ? 1 : 0) || a[1] - b[1]).map(x => x[0]);
}
export const hostedName = (driver, words = {}) => (words.serverOf || '{n}’s server').replace('{n}', titled(driver));

/** ticks once a second even in a hidden tab (a page's own timers are slowed to one a minute there; a worker's are not) */
function steadyTick(f) {
  let w = null, t = null;
  try { const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),1000)'], {type: 'text/javascript'})); w = new Worker(url); w.onmessage = f; w.onerror = () => { try { w.terminate(); } catch {} w = null; t = t || setInterval(f, 1000); }; URL.revokeObjectURL(url); }
  catch { t = setInterval(f, 1000); }
  return () => { if (w) w.terminate(); if (t) clearInterval(t); w = t = null; };
}

/**
 * standing: the game's own servers [{id, name}]; seats: how many in one. game, ver: the relay's names. name(): this driver's name online. why(): 'off' | 'offline' | '' before anything is asked.
 * on(what, info): 'lost' | 'back' | 'joined' | 'closed' | 'away' | 'rest' | 'failed': what the drive's one message line says.
 * start(session, server, back): the game takes a session; back: the server the player was already on. stop(): it lets go of the one it had.
 */
export function createServers({standing = [], seats = 8, game, ver, name, url = () => undefined, why = () => '', may = () => '', words = () => ({}), on: tell = () => {}, start, stop, WebSocket: WS, fetch: F = globalThis.fetch, now = () => performance.now()}) {
  let here = null, session = null, want = 0, untick = null, touched = now(), away = false, busy = false, lastList = null, trip = 0;
  const D = globalThis.document, base = () => relayHttp(url() || undefined);
  const opts = more => ({url: url() || undefined, game, ver, name: name(), max: seats, safeNames: true, hold: 90, tryMs: 8000, WebSocket: WS, ...more});
  const reason = e => { const m = e && e.message; return why() || ({limit: 'busy', full: 'full', rest: 'rest', update: 'update', gone: 'closed', game: 'closed', friends: 'closed'}[m] || 'noServer'); };

  async function list() {
    const w = why(); if (w) return {why: w};
    try {
      const j = await (await F(base() + '/rooms?game=' + encodeURIComponent(game), {cache: 'no-store', signal: AbortSignal.timeout(5000)})).json();
      const rows = serverRows((j.rooms || []).filter(r => r.game === game && r.ver === ver), j.zones || {}, words(), standing, seats);
      return lastList = {ok: true, rows, online: Math.max(0, j.online | 0)};
    } catch { return {why: why() || 'noServer'}; }
  }
  const enter = S => S.enter ? S.enter() : S.id ? openSession(opts({op: 'open', mode: S.id})) : openSession(opts({op: 'join', code: S.code}));

  function take(s, S, back = false) {
    session = s; here = S; S.code = S.id ? S.code : s.code; const mine = want;
    // a listed room shows its first driver's name; a drop-in room is started and opened by whoever runs it
    if (!S.id && s.isHost && s.room.state !== 'playing') { s.launch(game, ''); s.open(true); }
    s.on('lost', () => { if (session === s) tell('lost', S); });
    s.on('back', () => { if (session === s) tell('back', S); });
    s.on('error', w => { if (session !== s) return; if (w === 'rest') { drop(); tell('rest', S); } else if (w === 'idle') again(s, S, mine); });
    s.on('gone', () => { if (session === s) again(s, S, mine); });
    if (!untick) untick = steadyTick(beat);
    start(s, S, back);
  }
  function drop() { want++; const s = session; session = null; here = null; if (untick) { untick(); untick = null; } if (s) { stop(); try { s.close(); } catch {} } }

  // the seat went (a long time offline, the relay started again): the same server once more, and again until it answers
  async function again(s, S, mine) {
    if (session !== s || want !== mine) return; session = null; try { s.close(); } catch {} stop(); tell('lost', S);
    for (let k = 0; want === mine; k++) {
      const no = may(S); if (no) { drop(); tell(no, S); return; }   // (kid mode was turned on meanwhile: the seat is not taken again)
      if (k >= WAITS.length * 4) { drop(); here = null; tell('failed', S); return; }
      try { const n = await enter(S); if (want !== mine) { n.close(); return; } take(n, S, true); tell('back', S); return; }
      catch (e) { const w = reason(e); if (!S.id && w === 'closed') { drop(); tell('closed', S); return; } if (w === 'rest' || w === 'update') { drop(); tell(w, S); return; } }
      await Promise.race([sleep(WAITS[Math.min(k, WAITS.length - 1)]), looked()]);
    }
  }
  const looked = () => new Promise(r => { const W = globalThis.window, f = () => { D?.removeEventListener?.('visibilitychange', f); W?.removeEventListener?.('online', f); r(); }; D?.addEventListener?.('visibilitychange', f); W?.addEventListener?.('online', f); });

  // Once a second while on a server. The relay calls a seat idle when it has sent no game data for a minute, and the drive sends none while
  // its page is hidden: a two byte note to this seat itself is game data to the relay and is passed on to nobody.
  let n = 0;
  function beat() {
    if (!session) return; const t = now(), no = may(here);
    if (no) { const S = here; drop(); tell(no, S); return; }   // (the family closed it, or kid mode was turned on, while somebody plays: off within a second)
    if (t - touched > AWAY_MS) { const S = here; drop(); away = S; tell('away', S); return; }
    if (++n % 15 === 0 && session.connected && session.seat >= 0) session.send(session.seat, new Uint8Array([0x7F, 0]), {reliable: false});
    if (D?.hidden) onHidden?.();
  }
  let onHidden = null;

  const api = {
    list, /** the names every device shows before the relay has answered */ standing: () => serverRows([], {}, words(), standing, seats).map(r => ({...r, n: null})), get last() { return lastList; }, get server() { return here; }, get session() { return session; }, get busy() { return busy; },
    /** into a server from the list. -> {ok} or {why}: full | closed | busy | rest | update | off | offline | noServer */
    async join(S, back = false) { trip++; return go(() => enter(S), {...S}, back); },
    /** a new server under this driver's name, listed for everyone */
    async host() { trip++; const S = {hosted: true, name: hostedName(name(), words())}; return go(() => openSession(opts({op: 'host', mode: HOSTED, hidden: false, handover: true})), S); },
    /** by its four letters: a friend's link from an older version */
    async code(c) { trip++; return go(() => openSession(opts({op: 'join', code: c})), {code: c, name: ''}); },
    /** a session somebody else opened (the console's own room, local play) */
    adopt(s, S) { want++; take(s, S); },
    leave() { away = false; trip++; drop(); },
    /** the player did something: a control moved, the page came back into view. Away for a long time: back onto the same server */
    touch() { touched = now(); if (away) { const S = away; away = false; comeBack(S); } },
    /** called once a second while the page is hidden, so the drive can still say where its car stands */
    set hidden(f) { onHidden = f; },
  };
  // back from a long time away: the first try can fail (a machine just woken has no network yet), so it goes on trying until it is on, or the player goes elsewhere
  async function comeBack(S) {
    const mine = ++trip; tell('lost', S);
    for (let k = 0; k < WAITS.length * 4 && mine === trip; k++) {
      const r = await go(() => enter(S), {...S}, true); if (r.ok) { tell('back', S); return; } if (mine !== trip || r.why === 'left') return;
      if (['rest', 'update', 'closed', 'kid', 'friends', 'family'].includes(r.why)) { tell(r.why, S); return; }
      await Promise.race([sleep(WAITS[Math.min(k, WAITS.length - 1)]), looked()]);
    }
    if (mine === trip) tell('failed', S);
  }
  async function go(open, S, back = false) {
    if (busy) return {why: 'wait'}; const w = may(S) || why(); if (w) return {why: w};
    busy = true; away = false; drop(); const mine = want; touched = now();
    try { const s = await open(); if (want !== mine) { s.close(); return {why: 'left'}; }
      if (!S.name) S.name = s.room.zone ? (standing.find(x => x.id === s.room.mode) || {}).name || titled(s.room.mode) : hostedName(s.room.name, words());
      if (s.room.zone && !S.id && standing.some(x => x.id === s.room.mode)) Object.assign(S, standing.find(x => x.id === s.room.mode));
      take(s, S, back); return {ok: true, server: S}; }
    catch (e) { return {why: reason(e)}; } finally { busy = false; }
  }
  if (D?.addEventListener) D.addEventListener('visibilitychange', () => { if (!D.hidden) api.touch(); });
  return api;
}
