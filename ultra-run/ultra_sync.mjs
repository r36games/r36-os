// Checked-against: our notes sec. 5 (Sync and the queue: 5.1 the loop, 5.2 offline, 5.3 own games live,
// 5.4 while a game runs, 5.5 conflicts, 5.6 two consoles), ultra_store_client.mjs (site, status, inbox, remove, removing, install, busy,
// tick), ultra_mygames.mjs (pass, pull, setTile), ultra_update.mjs (network). 18 Dec 2026.
// THE SYNC ENGINE: one sync on the console, in place of the four pollers (the 10 minute tick, the one-minute store stamp, the
// two-minute inbox, the 15 minute My games pass). A sync runs when:
//   the live line says "sync" (a WebSocket to the relay, ULTRA_LIVE_URL, else wss://net.r36sgames.com/live; the long poll on the
//   site is the fallback), the console starts, Wi-Fi comes up, a paired computer connects, the 10 minute check-in, or a press
//   (/store/sync-now). Pokes while a sync runs make one more sync after it, never two at once.
// One sync (5.1):
//   1. status to the account                       2. this Device's queue: GET /api/account/queue.json?since=<cursor>
//      -> {cursor, notes: [{id, op: add|remove, game, version?, at}]}, applied to the wanted list (state/_queue.json) by time, the
//      last action wins (a press on the console counts as now), then acked: POST /api/account/queue/ack {ids}
//   3. the safety list: GET /api/account/safety.json -> {remove: [{game, why}]}: removed now, saves kept
//   4-5. each wanted game not installed or at another version: the Store's signed install (only missing files, every hash and the
//      signature, staged, one rename); a game on screen is staged for "Reload new version" (ultra_mygames pull), others wait for the menu
//   6. removes: the account's remove notes and the console's own Remove, done at this sync unless undone (Undo until the next sync)
//   then the older doors (inbox items, My games) and the store check-in, and status again.
import fs from 'node:fs';
import path from 'node:path';

const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const ID = /^[a-z0-9][a-z0-9._-]{0,80}$/i;

/** the wanted list: last action wins by time (5.5); a note already applied changes nothing */
export function applyNotes(q, notes) { q.games = q.games || {}; q.seen = q.seen || [];
  for (const n of [...notes].sort((a, b) => (+a.at || 0) - (+b.at || 0))) { const g = String((n && n.game) || ''); if (!ID.test(g) || q.seen.includes(n.id)) continue;
    const was = q.games[g]; if (!was || !(+was.at > +n.at)) q.games[g] = {op: n.op === 'remove' ? 'remove' : 'add', version: n.version || null, at: +n.at || Date.now(), note: n.id};
    q.seen.push(n.id); }
  q.seen = q.seen.slice(-500); return q; }

