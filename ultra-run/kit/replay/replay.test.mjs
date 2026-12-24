// Checked-against: ultra-run/kit/* has no replay or ring-tape module; behaviour-qa "replay mismatch" checks input replay, not a viewer tape.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PoseTape} from './index.mjs'
const mk = (capacity = 4) => new PoseTape({capacity, fields: ['x', 'yaw', 'phase'], linear: ['x'], angles: ['yaw'], groups: {actors: ['id', 'x']}})
test('bad settings throw', () => {
  assert.throws(() => mk(1), RangeError)
  assert.throws(() => new PoseTape({capacity: 4, fields: ['x', 'x']}))
  assert.throws(() => new PoseTape({capacity: 4, fields: ['__proto__']}))
  assert.throws(() => new PoseTape({capacity: 4, fields: ['x'], linear: ['y']}))
})
test('empty tape reads null; nested, missing or non-finite fields refuse', () => {
  const t = mk()
  assert.equal(t.at(0), null); assert.equal(t.sample(0), null)
  assert.throws(() => t.record({x: NaN, yaw: 0, phase: 'a', actors: []}))
  assert.throws(() => t.record({x: 0, yaw: 0, phase: {}, actors: []}))
  assert.throws(() => t.record({x: 0, yaw: 0, phase: 'a'}))
  assert.equal(t.len, 0)
})
test('ring wraps, keeps the newest capacity frames, clamps reads', () => {
  const t = mk(4)
  for (let i = 0; i < 7; i++) t.record({x: i, yaw: 0, phase: 'p' + i, actors: [{id: i, x: i}]})
  assert.equal(t.len, 4)
  assert.deepEqual([0, 1, 2, 3].map(i => t.at(i).x), [3, 4, 5, 6])
  assert.equal(t.at(-5).x, 3); assert.equal(t.at(99).x, 6)
})
test('a failed record leaves the visible ring intact', () => {
  const t = mk(2)
  t.record({x: 1, yaw: 0, phase: 'a', actors: []}); t.record({x: 2, yaw: 0, phase: 'b', actors: []})
  assert.throws(() => t.record({x: 3, yaw: 0, phase: 'c', actors: [{id: 1}]}))
  assert.deepEqual([t.len, t.at(0).x, t.at(1).x], [2, 1, 2])
})
test('sample: linear lerp, yaw by the shortest arc across +-pi, discrete fields step, groups copied not shared', () => {
  const t = mk(4), live = [{id: 7, x: 1}]
  t.record({x: 0, yaw: 3.1, phase: 'air', actors: live})
  t.record({x: 2, yaw: -3.1, phase: 'land', actors: live})
  live[0].x = 99
  const s = t.sample(0.5, {})
  assert.equal(s.x, 1); assert.equal(s.phase, 'air')
  assert.ok(Math.abs(Math.abs(s.yaw) - Math.PI) < 0.05)
  assert.equal(t.at(0).actors[0].x, 1)
  assert.equal(t.sample(1).phase, 'land')
})
test('serialise round trip, and the 192 KB cap drops every other sample', async () => {
  const {serialiseTape, parseTape} = await import('./index.mjs')
  const t = mk(8); for (let i = 0; i < 6; i++) t.record({x: i, yaw: i / 10, phase: 'p' + i, actors: [{id: 'a', x: i * 2}]})
  const back = parseTape(serialiseTape(t))
  assert.equal(back.len, 6); assert.deepEqual(back.at(5), t.at(5)); assert.equal(back.at(2).actors[0].x, 4)
  const big = new PoseTape({capacity: 20000, fields: ['x', 'y'], linear: ['x', 'y']}); for (let i = 0; i < 20000; i++) big.record({x: i * 1.234567, y: -i * 7.654321})
  const s = serialiseTape(big); assert.ok(s.length <= 192 * 1024); const p = parseTape(s)
  assert.ok(p.len < 20000 && p.len > 2000); assert.equal(p.at(0).x, 0); assert.equal(p.at(1).x, big.at(2 ** Math.log2(20000 / p.len)).x)
})
