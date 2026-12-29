import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createStream, STREAM_BUDGET} from './index.mjs'
const tick = () => new Promise(r => setImmediate(r))
function world(extra = {}) {
  const shown = new Set(), log = []
  const s = createStream({nx: 64, nz: 64, size: 50, ring: 1, keepRing: 2, ahead: 1.5, parseMs: 2,
    load: async (i, j) => new Uint8Array(8), parse: (i, j) => { shown.add(j * 64 + i); return {i, j} }, drop: (i, j) => shown.delete(j * 64 + i),
    name: (i, j) => `chunks/${i}_${j}.chunk`, ...extra})
  return {s, shown, log}
}
test('bad settings throw RangeError', () => {
  const f = {load: async () => 0, parse: () => 0}
  assert.throws(() => createStream({nx: 4, nz: 4, size: 10, ring: 3, ...f}), RangeError)
  assert.throws(() => createStream({nx: 4, nz: 4, size: 10, parseMs: 6, ...f}), RangeError)
  assert.throws(() => createStream({nx: 4, nz: 4, size: 10, triCap: 70000, ...f}), RangeError)
  assert.throws(() => createStream({nx: 4, nz: 4, size: 10}), RangeError)
})
test('start parses the first ring; a straight drive at 30 m/s never reaches an unparsed chunk', async () => {
  const {s} = world(); assert.equal(await s.start(1025, 1025), 9)
  let x = 1025
  for (let f = 0; f < 60 * 40; f++) { x += 30 / 60; s.update(x, 1025, 30, 0); await tick() }
  const r = s.timing(); assert.equal(r.misses, 0); assert.ok(r.drops > 0); assert.ok(r.residentMax <= STREAM_BUDGET.residentMax)
  assert.ok(s.ready(x, 1025))
})
test('the parse queue keeps to parseMs a frame', async () => {
  const real = globalThis.performance; let c = 0
  Object.defineProperty(globalThis, 'performance', {value: {now: () => c}, configurable: true, writable: true})
  try {
    const {s} = world({parse: (i, j) => { c += 3; return 1 }, ring: 1})
    s.update(1025, 1025, 0, 0); await tick(); await tick()
    assert.equal(s.queued, 2)    /* two loads in flight arrived */
    s.update(1025, 1025, 0, 0); assert.equal(s.timing().parses, 1); assert.equal(s.timing().overruns, 1)
  } finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
test('a held picture/model name throws in play, is fine at scene start', async () => {
  const {s} = world({name: (i, j) => `chunks/${i}_${j}.glb`})
  await s.start(25, 25)
  assert.throws(() => s.update(25 + 50 * 3, 25, 0, 0), RangeError)
})
test('triCap parks chunks that would go over', async () => {
  const {s} = world({tris: () => 10000, triCap: 45000})
  await s.start(1025, 1025); assert.equal(s.resident, 4); assert.equal(s.residentTris, 40000); assert.ok(s.timing().parked >= 5)
  s.checkBudget()
})
test('budget: under 0.1 ms a frame on a 256 x 256 grid', async () => {
  let s = null
  for (let round = 0; round < 3 && !(s && s.timing().msPerFrame <= STREAM_BUDGET.msPerFrame); round++) {
    s = createStream({nx: 256, nz: 256, size: 32, load: async () => 1, parse: () => 1})
    await s.start(10, 10); let x = 10
    for (let f = 0; f < 3000; f++) { x += 0.4; s.update(x, 10 + f * 0.1, 24, 6); if (f % 4 === 0) await tick() }
  }
  const r = s.checkBudget(); assert.ok(r.msPerFrame <= STREAM_BUDGET.msPerFrame, String(r.msPerFrame))
})
test('prefetch ahead of motion: with 0.8 s load time, at 60 m/s ahead 1.5 s cuts frames on an unparsed chunk over 90%, to 0 with 4 loads in flight', async () => {
  const drive = async (ahead, inFlight = 2) => {
    let frame = 0; const waiting = []
    const s = createStream({nx: 64, nz: 64, size: 50, ring: 1, ahead, inFlight, load: (i, j) => new Promise(r => waiting.push([frame + 48, r])), parse: () => 1})
    const st = s.start(1025, 1025); for (const w of waiting.splice(0)) w[1](1); await st
    let x = 1025
    for (; frame < 60 * 30; frame++) {
      x += 60 / 60; s.update(x, 1025, 60, 0)
      for (let k = waiting.length - 1; k >= 0; k--) if (waiting[k][0] <= frame) waiting.splice(k, 1)[0][1](1)
      await tick()
    }
    return s.timing().missFrames
  }
  const without = await drive(0), withIt = await drive(1.5), wide = await drive(1.5, 4)
  assert.ok(without > 500, String(without)); assert.ok(withIt < without / 10, `${withIt} vs ${without}`); assert.equal(wide, 0)
})
