// THE APP LINK ON WI-FI: the R36 Games app on a computer on the same home network finds this console with no address typed.
// Plain mDNS/DNS-SD (RFC 6762/6763), no packages, no avahi: the same encoding as the runtime's ultra_mdns.mjs (12 Dec 2026), with
// this console's own service. Checked-against: link.mjs (the only user: it passes the console name, model, id and the addresses it
// listens on) and the desktop app (r36games/r36-games-desktop 1.0.6: browses _r36games._tcp.local, merges by TXT id). 17 Dec 2026.
//   advertise({name, model, id, port, addrs}) -> {announce(), stop()}     (name, model, port, addrs are functions: read when asked)
// A query for the service (PTR), the instance (SRV/TXT) or the host (A) gets the whole answer: multicast, or straight back to the
// asker when it asked from another port than 5353 (a one-shot "legacy" query, RFC 6762 6.7, which is also how the test asks).
import dgram from 'node:dgram'; import {readFileSync, readdirSync} from 'node:fs'; import {networkInterfaces} from './link-netcards.mjs'; import {execFile} from 'node:child_process';

export const SERVICE = '_r36games._tcp.local';
const GROUP = '224.0.0.251';

export function encName(n) { const out = []; for (const p of n.split('.').filter(Boolean)) { const b = Buffer.from(p, 'utf8').subarray(0, 63); out.push(Buffer.from([b.length]), b); } out.push(Buffer.from([0])); return Buffer.concat(out); }
export function readName(buf, o) { const labels = []; let jumped = false, end = o, guard = 0;
  while (guard++ < 64) { const len = buf[o]; if (len === undefined) throw new RangeError('short');
    if ((len & 0xc0) === 0xc0) { if (!jumped) end = o + 2; o = ((len & 0x3f) << 8) | buf[o + 1]; jumped = true; continue; }
    if (len === 0) { if (!jumped) end = o + 1; break; } labels.push(buf.subarray(o + 1, o + 1 + len).toString('utf8')); o += 1 + len; }
  return [labels.join('.'), end]; }
const rr = (name, type, data, ttl = 120, flush = true) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(flush ? 0x8001 : 1, 2); h.writeUInt32BE(ttl, 4); h.writeUInt16BE(data.length, 8); return Buffer.concat([encName(name), h, data]); };
const txt = o => Buffer.concat(Object.entries(o).map(([k, v]) => { const b = Buffer.from(k + '=' + v, 'utf8').subarray(0, 255); return Buffer.concat([Buffer.from([b.length]), b]); }));

export function parse(buf) {
  const flags = buf.readUInt16BE(2), qd = buf.readUInt16BE(4), an = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10); let o = 12; const qs = [], rs = [];
  for (let i = 0; i < qd; i++) { const [n, e] = readName(buf, o); qs.push({name: n, type: buf.readUInt16BE(e)}); o = e + 4; }
  for (let i = 0; i < an; i++) { const [n, e] = readName(buf, o); const type = buf.readUInt16BE(e), len = buf.readUInt16BE(e + 8), d = e + 10; let data = null;
    if (type === 12) data = readName(buf, d)[0]; else if (type === 33) data = {port: buf.readUInt16BE(d + 4), target: readName(buf, d + 6)[0]};
    else if (type === 16) { data = {}; let p = d; while (p < d + len) { const l = buf[p], s = buf.subarray(p + 1, p + 1 + l).toString('utf8'), q = s.indexOf('='); if (q > 0) data[s.slice(0, q)] = s.slice(q + 1); p += 1 + l; } }
    else if (type === 1) data = [...buf.subarray(d, d + 4)].join('.');
    rs.push({name: n, type, ttl: buf.readUInt32BE(e + 4), data}); o = d + len; }
  return {response: !!(flags & 0x8000), qs, rs}; }
export function query(name = SERVICE, type = 12) { const h = Buffer.alloc(12); h.writeUInt16BE(1, 4); const q = Buffer.alloc(4); q.writeUInt16BE(type, 0); q.writeUInt16BE(1, 2); return Buffer.concat([h, encName(name), q]); }

