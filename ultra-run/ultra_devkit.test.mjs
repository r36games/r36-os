// Checked-against: ultra_devkit.mjs (mountDevkit with the host parts it reads: ARG, log, pad.on/feed, pace.slot, quit, game) and the
// link's test-devkit-link.mjs (which plays this module's files from the outside). 18 Dec 2026.
// The devkit run inside the runtime, with a made-up host: the per-frame record and its causes, the fixed seed, input recording,
// replay at the same frames and the end after it, live params on the window.__params registry, two-target net.
//   node ultra-run/ultra_devkit.test.mjs
import './own_tmp.mjs'; import {mkdtempSync, readFileSync, writeFileSync, existsSync} from 'node:fs';
import fs from 'node:fs';
import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
import http from 'node:http'; import {execFileSync} from 'node:child_process';
import {mountDevkit, mulberry32, applyParams, readParams, padService} from './ultra_devkit.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms)), ok = m => console.log('ok  ', m);
const R = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'udk-'));

// pure parts
const a = mulberry32(42), b = mulberry32(42); assert.deepEqual([a(), a(), a()], [b(), b(), b()]); assert.notEqual(mulberry32(1)(), mulberry32(2)());
const reg = {'drift-car': [{grip: 1, mass: 1240, name: 'x'}, {grip: 1.1, mass: 900}], juice: {gain: 2}};
assert.deepEqual(applyParams(reg, {'drift-car.grip': 1.4, 'juice.gain': 3, 'drift-car.nope': 1, 'drift-car.mass': 'heavy', nomodule: 1}), {applied: ['drift-car.grip', 'juice.gain'], unknown: ['drift-car.nope', 'drift-car.mass', 'nomodule']});
assert.equal(reg['drift-car'][1].grip, 1.4); assert.deepEqual(readParams(reg).juice, [{gain: 3}]);
ok('mulberry32 is the same sequence for the same seed; params set only known keys of the same type on every instance');

// a recording run
const subs = [], fed = [], host = {ARG: {devrun: R, seed: '42', inrec: path.join(R, 'input.json')}, log: () => {}, game: 'spin', quit: c => { host.quitCode = c; },
  pad: {on: f => subs.push(f), feed: (t, c, v) => { fed.push([t, c, v]); for (const f of subs) f(t, c, v); }}, pace: {slot: () => 16.67}};
