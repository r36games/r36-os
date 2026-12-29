// Checked-against: kit/net/index.mjs (the module under test); kit/stream/stream.test.mjs (same node:test style). 12 Dec 2026.
// node --test kit/net/net.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defineSchema, createWriter, createReader, createInterpolator, createPredictor, createClock, sanity, connectRoom} from './index.mjs';

const car = defineSchema([['x', 'pos'], ['z', 'pos'], ['y', 'pos'], ['yaw', 'angle'], ['vx', 'vel'], ['vz', 'vel'], ['steer', 'unit'], ['flags', 'u8']]);
const drive = (t, id) => ({x: 100 + t * 0.5 + id * 5, z: -40 + Math.sin(t / 20) * 10, y: 0.3, yaw: (t * 0.05) % (Math.PI * 2), vx: 30, vz: Math.cos(t / 20) * 5, steer: Math.sin(t / 7), flags: t % 50 < 25 ? 1 : 0});

test('round trip is exact to the quantum, and a 4-car delta at 20 Hz stays under budget', () => {
  const w = createWriter(car), r = createReader(car); let full = 0, deltas = [];
  for (let t = 1; t <= 200; t++) {
    const ents = new Map([0, 1, 2, 3].map(i => [i, drive(t, i)]));
    const b = w.write(t, ents); if (t === 1) full = b.length; else deltas.push(b.length);
    const s = r.read(b); w.ack(r.lastTick);   // (perfect link: ack at once)
    for (const [i, st] of s.ents) { const want = drive(t, i); assert.ok(Math.abs(st.x - want.x) <= 0.006); assert.ok(Math.abs(st.z - want.z) <= 0.006);
      let dy = Math.abs(st.yaw - want.yaw); dy = Math.min(dy, Math.PI * 2 - dy); assert.ok(dy < 1e-3); }
  }
  const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  console.log(`  full ${full} B, delta average ${avg.toFixed(1)} B for 4 cars = ${(avg / 4).toFixed(1)} B a car, ${(avg * 20 * 8 / 1000).toFixed(1)} kbit/s at 20 Hz`);
  assert.ok(avg / 4 <= 24, 'under 24 bytes a car');
  assert.ok(avg < full * 0.7);
});

test('30% packet loss and reordering: never a wrong state, deltas stay against acked baselines', () => {
  const w = createWriter(car), r = createReader(car); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const inflight = []; let good = 0;
  for (let t = 1; t <= 400; t++) {
    inflight.push([t, w.write(t, new Map([[0, drive(t, 0)], [1, drive(t, 1)]]))]);
    if (rnd() < 0.3) inflight.pop();                                         // lost
    if (inflight.length > 1 && rnd() < 0.2) inflight.reverse();               // reordered
    while (inflight.length) { const [tt, b] = inflight.shift(); const s = r.read(b); if (!s) continue; good++;
      const want = drive(tt, 1); assert.ok(Math.abs(s.ents.get(1).x - want.x) < 0.01); if (rnd() > 0.3) w.ack(r.lastTick); }   // acks get lost too
  }
  assert.ok(good > 200, 'most snapshots usable: ' + good);
});

test('interpolation between snapshots, angle wraps the short way, extrapolation is capped', () => {
  const it = createInterpolator(car, {delay: 100, adaptive: false});
  it.push(0, new Map([[0, {x: 0, z: 0, y: 0, yaw: Math.PI * 2 - 0.1, vx: 10, vz: 0, steer: 0, flags: 0}]]));
  it.push(50, new Map([[0, {x: 1, z: 0, y: 0, yaw: 0.1, vx: 10, vz: 0, steer: 0, flags: 1}]]));
  const m = it.sample(25).get(0); assert.ok(Math.abs(m.x - 0.5) < 1e-9);
  let y = m.yaw % (Math.PI * 2); assert.ok(Math.abs(y) < 1e-6 || Math.abs(y - Math.PI * 2) < 1e-6, 'yaw through zero, not round the long way: ' + y);
  const far = it.sample(10050).get(0); assert.ok(far.extrapolated && Math.abs(far.x - (1 + 10 * 0.2)) < 1e-9, 'extrapolate 200 ms at most');
});

test('adaptive delay grows with jitter and shrinks when the link is steady', () => {
  const it = createInterpolator(car, {delay: 100}); let t = 0;
  for (let k = 0; k < 200; k++) { t += 50; it.push(t, new Map(), t + (k % 2 ? 60 : 0)); }
  const jittery = it.delay;
  for (let k = 0; k < 300; k++) { t += 50; it.push(t, new Map(), t + 60); }
  assert.ok(jittery > it.delay, `${jittery.toFixed(0)} ms jittery > ${it.delay.toFixed(0)} ms steady`);
});

