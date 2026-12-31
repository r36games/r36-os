// Checked-against: our notes sec. 5 (Sync and the queue: 5.1 the loop, 5.2 offline, 5.3 own games live,
// 5.4 while a game runs, 5.5 conflicts, 5.6 two consoles), ultra_store_client.mjs (site, status, inbox, remove, removing, install, busy,
// tick), ultra_mygames.mjs (pass, pull, setTile), ultra_update.mjs (network). 18 Dec 2026.
// THE SYNC ENGINE: one sync on the console, in place of the four pollers (the 10 minute tick, the one-minute store stamp, the
// two-minute inbox, the 15 minute My games pass).
// THE NETWORK ONLY AT MOMENTS. There is no clock for it anywhere: start() below is the one place that says "now", and
// the look, the account, My games, the library, the status and the live line all listen to it. The moments: the console starts, Wi-Fi connects, the main menu is entered or returned to (a game is left, the screen is lit again), a computer
// connects, a press. A look at most once in 5 minutes, so hopping in and out costs nothing; a moment that falls inside them is served when they are over, if somebody is still at the menu. Nothing with the screen off and nothing in a game. Nobody answers: the next moment tries again, not a timer. An update is found when the
// console is used, and goes on that night if nobody pressed. What a person asked for is loaded to its end.
// THE ONE CLOCK: asleep, the screen off, AND on the charger or a computer's cable AND on Wi-Fi that costs nothing: a look every 15 minutes, as often as a console in use (it was 30 minutes and then every 6 hours; 29 Dec 2026), and one at once when somebody takes it up again. What it finds is
// loaded, installed and started by itself, so the console is ready when it is picked up. The charger is pulled: no more looks; what was begun is finished and a system that is ready is started while the battery has enough for it (29 Dec 2026). Asleep on battery no look, with a game left open nothing, ever. ultra_moments.test.mjs counts the requests of an hour with the screen off and of an hour in a game: none
//   the live line says "sync" (a WebSocket to the relay, ULTRA_LIVE_URL, else wss://net.r36sgames.com/live; the long poll on the site is the fallback): held only while somebody is at the menu with the screen on.
//   Pokes while a sync runs make one more sync after it, never two at once.
// One sync (5.1):
//   1. status to the account                       2. this Device's queue: GET /api/account/queue.json?since=<cursor>
//      -> {cursor, notes: [{id, op: add|remove, game, version?, at}]}, applied to the wanted list (state/_queue.json) by time, the
//      last action wins (a press on the console counts as now), then acked: POST /api/account/queue/ack {ids}
//      A NOTE IS DONE ONCE: when the game is here, or marked to go, its note leaves the list (26 Dec 2026: it stayed, so a game taken off came back at every sync, and one added again went again)
//   3. the safety list: GET /api/account/safety.json -> {remove: [{game, why}]}: removed now, saves kept
//   4-5. each wanted game not installed or at another version: the Store's signed install (only missing files, every hash and the
//      signature, staged, one rename); a game on screen is staged for "Reload new version" (ultra_mygames pull), others wait for the menu
//   6. removes: the account's remove notes and the console's own Remove, done at this sync unless undone (Undo until the next sync)
//   then the older doors (inbox items, My games) and the store check-in, and status again.
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import fs from 'node:fs'; import {notYet} from './ultra_mygames.mjs';
import path from 'node:path';

const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const LOOKS = new Set(['start', 'wifi', 'menu', 'goes on', 'asleep']);
const ID = /^[a-z0-9][a-z0-9._-]{0,80}$/i;

/** the wanted list: last action wins by time (5.5); a note already applied changes nothing */
export function applyNotes(q, notes) { q.games = q.games || {}; q.seen = q.seen || [];
  for (const n of [...notes].sort((a, b) => (+a.at || 0) - (+b.at || 0))) { const g = String((n && n.game) || ''); if (!ID.test(g) || q.seen.includes(n.id)) continue;
    const was = q.games[g]; if (!was || !(+was.at > +n.at)) q.games[g] = {op: n.op === 'remove' ? 'remove' : 'add', version: n.version || null, at: +n.at || Date.now(), note: n.id};
    q.seen.push(n.id); }
  q.seen = q.seen.slice(-500); return q; }