let shaders = 0; const gl = {compileShader() { shaders++; }, texImage2D() {}, drawArrays() {}, drawElements() {}, drawElementsInstanced() {}, ultraList: {drawn: {draws: 0, tris: 0}}};
const {frame} = mountDevkit(host, {glNow: () => gl});
assert.equal(+readFileSync(path.join(R, 'pid'), 'utf8'), process.pid); assert.equal(Math.random(), mulberry32(42)());
globalThis.__juice = {fire: {fx: 0, snd: 0, rum: 0}};
let t = 1000; frame(t, 3);
for (const f of subs) f(1, 0x131, 1);   // a press between frames 1 and 2
gl.compileShader(); gl.compileShader(); gl.texImage2D(); gl.drawArrays(4, 0, 300); gl.drawElements(4, 6000, 5123, 0); gl.drawElementsInstanced(5, 12, 5123, 0, 10); gl.drawArrays(1, 0, 50); fs.writeFileSync(path.join(R, 'save.json'), '{}'); JSON.parse('{"a":' + '1,"b":'.repeat(20000) + '1' + '}'.repeat(1));
globalThis.__juice.fire = {fx: 1, snd: 1, rum: 1};
frame(t += 16.7, 5);
for (const f of subs) f(1, 0x131, 0); gl.ultraList.drawn.draws += 7; gl.ultraList.drawn.tris += 500; frame(t += 33.4, 4);   // (that frame drew one list: 7 things, 500 triangles)
frame(t += 16.7, 2);   // (a row is written when the next picture starts: the fourth lets the third go)
await sleep(700);
const lines = readFileSync(path.join(R, 'frames.ndjson'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
assert.equal(lines.length, 3); assert.deepEqual([lines[1].f, lines[1].dt, lines[1].js, lines[1].budget], [2, 16.7, 5, 16.67]);
assert.equal(lines[1].c.sh, 2); assert.equal(lines[1].c.tex, 1); assert.equal(lines[1].c.fsw, 1); assert.ok(lines[1].c.parse > 0); assert.equal(lines[1].j, 3); assert.equal(lines[1].in, 1);
assert.deepEqual([lines[1].draws, lines[1].tris, lines[2].draws, lines[2].tris], [4, 2200, 7, 500]); assert.equal(lines[1].draw, null); assert.equal(lines[0].c, undefined); assert.equal(shaders, 2);
assert.deepEqual(lines.map(l => l.own), [16.7, 33.4, 16.7]); assert.deepEqual(lines.map(l => l.kind), [2, undefined, undefined]);
ok('frames: draws 4 and tris 2200 (100 + 2000 + 10 x 10 strip, lines 0), reset each frame, and a list of 7 things counted in the next; f, dt, js, budget; causes this frame: 2 shader builds, 1 texture upload, 1 file write, JSON parse ms, juice 3, 1 pad event; draw null without the counter lane');
process.emit('exit'); const rec = JSON.parse(readFileSync(path.join(R, 'input.json'), 'utf8'));
assert.deepEqual(rec.events, [[2, 1, 0x131, 1], [3, 1, 0x131, 0]]); assert.equal(rec.seed, 42); assert.equal(rec.game, 'spin');
ok('recording: each pad event with the frame it reached the game (2 and 3), the seed and the game');

// what made a picture long stands in its own row (29 Dec 2026: seventeen late pictures "without any work" had been read out of a file whose dt belongs to the row before)
{ const R4 = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'udk-')), h4 = {ARG: {devrun: R4}, log: () => {}, game: 'spin', quit() {}, pad: {on() {}, feed() {}}, pace: {slot: () => 33.33}}, m4 = mountDevkit(h4, {glNow: () => null});
  const {performance: P} = await import('./ultra_realtime.mjs'), v8 = await import('node:v8'), vm = await import('node:vm'); v8.setFlagsFromString('--expose_gc'); const gather = vm.runInNewContext('gc');
  let u = P.now(); m4.frame(u, 10); m4.frame(u += 33.3, 60); m4.frame(u += 66.7, 10); m4.frame(u += 33.3, 10);
  await sleep(260); m4.frame(P.now(), 10); gather(); gather(); await sleep(40); m4.frame(P.now(), 11); await sleep(20); m4.frame(P.now(), 12); process.emit('exit');
  const l4 = readFileSync(path.join(R4, 'frames.ndjson'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); assert.equal(l4.length, 7);
  assert.deepEqual(l4.filter(l => l.own > 41.7).slice(0, 1).map(l => [l.f, l.js, l.own]), [[2, 60, 66.7]]); assert.deepEqual(l4.filter(l => l.dt > 41.7).slice(0, 1).map(l => [l.f, l.js]), [[3, 10]]);
  const gc = l => (l.c && l.c.gc) || 0; assert.ok(gc(l4[4]) > 0 && gc(l4[4]) > gc(l4[5]), 'the pause for memory stands with the picture that waited: ' + gc(l4[4]) + ', ' + gc(l4[5])); assert.equal(l4[6].own, undefined);
  ok('own: the picture with 60 ms of code is the one that is long, dt still points at the one after it; a pause for memory between two pictures stands with the first; the last row is written at the end, without own'); }

// params through the run folder
globalThis.__params = {'drift-car': [{grip: 1}]}; writeFileSync(path.join(R, 'params-in.json'), JSON.stringify({seq: 9, set: {'drift-car.grip': 1.25}}));
for (let i = 0; i < 40 && !existsSync(path.join(R, 'params-out.json')); i++) await sleep(50);
const po = JSON.parse(readFileSync(path.join(R, 'params-out.json'), 'utf8')); assert.equal(po.seq, 9); assert.deepEqual(po.applied, ['drift-car.grip']); assert.equal(globalThis.__params['drift-car'][0].grip, 1.25);
ok('params: params-in.json is applied live and answered in params-out.json with the same seq');

// a replay run: the same events at the same frames, then the end
const R2 = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'udk-')); writeFileSync(path.join(R2, 'replay.json'), JSON.stringify(rec));
const fed2 = [], subs2 = [], h2 = {ARG: {devrun: R2, replay: path.join(R2, 'replay.json'), step: '1', devnet: 'host'}, log: () => {}, game: 'spin', quit: c => { h2.quitCode = c; },
  pad: {on: f => subs2.push(f), feed: (tt, c, v) => fed2.push([f2, tt, c, v])}, pace: {slot: () => 16.67}};
