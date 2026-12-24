// node --test ultra_framegov.test.mjs: the frame governor on a recorded frame trace (dev/govtraces), with its own clock
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createFrameGovernor, governOn, readTrace, classify, AXES} from './ultra_framegov.mjs';

const B = 1000 / 30, TRACE = readTrace(readFileSync(new URL('./dev/govtraces/demo-30-fake.jsonl', import.meta.url), 'utf8'));
// play the trace (looped to `seconds`) through a governor; map(rec, i, gov, t) may change each record
const play = (seconds, map = r => r, opts = {}) => { let t = 0; const g = createFrameGovernor({budgetMs: B, now: () => t, ...opts});
  for (let i = 0; t < seconds * 1000; i++) { const r = map({...TRACE[i % TRACE.length]}, i, g, t); t += Math.max(B, r.frameMs || B); g.frame(r, true); g.changed(); }
  return g.report(); };
const gpuHeavy = r => { const f = Math.max(50, (r.fragmentMs || 10) * 4.8); return {...r, frameMs: f, fragmentMs: f, bound: 'fragment'}; };
const cpuHeavy = r => ({...r, frameMs: 45, jsMs: 38, drawMs: 4, swapMs: 0, fragmentMs: 8, vertexMs: 4, memoryMs: 5, cpuMs: 42, bound: 'cpu'});

test('the recorded demo trace at its locked 30 holds full detail (nothing to cut, nothing flickers)', () => {
  const rep = play(60); assert.equal(rep.level, 0, JSON.stringify(rep.steps)); assert.equal(rep.values.res, 1);
});

test('GPU-bound (fragment counters): render scale comes down first, then effect caps; CPU cuts untouched', () => {
  const rep = play(40, gpuHeavy);
  assert.ok(rep.level >= 3, 'stepped down: ' + rep.level); assert.equal(rep.steps[0][3], 'res'); assert.equal(rep.steps[0][4], .95);
  assert.ok(rep.values.res < 1 && rep.values.res >= .65); assert.equal(rep.values.animEvery, 1); assert.equal(rep.values.farUpdateEvery, 1);
  assert.ok(rep.steps.every(s => s[1] === 'down'), 'never gave a step back while still GPU-bound');
});

test('CPU-bound: animation rate, then far-object updates; never the render scale', () => {
  const rep = play(40, cpuHeavy);
  assert.equal(rep.steps[0][3], 'animEvery'); assert.equal(rep.values.res, 1); assert.ok(rep.values.farUpdateEvery > 1, JSON.stringify(rep.values));
});

test('without counters (normal play): over budget while our code fits is GPU-bound and gets the render-scale ladder', () => {
  assert.equal(classify({frameMs: 45, jsMs: 5, drawMs: 2, swapMs: 1}, B).bound, 'fragment');
  assert.equal(classify({frameMs: 45, jsMs: 36, drawMs: 2, swapMs: 1}, B).bound, 'cpu');
  const rep = play(30, () => ({frameMs: 46, jsMs: 4, drawMs: 3, swapMs: 1}));
  assert.equal(rep.steps[0][3], 'res'); assert.ok(rep.level >= 2);
});

test('a spike drops at once, inside the window', () => {
  const rep = play(20, (r, i, g, t) => (t > 12000 && t < 12300 ? {...r, frameMs: 90, fragmentMs: 85, bound: 'fragment'} : r));
  assert.equal(rep.steps.length, 1, JSON.stringify(rep.steps)); assert.equal(rep.steps[0][2], 'spike:fragment');
  assert.ok(rep.steps[0][0] < 12.4, 'stepped within the spike: ' + rep.steps[0][0]);
});

