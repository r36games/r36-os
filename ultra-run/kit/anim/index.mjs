// Checked-against: references/feel-bible.md (blended locomotion, no foot slide: clip speed matched to ground speed),
// references/behaviour-qa.md (T-pose, foot slide, anim/speed mismatch: uqa state anim, animSpeed), kit/lod README (30
// draws, 69,000 triangles), three.js r180 Skeleton/Bone and InstancedMesh with onBeforeCompile, 12 Dec 2026.
// Animation for the console, three parts:
//   STANDARD_RIG  17 bone names every factory character maps to (mapRig finds them in any glTF skeleton by name);
//   createBlender clips on the standard rig, crossfaded (equal weights summing to 1, at most 3 layers), locomotion by
//                 speed (idle, walk, run chosen and phase-synced so the feet do not slide), writes the bones directly;
//   createCrowd   a whole crowd of animated people in ONE draw: an instanced low-poly person whose limbs swing in the
//                 vertex shader from a per-instance phase and speed (no skinning on the CPU or GPU).
// makeLocomotion() builds idle, walk and run clips for the standard rig, for games without their own.
import {governed} from '../governor/index.mjs'
export const ANIM_BUDGET = Object.freeze({draws: 1, crowdTriangles: 24000, crowdMax: 330, layers: 3, msPerFrame: 0.02, consoleMs: 0.4})
export const STANDARD_RIG = Object.freeze(['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'])
const ALIASES = {hips: /hips|pelvis|root$/i, spine: /spine$|spine0?1?$/i, chest: /chest|spine0?2|upperchest/i, neck: /neck/i, head: /head$/i,
  upperArmL: /(left|l)[._ ]?(upper)?arm$|arm[._]?l$|upperarm[._]?l/i, lowerArmL: /(left|l)[._ ]?(fore|lower)arm|forearm[._]?l|lowerarm[._]?l/i, handL: /(left|l)[._ ]?hand$|hand[._]?l$/i,
  upperArmR: /(right|r)[._ ]?(upper)?arm$|arm[._]?r$|upperarm[._]?r/i, lowerArmR: /(right|r)[._ ]?(fore|lower)arm|forearm[._]?r|lowerarm[._]?r/i, handR: /(right|r)[._ ]?hand$|hand[._]?r$/i,
  upperLegL: /(left|l)[._ ]?(up)?(leg|thigh)$|thigh[._]?l|upleg[._]?l/i, lowerLegL: /(left|l)[._ ]?(leg|calf|shin)$|calf[._]?l|lowerleg[._]?l/i, footL: /(left|l)[._ ]?foot$|foot[._]?l$/i,
  upperLegR: /(right|r)[._ ]?(up)?(leg|thigh)$|thigh[._]?r|upleg[._]?r/i, lowerLegR: /(right|r)[._ ]?(leg|calf|shin)$|calf[._]?r|lowerleg[._]?r/i, footR: /(right|r)[._ ]?foot$|foot[._]?r$/i}

/** bones: objects with .name and .quaternion (three.js Bones). explicit: {standardName: boneName}. Throws if any is missing. */
export function mapRig(bones, explicit = {}) {
  const rig = {}, missing = []
  for (const n of STANDARD_RIG) {
    const want = explicit[n], b = want ? bones.find(x => x.name === want) : bones.find(x => x.name === n) || bones.find(x => ALIASES[n].test(x.name.replace(/^mixamorig:?/i, '')))
    if (b) rig[n] = b; else missing.push(n)
  }
  if (missing.length) throw new RangeError('rig: no bone for ' + missing.join(', ') + ' (give them in explicit)')
  return rig
}

