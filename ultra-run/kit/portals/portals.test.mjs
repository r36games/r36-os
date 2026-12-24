// Checked-against: kit/particles/particles.test.mjs and kit/governor/governor.test.mjs (same node:test shape, best of 3
// rounds on a busy build box, a fake clock for the over-budget throw); kit/portals/index.mjs is the code under test.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../template/vendor/three.module.min.js'
import {createPortals, PORTALS_BUDGET} from './index.mjs'

// An L of rooms, 3 m high: A [0,10] x [0,6], B [10,20] x [0,6], C [10,20] x [6,16] (C is round the corner from A),
// D [20,30] x [0,6] past B. Doorways 2 m wide, 2.2 m high.
const door = (x0, z0, x1, z1) => [[x0, 0, z0], [x1, 0, z1], [x1, 2.2, z1], [x0, 2.2, z0]]
const level = () => createPortals({
  cells: [{name: 'A', min: [0, 0, 0], max: [10, 3, 6]}, {name: 'B', min: [10, 0, 0], max: [20, 3, 6]}, {name: 'C', min: [10, 0, 6], max: [20, 3, 16]}, {name: 'D', min: [20, 0, 0], max: [30, 3, 6]}],
  portals: [{a: 0, b: 1, verts: door(10, 2, 10, 4)}, {a: 1, b: 2, verts: door(14, 6, 16, 6)}, {a: 1, b: 3, verts: door(20, 2, 20, 4)}]})
const cam = (x, z, tx, tz, fov = 70) => { const c = new THREE.PerspectiveCamera(fov, 1, 0.05, 200); c.position.set(x, 1.6, z); c.lookAt(tx, 1.6, tz); c.updateMatrixWorld(); return c }
const seen = p => p.cells.filter(c => c.seen).map(c => c.name).join('')

test('bad settings throw RangeError', () => {
  assert.throws(() => createPortals({cells: []}), RangeError)
  assert.throws(() => createPortals({cells: [{min: [0, 0, 0], max: [0, 1, 1]}]}), RangeError)
  assert.throws(() => createPortals({cells: [{min: [0, 0, 0], max: [1, 1, 1]}], portals: [{a: 0, b: 0, verts: door(0, 0, 1, 0)}]}), RangeError)
  assert.throws(() => createPortals({cells: [{min: [0, 0, 0], max: [1, 1, 1]}, {min: [1, 0, 0], max: [2, 1, 1]}], portals: [{a: 0, b: 1, verts: [[0, 0, 0]]}]}), RangeError)
  assert.throws(() => level().setOpen(9, true), RangeError)
})
test('looking down the corridor sees A, B and D; C round the corner is hidden; behind the camera only A', () => {
  const p = level()
  p.update(cam(2, 3, 30, 3)); assert.equal(seen(p), 'ABD')
  assert.equal(p.cameraCell, 0)
  p.update(cam(8, 3, -10, 3)); assert.equal(seen(p), 'A')
})
test('from inside B, looking at the door to C, C is seen; closing the door hides it; objects follow their cell', () => {
  const p = level(), box = {visible: true, position: new THREE.Vector3(15, 1, 12)}, still = {visible: true}
  p.place(box); p.add(3, still)
  p.update(cam(15, 2, 15, 12)); assert.ok(seen(p).includes('C')); assert.equal(box.visible, true); assert.equal(still.visible, false)
  p.setOpen(1, false); p.update(cam(15, 2, 15, 12)); assert.ok(!seen(p).includes('C')); assert.equal(box.visible, false)
  const sc = p.scissor(1, 720, 720); assert.ok(sc[2] > 0 && sc[3] > 0)
})
test('standing in a doorway still sees both rooms (corners behind the camera)', () => {
  const p = level(); p.update(cam(10.01, 3, 30, 3, 90)); assert.ok(seen(p).startsWith('AB'))
})
test('the baked PVS holds every cell the flood saw, and the PVS path gives the same answer here', () => {
  const p = level(); p.bakePVS({samples: 3})
  assert.ok(p.potentiallyVisible(0, 1) && p.potentiallyVisible(1, 2))
  let s = 7
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let k = 0; k < 200; k++) {
    const x = r() * 30, z = r() * 6, a = r() * Math.PI * 2, c = cam(x, z, x + Math.cos(a) * 10, z + Math.sin(a) * 10)
    p.update(c); const fl = p.cells.filter(q => q.seen).map(q => q.i), from = p.cameraCell
    for (const o of fl) assert.ok(p.potentiallyVisible(from, o), `pvs misses ${o} from ${from}`)
    p.update(c, {pvs: true}); for (const o of fl) assert.ok(p.cells[o].seen, `pvs path lost ${o}`)
  }
})
test('budget: a 12 x 12 grid of rooms under 0.03 ms a frame on the build computer; check throws when over', () => {
  const N = 12, cells = [], portals = []
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cells.push({min: [i * 8, 0, j * 8], max: [i * 8 + 8, 3, j * 8 + 8]})
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (i < N - 1) portals.push({a: j * N + i, b: j * N + i + 1, verts: door(i * 8 + 8, j * 8 + 3, i * 8 + 8, j * 8 + 5)})
    if (j < N - 1) portals.push({a: j * N + i, b: (j + 1) * N + i, verts: door(i * 8 + 3, j * 8 + 8, i * 8 + 5, j * 8 + 8)})
  }
  let r = null
  for (let round = 0; round < 3 && !(r && r.msPerFrame <= PORTALS_BUDGET.msPerFrame); round++) {
    const p = createPortals({cells, portals}), c = new THREE.PerspectiveCamera(70, 1, 0.05, 300)
    for (let f = 0; f < 3000; f++) { const a = f * 0.01; c.position.set(48 + Math.cos(a) * 30, 1.6, 48 + Math.sin(a) * 30); c.lookAt(48 + Math.cos(a + 1.5) * 40, 1.6, 48 + Math.sin(a + 1.5) * 40); p.update(c) }
    r = p.timing()
  }
  assert.ok(r.msPerFrame <= PORTALS_BUDGET.msPerFrame, String(r.msPerFrame)); assert.ok(r.visitsMax <= PORTALS_BUDGET.visits)
  const real = globalThis.performance; let k = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (k += 1)}, configurable: true, writable: true})
  try { const p = level(), c = cam(2, 3, 30, 3); for (let i = 0; i < 700; i++) p.update(c); assert.throws(() => p.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