test('recovers slowly: no step back before 10 s clean, then all the way back, one step at a time', () => {
  const rep = play(200, (r, i, g, t) => (t < 30000 ? gpuHeavy(r) : r));
  const firstUp = rep.steps.find(s => s[1] === 'up'), lastDown = [...rep.steps].reverse().find(s => s[1] === 'down');
  assert.ok(firstUp, 'gave steps back'); assert.ok(firstUp[0] - lastDown[0] >= 10, 'first step back ' + (firstUp[0] - lastDown[0]) + ' s after the last cut');
  assert.equal(rep.level, 0, 'back to full detail'); assert.equal(rep.values.res, 1);
  const ups = rep.steps.filter(s => s[1] === 'up').map(s => s[0]); for (let i = 1; i < ups.length; i++) assert.ok(ups[i] - ups[i - 1] >= 9.9, 'steps back 10 s apart');
});

test('hysteresis: a load that comes and goes every 3 s does not flicker the picture', () => {
  const rep = play(240, (r, i, g, t) => (Math.floor(t / 3000) % 2 ? gpuHeavy(r) : r));
  const ups = rep.steps.filter(s => s[1] === 'up').length;
  assert.ok(ups <= 1, 'gave back at most once in 4 min: ' + ups + ' ' + JSON.stringify(rep.steps.slice(0, 12)));
});

test('a step lost again within 30 s of coming back rests 2 min before it is given back again', () => {
  // one rung only (floors): heavy 20 s, light until it comes back, heavy again at once, then light
  let back = 0; const rep = play(400, (r, i, g, t) => { if (!back && g.level() === 0 && t > 20000) back = t; return t < 20000 || (back && t > back + 2000 && t < back + 15000) ? gpuHeavy(r) : r; }, {floors: {res: .95, effects: 0}});
  const ups = rep.steps.filter(s => s[1] === 'up').map(s => s[0]);
  assert.ok(ups.length >= 2, JSON.stringify(rep.steps)); assert.ok(ups[1] - ups[0] >= 120, 'rested: ' + (ups[1] - ups[0]));
});

test('tier floors are never crossed', () => {
  const rep = play(60, gpuHeavy, {floors: {res: .8, effects: 1}}); assert.ok(rep.values.res >= .8); assert.ok(rep.values.effects <= 1);
});

test('a slow hand-off is logged, not cut', () => {
  const rep = play(30, r => ({...r, frameMs: 50, jsMs: 3, drawMs: 1, swapMs: 30, fragmentMs: 4, vertexMs: 2, memoryMs: 2, handoffMs: 30, bound: 'handoff'}));
  assert.equal(rep.level, 0); assert.ok(rep.handoffSlow > 0);
});

test('menus, loading and the first 8 s of play are not judged', () => {
  let t = 0; const g = createFrameGovernor({budgetMs: B, now: () => t});
  for (let i = 0; i < 600; i++) { t += 60; g.frame({frameMs: 60, jsMs: 2, swapMs: 0, drawMs: 1}, false); } assert.equal(g.level(), 0);
  for (let i = 0; i < 120; i++) { t += 60; g.frame({frameMs: 60, jsMs: 2, swapMs: 0, drawMs: 1}, true); } assert.equal(g.level(), 0, 'first 7.2 s of play');
});

test('never the clocks or the rate: only content axes come out, and the module touches no file or pacer', () => {
  const rep = play(40, gpuHeavy); assert.deepEqual(Object.keys(rep.values).sort(), Object.keys(AXES).sort());
  const src = readFileSync(new URL('./ultra_framegov.mjs', import.meta.url), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  for (const bad of ['/sys/', 'writeFile', 'scaling_', 'max_freq', 'setCap', 'import ']) assert.ok(!src.includes(bad), 'governor code has ' + bad);
});

test('off on PC, on on both consoles, --govern overrides', () => {
  assert.equal(governOn('other'), false); assert.equal(governOn('offscreen'), false); assert.equal(governOn('r36s'), true); assert.equal(governOn('r36ultra'), true);
  assert.equal(governOn('r36ultra', '0'), false); assert.equal(governOn('other', '1'), true);
  assert.equal(governOn('r36ultra', undefined, false), false, 'a PC run at 720x720 is not a console');
});
