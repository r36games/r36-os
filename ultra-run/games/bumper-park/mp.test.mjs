// Checked-against: shell/ultra-net-pair.mjs (the kit's two-client test), bumper-net.mjs and bumper-rules.mjs. 13 Dec 2026.
// BUMPER PARK two-client test (factory gate "mp"): host and player through 120 ms lag, 30 ms jitter and 5 % loss.
//   node --test mp.test.mjs            (ULTRA_NET_URL=wss://net.r36sgames.com runs it through the cloud relay)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pair, until} from './shell/ultra-net-pair.mjs';
import {createBumperNet} from './bumper-net.mjs';
import * as rules from './bumper-rules.mjs';

test('two players: the host runs every car, the player sees it, its own car agrees with the host, and a drop rejoins', async () => {
  const {a, b, done} = await pair({game: 'bumper-park', ver: '1', lag: 120, jitter: 30, loss: 0.05, url: process.env.ULTRA_NET_URL || ''});
  // (bots parked for this check: a bot that keeps pushing your car moves it by its speed times the lag, which no prediction can know)
  const still = {...rules, botInput: () => ({steer: 0, throttle: 0})};
  const H = createBumperNet(a, still), P = createBumperNet(b, still);
  const run = async (ms, pin) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { for (let i = 0; i < 3; i++) { H.step(1 / 60, {steer: 0, throttle: 0.3}); P.step(1 / 60, pin); } await new Promise(r => setTimeout(r, 50)); } };
  try {
    await run(4000, {steer: 0.6, throttle: 1}); const moved = Math.hypot(H.cars()[1].x - rules.newCar(1).x, H.cars()[1].z - rules.newCar(1).z);
    await run(2500, {steer: 0, throttle: 0});   // (stick let go: the prediction and the host must come to the same place)
    await until(() => P.received > 30, 3000, 'snapshots');
    const hc = H.cars(), pc = P.cars();
    const own = Math.hypot(hc[1].x - pc[1].x, hc[1].z - pc[1].z), bot = Math.hypot(hc[2].x - pc[2].x, hc[2].z - pc[2].z);
    console.log(`  snapshots sent ${H.sent}, received ${P.received}; player car off the host's by ${own.toFixed(2)} m, a bot by ${bot.toFixed(2)} m, ping ${b.ping} ms`);
    assert.ok(moved > 2, 'the host moved the player car from its stick');
    assert.ok(own < 0.5, 'own car settles within 0.5 m of the host'); assert.ok(bot < 4, 'bot drawn within 4 m (100 ms behind)');
    let back = 0; b.on('back', () => back++); b._drop();
    const t0 = Date.now(); while (!back && Date.now() - t0 < 15000) await run(200, {steer: 0, throttle: 0});
    assert.equal(back, 1); assert.equal(b.seat, 1); const r0 = P.received; await run(1500, {steer: 0, throttle: 0}); assert.ok(P.received > r0 + 10, 'snapshots again after rejoin');
  } finally { done(); }
});
