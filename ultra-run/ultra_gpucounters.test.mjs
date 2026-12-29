// node --test ultra_gpucounters.test.mjs: the frame's-limit sampler on a fake counter source (no Mali on the PC or in qemu)
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import {createSampler, fakeSource, realSource, NAMES} from './ultra_gpucounters.mjs';

const run = (profile, frames, opts = {}) => { const s = createSampler({source: fakeSource(profile), mhz: () => 600, budgetMs: 33.33, ...opts}); for (let i = 0; i < frames; i++) s.frame(opts.frame ? opts.frame(i) : {frameMs: 33.3, jsMs: 10, drawMs: 2, swapMs: 1}); return s; };

test('fragment-bound slow frames are put down to the fragment shader, by how much', () => {
  const s = run(i => (i % 4 === 0 ? {frag: 1, tiler: .2} : {frag: .5, tiler: .2}), 400, {frame: i => (i % 4 === 0 ? {frameMs: 50, jsMs: 12, drawMs: 2, swapMs: 1} : {frameMs: 33.3, jsMs: 12, drawMs: 2, swapMs: 1})});
  const r = s.summary();
  assert.equal(r.limit, 'fragment'); assert.equal(r.slowFrames, 100); assert.equal(r.slowBoundBy.fragment, 100);
  assert.ok(Math.abs(r.limitOver - 1.5) < .02, 'fragment busy all of a 50 ms frame is 1.5x a 33.3 ms budget: ' + r.limitOver);
  assert.ok(r.table.fragment.p95 > 49 && r.table.fragment.p50 < 17.5);
  assert.equal(r.counters, 'fake');
});

test('CPU-bound frames stay CPU when the GPU is idle', () => {
  const s = run(() => ({frag: .2, tiler: .1}), 200, {frame: () => ({frameMs: 66.6, jsMs: 60, drawMs: 4, swapMs: 1})});
  const r = s.summary(); assert.equal(r.limit, 'cpu'); assert.equal(r.slowBoundBy.cpu, 200); assert.ok(r.limitOver > 1.9);
});

test('vertex/tiler and memory are told apart', () => {
  assert.equal(run(() => ({frag: .3, tiler: .95, vertex: .9}), 50, {frame: () => ({frameMs: 40, jsMs: 5})}).summary().limit, 'vertex');
  // 4.2 GB/s for 40 ms is 168 MB: 200 MB moved in the frame is past the bus
  assert.equal(run(() => ({frag: .3, tiler: .2, rd: 150e6, wr: 50e6}), 50, {frame: () => ({frameMs: 40, jsMs: 5})}).summary().limit, 'memory');
});

test('a slow hand-off of the picture is its own limit, not our code', () => {
  const r = run(() => ({frag: .2}), 60, {frame: () => ({frameMs: 50, jsMs: 6, drawMs: 2, swapMs: 30})}).summary();
  assert.equal(r.limit, 'handoff');
});

test('no counters: the split still reports our code against the hand-off, and says why the GPU is missing', () => {
  const src = realSource({gpucOpen: () => [-38], gpucDump: () => -1, gpucClose() {}});
  assert.equal(src.ok, false); assert.match(src.why, /unstable_ioctls/);
  const s = createSampler({source: src, budgetMs: 16.67}); s.frame({frameMs: 20, jsMs: 18, swapMs: 1});
  const r = s.summary(); assert.equal(r.limit, 'cpu'); assert.equal(r.table.fragment, undefined); assert.match(r.counters, /^off/);
});

test('the real source turns the switch on and off around the run', () => {
  const calls = []; const src = realSource({gpucOpen: () => [0, 1, 1, 0x7093], gpucDump: u => { u.fill(0); return 30000; }, gpucClose: () => calls.push('close')}, {enable: () => calls.push('on'), disable: () => calls.push('off')});
  assert.equal(src.ok, true); src.close(); assert.deepEqual(calls, ['on', 'close', 'off']);
  assert.equal(NAMES.length, 16);
});

test('the sampler itself is cheap: under 0.2 ms a frame (JS side; the console adds the ioctl, measured there as dumpUs)', () => {
  const s = run(i => ({frag: (i % 7) / 7, tiler: .3, rd: 1e6}), 5000);
  const r = s.summary(); assert.ok(r.samplerMs.p95 < .2, 'p95 ' + r.samplerMs.p95 + ' ms'); assert.ok(s.window().frames > 0); assert.equal(s.window(), null);
});

