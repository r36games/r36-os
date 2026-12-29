// Checked-against: ultra-run.mjs (runs a game and writes a report, but says nothing about the console),
// ultra_check.mjs (reads a game's text, runs nothing) and ultra_run_bench.sh (times a game on the console itself and
// needs the console). None of them tells a maker, on a PC with no console, whether a game is ready and how fast it
// should run on the handheld. ultra_pc_test.mjs does: one command runs the checker, plays the game folder in
// ultra-run on this PC at two frame rates, and prints an "is my game ready" page with a predicted console frame
// rate as a range, worked out from the measured ratios in ultra-ratios.json. Where a ratio has not been measured it
// prints "not enough data" and never a guess.
//
//   node kit/ultra_pc_test.mjs <game folder> [--seconds=30] [--prekeys="wait:2 ENTER"] [--keys="LEFT:2 RIGHT:2"]
//        [--autostart=NAME] [--query="a=1&b=2"] [--out=DIR] [--runtime=DIR] [--window] [--quick] [--device=ultra|r36s]
//   <game folder>  holds index.html (and ultra-game.json, unless the runtime keeps the settings in its games/<name>/)
//   --prekeys      keys pressed from the moment the game has loaded (to get through its menu), in ultra-run's wording
//   --keys         keys pressed once the game is being played; the run ends when they end, or after --seconds
//   --quick        one run instead of two (then all of the game's work is counted as per-frame work)
//   --window       show the game in a window instead of off-screen
// A game's ultra-game.json may hold the defaults: "test": {"prekeys": "...", "keys": "...", "seconds": 30, "query": "qa&play=free"}
//   (test.query is the game's own test door, the same one the standard's inspection shots use; 13 Dec 2026)
//
// How the prediction is made (all of it is printed with the result):
//   1. The game runs twice here, held at 60 and at 30 frames a second. A game does two kinds of work: work for every
//      picture (drawing) and work for every second (fixed-step rules). Two rates separate them: ms a frame = d + p / fps.
//   2. This PC's speed is compared with the PC the ratios were measured on (ultra_calib.mjs, six small loops).
//   3. The console's cost of a frame at each rate its screen can hold (60, 40, 30, 24) is worked out in two parts:
//      the game's own code (d + p / fps, less the time spent inside graphics calls here) times the code ratio, and the
//      graphics calls counted here times the console's measured cost of one call. That sum is multiplied by how much
//      slower this game's slow frames are than its usual ones, and the cost of showing the picture is added. The
//      fastest rate whose frame fits its time is the prediction; the ratio's low and high ends give the range.
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {calibrate} from './ultra_calib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARG = {}, POS = [];
for (const a of process.argv.slice(2)) { const m = /^--([a-z-]+)(?:=(.*))?$/s.exec(a); if (m) ARG[m[1]] = m[2] === undefined ? '1' : m[2]; else POS.push(a); }
if (!POS[0]) { console.error('usage: node kit/ultra_pc_test.mjs <game folder> [--seconds=30] [--prekeys=...] [--keys=...] [--autostart=NAME] [--query=...] [--out=DIR] [--quick]'); process.exit(2); }

const RT = path.resolve(ARG.runtime || path.join(HERE, '..')), DIR = path.resolve(POS[0]), GAME = path.basename(DIR), SITE = path.dirname(DIR);
const OUT = path.resolve(ARG.out || path.join('ultra-pc-test', GAME)); mkdirSync(OUT, {recursive: true});
const RATIOS = JSON.parse(readFileSync(path.join(HERE, 'ultra-ratios.json'), 'utf8'));
const cfgAt = [DIR, path.join(RT, 'games', GAME)].map(d => path.join(d, 'ultra-game.json')).find(existsSync);
const cfg = cfgAt ? JSON.parse(readFileSync(cfgAt, 'utf8')) : {}, T = cfg.test || {};
const lines = [], say = (s = '') => { lines.push(s); console.log(s); };
const mark = {ok: '[ ok ]', no: '[ NO ]', unk: '[ ?? ]'};

