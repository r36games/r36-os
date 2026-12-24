import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createTrack} from '../track/index.mjs'
import {createVehicle} from './index.mjs'

test('three assisted runs finish and land without crossing a verge',()=>{
  const road=createTrack({ramps:[230,545,837]})
  const v=createVehicle(road,{limit:4})
  for(const steer of [-1,0,1]) {
    const car=v.reset()
    let landings=0
    for(let i=0;i<9000&&car.z<road.length;i++){
      const y=car.jump,z=v.step(car,1/120,steer)
      assert.ok(z<car.z&&Math.abs(car.x)<=4&&Number.isFinite(car.roll))
      if(y>0&&!car.jump)landings++
    }
    assert.equal(landings,3)
    assert.ok(car.z>=road.length)
  }
})
test('reversal, recenter, boost and optional throttle',()=>{
  const track=createTrack({bends:[],hills:[]})
  const v=createVehicle(track),s=v.reset()
  for(let i=0;i<60;i++)v.step(s,1/120,1)
  assert.ok(s.x>2)
  v.step(s,1/120,-1); assert.ok(s.vx>0)
  for(let i=0;i<720;i++)v.step(s,1/120,0)
  assert.ok(Math.abs(s.x)<.1)
  const before=s.speed;s.boost=2
  for(let i=0;i<120;i++)v.step(s,1/120,0)
  assert.ok(s.speed>before+3)
  const manual=createVehicle(track,{autoDrive:false,startSpeed:0})
  const m=manual.reset();manual.step(m,1/60,0);assert.equal(m.z,0)
  manual.step(m,1/60,0,.5);assert.ok(m.z>0)
  assert.throws(()=>manual.step(m,1,1),RangeError)
})

import {checkVehicle} from './index.mjs'
test('player, rivals and showroom stay within per-car submission budgets',()=>{
  for(const [kind,d,t] of [['player',5,8500],['near',2,1800],['far',1,250],['showroom',4,18500]]){
    const pack=Array(d).fill(3)
    pack[0]=3*(t-d+1)
    assert.deepEqual(checkVehicle(kind,pack),{draws:d,triangles:t})
    assert.throws(()=>checkVehicle(kind,[3*t+3]),RangeError)
    assert.throws(()=>checkVehicle(kind,Array(d+1).fill(3)),RangeError)
  }
})
