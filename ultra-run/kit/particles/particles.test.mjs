import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../template/vendor/three.module.min.js'
import {createParticles, PARTICLES_BUDGET} from './index.mjs'
const make = () => { const scene = new THREE.Scene(); return {scene, p: createParticles(THREE, scene, {pools: {smoke: {max: 480}, spark: {max: 200}, dust: {max: 200}, rain: {max: 600}}})} }
test('bad settings throw RangeError', () => {
  const sc = new THREE.Scene()
  assert.throws(() => createParticles(THREE, sc, {pools: {}}), RangeError)
  assert.throws(() => createParticles(THREE, sc, {pools: {a: {kind: 'smoke', max: 1}, b: {kind: 'dust', max: 1}, c: {kind: 'dust', max: 1}, d: {kind: 'dust', max: 1}, e: {kind: 'dust', max: 1}}}), RangeError)
  assert.throws(() => createParticles(THREE, sc, {pools: {smoke: {max: 1000}, dust: {max: 1000}, spark: {max: 100}}}), RangeError)
  assert.throws(() => createParticles(THREE, sc, {pools: {fire: {max: 10}}}), RangeError)
})
test('one draw a pool, 2 triangles a particle, full pools steal the oldest, dead ones leave', () => {
  const {scene, p} = make(); assert.equal(scene.children.length, 4)
  for (let i = 0; i < 700; i++) p.emit('smoke', 0, 0.3, 0, 1, 1, 0, 2, 0.3, 2, 0.5)
  p.update(1 / 60); assert.equal(p.pools.smoke.n, 480); assert.equal(p.pools.smoke.stolen, 220)
  assert.deepEqual(p.cost(), {draws: 1, triangles: 960})
  for (let i = 0; i < 200; i++) p.update(1 / 60); assert.equal(p.pools.smoke.n, 0); assert.equal(p.cost().draws, 0)
})
test('sparks fall, smoke rises', () => {
  const {p} = make(); p.emit('spark', 0, 5, 0, 0, 0, 0, 3); p.emit('smoke', 0, 1, 0, 0, 0, 0, 3)
  for (let i = 0; i < 30; i++) p.update(1 / 60)
  assert.ok(p.pools.spark.pos[1] < 4.5); assert.ok(p.pools.smoke.pos[1] > 1)
})
test('weather fills a field round the camera and follows it; the governor share cuts caps', () => {
  const {p} = make(), cam = {position: {x: 500, y: 2, z: -300}}
  p.weather('rain', 1); assert.equal(p.pools.rain.n, 600); p.update(1 / 60, cam)
  const P = p.pools.rain.iPos.array; for (let i = 0; i < 600; i++) assert.ok(Math.abs(P[i * 4] - 500) <= 15.01 && Math.abs(P[i * 4 + 2] + 300) <= 15.01)
  p.scale(0.5); assert.equal(p.pools.rain.n, 300); assert.equal(p.pools.smoke.cap, 240)
  assert.throws(() => p.weather('smoke', 1), RangeError)
})
// The cost is counted, not timed: a busy box stretches the clock, the reads and writes of the pools' own lists stay the same (so this cannot cry wolf).
test('budget: 4 full pools inside 4 draws and 4,000 triangles, at most 60 reads and writes a particle a frame, check throws when over', () => {
  const {p} = make(); p.weather('rain', 1); const work = {}, alive = {}
  const count = (n, a) => new Proxy(a, {get: (t, k) => { if (typeof k === 'string' && k >= '0' && k < ':') work[n]++; return Reflect.get(t, k, t) }, set: (t, k, v) => { work[n]++; t[k] = v; return true }})
  const run = n => { for (let f = 0; f < n; f++) { for (let k = 0; k < 8; k++) p.emit('smoke', k, 0.3, f * 0.1, 1, 1, 0, 3); p.emit('spark', 0, 1, 0, 2, 3, 0, 0.6); p.emit('dust', 0, 0, 0, 1, 0.3, 1, 1.5); p.update(1 / 60, {position: {x: 0, y: 0, z: f}}); for (const n in alive) alive[n] += p.pools[n].n } }
  run(600); const r = p.timing(); assert.ok(r.draws <= PARTICLES_BUDGET.draws && r.triangles <= PARTICLES_BUDGET.triangles)
  for (const n in p.pools) { const q = p.pools[n]; work[n] = alive[n] = 0; for (const k of ['pos', 'vel', 'age', 'life', 's0', 's1', 'a0']) q[k] = count(n, q[k]); for (const b of [q.iPos, q.iData]) b.array = count(n, b.array) }
  run(60); assert.ok(r.triangles / 2 > 1000, r.triangles / 2 + ' particles')
  for (const n in work) { const each = work[n] / alive[n]; assert.ok(each > 5 && each <= 60, `${n}: ${each.toFixed(1)} reads and writes a particle a frame`) }
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (c += 1)}, configurable: true, writable: true})
  try { const q = make().p; for (let f = 0; f < 700; f++) q.update(1 / 60); assert.throws(() => q.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
