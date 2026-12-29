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
  if (o.op === 'host') { q.set('max', String(o.max || 4)); q.set('mode', o.mode || ''); if (o.lock) q.set('lock', o.lock); if (o.hidden) q.set('hidden', '1'); if (o.handover) q.set('pass', '1'); if (o.hold) q.set('hold', String(o.hold)); }
  else if (o.op === 'open') { q.set('mode', o.mode || ''); q.set('max', String(o.max || 8)); if (o.not) q.set('not', o.not); }
  else { q.set('code', o.code || ''); if (o.pass) q.set('pass', o.pass); if (o.token) q.set('token', o.token); }
  return new Promise((resolve, reject) => {
    const ws = new WS(url.replace(/\/$/, '') + '/ws?' + q); ws.binaryType = 'arraybuffer';
    const ev = {}, early = {}; const fire = (k, ...a) => { if (k === 'launch' && !(ev[k] || []).length) { early[k] = a; return; } (ev[k] || []).forEach(f => f(...a)); };   // (launch can come in the same packet as welcome, before anyone listens: it is kept for the first listener)
    let api = null, pingT = null, sawPong = true, missed = 0, dead = false;
    ws.onmessage = e => {
      if (typeof e.data !== 'string') { const b = new Uint8Array(e.data); fire('message', b[0], b.subarray(1)); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        api = {seat: m.seat, token: m.token, room: m.room, ping: 0, _ws: ws,
          send(to, bytes) {
            if ((ws.bufferedAmount || 0) >= 8192 || (ws.readyState != null && ws.readyState !== 1)) return false;
            const b = new Uint8Array(bytes.length + 1); b[0] = to; b.set(bytes, 1);
            try { ws.send(b); return true; } catch { return false; }
          },
          broadcast(bytes) { return api.send(255, bytes); }, text(obj) { ws.send(JSON.stringify(obj)); },
          ready(v = true) { ws.send(JSON.stringify({t: 'ready', v})); }, launch(game, query = '') { ws.send(JSON.stringify({t: 'launch', game, query})); },
          open(v = true) { ws.send(JSON.stringify({t: 'open', v})); },
          on(k, f) { (ev[k] = ev[k] || []).push(f); if (early[k]) { const a = early[k]; early[k] = null; queueMicrotask(() => f(...a)); } return api; }, close() { clearInterval(pingT); try { ws.send(JSON.stringify({t: 'leave'})); } catch {} ws.close(); }};
        pingT = setInterval(() => { try { ws.send(JSON.stringify({t: 'ping', c: performance.now(), rtt: api.ping})); } catch {}
          // a link that has gone quiet (6 pings in a row with no answer) is given up at once, so the seat is rejoined in
          // seconds: a dead connection can otherwise sit open for half a minute before anything says so (measured 14 Dec on a
          // home link). Counted in pings, not in time, so a page that froze for a few seconds while loading is not cut off.
          missed = sawPong ? 0 : missed + 1; sawPong = false;
          if (!dead && missed >= 6) { dead = true; clearInterval(pingT); try { ws.close(); } catch {} fire('close'); } }, 1000);
        resolve(api); return; }
      if (m.t === 'pong' && api) { sawPong = true; api.ping = performance.now() - m.c; fire('pong', m.c, m.s); return; }
      if (m.t === 'room' && api) { api.room = m.room; fire('room', m.room); return; }
      if (m.t === 'launch') { fire('launch', m); return; }
      if (m.t === 'error') { if (!api) reject(new Error(m.why)); else fire('error', m.why); } };
    // a link that stalls before it opens is given up after 5 s, so the next try can start: one lost packet held Play with friends for over 20 s (15 Dec 2026)
    const lim = setTimeout(() => { if (api) return; ws.onmessage = null; reject(new Error('closed')); try { ws.close(); } catch {} }, o.linkMs || 5000); if (lim.unref) lim.unref();
    ws.onclose = () => { clearInterval(pingT); if (!api) reject(new Error('closed')); else if (!dead) { dead = true; fire('close'); } };
    ws.onerror = () => { if (!api) reject(new Error('closed')); }; });   // (some Node versions send no close after a connection that never opened: the join waited for good, 15 Dec 2026)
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
// Router-free play (15 Dec 2026): a page served by a console on its own nearby Wi-Fi (192.168.77.x, net/nearby.sh) or over the
// USB-C cable (10.77.0.x) has no internet; its relay is the room server on the same host, port 47800 (ultra_net_server.mjs
// LAN_PORT). Same origin rule, nothing else built in: any other page uses the internet relay.
export const nearbyRelay = (h = typeof location !== 'undefined' ? location.hostname : '') => /^(192\.168\.77|10\.77\.0)\.\d{1,3}$/.test(h) ? 'ws://' + h + ':47800' : null;
const relayDefault = () => nearbyRelay() || RELAY;
export const EMOTES = ['wave', 'thumbs', 'laugh', 'wow', 'gg', 'sorry', 'heart', 'fire'];
export const KIND = {SNAP: 0xA1, TURN: 0xA3, EMOTE: 0xE0};
const HOLD_MS = 30000;   // (o.hold: seconds, for a game whose rooms keep a lost player's seat longer)

