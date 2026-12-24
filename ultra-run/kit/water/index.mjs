// Checked-against: docs/engine-techniques/water-caustics-refraction.md; OpenLara src/shaders/water.glsl and src/cache.h
// WaterCache (BSD-2-Clause, Copyright (c) 2018 Timur "XProger" Gagiev: the heightfield step v += (avg - h) * 1.4,
// v *= 0.995, h += v at a fixed 1/40 s, the raised-cosine drop, the normal (dh/dx, 64/8192, dh/dz), Schlick Fresnel with
// f0 0.12, the pow-64 sun glint x 0.5 x 1.5 and the 5 s unseen pause are adapted from it, with attribution; licence in
// kit/water/README.md), kit/material (caustics uniforms it reads), kit/particles (budget shape), 12 Dec 2026.
// Water for the Mali-G31: a small CPU heightfield (32 to 96 cells a side) stepped at 40 Hz, its normals and a caustic
// term (from the Laplacian: converging light is bright) packed in one RGBA8 texture uploaded once a step; one draw for
// the surface (vertex-displaced grid, Fresnel between a depth tint and an analytic sky, sun glint, alpha so the real
// floor drawn first shows through: no reflection or refraction render). Floors made with kit/material and
// {caustics: water.caustics} get the moving caustics under the water line. Drops for splashes and wakes.
export const WATER_BUDGET = Object.freeze({draws: 1, triangles: 4608, msPerFrame: 0.08, consoleMs: 1.2, cells: 96, minCells: 32})
const STEP = 1 / 40, MAX_STEPS = 3, UNSEEN = 5

const VS = `
uniform sampler2D uTex; uniform vec2 uWave; varying vec3 vP; varying vec2 vUv; varying float vFog; uniform vec3 uFog;
void main() {
  vUv = uv;
  vec4 t = texture2D(uTex, uv);
  vec3 p = position; p.y += (t.a - 0.5) * uWave.x;
  vec4 wp = modelMatrix * vec4(p, 1.0); vP = wp.xyz;
  vec4 mv = viewMatrix * wp; vFog = clamp((-mv.z - uFog.x) * uFog.y, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}`
const FS = `
uniform sampler2D uTex; uniform vec2 uWave; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uDeep; uniform vec3 uShallow;
uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uFogColor; uniform float uOpacity;
varying vec3 vP; varying vec2 vUv; varying float vFog;
void main() {
  vec4 t = texture2D(uTex, vUv);
  vec2 g = (t.rg - 0.5) * uWave.y;
  vec3 N = normalize(vec3(g.x, 1.0, g.y));
  vec3 V = normalize(cameraPosition - vP);
  float ndv = abs(dot(N, V));
  float F = 0.12 + 0.88 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHorizon, uZenith, clamp(R.y, 0.0, 1.0));
  vec3 body = mix(uShallow, uDeep, clamp(1.0 - ndv, 0.0, 1.0));
  float glint = pow(max(dot(R, uSunDir), 0.0), 64.0) * 0.75;
  vec3 col = mix(body, sky, F) + uSunColor * glint + uShallow * (t.b - 0.25) * 0.25;
  float a = clamp(uOpacity + F * (1.0 - uOpacity) + glint, 0.0, 1.0);
  gl_FragColor = vec4(mix(col, uFogColor, vFog), mix(a, 1.0, vFog));
}`

