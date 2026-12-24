// Checked-against: gl.ultraList in ultra_webgl2.mjs, 23 Dec 2026. node draw-list.test.mjs : what the wrapper hands to the native call, with good lists and with bad ones. No GL here: the picture and the time are measured on a device.
import {readFileSync} from 'node:fs'; import {fileURLToPath} from 'node:url'; import assert from 'node:assert/strict';
const s = readFileSync(fileURLToPath(new URL('../ultra_webgl2.mjs', import.meta.url)), 'utf8'), i = s.indexOf('...(n.drawList ?'), j = s.indexOf('drawArraysInstanced: (m, f, c, i)', i), d = s.match(/deleteVertexArray: o => \{.*?\} *,/)[0];
class VAO { constructor(id) { this._ = id; } }
const calls = [], sh = {vao: 7}; let marks = 0;
const n = {drawList: (at, w, k, vao) => calls.push({at, w: Uint32Array.from(w), k, vao}), deleteVertexArray: () => {}};
const seen = {corners: 0, draws: 0}, SZ = {count: (c, i) => { seen.corners += c * i; seen.draws++; }}, gl = new Function('n', 'sh', 'mark', 'WebGLVertexArrayObject', 'SZ', `const bound = {}, VAO0 = {}; let vao = VAO0; const gl = {${s.slice(i, j)} ${d}}; return gl;`)(n, sh, () => marks++, VAO, SZ);   // (bound, VAO0, vao: what the wrapper keeps beside its calls since 25 Dec 2026)
const M = Array.from({length: 16}, (_, k) => k + .5), US = 0x1403, last = () => calls.at(-1);
assert.equal(gl.ultraList.version, 1);
const l = gl.ultraList(4), a = new VAO(3), b = new VAO(4);
l.set(0, a, 300, US, 60, 0, M); l.set(1, b, 90, US, 0, 5, M); l.draw({_: 12}, 2);
assert.equal(last().at, 12); assert.equal(last().k, 2); assert.equal(last().vao, 7); assert.equal(last().w.length, 44);
assert.deepEqual([...last().w.slice(0, 5)], [3, 300, US, 60, 0]); assert.deepEqual([...last().w.slice(22, 27)], [4, 90, US, 0, 5]); assert.deepEqual([...new Float32Array(last().w.buffer, 24, 16)], M);
gl.deleteVertexArray(a); l.draw({_: 12}, 2); assert.equal(last().w[0], 0, 'a deleted vertex array is left out'); assert.equal(last().w[22], 4);
sh.vao = 4; gl.deleteVertexArray(b); assert.equal(sh.vao, 0, 'deleting the bound one leaves none bound'); gl.deleteVertexArray(b); gl.deleteVertexArray(null);
l.draw(null, 1e9); assert.equal(last().k, 4); assert.equal(last().w.length, 88); assert.equal(last().at, -1);
const c = calls.length; l.draw(null, 0); l.draw(null, -3); l.draw(null, NaN); assert.equal(calls.length, c); assert.equal(marks, c);
const e = new VAO(9); for (const bad of [[null, 3, US, 0, 0], [{_: 9}, 3, US, 0, 0], [e, -3, US, 0, 0], [e, NaN, US, 0, 0], [e, 3, US, -2, 0], [e, 3, US, 0, -1]]) { l.set(2, ...bad, M); l.draw(null, 3); assert.equal(last().w[44], 0); }
for (const at of [-1, 4, 1.5, NaN]) assert.throws(() => l.set(at, e, 3, US, 0, 0, M), RangeError);
assert.equal(gl.ultraList(1e9).max, 4096); assert.equal(gl.ultraList(-1).max, 1);
// the triangles are the same with the list on and off: the same still things, drawn one by one through the wrapper's own calls and as a list, counted by the size finder, by the list's own total and by the C side's sum
{ const one = s.slice(s.indexOf('clear: m => { mark();'), s.indexOf('// many still things in one call')), two = s.slice(j, s.indexOf('blitFramebuffer:', j)), z = {corners: 0, draws: 0}, plain = new Function('n', 'mark', 'SZ', `return {${one} ${two}}`)({drawElements() {}, drawElementsInstanced() {}}, () => {}, {count: (c, i) => { z.corners += c * i; z.draws++; }});
  const things = [[5, 300, US, 60, 0], [6, 90, 0x1405, 8, 5], [7, 36000, US, 0, 0], [8, 12, 0x1401, 3, 40], [9, 6, US, 0, 0]], C = readFileSync(fileURLToPath(new URL('./ultra_native.c', import.meta.url)), 'utf8'); let tris = 0;
  for (const [, c, t, o, i] of things) { if (i) plain.drawElementsInstanced(4, c, t, o, i); else plain.drawElements(4, c, t, o); tris += c / 3 * (i || 1); }
  const L = gl.ultraList(8), was = {...gl.ultraList.drawn}, s0 = {...seen}; things.forEach(([v, ...q], k) => L.set(k, new VAO(v), ...q, M)); L.set(5, null, 300, US, 0, 0, M); L.set(6, new VAO(3), 300, US, 1, 0, M); L.set(7, new VAO(3), 300, 0x1406, 0, 0, M); L.draw({_: 1});   // (three lines the C side leaves out: no vertex array, a crooked offset, a wrong type)
  assert.equal(gl.ultraList.drawn.tris - was.tris, tris); assert.equal(gl.ultraList.drawn.draws - was.draws, things.length); assert.deepEqual({corners: seen.corners - s0.corners, draws: seen.draws - s0.draws}, z); assert.equal(z.corners, tris * 3);
  assert.match(C, /tally\(GL_TRIANGLES, \(GLsizei\)w\[1\], w\[4\] \? \(GLsizei\)w\[4\] : 1\)/, 'the C side counts each line of a list too'); }
console.log('draw list wrapper ok');
