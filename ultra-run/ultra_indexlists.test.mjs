// Checked-against: ultra_webgl2.mjs (bindBuffer, bindVertexArray, deleteBuffer, bufferSubData), ultra_buffercopy.test.mjs (the same stand-in driver). 25 Dec 2026.
// INDEX LISTS WRITTEN AGAIN WHILE THE CHIP DRAWS: a fresh buffer, and always the right one: a list belongs to its vertex array.   node --test ultra_indexlists.test.mjs
import {test} from 'node:test'; import assert from 'node:assert/strict'; import {makeContext} from './ultra_webgl2.mjs';
const I = 0x8893, A = 0x8892, DYN = 0x88E8, STA = 0x88E4;
const make = (discard = '') => { const said = [], gl = {}; let id = 0;
  for (const k of ['bindBuffer', 'bufferData', 'bufferSubData', 'deleteBuffer', 'createBuffer', 'createVertexArray', 'bindVertexArray', 'deleteVertexArray', 'getInts', 'bindFramebuffer', 'viewport', 'scissor', 'createTexture', 'bindTexture', 'activeTexture'])
    gl[k] = (...a) => { said.push([k, ...a]); return k.startsWith('create') ? ++id : k === 'getInts' ? [0, 0, 0, 0] : 0; };
  const was = process.env.ULTRA_GL_DISCARD; process.env.ULTRA_GL_DISCARD = discard; const c = makeContext({gl, backbuffer: () => 3, backtex: () => 4}, {width: 64, height: 64}, {}, {w: 64, h: 64, extensions: '', renderer: '', version: ''});
  if (was === undefined) delete process.env.ULTRA_GL_DISCARD; else process.env.ULTRA_GL_DISCARD = was; said.length = 0; return {c, said}; };
const list = (c, size, use = DYN) => { const b = c.createBuffer(); c.bindBuffer(I, b); c.bufferData(I, size, use); return b; };
const wrote = (r, k, t = I) => { r.said.length = 0; r.c.bufferSubData(t, 0, new Uint8Array(k)); return r.said.map(x => x[0] + (x[0] === 'bufferData' ? ':' + (typeof x[2] === 'number' ? x[2] : 'all') : '')).join(' '); };
test('a whole list written again is a fresh one, for every game; a part is a part', () => { const r = make(); list(r.c, 8); assert.equal(wrote(r, 8), 'bufferData:all'); assert.equal(wrote(r, 4), 'bufferSubData'); });
test('a shorter list over the start: fresh only for a game that asked for lists too', () => { let r = make('1'); list(r.c, 8); assert.equal(wrote(r, 4), 'bufferSubData', 'true speaks of corners, as before');
  const b = r.c.createBuffer(); r.c.bindBuffer(A, b); r.c.bufferData(A, 8, DYN); assert.equal(wrote(r, 4, A), 'bufferData:8 bufferSubData');
  r = make('2'); list(r.c, 8); assert.equal(wrote(r, 4), 'bufferData:8 bufferSubData'); list(r.c, 8, STA); assert.equal(wrote(r, 4), 'bufferSubData', 'a list that said it never changes'); });
test('the list follows the vertex array: the size and the buffer are those of the array in use', () => { const r = make('2'), {c} = r, a = c.createVertexArray(), b = c.createVertexArray(); const none = list(c, 6); void none;
  c.bindVertexArray(a); list(c, 8); c.bindVertexArray(b); list(c, 16); assert.equal(wrote(r, 4), 'bufferData:16 bufferSubData'); c.bindVertexArray(a); assert.equal(wrote(r, 4), 'bufferData:8 bufferSubData'); assert.equal(wrote(r, 8), 'bufferData:all');
  c.bindVertexArray(null); assert.equal(wrote(r, 4), 'bufferData:6 bufferSubData'); c.bindVertexArray(c.createVertexArray()); assert.equal(wrote(r, 4), 'bufferSubData', 'an array with no list yet'); });
test('a deleted list or array is not renewed', () => { const r = make('2'), {c} = r, d = list(c, 6), a = c.createVertexArray(); c.bindVertexArray(a); const l = list(c, 8); c.deleteBuffer(l); assert.equal(wrote(r, 4), 'bufferSubData');
  c.deleteVertexArray(a); assert.equal(wrote(r, 4), 'bufferData:6 bufferSubData', 'back to the page\'s own array'); c.deleteBuffer(d); assert.equal(wrote(r, 4), 'bufferSubData'); });
