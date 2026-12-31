// Checked-against: test-link.mjs (the link's own test: same start of the real link program, same signing; it covers protocol 1 and
// not the devkit routes, so this file adds them rather than growing that one past 500 lines), devkit-link.mjs, pack/launcher.mjs.
// Test of overlay/usr/local/lib/r36/devkit-link.mjs through link.mjs, THE DEVKIT ROUTES (0.3.8): the real link program on 127.0.0.1
// with a stand-in launcher (the menu's 127.0.0.1:8082 door: /start /stop /running) that plays the runtime's part (pid, frames.ndjson,
// live.jpg, input.json, params-out.json), stand-ins for the link pad (python) and amixer (30 Dec 2026: one that keeps a volume, as a card does), and made-up battery, heat and
// memory. Developer mode off (404 everywhere), signatures, rate limits, the lock, the guards, launch and stop, live screen and
// screenshot, input, hot reload, frames, logs, params, record and replay, A/B, feel sign-off, crashes.
//   node build/r36s-image/test-devkit-link.mjs
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, appendFileSync, unlinkSync} from 'node:fs';
import {spawn} from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const HERE = import.meta.dirname, ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'devkit-'));
const D = n => { const p = path.join(ROOT, n); mkdirSync(p, {recursive: true}); return p; };
const DIR = D('state'), RUN = D('run'), SITE = D('site'), ETC = D('etc'), BOOT = D('boot'), READY = path.join(ROOT, 'ready'), MENU = path.join(ROOT, 'log.txt');
const POWER = D('power/battery'), THERM = D('thermal/thermal_zone0'), DEVF = path.join(ROOT, 'developer.json'), CALLS = path.join(ROOT, 'calls.txt');
writeFileSync(path.join(POWER, 'capacity'), '80'); writeFileSync(path.join(POWER, 'status'), 'Discharging'); writeFileSync(path.join(THERM, 'temp'), '50000');
writeFileSync(path.join(ROOT, 'meminfo'), 'MemAvailable:   409600 kB\n'); writeFileSync(MENU, '');
const ULTRA = {name: 'R36 Ultra', sound: {card: 0, codec: 'rk817', controls: ['Playback Mux', 'Master Playback Volume']}};   // (the sound part as devices/r36-ultra/device.json has it)
writeFileSync(path.join(ETC, 'device.json'), JSON.stringify(ULTRA)); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.8'); writeFileSync(path.join(ETC, 'build.json'), JSON.stringify({build: '0.3.8-t'}));
for (const g of ['spin', 'spin-b']) { mkdirSync(path.join(SITE, g, 'js'), {recursive: true}); writeFileSync(path.join(SITE, g, 'ultra-game.json'), JSON.stringify({name: g, version: '1.0.0'}));
  writeFileSync(path.join(SITE, g, 'index.html'), '<canvas></canvas>'); writeFileSync(path.join(SITE, g, 'js', 'main.js'), 'old'); writeFileSync(path.join(SITE, g, 'js', 'gone.js'), 'x'); }
const stand = (n, body) => { const f = path.join(ROOT, n); writeFileSync(f, '#!/bin/sh\n' + body + '\n', {mode: 0o755}); return f; };
const PY = stand('python.sh', 'echo "[link-pad] up: stand-in"; cat >> ' + path.join(ROOT, 'pad.txt'));
// (30 Dec 2026) amixer with a volume of its own, as the rk817 of both consoles has: cget says it, cset sets it (one number for both sides). With the file "stuck" a cset changes nothing, as on the night a muted run started aloud
const VOL = path.join(ROOT, 'volume'), STUCK = path.join(ROOT, 'stuck'), vol = () => readFileSync(VOL, 'utf8').trim(); writeFileSync(VOL, '200,200\n');
const AMIXER = stand('amixer.sh', 'echo "amixer $*" >> ' + CALLS + '\ncase "$*" in\n  *"cget name=Master Playback Volume") printf "numid=5,iface=MIXER,name=\'Master Playback Volume\'\\n  ; type=INTEGER,access=rw---R--,values=2,min=0,max=255,step=0\\n  : values=%s\\n" "$(cat ' + VOL + ')";;\n'
  + '  *"cset name=Master Playback Volume "*) [ -e ' + STUCK + ' ] && exit 0; v=${*##* }; case $v in *,*) echo "$v" > ' + VOL + ';; *) echo "$v,$v" > ' + VOL + ';; esac;;\n  *) exit 1;;\nesac');
const sleep = ms => new Promise(r => setTimeout(r, ms)), rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