// clip: {name, duration, speed (ground m/s the clip was made for, 0 for idle), keys: {bone: Float32Array of [t, x, y, z, w] * n}}
function sample(clip, bone, time, out) {
  const k = clip.keys[bone]; if (!k) { out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1; return out }
  const n = k.length / 5, d = clip.duration, tt = ((time % d) + d) % d
  let i = 0; while (i < n - 1 && k[(i + 1) * 5] <= tt) i++
  const j = (i + 1) % n, t0 = k[i * 5], t1 = j ? k[j * 5] : d, f = t1 > t0 ? (tt - t0) / (t1 - t0) : 0
  slerp(k, i * 5 + 1, k, j * 5 + 1, f, out); return out
}
function slerp(a, ai, b, bi, t, out) {
  let ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3]
  let c = ax * bx + ay * by + az * bz + aw * bw; if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw }
  let s0 = 1 - t, s1 = t
  if (c < 0.9995) { const o = Math.acos(c), so = Math.sin(o); s0 = Math.sin((1 - t) * o) / so; s1 = Math.sin(t * o) / so }
  const x = ax * s0 + bx * s1, y = ay * s0 + by * s1, z = az * s0 + bz * s1, w = aw * s0 + bw * s1, l = Math.hypot(x, y, z, w) || 1
  out[0] = x / l; out[1] = y / l; out[2] = z / l; out[3] = w / l; return out
}
const qx = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]
function keysOf(fn, frames, dur) { const k = new Float32Array(frames * 5); for (let i = 0; i < frames; i++) { const t = i / frames * dur, q = fn(t / dur * Math.PI * 2); k.set([t, q[0], q[1], q[2], q[3]], i * 5) } return k }

/** idle, walk (1.4 m/s) and run (4.2 m/s) on the standard rig: limbs swing round x, half a cycle apart left to right */
export function makeLocomotion() {
  const clip = (name, dur, speed, leg, knee, arm, bob) => ({name, duration: dur, speed, keys: {
    upperLegL: keysOf(p => qx(Math.sin(p) * leg), 16, dur), upperLegR: keysOf(p => qx(-Math.sin(p) * leg), 16, dur),
    lowerLegL: keysOf(p => qx(Math.max(0, -Math.cos(p)) * knee), 16, dur), lowerLegR: keysOf(p => qx(Math.max(0, Math.cos(p)) * knee), 16, dur),
    upperArmL: keysOf(p => qx(-Math.sin(p) * arm), 16, dur), upperArmR: keysOf(p => qx(Math.sin(p) * arm), 16, dur),
    spine: keysOf(p => qx(Math.sin(p * 2) * bob), 16, dur)}})
  return {idle: clip('idle', 3, 0, 0.02, 0.02, 0.04, 0.02), walk: clip('walk', 1.1, 1.4, 0.45, 0.6, 0.35, 0.03), run: clip('run', 0.7, 4.2, 0.8, 1.2, 0.7, 0.06)}
}

