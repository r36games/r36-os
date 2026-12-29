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
// 25 Dec 2026: the body bobbed on a clock, also while the car stood still
test('the body rides the road: still at a stand however long, the same rise at the same place whatever the steps, less of it when slow', () => {
  const road = {slope: () => 0, height: () => 0}, V = createVehicle(road, {autoDrive: false, startSpeed: 0}), s = V.reset({}, 3); for (let i = 0; i < 5; i++) V.step(s, 1 / 60, 0, 0); const at = s.bob; if (Math.abs(s.speed) < 1e-6) for (let i = 0; i < 200; i++) { V.step(s, 1 / 60, 0, 0); assert.ok(Math.abs(s.bob - at) < 1e-9, 'still') }
  const run = dt => { const W = createVehicle(road, {}), c = W.reset({}, 0); let most = 0; while (c.z < 60) { W.step(c, dt, 0); most = Math.max(most, Math.abs(c.bob)) } return most }; assert.ok(run(1 / 60) > .008 && run(1 / 60) < .012); assert.ok(Math.abs(run(1 / 60) - run(1 / 30)) < .002)
})
