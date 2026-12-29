// Checked-against: ultra_fast.js and three's WebGLRenderer both need a browser's WebGL2RenderingContext; nothing in the
// tools folder provides one outside a browser. This is that object for ultra-run: the WebGL2 calls three r180 and the
// Ultra renderer make, handed to GLES3 through native/ultra_native.c. Plain numeric calls go straight to the native
// function (no JS in between); only calls that take WebGL objects, pictures or return objects are wrapped here.
import {performance} from './ultra_realtime.mjs';
import {readFileSync} from 'node:fs';
import {size3d} from './ultra_size3d.mjs';
const K = JSON.parse(readFileSync(new URL('./gl-constants.json', import.meta.url), 'utf8'));

class GLObject { constructor(id) { this._ = id; } }
export class WebGLBuffer extends GLObject {} export class WebGLTexture extends GLObject {} export class WebGLProgram extends GLObject {}
export class WebGLShader extends GLObject {} export class WebGLFramebuffer extends GLObject {} export class WebGLRenderbuffer extends GLObject {}
export class WebGLVertexArrayObject extends GLObject {} export class WebGLUniformLocation extends GLObject {}
export class WebGLActiveInfo { constructor(a) { this.name = a[0]; this.size = a[1]; this.type = a[2]; } }
export class WebGLShaderPrecisionFormat { constructor(a) { this.rangeMin = a[0]; this.rangeMax = a[1]; this.precision = a[2]; } }

const id = o => o ? o._ : 0;
const UNPACK_FLIP_Y = 0x9240, UNPACK_PREMULT = 0x9241, UNPACK_CSC = 0x9243;
const f32 = v => v instanceof Float32Array ? v : new Float32Array(v), i32 = v => v instanceof Int32Array ? v : new Int32Array(v), u32 = v => v instanceof Uint32Array ? v : new Uint32Array(v);

// pixels(source, flipY, premultiply): {width, height, data} of RGBA bytes from an image, a 2D canvas or ImageData
export let pixelsOf = null;   // set by the host (it owns the image and canvas types)
export const setPixelSource = f => { pixelsOf = f; };
// SYSTEM LAYERS (ultra-run.mjs systemLayer): the runtime's own pictures, drawn after every layer a page has, on every context.
// Set once, by the runtime as it starts and before any game's code is loaded; a later call changes nothing. They do not pass
// through __setLayers, which a page's code can call, and they are walked by number, not with a list's own methods.
let systemSource = null; const ownProp = Object.defineProperty;
export const setSystemLayers = f => { if (!systemSource && typeof f === 'function') systemSource = f; };

// (a context says what it is: three.js before r163 picks its shaders by the context's class name, and SLIPSTREAM's drew
// GLSL 1 shaders with GLSL 3 words in them until it had one. The constants are on the class too, as a browser has them)
export class WebGL2RenderingContext {} export class WebGLRenderingContext {}
for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) for (const k in K) C[k] = K[k];

/** one layer's picture to the chip: premultiplied RGBA, the top row first */
const sendLayer = (n, l, fresh) => { const px = l.pixels(); if (fresh || l.tw !== l.w || l.th !== l.h) { n.texImage2D(0x0DE1, 0, 0x8058, l.w, l.h, 0, 0x1908, 0x1401, px, 0); n.texParameteri(0x0DE1, 0x2801, 0x2601); n.texParameteri(0x0DE1, 0x2800, 0x2601); n.texParameteri(0x0DE1, 0x2802, 0x812F); n.texParameteri(0x0DE1, 0x2803, 0x812F); l.tw = l.w; l.th = l.h; }
  else n.texSubImage2D(0x0DE1, 0, 0, 0, l.w, l.h, 0x1908, 0x1401, px, 0); if (l.spent) l.spent(px); l.dirty = false; };   /* (its copy is not needed again: ultra-run.mjs scanLayers) */
// THE WORDS WHILE YOUR AI BUILDS, and the last picture between two versions (ultra_stage.mjs): a layer with fx {a: how much of it is there}. A program of its own, so that every other layer costs what it did
const wordsProgram = n => { const sc = (t, src) => { const o = n.createShader(t); n.shaderSource(o, src); n.compileShader(o); if (!n.getShaderParameter(o, 0x8B81)) throw new Error('words shader: ' + n.getShaderInfoLog(o)); return o; }, p = n.createProgram();
  n.attachShader(p, sc(0x8B31, '#version 300 es\nuniform vec4 r;out highp vec2 v;void main(){vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));v=vec2(c.x,1.0-c.y);gl_Position=vec4(r.xy+c*r.zw,0.0,1.0);}'));
  n.attachShader(p, sc(0x8B30, '#version 300 es\nprecision highp float;uniform sampler2D t;uniform float a;in highp vec2 v;out vec4 o;void main(){o=texture(t,v)*a;}')); n.linkProgram(p); n.useProgram(p); n.uniform1i(n.getUniformLocation(p, 't'), 0);
  return {p, r: n.getUniformLocation(p, 'r'), a: n.getUniformLocation(p, 'a')}; };
