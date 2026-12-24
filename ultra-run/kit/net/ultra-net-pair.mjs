// Checked-against: kit/net/index.mjs openSession (the one client), ultra_net_server.mjs startRoomServer (the relay, also run
// in-process here) and net/net_pair_console.sh (the console pair proof, which this does not replace). 13 Dec 2026.
// THE TWO-CLIENT TEST every multiplayer game passes before ship (factory gate "mp"): two headless clients in one room,
// through a link with lag, jitter and loss, plus one dropped link that must rejoin its seat.
//   import {pair, until} from './kit/net/ultra-net-pair.mjs'
//   const {a, b, done} = await pair({game, ver, lag: 120, jitter: 30, loss: 0.05, url})   // a hosts, b joins
//   ... drive the game's net module with a and b ...  b._drop() cuts b's link; done() closes all
// With no url it starts a private relay on 127.0.0.1 (ultra-run/ultra_net_server.mjs, or the file in ULTRA_NET_SERVER).
// url 'wss://net.r36sgames.com' runs the same test through the cloud relay.
import {openSession} from './index.mjs';

export function lossyWebSocket({lag = 0, jitter = 0, loss = 0, seed = 7} = {}) {
  let r = seed >>> 0; const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  const delay = () => Math.max(0, lag / 2 + (rnd() * 2 - 1) * jitter);
  // only unreliable states (kinds 0xA1 and 0xA2, after the relay's 1-byte seat) are lost: everything else rides TCP
  const lossy = d => { if (typeof d === 'string') return false; const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength); return u.length > 1 && (u[1] === 0xA1 || u[1] === 0xA2); };
  return class extends WebSocket {
    constructor(u) { super(u); this._last = 0; this._lastSend = 0;
      this.addEventListener('message', e => { if (lossy(e.data) && rnd() < loss) return; const t = Math.max(this._last, performance.now() + delay()); this._last = t;
        setTimeout(() => this._onm && this._onm(e), Math.max(0, t - performance.now())); }); }
    set onmessage(f) { this._onm = f; } get onmessage() { return this._onm; }
    send(d) { if (lossy(d) && rnd() < loss) return; const t = Math.max(this._lastSend, performance.now() + delay()); this._lastSend = t;
      setTimeout(() => { if (this.readyState === 1) super.send(d); }, Math.max(0, t - performance.now())); } };
}

export async function pair({game = 'test', ver = '0', lag = 120, jitter = 30, loss = 0.05, url = '', players = 2} = {}) {
  let server = null;
  if (!url) { const p = process.env.ULTRA_NET_SERVER ? new URL('file://' + process.env.ULTRA_NET_SERVER.replace(/\\/g, '/')).href : new URL('../../ultra_net_server.mjs', import.meta.url).href;
    const {startRoomServer} = await import(p);
    const port = 47890 + Math.floor(Math.random() * 90);
    server = startRoomServer({port, bind: ['127.0.0.1'], maxPerIp: 16}); await server.ready; url = 'ws://127.0.0.1:' + port; }
  const a = await openSession({url, game, ver, op: 'host', name: 'HOST', max: players, WebSocket: lossyWebSocket({lag, jitter, loss})});
  const others = [];
  try { for (let i = 1; i < players; i++) others.push(await openSession({url, game, ver, op: 'join', code: a.code, name: 'P' + i, WebSocket: lossyWebSocket({lag, jitter, loss, seed: 7 + i})})); }
  catch (e) { a.close(); for (const o of others) o.close(); if (server) server.close(); throw new Error('room of ' + players + ': player ' + (others.length + 1) + ' could not join (' + e.message + ')'); }
  return {a, b: others[0], others, url, done() { a.close(); for (const o of others) o.close(); if (server) server.close(); }};
}

export const until = (f, ms = 8000, what = 'condition') => new Promise((res, rej) => { const t0 = Date.now();
  const k = () => { if (f()) return res(); if (Date.now() - t0 > ms) return rej(new Error('timed out waiting for ' + what)); setTimeout(k, 20); }; k(); });
