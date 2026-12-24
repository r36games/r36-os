// Checked-against: index.mjs, sim.mjs. Run: node --test kit/autoscale/autoscale.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAutoscale, kindOf, machine} from './index.mjs'
import {play} from './sim.mjs'
const table = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k)} }

test('measured behind the loading screen, every machine starts right and stays there: 288 machines', () => {
  const bad = []
  for (const timer of [true, false]) for (const hz of [60, 75, 144]) for (const chipTop of [3, 8, 12, 14, 16, 18, 20, 24, 28, 40, 60, 90]) for (const kind of ['weak', 'middle', 'strong', 'software']) {
    const p = play({chipTop, hz, timer, kind, calibrated: true, seed: chipTop * 7 + hz, seconds: 240}), at = {timer, hz, chipTop, kind}
    if (p.level > p.best || p.level < p.best - 1) bad.push(['level', at, p.level, 'best', p.best, p.path.slice(-6)])
    if (p.bestFps > 55 && p.lateSlow > 0.07) bad.push(['slow late', at, p.lateSlow.toFixed(3), p.path.slice(-6)])
    if (p.startGap > 2) bad.push(['start', at, p.start, 'best', p.best])
    if (p.seenUp) bad.push(['a better picture came in where it could be seen', at, p.seenUp])
    if (p.calibrateMs > 3500) bad.push(['took too long to measure', at, p.calibrateMs | 0])
  }
  assert.deepEqual(bad, [], bad.length + ' ' + JSON.stringify(bad.slice(0, 6)))
})
test('without that measuring it still finds the level, only later', () => {
  const bad = []
  for (const timer of [true, false]) for (const chipTop of [3, 8, 12, 16, 20, 28, 40, 60]) for (const kind of ['weak', 'middle', 'strong']) { const p = play({chipTop, timer, kind, seed: chipTop, seconds: 400}); if (p.level > p.best || p.level < p.best - 1) bad.push([timer, chipTop, kind, p.level, p.best, p.path.slice(-5)]) }
  assert.deepEqual(bad, [], JSON.stringify(bad.slice(0, 5)))
})
test('the same machine gets the same level twice', () => {
  for (const chipTop of [6, 13, 17, 21, 30, 58]) { const L = [1, 2, 3, 4].map(seed => play({chipTop, calibrated: true, seed: seed * 991, seconds: 5}).start); assert.ok(Math.max(...L) - Math.min(...L) <= 1, JSON.stringify([chipTop, L])); assert.equal(play({chipTop, calibrated: true, seed: 8, seconds: 200}).start, play({chipTop, calibrated: true, seed: 8, seconds: 200}).start) }
})
test('a strong machine is at the top from the first picture', () => { for (const timer of [true, false]) { const p = play({chipTop: 5, kind: 'weak', timer, calibrated: true, seconds: 60}); assert.equal(p.start, 9); assert.equal(p.level, 9); assert.ok(p.calibrateMs < 200, p.calibrateMs + ' ms') } })
test('in play, a lighter picture waits for a quiet moment unless play is bad; a better one always waits', () => {
  let l = 0; const a = createAutoscale({levels: 10, apply: x => { l = x }, about: {gpu: '', kind: 'strong', screen: [0, 0, 1]}}); assert.equal(l, 7)
  for (let i = 0; i < 4 * 50; i++) a.frame(20.5); assert.equal(l, 7); assert.equal(a.waiting, 6); assert.equal(a.quiet(), true); assert.equal(l, 6)
  for (let i = 0; i < 20 * 60; i++) a.frame(16.6, {chip: 4}); assert.equal(l, 6); assert.ok(a.waiting > 6); a.quiet(); assert.ok(l > 6)
  for (let i = 0; i < 4 * 20; i++) a.frame(50); assert.ok(l < 7, 'badly slow: at once')
})
test('the player chooses, it is kept, and automatic comes back', () => {
  const store = table(), about = {gpu: 'g', kind: 'middle', screen: [1, 1, 1]}; let l = 0; const mk = () => createAutoscale({levels: 10, store, about, apply: x => { l = x }}); let a = mk(); a.choose(9); for (let i = 0; i < 600; i++) a.frame(70); assert.equal(l, 9)
  a = mk(); assert.equal(l, 9); for (let i = 0; i < 600; i++) a.frame(70); assert.equal(l, 9, 'kept for the next start'); a.choose(null); for (let i = 0; i < 600; i++) a.frame(l > 4 ? 70 : 16.7); assert.ok(l <= 5, 'automatic again: ' + l)
})
test('at the lowest level and still slow, it says the game is too heavy, once', () => {
  const said = [], a = createAutoscale({levels: 5, apply() {}, about: {gpu: 'Mali-G31', kind: 'software', screen: [0, 0, 1]}, log: m => said.push(m)}); for (let i = 0; i < 3000; i++) a.frame(45); assert.equal(said.length, 1); assert.match(said[0], /lowest level.*Mali-G31/)
})
test('a console keeps its locked rate: 30 is the goal there, and a hot chip brings it down to what holds', () => {
  let l = 0; const a = createAutoscale({levels: 10, rate: 30, apply: x => { l = x }, about: {gpu: 'Mali-G31', kind: 'middle', screen: [640, 480, 1]}}), was = l; for (let i = 0; i < 30 * 20; i++) a.frame(33.3, {chip: 27}); assert.equal(l, was, 'holding 30 is holding')
  for (let k = 0; k < 8; k++) { for (let i = 0; i < 30 * 5; i++) a.frame(l >= was ? 41 : 33.3, {chip: l >= was ? 40 : 30}); a.quiet() } assert.ok(l < was); const held = l; for (let i = 0; i < 30 * 40; i++) a.frame(33.3, {chip: 30}); a.quiet(); assert.equal(l, held)
})
test('a machine far too slow comes down in seconds, not one step at a time', () => {
  const p = play({chipTop: 70, kind: 'strong', seconds: 60}); assert.ok(p.firstGood < 8, p.firstGood + ' s ' + JSON.stringify(p.path))
})
test('it does not flicker: after the first half it hardly moves', () => {
  for (const timer of [true, false]) for (const chipTop of [14, 17, 19, 22, 26, 33]) { const p = play({chipTop, timer, seconds: 600, seed: chipTop}); assert.ok(p.lateChanges <= 6, JSON.stringify([timer, chipTop, p.lateChanges, p.path.slice(-8)])) }
})
test('when the picture is not what is slow, the player keeps it', () => {
  const p = play({chipTop: 6, cpu: 30, kind: 'strong', seconds: 120}); assert.ok(p.level >= 6, JSON.stringify([p.level, p.path]))
})
test('a 30 Hz screen is not a slow machine', () => {
  const p = play({chipTop: 8, hz: 30, kind: 'strong', seconds: 120}); assert.ok(p.level >= 6, JSON.stringify([p.level, p.path]))
})
test('a laptop that gets hot comes down, and goes back up when it cools', () => {
  const hot = play({chipTop: 15, seconds: 200, change: {at: 60, scale: 1.9}}); assert.ok(hot.level <= hot.best && hot.level >= hot.best - 1, JSON.stringify([hot.level, hot.best, hot.path]))
  const cool = play({chipTop: 30, seconds: 400, change: {at: 60, scale: 0.4}}); assert.ok(cool.level >= cool.best - 1, JSON.stringify([cool.level, cool.best, cool.path]))
})
test('it remembers this machine, and asks again on another one', () => {
  const store = table(), a = play({chipTop: 18, store, seconds: 200}), b = play({chipTop: 18, store, seconds: 30})
  assert.ok(Math.abs(b.path[0]?.[1] ?? a.level - a.level) <= 9); assert.ok(b.slowShare < 0.12, 'starts where it left off: ' + b.slowShare); assert.equal(b.a.known, true)
  let l = 0; const other = createAutoscale({levels: 10, store, apply: x => { l = x }, about: {gpu: 'another', kind: 'weak', screen: [1, 1, 1]}}); assert.equal(other.known, false)
})
test('loading, menus, hidden tabs and one long stop change nothing', () => {
  let l = -1; const a = createAutoscale({levels: 10, apply: x => { l = x }, about: {gpu: 'x', kind: 'strong', screen: [0, 0, 1]}}), was = l
  for (let i = 0; i < 200; i++) a.frame(90, {counts: false}); for (let i = 0; i < 5; i++) { for (let k = 0; k < 10; k++) a.frame(16.7); a.frame(900) } assert.equal(l, was)
})
test('a player\'s own choice is kept', () => { let l = -1; const a = createAutoscale({levels: 10, fixed: 3, apply: x => { l = x }}); for (let i = 0; i < 2000; i++) a.frame(60); assert.equal(l, 3) })
test('the hardware is only a first guess', () => {
  assert.equal(kindOf('ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU (0x00002F18) Direct3D11'), 'strong'); assert.equal(kindOf('ANGLE (Intel, Intel(R) Graphics (0x00007D67) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'weak')
  assert.equal(kindOf('Intel(R) HD Graphics 620'), 'weak'); assert.equal(kindOf('Apple M2 Pro'), 'strong'); assert.equal(kindOf('Adreno (TM) 740'), 'middle'); assert.equal(kindOf('Mali-G31'), 'weak'); assert.equal(kindOf('Google SwiftShader'), 'software'); assert.equal(kindOf(''), 'weak')
  assert.equal(machine({gl: null, nav: {}, win: {}}).kind, 'weak')
})
test('bad settings throw', () => { assert.throws(() => createAutoscale({levels: 1, apply() {}}), RangeError); assert.throws(() => createAutoscale({levels: 5}), TypeError) })
test('it costs next to nothing', () => { const a = createAutoscale({levels: 10, apply() {}}), t = performance.now(); for (let i = 0; i < 200000; i++) a.frame(16.7); assert.ok((performance.now() - t) / 200000 < 0.005) })