export function createWater(THREE, scene, {x = 0, z = 0, y = 0, sizeX = 16, sizeZ = 16, cells = 48, segments = 32, wave = 0.25,
  deep = 0x0e3a4a, shallow = 0x2f8f94, horizon = 0xcfe3f0, zenith = 0x6fa6d6, sun = {dir: [0.4, 1, 0.3], color: 0xfff0d8},
  opacity = 0.55, fog = null, causticGain = 18, causticStrength = 0.6, qa = null} = {}) {
  if (!THREE || !scene) throw new RangeError('createWater(THREE, scene, {...})')
  if (!(cells >= WATER_BUDGET.minCells && cells <= WATER_BUDGET.cells)) throw new RangeError(`water cells ${WATER_BUDGET.minCells} to ${WATER_BUDGET.cells} a side`)
  if (!(segments >= 4 && 2 * segments * segments <= WATER_BUDGET.triangles)) throw new RangeError(`water segments 4 to ${Math.floor(Math.sqrt(WATER_BUDGET.triangles / 2))}`)
  if (!(sizeX > 0 && sizeZ > 0)) throw new RangeError('water size must be over 0')
  const n = cells, N2 = n * n
  let h = new Float32Array(N2), v = new Float32Array(N2)
  const mask = new Float32Array(N2).fill(1)
  for (let i = 0; i < n; i++) { mask[i] = mask[N2 - n + i] = mask[i * n] = mask[i * n + n - 1] = 0 }   // still edge: the shore
  const tex = new Uint8Array(N2 * 4)
  const texture = new THREE.DataTexture(tex, n, n, THREE.RGBAFormat)
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter; texture.generateMipmaps = false; texture.needsUpdate = true
  const sd = new THREE.Vector3(...(sun.dir || [0.4, 1, 0.3])).normalize()
  const U = {
    uTex: {value: texture}, uWave: {value: new THREE.Vector2(wave, 6)},
    uSunDir: {value: sd}, uSunColor: {value: new THREE.Color(sun.color ?? 0xffffff)},
    uDeep: {value: new THREE.Color(deep)}, uShallow: {value: new THREE.Color(shallow)},
    uHorizon: {value: new THREE.Color(horizon)}, uZenith: {value: new THREE.Color(zenith)}, uOpacity: {value: opacity},
    uFog: {value: new THREE.Vector3(1e5, 0, 0)}, uFogColor: {value: new THREE.Color(0)},
  }
  if (fog) { U.uFogColor.value.set(fog.color); U.uFog.value.set(fog.near, 1 / Math.max(1e-3, fog.far - fog.near), 0) }
  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segments, segments); geo.rotateX(-Math.PI / 2)
  const mat = new THREE.ShaderMaterial({vertexShader: VS, fragmentShader: FS, uniforms: U, transparent: true, depthWrite: false, lights: false, fog: false})
  const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.renderOrder = 5; scene.add(mesh)
  // caustics for kit/material: the texture's blue channel over the water's box, under the water line
  const caustics = {texture, box: new THREE.Vector4(x - sizeX / 2, z - sizeZ / 2, 1 / sizeX, 1 / sizeZ), level: new THREE.Vector2(y, causticStrength)}
  let acc = 0, unseen = 0, steps = 0, drops = 0, paused = false
  const t = {frames: 0, costMs: 0, costMax: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3(new THREE.Vector3(x - sizeX / 2, y - 1, z - sizeZ / 2), new THREE.Vector3(x + sizeX / 2, y + 1, z + sizeZ / 2))
  let seed = 9001; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const noise = new Float32Array(N2); for (let k = 0; k < N2; k++) noise[k] = (rnd() - 0.5) * 0.0004
  function step() {
    const H = h, Vv = v
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i, avg = (H[k - 1] + H[k + 1] + H[k - n] + H[k + n]) * 0.25
      let vel = (Vv[k] + (avg - H[k]) * 1.4) * 0.995
      Vv[k] = vel * mask[k]
    }
    const o = (steps * 7919) % N2                     // a fixed noise table read at a moving offset: no random calls a cell
    for (let k = 0; k < N2; k++) { const q = k + o; H[k] = (H[k] + Vv[k] + noise[q < N2 ? q : q - N2]) * mask[k] }
    steps++
  }
  function pack() {
    const H = h, sc = 127.5 / Math.max(1e-3, wave), G = causticGain, gs = n / 8 * 127
    for (let j = 1; j < n - 1; j++) for (let i = 1, k = j * n + 1; i < n - 1; i++, k++) {   // the shore ring stays flat (packed at load)
      const hk = H[k], l = H[k - 1], r = H[k + 1], u = H[k - n], d = H[k + n]
      let c = 0.5 - (l + r + u + d - 4 * hk) * G; c = c < 0 ? 0 : c > 1 ? 1 : c
      let gx = 128 + (l - r) * gs, gz = 128 + (u - d) * gs, ha = 128 + hk * sc
      const o = k << 2
      tex[o] = gx < 0 ? 0 : gx > 255 ? 255 : gx; tex[o + 1] = gz < 0 ? 0 : gz > 255 ? 255 : gz; tex[o + 2] = c * c * 255; tex[o + 3] = ha < 0 ? 0 : ha > 255 ? 255 : ha
    }
    texture.needsUpdate = true
  }
  for (let k = 0; k < N2; k++) { const o = k << 2; tex[o] = tex[o + 1] = tex[o + 3] = 128; tex[o + 2] = 64 }
  pack()
  const w = {
    mesh, texture, caustics,
    get heights() { return h }, get steps() { return steps }, get paused() { return paused },
    /** a splash or wake at world x, z: a raised-cosine bump (OpenLara's drop), radius in metres, strength in metres */
    drop(px, pz, radius = 0.6, strength = 0.15) {
      const ci = (px - (x - sizeX / 2)) / sizeX * n, cj = (pz - (z - sizeZ / 2)) / sizeZ * n, ri = radius / sizeX * n, rj = radius / sizeZ * n
      if (ci < -ri || cj < -rj || ci > n + ri || cj > n + rj) return false
      const i0 = Math.max(1, Math.floor(ci - ri)), i1 = Math.min(n - 2, Math.ceil(ci + ri)), j0 = Math.max(1, Math.floor(cj - rj)), j1 = Math.min(n - 2, Math.ceil(cj + rj))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let d = 1 - Math.hypot((i - ci) / ri, (j - cj) / rj); if (d <= 0) continue
        d = 0.5 - Math.cos(d * Math.PI) * 0.5; h[j * n + i] += d * strength
      }
      drops++; unseen = 0; return true
    },
    /** height of the surface at world x, z (for floating things and the camera's under-water test) */
    heightAt(px, pz) {
      const i = Math.round((px - (x - sizeX / 2)) / sizeX * (n - 1)), j = Math.round((pz - (z - sizeZ / 2)) / sizeZ * (n - 1))
      if (i < 0 || j < 0 || i >= n || j >= n) return y
      return y + h[j * n + i]
    },
    isUnder(p) { const px = p.x ?? p.position.x, py = p.y ?? p.position.y, pz = p.z ?? p.position.z; return py < w.heightAt(px, pz) && Math.abs(px - x) < sizeX / 2 && Math.abs(pz - z) < sizeZ / 2 },
    /** once a frame: fixed 40 Hz steps (at most 3 a frame), paused after 5 s out of view */
    update(dt, camera) {
      const c0 = now(); t.frames++
      if (camera) {
        camera.updateMatrixWorld(); pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm)
        unseen = frustum.intersectsBox(box) ? 0 : unseen + dt
      }
      if (!mesh.visible) unseen += dt                    // hidden by the game or by kit/portals: counts as out of view
      paused = unseen > UNSEEN
      if (!paused) {
        acc += dt; let k = 0
        while (acc >= STEP && k < MAX_STEPS) { step(); acc -= STEP; k++ }
        if (acc > STEP) acc = STEP
        if (k) pack()
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
    },
    /** the governor's water step: share 0..1 of the caustic strength and wave height */
    scale(share) { const s = share < 0 ? 0 : share > 1 ? 1 : share; caustics.level.y = causticStrength * s; U.uWave.value.x = wave * (0.5 + 0.5 * s) },
    cost() { return {draws: mesh.visible ? 1 : 0, triangles: mesh.visible ? 2 * segments * segments : 0} },
    timing() {
      return {module: 'water', frames: t.frames, cells: n, steps, drops, paused, ...w.cost(),
        msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: WATER_BUDGET.msPerFrame}
    },
    checkBudget() {
      const r = w.timing()
      if (r.frames >= 600 && r.msPerFrame > WATER_BUDGET.msPerFrame) throw new RangeError(`water cost ${r.msPerFrame} ms a frame, budget ${WATER_BUDGET.msPerFrame}`)
      if (r.draws > WATER_BUDGET.draws || r.triangles > WATER_BUDGET.triangles) throw new RangeError(`water ${r.draws} draws ${r.triangles} triangles`)
      return r
    },
    shaders: {vertex: VS, fragment: FS},
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); texture.dispose() },
  }
  if (qa) qa.event('kit.water', {cells: n, sizeX, sizeZ})
  return w
}
