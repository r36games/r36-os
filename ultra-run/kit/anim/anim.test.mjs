import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../template/vendor/three.module.min.js'
import {STANDARD_RIG, mapRig, makeLocomotion, createBlender, createCrowd, ANIM_BUDGET} from './index.mjs'
const mixamo = ['Hips', 'Spine', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'].map(n => Object.assign(new THREE.Bone(), {name: 'mixamorig:' + n}))
test('the standard rig maps a Mixamo skeleton by name; a missing bone throws', () => {
  const rig = mapRig(mixamo); assert.equal(Object.keys(rig).length, 17); assert.equal(rig.upperLegL.name, 'mixamorig:LeftUpLeg'); assert.equal(rig.lowerArmR.name, 'mixamorig:RightForeArm')
  assert.throws(() => mapRig(mixamo.slice(0, 10)), RangeError)
})
test('blending: weights cross over the fade, at most 3 layers, stride rate matches ground speed, no T-pose', () => {
  const rig = mapRig(mixamo), b = createBlender(rig, makeLocomotion(), {fade: 0.25})
  b.move(0); b.update(1 / 60); assert.equal(b.current, 'idle')
  b.move(1.4); for (let i = 0; i < 6; i++) b.update(1 / 60); assert.equal(b.layers, 2)
  for (let i = 0; i < 30; i++) b.update(1 / 60); assert.equal(b.layers, 1); assert.equal(b.current, 'walk')
  b.move(2.1); assert.ok(Math.abs(b.rate - 1.5) < 1e-6)
  b.move(5); b.move(0.1); b.move(3); assert.ok(b.layers <= ANIM_BUDGET.layers)
  for (let i = 0; i < 20; i++) b.update(1 / 60)
  const q = rig.upperLegL.quaternion; assert.ok(Math.abs(q.length() - 1) < 1e-4); assert.ok(Math.abs(q.x) > 0.01)   /* moved, not bind pose */
  assert.throws(() => createBlender(rig, {bad: {duration: 1, keys: {tail: new Float32Array(5)}}}), RangeError)
})
test('crowd: 320 animated people in one draw inside 24,000 triangles; show() for the governor', () => {
  const scene = new THREE.Scene(), c = createCrowd(THREE, scene, {count: 320})
  assert.equal(scene.children.length, 1); assert.ok(c.triangles <= ANIM_BUDGET.crowdTriangles, String(c.triangles))
  for (let i = 0; i < 320; i++) c.set(i, i, 0, 0, i % 3 ? 1.4 : 0)
  c.update(1 / 60); assert.deepEqual(c.cost(), {draws: 1, triangles: c.triangles}); c.show(80); assert.equal(c.cost().triangles, c.triangles / 4)
  assert.throws(() => createCrowd(THREE, scene, {count: 400}), RangeError)
  c.checkBudget()
})
test('budget: a blended hero under 0.02 ms a frame on the build box; check throws when over', () => {
  let b = null
  for (let round = 0; round < 3 && !(b && b.timing().msPerFrame <= ANIM_BUDGET.msPerFrame); round++) {
    b = createBlender(mapRig(mixamo), makeLocomotion())
    for (let f = 0; f < 3000; f++) { b.move(2 + 2 * Math.sin(f / 100)); b.update(1 / 60) }
  }
  const r = b.checkBudget(); assert.ok(r.msPerFrame <= ANIM_BUDGET.msPerFrame, String(r.msPerFrame))
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (c += 1)}, configurable: true, writable: true})
  try { const q = createBlender(mapRig(mixamo), makeLocomotion()); q.move(1); for (let f = 0; f < 700; f++) q.update(1 / 60); assert.throws(() => q.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