// ---- the stand-in launcher: the menu's door, playing the runtime's part for a devkit run ----
const L = {now: '_home', last: {game: '', code: 0}, starts: [], game: null};
const argOf = (args, k) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : null; };
function play(id, d) { const run = argOf(d.args, 'devrun'), live = argOf(d.args, 'live'); const g = spawn('sleep', ['60'], {stdio: 'ignore'});
  L.game = {id, g, run}; L.now = id; writeFileSync(path.join(run, 'pid'), String(g.pid));
  let fr = ''; for (let f = 1; f <= 30; f++) fr += JSON.stringify({f, t: f * 16.7, dt: f === 20 ? 60 : 16.7, js: 4 + (f % 5), draw: null, present: null, gpu: null, budget: 16.67, ...(f === 3 ? {c: {sh: 2, gc: 1.5}} : {}), ...(f === 7 ? {j: 3} : {})}) + '\n';
  writeFileSync(path.join(run, 'frames.ndjson'), fr);
  if (live) { mkdirSync(live.split('@')[0], {recursive: true}); writeFileSync(path.join(live.split('@')[0], 'live.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])); }
  if (argOf(d.args, 'inrec')) writeFileSync(argOf(d.args, 'inrec'), JSON.stringify({v: 1, game: id, seed: 7, step: true, frames: 30, events: [[2, 1, 0x131, 1], [5, 1, 0x131, 0]]}));
  appendFileSync(MENU, '[ultra-run] playing ' + id + '\n[uqa] {"f":1,"e":{}}\n');
  if (id === 'spin' && d.args.includes('--prof')) appendFileSync(MENU, '[ultra-run] FAULT screen-black at 3.0s /tmp/x.png\n');
  if (argOf(d.args, 'replay')) setTimeout(() => end(0), 400); }
function end(code, signal, memory) { if (!L.game) return; try { L.game.g.kill('SIGKILL'); } catch {} L.last = {game: L.game.id, code, ...(signal ? {signal} : {}), ...(memory ? {memory} : {})}; L.game = null; L.now = '_home'; }
const launcher = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), send = b => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(b)); };
  if (u.pathname === '/running') return send({running: true, game: L.now, code: L.last.code, now: L.now, ...(L.now === '_home' && L.last.game ? {left: L.last} : {})});
  if (u.pathname === '/stop') { if (L.deaf) return send({ok: true}); end(143); return send({ok: true}); }
  if (u.pathname === '/start') { const id = u.searchParams.get('game'), rid = u.searchParams.get('dev'), d = rj(path.join(RUN, 'dev', 'launch.json'));
    L.starts.push({id, rid, d}); if (L.game) end(0); if (rid && d && d.rid === rid) play(id, d); else { L.now = id; } return send({ok: true}); }
  send({}); });
await new Promise(r => launcher.listen(0, '127.0.0.1', r));

// a computer already paired (trusted.json, as the pair test leaves it), and a second one
const keyPair = () => { const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'); return {priv: privateKey, pub: publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url')}; };
const A = keyPair(), Bk = keyPair();
writeFileSync(path.join(DIR, 'trusted.json'), JSON.stringify([{pub: A.pub, name: 'Dev PC', at: 1}, {pub: Bk.pub, name: 'Other PC', at: 1}]));
// (live code runs on the consoles link.mjs LIVE names: this one gets a key, and its mark is named)
const LIVEKEY = crypto.generateKeyPairSync('ed25519'); writeFileSync(path.join(DIR, 'device.key'), LIVEKEY.privateKey.export({format: 'pem', type: 'pkcs8'}), {mode: 0o600});
const sumOf = t => crypto.createHash('sha256').update(t).digest('hex'), LIVEMARK = sumOf('r36-live-v1|' + sumOf(LIVEKEY.publicKey.export({format: 'der', type: 'spki'}).subarray(12)).slice(0, 16));
const env = {...process.env, R36_LINK_LIVE: LIVEMARK, R36_LINK_ADDR: '127.0.0.1', R36_LINK_PORT: '0', R36_LINK_DIR: DIR, R36_LINK_RUN: RUN, R36_DRIVE: D('drive'), R36_SITE: SITE, R36_BOOT: BOOT, R36_ETC: ETC,
  R36_USB_DRIVE_FLAG: path.join(RUN, 'given'), R36_LINK_READY: READY, R36_LINK_WIFI_FILE: path.join(ROOT, 'none'), R36_LINK_MDNS: '0', R36_NAME_FILE: path.join(ROOT, 'none'),
  R36_DEVMODE_FILE: DEVF, R36_LAUNCHER_URL: 'http://127.0.0.1:' + launcher.address().port, R36_MENU_LOG: MENU, R36_JOURNALCTL: '/bin/echo', R36_PYTHON: PY, R36_AMIXER: AMIXER,
  R36_SYS_POWER: path.join(ROOT, 'power'), R36_SYS_THERMAL: path.join(ROOT, 'thermal'), R36_MEMINFO: path.join(ROOT, 'meminfo'), R36_CPUMAX_FILE: path.join(ROOT, 'cpumax'), R36_DEV_TICK_MS: '100', R36_DEV_LIMITS: '{"control": 90}'};
