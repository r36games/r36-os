// Checked-against: games/grandstand-burnout-20261212 js/main.js (ed99544: smoke as one InstancedBufferGeometry quad pool,
// 240/480/850 by tier, oldest-of-24 steal when full; sparks as Points; emitSmoke(x, y, z, vx, vy, vz, life, s0, s1, a)),
// kit/lod README (30 draws, 69,000 triangles a frame), kit/governor (share 0..1 per step) and factory/qa/uqa.mjs, 12 Dec 2026.
// Pooled particles for three.js: each pool is ONE draw (an instanced camera-facing quad, 2 triangles a particle), its
// arrays made once at load; emit() takes a free slot or steals the oldest of a few, nothing allocates per frame.
// Kinds: 'smoke' (soft, grows, rises, drag), 'dust' (soft, settles), 'spark' (additive, gravity, stretched along its
// speed), 'rain' and 'snow' (weather: a fixed field round the camera, wrapped, no emits). scale(share) from the governor
// cuts every pool's live cap and emit rate together.
import {onGovern, EFFECT_SHARE} from '../governor/index.mjs'
export const PARTICLES_BUDGET = Object.freeze({draws: 4, triangles: 4000, particles: 2000, msPerFrame: 0.055, consoleMs: 1.0, pools: 4})
const KINDS = {
  smoke: {grav: 0.6, drag: 0.9, add: false, stretch: 0, color: [0.86, 0.85, 0.83]},
  dust: {grav: -0.3, drag: 1.6, add: false, stretch: 0, color: [0.78, 0.7, 0.58]},
  spark: {grav: -9.8, drag: 0.4, add: true, stretch: 0.05, color: [1, 0.75, 0.35]},
  rain: {grav: 0, drag: 0, add: false, stretch: 0, color: [0.7, 0.75, 0.85], field: true},
  snow: {grav: 0, drag: 0, add: false, stretch: 0, color: [1, 1, 1], field: true},
}
const VS = `
attribute vec4 iPos; attribute vec4 iData; uniform float uStretch; varying vec2 vUv; varying float vA;
void main() {
  vUv = uv; vA = iData.z;
  vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
  vec2 q = position.xy * vec2(iData.x, iData.y);
  if (uStretch > 0.0) { vec3 v = (modelViewMatrix * vec4(iPos.w, iData.w, 0.0, 0.0)).xyz; vec2 d = v.xy; float l = length(d);
    if (l > 0.001) { d /= l; q = d * position.y * (iData.y + l * uStretch) + vec2(-d.y, d.x) * position.x * iData.x; } }
  mv.xy += q; gl_Position = projectionMatrix * mv;
}`
const FS = `
uniform vec3 uColor; uniform float uSoft; varying vec2 vUv; varying float vA;
void main() {
  vec2 c = vUv - 0.5; float r = dot(c, c) * 4.0;
  float a = vA * mix(1.0, max(0.0, 1.0 - r), uSoft);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * (uSoft > 0.5 ? 1.0 - 0.25 * r : 1.0), a);
}`

