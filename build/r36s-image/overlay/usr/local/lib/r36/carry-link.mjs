// THE COMPUTER CARRIES THE INTERNET for a console that has none (28 Dec 2026: an R36S has no Wi-Fi, only its cable). Checked-against: link.mjs (check, send, the paths) and the runtime's ultra_carry.mjs, which uses the door made here.
// The computer cannot be called from here (its firewall says no), so it calls: it asks what is wanted, opens that itself and comes back with a second call that turns into the line. Only a paired computer, only while this console has no
// way out of its own, and only our own website's addresses. What goes through is locked between the console's own programs and the website (TLS): this file, the cable and the computer see a name and bytes, never a key, and write none down.
//   GET /v1/carry            signed, held up to 20 s -> {open: [{id, host, port}]}; 409 {error: "own internet"}
//   GET /v1/carry/<id>       signed, "Upgrade: r36-carry": 101, and from there on the bytes of that line, both ways
//   GET /v1/carry/<id>?no=1  signed: the computer could not open it
//   RUN/carry.json {port}    while a computer carries: the door for this console's own programs, on 127.0.0.1 only
// IT ENDS WITH THE COMPUTER, in under two seconds (29 Dec 2026: the door stood open 35 s after the app had gone, and lines through it stayed open for good). A computer carries while one of its calls is held here, and for NEXT ms after one was answered, for
// it comes back at once. The app that goes closes its call; a cable that is pulled closes nothing, so the cable is looked at too. With the door every line through it is closed, and every program that waits for one hears no
import http from 'node:http'; import crypto from 'node:crypto'; import path from 'node:path';
import {readFileSync, writeFileSync, renameSync, unlinkSync} from 'node:fs';
const OURS = /^(?:(?:[a-z0-9-]+\.)*r36sgames\.com|[a-z0-9]+\.public\.blob\.vercel-storage\.com):443$/;
export function makeCarry({E, RUN, log, check, send, EMPTY, cable = () => true, via = () => 'cable'}) {
  const F = path.join(RUN, 'carry.json'), HOLD = +(E.R36_CARRY_HOLD_MS || 20e3), NEXT = 1600, waiting = new Map(), holders = new Map() /* (a held call -> the way it came) */, lines = new Set(); let heard = 0 /* (when the last call was answered) */, heardBy = '', door = null, up = false, sig = '';
  /** has this console a way out of its own (Wi-Fi, or another console on the cable)? */
  const own = () => { try { return readFileSync(E.R36_ROUTES || '/proc/net/route', 'utf8').split('\n').slice(1).some(l => { const f = l.trim().split(/\s+/); return f[1] === '00000000' && f[7] === '00000000' && (parseInt(f[3], 16) & 1); }); } catch { return false; } };
  const on = way => way !== 'cable' || cable(), there = () => ([...holders.values()].some(on) || Date.now() - heard < NEXT && on(heardBy)) && !own();
  const flag = () => { const on = there() && door && door.listening, s = on ? String(door.address().port) : ''; if (!on) for (const l of [...lines]) l(); if (s === sig) return; sig = s; up = !!on;
    try { if (on) { writeFileSync(F + '.new', JSON.stringify({port: +s})); renameSync(F + '.new', F); } else unlinkSync(F); } catch {} log(on ? 'a computer carries the internet' : 'no computer carries the internet now'); if (!on) for (const w of [...waiting.values()]) w.no(503); };
  try { unlinkSync(F); } catch {}
  const list = () => { const l = [...waiting.values()].filter(w => !w.told); for (const w of l) w.told = true; return {open: l.map(({id, host, port}) => ({id, host, port}))}; };
  const wake = () => { const h = [...holders.keys()][0]; if (h) h(); };
  function makeDoor() { door = http.createServer((q, r) => { r.writeHead(404); r.end(); });
    door.on('connect', (q, sock, head) => { sock.on('error', () => {}); const say = c => { try { sock.end('HTTP/1.1 ' + c + ' no\r\n\r\n'); } catch {} };
      if (!OURS.test(q.url)) return say(403); if (!up || waiting.size > 40) return say(503); const [host, port] = q.url.split(':'), id = crypto.randomBytes(16).toString('hex');
      const end = () => { clearTimeout(t); waiting.delete(id); }, t = setTimeout(() => w.no(504), 20e3), w = {id, host, port: +port, told: false, no: c => { end(); say(c); }, take: () => { end(); sock.write('HTTP/1.1 200 ok\r\n\r\n'); return {sock, head}; }};
      sock.on('close', end); waiting.set(id, w); wake(); });
    door.on('error', e => log('the door:', e.message)); door.listen(0, '127.0.0.1', flag); door.unref(); }
  setInterval(flag, 250).unref();   /* (NEXT and this: 1.85 s at the most) */
  return {own, up: () => up && there(),
    async handle(req, res, u) { req.resume(); const why = check(req, EMPTY); if (why) return send(res, 401, {error: why}); if (own()) return send(res, 409, {error: 'own internet'});
      const id = u.pathname.slice('/v1/carry/'.length); if (id) { const w = waiting.get(id); if (u.searchParams.get('no') !== '1' || !w) return send(res, 404, {error: 'not wanted'}); w.no(502); return send(res, 200, {ok: true}); }
      const way = via(req), answered = () => { heard = Date.now(); heardBy = way; }; answered(); if (!door) makeDoor(); else flag(); const now = list(); if (now.open.length) return send(res, 200, now);
      await new Promise(ok => { const done = () => { clearTimeout(t); holders.delete(done); req.socket.off('close', done); /* (the app keeps one line for all its calls: one more ear on it every 20 s, for as long as the cable is in) */ ok(); }, t = setTimeout(done, HOLD); holders.set(done, way); req.socket.once('close', done); });
      if (req.socket.destroyed) { if (!holders.size) heard = 0; return flag(); }   /* (the app is gone, not answered) */ answered(); if (!res.writableEnded) return send(res, 200, list()); },
    upgrade(req, sock, head) { sock.on('error', () => {}); const no = (c, e) => sock.end('HTTP/1.1 ' + c + ' no\r\nConnection: close\r\nContent-Length: ' + e.length + '\r\n\r\n' + e);
      const why = check(req, EMPTY); if (why) return no(401, JSON.stringify({error: why})); const w = waiting.get(String(req.url).slice('/v1/carry/'.length)); if (!w || !String(req.url).startsWith('/v1/carry/')) return no(404, JSON.stringify({error: 'not wanted'}));
      const c = w.take(); sock.write('HTTP/1.1 101 r36-carry\r\nConnection: Upgrade\r\nUpgrade: r36-carry\r\n\r\n'); sock.setTimeout(0); if (c.head.length) sock.write(c.head); if (head.length) c.sock.write(head);
      const end = () => { lines.delete(end); c.sock.destroy(); sock.destroy(); }; lines.add(end); c.sock.pipe(sock); sock.pipe(c.sock); c.sock.on('close', end); sock.on('close', end); if (!there()) flag(); } }; }
