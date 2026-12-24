// Checked-against: kit/kit-budget.mjs (counts triangles and draws of kit parts), tools/gpu-cost (each shader's price, not how much of the screen it fills), kit/chip/price.mjs (a shader's price, not how much of the screen it fills). 23 Dec 2026.
// HOW MANY MS EACH KIND OF SURFACE COSTS A GAME'S PICTURE. Triangles and draws do not say it: BLACKLINE spent 35 of its 44 ms filling dots. In a browser, the picture the game is drawing is drawn once more with every
// surface in a flat colour of its kind; the dots of each kind are counted, and every see-through layer; dots times surface-costs.json is the ms.
//   measure(renderer, scene, camera, THREE) -> {share: {lit: .41, ...}, layers: 1.3, triangles}      judge(m, costs, {device, rate, prices}) -> {rows, total, over}
// kit/ultra_browser_test.mjs does it for any game that sets window.__r = renderer. It counts what is seen: a surface behind another is close to free on this chip.
export const KINDS = ['plain', 'picture', 'raw picture', 'corner', 'lit', 'own'];
export function kindOf(m) {
  if (m.userData && m.userData.cornerLight) return 'corner';
  if (m.isShaderMaterial) return 'own';
  if (m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial || m.isMeshToonMaterial) return 'lit';
  const t = m.map; if (!t) return 'plain'; const i = t.image, big = i && (i.width || 0) > 64; return big && !(t.minFilter === 1003 || t.minFilter === 1006) ? 'picture' : big ? 'raw picture' : 'picture';
}
export const seeThrough = m => !!m.transparent || (m.blending !== undefined && m.blending !== 1 && m.blending !== 0);

