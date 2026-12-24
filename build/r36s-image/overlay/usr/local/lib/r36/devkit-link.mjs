// Checked-against: link.mjs (protocol 1: check() signatures, send(), the paired keys), pack/launcher.mjs (127.0.0.1:8082 /start /stop
// /running, dev arguments from RUN/dev/launch.json), devkit-pad.py (the uinput twin of the pad), the runtime's ultra_devkit.mjs (--devrun:
// frames.ndjson, input.json, params, net.json, pid) and ultra_watch.mjs (--live: live.jpg; --record clips; --watch=fatal black and
// frozen), the factory's console broker rules (ucon.py: one console one job, speaker off and mixer restored, battery and heat). 18 Dec 2026.
// THE DEVKIT ROUTES (OS 0.3.8): a paired computer runs, watches, drives and measures games on this console, so the desktop app's
// Virtual Console page and its MCP tools work on real hardware with no ssh (the card refuses ssh, and that never changes).
// Every route: developer mode on in Settings (state/developer.json {"on": true}, off by default; off = every route answers 404),
// a signed call from a paired, pinned computer (link.mjs check), and a rate limit per computer and route class (429 wait).
// The full contract (method, path, body, reply) is in docs/devkit.md.
// GUARDS (the same numbers in docs/devkit.md):
//   battery: a run does not start under 30 % unless on the charger (423 guard); a run is stopped under 20 % off the charger
//   heat:    a run is paused (SIGSTOP) at 80 C on the hottest thermal zone and goes on at 70 C (R36_DEV_HOT_C / R36_DEV_COOL_C)
//            a console whose own first heat point (device.json thermal_c) is lower ENDS the run there, on the console itself, so a cable
//            that comes out or a computer that stops cannot let it run on (the R36S: ends at 70 C, starts under 55 C) (24 Dec 2026)
//            no temperature to read: no run starts, and one that runs ends
//   speaker: a test run (keys, replay, seconds, or mute: true) plays with the speaker off; the mixer is saved first and put back after
//   lock:    one computer owns the console while its run lives and 60 s after; others get 409 busy (launch, stop, input, reload, params)
//   screen:  every run is watched (ultra_watch.mjs): a black or frozen screen is a fault, and with watch: "fatal" ends the run
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, readdirSync, statSync, unlinkSync, rmdirSync, copyFileSync, createWriteStream, openSync, readSync, closeSync} from 'node:fs';
import {spawn, execFile} from 'node:child_process';
import {makeTestDoor} from './test-door.mjs';   // (0.3.10: test cards only, a 404 on every other)

export const BUTTONS = {A: 0x131, B: 0x130, X: 0x133, Y: 0x134, L1: 0x136, R1: 0x137, L2: 0x138, R2: 0x139, SELECT: 0x13a, START: 0x13b, L3: 0x13d, R3: 0x13e,
  UP: 0x220, DOWN: 0x221, LEFT: 0x222, RIGHT: 0x223};   // (the runtime's PADNAME, after its A/B swap)
export const AXES = {LX: 0, LY: 1, RX: 3, RY: 4};
export const LIMITS = {control: 30, input: 1500, read: 300, stream: 12, files: 4000};   // calls per minute per computer
export const GUARD = {start_battery: 30, stop_battery: 20, hot_c: 80, cool_c: 70};
// (the bench set: "_bench-empty", a clear and the swap only, and "_home", the home menu idle; runs like a game, never a hot-reload target)
const BENCH = /^_(home|bench-[a-z0-9-]{1,30})$/;
const GAME = /^[a-z0-9][a-z0-9_-]{0,60}$/, REC = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,60}$/;
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

