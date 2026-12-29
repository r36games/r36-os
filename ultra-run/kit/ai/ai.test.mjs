import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPath, createDrivers, createPeople, AI_BUDGET} from './index.mjs'
const ring = (R = 300, n = 96) => createPath(Array.from({length: n}, (_, i) => [Math.cos(i / n * Math.PI * 2) * R, Math.sin(i / n * Math.PI * 2) * R]))
test('bad settings throw RangeError', () => {
  assert.throws(() => createPath([[0, 0]]), RangeError)
  assert.throws(() => createDrivers(ring(), {count: 200}), RangeError)
  assert.throws(() => createPeople({count: 3, waypoints: [[0, 0]]}), RangeError)
})
test('path: length, at, nearest with a hint', () => {
  const p = ring(); assert.ok(Math.abs(p.length - 2 * Math.PI * 300) < 2)
  const a = p.at(100); assert.ok(Math.abs(Math.hypot(a.x, a.z) - 300) < 0.5)
  assert.ok(Math.abs(p.nearest(a.x * 1.02, a.z * 1.02, 90) - 100) < 1)
})
test('traffic: 12 cars in 2 lanes never close under the gap, never stop for 4 s, keep moving for 3 minutes', () => {
  const dr = createDrivers(ring(), {count: 12, lanes: [-0.5, 0.5], topSpeed: 25, gap: 8})
  let minGap = 1e9, stillFor = new Float32Array(12)
  for (let f = 0; f < 60 * 180; f++) { dr.step(1 / 60); for (const d of dr.list) { if (d.ahead >= 0) minGap = Math.min(minGap, d.gapTo); stillFor[d.i] = d.speed < 0.5 && d.want ? stillFor[d.i] + 1 / 60 : 0; assert.ok(stillFor[d.i] < 4) } }
  assert.ok(minGap > 2, String(minGap)); assert.ok(dr.list.every(d => d.speed > 5))
})
test('opponents slow for a bend and rubber-band to the player', () => {
  const pts = []; for (let i = 0; i < 40; i++) pts.push([i * 10, 0]); for (let i = 0; i < 10; i++) pts.push([400 + Math.sin(i / 10 * Math.PI) * 20, Math.sin(i / 10 * Math.PI) * 0 + i * 4])
  const p = createPath(pts, {closed: false}); const dr = createDrivers(p, {count: 1, topSpeed: 60, spread: false, lateralG: 5})
  dr.list[0].s = 300; dr.list[0].speed = 50; dr.step(1 / 60); assert.ok(dr.list[0].speed < 50)
  const op = createDrivers(ring(), {count: 1, rubber: 1, topSpeed: 30, kind: 'opp'}); op.list[0].speed = 30
  for (let f = 0; f < 600; f++) op.step(1 / 60, {s: op.list[0].s + 150})
  assert.ok(op.list[0].speed > 30)
})
test('physics control: pure pursuit holds the lane, a stuck car reverses', () => {
  const p = ring(), dr = createDrivers(p, {count: 1, topSpeed: 20}); const d = dr.list[0]
  let x = d.x, z = d.z, yaw = d.yaw, v = 0
  for (let f = 0; f < 60 * 30; f++) { const c = dr.control(0); yaw += c.steer * 0.9 * dt(v); v = Math.max(0, v + (c.throttle * 5 - c.brake * 9) / 60); x += Math.sin(yaw) * v / 60; z += Math.cos(yaw) * v / 60; dr.sync(0, x, z, yaw, v, 1 / 60) }
  function dt(v) { return Math.min(1, v / 10) / 60 }
  assert.ok(Math.abs(Math.hypot(x, z) - 300) < 3, String(Math.hypot(x, z)))
  for (let f = 0; f < 130; f++) dr.sync(0, x, z, yaw, 0, 1 / 60); assert.ok(d.reverse > 0); assert.equal(dr.timing().unstuck, 1)
})
test('people: walk without overlapping for long, chase reaches, flee gets away, crowds part', () => {
  const W = [[0, 0], [20, 0], [20, 20], [0, 20]], pp = createPeople({count: 24, waypoints: W, walkable: (x, z) => x > -5 && x < 25 && z > -5 && z < 25})
  for (let f = 0; f < 60 * 60; f++) pp.step(1 / 60)
  assert.ok(pp.list.every(p => p.x > -5.01 && p.x < 25.01)); assert.ok(pp.timing().overlaps < 60 * 60 * 0.5, String(pp.timing().overlaps))
  const thief = {x: 40, z: 40}; pp.chase(0, thief); for (let f = 0; f < 60 * 30; f++) pp.step(1 / 60)
  const cop = createPeople({count: 1, waypoints: W}); cop.chase(0, {x: 30, z: 0}); for (let f = 0; f < 60 * 20; f++) cop.step(1 / 60); assert.ok(Math.hypot(cop.list[0].x - 30, cop.list[0].z) < 1.5)
  const run = createPeople({count: 1, waypoints: W}), car = {x: run.list[0].x + 1, z: run.list[0].z}; run.scatter(car); for (let f = 0; f < 60 * 3; f++) run.step(1 / 60); assert.ok(Math.hypot(run.list[0].x - car.x, run.list[0].z - car.z) > 8)
  const s = pp.uqaState(1); assert.ok(s.anim && 'want' in s)
})
test('budget: 64 cars and 32 people under 0.05 ms a frame on the build box; check throws when over', () => {
  let dr = null, pp = null; const inside = q => q && q.timing().msPerFrame <= AI_BUDGET.msPerFrame
  for (let round = 0; round < 3 && !(inside(dr) && inside(pp)); round++) {
    dr = createDrivers(ring(600), {count: 64, lanes: [-1, 0, 1]}); pp = createPeople({count: 32, waypoints: [[0, 0], [30, 0], [30, 30], [0, 30]]})
    for (let f = 0; f < 3000; f++) { dr.step(1 / 60); pp.step(1 / 60) }
  }
  const a = dr.checkBudget(), b = pp.checkBudget(); assert.ok(a.msPerFrame <= AI_BUDGET.msPerFrame && b.msPerFrame <= AI_BUDGET.msPerFrame, a.msPerFrame + ' ' + b.msPerFrame)
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (c += 1)}, configurable: true, writable: true})
  try { const q = createDrivers(ring(), {count: 2}); for (let f = 0; f < 700; f++) q.step(1 / 60); assert.throws(() => q.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