export function createParticles(THREE, scene, {pools = {}, qa = null} = {}) {
  if (!THREE || !scene) throw new RangeError('createParticles(THREE, scene, {pools})')
  const names = Object.keys(pools)
  if (names.length < 1 || names.length > PARTICLES_BUDGET.pools) throw new RangeError(`particles: 1 to ${PARTICLES_BUDGET.pools} pools (one draw each)`)
  let total = 0
  const P = {}
  for (const name of names) {
    const o = pools[name], k = KINDS[o.kind || name]
    if (!k) throw new RangeError(`particles ${name}: kind must be one of ${Object.keys(KINDS).join(', ')}`)
    const max = o.max | 0; if (max < 1 || max > 1000) throw new RangeError(`particles ${name}: max 1 to 1000`)
    total += max; if (total > PARTICLES_BUDGET.particles) throw new RangeError(`particles: ${total} in all, budget ${PARTICLES_BUDGET.particles}`)
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1)
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv)
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), iData = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4)
    iPos.setUsage(THREE.DynamicDrawUsage); iData.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('iPos', iPos); g.setAttribute('iData', iData); g.instanceCount = 0
    const col = o.color || k.color
    const mat = new THREE.ShaderMaterial({vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: k.add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {uColor: {value: new THREE.Color(col[0], col[1], col[2])}, uSoft: {value: o.kind === 'rain' || name === 'rain' ? 0 : 1}, uStretch: {value: k.stretch}}})
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 10; scene.add(mesh)
    const field = !!k.field
    P[name] = {k, max, cap: max, n: 0, mesh, g, iPos, iData, field, area: o.area || 30, height: o.height || 16,
      pos: new Float32Array(max * 3), vel: new Float32Array(max * 3), age: new Float32Array(max), life: new Float32Array(max),
      s0: new Float32Array(max), s1: new Float32Array(max), a0: new Float32Array(max), emitted: 0, stolen: 0, density: 0}
  }
  let share = 1
  const t = {frames: 0, costMs: 0, costMax: 0, peak: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  function kill(p, i) {      // swap the last live one into slot i
    const j = --p.n; if (i === j) return
    p.pos[i * 3] = p.pos[j * 3]; p.pos[i * 3 + 1] = p.pos[j * 3 + 1]; p.pos[i * 3 + 2] = p.pos[j * 3 + 2]
    p.vel[i * 3] = p.vel[j * 3]; p.vel[i * 3 + 1] = p.vel[j * 3 + 1]; p.vel[i * 3 + 2] = p.vel[j * 3 + 2]
    p.age[i] = p.age[j]; p.life[i] = p.life[j]; p.s0[i] = p.s0[j]; p.s1[i] = p.s1[j]; p.a0[i] = p.a0[j]
  }
  let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const s = {
    pools: P,
    get share() { return share },
    /** emit one particle into a pool; returns false when the governor's share says to skip this one */
    emit(name, x, y, z, vx = 0, vy = 0, vz = 0, life = 1, s0 = 0.3, s1 = 1, a = 0.6) {
      const p = P[name]; if (!p || p.field) return false
      if (share < 1 && rnd() > share) return false
      let i
      if (p.n < p.cap) i = p.n++
      else { i = 0; let best = -1; for (let k = 0; k < 8; k++) { const j = (rnd() * p.n) | 0, f = p.age[j] / p.life[j]; if (f > best) { best = f; i = j } } p.stolen++ }
      p.pos[i * 3] = x; p.pos[i * 3 + 1] = y; p.pos[i * 3 + 2] = z; p.vel[i * 3] = vx; p.vel[i * 3 + 1] = vy; p.vel[i * 3 + 2] = vz
      p.age[i] = 0; p.life[i] = life > 0.05 ? life : 0.05; p.s0[i] = s0; p.s1[i] = s1; p.a0[i] = a; p.emitted++
      return true
    },
    /** rain or snow: density 0..1 of the pool's max, falling round the camera */
    weather(name, density) {
      const p = P[name]; if (!p || !p.field) throw new RangeError(`particles: ${name} is not a weather pool`)
      p.density = density < 0 ? 0 : density > 1 ? 1 : density
      const want = Math.round(p.max * p.density * share)
      while (p.n < want) { const i = p.n++; p.pos[i * 3] = (rnd() - 0.5) * p.area; p.pos[i * 3 + 1] = rnd() * p.height; p.pos[i * 3 + 2] = (rnd() - 0.5) * p.area; p.age[i] = rnd() }
      if (p.n > want) p.n = want
      if (qa) qa.event('kit.particles.weather', {pool: name, density: p.density})
    },
    /** governor share 0..1: live caps and emit rates scale with it (dust and weather first if the game wants) */
    scale(x) { share = x < 0.1 ? 0.1 : x > 1 ? 1 : x; for (const n in P) { const p = P[n]; p.cap = Math.max(1, Math.round(p.max * share)); if (p.field) s.weather(n, p.density); else if (p.n > p.cap) p.n = p.cap } },
    /** per frame: integrate, then write each pool's instances (camera: for weather around it) */
    update(dt, camera) {
      const c0 = now(); t.frames++; let live = 0
      for (const n in P) {
        const p = P[n], k = p.k, pos = p.pos, vel = p.vel, P4 = p.iPos.array, D4 = p.iData.array
        if (p.field) {
          const cx = camera ? camera.position.x : 0, cy = camera ? camera.position.y : 0, cz = camera ? camera.position.z : 0, A = p.area, H = p.height
          const fall = n === 'snow' || k === KINDS.snow ? 1.4 : 11
          for (let i = 0; i < p.n; i++) {
            let y = pos[i * 3 + 1] - fall * dt; if (y < 0) y += H; pos[i * 3 + 1] = y
            let x = pos[i * 3] + (k === KINDS.snow ? Math.sin(y * 1.7 + i) * 0.4 * dt : 0)
            const wx = ((x - cx) % A + A * 1.5) % A - A / 2, wz = ((pos[i * 3 + 2] - cz) % A + A * 1.5) % A - A / 2
            pos[i * 3] = x
            P4[i * 4] = cx + wx; P4[i * 4 + 1] = cy - H / 2 + y; P4[i * 4 + 2] = cz + wz; P4[i * 4 + 3] = 0
            D4[i * 4] = k === KINDS.snow ? 0.09 : 0.02; D4[i * 4 + 1] = k === KINDS.snow ? 0.09 : 0.55; D4[i * 4 + 2] = k === KINDS.snow ? 0.9 : 0.35; D4[i * 4 + 3] = 0
          }
        } else {
          const drag = Math.exp(-k.drag * dt), gy = k.grav * dt
          for (let i = 0; i < p.n;) {
            const a = p.age[i] + dt
            if (a >= p.life[i]) { kill(p, i); continue }
            p.age[i] = a; const f = a / p.life[i], i3 = i * 3
            vel[i3] *= drag; vel[i3 + 1] = vel[i3 + 1] * drag + gy; vel[i3 + 2] *= drag
            pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt
            if (pos[i3 + 1] < 0) { pos[i3 + 1] = 0; vel[i3 + 1] *= -0.3 }
            const size = p.s0[i] + (p.s1[i] - p.s0[i]) * f, fade = f < 0.1 ? f * 10 : 1 - (f - 0.1) / 0.9
            P4[i * 4] = pos[i3]; P4[i * 4 + 1] = pos[i3 + 1]; P4[i * 4 + 2] = pos[i3 + 2]; P4[i * 4 + 3] = vel[i3]
            D4[i * 4] = size; D4[i * 4 + 1] = size; D4[i * 4 + 2] = p.a0[i] * fade; D4[i * 4 + 3] = vel[i3 + 1]
            i++
          }
        }
        p.g.instanceCount = p.n; p.mesh.visible = p.n > 0; if (p.n) { p.iPos.needsUpdate = true; p.iData.needsUpdate = true }
        live += p.n
      }
      if (live > t.peak) t.peak = live
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
      return live
    },
    /** draws and triangles this frame (one draw per pool with particles in it, 2 triangles a particle) */
    cost() { let d = 0, tri = 0; for (const n in P) if (P[n].n) { d++; tri += P[n].n * 2 } return {draws: d, triangles: tri} },
    timing() {
      const per = {}; for (const n in P) per[n] = {live: P[n].n, cap: P[n].cap, emitted: P[n].emitted, stolen: P[n].stolen}
      return {module: 'particles', frames: t.frames, peak: t.peak, share, ...s.cost(), pools: per,
        msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: PARTICLES_BUDGET.msPerFrame}
    },
    checkBudget() {
      const r = s.timing()
      if (r.frames >= 600 && r.msPerFrame > PARTICLES_BUDGET.msPerFrame) throw new RangeError(`particles cost ${r.msPerFrame} ms a frame, budget ${PARTICLES_BUDGET.msPerFrame}`)
      if (r.draws > PARTICLES_BUDGET.draws || r.triangles > PARTICLES_BUDGET.triangles) throw new RangeError(`particles ${r.draws} draws ${r.triangles} triangles, budget ${PARTICLES_BUDGET.draws} / ${PARTICLES_BUDGET.triangles}`)
      return r
    },
    dispose() { for (const n in P) { scene.remove(P[n].mesh); P[n].g.dispose(); P[n].mesh.material.dispose() } },
  }
  onGovern(v => s.scale(EFFECT_SHARE[Math.max(0, Math.min(3, v.effects | 0))]))   /* (the runtime frame governor's effect cap) */
  return s
}
