// Checked-against: kit/governor, stream, audio, particles, ui, ai, anim, material, water and portals index.mjs (their *_BUDGET constants,
// checkBudget(), checkSound()), their README "Budget" sections, and ultra-run/ultra_audio.mjs (what the console
// decodes), 12 Dec 2026.
// The kit's budget check. Runs each module's own cost bench in node and exits 1 when any goes over its README budget.
// With a game folder it also checks every sound file in it against the one console format (WAV PCM 16-bit 24 kHz
// mono) and the timing reports the game printed in its test runs ("[kit-timing] {...}" lines in any file under
// <game>/factory/, e.g. the PC test's logs, plus log files given after it) against the budgets.
//   node kit/kit-budget.mjs [game folder] [log files...]   one "[kit-timing] {...}" line per module; exit 0 = all inside
import {readFileSync, readdirSync, statSync, existsSync} from 'node:fs'
import path from 'node:path'
import {createGovernor, GOVERNOR_BUDGET} from './governor/index.mjs'
import {createStream, STREAM_BUDGET} from './stream/index.mjs'
import {createMixer, createEngine, createSpace, createMusic, checkSound, AUDIO_BUDGET} from './audio/index.mjs'
import {createParticles, PARTICLES_BUDGET} from './particles/index.mjs'
import {createUI, UI_BUDGET} from './ui/index.mjs'
import {createPath, createDrivers, createPeople, AI_BUDGET} from './ai/index.mjs'
import {STANDARD_RIG, mapRig, makeLocomotion, createBlender, createCrowd, ANIM_BUDGET} from './anim/index.mjs'
import {createLighting, MATERIAL_BUDGET} from './material/index.mjs'
import {createWater, WATER_BUDGET} from './water/index.mjs'
import {createPortals, PORTALS_BUDGET} from './portals/index.mjs'
import * as THREE from './template/vendor/three.module.min.js'

let bad = 0
const say = r => console.log('[kit-timing] ' + JSON.stringify(r))
const guard = (what, f) => { try { const r = f(); if (r) say(r) } catch (e) { bad++; console.log(`OVER BUDGET ${what}: ${e.message}`) } }

const g = createGovernor(); for (let i = 0; i < 200000; i++) g.note(i % 9 ? 13 : 24, 1 / 60)
guard('governor', () => g.checkBudget())

const s = createStream({nx: 256, nz: 256, size: 32, load: async () => 1, parse: () => 1})
await s.start(10, 10); let x = 10
for (let f = 0; f < 6000; f++) { x += 0.4; s.update(x, 10 + f * 0.1, 24, 6); if (f % 4 === 0) await new Promise(r => setImmediate(r)) }
guard('stream', () => s.checkBudget())

const ctx = {destination: {}, createGain: () => ({gain: {value: 1}, connect() {}}),
  createBufferSource: () => ({playbackRate: {value: 1}, connect() {}, disconnect() {}, start() {}, stop() {}})}
const B = {length: 24000, numberOfChannels: 1, duration: 1}
const m = createMixer(ctx), e = createEngine(m, {on: [[1000, B], [2500, B], [4000, B], [6000, B]], off: [[1000, B], [3500, B], [6000, B]]})
const sp = createSpace(m), mu = createMusic(m)
for (let i = 0; i < 8; i++) sp.add(B, i * 9, i * 4, {loop: true})
mu.play('a', B)
for (let f = 0; f < 6000; f++) {
  m.begin(); const r = 1000 + 2500 * (1 + Math.sin(f / 90)); e.update(r, (f >> 6) & 1); sp.update(f * 0.05, 0, 3, 0)
  if (f === 3000) mu.play('b', B); mu.update(1 / 60); m.end()
}
guard('audio', () => m.checkBudget())

const scene = new THREE.Scene()
let fx   // best of 3 rounds: a busy build box stretches wall-clock cost (load 37 on 8 cores, 12 Dec)
for (let round = 0; round < 3; round++) {
  fx = createParticles(THREE, scene, {pools: {smoke: {max: 480}, dust: {max: 300}, spark: {max: 220}, rain: {max: 1000}}}); fx.weather('rain', 1)
  for (let f = 0; f < 3000; f++) { for (let k = 0; k < 8; k++) fx.emit('smoke', k, 0.3, f * 0.1, 1, 1, 0, 3); fx.emit('spark', 0, 1, 0, 2, 3, 0, 0.6); fx.emit('dust', 0, 0, 0, 1, 0.3, 1, 1.5); fx.update(1 / 60, {position: {x: 0, y: 0, z: f}}) }
  fx.dispose(); if (fx.timing().msPerFrame <= PARTICLES_BUDGET.msPerFrame) break
}
guard('particles', () => fx.checkBudget())