globalThis.ultraNet = {host: async () => ({code: 'ROOM7'}), seat: 0};
let f2 = 0; const m2 = mountDevkit(h2, {glNow: () => null});
const LIM = {drawMs: 3.1, swapMs: .7, fragmentMs: 6.2, vertexMs: 1.1, memoryMs: 2.4, gpuPct: 61, fragPct: 37, tilerPct: 5, memPct: 14, mhz: 520, bound: 'fragment'};
for (f2 = 1; f2 <= 130; f2++) m2.frame(1000 + f2 * 16.7, 2, {present: .5, loop: .2, input: .1, audio: .05}, f2 === 1 ? LIM : null);
assert.deepEqual(fed2, [[1, 1, 0x131, 1], [2, 1, 0x131, 0]]);   // (fed at the end of frames 1 and 2: the game sees them in frames 2 and 3)
await sleep(800); assert.equal(h2.quitCode, 0, 'ends after the last event');
assert.equal(JSON.parse(readFileSync(path.join(R2, 'net.json'), 'utf8')).code, 'ROOM7');
const l2 = JSON.parse(readFileSync(path.join(R2, 'frames.ndjson'), 'utf8').split('\n')[0]); assert.deepEqual(l2.rt, {present: .5, loop: .2, input: .1, audio: .05}); assert.deepEqual([l2.draw, l2.present, l2.gpu.fragment, l2.gpu.memory, l2.bound], [3.1, .7, 6.2, 2.4, 'fragment']);
const l3 = JSON.parse(readFileSync(path.join(R2, 'frames.ndjson'), 'utf8').split('\n')[1]); assert.equal(l3.present, .5); assert.equal(l3.gpu, null);
ok('runtime overhead: present, loop, input and audio timed apart in rt; the counter lane record fills draw, present (swap), gpu and bound; without it present is the runtime\'s own');
ok('replay: events fed so the game sees them at frames 2 and 3 again, the run ends 2 s after the last; net host writes the room code');
// the same tape, but counted from play: however long the loading took, it lands on the same frames of play
for (const loading of [0, 7, 240]) { const R3 = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'udk-')), got = []; writeFileSync(path.join(R3, 'replay.json'), JSON.stringify({v: 1, from: 'play', frames: 30, events: [[1, 1, 0x131, 1], [12, 1, 0x131, 0]]}));
  let f3 = 0; const h3 = {ARG: {devrun: R3, replay: path.join(R3, 'replay.json'), inrec: path.join(R3, 'input.json')}, log: () => {}, game: 'spin', playing: () => f3 > loading, quit: c => { h3.quitCode = c; h3.at = f3; }, pad: {on() {}, feed: (tt, c, v) => got.push([f3 - loading, c, v])}, pace: {slot: () => 16.67}}, m3 = mountDevkit(h3, {glNow: () => null});
  for (f3 = 1; f3 <= loading + 170; f3++) m3.frame(1000 + f3 * 16.7, 2); assert.deepEqual(got, [[1, 0x131, 1], [12, 0x131, 0]], 'loading took ' + loading); await sleep(80); assert.equal(h3.quitCode, 0); process.emit('exit'); assert.equal(JSON.parse(readFileSync(path.join(R3, 'input.json'), 'utf8')).play, loading + 1); }
ok('replay from play: the same frames of play after 0, 7 and 240 frames of loading; a recording says where play began');
// a game with no pad layout: the replay is turned into what ultra-padkeys.py sends. Its own file is the answer: its MAP, full() and pedals() are run as they stand
{ const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), py = process.env.PYTHON || 'python3', src = path.join(here, 'tools', 'ultra-padkeys.py');
  const run = `import re,json,sys
s=open(sys.argv[1],encoding='utf8').read(); part=lambda a,b: s[s.index(a):s.index(b,s.index(a)+1)]; g={'peak':{k:.78 for k in ('up','down','left','right')},'RY':4}
exec(part('MAP = {','# The player'),g); exec(part('def full(d)','def stick_keys'),g); out=[]
for v in range(-1800,1801,3):
    g['ry']=v/1800; g['lx']=0.0; a=g['pedals'](); g['ry']=0.0; g['lx']=v/1800; b=g['pedals'](); out.append([v,float('%.2f'%a[0]),float('%.2f'%a[1]),float('%.3f'%b[2])])
print(json.dumps([{str(k):v for k,v in g['MAP'].items()},out]))`;
  const [MAP, sums] = JSON.parse(execFileSync(py, ['-c', run, src], {encoding: 'utf8'})), NAME = {ENTER: 'Enter', SPACE: ' ', S: 's', R: 'r', X: 'x', C: 'c', ESC: 'Escape', PGUP: 'PageUp', PGDN: 'PageDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight'};
  for (const [code, [k]] of Object.entries(MAP)) { const sent = [], p = padService({send: (d, key) => sent.push([d, key])}); p(1, +code, 1); p(1, +code, 1); p(1, +code, 0); assert.deepEqual(sent, [[true, NAME[k]], [false, NAME[k]]], 'button ' + code); }
  for (const [v, gas, brake, steer] of sums) { let at = [0, 0, 0]; const p = padService({send() {}, line: (...a) => { at = a; }}); p(3, 4, v); assert.deepEqual(at.slice(0, 2), [gas, brake], 'right stick at ' + v); p(3, 4, 0); p(3, 0, v); assert.equal(at[2], steer || 0, 'left stick at ' + v); }
  ok('pad service: ' + Object.keys(MAP).length + ' buttons and ' + sums.length + ' stick places give what ultra-padkeys.py itself gives');
  const sent = [], p = padService({send: (d, k) => sent.push((d ? '+' : '-') + k), stickKeys: true, target: b => b === 'A' ? 'B' : b === 'Y' ? 'NONE' : b}); p(1, 0x131, 1); p(1, 0x137, 1); p(1, 0x131, 0); p(1, 0x137, 0); p(1, 0x134, 1); p(1, 0x134, 0); p(3, 4, -900); p(3, 4, -500); p(3, 4, -100); p(3, 0, 1404); p(3, 0, 0); p(3, 1, 1404);
  assert.deepEqual(sent, ['+ ', '- ', '+w', '-w', '+ArrowRight', '-ArrowRight']); ok('pad service: two buttons on one key, the player\'s own layout, and sticks as keys for a game that takes no stick line'); }

