// Checked-against: ultra-run/ultra_net.mjs helpers() (snapshots(): a per-player ring with interpolation and velocity
// extrapolation, hostSync, inputDelay: no delta compression, no acks, no prediction or replay, console only) and BLACKLINE
// nocturne-drift/web/live.mjs (JSON positions at 15 Hz, fixed 140 ms delay, no deltas). This kit adds what a racing game
// needs on every device, console or browser: quantised binary snapshots, delta against the last acked snapshot, an
// adaptive interpolation buffer, client prediction with replay, a shared clock, sanity checks, and a relay room client.
// 12 Dec 2026. No dependencies; runs in ultra-run, any browser and Node 20+.
//
//   import {defineSchema, createWriter, createReader, createInterpolator, createPredictor, createClock, connectRoom} from './kit/net/index.mjs'
//   const car = defineSchema([['x', 'pos'], ['z', 'pos'], ['y', 'pos'], ['yaw', 'angle'], ['vx', 'vel'], ['vz', 'vel'], ['steer', 'unit'], ['flags', 'u8']])
//   sender:   const w = createWriter(car); bytes = w.write(tick, entities /* Map id -> {x, z, ...} */); w.ack(tickFromPeer)
//   receiver: const r = createReader(car); const snap = r.read(bytes) /* {tick, ents: Map, ack} */; send r.lastTick back as the ack
//   drawing:  const it = createInterpolator(car); it.push(snap.tick * dtMs, snap.ents); it.sample(clock.now() - it.delay)
//   own car (host-authoritative games): const p = createPredictor({step, dt}); p.input(i); p.authoritative(state, lastSeq)
//
// Quantisation: pos 1 cm in +-327 m around an origin that moves with the entity (32-bit when it jumps), vel 1 cm/s in
// +-327 m/s, angle 1/65536 of a turn, unit 1/32767, u8 as is. A car moving steadily costs about 12 bytes a tick after the
// first full snapshot (see net.test.mjs "delta size").

export const NET_BUDGET = {bytesPerCarTick: 24, maxEntities: 64, interpDelayMs: [50, 250]};

const KINDS = {
  pos: {q: v => Math.round(v * 100), d: q => q / 100, bytes: 4},
  vel: {q: v => Math.max(-32767, Math.min(32767, Math.round(v * 100))), d: q => q / 100, bytes: 2},
  angle: {q: v => { let a = Math.round((v / (Math.PI * 2)) * 65536) % 65536; if (a < 0) a += 65536; return a; }, d: q => (q / 65536) * Math.PI * 2, bytes: 2, wrap: true},
  unit: {q: v => Math.max(-32767, Math.min(32767, Math.round(v * 32767))), d: q => q / 32767, bytes: 2},
  u8: {q: v => v & 255, d: q => q, bytes: 1},
  u16: {q: v => v & 65535, d: q => q, bytes: 2},
};

export function defineSchema(fields) {
  if (fields.length > 16) throw new RangeError('16 fields at most (one 16-bit change mask)');
  const f = fields.map(([name, kind]) => { if (!KINDS[kind]) throw new RangeError('unknown field kind ' + kind); return {name, kind, ...KINDS[kind]}; });
  return {fields: f, quant(s) { return f.map(x => x.q(+s[x.name] || 0)); }, dequant(q) { const o = {}; f.forEach((x, i) => { o[x.name] = x.d(q[i]); }); return o; }};
}

// ---- a tiny byte writer/reader with zig-zag varints (small changes cost one byte) ----
class Out { constructor() { this.b = new Uint8Array(256); this.n = 0; }
  need(k) { if (this.n + k > this.b.length) { const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b); this.b = nb; } }
  u8(v) { this.need(1); this.b[this.n++] = v & 255; }
  u16(v) { this.u8(v & 255); this.u8(v >>> 8); }
  u32(v) { this.u16(v & 65535); this.u16(v >>> 16); }
  vu(v) { v >>>= 0; while (v > 127) { this.u8((v & 127) | 128); v >>>= 7; } this.u8(v); }
  vs(v) { this.vu(((v << 1) ^ (v >> 31)) >>> 0); }
  done() { return this.b.slice(0, this.n); } }