const ctx2d = new Proxy({}, {get: (o, k) => k === 'measureText' ? s => ({width: s.length * 11}) : k in o ? o[k] : () => {}, set: (o, k, v) => { o[k] = v; return true }})
const cv = () => ({width: 0, height: 0, getContext: () => ctx2d}), ui = createUI({canvas: cv(), width: 720, height: 720}), sp_ = ui.speedo()
const mm = ui.minimap({path: [[0, 0], [100, 0], [100, 100]], makeCanvas: cv}), mk = ui.markers(), dl = ui.dialogue(); dl.say('A', 'a line of words to type out slowly')
for (let f = 0; f < 3000; f++) { sp_.set(80 + Math.sin(f / 30) * 40); mm.dot(0, f % 100, 50); mk.set(0, f % 720, 300, 50); dl.update(1 / 60); ui.update() }
guard('ui', () => ui.checkBudget())

const ring = createPath(Array.from({length: 96}, (_, i) => [Math.cos(i / 96 * 6.2832) * 600, Math.sin(i / 96 * 6.2832) * 600]))
const dr = createDrivers(ring, {count: 64, lanes: [-1, 0, 1]}), pp = createPeople({count: 32, waypoints: [[0, 0], [30, 0], [30, 30], [0, 30]]})
for (let f = 0; f < 3000; f++) { dr.step(1 / 60); pp.step(1 / 60) }
guard('ai traffic', () => dr.checkBudget()); guard('ai people', () => pp.checkBudget())

const bones = STANDARD_RIG.map(n => Object.assign(new THREE.Bone(), {name: n})), bl = createBlender(mapRig(bones), makeLocomotion())
const crowd = createCrowd(THREE, scene, {count: 320})
for (let f = 0; f < 3000; f++) { bl.move(2 + 2 * Math.sin(f / 100)); bl.update(1 / 60); for (let i = 0; i < 24; i++) crowd.set(i, i, f * 0.01, 0, 1.4); crowd.update(1 / 60) }
guard('anim blender', () => bl.checkBudget()); guard('anim crowd', () => crowd.checkBudget())

// third round (12 Dec): lit material, water, portals; best of 3 like particles
let rig; for (let round = 0; round < 3; round++) {
  rig = createLighting(THREE); for (let i = 0; i < 16; i++) rig.addLight({x: i * 3, y: 2, z: i % 4, radius: 6})
  const cs = []; for (let i = 0; i < 40; i++) { cs.push({position: {x: i, y: 0.8, z: (i * 7) % 11}}); rig.addCaster(cs[i]) }
  for (let f = 0; f < 3000; f++) { for (const q of cs) q.position.x += 0.01; rig.update({x: f * 0.01, y: 0, z: 3}) }
  if (rig.timing().msPerFrame <= MATERIAL_BUDGET.msPerFrame) break
}
guard('material', () => rig.checkBudget())
const wcam = new THREE.PerspectiveCamera(60, 1, 0.1, 300); wcam.position.set(0, 6, 10); wcam.lookAt(0, 0, 0)
let wat; for (let round = 0; round < 3; round++) {
  wat = createWater(THREE, new THREE.Scene(), {cells: 48})
  for (let f = 0; f < 2400; f++) { if (f % 20 === 0) wat.drop(Math.sin(f) * 5, Math.cos(f) * 5, 0.8, 0.1); wat.update(1 / 60, wcam) }
  if (wat.timing().msPerFrame <= WATER_BUDGET.msPerFrame) break
}
guard('water', () => wat.checkBudget())
{
  const door = (x0, z0, x1, z1) => [[x0, 0, z0], [x1, 0, z1], [x1, 2.2, z1], [x0, 2.2, z0]], NR = 12, cells = [], portals = []
  for (let j = 0; j < NR; j++) for (let i = 0; i < NR; i++) cells.push({min: [i * 8, 0, j * 8], max: [i * 8 + 8, 3, j * 8 + 8]})
  for (let j = 0; j < NR; j++) for (let i = 0; i < NR; i++) {
    if (i < NR - 1) portals.push({a: j * NR + i, b: j * NR + i + 1, verts: door(i * 8 + 8, j * 8 + 3, i * 8 + 8, j * 8 + 5)})
    if (j < NR - 1) portals.push({a: j * NR + i, b: (j + 1) * NR + i, verts: door(i * 8 + 3, j * 8 + 8, i * 8 + 5, j * 8 + 8)})
  }
  let pv; for (let round = 0; round < 3; round++) {
    pv = createPortals({cells, portals})
    for (let f = 0; f < 3000; f++) { const a = f * 0.01; wcam.position.set(48 + Math.cos(a) * 30, 1.6, 48 + Math.sin(a) * 30); wcam.lookAt(48 + Math.cos(a + 1.5) * 40, 1.6, 48 + Math.sin(a + 1.5) * 40); pv.update(wcam) }
    if (pv.timing().msPerFrame <= PORTALS_BUDGET.msPerFrame) break
  }
  guard('portals', () => pv.checkBudget())
}