export async function openSession(o = {}) {
  const un = typeof window !== 'undefined' ? window.ultraNet : null;
  if (un && un.session && !o.op) return sessionFromConsole(un);
  return sessionFromRelay(o);
}
function events() {
  const ev = {}, early = {};
  let pending = [];
  function fire(k, ...a) {
    if (k === 'launch' && !ev[k]?.length) { early[k] = a; return; }
    // Older peers can send their setup before our game starts. Hold at most 8 game packets, never car snapshots.
    if (k === 'message' && !ev.message) {
      const [from, bytes] = a;
      if (bytes[0] > 0 && bytes[0] < 0x80 && bytes.length <= 1024 && pending.length < 8) pending.push([from, bytes.slice()]);
      return;
    }
    if (k === 'leave' && pending.length) pending = pending.filter(([seat]) => seat !== a[0].seat);
    if (k === 'close') pending.length = 0;
    for (const f of ev[k] || []) { try { f(...a); } catch (e) { console.error('ultra-net handler', e); } }
  }
  return {fire, on(k, f) {
    // Let both the car and game handlers subscribe before replaying the first setups.
    if (k === 'message' && !ev.message && pending.length) queueMicrotask(() => { for (const a of pending.splice(0)) fire('message', ...a); });
    (ev[k] = ev[k] || []).push(f);
    if (early[k]) { const a = early[k]; early[k] = null; queueMicrotask(() => f(...a)); }
    return () => { ev[k] = ev[k].filter(g => g !== f); };
  }};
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
  return {via: 'console', get room() { return un.room; }, get seat() { return un.seat; }, get hostSeat() { return un.room?.host ?? 0; }, get isHost() { return un.isHost; }, get players() { return un.players; },
    get code() { return un.room && un.room.code; }, get ping() { return un.ping; }, get connected() { return un.inRoom; }, now: () => un.now(),
    send: (to, bytes, opt) => un.send(to, bytes, opt), broadcast: (bytes, opt) => un.broadcast(bytes, opt),
    emote(i) { un.broadcast(new Uint8Array([KIND.EMOTE, i & 255])); }, ready: v => un.ready(v), launch: (g, q) => un.launch(g, q), open: (v = true) => un.open && un.open(v), on: b.on,
    close() { un.leave(); b.fire('close'); }, stats: () => un.stats()};
}
/** the console's own room (window.ultraNet, already hosted or joined through it) as a session: the pit's local play, 21 Dec 2026 */
export const consoleSession = un => sessionFromConsole(un);
async function sessionFromRelay(o) {
  const url = o.url || relayDefault(), b = events(), WS = o.WebSocket;
  let c = null, token = '', code = o.code || '', seat = -1, room = null, closed = false, lostAt = 0, clockOff = 0, best = 1e9;
  const attach = api => {
    c = api; token = api.token; seat = api.seat; code = api.room.code; lostAt = 0;
    const fix = r => o.safeNames ? safeRoom(r) : r; const was0 = room; room = fix(api.room); if (was0) b.fire('room', room);
    api.on('message', (from, bytes) => route(b, from, bytes));
    api.on('room', r0 => { const r = fix(r0), was = new Map((room ? room.players : []).map(p => [p.seat, p])); room = r;
      for (const p of r.players) { const w = was.get(p.seat); if ((!w || (!w.on && p.on)) && p.seat !== seat) b.fire('join', p); was.delete(p.seat); }
      for (const p of was.values()) b.fire('leave', p); b.fire('room', r); });
    api.on('pong', (sent, hostAt) => { const rtt = performance.now() - sent; if (rtt <= best * 1.5 + 2) { best = Math.min(best, rtt); clockOff = hostAt + rtt / 2 - Date.now(); } });
    api.on('error', why => b.fire(why === 'host-left' || why === 'gone' ? 'gone' : 'error', why));
    api.on('launch', m => b.fire('launch', m));
    api.on('close', () => { if (closed || c !== api) return; c = null; lostAt = Date.now(); b.fire('lost'); rejoin(); });
  };
  const hold = o.hold ? o.hold * 1000 : HOLD_MS;
  // (a phone that was locked or put away wakes long after the link went: it always gets one try, and tries at once when it is looked at or back online)
  const pauseFor = ms => new Promise(r => { const D = globalThis.document, W = globalThis.window, go = () => { clearTimeout(t); D && D.removeEventListener && D.removeEventListener('visibilitychange', go); W && W.removeEventListener && W.removeEventListener('online', go); r(); }, t = setTimeout(go, ms); D && D.addEventListener && D.addEventListener('visibilitychange', go); W && W.addEventListener && W.addEventListener('online', go); });
  const rejoin = async () => {
    for (let tries = 0; !closed && (!tries || Date.now() - lostAt < hold); tries++) {
      await pauseFor(Math.min(2000, 300 + tries * 200));
      if (closed) return;
      try {
        const api = await connectRoom(url, {op: 'join', code, game: o.game, ver: o.ver, name: o.name, token, WebSocket: WS});
        if (closed) { api.close(); return; }
        attach(api); if (!closed) b.fire('back'); return;
      }
      catch (e) { if (/update|game|full|friends|host-left|gone/.test(e.message)) break; } }
    if (!closed) { b.fire('gone', 'gone'); s.close(); }
  };
  // The first connection tries again while nothing answers: on the Ultra one lost name lookup, made while the game was still
  // loading, ended the only try and the game said there was no internet (15 Dec 2026). What the relay itself says is final.
  for (let until = Date.now() + (o.tryMs ?? 20000), wait = [300, 700, 1500, 3000], n = 0;; n++) {   // (a stalled first link is given up after 2.5 s, later ones after 5 s, never past tryMs)
    try { attach(await connectRoom(url, {linkMs: Math.max(300, Math.min(n ? 5000 : 2500, until - Date.now())), op: o.op || 'join', code, game: o.game, ver: o.ver, name: o.name || 'PLAYER', max: o.max, mode: o.mode, not: o.not,
      lock: o.lock, pass: o.pass, token: o.token, hidden: o.hidden, handover: o.handover, hold: o.hold, WebSocket: WS})); break; }
    catch (e) { if (e.message !== 'closed' || Date.now() + 300 > until) throw e; await new Promise(r => setTimeout(r, wait.length > 1 ? wait.shift() : wait[0])); } }
  const stats = {up: 0, upMsgs: 0, dropped: 0};
  const s = {via: 'relay', get room() { return room; }, get seat() { return seat; }, get hostSeat() { return (room && room.host) || 0; }, get isHost() { return seat === ((room && room.host) || 0); },   // (a drop-in room passes to another player when its host goes)
    get players() { return room ? room.players : []; },
    get code() { return code; }, get ping() { return c ? Math.round(c.ping) : 0; }, get connected() { return !!c; },
    now: () => Date.now() + clockOff, stats: () => ({...stats}),
    send(to, bytes, {reliable = true} = {}) { if (!c) { stats.dropped++; return false; } if (bytes.length > 1024) throw new Error('ultra-net: 1 KB a message at most');
      if ((!reliable && (c._ws.bufferedAmount || 0) > 4096) || !c.send(to, bytes)) { stats.dropped++; return false; }
      stats.up += bytes.length + 1; stats.upMsgs++; return true; },
    broadcast(bytes, opt) { return s.send(255, bytes, opt); },
    emote(i) { s.broadcast(new Uint8Array([KIND.EMOTE, i & 255])); },
    report(seat) { if (c) c.text({t: 'report', seat}); },   // (an open session: the relay counts reports from different addresses)
    ready: v => c && c.ready(v), launch: (game, query) => c && c.launch(game, query), open: (v = true) => c && c.open(v), on: b.on,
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

// ---- one plan for everybody (a race's number of cars, who drives which, the seed of a round) ----
// Consoles differ: one can race 16 cars, another 8. Before a round each says what it can do and what its player chose; one
// seat makes the plan from that and sends it, so everybody plays the same round. It is fixed for that round: whoever comes
// later gets the plan as it is and counts from the next one. Somebody on an older version says nothing and is not waited for
// longer than `wait`. When the seat that makes it leaves, the next one goes on with the plan there is.
//   const P = onePlan(net, {mine: () => ({size: 8, car: 3}), make: said => ({size: Math.min(...[...said.values()].map(m => m.size)), ...}), onPlan: (plan, round) => {}});
//   every frame P.tick(); a new round P.next()            said: Map of seat -> what mine() gave there; everything goes as JSON, together under 1000 bytes
KIND.PLAN = 0xA4;
export function onePlan(s, {mine = () => ({}), make, wait = 4000, onPlan = () => {}} = {}) {
  let want = 1, round = 0, plan = null, since = null, asked = -1e9; const said = new Map(), run = () => botSeat(s), on = () => (s.players || []).filter(p => p.on !== false).map(p => p.seat);
  const pack = o => { const j = new TextEncoder().encode(JSON.stringify(o)); if (j.length > 1000) throw new Error('onePlan: over 1000 bytes'); const b = new Uint8Array(1 + j.length); b[0] = KIND.PLAN; b.set(j, 1); return b; };
  const got = (r, p) => { round = r; want = Math.max(want, r); plan = p; onPlan(p, r); };
  const off = s.on('message', (from, b) => { if (b[0] !== KIND.PLAN) return; let m; try { m = JSON.parse(new TextDecoder().decode(b.subarray(1))); } catch (e) { return; } if (!m || typeof m !== 'object' || !Number.isInteger(m.r) || m.r < 1) return;
    if ('p' in m) { if (from === run() && from !== s.seat && m.r >= want && (m.r > round || !plan)) got(m.r, m.p); return; }
    said.set(from, {r: m.r, m: m.m ?? {}}); if (plan && run() === s.seat && m.r <= round) s.send(from, pack({r: round, p: plan}), {reliable: true}); });
  return {get plan() { return plan; }, get round() { return round; }, stop: off,
    next() { want = round + 1; plan = null; since = null; asked = -1e9; },
    tick(t = Date.now()) { if (plan) return plan; if (run() !== s.seat) { since = null; if (t - asked >= 1000) { asked = t; s.send(run(), pack({r: want, m: mine()}), {reliable: true}); } return null; }
      since ??= t; const here = on().filter(k => k !== s.seat); if (t - since < wait && !here.every(k => said.has(k) && said.get(k).r >= want)) return null;
      const all = new Map([[s.seat, mine()]]); for (const k of here) if (said.has(k)) all.set(k, said.get(k).m); const p = make(new Map([...all].sort((a, b) => a[0] - b[0]))), b = pack({r: want, p}); got(want, p); s.broadcast(b, {reliable: true}); return plan; }};
}

// ======================================================================================================================
// OPEN PLAY (14 Dec 2026): rooms without an account,
// a quick game, safe names, and pattern 3 for games where every player owns one thing on a shared road.
// Checked-against: ultra_net_server.mjs (GET /rooms lists lobby rooms that are not hidden and have a free seat; a room that
// that is open (14 Dec) and have a free seat; a player who joins an open game while it runs gets welcome, then launch) and
// kit/shell/online.mjs (the one lobby; it calls these).

// ---- names a player without an account may show: one of 24 picture words and two digits ("FROG 42"), never typed text ----
export const SAFE_WORDS = ['DOG', 'STAR', 'CAR', 'APPLE', 'CAT', 'FISH', 'SUN', 'MOON', 'TREE', 'HOUSE', 'BALL', 'BOAT',
  'BIRD', 'CAKE', 'HAT', 'KEY', 'BELL', 'HEART', 'FROG', 'KITE', 'LEAF', 'BUS', 'EGG', 'DUCK'];   // (the code pictures' words, kit/shell/pictures.mjs)
export const guestName = (n = Math.floor(Math.random() * 2400)) => SAFE_WORDS[Math.floor(n / 100) % 24] + ' ' + String(n % 100).padStart(2, '0');
/** the name to draw for another player in an open room: theirs if it is a guest name, else "PLAYER n" (typed text never shows) */
export const safeName = (name, seat = 0) => { const m = /^([A-Z]{3,5}) (\d\d)$/.exec(String(name || '')); return m && SAFE_WORDS.includes(m[1]) ? m[0] : 'PLAYER ' + (seat + 1); };
const safeRoom = r => r && ({...r, name: safeName(r.name, 0), players: (r.players || []).map(p => ({...p, name: safeName(p.name, p.seat)}))});

// ---- the relay's list of open rooms for one game and release (fullest first) ----
export const relayHttp = url => String(url || relayDefault()).replace(/^ws/, 'http').replace(/\/$/, '');
/** drivers connected in a listed room (a held seat whose driver has gone does not count) */
const onCount = r => (r.players || []).filter(p => p.on !== false).length;
export async function listRooms({url, game, ver, fetch: F = globalThis.fetch} = {}) {
  const r = await F(relayHttp(url) + '/rooms', {cache: 'no-store', signal: AbortSignal.timeout(4000)}); const j = await r.json();
  return (j.rooms || []).filter(x => (!game || x.game === game) && (!ver || x.ver === ver) && x.players.length < x.max)
    .sort((a, b) => onCount(b) - onCount(a) || b.players.length - a.players.length || (a.code < b.code ? -1 : 1));
}
/** joins the first listed room that answers, fullest first (the list carries no age); each room
 *  gets at most 3 s and all of them 4 s together, and a room that failed once is skipped for the rest of the visit (15 Dec 2026:
 *  a stale listed room held the park join 18 to 20 s, one 20 s retry window per room). -> session, or null: host your own. */
const failedRooms = new Set();
async function joinListed(rooms, o, t0, {roomMs = 3000, totalMs = 4000} = {}) {
  const end = t0 + totalMs;   // (the room list counts in the 4 s)
  for (const r of rooms) { if (failedRooms.has(r.code)) continue; const left = end - Date.now(); if (left < 400) break;
    try { return await openSession({...o, op: 'join', code: r.code, safeNames: true, tryMs: Math.min(roomMs, left)}); } catch (e) { failedRooms.add(r.code); } }
  return null;
}
/** a quick game: join the fullest open room of this game, or open one. opts as openSession, plus mode. -> session (s.quick = true) */
export async function quickSession(o = {}) {
  const t0 = Date.now(); let rooms = []; try { rooms = await listRooms(o); } catch (e) {}
  { const s = await joinListed(rooms, o, t0); if (s) { s.quick = true; return s; } }
  const s = await openSession({...o, op: 'host', hidden: false, safeNames: true}); s.quick = true; return s;   // (the lobby then starts it and opens it: launch, open)
}
/** an always-open session of one zone (o.mode), 15 Dec 2026: the relay puts this player where people are, or opens a new session; nobody
 *  hosts it. A relay without open sessions ("bad"): the same from the room list, where the first player's game makes the room. */
let oldRelay = false;
export async function zoneSession(o = {}) {
  const mark = s => { s.quick = false; s.zone = o.mode; return s; };
  const t0 = Date.now();   // (one 4 s budget for all of it: a relay that takes the open link and never answers gets 3 s, not 20)
  // (1.8.8: an open link that did not answer in time is asked once more before the list; the list only offers rooms with a driver
  //  connected, most first, so nobody lands alone in a room whose only driver has gone while a live park is running)
  for (let i = 0; i < 2 && !oldRelay; i++) try { return mark(await openSession({...o, op: 'open', safeNames: true, tryMs: 3000})); } catch (e) { if (e.message === 'bad') oldRelay = true; else if (e.message !== 'closed') throw e; }   // (asked once, not every time)
  let rooms = []; try { rooms = (await listRooms(o)).filter(r => r.mode === o.mode && r.code !== o.not && onCount(r) > 0); } catch (e) {}
  { const s = await joinListed(rooms, o, t0); if (s) return mark(s); }
  return mark(await openSession({...o, op: 'host', hidden: false, safeNames: true}));
}
/** real drivers connected in this game now: {online, zones: {zone: n}}, or null when the relay does not answer */
export async function onlineNow(o = {}) {
  const F = o.fetch || globalThis.fetch, base = relayHttp(o.url);
  try { const j = await (await F(base + '/rooms?game=' + encodeURIComponent(o.game), {cache: 'no-store', signal: AbortSignal.timeout(6000)})).json(); if (Number.isFinite(j.online)) return {online: Math.max(0, j.online | 0), zones: j.zones || {}};
    const out = {online: 0, zones: {}};   // (an older relay: the rooms it lists)
    for (const r of j.rooms || []) if (r.game === o.game) { const n = (r.players || []).filter(p => p.on !== false).length; out.online += n; out.zones[r.mode] = (out.zones[r.mode] || 0) + n; } return out; } catch (e) { return null; }
}
/** two players who both opened a quick room at the same moment end up alone: the one alone in the later room moves over.
 *  -> the room to move to, or null. Call every few seconds while s.quick && s.isHost && s.players.length === 1. */
export async function betterRoom(s, o = {}) {
  if (!s.quick || !s.isHost || s.players.length > 1) return null;
  try { const rooms = (await listRooms(o)).filter(r => r.code !== s.code); const r = rooms[0];
    return r && (r.players.length > 1 || r.code < s.code) ? r : null; } catch (e) { return null; }
}

// ---- pattern 3: every player owns its own thing (racing, drifting, free roam, flying: nothing is shared but the place) ----
// Each player sends its own state `rate` times a second straight to everyone (one hop through the relay, no wait for the
// host), stamped with the room clock. The host also sends the bots it drives in empty seats. Unreliable: the newest wins.
//   const ps = peerStates(s, {rate: 15, size: 23, write(view, off, id) {...}, read(id, view, off, sentAt, from) {...}})
//   ps.tick(dtMs, [s.seat, ...botIds])      // every frame
// Message: 0xA2 | f64 room time | u8 count | count x (u8 id, size bytes). A player may only speak for its own seat; the host
// may also speak for seats nobody sits in.
KIND.PEER = 0xA2;
/** the seat that drives the bots: the host while it is connected, else the lowest seat still connected (15 Dec 2026: a relay that
 *  does not pass the room on when its host leaves left the other drivers alone in an empty park; now the next driver takes the bots) */
export const botSeat = s => { const h = s.hostSeat || 0, on = (s.players || []).filter(p => p.on !== false).map(p => p.seat).sort((a, b) => a - b); return on.includes(h) || !on.length ? h : on[0]; };
export function peerStates(s, {rate = 15, size, write, read}) {
  const buf = new ArrayBuffer(10 + 9 * (1 + size)), dv = new DataView(buf), u8 = new Uint8Array(buf); let acc = 1e9, sent = 0, got = 0;
  const run = () => botSeat(s);   // (the seat that speaks for the bots)
  const off = s.on('message', (from, b) => {
    if (b[0] !== KIND.PEER || b.length < 10) return;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = v.getFloat64(1, true), n = v.getUint8(9); if (!Number.isFinite(t) || b.length < 10 + n * (1 + size)) return;
    const seated = from === run() ? new Set((s.players || []).filter(p => p.on !== false).map(p => p.seat)) : null; got++;
    for (let k = 0, o = 10; k < n; k++, o += 1 + size) { const id = v.getUint8(o);
      if (id === s.seat || (id !== from && (from !== run() || seated.has(id)))) continue;
      read(id, v, o + 1, t, from); } });
  return {get sent() { return sent; }, get received() { return got; }, stop: off, bytes: n => 10 + n * (1 + size),
    tick(dtMs, ids) { acc += dtMs; if (acc < 1000 / rate) return false; acc = Math.min(acc - 1000 / rate, 1000 / rate);
      const n = Math.min(ids.length, 9); dv.setUint8(0, KIND.PEER); dv.setFloat64(1, s.now(), true); dv.setUint8(9, n);
      let o = 10; for (let k = 0; k < n; k++) { dv.setUint8(o, ids[k]); write(dv, o + 1, ids[k]); o += 1 + size; }
      if (s.broadcast(u8.subarray(0, o), {reliable: false}) !== false) sent++; return true; }};
}

// ---- a remote car, drawn where it is NOW (interpolation, lag compensation, no pops) ----
// push(sentAt, {x, z, yaw, vx, vz, ...}, now): a report and the room time it was made. sample(now, dt): the state to draw.
// The reports are read a little in the past (long enough that one is always waiting: the link's delay, its jitter and one
// send gap), joined smoothly, then carried forward along the car's own arc by that same delay, so two cars side by side
// look side by side on both screens. The drawn car eases onto that answer and jumps only past `snap` metres.
export function createRemote({rate = 15, lead = 0.3, snap = 8, ease = 14, keep = 12} = {}) {
  const h = []; let lat = -1, dev = 0, shown = null, out = {}, lastNow = 0;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  return {hist: h, get delay() { return lat < 0 ? 0 : lat + 2 * dev + 1000 / rate; }, get latency() { return Math.max(0, lat); }, get last() { return h[h.length - 1] || null; },
    push(t, st, now) {
      if (h.length && t <= h[h.length - 1].t) return false;
      const age = Math.max(0, Math.min(2000, now - t)); if (lat < 0) lat = age; else { dev += (Math.abs(age - lat) - dev) * 0.1; lat += (age - lat) * 0.1; }
      h.push({t, s: st}); if (h.length > keep) h.shift(); return true; },
    sample(now, dt = 0) {
      if (!h.length) return null;
      const D = lat + 2 * dev + 1000 / rate, t = now - D; let b = h.length - 1; while (b > 0 && h[b - 1].t > t) b--;
      const B = h[b], A = h[b - 1]; let x, z, yaw, vx, vz, w = 0, src = B.s, late = 0;
      if (A && B.t > t) { const span = (B.t - A.t) || 1, k = Math.min(1, Math.max(0, (t - A.t) / span)), dy = wrap(B.s.yaw - A.s.yaw);
        x = A.s.x + (B.s.x - A.s.x) * k; z = A.s.z + (B.s.z - A.s.z) * k; yaw = A.s.yaw + dy * k; vx = A.s.vx + (B.s.vx - A.s.vx) * k; vz = A.s.vz + (B.s.vz - A.s.vz) * k; w = dy / (span / 1000); }
      else { x = B.s.x; z = B.s.z; yaw = B.s.yaw; vx = B.s.vx; vz = B.s.vz; late = Math.max(0, t - B.t) / 1000; if (A) w = wrap(B.s.yaw - A.s.yaw) / (((B.t - A.t) || 1) / 1000); }
      const T = Math.min(lead, D / 1000 + late), half = Math.max(-0.6, Math.min(0.6, w * T / 2)), c = Math.cos(half), sn = Math.sin(half);   // (forward along the arc the car is turning)
      const px = x + (vx * c + vz * sn) * T, pz = z + (vz * c - vx * sn) * T, pyaw = yaw + half * 2;
      const step = lastNow ? Math.min(0.1, Math.max(0, dt || (now - lastNow) / 1000)) : 0; lastNow = now;
      if (!shown) shown = {x: px, z: pz, yaw: pyaw}; else if (Math.hypot(px - shown.x, pz - shown.z) > snap) { shown.x = px; shown.z = pz; shown.yaw = pyaw; }
      else { const k = 1 - Math.exp(-ease * step); shown.x += vx * step; shown.z += vz * step; shown.x += (px - shown.x) * k; shown.z += (pz - shown.z) * k; shown.yaw += wrap(pyaw - shown.yaw) * k; }
      for (const k in src) out[k] = src[k]; out.x = shown.x; out.z = shown.z; out.yaw = shown.yaw; out.vx = vx; out.vz = vz; out.late = late > 0.4; return out; } };   // (one object per car, reused: nothing is made per frame)
}