/** d: {L, site, status, installed, install, busy, running, remove, removing, setRemoving, removePending, inbox, mygames, tick, network, log, linkRun} */
export function makeSync(d) {
  const QF = path.join(d.L.state, '_queue.json'), log = d.log || (() => {});
  let running = false, again = false, last = null, timer = null;
  const read = () => rj(QF, {}) || {}, save = q => wj(QF, q);
  async function step(name, f) { try { return await f(); } catch (e) { log('sync:', name, e.message); return null; } }   // i18n-ok
  async function once(why) { const t0 = Date.now(), out = {why, installed: [], staged: [], waiting: [], removed: [], safety: []};
    await step('status', () => d.status && d.status());
    // 2. the queue
    const q = read(); const r = await step('queue', () => d.site('/api/account/queue.json?since=' + encodeURIComponent(q.cursor || ''), {timeout: 15000}));
    if (r && r.status === 200 && r.j) { applyNotes(q, Array.isArray(r.j.notes) ? r.j.notes : []); if (r.j.cursor != null) q.cursor = String(r.j.cursor); save(q);
      const ids = (r.j.notes || []).map(n => n && n.id).filter(Boolean); if (ids.length) await step('ack', () => d.site('/api/account/queue/ack', {method: 'POST', body: JSON.stringify({ids})})); }
    // 3. safety: removed now, saves kept
    const s = await step('safety', () => d.site('/api/account/safety.json'));
    if (s && s.status === 200 && s.j && Array.isArray(s.j.remove)) for (const x of s.j.remove) { const g = String((x && x.game) || ''); if (!ID.test(g) || !d.installed()[g]) continue;
      await step('safety remove', () => d.remove(g)); out.safety.push(g); log('sync: removed for safety', g, x.why || ''); }
    // 4-5. what to have
    const have = d.installed(), open = d.running ? await d.running() : '';
    for (const [g, w] of Object.entries(read().games || {})) {
      if (w.op === 'remove') { if (have[g] && !(d.removing()[g])) d.setRemoving(x => { x[g] = {at: Date.now(), by: 'account', note: w.note}; }); continue; }
      const cur = have[g] && (typeof have[g] === 'string' ? have[g] : have[g].version); if (cur && (!w.version || cur === w.version)) continue;
      if (open === g && d.mygames && d.mygames.pull) { await step('stage', () => d.mygames.pull({id: g, version: w.version})); out.staged.push(g); continue; }
      if (await d.busy()) { out.waiting.push(g); d.setTile && d.setTile(g, {phase: 'waiting'}); continue; }
      d.setTile && d.setTile(g, {phase: 'downloading', pct: 0});
      const x = await (async () => { try { return await d.install(g, 'sync'); } catch (e) { log('sync: install', g, e.message); return {ok: false, error: e.message}; } })();   // i18n-ok (the true reason reaches the tile)
      if (x && x.ok !== false) { out.installed.push(g); d.setTile && d.setTile(g, null); }
      else { const m = String((x && (x.error || x.why)) || ''); d.setTile && d.setTile(g, {phase: /space|ENOSPC/i.test(m) ? 'full' : 'error', error: m || 'Console went offline. Will finish when it is back'}); } }
    // 6. removes marked before this sync, not undone
    const before = Object.keys(d.removing ? d.removing() : {}); await step('removes', () => d.removePending && d.removePending(t0));
    out.removed = before.filter(g => !(d.removing()[g]));
    // the older doors, through this one loop
    await step('inbox', () => d.inbox && d.inbox(true)); await step('my games', () => d.mygames && d.mygames.pass(true));
    if (why === 'timer' || why === 'start') await step('check-in', () => d.tick && d.tick());
    await step('status', () => d.status && d.status());
    last = Object.assign(out, {at: Date.now(), ms: Date.now() - t0}); wj(path.join(d.L.state, '_sync.json'), last); return out; }
  /** a reason to sync: coalesced (one at a time, at most one more after) */
  async function poke(why = 'press') { if (running) { again = true; return {queued: true}; } running = true;
    try { let r = await once(why); while (again) { again = false; r = await once('again'); } return r; } finally { running = false; } }
  /** the triggers: start, the 10 minute timer, Wi-Fi up, a computer connecting, and the live line (live: a function given poke) */
  function start({every = 10 * 60e3, look = 5000, live = null} = {}) {
    let wifi = d.network ? d.network().ok : false, comp = false;
    const linkF = path.join(d.linkRun || '/run/r36-link', 'state.json');
    setTimeout(() => poke('start'), 3000).unref();
    timer = setInterval(() => poke('timer'), every); timer.unref();
    const w = setInterval(() => { const n = d.network ? d.network().ok : false; if (n && !wifi) poke('wifi'); wifi = n;
      const c = !!(rj(linkF, {}) || {}).trusted; if (c && !comp) poke('computer'); comp = c; }, look); w.unref();
    const lv = live ? live(why => poke(why || 'live')) : null;
    return {poke, stop: () => { clearInterval(timer); clearInterval(w); lv && lv.stop && lv.stop(); }}; }
  return {poke, once, start, last: () => last, queue: read}; }

/** the live line: a WebSocket to the relay (the one BLACKLINE uses), "sync" or {t: "sync"} pokes; reconnects; the long poll is the fallback */
export function liveLine({url, token, device, onPoke, fallback = null, log = () => {}, WS = globalThis.WebSocket}) {
  let stop = false, ws = null, fails = 0, fb = null;
  const open = () => { if (stop) return; if (!WS || !url || !token) { if (fallback && !fb) fb = fallback(); return; }
    try { ws = new WS(url + (url.includes('?') ? '&' : '?') + 'device=' + encodeURIComponent(device || '') + '&t=' + encodeURIComponent(token)); } catch { return later(); }
    ws.onopen = () => { fails = 0; if (fb) { fb.stop && fb.stop(); fb = null; } log('live line: open'); };
    ws.onmessage = e => { let m = String(e.data || ''); try { const j = JSON.parse(m); m = j && j.t; } catch {} if (m === 'sync') onPoke('live'); };
    ws.onclose = () => { ws = null; later(); }; ws.onerror = () => {}; };
  const later = () => { if (stop) return; fails++; if (fails >= 3 && fallback && !fb) fb = fallback(); const t = setTimeout(open, Math.min(300e3, 1000 * 2 ** Math.min(fails - 1, 8))); t.unref?.(); };
  open();
  return {stop: () => { stop = true; try { ws && ws.close(); } catch {} fb && fb.stop && fb.stop(); }}; }
