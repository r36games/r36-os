// Checked-against: ultra_net_server.mjs (/live and /live/poke, added 18 Dec), ultra_sync.mjs liveLine (the console's client: it
// connects to /live?device=&t=<token> and syncs on "sync"), the site's pokeLive (api/account/[action].js: POST /live/poke {device},
// x-live-key). The relay's live line, end to end on loopback.   node --test ultra-run/ultra_live_relay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {startRoomServer, siteDevice} from './ultra_net_server.mjs';
import {liveLine} from './ultra_sync.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const asked = [], srv = startRoomServer({port: 0, bind: ['127.0.0.1'], liveKey: 'test-poke-key', liveCheck: async t => (asked.push(t), 0) || t === 'good-token' ? 'dev-a' : t === 'other' ? 'dev-b' : Promise.reject(new Error('no'))});
await srv.ready;
const port = srv.port || (srv.server && srv.server.address().port), base = 'http://127.0.0.1:' + port;
const poke = (device, key = 'test-poke-key') => fetch(base + '/live/poke', {method: 'POST', headers: {'content-type': 'application/json', 'x-live-key': key}, body: JSON.stringify({device})});

test('a console holding /live gets "sync" when the site pokes it; a wrong key, a token for another console and an unknown token get nothing', async () => {
  let pokes = 0; const L = liveLine({url: 'ws://127.0.0.1:' + port + '/live', token: 'good-token', device: 'dev-a', onPoke: () => { pokes++; }});
  await sleep(300);
  assert.equal((await poke('dev-a', 'wrong-key-wrong-k')).status, 403);
  const r = await poke('dev-a'); assert.equal(r.status, 200); assert.equal((await r.json()).sent, 1);
  await sleep(200); assert.equal(pokes, 1, 'the console synced once');
  assert.equal((await (await poke('dev-zz')).json()).sent, 0, 'nobody on that line');
  let other = 0; const M = liveLine({url: 'ws://127.0.0.1:' + port + '/live', token: 'other', device: 'dev-a', onPoke: () => { other++; }});
  await sleep(300); await poke('dev-a'); await sleep(200);
  assert.equal(other, 0, 'a token for another console is refused'); assert.equal(pokes, 2);
  L.stop(); M.stop();
});
test('a key the website does not take: each try waits twice as long, and the slow look takes over', async () => { let looks = 0; asked.length = 0; const L = liveLine({url: 'ws://127.0.0.1:' + port + '/live', token: 'nobody', device: 'dev-a', onPoke: () => {}, fallback: () => { looks++; return {stop() {}}; }});
  await sleep(8500); L.stop(); assert.equal(asked.filter(t => t === 'nobody').length, 4, 'at 0, 1, 3 and 7 s; it was every second'); assert.equal(looks, 1); });
test('the relay asks the website once an hour whose key it is, after a no every five minutes', async () => { let t = 0, n = 0, say = async () => 'dev-a'; const ask = () => { n++; return say(); }, now = () => t, who = k => siteDevice(k, ask, now).catch(() => 'no');
  for (let i = 0; i < 50; i++) assert.equal(await who('k1'), 'dev-a'); assert.equal(n, 1); t = 3601e3; await who('k1'); assert.equal(n, 2); say = async () => { throw new Error('503'); }; for (let i = 0; i < 50; i++) assert.equal(await who('k2'), 'no'); assert.equal(n, 3); t += 301e3; say = async () => 'dev-b'; assert.equal(await who('k2'), 'dev-b'); assert.equal(n, 4); });
test.after(() => { try { srv.close ? srv.close() : srv.server.close(); } catch {} setTimeout(() => process.exit(0), 100).unref(); });