const wordsQuad = (n, f, l, screen) => { const w = l.w * l.scale, h = l.h * l.scale; n.uniform1f(f.a, l.fx.a); n.uniform4f(f.r, l.x / screen.w * 2 - 1, 1 - (l.y + h) / screen.h * 2, w / screen.w * 2, h / screen.h * 2); n.drawArrays(0x0005, 0, 4); };
/** the same layers straight on the screen of a program that has no page yet: from the first moment of its window, while its own files are read (ultra_stage.mjs) */
export function wordsFirst(n, screen) { const f = wordsProgram(n), vao = n.createVertexArray(); return {draw(L) { n.bindFramebuffer(0x8CA9, 0); n.viewport(0, 0, screen.w, screen.h); n.enable(0x0BE2); n.blendEquation(0x8006); n.blendFuncSeparate(1, 0x0303, 1, 0x0303); n.useProgram(f.p); n.bindVertexArray(vao); n.activeTexture(0x84C0); n.pixelStorei(0x0CF5, 1);
  for (const l of L) { if (!l.tex) { l.tex = n.createTexture(); l.tw = l.th = 0; } n.bindTexture(0x0DE1, l.tex); if (l.dirty) sendLayer(n, l); wordsQuad(n, f, l, screen); }
  n.bindTexture(0x0DE1, 0); n.bindVertexArray(0); n.useProgram(0); n.disable(0x0BE2); n.blendFunc(1, 0); n.pixelStorei(0x0CF5, 4); }, end() { n.deleteProgram(f.p); n.deleteVertexArray(vao); }}; }