/** d: {L, site, status, installed, install, busy, running, remove, removing, setRemoving, removePending, inbox, mygames, tick, network, playing, dark, rest, asleep, night, over, log, linkRun} */
export function makeSync(d) {
  const QF = path.join(d.L.state, '_queue.json'), log = d.log || (() => {});
  let running = false, again = false, last = null;
  const read = () => rj(QF, {}) || {}, save = q => wj(QF, q);
  /** the account's word about a game is done, or a newer one was said since: it leaves the list. at: only a word from before that */
  const forget = (g, at = Infinity) => { const q = read(), w = (q.games || {})[g]; if (!w || w.at > at) return; delete q.games[g]; save(q); };
  async function step(name, f) { try { return await f(); } catch (e) { log('sync:', name, e.message); return null; } }   // i18n-ok
  /** the games the notes ask for, one after another. One the website has not got ready does not hold up those behind it: it is asked again, by itself, when its wait is over (ultra_own_road.mjs), at the menu, for a day at most */
  let nextT = null; async function wanted(out) { const soon = [], have = d.installed(), open = d.running ? await d.running() : '';
    for (const [g, w] of Object.entries(read().games || {})) {
      const is = have[g], cur = is && (typeof is === 'string' ? is : is.version), mark = d.removing ? d.removing()[g] : null;
      if (w.op === 'remove') { if (is && !(Date.parse(is.at || '') > w.at) && !mark) d.setRemoving(x => { x[g] = {at: Date.now(), by: 'account', note: w.note, said: w.at}; }); forget(g); continue; }   // (put on here since: that is the newer word)
      if (mark && (mark.said || mark.at) < w.at) d.setRemoving(x => { delete x[g]; });   // (added again before it went)
      if (cur && (!w.version || cur === w.version) || d.off && d.off(g, w.at)) { forget(g); d.setTile && d.setTile(g, null); continue; }   // (here; or taken off on this console since)
      if (open === g && d.mygames && d.mygames.pull) { await step('stage', () => d.mygames.pull({id: g, version: w.version})); out.staged.push(g); continue; }
      if (await d.busy()) { out.waiting.push(g); d.setTile && d.setTile(g, {phase: 'waiting'}); continue; }
      d.setTile && d.setTile(g, {phase: 'downloading', pct: 0});
      const x = await (async () => { try { return await d.install(g, 'sync'); } catch (e) { log('sync: install', g, e.message); return {ok: false, error: e.message, later: !!e.later}; } })();   // i18n-ok (the true reason reaches the tile)
      if (x && x.ok !== false) { out.installed.push(g); forget(g, w.at); d.setTile && d.setTile(g, null); }
      else { const m = String((x && (x.error || x.why)) || ''); if (notYet(m)) out.waiting.push(g); if (x && x.later && Date.now() - w.at < 24 * 3600e3) soon.push(g); d.setTile && d.setTile(g, notYet(m) ? {phase: 'queued', soon: true, error: null} : {phase: /space|ENOSPC/i.test(m) ? 'full' : 'error', error: m || 'Console went offline. Will finish when it is back'}); } }
    clearTimeout(nextT); const ms = d.wait && soon.length ? Math.min(...soon.map(g => d.wait(g) || 60e3)) : Infinity;   /* (no wait: another game was loading just then) */
    if (ms < Infinity) { nextT = setTimeout(() => { if (running || d.still && d.still()) return; running = true; wanted({installed: [], staged: [], waiting: []}).then(() => d.mygames && d.mygames.pass(true)).catch(e => log('sync:', e.message)).finally(() => { running = false; if (again) { again = false; poke('again').catch(() => {}); } }); }, ms + 1000); nextT.unref?.(); } }   // i18n-ok
  async function once(why) { const t0 = Date.now(), out = {why, installed: [], staged: [], waiting: [], removed: [], safety: []};
    await step('sign-in', () => d.signin && d.signin());   // (one the website refused: does it take it again?)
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
    if (d.mygames && d.mygames.takenBack && Object.entries(read().games || {}).some(([g, w]) => w.op !== 'remove' && !d.installed()[g])) await step('taken back', () => d.mygames.takenBack());
    await wanted(out);
    // 6. removes marked before this sync, not undone
    const before = Object.keys(d.removing ? d.removing() : {}); await step('removes', () => d.removePending && d.removePending(t0));
    out.removed = before.filter(g => !(d.removing()[g]));
    // the older doors, through this one loop
    await step('inbox', () => d.inbox && d.inbox(true)); await step('my games', () => d.mygames && d.mygames.pass(true)); await step('saves', () => d.saves && d.saves());
    const late = newer; newer = false; if (LOOKS.has(why) || late) out.looked = await step('look', () => d.tick && d.tick(why));   // (false: nobody answered)
    await step('status', () => d.status && d.status());
    last = Object.assign(out, {at: Date.now(), ms: Date.now() - t0}); wj(path.join(d.L.state, '_sync.json'), last); return out; }
  /** a reason to sync: coalesced (one at a time, at most one more after) */
  let newer = false; const word = async () => { try { if (await d.mygames.look()) newer = true; } catch {} };   /* (a word on the live line: the list first, it is small and the menu shows it, also while a game is loading) */
  async function poke(why = 'press') { if (why === 'system') return {looked: !(d.playing && d.playing()) && await d.system()};   /* (a game that began since the word came: not now, the line says it again at the menu) */   /* (a new system went up: only that is asked, nothing of the games or the account waits before it) */
    if (why === 'live' && d.mygames && d.mygames.look) await word(); if (running) { again = true; return {queued: true}; } running = true;
    try { let r = await once(why); while (again) { again = false; r = await once('again'); } return r; } finally { running = false; } }
  /** the moments, one loop that asks only this console itself (is there Wi-Fi, a game, a lit screen): see the head. live: a function given poke; its line is open only at the menu with the screen on. moment(why): for whoever else waits for one (library_sync.mjs reads state/_moment.json) */
  function start({floor = 5 * 60e3, asleep1 = 15 * 60e3, asleep = 15 * 60e3, awake = 60e3, first = 3000, look = 5000, live = null, now = () => performance.now()} = {}) {
    const up = () => { const n = d.network ? d.network() : {}; return !!(n.up ?? n.ok); }, dark = () => !!(d.dark && d.dark()), linkF = path.join(d.linkRun || '/run/r36-link', 'state.json');
    let wifi = false, cable = false, comp = false, game = !!(d.playing && d.playing()), off = dark(), at = null, want = 'start', on = false, lv = null, who = null, n0 = 0, sleptDue = now() + asleep1;   // at: the last look that was answered; by the time since power-on, for the clock jumps when Wi-Fi sets it
    async function go(w) { on = true; try { wj(path.join(d.L.state, '_moment.json'), {n: ++n0, why: w, at: Date.now()}); const t = now(), r = await poke(w); if (!r || r.queued || r.looked !== false) at = t; } finally { on = false; } }
    async function step1() { const n = up(), g = !!(d.playing && d.playing()), k = dark(), c = !!(rj(linkF, {}) || {}).trusted, here = n && !g && !k, rest = k && !g && !!d.rest && !!d.rest(), may = rest || k && !g && !!d.enough && !!d.enough();   // (rest: asleep on the charger, on Wi-Fi that costs nothing. may: asleep with enough in the battery)
      if (k && !off) sleptDue = now() + asleep1; if (!k && off && d.mygames && d.mygames.woke) d.mygames.woke();   // (a change of the account's list that got no answer may go once more)
      const y = !!(d.carried && d.carried()); if (y && !cable) { at = null; want = 'wifi'; } cable = y;   // (a computer carries the internet from now on: a console that has none of its own has something to ask at last, and at once)
      if (n && !wifi && want !== 'start') want = 'wifi'; if (!g && game || !k && off) want = 'menu'; if (!k && off && !g && at !== null && now() - at >= awake) at = null;   /* (somebody takes it up again: it looks at once, the five minutes are for one that is in use) */ wifi = n; game = g; off = k;
      const w1 = d.who ? d.who() || '' : 'x'; if (w1 !== who) { if (lv) { lv.stop && lv.stop(); lv = null; } if (who !== null && w1 && here) poke('signed in').catch(() => {}); who = w1; }   // (signed in, out, or as somebody else: its own line at once. It was made once, before anybody had signed in, and stayed deaf until the next start. 27 Dec 2026)
      if (live && here && (w1 || d.system) && !lv) lv = live(w2 => poke(w2 || 'live')); else if (lv && !here) { lv.stop && lv.stop(); lv = null; }
      if (c && !comp && here) poke('computer'); comp = c;
     
      if (may && !on && d.asleep && await d.asleep()) return;   // (a new system is ready: into it, nobody is using the console)
      if (!on && !g && (!k || may) && d.over && await d.over()) return void await go('goes on');   // (what an update waited for is over: it finishes what it began)
      if (rest && !on && now() >= sleptDue) { sleptDue = now() + asleep; return void await go('asleep'); }
      // (a moment inside the 5 minutes is kept and served when they are over, still at the menu. It was thrown away: on 25 Dec one of ours stood 16 minutes in the menu, and could have stood 34, before it was offered the version that was out)
      if (!want || !here || on || at !== null && now() - at < floor) return; const w = want; want = ''; await go(w); }
    const f = setTimeout(() => step1().catch(e => log('sync:', e.message)), first + 5), w = setInterval(() => step1().catch(e => log('sync:', e.message)), look); f.unref(); w.unref();   // i18n-ok
    return {poke, kick: () => step1().catch(e => log('sync:', e.message)), stop: () => { clearTimeout(f); clearInterval(w); lv && lv.stop && lv.stop(); lv = null; }}; }
  return {poke, once, start, forget, last: () => last, queue: read}; }