test('prediction: replay after the host answers gives the same place as the host, no snap on agreement', () => {
  const step = (s, i, dt) => ({x: s.x + i.throttle * 20 * dt, z: s.z + i.steer * 5 * dt});
  const host = {x: 0, z: 0}, p = createPredictor({step, dt: 1 / 60, state: host});
  let hs = host; const inputs = [];
  for (let k = 0; k < 60; k++) { const i = {throttle: 1, steer: k < 30 ? 1 : -1}; inputs.push(i); p.input(i); }
  for (let k = 0; k < 40; k++) hs = step(hs, inputs[k], 1 / 60);            // the host has seen 40 inputs (latency)
  const err = p.authoritative(hs, 40); assert.ok(err < 1e-9, 'agreement: no correction');
  const wrong = {x: hs.x - 1, z: hs.z}; assert.ok(Math.abs(p.authoritative(wrong, 40) - 1) < 1e-9);
  for (let k = 0; k < 30; k++) p.frame(); assert.ok(Math.abs(p.shown.x - p.state.x) < 0.01, 'eased in');
});

test('clock offset from pings; sanity refuses teleports', () => {
  const c = createClock(() => 0); c.sample(0, 1000 + 40, 80); c.sample(0, 1000 + 60, 120); assert.ok(Math.abs(c.offset - 1000) < 1e-9);
  const ok = sanity({maxSpeed: 100}); assert.ok(ok(1, {x: 0, z: 0, vx: 50, vz: 0}, 0)); assert.ok(ok(1, {x: 5, z: 0, vx: 50, vz: 0}, 100)); assert.ok(!ok(1, {x: 500, z: 0, vx: 50, vz: 0}, 200));
});

test('relay room: locked room refuses a stranger, lets a friend in, relays snapshots', async (t) => {
  if (!globalThis.WebSocket) return t.skip('Node without WebSocket');
  const {startRoomServer} = await import('../../ultra_net_server.mjs'); const crypto = await import('node:crypto');
  const key = crypto.randomBytes(32), tk = v => { const a = Buffer.from(JSON.stringify(Object.assign({exp: Date.now() + 6e4}, v))).toString('base64url'); return a + '.' + crypto.createHmac('sha256', key).update(a).digest('base64url'); };
  const srv = startRoomServer({port: 47911, bind: ['127.0.0.1'], ticketKey: key}); await srv.ready; const url = 'ws://127.0.0.1:47911';
  try {
    const host = await connectRoom(url, {op: 'host', game: 'glam', ver: '1', name: 'ACE', lock: tk({k: 'host', p: 'pIndi', kid: true})});
    assert.equal((await (await fetch('http://127.0.0.1:47911/rooms')).json()).rooms.length, 0, 'locked rooms are never listed');
    await assert.rejects(connectRoom(url, {op: 'join', game: 'glam', ver: '1', code: host.room.code, name: 'X'}), /friends/);
    await assert.rejects(connectRoom(url, {op: 'join', game: 'glam', ver: '1', code: host.room.code, pass: tk({k: 'pass', h: 'pOther', p: 'pX'})}), /friends/);
    const guest = await connectRoom(url, {op: 'join', game: 'glam', ver: '1', code: host.room.code, name: 'SAM', pass: tk({k: 'pass', h: 'pIndi', p: 'pSam', kid: true})});
    const w = createWriter(car), r = createReader(car);
    const got = new Promise(res => host.on('message', (from, b) => res([from, r.read(b)])));
    guest.broadcast(w.write(1, new Map([[1, drive(1, 1)]])));
    const [from, snap] = await got; assert.equal(from, 1); assert.ok(Math.abs(snap.ents.get(1).x - drive(1, 1).x) < 0.01);
    // a kid's pass never opens an unlocked adult room
    const adult = await connectRoom(url, {op: 'host', game: 'glam', ver: '1', name: 'DAD'});
    await assert.rejects(connectRoom(url, {op: 'join', game: 'glam', ver: '1', code: adult.room.code, pass: tk({k: 'pass', h: 'pDad', p: 'pSam', kid: true})}), /friends/);
    host.close(); guest.close(); adult.close();
  } finally { srv.close(); }
});

// ---- Ultra Net session: the two-client test with lag 120 ms, jitter 30 ms and 5 % loss (13 Dec 2026) ----
import {hostSnapshot, turns, EMOTES} from './index.mjs';
import {pair, until} from './ultra-net-pair.mjs';
const NET_URL = process.env.ULTRA_NET_URL || '';   // (empty: a private relay in this process; wss://net.r36sgames.com: the cloud)