// ---- 1. the checker ----
const chk = spawnSync(process.execPath, [path.join(RT, 'ultra-run.mjs'), 'check', DIR], {encoding: 'utf8'});
writeFileSync(path.join(OUT, 'check.txt'), chk.stdout + chk.stderr);
const missing = (/NOT PROVIDED YET \((\d+)\)/.exec(chk.stdout) || [])[1], inPart = (/PROVIDED IN PART \((\d+)\)/.exec(chk.stdout) || [])[1];
// The checker finds names in text, so it also lists names that sit only inside a library file (three.js carries code
// for video, panning and more that a game may never call) and fails on them. Those are counted apart here.
const notProvided = (/NOT PROVIDED YET[^\n]*\n([\s\S]*?)\n\nPROVIDED IN PART/.exec(chk.stdout) || [, ''])[1];
const libOnly = (notProvided.match(/^\s+in library files only/gm) || []).length, own = missing === undefined ? null : +missing - libOnly;

// ---- 2. this PC against the reference PC ----
const calib = calibrate(), speed = calib.mean / RATIOS.reference_pc.calib_mean;    /* above 1: this PC is slower than the reference PC */

// ---- 3. the game, played here ----
const DEV = ARG.device === 'r36s' ? {name: 'R36S', size: '640x480', hz: 60} : {name: 'R36 Ultra', size: '720x720', hz: 120};
function play(fps, tag) {
  const report = path.join(OUT, 'report-' + tag + '.json'), q = [ARG.query ?? T.query ?? cfg.query ?? '', 'ultrastats=1', fps ? 'fps=' + fps : ''].filter(Boolean).join('&');
  const args = [path.join(RT, 'ultra-run.mjs'), GAME, '--site=' + SITE, '--state=' + path.join(OUT, 'state'), '--hz=120', '--size=' + DEV.size, '--prof', '--query=' + q, '--report=' + report];
  args.push(ARG.window ? '--window' : '--offscreen');
  const prekeys = ARG.prekeys ?? T.prekeys, keys = ARG.keys ?? T.keys, auto = ARG.autostart ?? T.autostart, seconds = ARG.seconds ?? T.seconds ?? (keys ? '' : 30);
  if (prekeys) args.push('--prekeys=' + prekeys); if (keys) args.push('--keys=' + keys); if (auto) args.push('--autostart=' + auto); if (seconds) args.push('--seconds=' + seconds);
  if (tag === 'a') args.push('--shot=' + path.join(OUT, 'picture.png') + '@' + Math.max(2, Math.min(10, (+seconds || 20) / 2)));
  for (const f of [report, path.join(OUT, 'log-' + tag + '.txt'), ...(tag === 'a' ? [path.join(OUT, 'picture.png')] : [])]) try { unlinkSync(f); } catch {}   // (26 Dec 2026: the runtime was not there, and the report of nine hours before was read as this run's: "ran with 0 faults")
  const r = spawnSync(process.execPath, args, {encoding: 'utf8', env: {...process.env, ULTRA_LIGHTS_PORT: process.env.ULTRA_LIGHTS_PORT || '18083'}, timeout: 600000, maxBuffer: 64 << 20});
  const log = (r.stdout || '') + (r.stderr || ''); writeFileSync(path.join(OUT, 'log-' + tag + '.txt'), log);
  let rep = null; try { rep = JSON.parse(readFileSync(report, 'utf8')); } catch {}
  const st = [...log.matchAll(/\[ultra-stats\] (\{.*\})/g)].map(m => { try { return JSON.parse(m[1]); } catch { return null; } }).filter(Boolean);
  const avg = k => st.length ? st.reduce((s, x) => s + (+x[k] || 0), 0) / st.length : null;
  const beacons = rep ? rep.reports.filter(x => x.playing) : [], bavg = k => { const v = beacons.map(x => x[k]).filter(x => x > 0); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  /* counts: the runtime's own if its report has them, else what the game printed, else the first game's renderer counters */
  return {rep, log, exit: r.status, calls: (rep && rep.drawCallsPerFrame) ?? avg('calls') ?? bavg('ucalls'), tris: (rep && rep.trianglesPerFrame) ?? avg('tris') ?? bavg('utris'), res: bavg('res')};
}
const A = play(60, 'a'), B = ARG.quick ? null : play(30, 'b');

// ---- 4. the page ----
const R = RATIOS, n = (v, d = 1) => v == null ? '?' : (+v).toFixed(d);
say('ultra-run PC test: ' + (cfg.name || GAME) + '   (' + DIR + ')');
say('for the ' + DEV.name + ', from ratios dated ' + R.dated + '   this PC: ' + n(calib.mean) + ' ms on the six loops, ' + n(speed, 2) + ' times the reference PC\'s ' + n(R.reference_pc.calib_mean) + ' ms');
say();
say('IS MY GAME READY');
say((own === 0 ? mark.ok : mark.no) + ' checker: ' + (own ?? '?') + ' thing(s) the game\'s own files use are not provided' + (libOnly ? ' (' + libOnly + ' more are named only inside library files; the checker itself still exits with a failure for those)' : '') + ', ' + (inPart ?? '?') + ' provided in part   (' + path.join(OUT, 'check.txt') + ')');
const rep = A.rep;
if (!rep) { say(mark.no + ' the game did not run to the end here (exit ' + A.exit + '): see ' + path.join(OUT, 'log-a.txt')); finish(1); }
say((rep.faults === 0 && (!B || (B.rep && B.rep.faults === 0)) ? mark.ok : mark.no) + ' ran with ' + rep.faults + (B && B.rep ? ' + ' + B.rep.faults : '') + ' fault(s)' + (rep.faults ? ': ' + String(rep.faultList[0]).split('\n')[0].slice(0, 160) : ''));
const played = rep.droveSeconds > 1 && rep.frames > 30;
say((played ? mark.ok : mark.no) + (played ? ' was being played for ' + n(rep.droveSeconds, 0) + ' s (' + rep.frames + ' frames measured)'
  : ' never reached play: give --prekeys or --autostart to get through the menu, and check "playing" in ultra-game.json'));
if (!played) finish(1);
// A run that mostly sat on a menu measured the menu. That is the test's fault, not the game's: no verdict, exit 4 (14 Dec).
const share = [A, B].map(x => x && x.rep && x.rep.playShare).filter(x => x != null);
if (share.length && Math.min(...share) < .7) { say('NOT A MEASUREMENT: in play only ' + Math.round(Math.min(...share) * 100) + '% of the time, the rest on a menu or pause. Put right "test" prekeys and keys in ultra-game.json (never START to get into play).'); finish(4); }
if (share.length) say(mark.ok + ' in play ' + Math.round(Math.min(...share) * 100) + '% of the time');

// load on the graphics chip: counted, then compared with what is proven on the console
const env = R.gpu_envelope;
if (A.calls == null) say(mark.unk + ' draw calls and triangles: not counted. The game does not print them (see MAKING-A-GAME.md, "ultrastats"), and the runtime does not count them yet.');
else {
  const inside = A.calls <= env.draw_calls && A.tris <= env.triangles;
  say((inside ? mark.ok : mark.unk) + ' graphics chip: ' + n(A.calls, 0) + ' draw calls and ' + n(A.tris, 0) + ' triangles a frame; ' + (inside ? 'inside' : 'OUTSIDE') + ' what is proven at 60 on the console (' + env.draw_calls + ' calls, ' + env.triangles + ' triangles at sharpness ' + env.sharpness + ')' + (inside ? '' : ': not enough data to say whether the chip keeps up'));
}
say(mark.ok.replace('ok', '--') + ' here: ' + n(rep.codeMsPerFrame, 2) + ' ms of game code a frame (usual ' + n(rep.frameMs.p50, 2) + ', slow ' + n(rep.frameMs.p85, 2) + ', worst ' + n(rep.frameMs.max, 1) + '), ' + n(rep.glCallsPerFrame, 0) + ' graphics calls a frame taking ' + n(rep.glMsPerFrame, 2) + ' ms, ' + rep.gc.count + ' memory clean-ups (longest ' + n(rep.gc.longestMs) + ' ms), ' + rep.rssMB + ' MB in use');

// ---- the prediction ----
say();
say('PREDICTED ON THE ' + DEV.name.toUpperCase());
let predicted = null;
const code = R.code_ratio, glUs = R.gl_call_us.value;
if (DEV.name !== 'R36 Ultra' && !R.r36s_measured) say('not enough data: ultra-run has not been run on the R36S (see NEEDS-FROM-RUNTIME.md). The lines below use the R36 Ultra\'s ratios and screen.');
if (code.low == null) say('frame rate: not enough data (' + code.needs + ')');
else {
  // d: ms of work for every frame; p: ms of work for every second of play, both as the reference PC would take
  const fa = rep.fps, ma = rep.codeMsPerFrame / speed;
  let d = ma, p = 0;
  if (B && B.rep && B.rep.frames > 30 && Math.abs(1 / B.rep.fps - 1 / fa) > 0.004) { const fb = B.rep.fps, mb = B.rep.codeMsPerFrame / speed; p = Math.max(0, (mb - ma) / (1 / fb - 1 / fa)); d = Math.max(0, ma - p / fa); }
  const tail = Math.max(1, rep.frameMs.p85 / Math.max(0.001, rep.frameMs.p50)), steps = [60, 40, 30, 24];      /* the rates the pacer holds on the Ultra's 120 Hz panel */
  const g = Math.min(d, rep.glMsPerFrame / speed), calls = rep.glCallsPerFrame;      /* time inside graphics calls here, and how many */
  const cost = (fps, ratio, present) => ((d - g + p / fps) * ratio + calls * glUs / 1000) * tail + present;
  const holds = (ratio, present) => steps.find(f => cost(f, ratio, present) <= 1000 / f) || 0;
  const best = holds(code.low, R.present_ms.low), worst = holds(code.high, R.present_ms.high);
  predicted = {low: worst, high: best, d: +d.toFixed(3), p: +p.toFixed(1), glMs: +g.toFixed(3), glCalls: calls, tail: +tail.toFixed(2)};
  say('frame rate: ' + (worst === best ? (best || 'under 24') : (worst || 'under 24') + ' to ' + best) + ' frames a second' + (best === 60 ? '   (60 is the most the runtime paces to)' : ''));
  say('  a slow frame at that rate: ' + n(cost(best || 24, code.low, R.present_ms.low)) + ' to ' + n(cost(worst || 24, code.high, R.present_ms.high)) + ' ms of the ' + n(1000 / (best || 24)) + ' to ' + n(1000 / (worst || 24)) + ' ms it has');
  say('  worked from: ' + n(d, 2) + ' ms for every frame (' + n(g, 2) + ' of it inside ' + n(calls, 0) + ' graphics calls) + ' + n(p, 1) + ' ms for every second of play' + (B ? '' : ' (one run only: all counted as per-frame)') + ', slow frames ' + n(tail, 2) + ' times the usual');
  say('  game code times ' + code.low + ' to ' + code.high + ' (' + code.status + '), ' + glUs + ' millionths of a second for each graphics call, plus ' + R.present_ms.low + ' to ' + R.present_ms.high + ' ms to show the picture');
  say('  how far to trust it: ' + code.trust);
  if (A.calls != null && !(A.calls <= env.draw_calls && A.tris <= env.triangles)) say('  the graphics chip is not in this number: this game draws more than anything proven at 60 on the console.');
}
const real = (R.console_measured || {})[GAME];
if (real) say('MEASURED ON THE CONSOLE: ' + real.fps_low + ' to ' + real.fps_high + ' frames a second' + (real.code_ms_low ? ', ' + real.code_ms_low + ' to ' + real.code_ms_high + ' ms of game code a frame' : '') + '   (' + real.source + ')');
say();
say('files: ' + OUT + ' (picture.png, report-a.json' + (B ? ', report-b.json' : '') + ', check.txt, logs)');
writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({game: GAME, device: DEV.name, calib, speed: +speed.toFixed(3), checker: {status: chk.status, missing: +missing, ownFiles: own, libraryOnly: libOnly, inPart: +inPart}, faults: rep.faults, drawCalls: A.calls, triangles: A.tris, pc: {fps: rep.fps, codeMs: rep.codeMsPerFrame, glMs: rep.glMsPerFrame, glCalls: rep.glCallsPerFrame, frameMs: rep.frameMs, gc: rep.gc, rssMB: rep.rssMB, renderer: rep.renderer, at30: B && B.rep ? {fps: B.rep.fps, codeMs: B.rep.codeMsPerFrame} : null}, predicted, measured: real || null}, null, 1));
finish(own === 0 && rep.faults === 0 ? 0 : 1);

function finish(code) { writeFileSync(path.join(OUT, 'ready.txt'), lines.join('\n') + '\n'); process.exit(code); }