// which time round an address's network card is up: the kernel's own count goes up each time the Wi-Fi comes back, also when it gives the same address again
const upCount = a => { try { const n = Object.entries(networkInterfaces()).find(([, l]) => (l || []).some(x => x.address === a)); return n ? readFileSync('/sys/class/net/' + n[0] + '/carrier_up_count', 'utf8').trim() : ''; } catch { return ''; } };
// (25 Dec 2026) JOINING A GROUP TAKES THE KERNEL'S NETWORK LOCK, there is no other way to it. With the lock held for good (a crash in the kernel) the join would hold the whole link: no screen, no games, no update over the cable. So a
// small program takes the lock first; only when it has answered is the group joined or left. One that never answers is waited for by nobody, and no second one is started.
const lockAnswers = free => { execFile('ip', ['-o', 'link', 'show', 'dev', 'lo'], () => free()).unref?.(); };
// (announce() is asked every 2 s by link.mjs bind(), which is also how a failed join is tried again; socket, round, every, clock: for the test)
export function advertise({name, model = () => '', id, port, addrs, mport = 5353, log = () => {}, socket = () => dgram.createSocket({type: 'udp4', reuseAddr: true}), round = upCount, every = 2000, clock = Date.now, lock = lockAnswers}) {
  const label = () => String(name()).replace(/[.\x00-\x1f]/g, ' ').trim().slice(0, 60) || 'R36 console';
  const inst = () => label() + '.' + SERVICE, host = 'r36-' + id + '.local';
  const answer = (ttl = 120) => { const i = inst(), p = port(), as = [rr(SERVICE, 12, encName(i), ttl, false),
      rr(i, 33, Buffer.concat([Buffer.from([0, 0, 0, 0, p >> 8, p & 255]), encName(host)]), ttl),
      rr(i, 16, txt({name: label(), model: model(), id, proto: 1}), ttl), ...addrs().map(a => rr(host, 1, Buffer.from(a.split('.').map(Number)), ttl))];
    const h = Buffer.alloc(12); h.writeUInt16BE(0x8400, 2); h.writeUInt16BE(as.length, 6); return Buffer.concat([h, ...as]); };
  const sock = socket(); let joined = new Map(), said = new Set(), up = false, last = '', seen = clock(), slept = false, free = false, asking = false;
  const may = () => { if (free) return true; if (!asking) { asking = true; lock(() => { asking = false; free = true; try { announce(); } finally { free = false; } }); } return false; };
  // (20 Dec 2026) an address counts as joined only when the join worked; it was noted as done even when it failed, so it was never tried again there: the console
  // answered /v1/hello and no computer ever found it. What failed is tried again every 2 s, said once. And a Wi-Fi that went and came back, or a console that slept,
  // has lost the group in the router and sometimes here: joined again, also at the same address. True when something was joined now.
  const join = () => { const want = new Set(addrs()), t = clock(); slept ||= t - seen > every * 4 || t < seen - 1000; seen = t; let now = false;
    const stale = a => !want.has(a) || slept || joined.get(a) !== round(a); if (([...joined.keys()].some(stale) || [...want].some(a => !joined.has(a))) && !may()) return false;
    for (const a of joined.keys()) if (stale(a)) { try { sock.dropMembership(GROUP, a); } catch {} joined.delete(a); } slept = false;
    for (const a of want) if (!joined.has(a)) { try { sock.addMembership(GROUP, a); } catch (e) { if (e.code !== 'EADDRINUSE') { if (!said.has(a)) { said.add(a); log('mdns: could not join at', a + ':', e.code || e.message, '(tried again every ' + every / 1000 + ' s)'); } continue; } }
      if (said.delete(a)) log('mdns: joined at', a, 'now'); joined.set(a, round(a)); now = true; }
    for (const a of said) if (!want.has(a)) said.delete(a); return now; };
  const out = (msg, to) => { if (to) { try { sock.send(msg, to.port, to.address); } catch {} return; }
    for (const a of joined.keys()) { try { sock.setMulticastInterface(a); sock.send(msg, mport, GROUP); } catch {} } };
  sock.on('message', (m, rinfo) => { try { if (m.length > 1500 || m.length < 12 || m[2] & 0x80 || m.readUInt16BE(4) > 32) return; const p = parse(m);   // (29 Dec 2026: anybody on the Wi-Fi can send here. A question is short and asks few things; an answer of others is not read at all)
    const i = inst().toLowerCase();
    if (p.qs.some(q => { const n = q.name.toLowerCase(); return n === SERVICE || n === i || n === host; })) out(answer(), rinfo.port !== mport ? rinfo : null); } catch {} });
  sock.on('error', e => log('mdns', e.message));
  sock.bind(mport, () => { up = true; try { sock.setMulticastTTL(255); sock.setMulticastLoopback(true); } catch {} announce(); });
  // when the addresses or the name change (Wi-Fi joined or lost, the console renamed): join the group there and say who we are, twice
  function announce() { if (!up) return; const fresh = join(), sig = inst() + '|' + [...joined.keys()].join(','); if (sig === last && !fresh) return; last = sig;
    log('mdns: advertising', JSON.stringify(inst()), 'on', [...joined.keys()].join(',') || 'no address yet'); if (!joined.size) return; out(answer()); setTimeout(() => out(answer()), 1000).unref(); }
  return {announce, stop: () => { try { out(answer(0)); sock.close(); } catch {} }};
}
