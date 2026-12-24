// Checked-against: mp.test.mjs (two players online, no bots). 19 Dec 2026.   node --test solo.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import {newCar, stepCar, bump, stepBots} from './bumper-rules.mjs';
const D = 1 / 60, drivers = {'hands off': () => [0, 0], 'holds forward': () => [0, 1], 'weaves': t => [Math.sin(t * 2), 1]};
for (const [n, f] of Object.entries(drivers)) test('three minutes alone, ' + n + ': the bots stay apart and the bumps keep coming', () => { const me = newCar(0), b = [1, 2, 3].map(newCar); let last = -9, piled = 0; const third = [0, 0, 0];
  for (let i = 0; i < 10800; i++) { const t = i * D; stepCar(me, ...f(t), D); stepBots(me, b, D); for (const o of b) if (bump(me, o, true) && t - last > .5) { last = t; third[Math.floor(i / 3600)]++; }
    if (b.every(o => Math.hypot(o.x - b[0].x, o.z - b[0].z) < 1.5)) piled++; }
  assert.equal(piled, 0); assert.ok(third.every(x => x >= 5), 'bumps in each minute: ' + third); });