// the same tape through the whole of it: ultra-run.mjs's own stick block (its text, run here) with a pad service on a local address, and mountDevkit
{ const text = readFileSync(new URL('./ultra-run.mjs', import.meta.url), 'utf8'), a = text.indexOf('let padLine = null;'), b = text.indexOf('\n  connect(); }', a); assert.ok(a > 0 && b > a, 'the stick block is where this test looks');
  const lines = new Set(), srv = http.createServer((q, r) => { r.writeHead(200, {'Content-Type': 'text/event-stream'}); r.write('retry: 1000\n\n'); lines.add(r); }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const until = async f => { for (let i = 0; i < 200 && !f(); i++) await sleep(10); assert.ok(f(), String(f)); };
  const start = replay => { const pads = {}, keys = [], subs = [], host = {ARG: {}, log() {}, game: 'keys', playing: () => true, quit: c => { host.ended = c; }, sendKey: (d, k) => keys.push([at.f, (d ? '+' : '-') + k]), pad: {on: f => subs.push(f), feed: (...e) => { for (const f of subs) f(...e); }}, pace: {slot: () => 16.67}}, at = {f: 0}, dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'udk-'));
    const line = new Function('ARG', 'cfg', 'FULLPAD', 'http', 'pads', 'host', 'Q', 'G', 'uiNav', 'sendKey', 'quitting', text.slice(a, b) + '\n  connect(); }\nreturn padLine;')({pad: 'http://127.0.0.1:' + srv.address().port + '/'}, {}, false, http, pads, host, new URLSearchParams(), {}, () => false, host.sendKey, false);
    host.ARG = {devrun: dir}; if (replay) { writeFileSync(path.join(dir, 'replay.json'), JSON.stringify(replay)); host.ARG.replay = path.join(dir, 'replay.json'); host.keyPad = {line, stickKeys: false}; } const m = mountDevkit(host, {glNow: () => null}); return {pads, keys, host, frame: () => { at.f++; m.frame(1000 + at.f * 16.7, 2); pads.refresh(); const p = pads.list[0]; return [p.buttons[7].value, p.buttons[6].value, p.axes[0]]; }}; };
  const said = async (g, t) => { for (const r of lines) r.write('data: ' + t + '\n\n'); await sleep(60); return g.frame(); };
  const live = start(null); await until(() => live.pads.open); const full = await said(live, '1.00 0.00 0.000'), half = await said(live, '0.46 0.00 -0.500'); assert.equal(full[0], 1); assert.ok(half[0] > .3 && half[0] < .4 && half[2] < -.3); assert.deepEqual(live.keys, []); ok('no replay: the pad service drives the game as before');
  const tape = {v: 1, from: 'play', frames: 12, events: [[1, 3, 4, -1404], [1, 1, 0x131, 1], [4, 3, 0, -702], [6, 3, 4, -702], [8, 1, 0x131, 0], [9, 3, 4, 0], [9, 3, 0, 0]]}, want = []; for (const r of lines) lines.delete(r);
  const g = start(tape); await until(() => lines.size > 0 && g.pads.open); for (let i = 0; i < 6; i++) { want.push(g.frame()); if (i === 2) { want.push(await said(g, '0.00 1.00 1.000')); i++; } } for (let i = 6; i < 10; i++) want.push(g.frame());
  assert.deepEqual(want[0], [1, 0, 0]); assert.equal(want[3][0], 1, 'the service said brake and full right in the middle, and was not heard'); assert.equal(want[3][1], 0); assert.ok(want[3][2] < -.3 && want[3][2] > -.6, 'half left: ' + want[3][2]); assert.ok(want[5][0] > .3 && want[5][0] < .4, 'half gas: ' + want[5][0]); assert.deepEqual(want.at(-1), [0, 0, 0]); assert.deepEqual(g.keys, [[1, '+Enter'], [8, '-Enter']]);
  srv.closeAllConnections(); srv.close(); ok('a replay drives a game with no pad layout: gas, steer and keys at their true amounts on the tape\'s frames, whatever the real pad says meanwhile'); }
console.log('ULTRA DEVKIT TEST PASSED'); process.exit(0);