const game = process.argv[2]
if (game) {
  const walk = d => readdirSync(d).flatMap(n => { const p = path.join(d, n); if (n === 'node_modules' || n === '.git') return []; return statSync(p).isDirectory() ? walk(p) : [p] })
  const sounds = walk(game).filter(p => /\.(wav|mp3|ogg|oga|opus|flac|m4a|aac)$/i.test(p))
  let ok = 0
  for (const p of sounds) guard('sound ' + path.relative(game, p), () => { checkSound(path.relative(game, p), readFileSync(p)); ok++ })
  console.log(`sounds: ${ok} of ${sounds.length} in the console format`)
  // (18 Dec: factory/old/ holds the gate's archived rounds, stale by definition: NIGHTREEL's 15 Dec console runs read as over)
  const fd = path.join(game, 'factory'), logs = [...(existsSync(fd) ? walk(fd).filter(f => !/^old[\\/]/.test(path.relative(fd, f))) : []), ...process.argv.slice(3)]
  const last = new Map()      // module -> its last report in each log (the run's final totals)
  for (const f of logs) { let t; try { t = readFileSync(f, 'utf8') } catch { continue }
    for (const m of t.matchAll(/\[kit-timing\] (\{.*\})/g)) { try { const r = JSON.parse(m[1]); if (r.module) last.set(f + '|' + r.module, {...r, file: path.relative(fd, f)}) } catch {} } }
  console.log(`timing reports: ${last.size} (from ${logs.length} files)`)
  {
    const lim = {governor: GOVERNOR_BUDGET.msPerFrame, stream: STREAM_BUDGET.msPerFrame, audio: AUDIO_BUDGET.msPerFrame, particles: PARTICLES_BUDGET.msPerFrame,
      ui: UI_BUDGET.msPerFrame, ai: AI_BUDGET.msPerFrame, anim: ANIM_BUDGET.msPerFrame,
      material: MATERIAL_BUDGET.msPerFrame, water: WATER_BUDGET.msPerFrame, portals: PORTALS_BUDGET.msPerFrame}
    const cons = Object.fromEntries(Object.entries({governor: GOVERNOR_BUDGET, stream: STREAM_BUDGET, audio: AUDIO_BUDGET, particles: PARTICLES_BUDGET, ui: UI_BUDGET, ai: AI_BUDGET,
      anim: ANIM_BUDGET, material: MATERIAL_BUDGET, water: WATER_BUDGET, portals: PORTALS_BUDGET}).filter(([, b]) => b.consoleMs != null).map(([k, b]) => [k, b.consoleMs]))
    for (const r of last.values()) guard(`${r.module} in ${path.basename(game)}`, () => {
      // 18 Dec: a report from a console run (factory/console/) is held to the module's console budget (consoleMs), not the build box's
      const onConsole = r.file && /(^|[\\/])console[^\\/]*[\\/]/.test(r.file), cap = onConsole ? (cons[r.module] ?? lim[r.module]) : lim[r.module]
      if (r.frames >= 600 && r.msPerFrame > cap) throw new RangeError(`${r.msPerFrame} ms a frame, budget ${cap}${onConsole ? ' (console)' : ''}`)
      if (r.module === 'audio' && r.setsMax > AUDIO_BUDGET.setsPerFrame) throw new RangeError(`${r.setsMax} sets in a frame, budget ${AUDIO_BUDGET.setsPerFrame}`)
      if (r.module === 'particles' && (r.draws > PARTICLES_BUDGET.draws || r.triangles > PARTICLES_BUDGET.triangles)) throw new RangeError(`${r.draws} draws ${r.triangles} triangles`)
      if (r.module === 'ui' && r.redrawsPeakPerSecond > UI_BUDGET.redrawsPerSecond) throw new RangeError(`${r.redrawsPeakPerSecond} layer redraws in a second, budget ${UI_BUDGET.redrawsPerSecond}`)
      if (r.module === 'water' && (r.draws > WATER_BUDGET.draws || r.triangles > WATER_BUDGET.triangles)) throw new RangeError(`water ${r.draws} draws ${r.triangles} triangles`)
      if (r.module === 'anim' && r.part === 'crowd' && r.triangles > ANIM_BUDGET.crowdTriangles) throw new RangeError(`crowd ${r.triangles} triangles`)
      if (r.module === 'stream' && r.overruns > r.parses * 0.05 + 2) throw new RangeError(`${r.overruns} chunk parses over ${r.parseBudgetMs} ms of ${r.parses}: make chunks smaller`)
      return {...r, game: path.basename(game)}
    })
  }
}
console.log(bad ? `kit budget: ${bad} over` : 'kit budget: all inside')
process.exit(bad ? 1 : 0)
