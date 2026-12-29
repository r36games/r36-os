// Checked-against: ultra_net_server.mjs (finds LAN rooms by a UDP broadcast beacon on 47801, consoles only) and
// ultra_net.mjs (listens for that beacon). Neither lets a device find a home server or hub. This is plain mDNS/DNS-SD
// (RFC 6762/6763), so any hub (Linux, Windows) and any device finds the others with no address typed or built in.
// 12 Dec 2026. No packages.
//   advertise({name, port, kind})  -> stop()     a hub answers queries for _ultra._tcp.local with its own shown name
//   discover({ms}) -> [{name, kind, host, port, url}]   a device asks the network who is there
import {setTimeout} from './ultra_realtime.mjs';
import dgram from 'node:dgram';
import os from 'node:os';
import {networkInterfaces} from './ultra_netcards.mjs';

const GROUP = '224.0.0.251', PORT = 5353, SERVICE = '_ultra._tcp.local';

function encName(n) { const parts = n.split('.').filter(Boolean), out = []; for (const p of parts) { const b = Buffer.from(p, 'utf8').subarray(0, 63); out.push(Buffer.from([b.length]), b); } out.push(Buffer.from([0])); return Buffer.concat(out); }
function readName(buf, o) { const labels = []; let jumped = false, end = o, guard = 0;
  while (guard++ < 64) { const len = buf[o]; if (len === undefined) throw new RangeError('short');
    if ((len & 0xc0) === 0xc0) { if (!jumped) end = o + 2; o = ((len & 0x3f) << 8) | buf[o + 1]; jumped = true; continue; }
    if (len === 0) { if (!jumped) end = o + 1; break; } labels.push(buf.subarray(o + 1, o + 1 + len).toString('utf8')); o += 1 + len; }
  return [labels.join('.'), end]; }
const rr = (name, type, data, ttl = 120) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(0x8001, 2); h.writeUInt32BE(ttl, 4); h.writeUInt16BE(data.length, 8); return Buffer.concat([encName(name), h, data]); };

export function parse(buf) {
  const qd = buf.readUInt16BE(4), an = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10), flags = buf.readUInt16BE(2); let o = 12; const qs = [], rs = [];
  for (let i = 0; i < qd; i++) { const [n, e] = readName(buf, o); qs.push({name: n, type: buf.readUInt16BE(e)}); o = e + 4; }
  for (let i = 0; i < an; i++) { const [n, e] = readName(buf, o); const type = buf.readUInt16BE(e), len = buf.readUInt16BE(e + 8), d = e + 10; let data = null;
    if (type === 12) data = readName(buf, d)[0]; else if (type === 33) data = {port: buf.readUInt16BE(d + 4), target: readName(buf, d + 6)[0]};
    else if (type === 16) { data = {}; let p = d; while (p < d + len) { const l = buf[p]; const s = buf.subarray(p + 1, p + 1 + l).toString('utf8'); const i2 = s.indexOf('='); if (i2 > 0) data[s.slice(0, i2)] = s.slice(i2 + 1); p += 1 + l; } }
    else if (type === 1) data = [...buf.subarray(d, d + 4)].join('.');
    rs.push({name: n, type, data}); o = d + len; }
  return {response: !!(flags & 0x8000), qs, rs}; }

const lanAddrs = () => Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address);

export function advertise({name = os.hostname(), port, kind = 'hub', api = 1} = {}) {
  const inst = name.replace(/\./g, ' ').slice(0, 60) + '.' + SERVICE, host = os.hostname().replace(/\..*/, '') + '.local';
  const sock = dgram.createSocket({type: 'udp4', reuseAddr: true});
  const answer = (to) => { const txt = Buffer.concat([`name=${name}`, `kind=${kind}`, `api=${api}`].map(s => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([Buffer.from([b.length]), b]); }));
    const srv = Buffer.concat([Buffer.from([0, 0, 0, 0, port >> 8, port & 255]), encName(host)]);
    const as = [rr(SERVICE, 12, encName(inst)), rr(inst, 33, srv), rr(inst, 16, txt), ...lanAddrs().map(a => rr(host, 1, Buffer.from(a.split('.').map(Number))))];
    const h = Buffer.alloc(12); h.writeUInt16BE(0x8400, 2); h.writeUInt16BE(as.length, 6); const msg = Buffer.concat([h, ...as]);
    sock.send(msg, to ? to.port : PORT, to ? to.address : GROUP); };
  sock.on('message', (m, rinfo) => { try { const p = parse(m); if (!p.response && p.qs.some(q => q.name.toLowerCase() === SERVICE && (q.type === 12 || q.type === 255))) answer(rinfo.port !== PORT ? rinfo : null); } catch {} });
  sock.on('error', () => {});
  sock.bind(PORT, () => { try { for (const a of lanAddrs()) sock.addMembership(GROUP, a); } catch {} try { sock.setMulticastTTL(255); } catch {} answer(null); });
  return () => { try { sock.close(); } catch {} }; }

export function discover({ms = 1500} = {}) {
  return new Promise(res => { const sock = dgram.createSocket({type: 'udp4', reuseAddr: true}), found = new Map();
    const q = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), encName(SERVICE), Buffer.from([0, 12, 0x80, 1])]);   // PTR, unicast reply wanted
    sock.on('message', m => { try { const p = parse(m); if (!p.response) return; const A = {}, mine = lanAddrs().map(x => x.split('.').slice(0, 3).join('.'));   // (prefer the hub's address on this device's own network)
      for (const r of p.rs) if (r.type === 1) { const k = r.name.toLowerCase(); if (!A[k] || mine.includes(r.data.split('.').slice(0, 3).join('.'))) A[k] = r.data; }
      for (const r of p.rs) if (r.type === 33 && r.name.toLowerCase().endsWith(SERVICE)) { const txt = (p.rs.find(x => x.type === 16 && x.name === r.name) || {}).data || {};
        const host = A[r.data.target.toLowerCase()]; if (!host) continue; const url = `http://${host}:${r.data.port}`;
        found.set(url, {name: txt.name || r.name.replace('.' + SERVICE, ''), kind: txt.kind || 'hub', host, port: r.data.port, url}); } } catch {} });
    sock.on('error', () => {});
    sock.bind(0, () => { try { sock.setMulticastTTL(255); } catch {} sock.send(q, PORT, GROUP); setTimeout(() => sock.send(q, PORT, GROUP), 400); });
    setTimeout(() => { try { sock.close(); } catch {} res([...found.values()]); }, ms); }); }
