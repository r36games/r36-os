// Checked-against: ultra-run.mjs (the frame loop tick(): the game's frame callbacks then present(), pace.slot(), host.pad.on/feed raw
// evdev events, host.quit), the OS link's devkit-link.mjs (--devrun=<run folder>: pid, frames.ndjson, input.json, replay.json,
// params-in/out.json, net.json), ultra_net.mjs (window.ultraNet host/join), kit/modules/juice (window.__juice = {role: {fx, snd, rum}}),
// kit/template/uqa.mjs (?uqa=1 lines stay in the log, the link cuts them out), kit/modules/*/index.mjs (window.__params registry).
// The counter lane (rto-038-counters: ultra_gpucounters.mjs createSampler, LIMITS.frame() returns each frame's record {drawMs, swapMs,
// fragmentMs, vertexMs, memoryMs, gpuPct, fragPct, tilerPct, memPct, mhz, bound, slow}; --step=N its step mode, --seed, --counters)
// is read, never repeated: tick() hands that record in as the 4th argument of frame() once both branches are merged. 18 Dec 2026.
// THE DEVKIT RUN (OS 0.3.8): only when the console's link started this program for a paired computer (--devrun). Nothing here runs
// for a player. One line per frame to <run>/frames.ndjson, written off the game's thread (fs/promises), twice a second:
//   {f, t, dt, js, draw, present, gpu, bound, draws, tris, budget, rt, c: {sh, tex, gc, fsw, parse}, j, in, own}; the first row also says kind: 2
//   OWN AND DT (29 Dec 2026): own is this picture's time, from its start to the start of the next: what made it long stands in the same row. dt is the time since the picture BEFORE began, so its cause stands in the row before;
//   read beside its own row's js it shows late pictures "without any work" that are not there. A row is therefore written when the next picture starts; the last one is written at the end, without own.
//   draws and tris: the frame's draw calls and triangles, counted from the WebGL calls (triangles, strips, fans; instanced x count)
//   f frame number; t ms since start; dt ms since the last frame; js ms in the game's frame callbacks; draw and present ms and gpu
//   {fragment, tiler, memory} from the counter lane (null when absent: qemu, an older runtime); budget the frame's slot in ms;
//   rt the runtime's own cost of the frame, timed apart (ms): present (the swap), loop (pacing and bookkeeping), input (keys and
//   pad poll), audio (sound poll); present also fills "present" when the counter lane's own split is absent
//   c the frame's causes (only those that happened): sh shader builds, tex texture uploads, gc ms of garbage collection, fsw file writes
//   on the game's thread, parse ms in JSON.parse (stream and save parsing); j juice fired (fx + snd + rum); in pad events this frame.
// --seed=N   Math.random is a fixed sequence (mulberry32), the same on the console, the virtual console and the sim
// --step=N   the counter lane's step mode (its own clock: one refresh of game time a frame, N frames then the end), so a replay is the
//            same every time; this file only keys the replay to frame numbers, which step mode makes exact
// --inrec=F  the pad's events with the frame they reached the game, to F (input.json {v, game, seed, step, hz, frames, events})
// --replay=F feed those events at the same frames; the run ends 2 s after the last one. "from": "play" in F counts the frames from the first frame
//            of play instead of from the program's start: loading takes a different number of frames each time, so a tape made elsewhere needs it.
//            input.json says which frame play began at (play), so a recording can be turned into such a tape
//            A game with no pad layout (BLACKLINE) never reads the pad itself: on a console it gets keys and the stick line from the pad
//            service (ultra-padkeys.py). A replay then sends both as the service would (padService below), and the service's own line is left
//            unread meanwhile. The reach is one number, never this unit's own, so a tape means the same on every console.
// --devnet=host | join:CODE  two-target multiplayer: host a LAN room or join one, the room code in <run>/net.json
// params: <run>/params-in.json {seq, set: {"module.key": value}} sets live values on every registered instance (window.__params
// {module: [instance, ...]}); the answer, with every registered value, in params-out.json {seq, applied, unknown, values}.
import {performance, setTimeout, setInterval} from './ultra_realtime.mjs';
import fs, {readFileSync, writeFileSync, statSync} from 'node:fs';
import {appendFile, writeFile, rename} from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {PerformanceObserver} from 'node:perf_hooks';
import path from 'node:path';