export function measure(R, scene, camera, THREE, size = 360) {
  const rt = new THREE.WebGLRenderTarget(size, size, {depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter}), px = new Uint8Array(size * size * 4), made = [], back = []; let missed = 0;
  const flat = (m, hex, add) => { if (m.isShaderMaterial) {   // (its own corners, moved as it moves them, in a flat colour)
    const f = new THREE.ShaderMaterial({vertexShader: m.vertexShader, uniforms: m.uniforms, defines: {...m.defines}, side: m.side, depthTest: m.depthTest, depthWrite: !add && m.depthWrite, glslVersion: m.glslVersion, fog: m.fog, lights: m.lights, fragmentShader: (m.glslVersion ? 'out highp vec4 flatOut;\n' : '') + `void main() { ${m.glslVersion ? 'flatOut' : 'gl_FragColor'} = vec4( ${hex.map(x => (x / 255).toFixed(6)).join(', ')}, 1.0 ); }`}); if (add) { f.transparent = true; f.blending = THREE.CustomBlending; f.blendSrc = f.blendDst = THREE.OneFactor; } made.push(f); return f; }
    const f = new THREE.MeshBasicMaterial({color: new THREE.Color().setRGB(hex[0] / 255, hex[1] / 255, hex[2] / 255, THREE.LinearSRGBColorSpace), side: m.side, alphaTest: add ? 0 : m.alphaTest || 0, map: !add && m.alphaTest ? m.map : null, depthTest: m.depthTest !== false, depthWrite: !add && m.depthWrite !== false, fog: false, toneMapped: false}); if (f.map) { f.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = diffuse;\n#include <opaque_fragment>'); }; f.customProgramCacheKey = () => 'surface-flat'; } if (add) { f.transparent = true; f.blending = THREE.CustomBlending; f.blendSrc = f.blendDst = THREE.OneFactor; f.blendEquation = THREE.AddEquation; } made.push(f); return f; };
  const was = {t: R.getRenderTarget(), auto: R.autoClear, tone: R.toneMapping, bg: scene.background, fog: scene.fog, over: scene.overrideMaterial, col: R.getClearColor(new THREE.Color()).clone(), a: R.getClearAlpha(), info: R.info.autoReset, shadow: R.shadowMap.autoUpdate, before: scene.onBeforeRender, after: scene.onAfterRender};
  const pass = pick => { scene.traverse(o => { if (!o.material) return; const w = o.material; if (w.isRawShaderMaterial || ((o.isSprite || o.isPoints || o.isLine) && !w.isShaderMaterial)) { const v = o.layers.mask; back.push(() => { o.layers.mask = v; }); o.layers.mask = 0; missed++; return; } const cb = o.onBeforeRender, ca = o.onAfterRender; back.push(() => { o.material = w; o.onBeforeRender = cb; o.onAfterRender = ca; }); o.onBeforeRender = o.onAfterRender = () => {}; o.material = Array.isArray(w) ? w.map(pick) : pick(w); }); R.setRenderTarget(rt); R.setClearColor(0, 1); R.clear(); R.render(scene, camera); R.readRenderTargetPixels(rt, 0, 0, size, size, px); for (const f of back.splice(0).reverse()) f(); };
  const share = {}, layers = {}, N = size * size; missed = 0; let triangles = 0;
  try {
    R.info.autoReset = false; R.autoClear = true; R.toneMapping = 0; scene.background = null; scene.fog = null; scene.overrideMaterial = null; R.shadowMap.autoUpdate = false; scene.onBeforeRender = scene.onAfterRender = () => {};
    const hide = () => { const f = flat({side: 0}, [0, 0, 0]); f.visible = false; return f; }, dead = hide(), t0 = R.info.render.triangles;
    pass(m => m.visible === false || seeThrough(m) ? dead : flat(m, [(KINDS.indexOf(kindOf(m)) + 1) * 20, 0, 0])); triangles = R.info.render.triangles - t0;
    for (let i = 0; i < N; i++) { const k = KINDS[Math.round(px[i * 4] / 20) - 1]; if (k) share[k] = (share[k] || 0) + 1 / N; }
    const G = [['plain', 'picture', 'corner'], ['raw picture', 'own'], ['lit']];   // (see-through, by what it costs: one colour channel for each group, 5 a layer)
    pass(m => m.visible === false ? dead : seeThrough(m) ? flat(m, G.map(g => g.includes(kindOf(m)) ? 5 : 0), true) : flat(m, [0, 0, 0]));
    const sum = [0, 0, 0]; for (let i = 0; i < N; i++) for (let j = 0; j < 3; j++) sum[j] += px[i * 4 + j] / 5; layers.cheap = sum[0] / N; layers.own = sum[1] / N; layers.lit = sum[2] / N;
  } finally { R.setRenderTarget(was.t); R.autoClear = was.auto; R.toneMapping = was.tone; scene.background = was.bg; scene.fog = was.fog; scene.overrideMaterial = was.over; R.setClearColor(was.col, was.a); R.info.autoReset = was.info; R.shadowMap.autoUpdate = was.shadow; scene.onBeforeRender = was.before; scene.onAfterRender = was.after; for (const f of made) f.dispose(); rt.dispose(); }
  return {share, layers, triangles, missed: missed / 2, by: /sqrt\( x \)/.test((THREE.ShaderChunk || {}).colorspace_pars_fragment || '') ? 'quick' : 'three'};   // (missed: sprites, plain points and raw shaders, not counted)
}
/** ms for each kind against its budget. m.by: 'three' (three.js materials as they come), 'quick' (with kit/quick-colour), or nothing for bare shaders. prices: {own: ms} from kit/chip/price.mjs, when the game's own shaders have been priced */
export function judge(m, C, {device = 'ultra', rate = 30, prices = {}} = {}) {
  const B = C.budgets[rate >= 50 ? '60' : '30'], c = k => prices[k] ?? (C.kinds[k][m.by] || C.kinds[k].ms)[device], rows = [], add = (kind, ms, screens) => rows.push({kind, ms: +ms.toFixed(2), screens: +screens.toFixed(2), budget: B[kind], over: ms > B[kind]});
  for (const k of KINDS) if (m.share[k]) add(k, m.share[k] * c(k), m.share[k]);
  const L = m.layers || {}, see = c('see-through'), n = (L.cheap || 0) + (L.own || 0) + (L.lit || 0); if (n) add('see-through', (L.cheap || 0) * see + (L.own || 0) * Math.max(see, c('own')) + (L.lit || 0) * Math.max(see, c('lit')), n);
  if (m.triangles) add('triangles', m.triangles / 1000 * C.triangles1000, 0);
  const total = +(rows.reduce((s, r) => s + r.ms, 0) + C.runtime[device]).toFixed(1); rows.sort((a, b) => b.ms - a.ms);
  return {rows, total, budget: B.total, over: [...rows.filter(r => r.over).map(r => r.kind), ...(total > B.total ? ['total'] : [])]};
}
export const line = J => 'graphics chip, worked out: ' + J.total + ' ms a picture (budget ' + J.budget + '): ' + J.rows.map(r => r.kind + ' ' + r.ms + (r.screens ? ' (' + r.screens + ' screens)' : '') + (r.over ? ' OVER ' + r.budget : '')).join(', ');