/** the live line: a WebSocket to the relay (the one BLACKLINE uses), "sync" or {t: "sync"} pokes; reconnects; a look now and then is the fallback.
 *  IT IS OPEN ONCE THE RELAY HAS SAID SOMETHING (28 Dec 2026). The relay takes every line first, asks the website whose key it is, and only then says hello or hangs up. Counted from the opening, a key the website did not answer for
 *  was tried again every second, and each try was a request to the website: up to 3,600 an hour from one console. Now each try that fails waits twice as long, 15 minutes at most */
// (28 Dec 2026) A NEW SYSTEM: {t: "system", line, new} is what is out for consoles of this kind (os), said when the line opens and again when it changes. mind.line keeps what this console has already looked for, over a line that closes and opens;
// the look comes at a moment of its own within `spread` ms, so that all consoles do not ask at once. Not signed in: the line says the kind of console and nothing else, and carries only this word
export function liveLine({url, token, device, os = '', mind = {}, spread = 2000, silent = 300e3, onPoke, fallback = null, log = () => {}, WS = globalThis.WebSocket}) {
  let stop = false, ws = null, fails = 0, fb = null, down = 0, ear = null; if (!token) fallback = null;
  const heard = w => { clearTimeout(ear); ear = setTimeout(() => { if (ws === w) try { w.close(); } catch {} }, silent); ear.unref?.(); };   // (the relay says something every two minutes; nothing at all: the line is dead and nobody told us)
  const system = j => { const line = String(j.line || ''); if (!j.new && mind.line == null) { mind.line = line; return; } if (mind.line === line) return;
    const t = setTimeout(async () => { if (stop || mind.line === line) return; const r = await onPoke('system'); if (!r || r.looked !== false) mind.line = line; }, Math.random() * spread); t.unref?.(); };
  const open = () => { if (stop) return; if (!WS || !url || !(token || os)) { if (fallback && !fb) fb = fallback(); return; }
    try { ws = new WS(url + (url.includes('?') ? '&' : '?') + [...(token ? ['device=' + encodeURIComponent(device || ''), 't=' + encodeURIComponent(token)] : []), ...(os ? ['os=' + encodeURIComponent(os)] : [])].join('&')); } catch { return later(); }
    let well = false;
    const w0 = ws; ws.onmessage = e => { heard(w0); let m = String(e.data || ''), j = null; try { j = JSON.parse(m); m = j && j.t; } catch {} if (m === 'error') return; if (!well) { well = true; fails = 0; if (fb) { fb.stop && fb.stop(); fb = null; } log('live line: open'); const away = down && performance.now() - down > 60e3; down = 0; if (away && m !== 'sync') onPoke('live'); }   /* (what was said while it was away) */ if (m === 'sync') onPoke('live'); if (m === 'system' && os) system(j); };
    ws.onclose = () => { clearTimeout(ear); ws = null; if (well || !down) down = performance.now(); later(); }; ws.onerror = () => {}; };
  const later = () => { if (stop) return; fails++; if (fails >= 3 && fallback && !fb) fb = fallback(); const t = setTimeout(open, Math.min(900e3, 1000 * 2 ** Math.min(fails - 1, 10))); t.unref?.(); };
  open();
  return {stop: () => { stop = true; clearTimeout(ear); try { ws && ws.close(); } catch {} fb && fb.stop && fb.stop(); }}; }
