// Checked-against: hold.mjs, autoscale.test.mjs (time only). Run: node --test kit/autoscale/hold.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hold, runMemory, fitPicture, fitSharpness} from './hold.mjs'
import {kindOf} from './index.mjs'
const table = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v)} }
const M = (gpu, memory, o = {}) => ({gpu, kind: kindOf(gpu), memory, cores: 4, touch: false, screen: [960, 540, 2], ...o})

test('the Sony TV of 21 Dec (Mali-T860, said to be 2 GB, 1920x1080): small pictures, no chip smoothing', () => {
  const h = hold({about: M('Mali-T860', 2), maxTexture: 4096})
  assert.equal(h.name, 'small'); assert.equal(h.textureMax, 1024); assert.equal(h.smooth, false); assert.equal(h.budgetMB, 512)
  assert.ok(fitSharpness(960, 540, 2, h.dotsMax) < 2, 'fewer dots than the full 1920x1080 at the start')
})
test('every kind of machine gets a step, and more memory never gives less', () => {
  const names = m => hold({about: M('NVIDIA GeForce RTX 4070', m)}).step; let last = -1
  for (const m of [0.25, 0.5, 1, 2, 4, 8]) { const s = names(m); assert.ok(s >= last, m + ' GB'); last = s }
  assert.equal(hold({about: M('NVIDIA GeForce RTX 4070', 8)}).name, 'full'); assert.equal(hold({about: M('NVIDIA GeForce RTX 4070', 8)}).smooth, true)
  assert.equal(hold({about: M('Adreno (TM) 740', 4, {touch: true})}).name, 'medium')
  assert.equal(hold({about: M('Intel(R) UHD Graphics', 8)}).smooth, true, 'a laptop with plenty of memory keeps its smooth edges: hold follows memory, time handles a slow chip')
  assert.equal(hold({about: M('Intel(R) UHD Graphics', 8)}).name, 'full')
  assert.equal(hold({about: M('Google SwiftShader', 8)}).step, 1)
})
test('a console tells its real memory: 1 GB is the least step, by the same rule', () => {
  const h = hold({about: M('Mali-G31', 4), memoryMB: 1000}); assert.equal(h.name, 'least'); assert.equal(h.textureMax, 512)
  assert.equal(hold({about: M('Mali-G31', 4), memoryMB: 1000, maxTexture: 256}).textureMax, 256)
})
test('no memory figure (Safari, Firefox): every machine keeps the picture it had before, only a weak or missing chip steps down', () => {
  const U = (gpu, o) => hold({about: M(gpu, 4, {memoryKnown: false, ...o})})
  assert.equal(U('Apple M2 Pro').name, 'full'); assert.equal(U('Apple GPU').name, 'full', 'a Mac in Safari')
  assert.equal(U('Apple GPU', {touch: true}).name, 'medium', 'every iPhone and iPad: the phone picture, as before'); assert.equal(U('Apple GPU', {touch: true}).smooth, true)
  assert.equal(U('Intel(R) UHD Graphics').name, 'medium', 'a built-in chip in Firefox'); assert.equal(U('Mali-T860', {touch: true}).name, 'medium')
  assert.equal(U('Google SwiftShader').name, 'small'); assert.equal(U('NVIDIA GeForce RTX 4070', {touch: true}).name, 'medium', 'a touch screen never gets more than the phone picture unasked')
})
test('lost graphics lowers the hold one step at once, for this machine and game only', () => {
  const s = table(), a = M('Mali-T860', 4)
  let r = runMemory(s, 'blackline', a); r.begin('load'); r.phase('play'); r.lost()                // the program dies here: no end()
  assert.equal(hold({about: a, store: s, key: 'blackline'}).name, 'small', 'medium lowered to small'); assert.equal(hold({about: a, store: s, key: 'other'}).name, 'medium')
  assert.equal(hold({about: M('Adreno (TM) 740', 4), store: s, key: 'blackline'}).name, 'medium', 'another chip is another machine')
})
test('stopping while loading in view lowers it; a hidden program closed by the phone does not; one bad end while playing is not enough, two are', () => {
  const a = M('Mali-T860', 4); let s = table()
  runMemory(s, 'g', a).begin('load'); assert.equal(runMemory(s, 'g', a).lowered, 1)
  s = table(); let r = runMemory(s, 'g', a); r.begin('load'); r.phase('play'); r.hidden(true); assert.equal(runMemory(s, 'g', a).lowered, 0)
  s = table(); r = runMemory(s, 'g', a); r.begin('load'); r.phase('play'); r = runMemory(s, 'g', a); assert.equal(r.lowered, 0, 'once')
  r.begin('load'); r.phase('play'); r = runMemory(s, 'g', a); assert.equal(r.lowered, 1, 'twice running')
  r.begin('load'); r.phase('play'); r.end({fps: 58}); r = runMemory(s, 'g', a); assert.equal(r.lowered, 1, 'a clean run keeps what was learned')
  r.begin('load'); r.phase('play'); r = runMemory(s, 'g', a); r.begin('load'); r.phase('play'); r.end(); r = runMemory(s, 'g', a)
  r.begin('load'); r.phase('play'); assert.equal(runMemory(s, 'g', a).lowered, 1, 'a clean run between two bad ones starts the count again')
})
test('it never goes under the least step, the player can choose, and Automatic forgets', () => {
  const s = table(), a = M('Mali-T860', 1)
  for (let i = 0; i < 6; i++) runMemory(s, 'g', a).begin('load')
  const h = hold({about: a, store: s, key: 'g'}); assert.equal(h.step, 0); assert.ok(h.why.some(w => /ended badly/.test(w)))
  assert.equal(hold({about: a, store: s, key: 'g', chosen: 3}).name, 'full')
  runMemory(s, 'g', a).forget(); assert.equal(hold({about: a, store: s, key: 'g'}).lowered, 0)
})
test('a run is kept for measuring: the last twelve, with their figures', () => {
  const s = table(), a = M('Mali-T860', 2)
  for (let i = 0; i < 15; i++) { const r = runMemory(s, 'g', a); r.begin('load', {step: 1}); r.phase('play', {loadMs: 9000 + i}); r.end({fps: 30, low: 24, level: 3}) }
  const rep = runMemory(s, 'g', a).report(); assert.equal(rep.runs.length, 12); assert.equal(rep.runs.at(-1).loadMs, 9014); assert.equal(rep.runs.at(-1).clean, true); assert.equal(rep.runs.at(-1).fps, 30)
})
test('a broken or full store changes nothing and throws nothing', () => {
  const bad = {getItem() { throw new Error('no') }, setItem() { throw new Error('full') }}
  const r = runMemory(bad, 'g', M('x', 2)); r.begin(); r.lost(); r.end(); assert.equal(hold({about: M('x', 2), store: bad}).lowered, 0)
  assert.equal(hold().step >= 0, true)
})
test('pictures and sharpness fit inside the hold without changing shape or growing', () => {
  assert.deepEqual(fitPicture(4096, 2048, 1024), [1024, 512]); assert.deepEqual(fitPicture(512, 512, 1024), [512, 512]); assert.deepEqual(fitPicture(3, 5000, 1024), [1, 1024])
  assert.equal(fitSharpness(960, 540, 2, 3840 * 2160), 2); assert.ok(Math.abs(fitSharpness(960, 540, 2, 1280 * 720) - 1.3333) < 0.001)
})
test('a lowered step is tried one higher again after a fortnight, and comes straight back if it ends badly', () => {
  const s = table(), a = M('Mali-T860', 4); let t = 1e12; const now = () => t
  let r = runMemory(s, 'g', a, now); r.begin('load'); r.phase('play'); r.lost()
  assert.equal(runMemory(s, 'g', a, now).lowered, 1); t += 13 * 864e5; assert.equal(runMemory(s, 'g', a, now).lowered, 1, 'not yet')
  t += 2 * 864e5; r = runMemory(s, 'g', a, now); assert.equal(r.lowered, 0, 'tried again'); r.begin('load'); r.phase('play'); r.lost()
  assert.equal(runMemory(s, 'g', a, now).lowered, 1, 'and back down at once')
})
