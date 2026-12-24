// Checked-against: kit/particles/particles.test.mjs and kit/governor/governor.test.mjs (same node:test shape, best of 3
// rounds on a busy build box, a fake clock for the over-budget throw); kit/material/index.mjs is the code under test.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from '../template/vendor/three.module.min.js'
import {createLighting, checkPrecision, makeNormalTexture, MATERIAL_BUDGET} from './index.mjs'

test('bad settings throw RangeError; shaders keep one precision (M13)', () => {
  assert.throws(() => createLighting(null), RangeError)
  const rig = createLighting(THREE)
  assert.ok(checkPrecision(rig.shaders.vertex, rig.shaders.fragment))
  assert.throws(() => checkPrecision('void main(){}', 'precision mediump float; void main(){}'), RangeError)
  assert.throws(() => rig.addLight({radius: 0}), RangeError)
  assert.throws(() => rig.setAmbient([1, 2, 3]), RangeError)
  for (let i = 0; i < MATERIAL_BUDGET.materials; i++) rig.material()
  assert.throws(() => rig.material(), RangeError)
})
test('materials share the rig uniforms; defines follow the maps', () => {
  const rig = createLighting(THREE), nm = makeNormalTexture(THREE, {size: 32})
  const a = rig.material({color: 0xff0000}), b = rig.material({normalMap: nm}), c = rig.material({normalMap: nm, tangents: true, caustics: {texture: nm, box: new THREE.Vector4(), level: new THREE.Vector2()}})
  assert.equal(a.uniforms.uSunDir, b.uniforms.uSunDir); assert.equal(a.uniforms.uContact, c.uniforms.uContact)
  assert.ok(!('USE_NORMALMAP' in a.defines)); assert.ok('USE_NORMALMAP' in b.defines && !('HAS_TANGENT' in b.defines))
  assert.ok('HAS_TANGENT' in c.defines && 'USE_CAUSTICS' in c.defines)
  rig.setSun([0, 2, 0]); assert.equal(a.uniforms.uSunDir.value.y, 1)
})
test('the 2 strongest lights at the focus are used, far ones left out', () => {
  const rig = createLighting(THREE)
  rig.addLight({x: 50, y: 2, z: 0, radius: 5}); const near = rig.addLight({x: 1, y: 2, z: 0, radius: 6, intensity: 1})
  const mid = rig.addLight({x: 4, y: 2, z: 0, radius: 8, intensity: 0.8}); rig.addLight({x: 6, y: 2, z: 0, radius: 6, intensity: 0.2})
  assert.equal(rig.update({x: 0, y: 0, z: 0}), 2)
  const P = rig.uniforms.uLightPos.value
  assert.equal(P[0].x, near.x); assert.equal(P[1].x, mid.x); assert.ok(Math.abs(P[0].w - 1 / 6) < 1e-9)
  near.on = false; mid.on = false; rig.update({x: 0, y: 0, z: 0}); assert.equal(P[0].x, 6)
  assert.equal(P[1].y, -1e4)
})
test('contact shadows: the 8 nearest casters, leaned away from the sun, strength scales with the governor', () => {
  const rig = createLighting(THREE, {sun: {dir: [1, 1, 0]}})
  for (let i = 0; i < 12; i++) rig.addCaster({position: {x: i * 2, y: 1, z: 0}}, {radius: 0.5})
  rig.update({x: 0, y: 0, z: 0})
  const S = rig.uniforms.uContact.value
  assert.ok(S.every(v => v.y === 0.5)); const xs = S.map(v => v.x)
  assert.ok(xs[0] < 0, 'leans away from a sun at +x'); assert.ok(Math.max(...xs) < 15, 'nearest 8 only')
  rig.scale(0.5); assert.equal(rig.uniforms.uContactK.value, 0.5)
})
test('budget: 16 lights and 40 casters ranked under 0.02 ms a frame on the build computer; check throws when over', () => {
  let r = null
  for (let round = 0; round < 3 && !(r && r.msPerFrame <= MATERIAL_BUDGET.msPerFrame); round++) {
    const rig = createLighting(THREE)
    for (let i = 0; i < 16; i++) rig.addLight({x: i * 3, y: 2, z: i % 4, radius: 6})
    const cs = []; for (let i = 0; i < 40; i++) cs.push({position: {x: i, y: 0.8, z: (i * 7) % 11}})
    for (const c of cs) rig.addCaster(c)
    for (let f = 0; f < 3000; f++) { for (const c of cs) c.position.x += 0.01; rig.update({x: f * 0.01, y: 0, z: 3}) }
    r = rig.timing()
  }
  assert.ok(r.msPerFrame <= MATERIAL_BUDGET.msPerFrame, String(r.msPerFrame))
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (c += 1)}, configurable: true, writable: true})
  try { const s = createLighting(THREE); for (let i = 0; i < 700; i++) s.update(); assert.throws(() => s.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
