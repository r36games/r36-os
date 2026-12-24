import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createUI, minTextPx, UI_BUDGET} from './index.mjs'
function canvas() {
  const ops = {fillText: 0, clear: 0, fonts: []}
  const ctx = new Proxy({}, {get: (o, k) => k === 'measureText' ? s => ({width: s.length * 11}) : k === 'fillText' ? () => ops.fillText++ : k === 'clearRect' ? () => ops.clear++ : k in o ? o[k] : () => {},
    set: (o, k, v) => { if (k === 'font') ops.fonts.push(v); o[k] = v; return true }})
  return {width: 0, height: 0, ops, getContext: () => ctx}
}
const mk = () => canvas()
test('text floor: 21 px at 720 x 720, 19 px at 640 x 480; smaller text throws', () => {
  assert.equal(minTextPx(720, 720), 21); assert.equal(minTextPx(640, 480), 19)
  const ui = createUI({canvas: mk(), width: 640, height: 480})
  assert.throws(() => ui.px(1.8), RangeError); assert.ok(ui.px(2.2))
  assert.throws(() => ui.dialogue({sizeMm: 2}), RangeError)
})
test('widgets redraw only when what they show changes; the speedo at most 15 times a second', () => {
  const c = mk(), ui = createUI({canvas: c, width: 720, height: 720, makeCanvas: mk})
  const sp = ui.speedo(), map = ui.minimap({path: [[0, 0], [100, 0], [100, 100], [0, 100]], makeCanvas: mk}), mk_ = ui.markers(), dl = ui.dialogue()
  sp.set(50); map.dot(0, 10, 10); ui.update(); const n = c.ops.clear
  ui.update(); ui.update(); assert.equal(c.ops.clear, n)
  for (let i = 0; i < 60; i++) { sp.set(50 + i); ui.update() }   /* 60 changes inside a few ms: throttled */
  assert.ok(c.ops.clear - n <= 2, String(c.ops.clear - n))
  mk_.set(0, 2000, 300, 120); dl.say('MARA', ['Get to the pier before the ferry leaves.', 'Second line.'])
  for (let i = 0; i < 100; i++) dl.update(1 / 60); ui.update()
  assert.ok(dl.next()); assert.equal(dl.open, true); dl.next(); dl.next(); assert.equal(dl.open, false)
  for (const f of c.ops.fonts) assert.ok(+/(\d+)px/.exec(f)[1] >= 21, f)
  assert.ok(ui.rects().length >= 2)
})
test('the same layout at 640 x 480 keeps every font at or over 19 px', () => {
  const c = mk(), ui = createUI({canvas: c, width: 640, height: 480})
  const sp = ui.speedo(), dl = ui.dialogue(), m = ui.markers(); sp.set(120, 3); dl.say('A', 'hello there'); m.set(0, -50, 200, 40, true); ui.update()
  for (const f of c.ops.fonts) assert.ok(+/(\d+)px/.exec(f)[1] >= 19, f)
})
test('budget: under 0.02 ms a frame on the build box at 60 fps play, redraw cap enforced', () => {
  const c = mk(), ui = createUI({canvas: c, width: 720, height: 720}), sp = ui.speedo()
  let t = 0; const real = globalThis.performance
  for (let f = 0; f < 3000; f++) { sp.set(80 + Math.sin(f / 30) * 40); ui.update() }
  const r = ui.checkBudget(); assert.ok(r.msPerFrame <= UI_BUDGET.msPerFrame, String(r.msPerFrame))
  Object.defineProperty(globalThis, 'performance', {value: {now: () => (t += 1)}, configurable: true, writable: true})
  try { const u = createUI({canvas: mk(), width: 720, height: 720}), s2 = u.speedo(); for (let f = 0; f < 700; f++) { s2.set(f); u.update() } assert.throws(() => u.checkBudget(), RangeError) }
  finally { Object.defineProperty(globalThis, 'performance', {value: real, configurable: true, writable: true}) }
})