// ---- 0.3.8 counter accuracy (gpu-counters.md 7): the DDR's own rate, the GPU clock at every dump. A fake sysfs tree on disk.
import {mkdtempSync, mkdirSync, writeFileSync as wf, readFileSync as rf, readdirSync as rd} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gpuMHz, ddrPeakGBs, MEM} from './ultra_gpucounters.mjs';
const tree = files => { const root = mkdtempSync(join(tmpdir(), 'gpuc-sys-')); for (const [p, v] of Object.entries(files)) { mkdirSync(join(root, p, '..'), {recursive: true}); wf(join(root, p), v); } return root; };

test('the DDR peak is read from the DMC devfreq at each dump (528 MHz = 4.22 GB/s, 194 MHz = 1.55 GB/s)', () => {
  const root = tree({'devfreq/dmc/cur_freq': '528000000\n', 'devfreq/ff400000.gpu/cur_freq': '520000000\n'});
  const peak = ddrPeakGBs(f => rf(f, 'utf8'), d => rd(d), 4.2, {base: join(root, 'devfreq')});
  assert.ok(peak.source.endsWith('devfreq/dmc/cur_freq')); assert.equal(Math.round(peak() * 100) / 100, 4.22);
  wf(join(root, 'devfreq/dmc/cur_freq'), '194000000\n'); assert.equal(Math.round(peak() * 100) / 100, 1.55);
  // the same traffic is a larger share of a slower bus: 100 MB in a 40 ms frame
  const s = createSampler({source: fakeSource(() => ({rd: 75e6, wr: 25e6})), mhz: () => 600, budgetMs: 33.33, mem: {...MEM, peakGBs: peak}});
  const slow = s.frame({frameMs: 40, jsMs: 5}); wf(join(root, 'devfreq/dmc/cur_freq'), '528000000\n'); const fast = s.frame({frameMs: 40, jsMs: 5});
  assert.ok(slow.memoryMs > fast.memoryMs * 2.5, slow.memoryMs + ' vs ' + fast.memoryMs); assert.equal(slow.memGBs, 1.55); assert.equal(fast.memGBs, 4.22);
  const r = s.summary(); assert.equal(r.memPeakGBs.min, 1.55); assert.equal(r.memPeakGBs.max, 4.22); assert.ok(r.memSource.endsWith('cur_freq'));
});

test('no DMC devfreq (older kernel, PC): the fixed 4.2 GB/s, and the summary says so', () => {
  const root = tree({'devfreq/ff400000.gpu/cur_freq': '520000000\n'});
  const peak = ddrPeakGBs(f => rf(f, 'utf8'), d => rd(d), 4.2, {base: join(root, 'devfreq')}); assert.equal(peak(), 4.2); assert.equal(peak.source, 'fixed 4.2 GB/s');
  const none = ddrPeakGBs(f => rf(f, 'utf8'), d => rd(d), 4.2, {base: join(root, 'missing')}); assert.equal(none(), 4.2);
  assert.equal(createSampler({source: fakeSource(() => ({})), budgetMs: 33.33}).summary().memSource, 'fixed 4.2 GB/s');
});

test('the GPU clock is read at every dump, not every 250 ms', () => {
  const root = tree({'devfreq/ff400000.gpu/cur_freq': '520000000\n'}), f = join(root, 'devfreq/ff400000.gpu/cur_freq');
  let reads = 0; const read = p => { reads++; return rf(p, 'utf8'); };
  const mhz = gpuMHz(read, 520, {files: [join(root, 'devfreq/nope/cur_freq'), f]});
  assert.equal(mhz(), 520); wf(f, '200000000\n'); assert.equal(mhz(), 200, 'a clock change shows at the next dump'); wf(f, '600000000\n'); assert.equal(mhz(), 600);
  const before = reads; mhz(); assert.equal(reads - before, 1, 'one sysfs read a dump once the file is known');
  const cached = gpuMHz(read, 520, {everyMs: 250, files: [f]}); assert.equal(cached(), 600); wf(f, '300000000\n'); assert.equal(cached(), 600, 'everyMs keeps the old cached read for A/B');
  // the ms come from this dump's clock: the same counts at half the clock are twice the time
  const s = createSampler({source: fakeSource(() => ({frag: .5})), mhz: (() => { let n = 0; return () => (n++ ? 300 : 600); })(), budgetMs: 33.33});
  const a = s.frame({frameMs: 30, jsMs: 2}), b = s.frame({frameMs: 30, jsMs: 2}); assert.equal(a.mhz, 600); assert.equal(b.mhz, 300);
});

