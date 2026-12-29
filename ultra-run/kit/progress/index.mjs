// Checked-against: kit/shell/ultra-shell.mjs createSave (versioned key + backup, field defaults), PLATFORM.md sec. 4 (cloud
// saves per profile, 256 KB kid cap) and sec. 9 (kid data: no free text), kit/player (profile name, kid rules), 13 Dec 2026.
//
// THE PROGRESS KIT: achievements and leaderboards, the same for every game, stored on the device now and shaped so the
// network can take them later with no change to the game (standard item progress).
//
// Declare them in ultra-game.json (the store page and the network read the same list):
//   "achievements": [{"id": "first-win", "name": "First Win", "desc": "Win a race", "goal": 1, "secret": false}, ...]
//   "boards":       [{"id": "lap-harbour", "name": "Harbour lap", "unit": "time"|"points"|"distance", "order": "asc"|"desc"}]
// Use them:
//   const prog = createProgress({game: 'redline', manifest, player, onUnlock: a => shell.toast?.(a.name)});
//   prog.unlock('first-win');           prog.step('100-drifts', 1);      prog.submit('lap-harbour', 61.42, {ghost: tape});
//   prog.list()  -> [{id, name, desc, got, at, n, goal}]     prog.top('lap-harbour') -> [{v, who, at}] best first
//   prog.outbox  events waiting for the network ({n, t, k: 'ach'|'score', id, v, game, ver, ghost?}); prog.flush() hands
//                them to window.ultraProgress.send (ultra-run, ultra_account.mjs progressApi), which answers the ids
//                the site took; only those are dropped. Until then they stay, capped at 200. A ghost is a PoseTape
//                (kit/replay) sent as serialiseTape text, 192 KB at most, only with a new personal best.
//   await prog.ghost('lap-harbour') -> PoseTape of the site's top ghost for this game, or null (offline, door off).
// Rules: ids are fixed forever (rename the name, never the id); at most 50 achievements and 20 boards; names are 32
// characters or fewer; a board entry's name is the console profile name, never typed text (kids); unlocking twice is a
// no-op; scores that are not finite numbers are refused; replays, photo mode and QA (?qa) never unlock or submit unless
// the test opts in with ?progress=1.

import {serialiseTape, parseTape} from '../replay/index.mjs';

const MAX_ACH = 50, MAX_BOARDS = 20, TOP = 10, OUTBOX = 200;

function store(key) {
  const rd = k => { try { const w = JSON.parse(localStorage.getItem(k) || 'null'); return w && w.v === 1 && w.data && typeof w.data === 'object' ? w.data : null; } catch (e) { return null; } };
  let data = rd(key) || rd(key + '-bak') || {};
  data = {ach: data.ach && typeof data.ach === 'object' ? data.ach : {}, boards: data.boards && typeof data.boards === 'object' ? data.boards : {}, outbox: Array.isArray(data.outbox) ? data.outbox : []};
  return {data, write() {
    try { const prev = localStorage.getItem(key); if (prev) { JSON.parse(prev); localStorage.setItem(key + '-bak', prev); } } catch (e) {}
    try { localStorage.setItem(key, JSON.stringify({v: 1, at: Date.now(), data})); return true; } catch (e) { return false; }
  }};
}

export function checkDefs(m = {}) {
  const why = [], A = m.achievements || [], B = m.boards || [];
  if (!Array.isArray(A) || !Array.isArray(B)) return ['achievements and boards must be lists'];
  if (A.length > MAX_ACH) why.push(`${A.length} achievements (max ${MAX_ACH})`);
  if (B.length > MAX_BOARDS) why.push(`${B.length} boards (max ${MAX_BOARDS})`);
  const ids = new Set();
  for (const a of [...A, ...B]) {
    if (!a || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(a.id || '')) why.push(`bad id ${JSON.stringify(a && a.id)}`);
    else if (ids.has(a.id)) why.push(`duplicate id ${a.id}`); else ids.add(a.id);
    if (!a || !a.name || String(a.name).length > 32) why.push(`${a && a.id}: name missing or over 32 characters`);
  }
  for (const a of A) if (a && a.goal != null && !(Number.isInteger(a.goal) && a.goal > 0)) why.push(`${a.id}: goal must be a whole number over 0`);
  for (const b of B) if (b && (!['time', 'points', 'distance'].includes(b.unit) || !['asc', 'desc'].includes(b.order))) why.push(`${b.id}: unit time|points|distance and order asc|desc`);
  return why;
}

