// Checked-against: kit/net/index.mjs openSession and hostSnapshot (the Ultra Net standard, 13 Dec 2026) and the online
// code this replaces in bumper-park.mjs (each console sent its own car as kit/net deltas to every peer; no host, no bots).
// BUMPER PARK online, the reference for the HOST SNAPSHOT pattern: the host runs every car (its bots fill empty seats),
// players send their stick every step (numbered), the host steps each car with one input a step and sends all cars 20
// times a second with the last input it used; others draw them 100 ms in the past. Your own car is predicted (kit/net
// createPredictor): it moves at once and replays the inputs the host has not used yet. Loaded only online.
import {hostSnapshot, createPredictor} from './shell/net.mjs';

const IN = 0x01, SEATS = 4, RATE = 20, CAR_BYTES = 24;
const q8 = v => Math.max(-127, Math.min(127, Math.round(v * 127))) & 255, d8 = b => (b << 24 >> 24) / 127;

export function createBumperNet(s, {newCar, stepCar, bump, botInput}) {
  const cars = [...Array(SEATS)].map((_, i) => newCar(i)), ring = new Map(), bumps = new Array(SEATS).fill(0);
  const queue = new Map(), used = new Array(SEATS).fill(0), last = new Map(); let mySeq = 0;
  const present = () => new Set(s.players.filter(p => p.on !== false).map(p => p.seat));
  s.on('message', (from, b) => { if (!s.isHost || b[0] !== IN || b.length < 5) return;   // [IN, seq u16, steer, throttle]
    const seq = b[1] | (b[2] << 8); let q = queue.get(from); if (!q) queue.set(from, q = []);
    if (seq > (q.length ? q[q.length - 1].seq : used[from]) || used[from] - seq > 30000) q.push({seq, steer: d8(b[3]), throttle: d8(b[4])}); if (q.length > 30) q.splice(0, q.length - 30); });
  const pred = s.isHost ? null : createPredictor({dt: 1 / 60, state: newCar(s.seat), snap: 3, smooth: 0.2,
    step: (st, i, dt) => { const c = Object.assign({}, st); stepCar(c, i.steer, i.throttle, dt); return c; }});
  const hs = hostSnapshot(s, {rate: RATE, delay: 100,
    write(v, o) { v.setUint8(o++, SEATS); for (let i = 0; i < SEATS; i++) { const c = cars[i];
      v.setFloat32(o, c.x, true); v.setFloat32(o + 4, c.z, true); v.setFloat32(o + 8, c.yaw, true); v.setFloat32(o + 12, c.vx, true); v.setFloat32(o + 16, c.vz, true); v.setUint16(o + 20, bumps[i], true); v.setUint16(o + 22, used[i] & 65535, true); o += CAR_BYTES; } return o; },
    read(v, o, t) { const n = v.getUint8(o++); for (let i = 0; i < n && i < SEATS; i++) {
      const st = [v.getFloat32(o, true), v.getFloat32(o + 4, true), v.getFloat32(o + 8, true), v.getFloat32(o + 12, true), v.getFloat32(o + 16, true)]; bumps[i] = v.getUint16(o + 20, true); const ack = v.getUint16(o + 22, true); o += CAR_BYTES;
      if (i === s.seat && pred) { pred.authoritative({x: st[0], z: st[1], yaw: st[2], vx: st[3], vz: st[4], flags: 0}, mySeq - ((mySeq - ack) & 65535)); continue; }
      let r = ring.get(i); if (!r) ring.set(i, r = []); r.push({t, st}); if (r.length > 12) r.shift(); } }});
  const sample = (i, t) => { const r = ring.get(i); if (!r || !r.length) return null; let a = r[0], b = null;
    for (let k = r.length - 1; k >= 0; k--) if (r[k].t <= t) { a = r[k]; b = r[k + 1] || null; break; }
    const k = b ? (t - a.t) / (b.t - a.t) : 0, m = (x, y) => b ? x + (y - x) * k : x; let dy = b ? Math.atan2(Math.sin(b.st[2] - a.st[2]), Math.cos(b.st[2] - a.st[2])) : 0;
    return {x: m(a.st[0], b && b.st[0]), z: m(a.st[1], b && b.st[1]), yaw: a.st[2] + dy * (b ? k : 0), vx: a.st[3], vz: a.st[4]}; };
  return {
    get bumps() { return bumps[s.seat]; }, get received() { return hs.received; }, get sent() { return hs.sent; },
    /** one fixed step: my stick in, every car moved (host) or my own car predicted (player) */
    step(dt, my) {
      if (s.isHost) { const on = present();
        for (let i = 0; i < SEATS; i++) { const c = cars[i]; let u;
          if (i === 0) u = my; else if (!on.has(i)) u = botInput(c, cars);
          else { const q = queue.get(i); const n = q && q.shift(); if (n) { used[i] = n.seq; last.set(i, n); } u = last.get(i) || {steer: 0, throttle: 0}; }
          stepCar(c, u.steer, u.throttle, dt); }
        for (let i = 0; i < SEATS; i++) for (let j = i + 1; j < SEATS; j++) { if (bump(cars[i], cars[j], true)) bumps[i]++; }
      } else if (dt > 0) { const u = {steer: d8(q8(my.steer)), throttle: d8(q8(my.throttle))}; mySeq = pred.input(u); const seq = mySeq & 65535; Object.assign(cars[s.seat], pred.frame());
        s.send(0, new Uint8Array([IN, seq & 255, seq >> 8, q8(u.steer), q8(u.throttle)]), {reliable: false}); }
      hs.tick(dt * 1000); },
    /** every car to draw this frame, seat order (your own is the predicted one) */
    cars() { if (s.isHost) return cars.map((c, i) => Object.assign({seat: i}, c));
      const t = hs.renderTime(); return cars.map((c, i) => i === s.seat ? Object.assign({seat: i}, c) : Object.assign({seat: i}, sample(i, t) || c)); } };
}