export function makeDevkit(o) {
  const {E, RUN, DIR, SITE, ETC, log, check, send, KEY, PUB, DEVICE_ID, nameOf, transport} = o;
  const DEVF = E.R36_DEVMODE_FILE || '/opt/r36/state/developer.json', LAUNCHER = E.R36_LAUNCHER_URL || 'http://127.0.0.1:8082';
  const MENULOG = E.R36_MENU_LOG || '/opt/r36/log.txt', JOURNALCTL = E.R36_JOURNALCTL || 'journalctl', PY = E.R36_PYTHON || 'python3';
  const POWER = E.R36_SYS_POWER || '/sys/class/power_supply', THERMAL = E.R36_SYS_THERMAL || '/sys/class/thermal', MEMINFO = E.R36_MEMINFO || '/proc/meminfo';
  const CPUMAXF = E.R36_CPUMAX_FILE || '/sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq', LOOK = E.R36_LOOK_FILE || '/tmp/ultra-run-look.png';
  try { Object.assign(LIMITS, JSON.parse(E.R36_DEV_LIMITS || '{}')); } catch {}   // (tests only)
  const HOT = +(E.R36_DEV_HOT_C || GUARD.hot_c), COOL = +(E.R36_DEV_COOL_C || GUARD.cool_c), TICK = +(E.R36_DEV_TICK_MS || 500), KEEP = 10;
  const DK = path.join(DIR, 'dev'), RUNS = path.join(DK, 'runs'), RECS = path.join(DK, 'recordings'), LIVE = path.join(RUN, 'dev'), SHOT = path.join(LIVE, 'screen', 'live.jpg');
  for (const d of [RUNS, RECS, LIVE]) mkdirSync(d, {recursive: true});
  const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
  const wj = (f, v) => { writeFileSync(f + '.new', JSON.stringify(v)); renameSync(f + '.new', f); };
  const devOn = () => rj(DEVF, {})?.on === true, TD = makeTestDoor({E, RUN, ETC, log, check, send});
  const text = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };

  // ---- the console's own numbers: hottest zone, battery and charger, free memory ----
  const sys = () => { let temp = null, battery = null, charging = false, mem = null;
    try { for (const z of readdirSync(THERMAL)) { const t = +text(path.join(THERMAL, z, 'temp')); if (t > 0) temp = Math.max(temp || 0, t / 1000); } } catch {}
    try { for (const d of readdirSync(POWER)) { const c = text(path.join(POWER, d, 'capacity')), s = text(path.join(POWER, d, 'status')), on = text(path.join(POWER, d, 'online'));
      if (c && battery == null) { battery = +c; if (/^(charging|full)/i.test(s)) charging = true; } if (on === '1' && !c) charging = true; } } catch {}
    try { const m = /MemAvailable:\s+(\d+)/.exec(readFileSync(MEMINFO, 'utf8')); if (m) mem = Math.round(m[1] / 1024); } catch {}
    return {temp_c: temp == null ? null : +temp.toFixed(1), battery, charging, mem_free_mb: mem}; };

  // the heat a run ends at: the console's own first heat point, when that is under the pause; else null (the pause is enough)
  const endAt = () => { const t = +(rj(path.join(ETC, 'device.json'), {})?.thermal_c?.[0]); return t > 0 && t < HOT ? t : null; }, WARM = 15, BLIND = 3;

  // ---- rate limits: per computer key and class, a sliding minute; a refused call is not counted ----
  const hits = new Map();
  const limited = (key, cls) => { const k = cls + ' ' + key, now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < 60e3);
    if (h.length >= LIMITS[cls]) { hits.set(k, h); return true; } h.push(now); hits.set(k, h); return false; };

  // ---- a signed JSON body ----
  const body = (req, max) => new Promise((ok, no) => { const c = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { no(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  async function signedJson(req, res, max = 16384) {
    let raw; try { raw = await body(req, max); } catch { send(res, 413, {error: 'too big'}); return null; }
    const why = check(req, sha(raw)); if (why) { send(res, 401, {error: why}); return null; }
    try { const j = JSON.parse(raw.toString() || '{}'); if (j && typeof j === 'object') return j; } catch {} send(res, 400, {error: 'bad json'}); return null; }

  // ---- the launcher (127.0.0.1:8082) ----
  const ask = (p, ms = 4000) => new Promise(r => { const q = http.get(LAUNCHER + p, {timeout: ms}, s => { let b = ''; s.on('data', d => b += d); s.on('end', () => { try { r(JSON.parse(b)); } catch { r({}); } }); });
    q.on('error', () => r(null)); q.on('timeout', () => { q.destroy(); r(null); }); });

  // ---- the speaker rule ----
  const mixer = {saved: null};
  const run_ = (cmd, args) => new Promise(r => execFile(cmd, args, {timeout: 8000}, (e, out) => r(e ? null : String(out))));
  async function speakerOff(dir) { const f = path.join(dir, 'mixer.state'); if (await run_(E.R36_ALSACTL || 'alsactl', ['-f', f, 'store']) !== null) mixer.saved = f;
    for (const n of ['Internal Speakers', 'Speaker']) await run_(E.R36_AMIXER || 'amixer', ['-q', 'sset', n, 'off']); log('devkit: speaker off for the run'); }
  async function speakerBack() { if (!mixer.saved) return; await run_(E.R36_ALSACTL || 'alsactl', ['-f', mixer.saved, 'restore']); mixer.saved = null; log('devkit: mixer put back'); }

  // ---- the link pad (devkit-pad.py, the uinput twin) ----
  let pad = null;
  const padUp = () => { if (pad && pad.exitCode === null && !pad.killed) return pad;
    pad = spawn(PY, [E.R36_LINK_PAD || path.join(import.meta.dirname, 'devkit-pad.py')], {stdio: ['pipe', 'pipe', 'pipe']});
    pad.stdout.on('data', d => log(String(d).trim())); pad.stderr.on('data', d => log('link pad:', String(d).trim().split('\n').pop())); pad.on('exit', c => log('link pad ended', c));
    pad.stdin.on('error', () => {}); return pad; };
  const swapAB = () => !!rj(path.join(ETC, 'device.json'), {})?.pad?.swapAB;

  // ---- runs ----
  const runs = new Map(), abs = new Map(); let cur = null, lock = null;
  const live = r => !!r && r.state !== 'ended';
  const lockedFor = key => lock && lock.key !== key && (live(cur) || Date.now() < lock.until) ? lock : null;
  const rid = () => new Date().toISOString().replace(/\D/g, '').slice(2, 14) + '-' + crypto.randomBytes(3).toString('hex');
  const pidOf = r => +text(path.join(r.dir, 'pid')) || 0;
  // A PROGRAM THAT IS STILL LOADING DIES OF SIGUSR2 (20 Dec 2026, on the Ultra: Settings ended by itself in 9 of 10 starts): its pid file is there about a second before it listens for that signal, and
  // unheard it ends a program without a word. The kernel knows which signals a program hears (SigCgt in its status; SIGUSR2 is bit 11)
  const hears = r => { const m = /^SigCgt:\s*([0-9a-f]+)/m.exec(text('/proc/' + pidOf(r) + '/status') || ''); return !!m && ((BigInt('0x' + m[1]) >> 11n) & 1n) === 1n; };
  const sig = (r, s) => { const p = pidOf(r); if (p) try { process.kill(p, s); return true; } catch {} return false; };
  const fileSize = f => { try { return statSync(f).size; } catch { return 0; } };
  const slice = (f, from) => { try { const n = fileSize(f) - from; if (n <= 0) return ''; const b = Buffer.alloc(Math.min(n, 8e6)), fd = openSync(f, 'r'); readSync(fd, b, 0, b.length, from); closeSync(fd); return b.toString(); } catch { return ''; } };
  const unlinkTree = d => { let l = []; try { l = readdirSync(d, {withFileTypes: true}); } catch { return; } for (const e of l) { const p = path.join(d, e.name); if (e.isDirectory()) unlinkTree(p); else try { unlinkSync(p); } catch {} } try { rmdirSync(d); } catch {} };
  const prune = () => { const l = readdirSync(RUNS).sort(); for (const d of l.slice(0, Math.max(0, l.length - KEEP))) if (!live(runs.get(d))) { unlinkTree(path.join(RUNS, d)); runs.delete(d); } };

  // a run's frame summary (summary.json, A/B and feel): percentiles of the per-frame record (the runtime's ultra_devkit.mjs)
  const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))].toFixed(2); };
  function summarise(dir) { const out = {frames: 0}; let lines = []; try { lines = readFileSync(path.join(dir, 'frames.ndjson'), 'utf8').split('\n'); } catch { return out; }
    const col = {js: [], draw: [], present: [], dt: []}; let budget = 0, hitches = 0, gc = 0, sh = 0, tex = 0;
    for (const l of lines) { if (!l) continue; let f; try { f = JSON.parse(l); } catch { continue; } if (f.sys || f.f == null) continue; out.frames++;
      for (const k of Object.keys(col)) if (Number.isFinite(f[k])) col[k].push(f[k]); if (f.budget) budget = f.budget; if (f.dt > (f.budget || 16.7) * 1.5) hitches++;
      if (f.c) { gc += f.c.gc || 0; sh += f.c.sh || 0; tex += f.c.tex || 0; } }
    for (const [k, a] of Object.entries(col)) out[k] = {p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: a.length ? +Math.max(...a).toFixed(2) : null};
    Object.assign(out, {budget_ms: budget || null, hitches, gc_ms: +gc.toFixed(1), shader_builds: sh, texture_uploads: tex}); return out; }

  const view = r => r && {run: r.rid, id: r.id, state: r.state, why: r.why || null, code: r.code ?? null, started: r.started, ended: r.ended || null,
    faults: r.faults, cpu_max_khz: r.cpuMax || null, net: rj(path.join(r.dir, 'net.json')), report: rj(path.join(r.dir, 'report.json')), summary: rj(path.join(r.dir, 'summary.json')),
    files: (() => { try { return readdirSync(r.dir).filter(n => !/^(state|pid|params-in\.json|mixer\.state|settings\.json|replay\.json)$/.test(n)); } catch { return []; } })()};

  async function launch(key, j) {
    const id = String(j.id || ''); if (!(GAME.test(id) || BENCH.test(id)) || !existsSync(path.join(SITE, id, 'ultra-game.json'))) return [404, {error: 'no game', id}];
    const s = sys(); if (s.battery != null && !s.charging && s.battery < GUARD.start_battery) return [423, {error: 'guard', why: 'battery ' + s.battery + ' %: a run starts at ' + GUARD.start_battery + ' % or on the charger'}];
    if (s.temp_c == null) return [423, {error: 'guard', why: 'no temperature can be read: no run starts'}];
    const endC = endAt(), under = endC ? endC - WARM : HOT;
    if (s.temp_c >= under) return [423, {error: 'guard', why: 'hot ' + s.temp_c + ' C: a run starts under ' + under + ' C'}];
    let replay = null; if (j.replay) { replay = typeof j.replay === 'object' ? j.replay : (REC.test(String(j.replay)) ? rj(path.join(RECS, j.replay + '.json')) : null); if (!replay || !Array.isArray(replay.events)) return [404, {error: 'no recording'}]; }
    if (j.record && !REC.test(String(j.record))) return [400, {error: 'bad recording name'}];
    const test = j.runtime == null ? '' : TD.ready(String(j.runtime)); if (j.runtime != null && !test) return [404, {error: 'no such test runtime'}]; if (test && id.startsWith('_')) return [400, {error: 'a test runtime starts a game, never the menu'}];
    if (live(cur)) await finish(cur, 'replaced by a new launch', true);
    const r = {rid: rid(), id, key, opts: j, state: 'starting', started: Date.now(), faults: [], seen: false, endC, blind: 0, logFrom: fileSize(MENULOG), cpuMax: 0};
    r.dir = path.join(RUNS, r.rid); mkdirSync(r.dir, {recursive: true});
    const fps = Math.min(10, Math.max(1, +(j.screen?.fps ?? 10))), px = Math.min(360, Math.max(80, +(j.screen?.px ?? 320)));
    const q = [j.query || '', j.uqa ? 'qa&uqa=1' + (typeof j.uqa === 'string' ? '&bot=' + encodeURIComponent(j.uqa) : '') : ''].filter(Boolean).join('&');
    const args = ['--devrun=' + r.dir, '--report=' + path.join(r.dir, 'report.json')];
    if (j.screen !== false) args.push('--live=' + path.join(LIVE, 'screen') + '@' + fps + '@' + px);
    if (j.clip) args.push('--record=' + path.join(r.dir, 'clip') + '@10@360');
    args.push('--watch=' + (j.watch === 'fatal' ? 'fatal' : 'on'));
    for (const k of ['keys', 'prekeys']) if (j[k]) args.push('--' + k + '=' + String(j[k]).slice(0, 4000));
    if (+j.seconds > 0 && id === '_home') j = {...j, cap: +j.seconds};   // (the menu ending by itself hands the screen back: the link ends a menu bench instead)
    else if (+j.seconds > 0) args.push('--seconds=' + Math.min(3600, +j.seconds));
    r.opts = j;
    if (q) args.push('--query=' + q); if (j.prof) args.push('--prof');
    const seed = j.seed ?? replay?.seed; if (seed != null) args.push('--seed=' + (Number(seed) >>> 0));
    // step mode is the counter lane's --step=N (N frames on its own clock, then the end): a replay runs its recorded frames and 2 s more
    const stepN = replay ? (+replay.frames || replay.events.reduce((m, e) => Math.max(m, e[0]), 0)) + 120 : +j.step > 0 ? Math.min(216000, +j.step) : 0;
    if (stepN) args.push('--step=' + stepN); args.push('--counters');
    if (j.record) args.push('--inrec=' + path.join(r.dir, 'input.json'));
    if (replay) { wj(path.join(r.dir, 'replay.json'), replay); args.push('--replay=' + path.join(r.dir, 'replay.json')); }
    if (j.net === 'host') args.push('--devnet=host'); else if (j.net === 'join' && /^[A-Za-z0-9-]{1,16}$/.test(String(j.code || ''))) args.push('--devnet=join:' + j.code);
    if (j.params && typeof j.params === 'object') wj(path.join(r.dir, 'params-in.json'), {seq: 1, set: j.params});
    const env = {}; if (j.fresh) { mkdirSync(path.join(r.dir, 'state'), {recursive: true}); writeFileSync(path.join(r.dir, 'settings.json'), '{}');
      args.push('--state=' + path.join(r.dir, 'state')); env.ULTRA_SETTINGS = path.join(r.dir, 'settings.json'); env.ULTRA_STATE_ROOT = path.join(r.dir, 'state'); }
    // tune (max-out pass): one run's process settings for an A/B on the console, each checked here and again in the launcher. semi: the
    // young generation in MB (0 = node's own size), heap_grow: --heap-growing-percent, trace_gc, cores: a taskset list such as "1-3",
    // double_buffer: SDL's KMSDRM double buffer. Never a clock.
    { const T = j.tune && typeof j.tune === 'object' ? j.tune : {};
      if (T.semi != null && +T.semi >= 0 && +T.semi <= 64) env.R36_SEMI_MB = String(Math.round(+T.semi));
      if (+T.heap_grow > 0 && +T.heap_grow <= 400) env.R36_HEAP_GROW = String(Math.round(+T.heap_grow));
      if (T.trace_gc === true) env.R36_TRACE_GC = '1';
      if (/^[0-3]([-,][0-3])*$/.test(String(T.cores ?? ''))) env.R36_CORES = String(T.cores);
      if (typeof T.double_buffer === 'boolean') env.SDL_VIDEO_DOUBLE_BUFFER = T.double_buffer ? '1' : '0';
      // (20 Dec 2026, 0.3.10) the three memory parts of a game, each off or on for one run: late (a picture stays its small file until it is sent), let_go (copies that have been sent go back), malloc (the C
      // library gives memory back). A run says which it had: "pieces" in its log.txt
      for (const [k, e] of [['late', 'ULTRA_PICTURES_LATE'], ['let_go', 'ULTRA_LETGO'], ['malloc', 'R36_MALLOC'], ['malloc_64k', 'R36_MALLOC_64K']]) if (typeof T[k] === 'boolean') env[e] = T[k] ? '1' : '0'; }
    if (test && !j.fresh && j.saves !== 'player') { mkdirSync(path.join(r.dir, 'state'), {recursive: true}); args.push('--state=' + path.join(r.dir, 'state')); }   // (its own saves: a runtime being tried never touches the player's)
    r.mute = j.mute ?? !!(j.keys || replay || +j.seconds > 0); if (r.mute) await speakerOff(r.dir);
    wj(path.join(LIVE, 'launch.json'), {id, rid: r.rid, args, env, nonet: !!j.nonet, ...(test ? {runtime: test} : {}), at: Date.now()});
    try { unlinkSync(SHOT); } catch {}
    runs.set(r.rid, r); cur = r; lock = {key, name: nameOf(key), until: Date.now() + 60e3};
    wj(path.join(r.dir, 'run.json'), {run: r.rid, id, opts: {...j, replay: replay ? (typeof j.replay === 'string' ? j.replay : 'inline') : undefined}, args, at: r.started, device_id: DEVICE_ID});
    const ok = await ask('/start?game=' + encodeURIComponent(id) + '&dev=' + r.rid);
    if (!ok) { await finish(r, 'the launcher did not answer', false); return [503, {error: 'launcher', run: r.rid}]; }
    if (ok.ok === false) { await finish(r, 'not started: ' + ok.why, false); return [403, {error: ok.why === 'kid' ? 'a child is playing' : 'not started', run: r.rid}]; }
    log('devkit: run', r.rid, id, 'for', JSON.stringify(nameOf(key))); prune(); return [202, {ok: true, run: r.rid, id}];
  }

  async function finish(r, why, stop) {
    if (!live(r) || r.state === 'ending') return; r.state = 'ending';
    if (stop && r.id === '_home') { sig(r, 'SIGCONT'); await ask('/start?game=_home'); r.code = 0; }   // (the menu bench: the menu starts again as the player's own)
    else if (stop) { sig(r, 'SIGCONT'); await ask('/stop'); for (let i = 0; i < 40 && (await ask('/running'))?.now === r.id; i++) await sleep(100);
      if (r.must && sig(r, 0)) { sig(r, 'SIGKILL'); log('devkit: the launcher did not end', r.rid + ': ended here'); } }   // (heat: it must end, whether the launcher answers or not)
    const fin = await ask('/running');
    r.code = r.code ?? (fin && fin.now !== r.id && (fin.left || fin).game === r.id ? (fin.left || fin).code : null);
    r.why = r.why || why || null; r.ended = Date.now(); r.state = 'ended';
    if (r.mute) await speakerBack();
    const lg = slice(MENULOG, r.logFrom); writeFileSync(path.join(r.dir, 'log.txt'), lg);
    const uqa = lg.split('\n').filter(l => l.includes('[uqa] ')).map(l => l.slice(l.indexOf('[uqa] ') + 6)); if (uqa.length) writeFileSync(path.join(r.dir, 'uqa.ndjson'), uqa.join('\n') + '\n');
    for (const m of lg.matchAll(/FAULT (screen-[a-z]+) at ([\d.]+)s/g)) if (!r.faults.some(f => f.kind === m[1])) r.faults.push({kind: m[1], at: +m[2]});
    try { copyFileSync(SHOT, path.join(r.dir, 'after.jpg')); } catch {}
    try { wj(path.join(r.dir, 'summary.json'), summarise(r.dir)); } catch {}
    if ((r.code && r.code !== 0) || r.faults.length) wj(path.join(r.dir, 'crash.json'), {run: r.rid, id: r.id, code: r.code, faults: r.faults, why: r.why, at: r.ended, log: lg.split('\n').slice(-80)});
    if (r.opts.record && existsSync(path.join(r.dir, 'input.json'))) try { copyFileSync(path.join(r.dir, 'input.json'), path.join(RECS, r.opts.record + '.json')); } catch {}
    wj(path.join(r.dir, 'end.json'), view(r)); if (lock && lock.key === r.key) lock.until = Date.now() + 60e3;
    log('devkit: run', r.rid, 'ended', r.code, r.why || ''); r.done?.();
  }

  // the watch over the live run: started, ended, the guards, the lowest processor ceiling, the first picture
  let watching = false;
  setInterval(async () => { if (!devOn() && pad) { try { pad.stdin.end(); } catch {} pad = null; }
    const r = cur; if (watching || !live(r) || r.state === 'ending') return; watching = true;
    try { const s = sys(), now = Date.now(); r.blind = s.temp_c == null ? r.blind + 1 : 0;   // (heat first: it waits for no answer from the launcher)
      if (r.blind >= BLIND || (r.endC && s.temp_c >= r.endC)) { r.must = true; sig(r, 'SIGSTOP');   /* (its work stops this moment; finish lets it close and keep its save) */
        r.why = r.blind ? 'no temperature can be read: ended' : 'hot ' + s.temp_c + ' C: ended at ' + r.endC + ' C'; log('devkit:', r.why); return await finish(r, r.why, true); }
      const st = await ask('/running', 2000); if (!live(r) || r.state === 'ending') return;
      if (st && st.now === r.id) { if (r.state === 'starting') r.state = 'running'; r.seen = true; }
      else if (st && (r.seen || now - r.started > 45e3)) return await finish(r, r.seen ? null : 'did not start', false);
      const c = +text(CPUMAXF); if (c && r.seen && (!r.cpuMax || c < r.cpuMax)) r.cpuMax = c;
      if (!r.before && existsSync(SHOT)) try { copyFileSync(SHOT, path.join(r.dir, 'before.jpg')); r.before = true; } catch {}
      if (s.battery != null && !s.charging && s.battery < GUARD.stop_battery) { r.why = 'battery ' + s.battery + ' %: runs stop under ' + GUARD.stop_battery + ' %'; return await finish(r, r.why, true); }
      if (r.state === 'running' && s.temp_c != null && s.temp_c >= HOT) { if (sig(r, 'SIGSTOP')) { r.state = 'paused'; r.why = 'hot ' + s.temp_c + ' C: paused until ' + COOL + ' C'; log('devkit:', r.why); } }
      else if (r.state === 'paused' && s.temp_c != null && s.temp_c <= COOL) { sig(r, 'SIGCONT'); r.state = 'running'; r.why = null; log('devkit: cool again, going on'); }
      if (+r.opts.cap > 0 && now - r.started > r.opts.cap * 1000) await finish(r, 'cap ' + r.opts.cap + ' s', true);
    } finally { watching = false; } }, TICK).unref();

  // ---- hot reload: hashes of a game's files, cached by size and time ----
  const hcache = new Map();
  const hashOf = f => { const st = statSync(f), k = st.size + ' ' + st.mtimeMs, h = hcache.get(f); if (h && h.k === k) return h.sha; const s = sha(readFileSync(f)); hcache.set(f, {k, sha: s}); return s; };
  const listFiles = (root, rel = '', out = []) => { let l = []; try { l = readdirSync(path.join(root, rel), {withFileTypes: true}); } catch { return out; }
    for (const e of l) { if (e.name.startsWith('.') || (!rel && /^(state|factory|node_modules)$/.test(e.name))) continue; const p = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) listFiles(root, p, out); else if (e.isFile()) out.push(p); if (out.length > 20000) break; } return out; };
  // (24 Dec 2026) a game's file may be of any kind: a list of known endings left a game's .pak maps out and said ok, and the game waited for them for ever
  const relOk = rel => typeof rel === 'string' && rel.length < 240 && !/[\0-\x1f\\]|\.dev-new$/.test(rel) && rel.split('/').every(s => s && s !== '.' && s !== '..' && !s.startsWith('.'));

  // ---- streams ----
  const streams = {screen: 0, frames: 0, logs: 0};
  const streamHead = (res, type) => res.writeHead(200, {'Content-Type': type, 'Cache-Control': 'no-store'});

  async function handle(req, res, u) {
    const P = u.pathname, M = req.method, key = String(req.headers['x-r36-key'] || '');
    if (!devOn()) { req.resume(); return send(res, 404, {error: 'not found'}); }
    const cls = P === '/v1/dev/input' ? 'input' : P.startsWith('/v1/dev/files/') ? 'files' : /^\/v1\/dev\/(screen|frames|logs\/stream)$/.test(P) ? 'stream' : M === 'GET' ? 'read' : 'control';
    if (limited(key, cls)) { req.resume(); return send(res, 429, {error: 'wait'}); }
    const held = lockedFor(key), busy = () => send(res, 409, {error: 'busy', holder: held.name});
    if (P === '/v1/dev/runtime' || P.startsWith('/v1/dev/runtime/')) { if (!TD.on()) { req.resume(); return send(res, 404, {error: 'not found'}); } if (M === 'PUT') { if (held) { req.resume(); return busy(); } return TD.put(req, res, P.slice('/v1/dev/runtime/'.length)); }
      if (M === 'POST' && P === '/v1/dev/runtime') { const j = await signedJson(req, res, 8192); return j && TD.post(j, res); } if (M === 'GET') { req.resume(); const why = check(req, sha(Buffer.alloc(0))); return why ? send(res, 401, {error: why}) : TD.get(res); } }
    // the measuring kernel (test cards that carry one, r36-kernel): GET says which runs, POST {next: "bench"|"normal"} is for the next start only
    if (P === '/v1/dev/kernel') { const K = E.R36_KERNEL_TOOL || '/usr/local/sbin/r36-kernel'; if (!TD.on() || !existsSync(K)) { req.resume(); return send(res, 404, {error: 'not found'}); }
      const run = a => new Promise(ok => execFile(K, [a], {timeout: 15e3}, (e, out) => ok({ok: !e, said: String(out || (e && e.message) || '').trim()})));
      if (M === 'GET') { req.resume(); const why = check(req, sha(Buffer.alloc(0))); if (why) return send(res, 401, {error: why}); return send(res, 200, await run('status')); }
      if (M === 'POST') { if (held) { req.resume(); return busy(); } const j = await signedJson(req, res, 1024); if (!j) return; if (!['bench', 'normal'].includes(j.next)) return send(res, 400, {error: 'next is bench or normal'}); const r = await run(j.next); log('kernel for the next start:', j.next, r.said); return send(res, r.ok ? 200 : 409, r); } }
    // the fast settings (test cards that carry them, r36-trial): GET says what runs and what starts next, POST {next: "best"|"mem"|"gpu"|"normal"|"plain"}: best and plain hold, the others are for the next start only
    if (P === '/v1/dev/trial') { const K = E.R36_TRIAL_TOOL || '/usr/local/sbin/r36-trial'; if (!TD.on() || !existsSync(K)) { req.resume(); return send(res, 404, {error: 'not found'}); }
      const run = a => new Promise(ok => execFile(K, [a], {timeout: 15e3}, (e, out) => ok({ok: !e, said: String(out || (e && e.message) || '').trim()})));
      if (M === 'GET') { req.resume(); const why = check(req, sha(Buffer.alloc(0))); if (why) return send(res, 401, {error: why}); return send(res, 200, await run('status')); }
      if (M === 'POST') { if (held) { req.resume(); return busy(); } const j = await signedJson(req, res, 1024); if (!j) return; if (!['best', 'mem', 'gpu', 'normal', 'plain'].includes(j.next)) return send(res, 400, {error: 'next is best, mem, gpu, normal or plain'}); const r = await run(j.next); log('hardware trial for the next start:', j.next, r.said); return send(res, r.ok ? 200 : 409, r); } }
    // signed uploads: the body streams to a file beside the live one while it is hashed, then one rename
    if (M === 'PUT' && P.startsWith('/v1/dev/files/')) {
      if (held) { req.resume(); return busy(); }
      let rest; try { rest = decodeURIComponent(P.slice('/v1/dev/files/'.length)); } catch { rest = ''; }
      const id = rest.split('/')[0], rel = rest.slice(id.length + 1);
      if (!GAME.test(id) || !relOk(rel)) { req.resume(); return send(res, 400, {error: 'bad path'}); }
      const len = +req.headers['content-length']; if (!Number.isFinite(len) || len < 0) { req.resume(); return send(res, 411, {error: 'length required'}); }
      if (len > 200e6) { req.resume(); return send(res, 413, {error: 'too big'}); }
      const dest = path.join(SITE, id, rel); if (!path.resolve(dest).startsWith(path.resolve(SITE, id) + path.sep)) { req.resume(); return send(res, 400, {error: 'bad path'}); }
      mkdirSync(path.dirname(dest), {recursive: true}); const tmp = dest + '.dev-new', h = crypto.createHash('sha256'), w = createWriteStream(tmp, {mode: 0o644}); let got = 0;
      req.on('data', c => { got += c.length; h.update(c); if (got > len) req.destroy(); }); req.pipe(w); await new Promise(r => { w.on('close', r); w.on('error', () => req.resume()); req.on('error', () => { w.destroy(); r(); }); });
      const sum = h.digest('hex'), why = got !== len ? 'bad request' : check(req, sum);
      if (why) { try { unlinkSync(tmp); } catch {} return send(res, why === 'bad request' ? 400 : 401, {error: why}); }
      renameSync(tmp, dest); return send(res, 200, {ok: true, id, path: rel, sha256: sum, bytes: got});
    }
    if (M === 'PUT' && P.startsWith('/v1/dev/recordings/')) {
      let name = ''; try { name = decodeURIComponent(P.slice('/v1/dev/recordings/'.length)); } catch {} if (!REC.test(name)) { req.resume(); return send(res, 400, {error: 'bad name'}); }
      const j = await signedJson(req, res, 8e6); if (!j) return; if (!Array.isArray(j.events)) return send(res, 400, {error: 'events missing'});
      wj(path.join(RECS, name + '.json'), j); return send(res, 200, {ok: true, name, events: j.events.length});
    }
    if (M === 'POST') {
      const j = await signedJson(req, res, P === '/v1/dev/sync' ? 2e6 : 65536); if (!j) return;
      if (P === '/v1/launch') { if (held) return busy(); const [c, b] = await launch(key, j); return send(res, c, b); }
      if (P === '/v1/stop') { if (held) return busy(); const r = cur;
        if (live(r)) { await finish(r, 'stopped by ' + nameOf(key), true); return send(res, 200, {ok: true, stopped: r.id, run: r.rid}); }
        const st = await ask('/running'); if (st && st.now && st.now !== '_home') { await ask('/stop'); return send(res, 200, {ok: true, stopped: st.now, run: null}); }
        return send(res, 200, {ok: true, stopped: null, run: null}); }
      if (P === '/v1/dev/input') { if (held) return busy(); const ev = Array.isArray(j.events) ? j.events.slice(0, 64) : []; const sw = swapAB(); let n = 0, p = null;
        for (const e of ev) { let line = null; if (!e || typeof e !== 'object') continue;
          if (e.b && BUTTONS[e.b] != null) { let c = BUTTONS[e.b]; if (sw && (c === 0x130 || c === 0x131)) c ^= 1; line = {k: c, v: e.v ? 1 : 0}; }
          else if (e.x && AXES[e.x] != null) line = {a: AXES[e.x], v: Math.max(-1, Math.min(1, +e.v || 0))};
          else if (Number.isInteger(e.k) && e.k >= 0x100 && e.k < 0x300) line = {k: e.k, v: e.v ? 1 : 0};
          else if (Number.isInteger(e.a) && e.a >= 0 && e.a < 0x40) line = {a: e.a, v: Math.max(-1, Math.min(1, +e.v || 0))};
          if (line) { p = p || padUp(); p.stdin.write(JSON.stringify(line) + '\n'); n++; } }
        return send(res, 200, {ok: true, n}); }
      if (P === '/v1/dev/sync') { const id = String(j.id || ''); if (!GAME.test(id) || !j.files || typeof j.files !== 'object') return send(res, 400, {error: 'id and files'});
        const root = path.join(SITE, id), want = Object.entries(j.files).filter(([rel]) => relOk(rel)), need = [];
        for (const [rel, s] of want) { let h = null; try { h = hashOf(path.join(root, rel)); } catch {} if (h !== s) need.push(rel); }
        const have = new Set(want.map(([r]) => r)), extra = listFiles(root).filter(r => !have.has(r) && !r.endsWith('.dev-new')), refused = Object.keys(j.files).filter(r => !relOk(r)).slice(0, 200);
        return send(res, 200, {id, need, extra, same: want.length - need.length, refused}); }
      if (P === '/v1/dev/reload') { if (held) return busy(); const id = String(j.id || ''); if (!GAME.test(id)) return send(res, 400, {error: 'bad id'}); let removed = 0;
        for (const rel of (Array.isArray(j.remove) ? j.remove : []).slice(0, 5000)) if (relOk(rel)) try { unlinkSync(path.join(SITE, id, rel)); removed++; } catch {}
        if (j.restart === false) return send(res, 200, {ok: true, removed, restarted: false, run: null});
        if (live(cur) && cur.id === id) { const t0 = Date.now(), [c, b] = await launch(key, cur.opts); return send(res, c === 202 ? 200 : c, {...b, removed, restarted: c === 202, ms: Date.now() - t0}); }
        const st = await ask('/running'); if (st && st.now === id) { await ask('/start?game=' + encodeURIComponent(id)); return send(res, 200, {ok: true, removed, restarted: true, run: null}); }
        return send(res, 200, {ok: true, removed, restarted: false, run: null}); }
      if (P === '/v1/dev/params') { if (held) return busy(); const r = cur; if (!live(r)) return send(res, 409, {error: 'no run'});
        const seq = Date.now(), f = path.join(r.dir, 'params-out.json'); wj(path.join(r.dir, 'params-in.json'), {seq, set: j.set && typeof j.set === 'object' ? j.set : {}});
        for (let i = 0; i < 30; i++) { const o = rj(f); if (o && o.seq === seq) return send(res, 200, {ok: true, run: r.rid, applied: o.applied || [], unknown: o.unknown || [], values: o.values || {}}); await sleep(100); }
        return send(res, 504, {error: 'the game did not answer', run: r.rid}); }
      if (P === '/v1/dev/ab') { if (held) return busy(); const ids = Array.isArray(j.ids) ? j.ids.map(String) : [], rounds = Math.min(4, Math.max(1, +j.rounds || 2));
        if (ids.length !== 2 || !ids.every(i => GAME.test(i)) || !j.recording) return send(res, 400, {error: 'ids [a, b] and recording'});
        const ab = {ab: rid(), order: Array.from({length: rounds * 2}, (_, i) => ids[i % 2]), runs: [], state: 'running'}; abs.set(ab.ab, ab);
        (async () => { for (const id of ab.order) { const [c, b] = await launch(key, {id, replay: j.recording, clip: !!j.clip, watch: 'fatal', mute: true, cap: +j.cap || 300});
            if (c !== 202) { ab.state = 'failed'; ab.why = b.error + (b.why ? ': ' + b.why : ''); return; } const r = runs.get(b.run); ab.runs.push(b.run);
            await new Promise(ok => { r.done = ok; if (!live(r)) ok(); }); } ab.state = 'done'; })().catch(e => { ab.state = 'failed'; ab.why = e.message; });
        return send(res, 202, {ok: true, ab: ab.ab, order: ab.order}); }
      if (P === '/v1/dev/feel') { const r = j.run ? runs.get(String(j.run)) : cur; if (!r) return send(res, 404, {error: 'no run'});
        const g = rj(path.join(SITE, r.id, 'ultra-game.json'), {}), dev = rj(path.join(ETC, 'device.json'), {}), b = rj(path.join(ETC, 'build.json'), {});
        const doc = {kind: 'r36-feel-v1', game: r.id, version: g.version || '', os: text(path.join(ETC, 'version')), build: b.build || '', model: dev.name || '', device_id: DEVICE_ID,
          run: r.rid, summary: rj(path.join(r.dir, 'summary.json')) || summarise(r.dir), ratings: j.ratings && typeof j.ratings === 'object' ? j.ratings : {}, notes: String(j.notes || '').slice(0, 2000), by: nameOf(key), at: new Date().toISOString()};
        const s = crypto.sign(null, Buffer.from(JSON.stringify(doc)), KEY).toString('base64url'); wj(path.join(r.dir, 'feel.json'), {doc, sig: s});
        return send(res, 200, {doc, sig: s, device_pub: PUB, signed: 'ed25519 over JSON.stringify(doc)'}); }
      return send(res, 404, {error: 'not found'});
    }
    if (M !== 'GET') { req.resume(); return send(res, 404, {error: 'not found'}); }
    req.resume(); const why = check(req, sha(Buffer.alloc(0))); if (why) return send(res, 401, {error: why});
    if (P === '/v1/dev/status') { const s = sys(); return send(res, 200, {proto: 'devkit-1', dev: true, device_id: DEVICE_ID, transport: transport(req), run: view(cur),
      lock: lockedFor(key) ? {holder: lock.name} : null, guard: {...s, paused: cur?.state === 'paused', why: live(cur) ? cur.why || null : null, rules: {...GUARD, hot_c: HOT, cool_c: COOL, end_c: endAt()}}, limits: LIMITS}); }
    if (P === '/v1/dev/runs') return send(res, 200, {runs: readdirSync(RUNS).sort().reverse().slice(0, KEEP).map(d => runs.get(d) ? view(runs.get(d)) : rj(path.join(RUNS, d, 'end.json')) || {run: d})});
    let m = /^\/v1\/dev\/runs\/([\w-]+)(?:\/(.+))?$/.exec(P);
    if (m) { const r = runs.get(m[1]), dir = path.join(RUNS, m[1]); if (!existsSync(dir)) return send(res, 404, {error: 'no run'});
      if (!m[2]) return send(res, 200, r ? view(r) : rj(path.join(dir, 'end.json')) || {run: m[1]});
      const rel = m[2]; if (!/^[\w.-]+(\/[\w.-]+)?$/.test(rel) || rel.split('/').some(s => s.startsWith('.')) || /^(state|mixer\.state|pid)(\/|$)/.test(rel)) return send(res, 400, {error: 'bad file'});
      const f = path.join(dir, rel); let st = null; try { st = statSync(f); } catch {}
      if (st && st.isDirectory()) return send(res, 200, {files: readdirSync(f).sort()});
      if (!st) return send(res, 404, {error: 'no file'});
      const b = readFileSync(f); res.writeHead(200, {'Content-Type': /\.jpg$/.test(f) ? 'image/jpeg' : /\.png$/.test(f) ? 'image/png' : /\.json$/.test(f) ? 'application/json' : 'text/plain; charset=utf-8', 'Content-Length': b.length}); return res.end(b); }
    if (P === '/v1/dev/recordings') return send(res, 200, {recordings: readdirSync(RECS).filter(n => n.endsWith('.json')).map(n => { const j = rj(path.join(RECS, n), {}); return {name: n.slice(0, -5), game: j.game, seed: j.seed, frames: j.frames, events: (j.events || []).length, at: j.at}; })});
    m = /^\/v1\/dev\/recordings\/([A-Za-z0-9][A-Za-z0-9_.-]{0,60})$/.exec(P); if (m) { const j = rj(path.join(RECS, m[1] + '.json')); return j ? send(res, 200, j) : send(res, 404, {error: 'no recording'}); }
    m = /^\/v1\/dev\/ab\/([\w-]+)$/.exec(P);
    if (m) { const ab = abs.get(m[1]); if (!ab) return send(res, 404, {error: 'no ab'}); const rs = ab.runs.map(x => view(runs.get(x)) || {run: x});
      const pick = (id, k) => { const a = rs.filter(r => r.id === id && r.summary).map(r => r.summary[k]?.p95).filter(Number.isFinite); return a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null; };
      const compare = {}; for (const k of ['js', 'draw', 'present', 'dt']) compare[k + '_p95'] = {a: pick(ab.order[0], k), b: pick(ab.order[1], k)};
      return send(res, 200, {ab: ab.ab, state: ab.state, why: ab.why || null, order: ab.order, runs: rs, compare}); }
    if (P === '/v1/dev/params') { const r = cur; if (!live(r)) return send(res, 409, {error: 'no run'}); return send(res, 200, rj(path.join(r.dir, 'params-out.json')) || {values: {}}); }
    if (P === '/v1/dev/crashes') { const list = readdirSync(RUNS).sort().reverse().map(d => rj(path.join(RUNS, d, 'crash.json'))).filter(Boolean).map(({log: _, ...c}) => c);
      const prev = await new Promise(r => execFile(JOURNALCTL, ['-b', '-1', '-u', 'r36-*', '-n', '200', '-o', 'short-iso', '--no-pager'], {maxBuffer: 4e6, timeout: 20e3}, (e, out) => r(String(out || ''))));
      return send(res, 200, {crashes: list, previous_boot: prev.slice(-200e3)}); }
    if (P === '/v1/dev/screenshot') {
      if (u.searchParams.get('full') === '1') { const r = cur; if (!live(r)) return send(res, 409, {error: 'no run'}); for (let i = 0; i < 80 && live(r) && !hears(r); i++) await sleep(100);
        if (!live(r) || !hears(r)) return send(res, 409, {error: live(r) ? 'still loading' : 'no run'}); const t0 = Date.now(); if (!sig(r, 'SIGUSR2')) return send(res, 409, {error: 'no run'});
        for (let i = 0; i < 40; i++) { try { if (statSync(LOOK).mtimeMs >= t0 - 50) { await sleep(150); const b = readFileSync(LOOK); res.writeHead(200, {'Content-Type': 'image/png', 'Content-Length': b.length}); return res.end(b); } } catch {} await sleep(100); }
        return send(res, 504, {error: 'no picture'}); }
      try { const b = readFileSync(SHOT); res.writeHead(200, {'Content-Type': 'image/jpeg', 'Content-Length': b.length}); return res.end(b); } catch { return send(res, 404, {error: 'no picture'}); } }
    if (P === '/v1/dev/screen') { if (streams.screen >= 2) return send(res, 429, {error: 'two screens already'}); streams.screen++;
      const every = 1000 / Math.min(10, Math.max(1, +(u.searchParams.get('fps') || 10))); let last = 0, open = true; const until = Date.now() + 600e3;
      streamHead(res, 'multipart/x-mixed-replace; boundary=r36frame'); res.on('close', () => { open = false; });
      try { while (open && Date.now() < until) { let st = null; try { st = statSync(SHOT); } catch {}
          if (st && st.mtimeMs !== last) { last = st.mtimeMs; let b = null; try { b = readFileSync(SHOT); } catch {}
            if (b) { res.write('--r36frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + b.length + '\r\n\r\n'); res.write(b); res.write('\r\n'); } }
          await sleep(every); } } finally { streams.screen--; } return res.end(); }
    if (P === '/v1/dev/frames') { if (streams.frames >= 3) return send(res, 429, {error: 'three streams already'});
      const r = runs.get(u.searchParams.get('run') || '') || cur; if (!r) return send(res, 404, {error: 'no run'}); streams.frames++;
      const f = path.join(r.dir, 'frames.ndjson'); let at = Math.max(0, +(u.searchParams.get('from') || 0)), open = true, lastSys = 0; streamHead(res, 'application/x-ndjson'); res.on('close', () => { open = false; });
      try { while (open) { const was = live(r), chunk = slice(f, at), cut = chunk.lastIndexOf('\n') + 1;
          if (cut) { res.write(chunk.slice(0, cut)); at += Buffer.byteLength(chunk.slice(0, cut)); }
          if (Date.now() - lastSys >= 1000) { lastSys = Date.now(); res.write(JSON.stringify({sys: 1, at: lastSys, state: r.state, ...sys()}) + '\n'); }
          if (!was && !cut) { res.write(JSON.stringify({end: true, run: r.rid, code: r.code ?? null, why: r.why || null}) + '\n'); break; }
          await sleep(200); } } finally { streams.frames--; } return res.end(); }
    if (P === '/v1/dev/logs/stream') { if (streams.logs >= 2) return send(res, 429, {error: 'two log streams already'});
      const unit = u.searchParams.get('unit') || 'r36-*'; if (!/^r36-[a-z0-9@.*_-]{1,60}$/.test(unit)) return send(res, 400, {error: 'bad unit'}); streams.logs++;
      streamHead(res, 'application/x-ndjson'); let open = true, at = fileSize(MENULOG), buf = '';
      const jr = spawn(JOURNALCTL, ['-f', '-n', '50', '-o', 'short-iso', '--no-pager', '-u', unit], {stdio: ['ignore', 'pipe', 'ignore']});
      const out = (src, line) => { if (open && line) res.write(JSON.stringify({at: Date.now(), src, line}) + '\n'); };
      jr.stdout.on('data', d => { buf += d; const l = buf.split('\n'); buf = l.pop(); for (const x of l) out('journal', x); }); jr.on('error', () => {});
      res.on('close', () => { open = false; try { jr.kill(); } catch {} });
      const until = Date.now() + 3600e3;
      try { while (open && Date.now() < until) { if (fileSize(MENULOG) < at) at = 0; const c = slice(MENULOG, at), cut = c.lastIndexOf('\n') + 1;
          if (cut) { for (const x of c.slice(0, cut).split('\n')) out('menu', x); at += Buffer.byteLength(c.slice(0, cut)); } await sleep(300); } }
      finally { try { jr.kill(); } catch {} streams.logs--; } return res.end(); }
    return send(res, 404, {error: 'not found'});
  }
  return {handle, devOn};
}