writeFileSync(path.join(ROOT, 'cpumax'), '1512000');
let out = ''; const srv = spawn(process.execPath, [path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs')], {env, stdio: ['ignore', 'pipe', 'inherit']}); srv.stdout.on('data', d => out += d);
let failed = 0; const ok = m => console.log('ok  ', m);
try {
  for (let i = 0; i < 100 && !existsSync(READY); i++) await sleep(50);
  const B = 'http://127.0.0.1:' + readFileSync(READY, 'utf8'), sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const heads = (m, p, b, k = A) => { const t = Date.now(); return {'X-R36-Key': k.pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + sha(b)), k.priv).toString('base64url')}; };
  const call = (m, p, body = null, k = A, signal) => { const b = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    return fetch(B + p, {method: m, body: b.length ? b : undefined, headers: heads(m, p, b, k), signal}); };
  const J = async (m, p, body, k) => { const r = await call(m, p, body, k); return [r.status, await r.json().catch(() => null)]; };
  const until = async (f, ms = 4000) => { for (let t = Date.now(); Date.now() - t < ms; await sleep(50)) { const v = await f(); if (v) return v; } return null; };
  const runOf = async id => (await J('GET', '/v1/dev/runs/' + id))[1];

  // developer mode off (the default): every devkit route is 404, signed or not; the old routes still answer
  assert.equal((await call('GET', '/v1/dev/status')).status, 404); assert.equal((await call('POST', '/v1/launch', {id: 'spin'})).status, 404);
  assert.equal((await fetch(B + '/v1/dev/status')).status, 404); assert.equal((await call('GET', '/v1/info')).status, 200);
  ok('developer mode off: /v1/launch, /v1/stop and /v1/dev/* answer 404; the old routes still work');
  writeFileSync(DEVF, JSON.stringify({on: true}));
  assert.equal((await fetch(B + '/v1/dev/status')).status, 401, 'unsigned');
  const stranger = keyPair(); assert.equal((await J('GET', '/v1/dev/status', null, stranger))[0], 401, 'not paired');
  let [s, j] = await J('GET', '/v1/dev/status'); assert.equal(s, 200); assert.equal(j.proto, 'devkit-1'); assert.equal(j.guard.battery, 80); assert.equal(j.guard.temp_c, 50); assert.equal(j.guard.mem_free_mb, 400);
  assert.deepEqual([j.guard.rules.start_battery, j.guard.rules.stop_battery, j.guard.rules.hot_c, j.guard.rules.cool_c], [30, 20, 80, 70]);
  ok('developer mode on: unsigned and unpaired refused (401); status has the guards: battery 80 %, 50 C, 400 MB, rules 30/20 %, 80/70 C');

  // guards at the start: battery under 30 % off the charger, or hot
  writeFileSync(path.join(POWER, 'capacity'), '25'); [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); assert.equal(s, 423); assert.match(j.why, /battery 25/);
  writeFileSync(path.join(POWER, 'status'), 'Charging'); [s] = await J('POST', '/v1/launch', {id: 'nope'}); assert.equal(s, 404, 'no such game');
  writeFileSync(path.join(POWER, 'status'), 'Discharging'); writeFileSync(path.join(POWER, 'capacity'), '80');
  writeFileSync(path.join(THERM, 'temp'), '85000'); [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); assert.equal(s, 423); assert.match(j.why, /hot 85/); writeFileSync(path.join(THERM, 'temp'), '50000');
  ok('guards: no start at 25 % off the charger (423), none at 85 C (423); an unknown game is 404');

  // a measured run: the watch looks only when asked, no live screen; with a clip it is refused
  [s] = await J('POST', '/v1/launch', {id: 'spin', watch: false, clip: true}); assert.equal(s, 400);
  { const [s1, j1] = await J('POST', '/v1/launch', {id: 'spin', watch: false}); assert.equal(s1, 202); const a = L.starts.at(-1).d.args; assert.ok(a.includes('--watch=asked') && !a.some(x => x.startsWith('--live=')), a.join(' ')); assert.ok(await until(async () => (await runOf(j1.run)).state === 'running'), 'measured run'); }
  ok('launch with watch: false: nothing is read back from the chip by itself');

  await sleep(1010 - Date.now() % 1000);   // (a run's name begins with the second it was started in: the next one starts in a new second, so the newest stands first below)
  // launch: the run's options reach the launcher through the root-only file, never the query
  [s, j] = await J('POST', '/v1/launch', {id: 'spin', seed: 42, record: 'lap1', keys: 'PAD_A:0.2', prof: true, fresh: true, params: {'drift-car.grip': 1.2}, tune: {semi: 0, heap_grow: 200, trace_gc: true, cores: '1-3', double_buffer: true, late: false, let_go: true, malloc: false, malloc_64k: true, malloc_1m: true, opaque: false, clock: 1512000, gov: 'performance', MALLOC_MMAP_THRESHOLD_: 1, malloc_2m: true}});
  assert.equal(s, 202); const run1 = j.run; const st0 = L.starts.at(-1); assert.equal(st0.rid, run1); const args = st0.d.args;
  for (const a of ['--devrun=', '--live=', '--seed=42', '--inrec=', '--keys=PAD_A:0.2', '--prof', '--state=', '--watch=on', '--report=']) assert.ok(args.some(x => x.startsWith(a)), a);
  assert.ok(st0.d.env.ULTRA_SETTINGS && st0.d.env.ULTRA_STATE_ROOT, 'fresh state');
  { const e = st0.d.env, t = Object.fromEntries(Object.entries(e).filter(([k]) => /^(R36_|SDL_|MALLOC_|malloc|ULTRA_(PICTURES_LATE|LETGO|OPAQUE))/.test(k)));   /* (max-out pass) tune: only its known settings reach the run, nothing else from it */
    assert.deepEqual(t, {R36_SEMI_MB: '0', R36_HEAP_GROW: '200', R36_TRACE_GC: '1', R36_CORES: '1-3', SDL_VIDEO_DOUBLE_BUFFER: '1', ULTRA_PICTURES_LATE: '0', ULTRA_LETGO: '1', R36_MALLOC: '0', R36_MALLOC_64K: '1', R36_MALLOC_1M: '1', ULTRA_OPAQUE: '0'}, 'tune: ' + JSON.stringify(t)); }
  assert.ok(await until(async () => (await runOf(run1)).state === 'running'), 'running');
  assert.equal(vol(), '0,0', 'the speaker is off: the volume stands at 0'); assert.match(readFileSync(CALLS, 'utf8'), /amixer -c 0 cget name=Master Playback Volume\namixer -c 0 -q cset name=Master Playback Volume 0\namixer -c 0 cget name=Master Playback Volume\n/, 'read, set to 0 by its name, read back');
  assert.equal((await runOf(run1)).muted, 'mixer'); assert.ok(!args.includes('--nosound'), 'a console with a volume control plays its sound into a silent speaker');
  ok('launch: 202 {run}; seed, input recording, keys, prof, fresh state, live screen and watch passed as the run\'s own options; speaker off: the card\'s own volume control at 0, read back');

  // the lock: another computer is busy-ed while this run lives
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}, Bk); assert.equal(s, 409); assert.equal(j.holder, 'Dev PC');
  assert.equal((await J('POST', '/v1/dev/input', {events: [{b: 'A', v: 1}]}, Bk))[0], 409); assert.equal((await J('POST', '/v1/stop', {}, Bk))[0], 409);
  ok('lock: a second computer gets 409 busy (holder "Dev PC") on launch, input and stop');

  // screen and screenshot
  let r = await call('GET', '/v1/dev/screenshot'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal((await r.arrayBuffer()).byteLength, 9);
  const ac = new AbortController(); r = await call('GET', '/v1/dev/screen?fps=5', null, A, ac.signal);
  assert.match(r.headers.get('content-type'), /multipart\/x-mixed-replace; boundary=r36frame/); let first = '';
  { const rd = r.body.getReader(); for (let i = 0; i < 5 && !first.includes('Content-Length: 9'); i++) first += Buffer.from((await rd.read()).value).toString('latin1'); ac.abort(); }
  assert.match(first, /--r36frame\r\nContent-Type: image\/jpeg\r\nContent-Length: 9/);
  // a full-size picture asked while the program is still loading (it does not listen for SIGUSR2 yet: here a plain sleep) never ends it
  { const p = L.game.g.pid, t0 = Date.now(); r = await call('GET', '/v1/dev/screenshot?full=1'); assert.equal(r.status, 409); assert.equal((await r.json()).error, 'still loading'); assert.ok(Date.now() - t0 > 7000, 'it waits for the program first');
    process.kill(p, 0); assert.equal(L.game.g.signalCode, null, 'the program is still running'); ok('full-size picture: a program that is still loading is waited for, never ended'); }
  ok('screen: screenshot is the newest live.jpg; /v1/dev/screen is a multipart JPEG stream (boundary r36frame)');

  // input through the link pad: names to the pad's codes, sticks -1..1; R36S-style A/B swap from device.json
  [s, j] = await J('POST', '/v1/dev/input', {events: [{b: 'A', v: 1}, {b: 'A', v: 0}, {x: 'LX', v: 0.5}, {x: 'RY', v: -2}, {k: 0x13b, v: 1}, {b: 'NOPE', v: 1}]}); assert.equal(s, 200); assert.equal(j.n, 5);
  { const {BUTTONS: K} = await import('./overlay/usr/local/lib/r36/devkit-link.mjs'); assert.deepEqual([K.face_bottom, K.face_right, K.face_left, K.face_top], [K.B, K.A, K.Y, K.X], 'a place is the button printed there'); }
  writeFileSync(path.join(ETC, 'device.json'), JSON.stringify({name: 'R36S', pad: {swapAB: true}})); await J('POST', '/v1/dev/input', {events: [{b: 'A', v: 1}]});
  const padLines = await until(() => { const t = existsSync(path.join(ROOT, 'pad.txt')) ? readFileSync(path.join(ROOT, 'pad.txt'), 'utf8').trim().split('\n').map(x => JSON.parse(x)) : []; return t.length >= 6 && t; });
  assert.deepEqual(padLines, [{k: 0x131, v: 1}, {k: 0x131, v: 0}, {a: 0, v: 0.5}, {a: 4, v: -1}, {k: 0x13b, v: 1}, {k: 0x130, v: 1}]);
  writeFileSync(path.join(ETC, 'device.json'), JSON.stringify(ULTRA));
  ok('input: A, sticks clamped to -1..1, raw codes, unknown names dropped; swapAB consoles get the swapped code (6 lines to the link pad)');

  // frames: the per-frame record streams, with a sys line each second
  { const fac = new AbortController(); r = await call('GET', '/v1/dev/frames?run=' + run1, null, A, fac.signal); const fr = r.body.getReader(); let txt = '';
    for (let i = 0; i < 20 && ((txt.match(/"f":/g) || []).length < 30 || !txt.includes('"sys":1')); i++) txt += Buffer.from((await fr.read()).value).toString(); fac.abort();
    assert.equal((txt.match(/"f":/g) || []).length, 30); assert.match(txt, /"sys":1/); }
  ok('frames: 30 frame lines and a sys line (temp, battery, memory) from the live run');

  // params: set live values, the runtime answers in params-out.json
  const pin = path.join(DIR, 'dev', 'runs', run1, 'params-in.json'), answer = setInterval(() => { const q = rj(pin); if (q && q.seq > 1 && !existsSync(pin + '.done')) {
    writeFileSync(path.join(DIR, 'dev', 'runs', run1, 'params-out.json'), JSON.stringify({seq: q.seq, applied: Object.keys(q.set), unknown: [], values: {'drift-car': [{grip: 1.3}]}})); writeFileSync(pin + '.done', ''); } }, 50);
  [s, j] = await J('POST', '/v1/dev/params', {set: {'drift-car.grip': 1.3}}); clearInterval(answer); assert.equal(s, 200); assert.deepEqual(j.applied, ['drift-car.grip']); assert.equal(j.values['drift-car'][0].grip, 1.3);
  ok('params: POST set -> the game applies it and answers {applied, unknown, values}');

  // heat: paused at 80 C, on again at 70 C (SIGSTOP / SIGCONT of the game)
  const pid = +readFileSync(path.join(DIR, 'dev', 'runs', run1, 'pid'), 'utf8'), pstate = () => readFileSync('/proc/' + pid + '/stat', 'utf8').split(') ')[1][0];
  writeFileSync(path.join(THERM, 'temp'), '81000'); assert.ok(await until(async () => (await J('GET', '/v1/dev/status'))[1].guard.paused), 'paused'); assert.equal(pstate(), 'T');
  writeFileSync(path.join(THERM, 'temp'), '69000'); assert.ok(await until(async () => !(await J('GET', '/v1/dev/status'))[1].guard.paused), 'going on'); assert.notEqual(pstate(), 'T');
  ok('heat: at 81 C the run is paused (the game stopped, state T), at 69 C it goes on');

  // stop: the mixer back, the log cut out, uqa lines, the screen fault, summary, before and after pictures, the recording kept
  appendFileSync(MENU, '[ultra-run] FAULT screen-frozen at 9.5s /tmp/y.png\n');
  [s, j] = await J('POST', '/v1/stop', {}); assert.equal(s, 200); assert.equal(j.stopped, 'spin');
  const v = await runOf(run1); assert.equal(v.state, 'ended'); assert.equal(v.code, 143); assert.equal(v.cpu_max_khz, 1512000);
  assert.deepEqual(v.faults.map(f => f.kind).sort(), ['screen-black', 'screen-frozen']); assert.equal(v.summary.frames, 30); assert.equal(v.summary.hitches, 1); assert.equal(v.summary.shader_builds, 2);
  for (const f of ['log.txt', 'uqa.ndjson', 'crash.json', 'summary.json', 'after.jpg', 'before.jpg', 'frames.ndjson']) assert.ok(v.files.includes(f), f);
  assert.equal(vol(), '200,200', 'the volume is back where it was, and nothing else of the mixer was touched'); assert.ok(!/alsactl| sset /.test(readFileSync(CALLS, 'utf8')), 'the whole mixer is never stored or put back');
  r = await call('GET', '/v1/dev/runs/' + run1 + '/uqa.ndjson'); assert.equal((await r.text()).trim(), '{"f":1,"e":{}}');
  assert.notEqual((await call('GET', '/v1/dev/runs/' + run1 + '/..%2F..%2Ftrusted.json')).status, 200);
  { const l = (await J('GET', '/v1/dev/runs/' + run1 + '/files'))[1].files; assert.ok(l.some(f => f.name === 'uqa.ndjson' && f.size > 0)); assert.ok(!l.some(f => /^(state|pid)/.test(f.name))); for (const f of l) assert.equal((await call('GET', '/v1/dev/runs/' + run1 + '/' + f.name)).status, 200, f.name); }
  [s, j] = await J('GET', '/v1/dev/crashes'); assert.equal(j.crashes[0].run, run1); assert.match(j.previous_boot, /-b -1 -u r36-\*/);
  [s, j] = await J('GET', '/v1/dev/recordings'); assert.deepEqual(j.recordings.map(x => [x.name, x.events]), [['lap1', 2]]);
  ok('stop: code 143, the volume back, log/uqa/crash/summary (30 frames, 1 hitch, 2 shader builds)/before/after kept, faults black+frozen, lowest cpu ceiling, recording lap1 kept, crashes listed');

  // (27 Dec 2026) a game that fell over: a crash with the signal's name in the run, in the list and in crash.json, never "code 0, faults []"
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); const fell = j.run; await until(async () => (await runOf(fell)).state === 'running'); end(139, 'SIGSEGV'); await until(async () => (await runOf(fell)).state === 'ended');
  { const f = await runOf(fell); assert.equal(f.code, 139); assert.equal(f.signal, 'SIGSEGV'); assert.equal(f.why, 'crashed: SIGSEGV'); assert.deepEqual(f.faults.map(x => [x.kind, x.signal]), [['crash', 'SIGSEGV']]); assert.equal(v.signal, null, 'a run that was stopped has none'); const c = (await J('GET', '/v1/dev/crashes'))[1].crashes.find(x => x.run === fell); assert.equal(c.signal, 'SIGSEGV'); }
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); const full = j.run; await until(async () => (await runOf(full)).state === 'running'); end(137, 'SIGKILL', true); await until(async () => (await runOf(full)).state === 'ended'); assert.equal((await runOf(full)).why, 'ended for memory');
  ok('a game ended by a signal: code 139, SIGSEGV, a fault "crash", in the list of crashes');

  // hot reload: only changed files go, extra files are named, reload restarts the run
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); const run2 = j.run; assert.ok(!L.starts.at(-1).d.args.includes('--counters'), 'the graphics counters only when asked for'); await until(async () => (await runOf(run2)).state === 'running');
  const files = {'index.html': sha(Buffer.from('<canvas></canvas>')), 'js/main.js': sha(Buffer.from('new')), 'ultra-game.json': sha(readFileSync(path.join(SITE, 'spin', 'ultra-game.json'))), '../x.js': 'z'};
  [s, j] = await J('POST', '/v1/dev/sync', {id: 'spin', files}); assert.deepEqual(j.need, ['js/main.js']); assert.deepEqual(j.extra, ['js/gone.js']); assert.equal(j.same, 2); assert.deepEqual(j.refused, ['../x.js'], 'what may not go is named, never left out in silence');
  r = await call('PUT', '/v1/dev/files/spin/js/main.js', Buffer.from('new')); assert.equal(r.status, 200); assert.equal(readFileSync(path.join(SITE, 'spin', 'js', 'main.js'), 'utf8'), 'new');
  assert.equal((await call('PUT', '/v1/dev/files/spin/..%2F..%2Fetc%2Fx.js', Buffer.from('x'))).status, 400);
  r = await fetch(B + '/v1/dev/files/spin/js/main.js', {method: 'PUT', body: 'evil', headers: {'X-R36-Key': A.pub, 'X-R36-Time': String(Date.now()), 'X-R36-Sig': 'AAAA'}}); assert.equal(r.status, 401); assert.equal(readFileSync(path.join(SITE, 'spin', 'js', 'main.js'), 'utf8'), 'new');
  [s, j] = await J('POST', '/v1/dev/reload', {id: 'spin', remove: ['js/gone.js']}); assert.equal(s, 200); assert.equal(j.restarted, true); assert.equal(j.removed, 1); assert.notEqual(j.run, run2);
  assert.ok(!existsSync(path.join(SITE, 'spin', 'js', 'gone.js'))); assert.equal((await runOf(run2)).state, 'ended');
  [s, j] = await J('POST', '/v1/dev/sync', {id: 'spin', files: {'js/main.js': sha(Buffer.from('new'))}}); assert.deepEqual(j.need, []);
  { const kinds = ['maps/isle.pak', 'maps/isle.bin', 'maps/LICENCE', 'Maps/BIG ISLE.PAK'], f = Object.fromEntries(kinds.map(k => [k, sha(Buffer.from('b ' + k))]));   // every kind of file goes over, and one no longer there comes off
    [s, j] = await J('POST', '/v1/dev/sync', {id: 'spin', files: f}); assert.deepEqual(j.need, kinds); assert.deepEqual(j.refused, []);
    for (const k of kinds) { r = await call('PUT', '/v1/dev/files/spin/' + k.split('/').map(encodeURIComponent).join('/'), Buffer.from('b ' + k)); assert.equal(r.status, 200, k); }
    [s, j] = await J('POST', '/v1/dev/sync', {id: 'spin', files: f}); assert.deepEqual([j.need, j.same], [[], 4]); delete f['maps/LICENCE']; [s, j] = await J('POST', '/v1/dev/sync', {id: 'spin', files: f}); assert.ok(j.extra.includes('maps/LICENCE')); }
  ok('hot reload: sync names 1 changed and 1 extra file, the PUT lands it (bad path 400, bad signature 401 and nothing written), reload removes and restarts as a new run');
  await J('POST', '/v1/stop', {});

  // record and replay: a replay is step mode with the recording's seed, and ends by itself
  [s, j] = await J('POST', '/v1/launch', {id: 'spin', replay: 'lap1', clip: true, counters: true}); assert.equal(s, 202); const rr = L.starts.at(-1).d.args;
  for (const a of ['--replay=', '--seed=7', '--step=150', '--counters', '--record=']) assert.ok(rr.some(x => x.startsWith(a)), a);
  assert.ok(await until(async () => (await runOf(j.run)).state === 'ended'), 'replay ended'); assert.equal((await runOf(j.run)).code, 0);
  r = await call('PUT', '/v1/dev/recordings/from-sim', Buffer.from(JSON.stringify({v: 1, game: 'spin', seed: 3, events: [[1, 1, 0x131, 1]]}))); assert.equal(r.status, 200);
  ok('replay: seed 7 and the counter lane\'s step mode for the recording\'s 30 frames and 2 s more (--step=150), counters on, a clip asked, ends by itself (code 0); a recording made in the sim can be put on the console');

  // A/B: the same recording on two builds, A B A B, then the p95 of each side
  [s, j] = await J('POST', '/v1/dev/ab', {recording: 'lap1', ids: ['spin', 'spin-b'], rounds: 2}); assert.equal(s, 202); assert.deepEqual(j.order, ['spin', 'spin-b', 'spin', 'spin-b']);
  const ab = await until(async () => { const x = (await J('GET', '/v1/dev/ab/' + j.ab))[1]; return x.state === 'done' && x; }, 15000); assert.ok(ab, 'ab done');
  assert.equal(ab.runs.length, 4); assert.ok(Number.isFinite(ab.compare.js_p95.a) && Number.isFinite(ab.compare.js_p95.b));
  ok('A/B: four replays in the order A B A B, compare js/draw/present/dt p95 per side');

  // feel sign-off: signed by the console's own key
  [s, j] = await J('POST', '/v1/dev/feel', {run: run1, ratings: {steering: 4, speed: 5}, notes: 'good'}); assert.equal(s, 200);
  const h = await (await fetch(B + '/v1/hello')).json(); assert.equal(j.device_pub, h.device_pub); assert.equal(j.doc.game, 'spin'); assert.equal(j.doc.summary.frames, 30);
  const dk = crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(j.device_pub, 'base64url')]), format: 'der', type: 'spki'});
  assert.ok(crypto.verify(null, Buffer.from(JSON.stringify(j.doc)), dk, Buffer.from(j.sig, 'base64url')));
  ok('feel: the ratings and the run summary signed with the console key; the signature checks against hello\'s device_pub');

  // logs stream
  { const lac = new AbortController(); r = await call('GET', '/v1/dev/logs/stream?unit=r36-home', null, A, lac.signal); const lr = r.body.getReader(); let lt = ''; setTimeout(() => appendFileSync(MENU, '[home] ready\n'), 300);
    for (let i = 0; i < 20 && !(lt.includes('[home] ready') && lt.includes('"src":"journal"')); i++) lt += Buffer.from((await lr.read()).value).toString(); lac.abort();
    assert.match(lt, /\[home\] ready/); assert.match(lt, /-f -n 50 -o short-iso --no-pager -u r36-home/); }
  assert.equal((await call('GET', '/v1/dev/logs/stream?unit=sshd')).status, 400);
  ok('logs: one live stream of the journal (journalctl -f) and the menu log; only our own units');

  // battery: a run is stopped under 20 % off the charger
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); const run5 = j.run; await until(async () => (await runOf(run5)).state === 'running');
  writeFileSync(path.join(POWER, 'capacity'), '19'); const e5 = await until(async () => { const x = await runOf(run5); return x.state === 'ended' && x; }); assert.match(e5.why, /battery 19/);
  writeFileSync(path.join(POWER, 'capacity'), '80');
  ok('battery: at 19 % off the charger the run is stopped (why: battery 19 %)');

  // a run nobody plays is on a copy of the player's save, a run somebody plays on the save itself (25 Dec 2026)
  { const real = path.join(D('saves/main/spin'), 'localStorage.json'), newer = path.join(D('saves/main/old-spin'), 'localStorage.json'); writeFileSync(real, '{"best":41}'); writeFileSync(newer, '{"best":7}'); writeFileSync(path.join(D('saves/main/old-spin'), '.one-save.json'), '{"spin-b":1}');
    writeFileSync(path.join(D('state'), 'settings.json'), '{"lang":"es"}'); writeFileSync(path.join(D('settings'), 'profiles.mjs'), 'export const savesRoot = () => ' + JSON.stringify(path.join(ROOT, 'saves/main')) + ';');
    const start = async o => { const [c, x] = await J('POST', '/v1/launch', {id: 'spin', ...o}); assert.equal(c, 202); const {args, env: e} = L.starts.at(-1).d; return {run: x.run, st: argOf(args, 'state'), set: e.ULTRA_SETTINGS}; }, over = async () => { await J('POST', '/v1/stop', {}); await until(() => L.now === '_home'); };
    for (const o of [{keys: 'PAD_A:0.2'}, {prekeys: 'ENTER'}, {seconds: 5}, {step: 60}, {uqa: true}]) { const x = await start(o), k = JSON.stringify(o); assert.ok(x.st, k + ': a place of its own'); assert.equal(readFileSync(path.join(x.st, 'localStorage.json'), 'utf8'), '{"best":41}', k); assert.equal(readFileSync(x.set, 'utf8'), '{"lang":"es"}');
      writeFileSync(path.join(x.st, 'localStorage.json'), '{"best":0}'); await over(); await until(async () => (await runOf(x.run)).state === 'ended'); assert.equal(existsSync(x.st), false, k + ': the copy is gone'); assert.equal(existsSync(x.set), false); assert.equal(readFileSync(real, 'utf8'), '{"best":41}', k + ': the save is as it was'); }
    const b = await start({id: 'spin-b', seconds: 5}); assert.equal(readFileSync(path.join(b.st, 'localStorage.json'), 'utf8'), '{"best":7}', "a newer version on the older one's save"); await over();
    // the menu's own bench: on a copy of its lists and its memory, never with the account
    { writeFileSync(path.join(D('site/_home'), 'ultra-game.json'), '{}'); writeFileSync(path.join(D('state'), '_profiles.json'), '{"active":"a"}'); writeFileSync(path.join(D('state'), '_account.json'), '{"key":"secret"}'); const mem = path.join(D('saves/main/_home'), 'localStorage.json'); writeFileSync(mem, '{"seen":1}'); const x = await start({id: '_home', cap: 30}); assert.ok(x.st, 'the menu bench has a place of its own');
      assert.equal(readFileSync(path.join(x.st, '_profiles.json'), 'utf8'), '{"active":"a"}'); assert.equal(readFileSync(path.join(x.st, 'localStorage.json'), 'utf8'), '{"seen":1}'); assert.equal(existsSync(path.join(x.st, '_account.json')), false, 'never the account'); writeFileSync(path.join(x.st, 'localStorage.json'), '{}'); await over(); await until(async () => (await runOf(x.run)).state === 'ended'); assert.equal(existsSync(x.st), false); assert.equal(readFileSync(mem, 'utf8'), '{"seen":1}'); }
    for (const o of [{}, {seconds: 5, saves: 'player'}]) { const x = await start(o); assert.equal(x.st, null, JSON.stringify(o) + ': the player\'s save'); await over(); }
    ok('saves: a run with keys, a time, steps or our test player has a copy of the save and the settings, gone at its end; the menu\'s own bench too, without the account; a person at the pad, or saves: "player", has the save itself'); }

  // the bench set: the empty frame runs like a game; the home menu idle is ended by the link (cap) and the menu starts again plainly
  for (const g of ['_bench-empty', '_home']) { mkdirSync(path.join(SITE, g), {recursive: true}); writeFileSync(path.join(SITE, g, 'ultra-game.json'), '{}'); }
  [s, j] = await J('POST', '/v1/launch', {id: '_bench-empty', seconds: 20}); assert.equal(s, 202); assert.ok(L.starts.at(-1).d.args.includes('--seconds=20'));
  await until(async () => (await runOf(j.run)).state === 'running'); await J('POST', '/v1/stop', {});
  [s, j] = await J('POST', '/v1/launch', {id: '_home', seconds: 1}); assert.equal(s, 202); assert.ok(!L.starts.at(-1).d.args.some(a => a.startsWith('--seconds')), 'no --seconds for the menu');
  const hb = await until(async () => { const x = await runOf(j.run); return x.state === 'ended' && x; }, 6000); assert.match(hb.why, /cap 1 s/);
  assert.deepEqual([L.starts.at(-1).id, L.starts.at(-1).rid], ['_home', null], 'the menu started again with no dev options');
  assert.equal((await J('POST', '/v1/launch', {id: '_secret'}))[0], 404);
  ok('bench: _bench-empty runs with its seconds; _home idle ends by the link\'s cap and the menu starts again plainly; other _ ids refused');
  // a console with a lower first heat point of its own ends the run there (24 Dec 2026: the R36S, 70 C); no reading ends it too
  const heatOf = t => writeFileSync(path.join(THERM, 'temp'), t), dev = d => writeFileSync(path.join(ETC, 'device.json'), JSON.stringify(d)), gone = p => { try { process.kill(p, 0); return false; } catch { return true; } };
  const spin = async () => { const [c, q] = await J('POST', '/v1/launch', {id: 'spin'}); assert.equal(c, 202, JSON.stringify(q)); assert.ok(await until(async () => (await runOf(q.run)).state === 'running'), 'running'); return q.run; };
  const ended = async id => { const x = await until(async () => { const y = await runOf(id); return y.state === 'ended' && y; }, 9000); assert.ok(x, 'ended'); return x; };
  heatOf('50000'); assert.equal((await J('GET', '/v1/dev/status'))[1].guard.rules.end_c ?? null, null, 'no lower point: the pause only');
  dev({name: 'R36S', thermal_c: [70, 85]});
  heatOf('55000'); [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); assert.equal(s, 423, 'the R36S does not start a run at 55 C'); assert.match(j.why, /starts under 55 C/);
  heatOf('54000'); let h1 = await spin(); heatOf('69900'); await sleep(500); assert.equal((await runOf(h1)).state, 'running', '69.9 C goes on');
  heatOf('70000'); let h2 = await ended(h1); assert.match(h2.why, /hot 70 C: ended at 70 C/); assert.equal((await J('GET', '/v1/dev/status'))[1].guard.rules.end_c, 70); assert.equal(L.now, '_home'); assert.equal(h2.code, 143, 'closed by the launcher, so its save is kept');
  heatOf('54000'); h1 = await spin(); { const p = L.game.g.pid; L.deaf = true; heatOf('71000'); h2 = await ended(h1); L.deaf = false; assert.ok(gone(p), 'ended though the launcher does not stop it'); end(137); }
  heatOf('54000'); h1 = await spin(); heatOf('none'); h2 = await ended(h1); assert.match(h2.why, /no temperature/);
  [s, j] = await J('POST', '/v1/launch', {id: 'spin'}); assert.equal(s, 423); assert.match(j.why, /no temperature/);
  dev({name: 'R36 Ultra', thermal_c: [90, 95]}); heatOf('72000'); assert.equal((await J('GET', '/v1/dev/status'))[1].guard.rules.end_c, null); h1 = await spin(); await sleep(400); assert.equal((await runOf(h1)).state, 'running', 'the Ultra at 72 C goes on'); await J('POST', '/v1/stop', {}); heatOf('50000');
  ok('heat, on the console itself: the R36S starts under 55 C and ends at 70 C, also when the launcher does not answer; no reading starts nothing and ends a run; the Ultra as before');
  // (30 Dec 2026) THE SPEAKER RULE: a muted run is silent or it does not start
  // (it stands here, behind every look at an earlier run: only the last ten runs are kept, and four more would push run1 out)
  writeFileSync(path.join(ETC, 'device.json'), JSON.stringify(ULTRA)); writeFileSync(path.join(THERM, 'temp'), '50000'); writeFileSync(VOL, '200,200\n');
  { const muted = async o => { const [c, x] = await J('POST', '/v1/launch', {id: 'spin', keys: 'PAD_A:0.2', ...o}); if (c !== 202) return [c, x]; await until(async () => (await runOf(x.run)).state === 'running'); return [c, x]; }, stop = () => J('POST', '/v1/stop', {});
    // the control does not move (the night of the 01:33 start: nothing was switched and the log said "speaker off")
    writeFileSync(STUCK, '1'); const n0 = L.starts.length; let [c, x] = await muted({}); assert.equal(c, 423); assert.equal(x.error, 'guard'); assert.match(x.why, /speaker could not be switched off/); assert.equal(L.starts.length, n0, 'nothing was started'); assert.equal(vol(), '200,200'); unlinkSync(STUCK);
    // somebody turns the volume up while a muted run plays: it stays as they set it
    [c, x] = await muted({}); assert.equal(c, 202); assert.equal(vol(), '0,0'); writeFileSync(VOL, '120,120\n'); await stop(); assert.equal(vol(), '120,120', 'a volume set meanwhile is left alone'); writeFileSync(VOL, '200,200\n');
    // the volume stood at 0 before: nothing to put back
    writeFileSync(VOL, '0,0\n'); [c, x] = await muted({}); assert.equal(c, 202); assert.equal((await runOf(x.run)).muted, 'mixer'); await stop(); assert.equal(vol(), '0,0'); writeFileSync(VOL, '200,200\n');
    // mute: false, asked for by name: the speaker is not touched
    [c, x] = await muted({mute: false}); assert.equal(c, 202); assert.equal(vol(), '200,200'); assert.equal((await runOf(x.run)).muted, null); await stop();
    // a console with no volume control (the Raspberry Pi's HDMI): the game is started without sound, and the run says so
    writeFileSync(path.join(ETC, 'device.json'), JSON.stringify({name: 'Raspberry Pi 4', sound: {card: 0, codec: 'vc4-hdmi', controls: []}})); [c, x] = await muted({}); assert.equal(c, 202); assert.ok(L.starts.at(-1).d.args.includes('--nosound')); assert.equal((await runOf(x.run)).muted, 'nosound'); assert.equal(vol(), '200,200'); await stop();
    writeFileSync(path.join(ETC, 'device.json'), JSON.stringify(ULTRA)); }
  ok('the speaker rule: a control that does not move stops the run before it starts (423); a volume somebody set meanwhile stays; one that stood at 0 stays; mute: false touches nothing; no volume control at all: started without sound');

  // the rate limit: control calls past 30 a minute are 429
  let got429 = false; for (let i = 0; i < 100 && !got429; i++) got429 = (await call('POST', '/v1/stop', {})).status === 429; assert.ok(got429);
  ok('rate limit: control calls past the limit a minute answer 429 (30 on a console; 90 in this test)');
  writeFileSync(DEVF, JSON.stringify({on: false})); assert.equal((await call('GET', '/v1/dev/runs')).status, 404);
  ok('developer mode switched off: 404 again');
} catch (e) { failed++; console.error('FAIL', e); console.error(out.split('\n').slice(-30).join('\n')); }
finally { srv.kill(); launcher.close(); launcher.closeAllConnections?.(); if (L.game) end(0); }
console.log(failed ? 'DEVKIT LINK TEST FAILED' : 'DEVKIT LINK TEST PASSED'); process.exit(failed ? 1 : 0);
