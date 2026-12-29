// Checked-against: ultra-run.mjs closeWindow (the frame report's window lines), waitFor(started) (play begins), finish (--report); ultra_playstate.mjs. 23 Dec 2026
// A WINDOW OF THE FRAME REPORT MARKED "playing" HOLDS PLAY AND NOTHING ELSE. It was marked by the game's state when it was reported, so the first one held the end of the load too
// (a large game, 23 Dec: play from 8.64 s, the window from about 5 s) and its freezes were judged as play. Needs the console's add-on built for this machine: node --test play_window.test.mjs
// PLAY_WINDOW_RT=DIR runs another runtime folder (an older one, to see these fail).
import './own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import {spawnSync} from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const HERE = process.env.PLAY_WINDOW_RT || path.dirname(fileURLToPath(import.meta.url)), why = process.platform === 'linux' ? false : 'needs the runtime\'s Linux add-on';
// the game draws every frame, holds the main thread for 400 ms once while it loads, and shows #hud when play begins; when: what decides that
function run(t, when, seconds, playing = '#hud') {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'playwin-')), G = path.join(T, 'site/pw'); fs.mkdirSync(G, {recursive: true}); t.after(() => fs.rmSync(T, {recursive: true, force: true}));
  fs.writeFileSync(path.join(G, 'ultra-game.json'), JSON.stringify({id: 'pw', name: 'pw', playing}));
  fs.writeFileSync(path.join(G, 'index.html'), `<!doctype html><html><body><canvas id="c" width="720" height="720"></canvas><div id="hud" hidden>x</div><script>
const gl = document.getElementById('c').getContext('webgl2'), T0 = performance.now(); let windows = 0, stalled = 0, on = 0; window.__ubeacon = () => { windows++; return ''; };
const play = () => { if (on) return; on = 1; document.getElementById('hud').hidden = false; }, stall = () => { if (stalled) return; stalled = 1; const a = performance.now(); while (performance.now() - a < 400); };
const f = () => { requestAnimationFrame(f); const at = performance.now() - T0; gl.clearColor(at % 1000 / 1000, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); ${when} }; requestAnimationFrame(f);
</script></body></html>`);
  const r = spawnSync(process.execPath, ['ultra-run.mjs', 'pw', '--site=' + path.join(T, 'site'), '--state=' + path.join(T, 's'), '--offscreen', '--size=720x720', '--nosound', '--nosystem', '--verbose', '--seconds=' + seconds, '--report=' + path.join(T, 'r.json')],
    {cwd: HERE, encoding: 'utf8', timeout: 90e3, env: {...process.env, ULTRA_LIVE_FILE: path.join(T, 'live.json'), ULTRA_STATE_ROOT: T, ULTRA_SETTINGS: path.join(T, 'settings.json'), ULTRA_RUN_PORT: '9'}});
  const said = r.stdout + r.stderr; assert.ok(fs.existsSync(path.join(T, 'r.json')), said.slice(-1500)); const rep = JSON.parse(fs.readFileSync(path.join(T, 'r.json'), 'utf8'));
  const lines = said.split('\n').filter(l => /^\[ultra-run\] (playing$|\{)/.test(l)).map(l => l.endsWith('playing') ? 'playing' : JSON.parse(l.slice(12))); assert.equal(rep.faults, 0, JSON.stringify(rep.faultList));
  assert.deepEqual(lines.filter(l => l !== 'playing'), rep.reports, 'the log and the report file hold the same windows'); return {rep, lines, load: rep.reports.filter(w => !w.playing), play: rep.reports.filter(w => w.playing)};
}
const wholeAndOrdered = ({rep, lines, load, play}) => {
  const at = lines.indexOf('playing'); assert.ok(lines.slice(0, at).every(w => w.playing === false) && lines.slice(at + 1).every(w => w.playing === true), 'loading before the word "playing", play after it: ' + JSON.stringify(lines));
  const c = load.at(-1); assert.equal(c.cut, 'play'); assert.ok(c.ms > 0 && c.frames >= 0 && Number.isFinite(c.fps) && Number.isFinite(c.worst), JSON.stringify(c)); assert.equal(rep.reports.filter(w => w.cut).length, 1);
  assert.ok(play.length >= 1); assert.ok(play.every(w => w.worst < 300), 'no loading freeze in a play window: ' + play.map(w => w.worst)); assert.ok(rep.frameMs.max < 300); return c; };
test('play starts in the middle of a window: the loading part is closed on its own with its freeze, and play starts clean', {skip: why}, t => {
  const r = run(t, 'if (at > 6500) stall(); if (at > 7500) play();', 16), c = wholeAndOrdered(r);
  assert.ok(c.worst >= 390, 'the freeze is still reported, as loading: ' + c.worst); assert.ok(c.ms > 800 && c.ms < 5000 && c.frames > 5, JSON.stringify(c)); assert.ok(Math.abs(c.fps - c.frames * 1000 / c.ms) < 1, JSON.stringify(c)); });
test('play starts right on the edge of a window: a short part or none, never a broken number, and play starts clean', {skip: why}, t => {
  const r = run(t, 'if (at > 1000) stall(); if (windows) play();', 14), c = wholeAndOrdered(r); assert.ok(r.load.length === 2 && r.load[0].worst >= 390, JSON.stringify(r.load)); assert.ok(c.ms < 400 && c.worst < 300, JSON.stringify(c)); });
test('a game that never says it is playing: every window is loading, whole, and none is cut', {skip: why}, t => {
  const r = run(t, 'if (at > 6500) stall();', 14); assert.ok(r.load.length >= 2); assert.equal(r.play.length, 0); assert.ok(!r.lines.includes('playing')); assert.ok(r.load.every(w => w.cut === undefined)); assert.ok(r.load.some(w => w.worst >= 390)); assert.equal(r.rep.fps, 0); });
test('a run that ends before one whole window of play still has its play figures', {skip: why}, t => {
  const r = run(t, 'if (at > 1000) stall(); if (at > 2500) play();', 6); assert.equal(r.play.length, 1); assert.equal(r.play[0].cut, 'end'); assert.ok(r.play[0].worst < 300 && r.rep.fps > 5 && r.rep.frames === r.play[0].frames, JSON.stringify(r.rep.reports)); });
