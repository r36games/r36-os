// Checked-against: docs/engine-techniques/lighting-normal-mapping-shadows.md; OpenLara src/shaders/compose.glsl
// (BSD-2-Clause, Copyright (c) 2018 Timur "XProger" Gagiev: the light attenuation max(0, 1 - |lv|^2) on lv = (L - P) / r,
// the six-axis ambient cube and the contact-sphere occlusion a * clamp(dot(N, v)) / dot(v, v) are adapted from it, with
// attribution; licence text in kit/material/README.md), METHODS.md M13 (mediump fragment shaders sharing uniforms with
// the vertex shader fail to link on the console), kit/particles (ShaderMaterial pattern, budget shape) and
// kit/governor (share 0..1 per step), 12 Dec 2026.
// Lit material for the Mali-G31: one pass, a sun (Lambert + Blinn-Phong), a sky/ground hemisphere or six-axis ambient
// cube, up to 2 point lights picked per frame by strength at the focus point, an optional normal map (derivative frame,
// or a tangent attribute), contact-sphere shadows from up to 8 casters leaned away from the sun (no shadow pass, no
// render-target switch), linear fog, and caustics from kit/water on surfaces under the water line. Every material made
// by one rig shares the rig's uniform objects, so update() writes them once a frame.
export const MATERIAL_BUDGET = Object.freeze({draws: 0, triangles: 0, msPerFrame: 0.02, consoleMs: 0.3, lights: 2, contacts: 8, materials: 24})

const VS = `
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying float vFog;
#ifdef HAS_TANGENT
attribute vec4 tangent; varying vec4 vT;
#endif
uniform vec3 uFog;
void main() {
  vUv = uv;
  vec4 wp = vec4(position, 1.0);
  mat3 nm = mat3(modelMatrix);
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp; nm = nm * mat3(instanceMatrix);
#endif
  wp = modelMatrix * wp;
  vP = wp.xyz; vN = normalize(nm * normal);
#ifdef HAS_TANGENT
  vT = vec4(normalize(nm * tangent.xyz), tangent.w);
#endif
  vec4 mv = viewMatrix * wp;
  vFog = clamp((-mv.z - uFog.x) * uFog.y, 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}`

const FS = `
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying float vFog;
#ifdef HAS_TANGENT
varying vec4 vT;
#endif
uniform vec3 uColor; uniform vec2 uSpec;            // x strength, y shininess
uniform vec3 uSunDir; uniform vec3 uSunColor;
uniform vec3 uAmb[6];                                // +X -X +Y -Y +Z -Z (hemisphere: sides = mid)
uniform vec4 uLightPos[2]; uniform vec4 uLightColor[2];   // pos.xyz, w = 1/radius; color.rgb
uniform vec4 uContact[8]; uniform float uContactK;
uniform vec3 uFogColor;
#ifdef USE_MAP
uniform sampler2D uMap;
#endif
#ifdef USE_NORMALMAP
uniform sampler2D uNormalMap; uniform float uNormalScale;
#endif
#ifdef USE_CAUSTICS
uniform sampler2D uCaustics; uniform vec4 uCausticBox;    // minX, minZ, 1/sizeX, 1/sizeZ
uniform vec2 uCausticLevel;                              // water y, strength
#endif
vec3 ambientCube(vec3 n) {
  vec3 sq = n * n; vec3 pos = step(0.0, n);
  return sq.x * mix(uAmb[1], uAmb[0], pos.x) + sq.y * mix(uAmb[3], uAmb[2], pos.y) + sq.z * mix(uAmb[5], uAmb[4], pos.z);
}
void main() {
  vec3 N = normalize(vN);
#ifdef USE_NORMALMAP
  vec3 tn = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0; tn.xy *= uNormalScale;
#ifdef HAS_TANGENT
  vec3 T = normalize(vT.xyz - N * dot(N, vT.xyz)); vec3 B = cross(N, T) * vT.w;
  N = normalize(mat3(T, B, N) * tn);
#else
  vec3 dp1 = dFdx(vP), dp2 = dFdy(vP); vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
  vec3 dp2p = cross(dp2, N), dp1p = cross(N, dp1);
  vec3 T = dp2p * du1.x + dp1p * du2.x, B = dp2p * du1.y + dp1p * du2.y;
  float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  N = normalize(mat3(T * im, B * im, N) * tn);
#endif
#endif
  vec3 V = normalize(cameraPosition - vP);
  // contact shadows: OpenLara's sphere occlusion, spheres already leaned away from the sun on the CPU
  float occ = 1.0;
  for (int i = 0; i < 8; i++) {
    vec3 v = uContact[i].xyz - vP;
    occ *= clamp(1.0 - uContact[i].w * clamp(dot(N, v), 0.0, 1.0) / max(dot(v, v), 1e-3), 0.0, 1.0);
  }
  float sh = mix(1.0, occ, uContactK);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 H = normalize(uSunDir + V);
  float spec = uSpec.x * pow(max(dot(N, H), 0.0), uSpec.y) * ndl;
  vec3 light = ambientCube(N) * (0.55 + 0.45 * sh) + uSunColor * ndl * sh;
  for (int i = 0; i < 2; i++) {
    vec3 lv = (uLightPos[i].xyz - vP) * uLightPos[i].w;
    light += uLightColor[i].rgb * max(dot(N, normalize(lv + 1e-5)), 0.0) * max(1.0 - dot(lv, lv), 0.0);
  }
#ifdef USE_CAUSTICS
  vec2 cc = (vP.xz - uCausticBox.xy) * uCausticBox.zw;
  vec2 cf = smoothstep(vec2(0.0), vec2(0.08), cc) * (1.0 - smoothstep(vec2(0.92), vec2(1.0), cc));
  float under = step(vP.y, uCausticLevel.x);
  light += texture2D(uCaustics, clamp(cc, 0.0, 1.0)).b * uCausticLevel.y * max(N.y, 0.0) * cf.x * cf.y * under;
#endif
  vec3 base = uColor;
#ifdef USE_MAP
  base *= texture2D(uMap, vUv).rgb;
#endif
  vec3 col = base * light + uSunColor * spec * sh;
  gl_FragColor = vec4(mix(col, uFogColor, vFog), 1.0);
}`

