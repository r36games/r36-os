// Checked-against: ultra_later.mjs, ultra_saves.test.mjs (a stand-in disk with every step counted), ultra_devkit.mjs (how a picture's file writes are counted). 22 Dec 2026.
// node --test ultra_later.test.mjs : the runtime's own files leave the game's thread, and the code for the next start is never written in a drive.
import './own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; import os from 'node:os'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
import {makeLater, keepCode} from './ultra_later.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'later-'));
// every write the game's thread would wait for, counted as the devkit counts them (and renames too)
const sync = []; for (const k of ['writeFileSync', 'appendFileSync', 'writeSync', 'renameSync', 'fsyncSync']) { const f = fs[k]; fs[k] = function (...a) { sync.push(k); return f.apply(this, a); }; } syncBuiltinESMExports();
const {makeLater: fresh} = await import('./ultra_later.mjs?counted');   // (made after the count is in place, as the runtime's own files are)
test('a write asked for comes back at once, makes no write on this thread, and is whole on the disk within a second', async () => {
  const L = fresh(), f = path.join(dir, 'live.json'); sync.length = 0; const t0 = performance.now();
  L.put(f, '{"n":1}'); const back = performance.now() - t0; assert.equal(fs.existsSync(f), false, 'not written in the caller\'s own time');
  await L.idle(); const took = performance.now() - t0; assert.equal(fs.readFileSync(f, 'utf8'), '{"n":1}'); assert.equal(fs.existsSync(f + '.tmp'), false);
  assert.deepEqual(sync, [], 'no write, rename or sync on this thread'); assert.ok(back < 5, 'came back in ' + back.toFixed(2) + ' ms'); assert.ok(took < 1000, 'on the disk in ' + took.toFixed(0) + ' ms'); });
test('the newest text wins, one write at a time, and the file is never half written', async () => {
  const steps = [], held = []; let files = {};
  const io = {write: (f, s) => new Promise(y => { steps.push('write ' + s); held.push(() => { files[f] = s; y(); }); }), rename: async (a, b) => { steps.push('rename'); files[b] = files[a]; delete files[a]; }, writeNow() { throw Error('not here'); }, renameNow() {}};
  const L = makeLater({io}); L.put('/x', 'a'); L.put('/x', 'b'); L.put('/x', 'c'); assert.deepEqual(steps, ['write a']); assert.equal(files['/x'], undefined);
  held.shift()(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); assert.equal(files['/x'], 'a'); assert.deepEqual(steps, ['write a', 'rename', 'write c'], 'b was never written');
  held.shift()(); await L.idle(); assert.equal(files['/x'], 'c'); assert.equal(L.wrote('/x'), 2); assert.equal(files['/x.tmp'], undefined); });
test('when the program ends, what is waiting is written at once, and one on its way does not come after it', async () => {
  const held = []; let files = {};
  const io = {write: (f, s) => new Promise(y => held.push(() => { files[f] = s; y(); })), rename: async (a, b) => { files[b] = files[a]; delete files[a]; }, writeNow: (f, s) => { files[f] = s; }, renameNow: (a, b) => { files[b] = files[a]; delete files[a]; }};
  const L = makeLater({io}); L.put('/x', 'old'); L.put('/x', 'newest'); L.atExit(); assert.equal(files['/x'], 'newest');
  held.shift()(); await new Promise(r => setTimeout(r, 20)); assert.equal(files['/x'], 'newest', 'the older one on its way did not take its place'); L.put('/x', 'after the end'); assert.equal(held.length, 0);
  const one = makeLater({io}); one.put('/y', 'only'); one.atExit(); assert.equal(files['/y'], 'only', 'one on its way and nothing waiting: written at once all the same');
  const real = fresh(), f = path.join(dir, 'end.json'); sync.length = 0; real.put(f, '1'); real.put(f, '2'); real.atExit(); assert.equal(fs.readFileSync(f, 'utf8'), '2'); assert.ok(sync.includes('writeFileSync')); await new Promise(r => setTimeout(r, 100)); assert.equal(fs.readFileSync(f, 'utf8'), '2'); });
test('a write that fails is said once, and the next good one is kept', async () => {
  const said = [], L = fresh({log: m => said.push(m)}), f = path.join(dir, 'no', 'such', 'folder', 'x'); L.put(f, '1'); await L.idle(); L.put(f, '2'); await L.idle(); assert.equal(said.length, 1); assert.match(said[0], /could not write/);
  const g = path.join(dir, 'ok.json'); L.put(g, 'fine'); await L.idle(); assert.equal(fs.readFileSync(g, 'utf8'), 'fine'); });
