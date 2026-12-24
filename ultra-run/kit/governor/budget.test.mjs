// Checked-against: governor.test.mjs (late frames, not full ones): when the view is cut, when it comes back, and that the two never flicker. The same test is in the site's tests.
// Run: node --test ultra-run/kit/governor/budget.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; 
import {createBudget, VIEW_CUT} from './index.mjs';
const run = (b, sec, t, counts = true) => { const L = []; for (let i = 0; i < Math.round(sec * 30); i++) { const r = b.note(typeof t === 'function' ? t(b) : t, 10, counts); L.push([r.view, r.detail]); } return L; }, make = () => createBudget({tris: 60000, draws: 80, fps: 30});
test('over for a second: the view is cut; room again: all of it comes back, smoothly, the detail last', () => {
  const b = make(); run(b, 1.1, 90000); assert.ok(b.view < 0.7 && !b.detail, b.view + ' ' + b.detail); run(b, 2.8, 20000); assert.ok(b.view < 0.7, 'not at once'); const L = run(b, 12, 20000); assert.equal(b.view, 1); assert.equal(b.detail, true);
  let jump = 0; for (let i = 1; i < L.length; i++) jump = Math.max(jump, L[i][0] - L[i - 1][0]); assert.ok(jump < 0.01, 'a hundredth a frame at most: ' + jump); assert.ok(L.findIndex(x => x[1]) >= L.findIndex(x => x[0] === 1), 'the detail after the view');
});
test('half a second over is nothing; a quarter of the view is never taken twice by one short peak', () => { const b = make(); run(b, 0.5, 90000); assert.equal(b.view, 1); run(b, 0.1, 10000); run(b, 0.5, 90000); assert.equal(b.view, 1); });
test('a scene that is simply too full settles: a few changes, further and further apart, never a flicker', () => {
  const b = make(); let was = 1, dir = 0, turns = 0; const at = []; for (let i = 0; i < 30 * 300; i++) { b.note(78000 * b.view * b.view + (b.detail ? 9000 : 0), 10); const d = Math.sign(b.view - was); if (d && d !== dir) { turns++; at.push(i / 30); dir = d; } was = b.view; }
  assert.ok(turns <= 8, turns + ' changes of direction in five minutes: ' + at.map(x => x.toFixed(0)).join(' ')); assert.ok(78000 * b.view * b.view <= 60000, 'and it stays inside the limit');
});
test('a loading screen cuts nothing, and time spent on one gives nothing back', () => { const b = make(); run(b, 5, 104863, false); assert.equal(b.view, 1); run(b, 1.1, 90000); const v = b.view; run(b, 20, 1000, false); assert.equal(b.view, v); });
test('it never goes below four cuts, and draws count as triangles do', () => { const b = createBudget({tris: 60000, draws: 80, fps: 30}); for (let i = 0; i < 600; i++) b.note(100, 200); assert.ok(Math.abs(b.view - VIEW_CUT ** 4) < 1e-9); assert.equal(b.detail, false); });