class In { constructor(b) { this.b = b instanceof Uint8Array ? b : new Uint8Array(b); this.i = 0; }
  u8() { if (this.i >= this.b.length) throw new RangeError('short packet'); return this.b[this.i++]; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  vu() { let v = 0, s = 0, c; do { c = this.u8(); v |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return v >>> 0; }
  vs() { const v = this.vu(); return (v >>> 1) ^ -(v & 1); } }

const wrapDiff = (a, b) => { let d = (a - b) % 65536; if (d > 32767) d -= 65536; if (d < -32768) d += 65536; return d; };

// Packet: u32 tick | u32 baseTick (0 = full) | u32 ack (the newest tick this side has read of the peer's) | vu count |
//   per entity: vu id, u16 change mask, then per changed field a zig-zag varint of (q - base q) (wrapping for angles);
//   removed entities: vu count, vu id each.
// Every message starts with its kind (Ultra Net, 13 Dec): 0x01-0x7F the game's own, 0x10 these delta snapshots.
export const DELTA_KIND = 0x10;
export function createWriter(schema, {keep = 64} = {}) {
  const sent = new Map();   // tick -> Map(id -> q[])
  let acked = 0, peerTick = 0;
  return {
    /** the peer told us the newest tick it has: deltas are made against that one from now on */
    ack(t) { if (t > acked && sent.has(t)) acked = t; },
    /** the newest tick we have read from the peer (sent back as our ack inside every packet) */
    set peer(t) { peerTick = t; }, get peer() { return peerTick; },
    get baseline() { return acked; },
    write(tick, ents) {
      const base = acked && sent.get(acked), now = new Map(), o = new Out();
      o.u8(DELTA_KIND); o.u32(tick); o.u32(base ? acked : 0); o.u32(peerTick); o.vu(ents.size);   // (kind byte first: Ultra Net message kinds, 13 Dec)
      for (const [id, s] of ents) {
        const q = schema.quant(s), b = base && base.get(id); now.set(id, q);
        let mask = 0; const parts = [];
        schema.fields.forEach((f, i) => { const d = b ? (f.wrap ? wrapDiff(q[i], b[i]) : q[i] - b[i]) : q[i]; if (!b || d !== 0) { mask |= 1 << i; parts.push(d); } });
        o.vu(id); o.u16(mask); for (const d of parts) o.vs(d);
      }
      const gone = base ? [...base.keys()].filter(id => !ents.has(id)) : []; o.vu(gone.length); for (const id of gone) o.vu(id);
      sent.set(tick, now); if (sent.size > keep) { for (const t of sent.keys()) { if (sent.size <= keep) break; if (t !== acked) sent.delete(t); } }
      return o.done(); } };
}

export function createReader(schema, {keep = 64} = {}) {
  const got = new Map(); let last = 0;
  return {
    get lastTick() { return last; },
    /** -> {tick, ents: Map(id -> state), ack} or null (old, out of order, or its baseline is gone: wait for the next) */
    read(bytes) {
      const p = new In(bytes); if (p.u8() !== DELTA_KIND) return null; const tick = p.u32(), baseT = p.u32(), ack = p.u32(), n = p.vu();
      if (tick <= last) return null;
      const base = baseT ? got.get(baseT) : null; if (baseT && !base) return null;
      const q = new Map(base ? [...base].map(([k, v]) => [k, v.slice()]) : []);
      for (let k = 0; k < n; k++) {
        const id = p.vu(), mask = p.u16(), b = base && base.get(id), cur = b ? b.slice() : new Array(schema.fields.length).fill(0);
        schema.fields.forEach((f, i) => { if (mask & (1 << i)) { const d = p.vs(); cur[i] = b ? (f.wrap ? (b[i] + d + 65536) % 65536 : b[i] + d) : d; } });
        q.set(id, cur); }
      const g = p.vu(); for (let k = 0; k < g; k++) q.delete(p.vu());
      got.set(tick, q); last = tick; if (got.size > keep) got.delete(got.keys().next().value);
      const ents = new Map(); for (const [id, v] of q) ents.set(id, schema.dequant(v));
      return {tick, ents, ack}; } };
}

// ---- interpolation: draw remote entities `delay` ms in the past; the delay follows measured jitter ----
export function createInterpolator(schema, {delay = 100, adaptive = true, extrapolateMs = 200, keep = 32} = {}) {
  const buf = [];   // [{t, ents}]
  let gaps = [], d = delay, lastArrive = 0;
  const lerp = (f, a, b, k) => { if (f.kind === 'angle') { let x = b - a; while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return a + x * k; } if (f.kind === 'u8' || f.kind === 'u16') return k < 0.5 ? a : b; return a + (b - a) * k; };
  return {
    get delay() { return d; },
    push(t, ents, arrivedAt = t) {
      if (buf.length && t <= buf[buf.length - 1].t) return; buf.push({t, ents}); if (buf.length > keep) buf.shift();
      if (adaptive && lastArrive) { gaps.push(arrivedAt - lastArrive); if (gaps.length > 40) gaps.shift();
        const m = gaps.reduce((a, b) => a + b, 0) / gaps.length, sd = Math.sqrt(gaps.reduce((a, b) => a + (b - m) * (b - m), 0) / gaps.length);
        const want = Math.min(NET_BUDGET.interpDelayMs[1], Math.max(NET_BUDGET.interpDelayMs[0], m * 1.5 + sd * 2.5)); d += (want - d) * 0.1; }
      lastArrive = arrivedAt; },
    /** states at time t (normally clock.now() - delay): Map id -> state, with .extrapolated set past the newest */
    sample(t) {
      const out = new Map(); if (!buf.length) return out;
      let i = buf.length - 1; while (i > 0 && buf[i - 1].t > t) i--;
      const B = buf[i], A = i > 0 ? buf[i - 1] : null;
      if (A && t >= A.t && t <= B.t) { const k = (t - A.t) / (B.t - A.t || 1);
        for (const [id, sb] of B.ents) { const sa = A.ents.get(id); if (!sa) { out.set(id, sb); continue; } const o = {}; for (const f of schema.fields) o[f.name] = lerp(f, sa[f.name], sb[f.name], k); out.set(id, o); }
        return out; }
      const N = buf[buf.length - 1], dt = Math.max(0, Math.min(extrapolateMs, t - N.t)) / 1000;
      for (const [id, s] of N.ents) { const o = Object.assign({}, s); if ('vx' in s) o.x = s.x + s.vx * dt; if ('vz' in s) o.z = s.z + s.vz * dt; if ('vy' in s && 'y' in s) o.y = s.y + s.vy * dt; o.extrapolated = dt > 0; out.set(id, o); }
      return out; } };
}

// ---- client prediction with replay (host-authoritative games) ----
// step(state, input, dt) -> new state (pure). The client applies its inputs at once; when the host's state for input seq
// S arrives, the client restarts from it and replays the inputs after S. The drawn state eases out the difference.
export function createPredictor({step, dt, state, smooth = 0.15, snap = 4}) {
  let seq = 0, cur = Object.assign({}, state), shown = Object.assign({}, state); const pending = [];
  return {
    get state() { return cur; }, get shown() { return shown; }, get pending() { return pending.length; },
    input(i) { const s = ++seq; pending.push({s, i}); cur = step(cur, i, dt); if (pending.length > 240) pending.shift(); return s; },
    authoritative(st, lastSeq) {
      while (pending.length && pending[0].s <= lastSeq) pending.shift();
      let c = Object.assign({}, st); for (const p of pending) c = step(c, p.i, dt);
      const err = Math.hypot((c.x || 0) - (cur.x || 0), (c.z || 0) - (cur.z || 0)); cur = c;
      if (err > snap) shown = Object.assign({}, c);   // too far: jump, never rubber-band across the map
      return err; },
    /** call once a frame: eases the drawn state toward the predicted one */
    frame() { for (const k in cur) if (typeof cur[k] === 'number') shown[k] = (shown[k] ?? cur[k]) + (cur[k] - (shown[k] ?? cur[k])) * (1 - smooth) ; return shown; } };
}

// ---- shared clock: offset to the host's clock from ping round trips (lowest-RTT samples win) ----
export function createClock(local = () => performance.now()) {
  const samples = []; let offset = 0, rtt = 0;
  return {
    get offset() { return offset; }, get rtt() { return rtt; },
    now() { return local() + offset; },
    sample(sentAt, hostAt, gotAt = local()) {
      const r = gotAt - sentAt; samples.push({r, o: hostAt + r / 2 - gotAt}); if (samples.length > 16) samples.shift();
      const best = samples.slice().sort((a, b) => a.r - b.r).slice(0, 5); offset = best.reduce((a, b) => a + b.o, 0) / best.length; rtt = best[0].r; } };
}

// ---- sanity: a state that moves faster than the game allows is refused (bounds cheating and bad packets) ----
export function sanity({maxSpeed = 120, maxJump = 30} = {}) {
  const last = new Map();
  return (id, s, tMs) => { const p = last.get(id); last.set(id, {s, t: tMs});
    if (!Number.isFinite(s.x) || !Number.isFinite(s.z)) return false;
    if (Math.hypot(s.vx || 0, s.vz || 0) > maxSpeed) return false;
    if (p) { const dt = Math.max(0.016, (tMs - p.t) / 1000); if (Math.hypot(s.x - p.s.x, s.z - p.s.z) > maxSpeed * dt + maxJump) return false; }
    return true; };
}

// ---- room client for the Ultra Net relay (ultra_net_server.mjs protocol), for browsers and Node 22+ ----
// On the console prefer window.ultraNet (same rooms, plus LAN). opts: {op: 'host'|'join', game, ver, name, code, max, mode,
// lock (host ticket), pass (friend ticket), WebSocket}. Resolves {seat, room, send(to, bytes), broadcast(bytes), text(obj),
// on(evt, fn), close(), ping} once welcomed. Events: message (from, Uint8Array), room, launch, error, close, pong.
export function connectRoom(url, o) {
  const WS = o.WebSocket || globalThis.WebSocket; if (!WS) return Promise.reject(new Error('no WebSocket'));
  const q = new URLSearchParams({op: o.op, game: o.game || '', ver: o.ver || '', name: o.name || 'PLAYER'});
  if (o.op === 'host') { q.set('max', String(o.max || 4)); q.set('mode', o.mode || ''); if (o.lock) q.set('lock', o.lock); if (o.hidden) q.set('hidden', '1'); }
  else { q.set('code', o.code || ''); if (o.pass) q.set('pass', o.pass); if (o.token) q.set('token', o.token); }
  return new Promise((resolve, reject) => {
    const ws = new WS(url.replace(/\/$/, '') + '/ws?' + q); ws.binaryType = 'arraybuffer';
    const ev = {}; const fire = (k, ...a) => (ev[k] || []).forEach(f => f(...a));
    let api = null, pingT = null;
    ws.onmessage = e => {
      if (typeof e.data !== 'string') { const b = new Uint8Array(e.data); fire('message', b[0], b.subarray(1)); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        api = {seat: m.seat, token: m.token, room: m.room, ping: 0, _ws: ws,
          send(to, bytes) { const b = new Uint8Array(bytes.length + 1); b[0] = to; b.set(bytes, 1); if ((ws.bufferedAmount || 0) < 8192) ws.send(b); },
          broadcast(bytes) { api.send(255, bytes); }, text(obj) { ws.send(JSON.stringify(obj)); },
          ready(v = true) { ws.send(JSON.stringify({t: 'ready', v})); }, launch(game, query = '') { ws.send(JSON.stringify({t: 'launch', game, query})); },
          on(k, f) { (ev[k] = ev[k] || []).push(f); return api; }, close() { clearInterval(pingT); try { ws.send(JSON.stringify({t: 'leave'})); } catch {} ws.close(); }};
        pingT = setInterval(() => { try { ws.send(JSON.stringify({t: 'ping', c: performance.now(), rtt: api.ping})); } catch {} }, 1000);
        resolve(api); return; }
      if (m.t === 'pong' && api) { api.ping = performance.now() - m.c; fire('pong', m.c, m.s); return; }
      if (m.t === 'room' && api) { api.room = m.room; fire('room', m.room); return; }
      if (m.t === 'launch') { fire('launch', m); return; }
      if (m.t === 'error') { if (!api) reject(new Error(m.why)); else fire('error', m.why); } };
    ws.onclose = () => { clearInterval(pingT); if (!api) reject(new Error('closed')); else fire('close'); };
    ws.onerror = () => {}; });
}

// ======================================================================================================================
// ULTRA NET SESSION (13 Dec 2026): the one multiplayer API every game uses, on the console (LAN or online, through PLAY
// TOGETHER, wrapping window.ultraNet) and in a browser or Node (online, through the relay wss://net.r36sgames.com).
// Same calls, same events, same two sync patterns everywhere. Standard: references/standard.md
// "Multiplayer". Byte 0 of every message is its kind: 0x01-0x7F the game's own, 0xA1 hostSnapshot, 0xA3 turns, 0xE0 emote.
//   const s = await openSession({game, ver})                                   // console: the PLAY TOGETHER room
//   const s = await openSession({game, ver, op: 'host'}) | ({..., op: 'join', code: 'ABCD'})   // browser or Node
//   s.seat s.isHost s.players s.code s.ping s.now() s.send(seat, bytes, {reliable}) s.broadcast(bytes, {reliable})
//   s.on('message'|'join'|'leave'|'room'|'lost'|'back'|'gone'|'emote', fn)   s.emote(i)   s.close()
// Kid-safe by design: there is no text or voice call at all; emotes are preset ids drawn as pictures.
export const RELAY = 'wss://net.r36sgames.com';
export const EMOTES = ['wave', 'thumbs', 'laugh', 'wow', 'gg', 'sorry', 'heart', 'fire'];
export const KIND = {SNAP: 0xA1, TURN: 0xA3, EMOTE: 0xE0};
const HOLD_MS = 30000;

export async function openSession(o = {}) {
  const un = typeof window !== 'undefined' ? window.ultraNet : null;
  if (un && un.session && !o.op) return sessionFromConsole(un);
  return sessionFromRelay(o);
}
function events() {
  const ev = {}; return {fire(k, ...a) { for (const f of ev[k] || []) { try { f(...a); } catch (e) { console.error('ultra-net handler', e); } } },
    on(k, f) { (ev[k] = ev[k] || []).push(f); return () => { ev[k] = ev[k].filter(g => g !== f); }; }};
}
function route(b, from, bytes) {
  if (bytes[0] === KIND.EMOTE) { if (bytes[1] < EMOTES.length) b.fire('emote', from, EMOTES[bytes[1]]); return; }
  b.fire('message', from, bytes);
}
async function sessionFromConsole(un) {
  const b = events(); await un.joined;
  un.on('message', (from, bytes) => route(b, from, bytes));
  for (const k of ['join', 'leave', 'room']) un.on(k, x => b.fire(k, x));
  un.on('launch', m => b.fire('launch', m)); un.on('lost', () => b.fire('lost')); un.on('connected', () => b.fire('back'));
  un.on('error', why => b.fire(why === 'gone' || why === 'host-left' ? 'gone' : 'error', why));
  return {via: 'console', get room() { return un.room; }, get seat() { return un.seat; }, get isHost() { return un.isHost; }, get players() { return un.players; },
    get code() { return un.room && un.room.code; }, get ping() { return un.ping; }, get connected() { return un.inRoom; }, now: () => un.now(),
    send: (to, bytes, opt) => un.send(to, bytes, opt), broadcast: (bytes, opt) => un.broadcast(bytes, opt),
    emote(i) { un.broadcast(new Uint8Array([KIND.EMOTE, i & 255])); }, ready: v => un.ready(v), launch: (g, q) => un.launch(g, q), on: b.on,
    close() { un.leave(); b.fire('close'); }, stats: () => un.stats()};
}
async function sessionFromRelay(o) {
  const url = o.url || RELAY, b = events(), WS = o.WebSocket;
  let c = null, token = '', code = o.code || '', seat = -1, room = null, closed = false, lostAt = 0, clockOff = 0, best = 1e9;
  const attach = api => {
    c = api; token = api.token; seat = api.seat; code = api.room.code; lostAt = 0;
    const was0 = room; room = api.room; if (was0) b.fire('room', room);
    api.on('message', (from, bytes) => route(b, from, bytes));
    api.on('room', r => { const was = new Map((room ? room.players : []).map(p => [p.seat, p])); room = r;
      for (const p of r.players) { const w = was.get(p.seat); if ((!w || (!w.on && p.on)) && p.seat !== seat) b.fire('join', p); was.delete(p.seat); }
      for (const p of was.values()) b.fire('leave', p); b.fire('room', r); });
    api.on('pong', (sent, hostAt) => { const rtt = performance.now() - sent; if (rtt <= best * 1.5 + 2) { best = Math.min(best, rtt); clockOff = hostAt + rtt / 2 - Date.now(); } });
    api.on('error', why => b.fire(why === 'host-left' || why === 'gone' ? 'gone' : 'error', why));
    api.on('launch', m => b.fire('launch', m));
    api.on('close', () => { if (closed || c !== api) return; c = null; lostAt = Date.now(); b.fire('lost'); rejoin(); });
  };
  const rejoin = async () => {
    while (!closed && Date.now() - lostAt < HOLD_MS) {
      await new Promise(r => setTimeout(r, 400));
      try { attach(await connectRoom(url, {op: 'join', code, game: o.game, ver: o.ver, name: o.name, token, WebSocket: WS})); b.fire('back'); return; }
      catch (e) { if (/update|game|full|friends|host-left/.test(e.message)) break; } }
    if (!closed) { b.fire('gone', 'gone'); b.fire('close'); }
  };
  attach(await connectRoom(url, {op: o.op || 'join', code, game: o.game, ver: o.ver, name: o.name || 'PLAYER', max: o.max, mode: o.mode,
    lock: o.lock, pass: o.pass, token: o.token, hidden: o.hidden, WebSocket: WS}));
  const stats = {up: 0, upMsgs: 0, dropped: 0};
  const s = {via: 'relay', get room() { return room; }, get seat() { return seat; }, get isHost() { return seat === 0; }, get players() { return room ? room.players : []; },
    get code() { return code; }, get ping() { return c ? Math.round(c.ping) : 0; }, get connected() { return !!c; },
    now: () => Date.now() + clockOff, stats: () => ({...stats}),
    send(to, bytes, {reliable = true} = {}) { if (!c) { stats.dropped++; return false; } if (bytes.length > 1024) throw new Error('ultra-net: 1 KB a message at most');
      if (!reliable && (c._ws.bufferedAmount || 0) > 4096) { stats.dropped++; return false; } c.send(to, bytes); stats.up += bytes.length + 1; stats.upMsgs++; return true; },
    broadcast(bytes, opt) { return s.send(255, bytes, opt); },
    emote(i) { s.broadcast(new Uint8Array([KIND.EMOTE, i & 255])); },
    ready: v => c && c.ready(v), launch: (game, query) => c && c.launch(game, query), on: b.on,
    close() { if (closed) return; closed = true; if (c) c.close(); c = null; b.fire('close'); },
    _drop() { if (c) c._ws.close(); }};
  return s;
}

// ---- pattern 1: host-authoritative snapshots (action, racing, shared objects; the host also runs bots for empty seats) ----
// Host: tick(dtMs) every frame; `rate` times a second write(view, offset) packs the world and returns the end offset.
// Others: read(view, offset, hostTime) for each newer snapshot; draw renderTime() with createInterpolator. Sent unreliable.
export function hostSnapshot(s, {rate = 15, write, read, delay = 100}) {
  const buf = new ArrayBuffer(1024), dv = new DataView(buf); let acc = 0, seq = 0, lastSeq = 0, got = 0;
  const off = s.on('message', (from, bytes) => {
    if (from !== 0 || s.isHost || bytes[0] !== KIND.SNAP || bytes.length < 13) return;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), q = v.getUint32(1, true);
    if (q <= lastSeq) return; lastSeq = q; got++; read(v, 13, v.getFloat64(5, true)); });
  return {renderTime: () => s.now() - delay, get lastSeq() { return lastSeq; }, get received() { return got; }, get sent() { return seq; }, stop: off,
    tick(dtMs) { if (!s.isHost) return; acc += dtMs; if (acc < 1000 / rate) return; acc %= 1000 / rate;
      dv.setUint8(0, KIND.SNAP); dv.setUint32(1, ++seq, true); dv.setFloat64(5, s.now(), true);
      const n = write(dv, 13); if (n > 13) s.broadcast(new Uint8Array(buf, 0, n), {reliable: false}); }};
}

// ---- pattern 2: turns (board, card, puzzle, golf, cricket) ----
// Every move goes to the host, which checks legal(state, seat, move), numbers it and sends it to all; every console applies
// moves in that order with apply(state, seat, move) -> state, so all hold the same state. A console that rejoins asks for
// the moves it missed. Moves are small Uint8Arrays.
export function turns(s, {state, legal = () => true, apply}) {
  const log = []; let st = state;
  const pack = (n, seat, mv) => { const p = new Uint8Array(7 + mv.length); p[0] = KIND.TURN; p[1] = 1; new DataView(p.buffer).setUint32(2, n, true); p[6] = seat; p.set(mv, 7); return p; };
  const take = (n, seat, mv) => { if (n !== log.length) { if (n > log.length) ask(); return; } log.push([seat, mv]); st = apply(st, seat, mv); };
  const ask = () => { if (s.isHost) return; const p = new Uint8Array(6); p[0] = KIND.TURN; p[1] = 2; new DataView(p.buffer).setUint32(2, log.length, true); s.send(0, p); };
  const hostGot = (seat, mv) => { if (!legal(st, seat, mv)) return false; const n = log.length; take(n, seat, mv); s.broadcast(pack(n, seat, mv)); return true; };
  const off = s.on('message', (from, b) => {
    if (b[0] !== KIND.TURN) return; const n = b.length >= 6 ? new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(2, true) : 0;
    if (b[1] === 0 && s.isHost) hostGot(from, b.slice(2));
    else if (b[1] === 1 && from === 0 && b.length >= 7) take(n, b[6], b.slice(7));
    else if (b[1] === 2 && s.isHost) for (let k = n; k < log.length; k++) s.send(from, pack(k, log[k][0], log[k][1])); });
  s.on('back', ask);
  return {get state() { return st; }, get count() { return log.length; }, stop: off,
    move(mv) { if (s.isHost) return hostGot(0, mv); const p = new Uint8Array(2 + mv.length); p[0] = KIND.TURN; p[1] = 0; p.set(mv, 2); return s.send(0, p); }};
}