// ---- the code kept for the next start: a made-up clock, half a second a step
function drive(script) { let t = 0, play = false, park = false, playAt = 0; const q = [], writes = [], said = [];
  const K = keepCode({playing: () => play, parked: () => park, played: () => playAt ? t - playAt : 0, flush: () => { writes.push([t, play && !park]); t += 200; }, log: m => said.push(m), now: () => t, timer: (f, ms) => q.push([t + ms, f])});
  const to = ms => { while (t < ms) { const n = q.filter(x => x[0] <= ms).sort((a, b) => a[0] - b[0])[0]; if (!n) { t = ms; break; } q.splice(q.indexOf(n), 1); t = Math.max(t, n[0]); n[1](); } t = Math.max(t, ms); };
  script({to, play: v => { play = v; if (v && !playAt) playAt = t; }, park: v => { park = v; }}); return {writes, said, K, pending: () => q.length}; }
test('never written while the game is being played: a drive of ten minutes from the first moment writes nothing', () => {
  const r = drive(s => { s.play(true); s.to(600e3); }); assert.deepEqual(r.writes, []); });
test('written once in the menu before play, and once more at the first stop after 6 s of play', () => {
  const r = drive(s => { s.to(1900); s.play(true); s.to(3000); s.play(false); s.to(4000); s.play(true); s.to(40e3); s.play(false); s.to(60e3); s.play(true); s.to(200e3); s.play(false); s.to(300e3); });
  assert.equal(r.writes.length, 2); assert.ok(r.writes.every(w => w[1] === false), 'neither in a drive'); assert.ok(r.writes[0][0] >= 3000 && r.writes[0][0] <= 3500, 'in the first stop of 2 s or more after loading: ' + r.writes[0][0]);
  assert.ok(r.writes[1][0] >= 40e3 && r.writes[1][0] <= 40.5e3, 'within half a second of the stop: ' + r.writes[1][0]); assert.equal(r.pending(), 0, 'and then it looks no more'); assert.match(r.said[0], /before play/); assert.match(r.said[1], /not in a drive/); assert.ok(r.K.done()); });
test('a stop before 6 s of play have been had is not the second write; parked behind the menu is a stop', () => {
  const r = drive(s => { s.to(2600); s.play(true); s.to(5000); s.play(false); s.to(5600); s.play(true); s.to(30e3); s.park(true); s.to(31e3); });
  assert.deepEqual(r.writes.map(w => w[0] >= 30e3), [false, true]); assert.equal(r.writes[0][0], 2000); assert.equal(r.writes[1][1], false); });
test('a flush that throws stops nothing, and stop() ends the looking', () => {
  let n = 0; const q = []; const K = keepCode({playing: () => false, flush: () => { n++; throw Error('no cache folder'); }, now: () => 5000 + n, timer: (f, ms) => q.push(f), settle: 0}); q.shift()(); assert.equal(n, 1); K.stop(); while (q.length) q.shift()(); assert.equal(n, 1); });
// ---- the runtime itself: what its frame loop and its report do is read from its own lines
test('ultra-run.mjs: no write on the game\'s thread in the frame loop or the report, and no fixed moment for the code', () => {
  const s = fs.readFileSync(path.join(HERE, 'ultra-run.mjs'), 'utf8'), SYNC = /\b(writeFileSync|appendFileSync|writeSync|renameSync|fsyncSync|flushCompileCache)\(/;
  const tick = s.slice(s.indexOf('function tick('), s.indexOf('// the report every 5 seconds')); assert.ok(tick.length > 2000 && tick.length < 40000, 'the frame loop was found');
  const savePng = /savePng\(/.test(tick); assert.equal(SYNC.test(tick), false, 'the frame loop writes no file'); assert.ok(savePng, 'still the frame loop (its step pictures are another function)');
  const a = s.indexOf('const REPORT = makeReporter('), b = s.indexOf('const closeWindow = cut => {'), report = s.slice(a, s.indexOf('gcs.max = 0; dueAt', b)), take = report.slice(b - a); assert.ok(a > 0 && b > a && take.length > 1500, 'the report was found');
  assert.equal(SYNC.test(report), false, 'the report writes no file itself'); assert.match(report, /LATER\.put\(LIVEF, /); assert.equal(/JSON\.stringify|LATER\.|SOUNDS|LIMITS\.window|\blog\(/.test(take), false, 'in the picture where a window ends only the numbers are taken (ultra_report.mjs does the rest)'); assert.match(take, /if \(ARG\.verbose\) ufetch\('\/beacon/, 'a player\'s console asks nobody');
  assert.equal(/setTimeout\(\(\) => \{ try \{ process\.getBuiltinModule\('node:module'\)\.flushCompileCache\(\)/.test(s), false, 'not on a clock');
  assert.equal((s.match(/flushCompileCache\(/g) || []).length, 1); assert.match(s, /keepCode\(\{playing, parked: \(\) => !!host\.parked, played: /); assert.match(s, /process\.on\('exit', \(\) => LATER\.atExit\(\)\)/); });
