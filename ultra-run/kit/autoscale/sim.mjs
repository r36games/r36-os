// Checked-against: index.mjs. A pretend machine: a chip time and a game time for each picture, a screen that waits for its next turn, noise and long stops. Returns where the autoscale settled and how the play felt.
import {createAutoscale} from './index.mjs'
// calibrate() waits between levels with a promise; here the same steps run at once, so a pretend machine is one plain call
function syncCalibrate(a, o) { let left = a.calibrateSteps(o), v; do { v = left.next() } while (!v.done); return v.value }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296 } }
/** chipTop: chip ms at the top level; cpu: game ms; hz: the screen; timer: the browser gives the chip's time; truth: what a level really costs against the top */
export function play({chipTop, cpu = 4, hz = 60, timer = true, levels = 10, seconds = 180, kind = 'weak', seed = 1, truth = l => 0.2 + 0.8 * (l / (levels - 1)) ** 1.3, noise = 0.08, store = null, change = null, hitches = true, quietEvery = 12, calibrated = false}) {
  const r = rng(seed); let at = 0, clock = 0, slowMs = 0, late = 0, downs = 0, lateChanges = 0, firstGood = null, scale = 1; const path = []
  const a = createAutoscale({levels, apply: l => { at = l }, store, about: {gpu: 'sim ' + kind, kind, screen: [1280, 720, 1]}, onChange: c => { path.push([+(clock / 1000).toFixed(0), c.level, c.why]); if (clock > seconds * 500) lateChanges++; if (c.level < c.from) downs++ }})
  let last = null; const after = l => { if (last !== null && l > last) seenUp++; last = l }
  const cost = l => Math.max(chipTop * scale * truth(l), cpu), turn = 1000 / hz, best = () => { let b = 0; for (let l = 0; l < levels; l++) if (interval(cost(l)) <= 1000 / (60 * 0.88)) b = l; return b }
  const interval = c => c <= turn ? turn : Math.max(turn, c)
  let nextQuiet = quietEvery * 1000, seenUp = 0, shown = 0
  if (calibrated) syncCalibrate(a, {draw() { shown += cost(at) * (1 + (r() - 0.5) * 2 * noise) }, now: () => shown, rest: () => undefined})
  return run()
  function run() {
  const start = a.level, startGap = Math.abs(start - best())
  while (clock < seconds * 1000) {
    if (clock > nextQuiet) { nextQuiet += quietEvery * 1000; a.quiet(); last = a.level } else { const l0 = a.level; after(l0) }
    if (change && clock > change.at * 1000) { scale = change.scale; change = null }
    const c = cost(at) * (1 + (r() - 0.5) * 2 * noise); let ms = interval(c); if (hitches && r() < 0.0008) ms += 80 + r() * 500
    clock += ms; a.frame(ms, {work: cpu, chip: timer ? chipTop * scale * truth(at) * (1 + (r() - 0.5) * 0.1) : 0})
    if (ms > 1000 / 50) { slowMs += ms; if (clock > seconds * 500) late += ms } if (firstGood === null && Math.abs(at - best()) <= 1) firstGood = clock / 1000
  }
  return {start, startGap, level: at, best: best(), slowShare: slowMs / clock, lateSlow: late / (seconds * 500), lateChanges, downs, seenUp, calibrateMs: shown, firstGood, path, a, fps: 1000 / interval(cost(at)), bestFps: 1000 / interval(cost(best()))}
}
}