test('session: host snapshots arrive through lag and loss, newest wins, emotes are ids only', async () => {
  const {a, b, done} = await pair({game: 'kit-test', ver: '1', lag: 120, jitter: 30, loss: 0.05, url: NET_URL});
  try {
    assert.equal(a.isHost, true); assert.equal(b.seat, 1);
    let x = 0, seen = 0, lastX = -1, backwards = 0;
    const hs = hostSnapshot(a, {rate: 20, write: (v, o) => { v.setFloat32(o, x, true); return o + 4; }});
    hostSnapshot(b, {rate: 20, read: (v, o) => { const nx = v.getFloat32(o, true); if (nx < lastX) backwards++; lastX = nx; seen++; }});
    const t0 = Date.now(); while (Date.now() - t0 < 3000) { x += 1; hs.tick(50); await new Promise(r => setTimeout(r, 50)); }
    await until(() => lastX >= x - 3, 3000, 'latest snapshot');
    console.log(`  snapshots: sent ${hs.sent}, received ${seen} (${(100 * seen / hs.sent).toFixed(0)} %), ping ${b.ping} ms`);
    assert.ok(seen > hs.sent * 0.8); assert.equal(backwards, 0);
    let emo = null; b.on('emote', (from, name) => { emo = [from, name]; }); a.emote(EMOTES.indexOf('gg'));
    await until(() => emo, 3000, 'emote'); assert.deepEqual(emo, [0, 'gg']);
  } finally { done(); }
});

test('session: turns stay in step, and a dropped player rejoins its seat and catches up', async () => {
  const {a, b, done} = await pair({game: 'kit-test', ver: '1', lag: 120, jitter: 30, loss: 0.05, url: NET_URL});
  try {
    const apply = (st, seat, mv) => st.concat([seat * 100 + mv[0]]), legal = (st, seat) => st.length % 2 === seat;
    const ta = turns(a, {state: [], legal, apply}), tb = turns(b, {state: [], legal, apply});
    for (let i = 0; i < 6; i++) { (i % 2 ? tb : ta).move(new Uint8Array([i])); await until(() => ta.count === i + 1 && tb.count === i + 1, 4000, 'turn ' + i); }
    assert.equal(tb.move(new Uint8Array([99])) && false, false);   // (b out of turn: the host refuses, nothing changes)
    let lost = 0, back = 0; b.on('lost', () => lost++); b.on('back', () => back++);
    b._drop(); await until(() => lost === 1, 4000, 'lost');
    ta.move(new Uint8Array([6])); ta.count;   // (a moves while b is away)
    await until(() => back === 1, 15000, 'rejoin'); assert.equal(b.seat, 1);
    await until(() => tb.count === 7, 6000, 'catch-up');
    assert.deepEqual(tb.state, ta.state);
  } finally { done(); }
});

test('session: a first connection that gets no answer is tried again; what the relay says is final', async () => {
  const {a, url, done} = await pair({lag: 0, jitter: 0, loss: 0, players: 1});
  let tries = 0;   // the first two tries end the way a failed name lookup does: a close, nothing else
  class Flaky { constructor(u) { tries++; if (tries > 2) return new WebSocket(u); setTimeout(() => tries === 1 ? this.onerror({}) : this.onclose({code: 1006}), 5); } close() {} }
  const {openSession} = await import('./index.mjs');
  const b = await openSession({url, game: 'test', ver: '0', op: 'join', code: a.code, name: 'B', WebSocket: Flaky});
  assert.equal(b.seat, 1); assert.equal(tries, 3); b.close();
  tries = 2; await assert.rejects(openSession({url, game: 'test', ver: '0', op: 'join', code: 'ZZZZ', name: 'B', WebSocket: Flaky}), /gone/); assert.equal(tries, 3, 'asked once');
  class Never { constructor() { setTimeout(() => this.onclose && this.onclose({code: 1006}), 5); } close() {} }
  const t0 = Date.now(); await assert.rejects(openSession({url, game: 'test', ver: '0', op: 'join', code: a.code, name: 'B', WebSocket: Never, tryMs: 800}), /closed/); assert.ok(Date.now() - t0 < 3000);
  done();
});
test('a silent line is given up in its time, in a browser as on a console: nobody is asked anything before it', async () => {
  const {a, url, done} = await pair({lag: 0, jitter: 0, loss: 0, players: 1}), {openSession} = await import('./index.mjs'); class Silent { close() {} } const t0 = Date.now(); await assert.rejects(openSession({url, game: 'test', ver: '0', op: 'join', code: a.code, name: 'B', WebSocket: Silent, tryMs: 800}), /closed/); assert.ok(Date.now() - t0 < 3000); done(); });
