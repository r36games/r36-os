import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCamera,createBudget,trackRange,span,detail} from './index.mjs'
import {createTrack} from '../track/index.mjs'
test('camera follows a road and rejects objects behind or beside it',()=>{
  const c=createCamera()
  const eye=c.follow(createTrack(),{z:27,x:-.3,kick:0,jump:1},640,480)
  assert.ok(Object.values(eye).every(Number.isFinite))
  assert.ok(c.project(0,0,0,0,0,300,.5,720,720).every(Number.isFinite))
  assert.ok(c.visible(0,0,10))
  assert.ok(!c.visible(0,0,-5)&&!c.visible(90,0,10))
  assert.deepEqual([0,32,80].map(d=>detail(d)),['near','far','culled'])
})
test('ranges include partial sections and clamp at either end',()=>{
  assert.deepEqual(span(0,1,3,-4,-1),[0,0])
  const w={origin:-2,step:2,mark:[0,3,12,18]}
  assert.deepEqual(trackRange(w,1,1,1.1),{offset:3,count:15})
  assert.deepEqual(trackRange(w,300),{offset:18,count:0})
})
test('both limits hold independently',()=>{
  const b=createBudget()
  assert.ok(b.take(69000));assert.ok(!b.take(1))
  b.reset()
  for(let i=0;i<30;i++)assert.ok(b.take(100))
  assert.ok(!b.take(1));assert.equal(b.triangles,3000)
  assert.throws(()=>createBudget({draws:31}),RangeError)
})

test('reserve all six overlay draws, including both triangles per quad',()=>{
  const scene=createBudget({draws:24,triangles:68988})
  for(let i=0;i<24;i++)assert.ok(scene.take(100))
  assert.equal(scene.take(1),false)
  scene.reset()
  assert.ok(scene.take(68988))
  assert.equal(scene.take(1),false)
  assert.equal(scene.draws,1)
  assert.equal(scene.triangles,68988)
  assert.throws(()=>createBudget({triangles:69001}),RangeError)
})
