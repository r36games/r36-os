// Checked-against: kit/net/ultra-net-pair.mjs lossyWebSocket (lag, jitter and loss inside Node clients only: a browser
// page cannot use it) and ultra_net_server.mjs (the relay this stands in front of). 14 Dec 2026.
// A SLOW LINK FOR BROWSER TESTS: a TCP proxy in front of a relay that holds every chunk for lag/2 each way (plus or minus
// jitter) and, for a share of chunks, stalls that direction for a retransmit time, which is what a lost packet does to a
// WebSocket. Order is always kept. No dependencies.
//   node lag-proxy.mjs --listen=47911 --to=127.0.0.1:47810 --lag=100 --jitter=15 --loss=0.02 [--rto=220]
//   import {startLagProxy} from './lag-proxy.mjs'; const p = await startLagProxy({listen, to, lag, jitter, loss}); p.close()
import net from 'node:net';

export function startLagProxy({listen, to, lag = 100, jitter = 0, loss = 0, rto = 220, host = '127.0.0.1', seed = 11} = {}) {
  const [th, tp] = String(to).split(':'); let r = seed >>> 0; const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
  const stats = {conns: 0, chunks: 0, stalls: 0};
  const pipe = (from, dest) => { let last = 0;
    from.on('data', d => { stats.chunks++; let at = performance.now() + Math.max(0, lag / 2 + (rnd() * 2 - 1) * jitter);
      if (rnd() < loss) { at += rto; stats.stalls++; } at = Math.max(at, last + 0.01); last = at;
      setTimeout(() => { if (!dest.destroyed) dest.write(d); }, at - performance.now()); });
    from.on('close', () => setTimeout(() => dest.destroy(), lag)); from.on('error', () => dest.destroy()); };
  const server = net.createServer(c => { stats.conns++; c.setNoDelay(true); const u = net.connect({host: th, port: +tp}); u.setNoDelay(true); pipe(c, u); pipe(u, c); });
  return new Promise((res, rej) => { server.once('error', rej); server.listen(listen, host, () => res({stats, port: listen, close: () => server.close()})); });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const A = Object.fromEntries(process.argv.slice(2).map(a => /^--([a-z]+)=(.*)$/.exec(a)).filter(Boolean).map(m => [m[1], m[2]]));
  startLagProxy({listen: +A.listen, to: A.to, lag: +A.lag || 0, jitter: +A.jitter || 0, loss: +A.loss || 0, rto: +A.rto || 220})
    .then(() => console.log(`lag proxy on ${A.listen} -> ${A.to}: ${A.lag || 0} ms, jitter ${A.jitter || 0} ms, loss ${A.loss || 0}`), e => { console.error(e.message); process.exit(1); });
}