export function createProgress({game, manifest = {}, player = null, onUnlock = null, G = globalThis} = {}) {
  const A = (manifest.achievements || []).slice(0, MAX_ACH), B = (manifest.boards || []).slice(0, MAX_BOARDS);
  const byA = Object.fromEntries(A.map(a => [a.id, a])), byB = Object.fromEntries(B.map(b => [b.id, b]));
  let q = null; try { q = new URLSearchParams(G.location?.search || ''); } catch (e) { q = new URLSearchParams(''); }
  const S = store('ultra-progress-' + (game || manifest.id || 'game') + (q.get('save') ? '-' + q.get('save') : ''));
  const ver = manifest.version || '';
  S.data.outbox.forEach((e, i) => { if (e && !e.n) e.n = 'o' + e.t + '-' + i; });   // (events kept from before ids)
  const P = {paused: q.has('qa') && q.get('progress') !== '1', outbox: S.data.outbox, boards: B.map(b => ({...b}))};
  let seq = 0;
  const out = (k, id, v, extra) => { const t = Date.now(); S.data.outbox.push({n: t.toString(36) + '-' + (seq++).toString(36) + '-' + Math.random().toString(36).slice(2, 6), t, k, id, v, game, ver, ...extra}); if (S.data.outbox.length > OUTBOX) S.data.outbox.splice(0, S.data.outbox.length - OUTBOX); soon(); };
  const done = a => { const r = S.data.ach[a.id]; return !!(r && r.at); };
  P.unlock = id => {
    const a = byA[id]; if (!a || P.paused || done(a)) return false;
    S.data.ach[id] = {...(S.data.ach[id] || {}), at: Date.now(), n: a.goal || 1}; out('ach', id, 1); S.write();
    try { onUnlock && onUnlock({...a}); } catch (e) {}
    return true;
  };
  P.step = (id, by = 1) => {
    const a = byA[id]; if (!a || P.paused || done(a) || !(by > 0)) return false;
    const r = S.data.ach[id] = S.data.ach[id] || {n: 0}; r.n = Math.min(a.goal || 1, (r.n || 0) + by);
    if (r.n >= (a.goal || 1)) return P.unlock(id);
    S.write(); return false;
  };
  P.submit = (id, v, {ghost = null, car = ''} = {}) => {
    const b = byB[id]; if (!b || P.paused || typeof v !== 'number' || !Number.isFinite(v)) return -1;
    const L = S.data.boards[id] = Array.isArray(S.data.boards[id]) ? S.data.boards[id] : [];
    const who = (player && player.profile) || 'PLAYER';
    L.push({v, who, at: Date.now(), ...(car ? {car} : {})}); L.sort((x, y) => b.order === 'asc' ? x.v - y.v : y.v - x.v); L.length = Math.min(L.length, TOP);
    const rank = L.findIndex(e => e.v === v && e.who === who);
    if (rank === 0) { let g = null; try { g = ghost ? (typeof ghost === 'string' ? ghost : serialiseTape(ghost)) : null; } catch (e) {}
      out('score', id, v, {order: b.order, ...(g ? {ghost: g} : {})}); }
    S.write(); return rank;
  };
  P.top = id => (S.data.boards[id] || []).slice();
  P.list = () => A.map(a => { const r = S.data.ach[a.id] || {}; const got = !!r.at;
    return {id: a.id, name: a.secret && !got ? '???' : a.name, desc: a.secret && !got ? 'Secret' : (a.desc || ''), got, at: r.at || 0, n: r.n || 0, goal: a.goal || 1}; });
  P.count = () => ({got: A.filter(done).length, of: A.length});
  P.flush = async () => {   // hand the outbox to the console when it offers a sender (later: the network)
    const send = G.ultraProgress && G.ultraProgress.send; if (typeof send !== 'function' || !S.data.outbox.length) return 0;
    const batch = S.data.outbox.slice();
    try { const r = await send(batch);   // the ids the site confirmed (true from an old sender: all of them)
      const ok = new Set(r === true ? batch.map(e => e.n) : Array.isArray(r) ? r : []); if (!ok.size) return 0;
      for (let i = S.data.outbox.length - 1; i >= 0; i--) if (ok.has(S.data.outbox[i].n)) S.data.outbox.splice(i, 1);
      S.write(); return batch.filter(e => ok.has(e.n)).length; } catch (e) {}
    return 0;
  };
  // sent by itself: a moment after each event and once at start, never awaited by the game
  let busy = false;
  function soon() { if (busy || typeof G.ultraProgress?.send !== 'function') return; busy = true;
    (G.setTimeout || setTimeout)(() => P.flush().finally(() => { busy = false; }), 0); }
  if (S.data.outbox.length) soon();
  P.ghost = async id => {   // the best ghost on the site for this game: board -> top player -> their ghost
    const U = G.ultraProgress; if (!byB[id] || !U || typeof U.board !== 'function' || typeof U.ghost !== 'function') return null;
    try { const top = ((await U.board(game, 'all', id, byB[id].order)) || []).find(r => r && r.ghost === true); if (!top) return null;
      const g = await U.ghost(game, top.player, id); return g ? parseTape(g) : null; } catch (e) { return null; }
  };
  return P;
}
