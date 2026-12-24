// Checked-against: kit/particles/particles.test.mjs and kit/governor/governor.test.mjs (same node:test shape, best of 3
// rounds on a busy build box, a fake clock for the over-budget throw); kit/water/index.mjs is the code under test.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../template/vendor/three.module.min.js'
import {createWater, WATER_BUDGET} from './index.mjs'

const cam = (x, y, z, tx, tz) => { const c = new THREE.PerspectiveCamera(60, 1, 0.1, 200); c.position.set(x, y, z); c.lookAt(tx, 0, tz); c.updateMatrixWorld(); return c }

test('bad settings throw RangeError', () => {
  const sc = new THREE.Scene()
  assert.throws(() => createWater(THREE, null), RangeError)
  assert.throws(() => createWater(THREE, sc, {cells: 16}), RangeError)
  assert.throws(() => createWater(THREE, sc, {cells: 128}), RangeError)
  assert.throws(() => createWater(THREE, sc, {segments: 64}), RangeError)
  assert.throws(() => createWater(THREE, sc, {sizeX: 0}), RangeError)
})
test('a drop makes a ring that spreads, loses height and stays inside the shore', () => {
  const sc = new THREE.Scene(), w = createWater(THREE, sc, {sizeX: 16, sizeZ: 16, cells: 48}), c = cam(0, 6, 10, 0, 0)
  assert.ok(w.drop(0, 0, 1, 0.3)); assert.equal(w.drop(100, 0), false)
  const k = 24 * 48 + 24, h0 = w.heights[k]; assert.ok(h0 > 0.25)
  for (let f = 0; f < 30; f++) w.update(1 / 60, c)
  assert.ok(w.steps >= 19 && w.steps <= 21, `40 Hz fixed steps: ${w.steps}`)
  const ringAt = r => w.heights[24 * 48 + 24 + r]
  assert.ok(Math.abs(w.heights[k]) < h0, 'centre fell'); assert.ok(Math.abs(ringAt(8)) > 1e-4, 'the ring reached 8 cells out')
  for (let f = 0; f < 600; f++) w.update(1 / 60, c)
  let mx = 0; for (const v of w.heights) mx = Math.max(mx, Math.abs(v)); assert.ok(mx < h0 * 0.35, `damped: ${mx}`)
  assert.ok(w.heights[0] === 0 && w.heights[47] === 0, 'shore stays still')
})
test('texture: normals point away from a bump, caustics bright on the crest', () => {
  const sc = new THREE.Scene(), w = createWater(THREE, sc, {cells: 32}), c = cam(0, 6, 10, 0, 0)
  w.drop(0, 0, 2, 0.2); w.update(1 / 40 + 1e-6, c)
  const d = w.texture.image.data, at = (i, j) => (j * 32 + i) * 4
  assert.ok(d[at(13, 16)] < 128 && d[at(19, 16)] > 128, 'x slope either side of the bump')
  assert.ok(d[at(16, 16) + 2] > d[at(16, 16 + 5) + 2] || d[at(16, 16) + 2] > 64, 'brighter caustic at the crest')
  assert.ok(w.heightAt(0, 0) > 0)
})
test('pauses 5 s after leaving view, restarts on a drop; one draw; governor share scales caustics', () => {
  const sc = new THREE.Scene(), w = createWater(THREE, sc, {x: 0, z: 0}), away = cam(0, 2, 60, 0, 200)
  for (let f = 0; f < 320; f++) w.update(1 / 60, away)
  assert.equal(w.paused, true); const s = w.steps; w.update(1 / 60, away); assert.equal(w.steps, s)
  w.drop(0, 0); w.update(1 / 30, away); assert.ok(w.steps > s)
  assert.deepEqual(w.cost(), {draws: 1, triangles: 2048}); w.scale(0); assert.equal(w.caustics.level.y, 0)
})
test('budget: 48 cells at 40 Hz under 0.08 ms a frame on the build computer; check throws when over', () => {
  let r = null
  for (let round = 0; round < 3 && !(r && r.msPerFrame <= WATER_BUDGET.msPerFrame); round++) {
    const sc = new THREE.Scene(), w = createWater(THREE, sc, {cells: 48}), c = cam(0, 6, 10, 0, 0)
    for (let f = 0; f < 2400; f++) { if (f % 20 === 0) w.drop(Math.sin(f) * 5, Math.cos(f) * 5, 0.8, 0.1); w.update(1 / 60, c) }
    r = w.timing()
  }
  assert.ok(r.msPerFrame <= WATER_BUDGET.msPerFrame, String(r.msPerFrame))
  const real = globalThis.performance; let k = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (k += 1)}, configurable: true, writable: true})
  try { const w = createWater(THREE, new THREE.Scene()); for (let i = 0; i < 700; i++) w.update(1 / 60); assert.throws(() => w.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
