// Checked-against: kit/shell/ultra-shell.mjs warmScene, createShell sh.warm (warm-start, 15 Dec 2026).  node --test kit/shell/warm.test.mjs
import {test} from 'node:test'; import assert from 'node:assert/strict';
const {warmScene} = await import('./ultra-shell.mjs');
const fakeRenderer = () => { const log = []; let rt = null; return {log, initTexture: t => log.push('tex'), compile: () => log.push('compile'), render: () => log.push('render:' + (rt ? 'rt' : 'canvas')), getRenderTarget: () => rt, setRenderTarget: x => { rt = x; }}; };
const scene = {traverse(f) { f({material: {map: {isTexture: true}, color: 1}}); f({material: [{normalMap: {isTexture: true}}]}); f({}); }};
test('warmScene uploads every texture once, compiles, then draws the screen\'s kind and a game\'s own kind once offscreen and puts the target back', async () => {
  const r = fakeRenderer(); let disposed = 0;
  class RT { dispose() { disposed++; } }
  const out = await warmScene(r, scene, {}, {THREE: {WebGLRenderTarget: RT}});
  assert.deepEqual(r.log, ['tex', 'tex', 'compile', 'render:rt', 'render:rt']); assert.equal(out.textures, 2); assert.equal(r.getRenderTarget(), null); assert.equal(disposed, 2);
  const one = fakeRenderer(); await warmScene(one, scene, {}, {THREE: {WebGLRenderTarget: RT}, screenOnly: true}); assert.equal(one.log.filter(x => x === 'render:rt').length, 1); assert.equal(disposed, 3);
});
test('warmScene without THREE draws to the canvas under the card; the shared loader prewarm is used when there', async () => {
  const r = fakeRenderer(), seen = [];
  await warmScene(r, scene, {}, {loader: {prewarm: async () => seen.push('prewarm')}});
  assert.deepEqual(seen, ['prewarm']); assert.deepEqual(r.log, ['render:canvas']);
});
test('warmScene never throws on a missing renderer, scene or a failing compile', async () => {
  assert.deepEqual(await warmScene(null, scene, {}), {ms: 0, textures: 0});
  const r = fakeRenderer(); r.compile = () => { throw new Error('x'); };
  await warmScene(r, scene, {});
  assert.ok(r.log.includes('render:canvas'));
});