// ---- (23 Dec 2026) the Ultra lost 21 MB of free memory between minutes 3 and 10 of a measured Blackline run: this lane kept a whole object for every frame (1974 bytes)
import v8 from 'node:v8'; import vm from 'node:vm';
test('a long measured run holds under 200 bytes a frame, and still has every frame', () => {
  v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc'), held = () => { gc(); gc(); const m = process.memoryUsage(); return m.heapUsed + m.external; };
  const N = 14640, s = createSampler({source: fakeSource(i => ({frag: .8 + (i % 9) * .013, tiler: .12 + (i % 7) * .011, vertex: .1, gpu: .96, rd: 9e6 + i % 1000 * 991, wr: 6e6})), budgetMs: 33.33});
  const go = (from, to) => { for (let i = from; i < to; i++) { s.frame({frameMs: 36.3 + i % 7 / 3, jsMs: 10 + i % 5 / 4, drawMs: .37, swapMs: 18.7}); if (i % 120 === 119) s.window(); } }; go(0, 240); const a = held(); go(240, N); const each = (held() - a) / (N - 240);
  assert.ok(each < 200, each.toFixed(0) + ' bytes a frame'); assert.equal(s.summary().frames, N); const f = s.frames(); assert.equal(f.length, N); assert.equal(f[8].frameMs, 36.63); assert.equal(f[8].bound, 'fragment'); assert.equal(f[8].slow, true); assert.equal(f[8].mhz, 520);
});
test('kept frames read back as they were given out, with and without counters, and stop at the limit', () => {
  for (const source of [fakeSource(i => ({frag: (i % 11) / 10, tiler: .3, rd: i * 1e5, wr: 3e6})), null]) { const s = createSampler({source, budgetMs: 16.67, keep: 50}), given = []; for (let i = 0; i < 60; i++) given.push(s.frame({frameMs: 10 + i * 1.37, jsMs: i % 13, drawMs: i % 3 / 7, swapMs: i / 9})); assert.deepEqual(s.frames(), given.slice(0, 50)); assert.equal(JSON.stringify(s.frames()), JSON.stringify(given.slice(0, 50))); } });

// (26 Dec 2026) Reactor Raid 1.1.0 on a real Ultra: each read waited 1,015 ms, for every picture, and the test run showed 1 picture a second where a player has 28 to 30
test('one stuck read switches the reader off for that run, says so, and the frames go on being split', () => {
  let t = 0, reads = 0, closed = 0; const said = [], source = {ok: true, why: null, dump: () => { reads++; t += reads === 4 ? 1015 : 1; return 1e6; }, close: () => { closed++; }};
  const s = createSampler({source, mhz: () => 480, now: () => t, onStuck: w => said.push(w)}); for (let i = 0; i < 20; i++) { t += 33; s.frame({frameMs: 33, jsMs: 8, drawMs: 4, swapMs: 2}); }
  assert.equal(reads, 4, 'no read after the stuck one'); assert.equal(closed, 1); assert.deepEqual(said, ['a read took 1015 ms at picture 3: off for the rest of the run']);
  const o = s.summary(); assert.equal(o.frames, 20); assert.deepEqual(o.stuck, {readMs: 1015, atFrame: 3}); assert.match(o.counters, /^off: a read took 1015 ms/); assert.equal(o.table.cpu.p50, 12); s.close(); assert.equal(closed, 1, 'closed once');
});
test('a slow read of 35 ms, the longest seen on a console that is well, is no stuck one', () => {
  let t = 0, reads = 0; const s = createSampler({source: {ok: true, dump: () => { reads++; t += 35; return 1e6; }, close() {}}, mhz: () => 480, now: () => t}); for (let i = 0; i < 5; i++) s.frame({frameMs: 33, jsMs: 8, drawMs: 4, swapMs: 2});
  assert.equal(reads, 5); assert.equal(s.summary().stuck, undefined);
});