export function createBlender(rig, clips, {fade = 0.2, qa = null, id = 'hero'} = {}) {
  for (const n in clips) { const c = clips[n]; if (!(c.duration > 0) || !c.keys) throw new RangeError(`clip ${n}: duration and keys`); for (const b in c.keys) if (!STANDARD_RIG.includes(b)) throw new RangeError(`clip ${n}: ${b} is not a standard bone`) }
  const bones = STANDARD_RIG.filter(n => rig[n]), rest = {}
  for (const n of bones) { const q = rig[n].quaternion; rest[n] = [q.x, q.y, q.z, q.w] }
  const layers = []    // {clip, w, target, time}
  const tmp = [0, 0, 0, 1], acc = new Float32Array(4)
  const t = {frames: 0, costMs: 0, costMax: 0, fades: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  let phase = 0, cur = null, rate = 1
  const b = {
    get current() { return cur }, get layers() { return layers.length }, get rate() { return rate },
    /** crossfade to a clip over `f` seconds (the oldest layer gives way when 3 are blending) */
    play(name, f = fade) {
      const c = clips[name]; if (!c) throw new RangeError('no clip ' + name)
      if (cur === name) return; cur = name; t.fades++
      for (const L of layers) L.target = 0
      let L = layers.find(x => x.clip === c); if (!L) { if (layers.length >= ANIM_BUDGET.layers) layers.shift(); L = {clip: c, w: layers.length ? 0 : 1, target: 1, time: phase * c.duration}; layers.push(L) }
      L.target = 1; L.fadeRate = f > 0 ? 1 / f : 1e9
      for (const x of layers) x.fadeRate = L.fadeRate
      if (qa) qa.event('kit.anim.play', {id, clip: name})
    },
    /** locomotion by ground speed: idle, walk or run, playback rate set so the clip's stride matches the speed */
    move(speed) {
      const name = speed < 0.2 ? 'idle' : speed < 2.6 ? 'walk' : 'run'
      if (clips[name]) b.play(name)
      const c = clips[name]; rate = c && c.speed > 0 ? Math.max(0.5, Math.min(2, speed / c.speed)) : 1
    },
    update(dt) {
      const c0 = now(); t.frames++
      let sum = 0
      for (let i = layers.length - 1; i >= 0; i--) {
        const L = layers[i]; L.w += Math.sign(L.target - L.w) * Math.min(Math.abs(L.target - L.w), (L.fadeRate || 5) * dt)
        if (L.w <= 0 && L.target === 0) { layers.splice(i, 1); continue }
        L.time += dt * rate; sum += L.w
      }
      const top = layers[layers.length - 1]; if (top) phase = (top.time / top.clip.duration) % 1
      // phase-sync locomotion layers so feet stay in step while they cross
      for (const L of layers) if (L !== top && L.clip.speed > 0 && top && top.clip.speed > 0) L.time = phase * L.clip.duration
      for (const n of bones) {
        acc[0] = 0; acc[1] = 0; acc[2] = 0; acc[3] = 0; let w = 0
        for (const L of layers) {
          const lw = sum > 0 ? L.w / sum : 0; if (lw <= 0) continue
          if (!L.clip.keys[n]) { const r = rest[n]; tmp[0] = r[0]; tmp[1] = r[1]; tmp[2] = r[2]; tmp[3] = r[3] } else sample(L.clip, n, L.time, tmp)
          if (w === 0) { acc[0] = tmp[0]; acc[1] = tmp[1]; acc[2] = tmp[2]; acc[3] = tmp[3]; w = lw } else { slerp(acc, 0, tmp, 0, lw / (w + lw), acc); w += lw }
        }
        if (w > 0) { const q = rig[n].quaternion; if (typeof q.set === 'function') q.set(acc[0], acc[1], acc[2], acc[3]); else { q.x = acc[0]; q.y = acc[1]; q.z = acc[2]; q.w = acc[3] } }
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
    },
    uqaState() { return {anim: cur, animSpeed: rate * (clips[cur] ? clips[cur].speed : 0)} },
    timing() { return {module: 'anim', part: 'blender', frames: t.frames, fades: t.fades, msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: ANIM_BUDGET.msPerFrame} },
    checkBudget() { const r = b.timing(); if (r.frames >= 600 && r.msPerFrame > ANIM_BUDGET.msPerFrame) throw new RangeError(`anim blender costs ${r.msPerFrame} ms a frame, budget ${ANIM_BUDGET.msPerFrame}`); return r },
  }
  return b
}

// the crowd person: 6 boxes (head, body, 2 arms, 2 legs: 72 triangles), each vertex tagged with its limb and pivot height
function personGeometry(THREE) {
  const parts = [ // [w, h, d, x, y, z, limb (0 none, 1 armL, 2 armR, 3 legL, 4 legR), pivot y]
    [0.26, 0.26, 0.26, 0, 1.62, 0, 0, 0], [0.42, 0.62, 0.24, 0, 1.18, 0, 0, 0],
    [0.12, 0.6, 0.12, -0.28, 1.17, 0, 1, 1.45], [0.12, 0.6, 0.12, 0.28, 1.17, 0, 2, 1.45],
    [0.15, 0.86, 0.15, -0.11, 0.43, 0, 3, 0.86], [0.15, 0.86, 0.15, 0.11, 0.43, 0, 4, 0.86]]
  const pos = [], limb = [], idx = []
  for (const [w, h, d, x, y, z, l, py] of parts) {
    const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position, base = pos.length / 3
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); limb.push(l, py) }
    for (const i of g.index.array) idx.push(base + i)
    g.dispose()
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('limb', new THREE.Float32BufferAttribute(limb, 2)); g.setIndex(idx)
  g.computeVertexNormals(); return g
}

/** count people in ONE draw. set(i, x, z, yaw, speed) per person that moves (or once for a standing crowd);
 *  update(dt) advances time; the vertex shader swings limbs by speed (0 idle sway, 1.4 walk, 4.2 run) and per-person phase. */
export function createCrowd(THREE, scene, {count = 200, colors = [0xf2c46b, 0x5b8bd9, 0xd9605b, 0x6bc27a, 0xe8e2d0], qa = null} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > ANIM_BUDGET.crowdMax) throw new RangeError(`crowd 1 to ${ANIM_BUDGET.crowdMax}`)
  const geo = personGeometry(THREE), tris = geo.index.count / 3
  if (tris * count > ANIM_BUDGET.crowdTriangles) throw new RangeError(`crowd ${tris * count} triangles, budget ${ANIM_BUDGET.crowdTriangles}`)
  const inst = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4), anim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
  inst.setUsage(THREE.DynamicDrawUsage); anim.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('iPose', inst); geo.setAttribute('iAnim', anim); geo.instanceCount = count
  const mat = new THREE.MeshLambertMaterial({color: 0xffffff})
  const uTime = {value: 0}
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime; sh.uniforms.uPal = {value: pal}
    sh.vertexShader = 'attribute vec2 limb; attribute vec4 iPose; attribute vec4 iAnim; uniform float uTime; uniform vec3 uPal[5]; varying vec3 vTint;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n float cy = cos(iPose.w), sy = sin(iPose.w); objectNormal = vec3(objectNormal.x * cy + objectNormal.z * sy, objectNormal.y, -objectNormal.x * sy + objectNormal.z * cy);')
      .replace('#include <begin_vertex>', `vec3 transformed = position;
  float spd = iAnim.x, ph = uTime * (spd < 0.2 ? 1.2 : 5.4 * sqrt(spd / 1.4)) + iAnim.y;
  float amp = spd < 0.2 ? 0.05 : spd < 2.6 ? 0.45 : 0.8;
  float side = (limb.x == 1.0 || limb.x == 4.0) ? 1.0 : -1.0;
  if (limb.x > 0.5) { float a = sin(ph) * amp * side * (limb.x < 2.5 ? 0.8 : 1.0); float yy = transformed.y - limb.y;
    transformed.y = limb.y + yy * cos(a) - transformed.z * sin(a); transformed.z = yy * sin(a) + transformed.z * cos(a); }
  transformed.y += spd > 0.2 ? abs(sin(ph)) * 0.04 * amp : 0.0;
  transformed = vec3(transformed.x * cy + transformed.z * sy, transformed.y, -transformed.x * sy + transformed.z * cy) + iPose.xyz;
  vTint = uPal[int(iAnim.z + 0.5)];`)
    sh.fragmentShader = 'varying vec3 vTint;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vTint, opacity );')
  }
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh)
  if (colors.length < 1 || colors.length > 5) throw new RangeError('crowd: 1 to 5 colours')
  const pal = colors.map(h => new THREE.Color(h)); while (pal.length < 5) pal.push(pal[0])
  const t = {frames: 0, costMs: 0, costMax: 0, sets: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  // colour packed in one float: three components each read with fract() in the shader
  for (let i = 0; i < count; i++) { anim.array[i * 4 + 1] = (i * 2.399) % 6.283; anim.array[i * 4 + 2] = i % colors.length }
  let dirty = true
  const c = {
    mesh, triangles: tris * count, get count() { return geo.instanceCount },
    set(i, x, z, yaw = 0, speed = 0, y = 0) { const a = inst.array, k = i * 4; a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = yaw; anim.array[k] = speed; dirty = true; t.sets++ },
    /** how many are drawn (the governor's crowd step) */
    show(n) { geo.instanceCount = Math.max(0, Math.min(count, n | 0)); mesh.visible = geo.instanceCount > 0 },
    update(dt) { const c0 = now(); t.frames++; uTime.value += dt; if (dirty && (governed.animEvery <= 1 || t.frames % governed.animEvery === 0)) { inst.needsUpdate = true; anim.needsUpdate = true; dirty = false } const cc = now() - c0; t.costMs += cc; if (cc > t.costMax) t.costMax = cc },
    cost() { return {draws: geo.instanceCount ? 1 : 0, triangles: tris * geo.instanceCount} },
    timing() { return {module: 'anim', part: 'crowd', count, shown: geo.instanceCount, ...c.cost(), frames: t.frames, msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, budgetMs: ANIM_BUDGET.msPerFrame} },
    checkBudget() { const r = c.timing(); if (r.draws > ANIM_BUDGET.draws || r.triangles > ANIM_BUDGET.crowdTriangles) throw new RangeError(`crowd ${r.draws} draws ${r.triangles} triangles, budget 1 / ${ANIM_BUDGET.crowdTriangles}`); if (r.frames >= 600 && r.msPerFrame > ANIM_BUDGET.msPerFrame) throw new RangeError(`crowd costs ${r.msPerFrame} ms a frame`); return r },
  }
  return c
}
