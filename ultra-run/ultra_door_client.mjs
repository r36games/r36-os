// Checked-against: ultra_account.mjs (progressApi, cloudApi, forGame: the same names and answers, with the key in this program), ultra_game_door.mjs (the other end). 24 Dec 2026.
// THE GAME'S SIDE OF THE DOOR (step 3 of the fence): in a fenced game's program the account is not here, so what needs it is asked of the store service. Only when the launcher says so: ULTRA_GAME_DOOR, the socket's path.
// The game never waits on it and never fails for it: with the service away a call says so within a few seconds ({away}), what may be asked again is.
import {setTimeout, clearTimeout} from './ultra_realtime.mjs';
import net from 'node:net';
const AGAIN = 250;
/** makeDoor(path) -> {ask(op, ...a), close()}. ask answers or throws an Error whose message is why: child, slow, big, unknown, offline, away */
export function makeDoor(at, {wait = 4000, most = 9000} = {}) { let c = null, up = false, n = 0, buf = '', timer = null, over = false; const open = new Map(), queue = [];
  const fail = (q, why) => { clearTimeout(q.t); open.delete(q.n); q.no(new Error(why)); };
  // (the service was started again: what was asked and not answered is not known to have been done, so it is not asked again by itself)
  function dial() { if (c || over) return; c = net.connect(at); c.setEncoding('utf8'); c.unref();
    c.on('connect', () => { up = true; for (const q of queue.splice(0)) send(q); });
    c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { let m = null; try { m = JSON.parse(buf.slice(0, i)); } catch {} buf = buf.slice(i + 1); const q = m && open.get(m.n); if (!q) continue; if ('ok' in m) { clearTimeout(q.t); open.delete(q.n); q.yes(m.ok); } else fail(q, String(m.no)); } });
    c.on('error', () => {}); c.on('close', () => { c = null; up = false; buf = ''; for (const q of [...open.values()]) if (q.sent) fail(q, 'away'); if (queue.length && !timer) timer = setTimeout(() => { timer = null; dial(); }, AGAIN).unref(); }); }
  function send(q) { if (!open.has(q.n)) return; q.sent = true; clearTimeout(q.t); q.t = setTimeout(() => fail(q, 'away'), most); q.t.unref(); c.write(JSON.stringify({n: q.n, op: q.op, a: q.a}) + '\n'); }
  return {ask(op, ...a) { return new Promise((yes, no) => { const q = {n: ++n, op, a, yes, no, sent: false}; open.set(q.n, q); if (up) return send(q); q.t = setTimeout(() => { const i = queue.indexOf(q); if (i >= 0) queue.splice(i, 1); fail(q, 'away'); }, wait); q.t.unref(); queue.push(q); dial(); }); },
    close() { over = true; clearTimeout(timer); if (c) c.destroy(); }}; }
export const BASE = 'http://account.r36';   // (not a real place: what the game's shell asks of it goes through the door)
/** what the runtime puts in the page of a fenced game, by the names ultra_account.mjs gives them */
export function doorApis(door) { const quiet = (op, or) => async (...a) => { try { return await door.ask(op, ...a); } catch { return or; } }; let ver; door.ask('cloud.version').then(v => { if (ver === undefined && Number.isFinite(v)) ver = v; }).catch(() => {});   // (undefined until the service has said it: the shell takes 0 for a console that was never in step, 28 Dec 2026)
  const local = e => ({local: e && e.message === 'child' ? 'child' : 'offline'}), soon = op => (...a) => { door.ask(op, ...a).catch(() => {}); return {queued: true}; };
  return {
    /** a note to the service, no answer waited for (written at once, so one said as the program ends still goes) */
    tell: (op, ...a) => { door.ask(op, ...a).catch(() => {}); },
    music: quiet('music', null),
    progress: {send: quiet('progress.send', []), board: quiet('progress.board', null), ghost: quiet('progress.ghost', null)},
    cloud: {async load(g) { const r = await quiet('cloud.load', null)(g); if (r && Number.isFinite(r.version)) ver = r.version; return r; },
      save(g, d) { if (typeof d !== 'string') return {local: 'data must be a string'}; if (Buffer.byteLength(d, 'utf8') > 64 * 1024) return {local: 'over 64 KB'}; return {queued: true, told: door.ask('cloud.save', g, d).catch(local)}; }, stat: soon('cloud.stat'), playing: soon('cloud.playing'), flush: quiet('cloud.flush', 0), pending: () => 0, version: () => ver,
      friends: quiet('cloud.friends', null), rooms: quiet('cloud.rooms', null), clearRoom: quiet('cloud.clearRoom', false), async invite(...a) { try { return await door.ask('cloud.invite', ...a); } catch (e) { return local(e); } }, ask: async () => ({local: 'not here'})},
    /** window.ULTRA_ACCOUNT: the shape a game's shell reads, with a word in place of the key */
    account: async () => { try { const w = await door.ask('who'); return w.signedIn ? {base: BASE, token: 'door', relay: w.relay || null, profile: w.profile || ''} : null; } catch { return null; } },
    /** the shell's own fetch to that base, as an ordinary answer */
    async fetch(url, init = {}) { const u = new URL(String(url)); let body = null; if (init.body != null) try { body = JSON.parse(String(init.body)); } catch { body = null; }
      const answer = (status, o) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json'}});
      try { const r = await door.ask('player', String(init.method || 'GET').toUpperCase(), u.pathname + u.search, body); return answer(r.status >= 200 && r.status < 600 ? r.status : 502, r.body); }
      catch (e) { if (e.message === 'child' || e.message === 'unknown') return answer(403, {error: e.message}); if (e.message === 'slow') return answer(429, {error: 'slow'}); throw new TypeError('fetch failed'); } },
  }; }
/** the console's own knobs, turned by the launcher (pack/orders.mjs): makeOrders(path) -> give(name, number), true when it was done. Of a slider's quick steps only the newest waits */
export function makeOrders(at, {most = 3000} = {}) { let c = null; const wait = [], next = new Map(); let busy = false;
  const line = () => { if (c) return c; c = net.connect(at); c.setEncoding('utf8'); c.unref(); let buf = ''; c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const w = buf.slice(0, i); buf = buf.slice(i + 1); const f = wait.shift(); if (f) f(w === 'ok'); } }); c.on('error', () => {}); const mine = c; c.on('close', () => { if (c === mine) c = null; for (const f of wait.splice(0)) f(false); }); return c; };
  const one = (name, n) => new Promise(r => { let t = null; const f = ok => { clearTimeout(t); r(ok); }; wait.push(f); if (name !== 'sleep') { t = setTimeout(() => { if (c) c.destroy(); r(false); }, most); t.unref(); } line().write(name + ' ' + n + '\n'); });   // (sleep answers when the console wakes)
  async function run() { if (busy) return; busy = true; try { while (next.size) { const [name, o] = next.entries().next().value; next.delete(name); const ok = await one(name, o.n); for (const f of o.done) f(ok); } } finally { busy = false; } }
  return (name, n) => new Promise(r => { const o = next.get(name) || {done: []}; o.n = Math.round(n); o.done.push(r); next.set(name, o); run(); }); }
