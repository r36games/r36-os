import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createTrack} from './index.mjs'
test('analytic derivatives, launch, landing and guide line',()=>{
  const t=createTrack({ramps:[120],pads:[[24,-3]],lanes:[0,1,-1]})
  for(let z=0;z<t.length;z+=2){
    for(const [f,d] of [[t.road,t.slope],[t.rise,t.grade]])
      assert.ok(Math.abs((f(z+.001)-f(z-.001))/.002-d(z))<1e-6)
    assert.ok(t.wide(z)>=1)
  }
  assert.equal(t.height(113),0)
  assert.ok(t.height(120)>1&&t.height(128)>1.8)
  assert.equal(t.height(146),0)
  assert.ok(Math.abs(t.trail(24)+3)<1e-12)
  assert.equal(t.trail(10000),-3.25)
})
test('deterministic geometry, mirrored bands and section offsets',()=>{
  function generate(seed){
    let n=0
    const props=[],t=createTrack({length:12,before:0,after:0,seed})
    const world=t.buildWorld({indexCount:()=>n,bands:[{from:2,to:3,mirror:true,color:1}],
      emit(a,b,c,d){assert.ok(a.concat(b,c,d).every(Number.isFinite));n+=6},
      decorate({rng}){props.push(rng())}})
    assert.deepEqual([...world.mark],[0,12,24,36,48,60,72])
    return props
  }
  assert.deepEqual(generate(4),generate(4))
  assert.notDeepEqual(generate(4),generate(5))
  assert.throws(()=>createTrack({step:0}),RangeError)
})

import {checkWorld} from './index.mjs'
test('single contiguous world draw stays below 36k including both partial sections',()=>{
  let n=0
  const w=createTrack().buildWorld({indexCount:()=>n,emit(){n+=6},
    bands:[{from:-6,to:6,color:0}],decorate(){n+=3*560}})
  assert.deepEqual(checkWorld(w),{draws:1,triangles:35968})
  assert.throws(()=>checkWorld({mark:[0,108003],step:2}),RangeError)
  w.mark[w.mark.length-1]+=99
  assert.throws(()=>checkWorld(w),RangeError)
})