/** precision rule (METHODS.md M13): no stage may lower precision on its own. Throws RangeError on a mismatch. */
export function checkPrecision(vs, fs) {
  const q = /\b(lowp|mediump)\b/
  if (q.test(vs) !== q.test(fs) || q.test(fs)) throw new RangeError('material shaders: keep highp in both stages (a mediump fragment shader sharing uniforms fails to link on the console)')
  return true
}

const toV = (THREE, a, d) => a ? (a.isVector3 ? a.clone() : new THREE.Vector3(a[0], a[1], a[2])) : d
const toC = (THREE, c, d) => new THREE.Color(c === undefined ? d : c)

export function createLighting(THREE, {sun = {dir: [0.4, 1, 0.3], color: 0xfff0d8, intensity: 1.2}, sky = 0xbcd4ee, ground = 0x4b4538,
  ambient = 0.55, cube = null, fog = null, contactStrength = 1, qa = null} = {}) {
  if (!THREE) throw new RangeError('createLighting(THREE, {...})')
  checkPrecision(VS, FS)
  const sd = toV(THREE, sun.dir, new THREE.Vector3(0.4, 1, 0.3)).normalize()
  const U = {
    uSunDir: {value: sd}, uSunColor: {value: toC(THREE, sun.color, 0xffffff).multiplyScalar(sun.intensity ?? 1.2)},
    uAmb: {value: Array.from({length: 6}, () => new THREE.Color())},
    uLightPos: {value: [new THREE.Vector4(0, -1e4, 0, 0), new THREE.Vector4(0, -1e4, 0, 0)]},
    uLightColor: {value: [new THREE.Vector4(), new THREE.Vector4()]},
    uContact: {value: Array.from({length: 8}, () => new THREE.Vector4(0, -1e4, 0, 0))}, uContactK: {value: contactStrength},
    uFog: {value: new THREE.Vector3(1e5, 0, 0)}, uFogColor: {value: new THREE.Color(0)},
  }
  const lights = [], casters = [], mats = []
  const t = {frames: 0, costMs: 0, costMax: 0}
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()
  // ambient: a hemisphere (sky above, ground below, the mean on the sides) unless a six-colour cube is given
  function setAmbient(c) {
    if (c) { if (c.length !== 6) throw new RangeError('ambient cube needs 6 colours: +X -X +Y -Y +Z -Z'); for (let i = 0; i < 6; i++) U.uAmb.value[i].set(c[i]); return }
    const s = new THREE.Color(sky).multiplyScalar(ambient), g = new THREE.Color(ground).multiplyScalar(ambient), m = s.clone().lerp(g, 0.5)
    U.uAmb.value[2].copy(s); U.uAmb.value[3].copy(g); for (const i of [0, 1, 4, 5]) U.uAmb.value[i].copy(m)
  }
  setAmbient(cube)
  if (fog) rig_fog(fog)
  function rig_fog(f) { U.uFogColor.value.set(f.color); U.uFog.value.set(f.near, 1 / Math.max(1e-3, f.far - f.near), 0) }
  // scratch for update(): sorted picks without allocation
  const pickI = new Int32Array(8), pickD = new Float64Array(8)
  const rig = {
    uniforms: U,
    /** a lit material: {color, map, normalMap, normalScale, specular, shininess, tangents, caustics: water.caustics} */
    material({color = 0xffffff, map = null, normalMap = null, normalScale = 1, specular = 0.15, shininess = 24, tangents = false, caustics = null, name = 'lit'} = {}) {
      if (mats.length >= MATERIAL_BUDGET.materials) throw new RangeError(`material: at most ${MATERIAL_BUDGET.materials} lit materials a rig (one program each; merge by atlas)`)
      const defines = {}
      if (map) defines.USE_MAP = ''
      if (normalMap) defines.USE_NORMALMAP = ''
      if (normalMap && tangents) defines.HAS_TANGENT = ''
      if (caustics) defines.USE_CAUSTICS = ''
      const uniforms = {...U, uColor: {value: new THREE.Color(color)}, uSpec: {value: new THREE.Vector2(specular, shininess)}}
      if (map) uniforms.uMap = {value: map}
      if (normalMap) { uniforms.uNormalMap = {value: normalMap}; uniforms.uNormalScale = {value: normalScale} }
      if (caustics) { uniforms.uCaustics = {value: caustics.texture}; uniforms.uCausticBox = {value: caustics.box}; uniforms.uCausticLevel = {value: caustics.level} }
      const m = new THREE.ShaderMaterial({name, vertexShader: VS, fragmentShader: FS, defines, uniforms, lights: false, fog: false})
      mats.push(m); return m
    },
    /** a point light candidate {x, y, z, color, intensity, radius}; the 2 strongest at the focus point are used each frame */
    addLight({x = 0, y = 2, z = 0, color = 0xffd8a0, intensity = 1, radius = 8} = {}) {
      if (!(radius > 0)) throw new RangeError('light radius must be over 0')
      const L = {x, y, z, color: new THREE.Color(color), intensity, radius, on: true}; lights.push(L); return L
    },
    /** a shadow caster: an object with .position (or {x, y, z}) and a radius; contact spheres for the 8 nearest the focus */
    addCaster(obj, {radius = 0.5, strength = 1, height = null} = {}) {
      const c = {obj, radius, strength, height}; casters.push(c); return c
    },
    removeCaster(c) { const i = casters.indexOf(c); if (i >= 0) casters.splice(i, 1) },
    setSun(dir, color, intensity) { if (dir) U.uSunDir.value.set(dir[0], dir[1], dir[2]).normalize(); if (color !== undefined) U.uSunColor.value.set(color).multiplyScalar(intensity ?? 1.2) },
    setAmbient, setFog: rig_fog,
    /** the governor's shadow step: 0..1 of the contact strength (0 = no contact shadows) */
    scale(share) { U.uContactK.value = contactStrength * (share < 0 ? 0 : share > 1 ? 1 : share) },
    /** once a frame. focus: the hero's position (lights and casters are ranked by distance to it) */
    update(focus) {
      const c0 = now(); t.frames++
      const fx = focus ? (focus.x ?? focus.position?.x ?? 0) : 0, fy = focus ? (focus.y ?? focus.position?.y ?? 0) : 0, fz = focus ? (focus.z ?? focus.position?.z ?? 0) : 0
      // lights: strength at the focus = intensity * max(0, 1 - d^2/r^2), keep the best 2 (no sort, no allocation)
      let n = 0
      pickD[0] = pickD[1] = -1; pickI[0] = pickI[1] = -1
      for (let i = 0; i < lights.length; i++) {
        const L = lights[i]; if (!L.on) continue
        const dx = L.x - fx, dy = L.y - fy, dz = L.z - fz, a = 1 - (dx * dx + dy * dy + dz * dz) / (L.radius * L.radius * 4)
        const s = L.intensity * (a > 0 ? a : 0); if (s <= 0) continue
        if (s > pickD[0]) { pickD[1] = pickD[0]; pickI[1] = pickI[0]; pickD[0] = s; pickI[0] = i } else if (s > pickD[1]) { pickD[1] = s; pickI[1] = i }
      }
      for (let k = 0; k < 2; k++) {
        const p = U.uLightPos.value[k], c = U.uLightColor.value[k]
        if (pickI[k] < 0) { p.set(0, -1e4, 0, 0); c.set(0, 0, 0, 0); continue }
        const L = lights[pickI[k]]; p.set(L.x, L.y, L.z, 1 / L.radius); c.set(L.color.r * L.intensity, L.color.g * L.intensity, L.color.b * L.intensity, 0); n++
      }
      // casters: nearest 8 to the focus; sphere leaned away from the sun by half its height, centre at its radius height
      for (let k = 0; k < 8; k++) { pickD[k] = 1e30; pickI[k] = -1 }
      for (let i = 0; i < casters.length; i++) {
        const C = casters[i], p = C.obj.position || C.obj, dx = p.x - fx, dz = p.z - fz, d = dx * dx + dz * dz
        if (d >= pickD[7]) continue
        let k = 7; while (k > 0 && pickD[k - 1] > d) { pickD[k] = pickD[k - 1]; pickI[k] = pickI[k - 1]; k-- }
        pickD[k] = d; pickI[k] = i
      }
      const sd = U.uSunDir.value, sy = sd.y > 0.2 ? sd.y : 0.2
      for (let k = 0; k < 8; k++) {
        const v = U.uContact.value[k]
        if (pickI[k] < 0) { v.set(0, -1e4, 0, 0); continue }
        const C = casters[pickI[k]], p = C.obj.position || C.obj, h = C.height ?? p.y, lean = Math.min(h, 3) * 0.5 / sy
        v.set(p.x - sd.x * lean, C.radius, p.z - sd.z * lean, C.strength * C.radius * C.radius * 1.5)
      }
      const c = now() - c0; t.costMs += c; if (c > t.costMax) t.costMax = c
      return n
    },
    timing() {
      return {module: 'material', frames: t.frames, materials: mats.length, lights: lights.length, casters: casters.length, draws: 0, triangles: 0,
        msPerFrame: t.frames ? +(t.costMs / t.frames).toFixed(4) : 0, msMax: +t.costMax.toFixed(3), budgetMs: MATERIAL_BUDGET.msPerFrame}
    },
    checkBudget() {
      const r = rig.timing()
      if (r.frames >= 600 && r.msPerFrame > MATERIAL_BUDGET.msPerFrame) throw new RangeError(`material cost ${r.msPerFrame} ms a frame, budget ${MATERIAL_BUDGET.msPerFrame}`)
      return r
    },
    shaders: {vertex: VS, fragment: FS},
    dispose() { for (const m of mats) m.dispose(); mats.length = 0 },
  }
  if (qa) qa.event('kit.material', {materials: 0})
  return rig
}

/** a tileable normal map made in code (bumps or grooves), for tests and blockout; real games use baked maps */
export function makeNormalTexture(THREE, {size = 128, kind = 'tiles', strength = 2} = {}) {
  const h = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size
    h[y * size + x] = kind === 'tiles' ? Math.min(Math.min(u * 16 % 1, 1 - u * 16 % 1), Math.min(v * 16 % 1, 1 - v * 16 % 1)) < 0.06 ? 0 : 1
      : 0.5 + 0.5 * Math.sin(u * Math.PI * 24) * Math.sin(v * Math.PI * 24)
  }
  const d = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, dx = (h[y * size + (x + 1) % size] - h[y * size + (x + size - 1) % size]) * strength, dy = (h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]) * strength
    const l = Math.hypot(dx, dy, 1)
    d[i * 4] = (-dx / l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (-dy / l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true
  return t
}