export function makeContext(native, canvas, attrs, screen, one = false) {   // one: asked for as WebGL 1
  const n = native.gl, gl = Object.create((one ? WebGLRenderingContext : WebGL2RenderingContext).prototype);
  for (const k in K) gl[k] = K[k];
  for (const k in n) if (!k.endsWith('EXT')) gl[k] = n[k];   // the direct calls (an extension's calls are on the extension's own object)
  let pt = [0, 0, 0], lastSplit = [0, 0, 0], swapAll = 0, backTexId = 0, covers = false, probe = null; const NONE = [];   // probe: the screen watch (ultra_watch.mjs), just before each swap
  let flipY = false, premult = false, drawFb = 0, readFb = 0, scissor = false, back = 0, dirty = false, drawn = false, kept = false, full = false;   // (kept: a game that draws straight to the screen draws into a copy while the Home card is up; full: that copy has a picture)
  // what the game last set, for the few states the runtime's own drawing (layers over the picture) changes and must put back
  const caps = new Map(), sh = {prog: 0, vao: 0, unit: 0x84C0, tex0: 0, abuf: 0, bf: [1, 0, 1, 0], be: [0x8006, 0x8006], cm: [true, true, true, true], vp: [0, 0, canvas.width, canvas.height]};
  const SZ = size3d(canvas.width, canvas.height);
  const mark = () => { if (drawFb === back) dirty = drawn = true; };
  const bound = {}, ORPHAN = process.env.ULTRA_GL_ORPHAN !== '0', DISCARD = ['1', '2'].includes(process.env.ULTRA_GL_DISCARD), LISTS = process.env.ULTRA_GL_DISCARD === '2', VAO0 = {}; let vao = VAO0;   // (vao: the vertex array in use, .list the index list bound in it: that binding is the array's own)
  // which buffer object is bound to each target, for bufferSubData below
  const bytesOf = (d, o, l) => !d ? 0 : d.BYTES_PER_ELEMENT ? (l ? l : d.length - o) * d.BYTES_PER_ELEMENT : d.byteLength;
  const ext = ' ' + screen.extensions + ' ', has = e => ext.includes(' ' + e + ' ');
  const exts = {
    EXT_texture_filter_anisotropic: has('GL_EXT_texture_filter_anisotropic') ? {TEXTURE_MAX_ANISOTROPY_EXT: 0x84FE, MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84FF} : null,
    EXT_color_buffer_float: has('GL_EXT_color_buffer_float') ? {} : null,
    EXT_color_buffer_half_float: has('GL_EXT_color_buffer_half_float') ? {} : null,
    OES_texture_float_linear: has('GL_OES_texture_float_linear') ? {} : null,
    // GPU-native compressed textures (KTX2Loader picks them): ETC2/EAC is core in GLES 3 on both consoles; ASTC only where the
    // driver lists it (the R36S's Mali blob does, Panfrost on the Ultra does not). compressedTexImage2D already passes through.
    WEBGL_compressed_texture_etc: {COMPRESSED_R11_EAC: 0x9270, COMPRESSED_SIGNED_R11_EAC: 0x9271, COMPRESSED_RG11_EAC: 0x9272, COMPRESSED_SIGNED_RG11_EAC: 0x9273, COMPRESSED_RGB8_ETC2: 0x9274, COMPRESSED_SRGB8_ETC2: 0x9275, COMPRESSED_RGB8_PUNCHTHROUGH_ALPHA1_ETC2: 0x9276, COMPRESSED_SRGB8_PUNCHTHROUGH_ALPHA1_ETC2: 0x9277, COMPRESSED_RGBA8_ETC2_EAC: 0x9278, COMPRESSED_SRGB8_ALPHA8_ETC2_EAC: 0x9279},
    WEBGL_compressed_texture_astc: has('GL_KHR_texture_compression_astc_ldr') ? {COMPRESSED_RGBA_ASTC_4x4_KHR: 0x93B0, COMPRESSED_RGBA_ASTC_6x6_KHR: 0x93B4, COMPRESSED_RGBA_ASTC_8x8_KHR: 0x93B7, COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR: 0x93D0, getSupportedProfiles: () => ['ldr']} : null,
  };
  // (23 Dec 2026) smooth edges joined in the chip's tile memory. three.js takes this up by itself for EVERY render target with samples the moment it is offered,
  // also where the driver's rules forbid it (more than one colour picture, a depth texture), so a game asks for it in its settings: "gl": {"tileSamples": true}.
  // Offered only where the driver has it. The game's part: colour on COLOR_ATTACHMENT0, depth in a renderbuffer made here with the same number of samples,
  // nothing read, copied or bound in the middle of the picture, and depth thrown away (invalidateFramebuffer) before the target is left.
  if (process.env.ULTRA_GL_TILE_SAMPLES === '1' && !one && has('GL_EXT_multisampled_render_to_texture') && native.tilesamples && native.tilesamples())
    exts.WEBGL_multisampled_render_to_texture = {RENDERBUFFER_SAMPLES_EXT: 0x8CAB, FRAMEBUFFER_INCOMPLETE_MULTISAMPLE_EXT: 0x8D56, MAX_SAMPLES_EXT: 0x8D57, FRAMEBUFFER_ATTACHMENT_TEXTURE_SAMPLES_EXT: 0x8D6C,
      renderbufferStorageMultisampleEXT: (t, s, f, w, h) => n.renderbufferStorageMultisampleEXT(t, s, f, w, h),
      framebufferTexture2DMultisampleEXT: (t, a, tt, tex, l, s) => n.framebufferTexture2DMultisampleEXT(t, a, tt, id(tex), l, s)};
  // what WebGL 1 gave as extensions is in the chip's GLES 3 itself
  if (one) Object.assign(exts, {OES_element_index_uint: {}, EXT_blend_minmax: {MIN_EXT: 0x8007, MAX_EXT: 0x8008}, WEBGL_depth_texture: {UNSIGNED_INT_24_8_WEBGL: 0x84FA}, OES_standard_derivatives: has('GL_OES_standard_derivatives') ? {FRAGMENT_SHADER_DERIVATIVE_HINT_OES: 0x8B8B} : null,
    OES_texture_float: has('GL_OES_texture_float') ? {} : null, OES_texture_half_float: has('GL_OES_texture_half_float') ? {HALF_FLOAT_OES: 0x8D61} : null, OES_texture_half_float_linear: has('GL_OES_texture_half_float_linear') ? {} : null,
    OES_vertex_array_object: {createVertexArrayOES: () => gl.createVertexArray(), bindVertexArrayOES: o => gl.bindVertexArray(o), deleteVertexArrayOES: o => gl.deleteVertexArray(o), isVertexArrayOES: o => o instanceof WebGLVertexArrayObject},
    ANGLE_instanced_arrays: {VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE: 0x88FE, drawArraysInstancedANGLE: (m, f, c, i) => gl.drawArraysInstanced(m, f, c, i), drawElementsInstancedANGLE: (m, c, t, o, i) => gl.drawElementsInstanced(m, c, t, o, i), vertexAttribDivisorANGLE: (i, d) => gl.vertexAttribDivisor(i, d)}});
  const attributes = {alpha: false, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false, desynchronized: false, xrCompatible: false, ...attrs, antialias: false};
  // SMOOTH EDGES ON THE CANVAS ITSELF (23 Dec 2026): a game that draws straight onto its canvas gets them with "gl": {"smooth": 4} in its settings and no change to the game. The samples stay in the chip's
  // tiles and the joined picture is written out once. Off where the driver has not got it. A game that draws into a picture of its own first asks with tileSamples above in its place.
  const SMOOTH = +process.env.ULTRA_GL_SMOOTH > 1 && native.backsamples && has('GL_EXT_multisampled_render_to_texture') && native.tilesamples && native.tilesamples() ? +process.env.ULTRA_GL_SMOOTH : 0; if (native.backsamples) native.backsamples(SMOOTH); if (SMOOTH) attributes.antialias = true;
  // With it, a finished picture's depth is dropped, not written to memory. A page's depth never lasts past its picture, unless it asked for the drawing to be kept. A game that did not ask keeps its depth, as before.
  const spent = native.backspent && attributes.depth && !attributes.preserveDrawingBuffer && (SMOOTH || process.env.ULTRA_GL_DROP_DEPTH === '1') ? () => { if (back) native.backspent(drawFb); } : () => {};
  // the canvas's own picture: the screen itself when screen-sized and without depth, else a buffer present() stretches
  const resize = () => { const was = back; back = native.backbuffer(canvas.width, canvas.height, !!attributes.depth || kept); backTexId = native.backtex ? native.backtex() : 0; if (drawFb === was) drawFb = back; if (readFb === was) readFb = back;
    if (kept && back && !attributes.depth) { n.bindFramebuffer(0x8CA9, back); n.framebufferRenderbuffer(0x8CA9, 0x821A, 0x8D41, 0); }   /* (it asked for no depth: with one, an old depth could hide what it draws) */
    n.bindFramebuffer(0x8CA9, drawFb); n.bindFramebuffer(0x8CA8, readFb); gl.drawingBufferWidth = canvas.width; gl.drawingBufferHeight = canvas.height; };
  Object.assign(gl, {
    canvas, drawingBufferColorSpace: 'srgb', unpackColorSpace: 'srgb', drawingBufferFormat: 0x8058,
    __resize: resize, __dirty: () => dirty, __drawn: () => { const d = drawn; drawn = false; return d; }, __hasCopy: () => back !== 0 && (!kept || full),
    /** a game whose picture is the screen itself: from its next picture on it draws into a copy, so that the card can lie over a picture that stands still. false: straight to the screen again, and the copy's memory is given back */
    __keep: on => { on = !!on; if (on === kept || on && back !== 0) return; kept = on; full = false; if (!on) native.backbuffer(1, 1, true); resize(); }, __setLayers: f => { layerSource = f; }, __setProbe: f => { probe = f; },
    /** a page that draws straight on the screen says that its every picture covers it: a clear with alpha 1, and blending that keeps it there. Then nothing has to be done for it before the swap (native showIt) */
    __covers: on => { covers = !!on; },
    // the canvas's picture goes to the screen, then the layers (HUD and menu canvases) are drawn over it at the screen's own sharpness
    __times: () => { const r = pt; pt = [0, 0, 0]; return r; },   // ms since the last ask: [layer list, copy and layer drawing, swap]
    __size3d: () => SZ.take(),   // since the last ask: the size the 3D is drawn at and the full passes over it (ultra_size3d.mjs)
    __swapMs: () => swapAll,   // ms spent handing pictures over since the start (19 Dec 2026: the wait for a graphics chip that is behind is in it)
    __last: () => lastSplit,   // the last picture handed over alone: [layer list, copy and layer drawing, swap] ms (0.3.8: the per-frame split)
    __present: () => { if (dirty) { if (kept) full = true; spent(); } dirty = false; const ta = performance.now(); let L = layerSource ? layerSource() : null; const S = systemSource ? systemSource() : null;
      if (S && S.length) { const all = []; let k = 0; if (L) for (let i = 0; i < L.length; i++) ownProp(all, k++, {value: L[i], writable: true, enumerable: true, configurable: true}); for (let i = 0; i < S.length; i++) ownProp(all, k++, {value: S[i], writable: true, enumerable: true, configurable: true}); L = all; }
      const tb = performance.now(); pt[0] += tb - ta;
      // (alone on the screen the canvas's picture is drawn as it is under layers, so that it covers the screen: whole, for native showIt)
      if ((!L || !L.length) && (LBLIT || !backTexId)) { native.present(drawFb, readFb, scissor, 0); if (probe) probe(drawFb, readFb, scissor, drawLayers); const tc = performance.now(); native.swap(covers && !back); const te = performance.now(); pt[1] += tc - tb; pt[2] += te - tc; swapAll += te - tc; lastSplit[0] = tb - ta; lastSplit[1] = tc - tb; lastSplit[2] = te - tc; return; }
      // (one pass over the screen: the canvas's picture is the first quad and the layers follow. A copy to the screen
      // and then the layers made the chip load the screen back for a second pass; ULTRA_LAYER_BLIT=1 is that old way)
      const bt = LBLIT ? 0 : backTexId;
      if (!bt) native.present(drawFb, readFb, scissor, 0); const whole = drawLayers(L || NONE, bt) || covers && !back; if (probe) probe(drawFb, readFb, scissor, drawLayers); const tc = performance.now(); native.swap(whole); const te = performance.now(); pt[1] += tc - tb; pt[2] += te - tc; swapAll += te - tc; lastSplit[0] = tb - ta; lastSplit[1] = tc - tb; lastSplit[2] = te - tc; },
    getContextAttributes: () => ({...attributes}), isContextLost: () => false,
    getSupportedExtensions: () => Object.keys(exts).filter(k => exts[k]), getExtension: name => exts[name] || null,
    enable: c => { if (c === 0x0C11) scissor = true; caps.set(c, true); n.enable(c); }, disable: c => { if (c === 0x0C11) scissor = false; caps.set(c, false); n.disable(c); },
    clear: m => { mark(); n.clear(m); }, drawArrays: (m, f, c) => { mark(); SZ.count(c, 1); n.drawArrays(m, f, c); }, drawElements: (m, c, t, o) => { mark(); SZ.count(c, 1); n.drawElements(m, c, t, o); },
    // many still things in one call, version 1 (gl.ultraList?.version). const l = gl.ultraList(64); l.set(i, vertexArray, indices, type, offset, copies, place) for each line (copies 0: not instanced; place: 16 numbers);
    // l.draw(placeUniform, lines) draws them as triangles with the program, textures and state set now. What was bound before is bound again after; the uniform keeps the last line's place.
    // A line whose vertex array was deleted, is null, or makes no sense is left out. A uniform of another program is a GL error and every line is then drawn at the place the program already held; null draws with no place sent.
    // gl.ultraList.drawn: every draw and triangle the lists have drawn so far, so whoever counts a frame (the kit's budget, the devkit) adds what came since; the size finder is told line by line.
    ...(n.drawList ? {ultraList: Object.assign(max => { const D = gl.ultraList.drawn; max = Math.max(1, Math.min(max | 0, 4096)); const w = new Uint32Array(max * 22), f = new Float32Array(w.buffer), o = new Array(max).fill(null);
      return {max, set(i, vao, count, type, offset, copies, place) { if (!(i >= 0 && i < max) || i !== (i | 0)) throw new RangeError('ultraList: no line ' + i); const a = i * 22, ok = vao instanceof WebGLVertexArrayObject && count > 0 && offset >= 0 && copies >= 0;
        o[i] = ok ? vao : null; w[a] = ok ? vao._ : 0; w[a + 1] = count; w[a + 2] = type; w[a + 3] = offset; w[a + 4] = copies; for (let k = 0; k < 16; k++) f[a + 6 + k] = place[k]; },
      draw(at, k = max) { k = Math.min(k | 0, max); if (k <= 0) return; for (let i = 0; i < k; i++) { const a = i * 22, t = w[a + 2], z = t === 0x1405 ? 4 : t === 0x1403 ? 2 : t === 0x1401 ? 1 : 0; if (!o[i] || o[i].gone) w[a] = 0; else if (z && w[a + 1] && w[a + 3] % z === 0) { const c = w[a + 4] || 1; SZ.count(w[a + 1], c); D.draws++; D.tris += Math.floor(w[a + 1] / 3) * c; } } mark(); n.drawList(at ? at._ : -1, k === max ? w : w.subarray(0, k * 22), k, sh.vao); }}; }, {version: 1, drawn: {draws: 0, tris: 0}})} : {}),
    drawArraysInstanced: (m, f, c, i) => { mark(); SZ.count(c, i); n.drawArraysInstanced(m, f, c, i); }, drawElementsInstanced: (m, c, t, o, i) => { mark(); SZ.count(c, i); n.drawElementsInstanced(m, c, t, o, i); },
    blitFramebuffer: (a, b, c, d, e, f, g, h, m, fl) => { mark(); n.blitFramebuffer(a, b, c, d, e, f, g, h, m, fl); },
    activeTexture: u => { sh.unit = u; n.activeTexture(u); },
    blendFunc: (a, b) => { sh.bf = [a, b, a, b]; n.blendFunc(a, b); }, blendFuncSeparate: (a, b, c, d) => { sh.bf = [a, b, c, d]; n.blendFuncSeparate(a, b, c, d); },
    blendEquation: a => { sh.be = [a, a]; n.blendEquation(a); }, blendEquationSeparate: (a, b) => { sh.be = [a, b]; n.blendEquationSeparate(a, b); },
    colorMask: (r, g, b, a) => { sh.cm = [!!r, !!g, !!b, !!a]; n.colorMask(r, g, b, a); }, viewport: (x, y, w, h) => { sh.vp = [x, y, w, h]; SZ.view(w, h); n.viewport(x, y, w, h); },
    pixelStorei: (p, v) => { if (p === UNPACK_FLIP_Y) flipY = !!v; else if (p === UNPACK_PREMULT) premult = !!v; else if (p !== UNPACK_CSC) n.pixelStorei(p, +v); },
    createBuffer: () => new WebGLBuffer(n.createBuffer()), createTexture: () => new WebGLTexture(n.createTexture()), createProgram: () => new WebGLProgram(n.createProgram()),
    createShader: t => new WebGLShader(n.createShader(t)), createFramebuffer: () => new WebGLFramebuffer(n.createFramebuffer()), createRenderbuffer: () => new WebGLRenderbuffer(n.createRenderbuffer()),
    createVertexArray: () => new WebGLVertexArrayObject(n.createVertexArray()),
    deleteBuffer: o => { if (!o) return; for (const t in bound) if (bound[t] === o) bound[t] = null; if (vao.list === o) vao.list = null; n.deleteBuffer(o._); }, deleteTexture: o => o && n.deleteTexture(o._), deleteProgram: o => o && n.deleteProgram(o._), deleteShader: o => o && n.deleteShader(o._),
    deleteFramebuffer: o => o && n.deleteFramebuffer(o._), deleteRenderbuffer: o => o && n.deleteRenderbuffer(o._), deleteVertexArray: o => { if (!o || o.gone) return; o.gone = true; if (sh.vao === o._) { sh.vao = 0; vao = VAO0; bound[0x8893] = vao.list || null; } n.deleteVertexArray(o._); },
    bindBuffer: (t, o) => { const b = o ? o._ : 0; if (t === 0x8892) sh.abuf = b; bound[t] = o || null; if (t === 0x8893) vao.list = o || null; n.bindBuffer(t, b); }, bindTexture: (t, o) => { const x = o ? o._ : 0; if (t === 0x0DE1 && sh.unit === 0x84C0) sh.tex0 = x; n.bindTexture(t, x); }, bindRenderbuffer: (t, o) => n.bindRenderbuffer(t, o ? o._ : 0),
    bindVertexArray: o => { sh.vao = o ? o._ : 0; vao = o || VAO0; bound[0x8893] = vao.list || null; n.bindVertexArray(sh.vao); }, bindBufferBase: (t, i, o) => { bound[t] = o || null; n.bindBufferBase(t, i, id(o)); },
    bindFramebuffer: (t, o) => { const f = o ? o._ : back; if (t === 0x8D40) drawFb = readFb = f; else if (t === 0x8CA9) drawFb = f; else readFb = f; n.bindFramebuffer(t, f); },
    useProgram: o => { sh.prog = o ? o._ : 0; n.useProgram(sh.prog); }, attachShader: (p, s) => n.attachShader(p._, s._), detachShader: (p, s) => n.detachShader(p._, s._),
    compileShader: s => n.compileShader(s._), linkProgram: p => n.linkProgram(p._), validateProgram: p => n.validateProgram(p._), shaderSource: (s, src) => n.shaderSource(s._, String(src)),
    getShaderSource: () => '', bindAttribLocation: (p, i, name) => n.bindAttribLocation(p._, i, name),
    getAttribLocation: (p, name) => n.getAttribLocation(p._, name), getUniformBlockIndex: (p, name) => n.getUniformBlockIndex(p._, name), uniformBlockBinding: (p, i, b) => n.uniformBlockBinding(p._, i, b),
    getUniformLocation: (p, name) => { const l = n.getUniformLocation(p._, name); return l < 0 ? null : new WebGLUniformLocation(l); },
    getProgramParameter: (p, k) => { const v = n.getProgramParameter(p._, k); return k === 0x8B82 || k === 0x8B80 || k === 0x8B83 ? !!v : v; },
    getShaderParameter: (s, k) => { const v = n.getShaderParameter(s._, k); return k === 0x8B81 || k === 0x8B80 ? !!v : v; },
    getProgramInfoLog: p => n.getProgramInfoLog(p._), getShaderInfoLog: s => n.getShaderInfoLog(s._),
    getActiveUniform: (p, i) => new WebGLActiveInfo(n.getActiveUniform(p._, i)), getActiveAttrib: (p, i) => new WebGLActiveInfo(n.getActiveAttrib(p._, i)),
    getActiveUniformBlockParameter: (p, i, k) => k === 0x8A43 ? new Uint32Array(n.getActiveUniformBlockIndices(p._, i)) : n.getActiveUniformBlockParameter(p._, i, k),   // (UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES)
    // (asked by a game before it makes a multisampled buffer: the sample counts every GLES 3 chip must have, up to this one's most)
    getInternalformatParameter: (t, f, k) => k === 0x80A9 ? new Int32Array([8, 4, 2].filter(c => c <= Math.min(4, n.getInts(0x8D57)[0] || 0))) : null,
    getShaderPrecisionFormat: (s, p) => new WebGLShaderPrecisionFormat(n.getShaderPrecisionFormat(s, p)),
    framebufferTexture2D: (t, a, tt, tex, l) => n.framebufferTexture2D(t, a, tt, id(tex), l), framebufferRenderbuffer: (t, a, rt, rb) => n.framebufferRenderbuffer(t, a, rt, id(rb)),
    framebufferTextureLayer: (t, a, tex, l, layer) => n.framebufferTextureLayer(t, a, id(tex), l, layer),
    uniform1f: (l, x) => l && n.uniform1f(l._, x), uniform2f: (l, x, y) => l && n.uniform2f(l._, x, y), uniform3f: (l, x, y, z) => l && n.uniform3f(l._, x, y, z), uniform4f: (l, x, y, z, w) => l && n.uniform4f(l._, x, y, z, w),
    uniform1i: (l, x) => l && n.uniform1i(l._, x), uniform2i: (l, x, y) => l && n.uniform2i(l._, x, y), uniform3i: (l, x, y, z) => l && n.uniform3i(l._, x, y, z), uniform4i: (l, x, y, z, w) => l && n.uniform4i(l._, x, y, z, w),
    uniform1ui: (l, x) => l && n.uniform1ui(l._, x), uniform2ui: (l, x, y) => l && n.uniform2ui(l._, x, y), uniform3ui: (l, x, y, z) => l && n.uniform3ui(l._, x, y, z), uniform4ui: (l, x, y, z, w) => l && n.uniform4ui(l._, x, y, z, w),
    uniform1fv: (l, v, o = 0, c = 0) => l && n.uniform1fv(l._, f32(v), o, c), uniform2fv: (l, v, o = 0, c = 0) => l && n.uniform2fv(l._, f32(v), o, c),
    uniform3fv: (l, v, o = 0, c = 0) => l && n.uniform3fv(l._, f32(v), o, c), uniform4fv: (l, v, o = 0, c = 0) => l && n.uniform4fv(l._, f32(v), o, c),
    uniform1iv: (l, v, o = 0, c = 0) => l && n.uniform1iv(l._, i32(v), o, c), uniform2iv: (l, v, o = 0, c = 0) => l && n.uniform2iv(l._, i32(v), o, c),
    uniform3iv: (l, v, o = 0, c = 0) => l && n.uniform3iv(l._, i32(v), o, c), uniform4iv: (l, v, o = 0, c = 0) => l && n.uniform4iv(l._, i32(v), o, c),
    uniform1uiv: (l, v, o = 0, c = 0) => l && n.uniform1uiv(l._, u32(v), o, c), uniform2uiv: (l, v, o = 0, c = 0) => l && n.uniform2uiv(l._, u32(v), o, c),
    uniform3uiv: (l, v, o = 0, c = 0) => l && n.uniform3uiv(l._, u32(v), o, c), uniform4uiv: (l, v, o = 0, c = 0) => l && n.uniform4uiv(l._, u32(v), o, c),
    uniformMatrix2fv: (l, t, v, o = 0, c = 0) => l && n.uniformMatrix2fv(l._, t, f32(v), o, c), uniformMatrix3fv: (l, t, v, o = 0, c = 0) => l && n.uniformMatrix3fv(l._, t, f32(v), o, c),
    uniformMatrix4fv: (l, t, v, o = 0, c = 0) => l && n.uniformMatrix4fv(l._, t, f32(v), o, c),
    vertexAttrib1fv: (i, v) => n.vertexAttrib1fv(i, f32(v)), vertexAttrib2fv: (i, v) => n.vertexAttrib2fv(i, f32(v)), vertexAttrib3fv: (i, v) => n.vertexAttrib3fv(i, f32(v)), vertexAttrib4fv: (i, v) => n.vertexAttrib4fv(i, f32(v)),
    bufferData: (t, d, u, o = 0, l = 0) => { const b = bound[t]; if (b) { b.size = typeof d === 'number' ? d : bytesOf(d, o, l); b.usage = u; b.kept = false; } n.bufferData(t, d === null || d === undefined ? 0 : d, u, o, l); },
    // A write over a buffer the chip may still be drawing from makes this driver wait or copy the whole buffer (measured
    // on the console 11 Dec 2026: 2.5 ms a frame in a doughnut). A write that replaces the whole buffer is sent as a
    // fresh buffer instead, which is the same result with no wait. With "gl": {"discardOnPrefixWrite": true} in a game's
    // settings, a write from the start of a buffer that is not STATIC_DRAW also starts a fresh buffer first: right only
    // for a game that rewrites the part it draws each time and never reads back the rest.
    // (23 Dec 2026) one buffer into another in the chip, in turn with the draws and deletes around it. Bytes that came by a copy are not in the game's own
    // arrays, so a later write over the start never throws the rest away (kept), whatever discardOnPrefixWrite says
    ...(n.copyBufferSubData ? {copyBufferSubData: (r, w, from, to, k) => { const b = bound[w]; if (b) b.kept = true; n.copyBufferSubData(r, w, from, to, k); }} : {}),
    // (25 Dec 2026) index lists too (0x8893): a whole list written again is a fresh one for every game. A shorter one over the start only with "gl": {"discardOnPrefixWrite": "all"}: a game that asked with true
    // spoke of its corners, and one list may hold several things' parts. Not measured on a console yet (REDLINE V8 writes seven lists a picture, 9 ms for 30 draws)
    bufferSubData: (t, at, d, o = 0, l = 0) => { const b = ORPHAN && (t === 0x8892 || t === 0x8A11 || t === 0x8893) ? bound[t] : null;
      if (b && at === 0 && b.size) { const k = bytesOf(d, o, l); if (k === b.size) return n.bufferData(t, d, b.usage, o, l); if (DISCARD && (LISTS || t !== 0x8893) && !b.kept && b.usage !== 0x88E4 && k < b.size) n.bufferData(t, b.size, b.usage, 0, 0); }
      n.bufferSubData(t, at, d, o, l); },
    drawBuffers: list => n.drawBuffers(list.map(b => b === 0x0405 && back ? 0x8CE0 : b)),   // (BACK on the canvas's own buffer is its first colour attachment)
    invalidateFramebuffer: (t, list) => n.invalidateFramebuffer(t, list),
    texImage2D(target, level, ifmt, a, b, c, d, e, f, g) {
      if (arguments.length <= 6) { const p = pixelsOf(c, flipY, premult, a); n.texImage2D(target, level, ifmt, p.width, p.height, 0, a, b, p.data, 0); if (p.spent) p.spent(); return; }
      if (f && !ArrayBuffer.isView(f)) { const p = pixelsOf(f, flipY, premult, d); n.texImage2D(target, level, ifmt, p.width, p.height, 0, d, e, p.data, 0); if (p.spent) p.spent(); return; }
      n.texImage2D(target, level, ifmt, a, b, c, d, e, f || null, f && g ? g * f.BYTES_PER_ELEMENT : 0); },
    texSubImage2D(target, level, x, y, a, b, c, d, e, f) {
      if (arguments.length <= 7) { const p = pixelsOf(c, flipY, premult, a); n.texSubImage2D(target, level, x, y, p.width, p.height, a, b, p.data, 0); if (p.spent) p.spent(); return; }
      if (e && !ArrayBuffer.isView(e)) { const p = pixelsOf(e, flipY, premult, c); n.texSubImage2D(target, level, x, y, p.width, p.height, c, d, p.data, 0); if (p.spent) p.spent(); return; }
      n.texSubImage2D(target, level, x, y, a, b, c, d, e || null, e && f ? f * e.BYTES_PER_ELEMENT : 0); },
    texImage3D: (t, l, i, w, h, d, b, f, ty, px, o) => n.texImage3D(t, l, i, w, h, d, b, f, ty, px || null, px && o ? o * px.BYTES_PER_ELEMENT : 0),
    texSubImage3D: (t, l, x, y, z, w, h, d, f, ty, px, o) => n.texSubImage3D(t, l, x, y, z, w, h, d, f, ty, px || null, px && o ? o * px.BYTES_PER_ELEMENT : 0),
    readPixels: (x, y, w, h, f, t, dst, o = 0) => n.readPixels(x, y, w, h, f, t, dst, o),
    getParameter(p) {
      switch (p) {
        case 0x1F02: return (one ? 'WebGL 1.0' : 'WebGL 2.0') + ' (ultra-run, ' + screen.version + ')';
        case 0x8B8C: return one ? 'WebGL GLSL ES 1.0 (ultra-run)' : 'WebGL GLSL ES 3.00 (ultra-run)';
        case 0x1F00: return 'ultra-run'; case 0x1F01: return screen.renderer;
        case 0x9245: return n.getString(0x1F00); case 0x9246: return screen.renderer;
        case 0x0BA2: case 0x0C10: return new Int32Array(n.getInts(p));           // VIEWPORT, SCISSOR_BOX
        case 0x86A3: case 0x87FF: case 0x8DF8: return new Uint32Array(n.getInts(p));   // COMPRESSED_TEXTURE_FORMATS, PROGRAM_BINARY_FORMATS, SHADER_BINARY_FORMATS: all the driver has (27 Dec 2026)
        case 0x0D3A: return new Int32Array(n.getInts(p).slice(0, 2));             // MAX_VIEWPORT_DIMS
        case 0x846E: case 0x846D: return new Float32Array(n.getFloats(p).slice(0, 2));   // line and point size ranges
        case 0x0C22: case 0x8005: return new Float32Array(n.getFloats(p));        // COLOR_CLEAR_VALUE, BLEND_COLOR
        case 0x84FF: case 0x0B21: case 0x0B73: case 0x8038: case 0x2A00: case 0x80AA: case 0x8824 + 0x10000: return n.getFloats(p)[0];
        case 0x9240: return flipY; case 0x9241: return premult; case 0x9243: return 0x9244;
        case 0x8CA6: case 0x8CAA: case 0x8894: case 0x8895: case 0x8069: case 0x8514: case 0x8B8D: case 0x85B5: case 0x8CA7: return null;   // (bindings: the callers here keep their own)
        default: return n.getInts(p)[0];
      } },
  });
  // ---- layers: 2D canvases the page marks with data-ultra-layer, drawn over the game's picture ----
  let layerSource = null, lp = null, fp = null;
  const CAPS = [0x0B71, 0x0B44, 0x0C11, 0x0B90, 0x0BE2, 0x8C89, 0x809E];   // depth test, cull, scissor, stencil, blend, rasterizer discard, alpha to coverage
  const LFRESH = process.env.ULTRA_LAYER_FRESH === '1', LGAP = +(process.env.ULTRA_LAYER_GAP || 0);
  const LBLIT = process.env.ULTRA_LAYER_BLIT === '1';
  /** -> true when the canvas's own picture lies under all of them: then alpha is 1 at every dot, and the layers' blending leaves it there */
  const drawLayers = (L, backTex) => {
    const tNow = performance.now();
    if (!lp) { const sc = (t, src) => { const o = n.createShader(t); n.shaderSource(o, src); n.compileShader(o); if (!n.getShaderParameter(o, 0x8B81)) throw new Error('layer shader: ' + n.getShaderInfoLog(o)); return o; };
      const p = n.createProgram(); n.attachShader(p, sc(0x8B31, '#version 300 es\nuniform vec4 r;uniform float f;out vec2 v;void main(){vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));v=vec2(c.x,mix(1.0-c.y,c.y,f));gl_Position=vec4(r.xy+c*r.zw,0.0,1.0);}'));
      n.attachShader(p, sc(0x8B30, '#version 300 es\nprecision mediump float;uniform sampler2D t;in vec2 v;out vec4 o;void main(){o=texture(t,v);}')); n.linkProgram(p);
      lp = {p, r: n.getUniformLocation(p, 'r'), f: n.getUniformLocation(p, 'f'), vao: n.createVertexArray()}; n.useProgram(p); n.uniform1i(n.getUniformLocation(p, 't'), 0); }
    n.bindFramebuffer(0x8CA9, 0); n.viewport(0, 0, screen.w, screen.h); for (const c of CAPS) if (c !== 0x0BE2 && caps.get(c)) n.disable(c);
    if (!caps.get(0x0BE2)) n.enable(0x0BE2); n.blendEquation(0x8006); n.blendFuncSeparate(1, 0x0303, 1, 0x0303); n.colorMask(true, true, true, true);
    n.useProgram(lp.p); n.bindVertexArray(lp.vao); n.activeTexture(0x84C0); n.pixelStorei(0x0CF5, 1);
    let first = 0, on = lp.p; for (let li = 1; li < L.length; li++) if (L[li].cover) first = li; if (first || L.length && L[0].cover) backTex = 0;   /* (a picture that covers the whole screen: nothing under it is drawn, ultra_stage.mjs) */
    if (backTex) { n.disable(0x0BE2); n.bindTexture(0x0DE1, backTex); n.uniform1f(lp.f, 1); n.uniform4f(lp.r, -1, -1, 2, 2); n.drawArrays(0x0005, 0, 4); n.uniform1f(lp.f, 0); n.enable(0x0BE2); }
    for (let li = first; li < L.length; li++) { const l = L[li]; if (!l.tex) { l.tex = n.createTexture(); l.tw = l.th = 0; }
      n.bindTexture(0x0DE1, l.tex);
      if (l.dirty && (!LGAP || !l.sentAt || tNow - l.sentAt >= LGAP)) { l.sentAt = tNow; sendLayer(n, l, LFRESH); }
      if (l.fx) { if (!fp) fp = wordsProgram(n); if (on !== fp.p) n.useProgram(on = fp.p); wordsQuad(n, fp, l, screen); continue; } if (on !== lp.p) n.useProgram(on = lp.p);
      n.uniform4f(lp.r, l.x / screen.w * 2 - 1, 1 - (l.y + l.h * l.scale) / screen.h * 2, l.w * l.scale / screen.w * 2, l.h * l.scale / screen.h * 2); n.drawArrays(0x0005, 0, 4); }
    // everything back as the game left it
    n.bindTexture(0x0DE1, sh.tex0); n.activeTexture(sh.unit); n.bindVertexArray(sh.vao); n.useProgram(sh.prog); n.bindBuffer(0x8892, sh.abuf);
    for (const c of CAPS) if (c !== 0x0BE2 && caps.get(c)) n.enable(c); if (!caps.get(0x0BE2)) n.disable(0x0BE2);
    n.blendEquationSeparate(sh.be[0], sh.be[1]); n.blendFuncSeparate(sh.bf[0], sh.bf[1], sh.bf[2], sh.bf[3]); n.colorMask(sh.cm[0], sh.cm[1], sh.cm[2], sh.cm[3]); n.viewport(sh.vp[0], sh.vp[1], sh.vp[2], sh.vp[3]);
    n.bindFramebuffer(0x8CA9, drawFb); n.bindFramebuffer(0x8CA8, readFb); return !!backTex; };
  resize();
  // (a new context's viewport is its canvas's size, whatever the chip was left with: three.js asks for it and does not set one it
  // believes is there already, so TOP CORNER, drawing at the screen's own size, was shown in a 300x150 corner; 14 Dec 2026)
  gl.viewport(0, 0, canvas.width, canvas.height); n.scissor(0, 0, canvas.width, canvas.height);
  return gl;
}
/** the runtime's own calls on a context, made so that a page which holds it cannot swap them: a page that replaced __present or
 *  __hasCopy could keep a picture of the system's, such as the remote door's question, from reaching the screen. ultra-run.mjs calls
 *  this after its own tools have put their counters round the calls (the simulator's sim-gl.mjs counts at __present) and before the page is given the context. */
export const fixCalls = gl => { const fixed = Object.freeze({writable: false, configurable: false}); for (const k of ['__resize', '__dirty', '__drawn', '__hasCopy', '__keep', '__setLayers', '__setProbe', '__times', '__present']) ownProp(gl, k, fixed); return gl; };
