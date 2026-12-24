import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGovernor, GOVERNOR_BUDGET, powerPlan, createClocks, CPU_NEVER_KHZ, lockedRate, tierOf} from './index.mjs'
const run = (g, ms, seconds) => { for (let i = 0; i < seconds * 60; i++) g.note(ms, 1 / 60) }
test('bad settings throw RangeError', () => {
  assert.throws(() => createGovernor({targetMs: 4}), RangeError)
  assert.throws(() => createGovernor({steps: []}), RangeError)
  assert.throws(() => createGovernor({steps: [{name: 'a', levels: 9}]}), RangeError)
  assert.throws(() => createGovernor({steps: [{name: 'a', levels: 1}, {name: 'a', levels: 1}]}), RangeError)
})
test('late windows shed steps in order, good windows recover, a quick re-shed rests twice as long', () => {
  const ev = [], g = createGovernor({qa: {event: (n, d) => ev.push(d)}})
  assert.equal(g.top, 10)
  run(g, 30, 2.05); assert.deepEqual({...g.shed}, {effects: 1, crowd: 0, distance: 0, lod: 0})
  run(g, 30, 4); assert.deepEqual({...g.shed}, {effects: 2, crowd: 1, distance: 0, lod: 0})
  assert.equal(g.share('effects'), 1); assert.equal(g.pick('crowd', 30, 0), 20)
  run(g, 12, 10.1); assert.equal(g.level, 2)   /* 10 s of good windows step back one */
  run(g, 30, 2); assert.equal(g.level, 3)      /* shed again within 30 s of a recovery */
  run(g, 12, 12); assert.equal(g.level, 3)     /* so the next recovery waits 20 s */
  run(g, 12, 9); assert.equal(g.level, 2)
  assert.ok(ev.some(e => e.dir === 'shed') && ev.some(e => e.dir === 'recover'))
  run(g, 60, 40); assert.equal(g.level, 10); assert.equal(g.shed.lod, 2)
  const r = g.timing(); assert.equal(r.maxLevel, 10); assert.ok(r.over50 > 0 && r.p99 >= 59)
})
test('off on PC: never sheds', () => {
  const g = createGovernor({tier: 'pc'}); run(g, 45, 20); assert.equal(g.level, 0); assert.equal(g.on, false)
})
test('budget: under 0.02 ms a frame, and the check throws when over', () => {
  const g = createGovernor(); for (let i = 0; i < 200000; i++) g.note(i % 7 ? 12 : 26, 1 / 60)
  const r = g.checkBudget(); assert.ok(r.msPerFrame <= GOVERNOR_BUDGET.msPerFrame, String(r.msPerFrame))
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (c += 1)}, configurable: true, writable: true})
  try { const s = createGovernor(); run(s, 10, 11); assert.throws(() => s.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
test('power plan: fast types never capped, clocks lowered to hold the visit\'s p99 with headroom', () => {
  assert.equal(powerPlan(null).fpsCap, 60)
  for (const type of ['drive', 'gun', 'action', 'sport', 'stunt', 'flight']) {
    const p = powerPlan({battPerMin: 2, tempMax: 80, cpuMHz: 1008, gpuMHz: 600, fps: 60, p99: 10,
      feel: {p99: 10}, cap30: {fps: 30, p99: 12, feel: {p99: 9}}}, type)
    assert.equal(p.fpsCap, 60, type); assert.equal(p.cpuMHz, Math.ceil(1008 * 10 * 1.15 / 20)); assert.equal(p.gpuMHz, Math.ceil(600 * 10 * 1.15 / 20))
  }
  assert.equal(powerPlan({cpuMHz: 1008, p99: 19, fps: 60}, 'drive').cpuMHz, null)   /* 19 x 1.15 > 20: no headroom, device clock */
  assert.equal(powerPlan({cpuMHz: 1008, gpuMHz: 600, p99: 10, fps: 50}, 'gun').gpuMHz, null)   /* did not hold 60: GPU left alone */
  assert.equal(powerPlan({cpuMHz: 1008}, 'gun').cpuMHz, null)   /* no frame time measured */
  assert.equal(powerPlan({battPerMin: 3, p99: 10, cpuMHz: 1008}).fpsCap, 60)   /* unknown type: fast */
  assert.equal(powerPlan({type: 'drive'}).type, 'drive')
})
test('power plan: 30 cap only for slow types and only when the measured 30 run is no worse', () => {
  const base = {cpuMHz: 1008, gpuMHz: 600, fps: 60, p99: 14, feel: {p99: 14, max: 30}}
  for (const type of ['puzzle', 'kids', 'adventure', 'roll', 'pinball']) {
    assert.equal(powerPlan(base, type).fpsCap, 60, type)   /* no 30 run: no cap */
    const p = powerPlan({...base, cap30: {fps: 30, p99: 14, feel: {p99: 14, max: 29}}}, type)
    assert.deepEqual([p.fpsCap, p.targetMs, p.cpuMHz], [30, 33, Math.ceil(1008 * 14 * 1.15 * 30 / 1000)], type)
  }
  assert.equal(powerPlan({...base, cap30: {fps: 27, p99: 14, feel: {p99: 14, max: 29}}}, 'puzzle').fpsCap, 60)   /* does not hold 30 */
  assert.equal(powerPlan({...base, cap30: {fps: 30, p99: 14, feel: {p99: 14, max: 40}}}, 'puzzle').fpsCap, 60)   /* feel worse */
  assert.equal(powerPlan({...base, cap30: {fps: 30, p99: 14}}, 'puzzle').fpsCap, 60)   /* no feel figures */
  assert.equal(powerPlan({...base, cap30: {fps: 30, p99: 14, feel: {p99: 14, max: 29}}}, 'platform').fpsCap, 60)
  const g = createGovernor({power: {...base, type: 'kids', cap30: {fps: 30, p99: 14, feel: {p99: 13, max: 30}}}}); assert.equal(g.plan.fpsCap, 30)
  run(g, 25, 2.05); assert.equal(g.level, 0)   /* 25 ms is inside the 30 fps budget (33 ms) */
  assert.equal(createGovernor({tier: 'pc', power: {battPerMin: 3}}).plan, null)
})
test('clocks: cap to the next step up, idle to the lowest, never 1512 MHz or above the start cap, restore', () => {
  const files = {'/c/scaling_max_freq': '1296000', '/c/scaling_available_frequencies': '1008000 1104000 1200000 1296000 1416000 1512000 408000 600000',
    '/g/max_freq': '600000000', '/g/available_frequencies': '200000000 300000000 400000000 520000000 600000000'}
  const writes = [], fs = {read: f => { if (!(f in files)) throw new Error('none'); return files[f] }, write: (f, v) => { writes.push([f, v]); files[f] = v }}
  const c = createClocks({plan: powerPlan({cpuMHz: 1296, gpuMHz: 600, p99: 10, fps: 60}, 'drive'), fs, cpu: '/c', gpu: '/g'})
  assert.deepEqual(c.apply(), {idle: false, cpuKHz: 1008000, gpuHz: 400000000})   /* 1296 x 10 x 1.15 / 20 = 746 MHz: next step up is 1008 */
  assert.deepEqual(c.idle(true), {idle: true, cpuKHz: 408000, gpuHz: 200000000})
  assert.deepEqual(c.idle(false), {idle: false, cpuKHz: 1008000, gpuHz: 400000000})
  c.restore(); assert.equal(files['/c/scaling_max_freq'], '1296000'); assert.equal(files['/g/max_freq'], '600000000')
  assert.ok(writes.every(([f, v]) => !(f.endsWith('scaling_max_freq') && +v >= CPU_NEVER_KHZ)))
  const hot = createClocks({plan: powerPlan({cpuMHz: 1500, p99: 19.9, fps: 60}, 'gun'), fs: {read: f => f.endsWith('max_freq') ? '1512000' : '1008000 1296000 1512000', write: (f, v) => { throw new Error('w ' + v) }}, cpu: '/c'})
  assert.deepEqual(hot.cpu.steps, [1008000, 1296000]); hot.apply(); hot.idle(true)   /* write errors are swallowed */
  assert.equal(createClocks({plan: null, fs, cpu: '/none'}).cpu, null)
})
test('one locked rate per console: 60 only with a measured p99 under 16.6 ms on that tier, else 30 (16 Dec ruling)', () => {
  const q = {tiers: {ultra: {fps: 60, p99: 14.1}, r36s: {fps: 60}, low: {fps: 60, measured: {p99: 16.6}}}, devices: {ultra: 'ultra', r36s: 'r36s', pc: 'low'}}
  assert.equal(lockedRate(q, 'r36ultra'), 60)
  assert.equal(lockedRate(q, 'r36s'), 30)           /* declared 60, nothing measured */
  assert.equal(lockedRate(q, 'pc'), 30)             /* 16.6 is not under 16.6 */
  assert.equal(lockedRate(null, 'r36ultra'), 30)
  assert.equal(lockedRate({tiers: {ultra: {fps: 30, p99: 9}}, devices: {ultra: 'ultra'}}, 'r36ultra'), 30)
  assert.equal(tierOf({tiers: {ultra: {}}, devices: {ultra: 'ultra'}}, 'offscreen').name, 'ultra')   /* pc falls to the Ultra tier */
  const p = powerPlan({cpuMHz: 1008, p99: 10, fps: 60}, 'drive', 30)
  assert.equal(p.fpsCap, 30); assert.equal(p.targetMs, 33)
  assert.equal(powerPlan({cpuMHz: 1008, p99: 10, fps: 60}, 'puzzle', 60).fpsCap, 60)
  assert.equal(powerPlan(null, 'drive', 30).fpsCap, 30)
})