export function mulberry32(a) { a >>>= 0; return function () { a = a + 0x6D2B79F5 >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** what ultra-padkeys.py makes of the pad's raw events (its MAP, pedals, stick_keys and lstick_keys; ultra_devkit.test.mjs runs that file's own sums
 *  beside these). send(down, key); line(gas, brake, steer) or null; stickKeys: no game holds the stick line, so the sticks are keys; target(name) is
 *  the player's own button layout; reach: how far a full push goes, as a share of the pad's range (a tape's full push is 0.78) */
const SERVICE = {0x131: ['A', 'Enter'], 0x130: ['B', ' '], 0x133: ['X', 's'], 0x134: ['Y', 'r'], 0x136: ['L1', 'x'], 0x137: ['R1', ' '], 0x138: ['L2', ' '], 0x139: ['R2', ' '], 0x13a: ['SELECT', 'c'], 0x13b: ['START', 'Escape'], 0x13d: ['L3', 'r'], 0x220: ['UP', 'PageUp'], 0x221: ['DOWN', 'PageDown'], 0x222: ['LEFT', 'ArrowLeft'], 0x223: ['RIGHT', 'ArrowRight']};   // i18n-ok
const KEYOFBTN = Object.fromEntries(Object.values(SERVICE));
export function padService({send, own = null, line = null, stickKeys = false, target = b => b, reach = .78, span = 1800}) {
  const by = new Map(), down = new Map(), full = reach >= .5 ? Math.min(.92, .9 * reach) : .92, clamp = v => Math.max(0, Math.min(1, v)), off = v => Math.abs(v); let lx = 0, ry = 0, told = '0 0 0', rs = 0, ls = 0;
  const press = (key, src, on) => { const s = by.get(key) || by.set(key, new Set()).get(key), was = s.size > 0; on ? s.add(src) : s.delete(src); if (s.size > 0 !== was) send(s.size > 0, key); };   /* (several buttons share a key: it comes up with the last of them) */
  const tell = () => { const st = clamp((off(lx) - .08) / (full - .08)), v = [+clamp((-ry - .12) / (full - .12)).toFixed(2), +clamp((ry - .12) / (full - .12)).toFixed(2), +(lx > 0 ? st : -st).toFixed(3) || 0], k = v.join(' '); if (k !== told) { told = k; line(...v); } };
  return (type, code, v) => {
    if (type === 1 && SERVICE[code]) { if (v) { if (down.has(code)) return; const t = target(SERVICE[code][0]), k = t === 'NONE' ? null : (own || {})[t] || KEYOFBTN[t] || SERVICE[code][1]; down.set(code, k); if (k) press(k, code, true); } else { const k = down.get(code); down.delete(code); if (k) press(k, code, false); } return; }
    if (type !== 3 || (code !== 0 && code !== 4)) return; if (code === 0) lx = v / span; else ry = v / span;
    if (line) return tell(); if (!stickKeys) return;
    if (code === 4) { rs = ry < -.4 ? -1 : ry > .4 ? 1 : off(ry) < .25 ? 0 : rs; press('w', 'rstick', rs < 0); press('s', 'rstick', rs > 0); }
    else { const want = lx < -.45 ? -1 : lx > .45 ? 1 : off(lx) < .3 ? 0 : ls; if (want !== ls) { ls = want; press('ArrowLeft', 'stick', ls < 0); press('ArrowRight', 'stick', ls > 0); } } }; }   // i18n-ok

/** apply {"module.key": value} to the registry {module: [instance...] | instance}; pure, so node can test it */
export function applyParams(reg, set) { const applied = [], unknown = [];
  for (const [k, v] of Object.entries(set || {})) { const i = k.indexOf('.'), m = k.slice(0, i), f = k.slice(i + 1); const list = [].concat((reg || {})[m] || []).filter(o => o && typeof o === 'object');
    const hit = i > 0 && list.filter(o => f in o && typeof o[f] === typeof v); for (const o of hit || []) o[f] = v; (hit && hit.length ? applied : unknown).push(k); }
  return {applied, unknown}; }
export function readParams(reg) { const out = {}; for (const [m, v] of Object.entries(reg || {})) out[m] = [].concat(v).filter(o => o && typeof o === 'object')
  .map(o => Object.fromEntries(Object.entries(o).filter(([, x]) => ['number', 'boolean', 'string'].includes(typeof x)))); return out; }

export function mountDevkit(host, {glNow}) {
  const {ARG, log} = host, DIR = path.resolve(ARG.devrun), G = globalThis;
  try { writeFileSync(path.join(DIR, 'pid'), String(process.pid)); } catch (e) { log('devkit: run folder', e.message); }
  if (ARG.seed !== undefined) { Math.random = mulberry32(+ARG.seed); log('devkit: seed', +ARG.seed >>> 0); }
  // the causes, counted between two frames
  const c = {sh: 0, tex: 0, gc: 0, fsw: 0, parse: 0}, dc = {draws: 0, tris: 0};
  const triOf = (mode, n, inst = 1) => (mode === 4 ? Math.floor(n / 3) : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0) * Math.max(1, inst | 0);
  const gcs = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) gcs.push([e.startTime, e.duration]); }).observe({entryTypes: ['gc']}); } catch {}   /* (kept with their time: a pause between two pictures belongs to the one that was waiting, not to the next) */
  for (const k of ['writeFileSync', 'appendFileSync', 'writeSync']) { const f = fs[k]; fs[k] = function (...a) { c.fsw++; return f.apply(this, a); }; }
  syncBuiltinESMExports();
  const jp = JSON.parse; JSON.parse = function (t, r) { const a = performance.now(); try { return jp.call(this, t, r); } finally { const d = performance.now() - a; if (d > .05) c.parse += d; } };
  let wrapped = null, listed = null, ld = 0, lt = 0;
  const wrapGl = gl => { if (!gl || gl === wrapped) return; wrapped = gl;
    for (const [k, w] of [['compileShader', 'sh'], ['linkProgram', 'sh'], ['texImage2D', 'tex'], ['texSubImage2D', 'tex'], ['compressedTexImage2D', 'tex'], ['texStorage2D', 'tex']]) {
      const f = gl[k]; if (typeof f === 'function') gl[k] = function (...a) { c[w]++; return f.apply(this, a); }; }
    // draw calls and triangles, every frame, from the calls themselves (the budget bars: triangles and draws per frame)
    for (const [k, n, i] of [['drawArrays', 2, -1], ['drawElements', 1, -1], ['drawArraysInstanced', 2, 3], ['drawElementsInstanced', 1, 4], ['drawRangeElements', 3, -1]]) {
      const f = gl[k]; if (typeof f === 'function') gl[k] = function (...a) { dc.draws++; dc.tris += triOf(a[0], a[n], i < 0 ? 1 : a[i]); return f.apply(this, a); }; }
    listed = gl.ultraList && gl.ultraList.drawn; if (listed) { ld = listed.draws; lt = listed.tris; } };   // (a list of still things, gl.ultraList, goes round those calls: its own totals are added at the end of the frame)
  const juice = () => { let n = 0; for (const r of Object.values(G.__juice || {})) n += (r.fx || 0) + (r.snd || 0) + (r.rum || 0); return n; };
  // input recording and replay
  const events = [], rec = ARG.inrec ? path.resolve(ARG.inrec) : null; let f = 0, inN = 0;
  host.pad.on((type, code, v) => { inN++; if (rec && !feeding) events.push([f + 1, type, code, v]); });
  const saveRec = () => { if (rec) try { writeFileSync(rec, JSON.stringify({v: 1, game: host.game, seed: ARG.seed !== undefined ? +ARG.seed >>> 0 : null, step: !!ARG.step, hz: host.hz || null, frames: f, play: playF, events, at: new Date().toISOString()})); } catch {} };
  if (rec) { process.on('exit', saveRec); setInterval(saveRec, 5000).unref(); }
  let replay = null, ri = 0, feeding = false, lastF = 0, playF = null, base = 0; const inPlay = () => { try { return !host.playing || !!host.playing(); } catch { return false; } };
  if (ARG.replay) try { replay = JSON.parse(readFileSync(ARG.replay, 'utf8')); lastF = replay.events.reduce((m, e) => Math.max(m, e[0]), replay.from === 'play' ? +replay.frames || 0 : 0); base = replay.from === 'play' ? null : 0; log('devkit: replay', replay.events.length, 'events over', lastF, 'frames'); } catch (e) { log('devkit: replay unreadable', e.message); }
  /* (host.keyPad is there only for a game with no pad layout: what ultra-run.mjs gives it to be reached by) */
  let service = null; const asService = (type, code, v) => { const K = host.keyPad; if (!K) return; if (!service) { if (K.line) K.line.mine = true; service = padService({send: (d, k) => host.sendKey(d, k), line: K.line, stickKeys: K.stickKeys, reach: +replay.reach || .78, target: b => { try { return K.target ? K.target(b) : b; } catch { return b; } }}); log('devkit: the replay goes as the pad service sends it:', K.line ? 'keys and the stick line' : 'keys'); } service(type, code, v); };
  // the frame record
  let t0 = 0, lastT = 0, out = [], j0 = juice(), row = null; const FR = path.join(DIR, 'frames.ndjson');
  const close = t => { if (!row) return; let gc = 0; while (gcs.length && (t == null || gcs[0][0] < t)) gc += gcs.shift()[1]; if (gc) row.c = {...row.c, gc: +gc.toFixed(2)}; if (t != null) row.own = +(t - lastT).toFixed(2); out.push(JSON.stringify(row) + '\n'); row = null; };   /* (t: the start of the next picture; none at the end of the run) */
  setInterval(() => { if (!out.length) return; const b = out.join(''); out = []; appendFile(FR, b).catch(() => {}); }, 500).unref();
  process.on('exit', () => { close(); if (out.length) try { fs.appendFileSync(FR, out.join('')); } catch {} });
  const frame = (t, js, cost = null, lim = null) => { if (!t0) t0 = lastT = t; close(t); f++; if (listed) { dc.draws += listed.draws - ld; dc.tris += listed.tris - lt; ld = listed.draws; lt = listed.tris; } wrapGl(glNow());
    const k = lim || null, jn = juice(), slot = host.pace && host.pace.slot ? host.pace.slot() : null;
    const r = {f, t: +(t - t0).toFixed(2), dt: +(t - lastT).toFixed(2), js: +js.toFixed(2), draw: k && k.drawMs != null ? k.drawMs : null, present: k && k.swapMs != null ? k.swapMs : cost ? +cost.present.toFixed(3) : null,
      gpu: k && k.fragmentMs != null ? {fragment: k.fragmentMs, tiler: k.vertexMs, memory: k.memoryMs, gpuPct: k.gpuPct, fragPct: k.fragPct, tilerPct: k.tilerPct, memPct: k.memPct, memMB: k.memMB, tris: k.tris, quads: k.quads, mhz: k.mhz} : null,
      bound: k ? k.bound ?? null : null, draws: dc.draws, tris: dc.tris, budget: slot ? +slot.toFixed(2) : null};
    if (cost) r.rt = {present: +cost.present.toFixed(3), loop: +cost.loop.toFixed(3), input: +cost.input.toFixed(3), audio: +cost.audio.toFixed(3)};
    const cc = {}; for (const [x, v] of Object.entries(c)) if (v) cc[x] = x === 'gc' || x === 'parse' ? +v.toFixed(2) : v; if (Object.keys(cc).length) r.c = cc;
    if (jn !== j0) r.j = jn - j0; if (inN) r.in = inN; if (f === 1) r.kind = 2; row = r;
    for (const x of Object.keys(c)) c[x] = 0; dc.draws = dc.tris = 0; inN = 0; j0 = jn; lastT = t;
    if (playF === null && inPlay()) { playF = f; if (base === null) { base = f; log('devkit: replay begins with play, at frame', f); } }
    if (replay && base !== null) { feeding = true; while (ri < replay.events.length && replay.events[ri][0] + base <= f + 1) { const [, type, code, v] = replay.events[ri++]; host.pad.feed(type, code, v); asService(type, code, v); } feeding = false;
      if (ri >= replay.events.length && f > lastF + base + 2 * (host.hz || 60) && !replay.done) { replay.done = true; log('devkit: replay done at frame', f); setTimeout(() => host.quit(0), 50); } }
  };
  // live params
  let pAt = 0;
  setInterval(() => { const pf = path.join(DIR, 'params-in.json'); let st; try { st = statSync(pf); } catch { return; } if (st.mtimeMs === pAt) return; pAt = st.mtimeMs;
    let q; try { q = JSON.parse(readFileSync(pf, 'utf8')); } catch { return; } const reg = G.__params || {}, a = applyParams(reg, q.set);
    if (a.applied.length) log('devkit: params', a.applied.join(' '));
    writeFile(path.join(DIR, 'params-out.json.new'), JSON.stringify({seq: q.seq, ...a, values: readParams(reg)})).then(() => rename(path.join(DIR, 'params-out.json.new'), path.join(DIR, 'params-out.json'))).catch(() => {}); }, 250).unref();
  // two-target multiplayer
  if (ARG.devnet) { const [role, code] = String(ARG.devnet).split(':'), until = Date.now() + 60e3;
    const tryNet = () => { const N = G.ultraNet; if (!N) { if (Date.now() < until) setTimeout(tryNet, 500); else log('devkit: no ultraNet in this game'); return; }
      Promise.resolve(role === 'host' ? N.host({game: host.game, maxPlayers: 2, where: 'lan'}) : N.join(code)).then(room => {
        const o = {role, code: (room && room.code) || (N.room && N.room.code) || code || null, seat: N.seat ?? null, at: Date.now()}; writeFileSync(path.join(DIR, 'net.json'), JSON.stringify(o)); log('devkit: net', role, o.code); })
        .catch(e => { writeFileSync(path.join(DIR, 'net.json'), JSON.stringify({role, error: String(e && e.message || e)})); log('devkit: net failed', e && e.message); }); };
    setTimeout(tryNet, 500); }
  log('devkit: run', path.basename(DIR), ARG.replay ? 'replay' : rec ? 'recording' : 'live');
  return {frame};
}
