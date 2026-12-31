// Checked-against: overlay/opt/r36/pack/launcher.mjs (FAST GAME START: the game's node starts beside the closing menu with
// ULTRA_AFTER_PID) and the runtime's ultra-run.mjs (it waits for that pid before native.open). 17 Dec 2026, 0.3.7.
// THE EARLY START TEST: the real launcher with a fake ultra-run.mjs. The fake menu asks for a game, then takes 800 ms to close; the
// fake game notes when it started and, as ultra-run.mjs does, takes "the screen" only once ULTRA_AFTER_PID has gone.
//   node build/r36s-image/test-early-start.mjs        exit 1 on any failure
import {mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, existsSync, lstatSync, symlinkSync} from 'node:fs'; import {createHash} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process'; import path from 'node:path'; import os from 'node:os'; import net from 'node:net';
const HERE = path.dirname(new URL(import.meta.url).pathname), L = process.env.LAUNCHER || path.join(HERE, 'overlay/opt/r36/pack/launcher.mjs'), PART = path.join(HERE, 'overlay/opt/r36/pack/catalogue.mjs');   // (LAUNCHER: another one, such as an older version's, beside today's other files)
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const FAKE = `import {appendFileSync, readFileSync} from 'node:fs'; const ev = process.env.EV, id = process.argv[2], t = () => Date.now();
const note = m => appendFileSync(ev, JSON.stringify({id, m, at: t(), pid: process.pid}) + '\\n');
note('snap ' + /--snapshot-blob/.test(process.env.NODE_OPTIONS || '') + ' ' + !!globalThis.__snap); note('flags ' + JSON.stringify(process.execArgv)); note('libc ' + JSON.stringify(['MALLOC_ARENA_MAX', 'MALLOC_TRIM_THRESHOLD_', 'MALLOC_MMAP_THRESHOLD_'].map(k => process.env[k] || null)));
if (id === '_home') { note('menu up'); let asked = 0; const nth = readFileSync(ev, 'utf8').split('\\n').filter(l => /"menu up"/.test(l)).length; if (nth <= (+process.env.HOME_FALLS || 0)) { setTimeout(() => process.kill(process.pid, process.env.HOME_FALL || 'SIGSEGV'), 150); await new Promise(() => {}); }
  if (!process.env.NO_ASK) setTimeout(() => { asked = 1; fetch('http://127.0.0.1:' + process.env.ULTRA_LAUNCHER_PORT + '/start?game=g1').catch(() => {}); }, +process.env.ASK_MS || 300);
  process.on('SIGTERM', () => { note('menu closing'); setTimeout(() => { note('menu gone'); process.exit(0); }, 800); });
  setInterval(() => {}, 1000); }
else if (process.env.DEVTEST) { note('dev game ' + JSON.stringify({args: process.argv.slice(3).filter(a => !/^--(site|server)=/.test(a)), zed: process.env.ZED || null})); setInterval(() => {}, 1000); }
else if (process.env.DIES) { process.kill(process.pid, process.env.DIES === '1' ? 'SIGUSR2' : process.env.DIES); await new Promise(() => {}); }
else { note('game node started' + (process.env.ULTRA_AFTER_PID ? ' early' : ''));
  const pid = +process.env.ULTRA_AFTER_PID || 0; const gone = () => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
  const t0 = t(); while (pid > 1 && !gone() && t() - t0 < 15e3) await new Promise(r => setTimeout(r, 4));
  note('game screen'); if (process.env.STAYS) { process.on('SIGTERM', () => { note('told to stop'); if (process.env.STAYS === 'deaf') return; note('game ended'); process.exit(0); }); setInterval(() => {}, 1000); } else setTimeout(() => { note('game ended'); process.exit(0); }, 300); }
`;
let fails = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); fails += !c; };
// (stands for the runtime's ultra_ready.mjs, which has its own test there: waits for one line, then is ultra-run.mjs)
const FAKEREADY = `import {appendFileSync} from 'node:fs'; import path from 'node:path'; const note = m => appendFileSync(process.env.EV, JSON.stringify({id: 'ready', m, at: Date.now(), pid: process.pid}) + '\\n'); note('ready made');
if (process.env.READY_DIES) process.exit(3); let s = ''; process.stdin.on('data', d => { s += d; }).on('end', async () => { if (!s) { note('ready ends'); process.exit(0); } const {args, env} = JSON.parse(s); for (const [k, v] of Object.entries(env)) if (v === null) delete process.env[k]; else process.env[k] = v;
  process.argv = [process.execPath, path.join(import.meta.dirname, 'ultra-run.mjs'), ...args]; await import('./ultra-run.mjs'); });`;
// (29 Dec 2026) a real startup snapshot of this node, laid beside a running menu as home.sh lays it after an update
const SNAPDIR = mkdtempSync(path.join(os.tmpdir(), 'snap-')); { const e = path.join(SNAPDIR, 'entry.cjs'); writeFileSync(e, 'globalThis.__snap = 1;\n'); spawnSync(process.execPath, ['--snapshot-blob', path.join(SNAPDIR, 'blob'), '--build-snapshot', e]); }
const lateSnap = (R, how) => { const c = path.join(R, 'osr/var/cache/r36'), of = f => { const s = lstatSync(f); return Math.floor(s.mtimeMs / 1000) + '.' + s.size; }; for (const d of [c, path.join(R, 'osr/run'), path.join(R, 'node/bin'), path.join(R, 'vendor')]) mkdirSync(d, {recursive: true});
  symlinkSync(process.execPath, path.join(R, 'node/bin/node')); copyFileSync(path.join(SNAPDIR, 'entry.cjs'), path.join(R, 'vendor/snapshot-entry.cjs')); copyFileSync(path.join(SNAPDIR, 'blob'), path.join(c, 'ultra-run.blob')); if (how === 'plain') writeFileSync(path.join(R, 'osr/run/r36-menu-plain'), '');
  const blob = readFileSync(path.join(c, 'ultra-run.blob')), sum = how === 'nosum' ? '' : createHash('sha256').update(blob).digest('hex') + '\n'; if (how === 'damaged') { blob.fill(0, blob.length >> 1, (blob.length >> 1) + 4096); writeFileSync(path.join(c, 'ultra-run.blob'), blob); }   // (one page of it is nothing but zeros)
  writeFileSync(path.join(c, 'ultra-run.blob.ok'), (how === 'other' ? '1.1 2.2 ' : of(path.join(R, 'node/bin/node')) + ' ' + of(path.join(R, 'vendor/snapshot-entry.cjs')) + ' ') + '\n' + sum); };
// (29 Dec 2026) stands for menu-mend.sh: notes how it was called. HELP=none: a system without it, HELP=stuck: it never comes back
const MENDS = 'echo "$*" >> "$MENDED"; echo "menu-mend: looked"; [ "${HELP:-}" != stuck ] || sleep 60\n';
async function trial(early) {
  const R = mkdtempSync(path.join(os.tmpdir(), 'early-')), EV = path.join(R, 'ev.jsonl'); mkdirSync(path.join(R, 'pack')); writeFileSync(EV, '');
  copyFileSync(L, path.join(R, 'pack/launcher.mjs')); copyFileSync(PART, path.join(R, 'pack/catalogue.mjs'));
  writeFileSync(path.join(R, 'ultra-run.mjs'), FAKE); if (process.env.WITH_READY) writeFileSync(path.join(R, 'ultra_ready.mjs'), FAKEREADY); for (const g of ['_home', 'g1']) { mkdirSync(path.join(R, 'games', g), {recursive: true}); writeFileSync(path.join(R, 'games', g, 'ultra-game.json'), '{}'); }
  const port = await freePort(), env = {...process.env, EV, ULTRA_LAUNCHER_PORT: String(port), ULTRA_EARLY_START: early ? '1' : '0', ...(process.env.LATE_SNAP ? {R36_OS_ROOT: path.join(R, 'osr')} : {})};
  const FALLT = process.env.HOME_FALLS || process.env.DIES > 'S'; if (FALLT) { Object.assign(env, {R36_OS_ROOT: path.join(R, 'osr'), MENDED: path.join(R, 'mended'), R36_MM_DROP: path.join(R, 'drop')}); for (const d of ['osr/run', 'osr/usr/local/lib/r36']) mkdirSync(path.join(R, d), {recursive: true}); if (process.env.HELP !== 'none') writeFileSync(path.join(R, 'osr/usr/local/lib/r36/menu-mend.sh'), MENDS); }
  const p = spawn(process.execPath, [path.join(R, 'pack/launcher.mjs')], {cwd: R, env, stdio: 'inherit'});
  if (process.env.LATE_SNAP) setTimeout(() => lateSnap(R, process.env.LATE_SNAP), 700);
  const evs = () => readFileSync(EV, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  for (const t0 = Date.now(); Date.now() - t0 < +(process.env.TRIAL_MS || 8000) && p.exitCode === null && evs().filter(e => e.m === 'menu up').length < +(process.env.UPS || 2);) await new Promise(r => setTimeout(r, 50));
  const doors = await Promise.all([port, 8084].map(n => new Promise(r => { const s = net.connect(n, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); })));
  const ended = p.exitCode !== null; if (!ended) { p.kill('SIGTERM'); await new Promise(r => p.on('exit', r)); }
  const E = evs(), at = m => (E.find(e => e.m.startsWith(m)) || {}).at, log = existsSync(path.join(R, 'log.txt')) ? readFileSync(path.join(R, 'log.txt'), 'utf8') : '';
  const read = f => existsSync(path.join(R, f)) ? readFileSync(path.join(R, f), 'utf8').trim() : null; return {ended, mended: read('mended'), drop: read('drop'), note: read('osr/run/r36-menu-fell'), doors, E, at, log, start: at('game node started'), screen: at('game screen'), gone: at('menu gone'), closing: at('menu closing'), back: E.filter(e => e.m === 'menu up').length, early: (E.find(e => e.m.startsWith('game node started')) || {}).m || ''};
}
const a = await trial(false), b = await trial(true);
ok([a, b].every(d => d.doors[0] && !d.doors[1]), 'the launcher answers on its own port, and nothing listens on 8084'); if (!process.env.LAUNCHER) ok(!/catalogue/.test(readFileSync(L, 'utf8')) && !/\bimport\b/.test(readFileSync(PART, 'utf8')), 'the launcher does not load the unused part, and that part loads nothing');
// (28 Dec 2026) A PROGRAM MADE READY: the game that is chosen goes on in it, with the same flags, memory settings and line as one of its own, beside the closing menu or after it; it is there once, and none is left when the launcher ends
{ const of = (d, id, m) => (d.E.filter(e => e.id === id && e.m.startsWith(m))[0] || {}), left = d => d.E.filter(e => e.m === 'ready made').filter(e => { try { process.kill(e.pid, 0); return true; } catch { return false; } }).length, was = b;
  Object.assign(process.env, {WITH_READY: '1', R36_READY_MS: '50', ASK_MS: '1500'});
  for (const e of [false, true]) { const d = await trial(e), g = of(d, 'g1', 'game node'), how = e ? 'beside the closing menu' : 'after the menu'; ok(g.pid && g.pid === of(d, 'ready', 'ready made').pid && /ready program taken for g1/.test(d.log), 'a ready program: the game goes on in it, ' + how);
    ok(of(d, 'g1', 'flags').m === of(was, 'g1', 'flags').m && of(d, 'g1', 'libc').m === of(was, 'g1', 'libc').m, '  with the settings of a start of its own: ' + of(d, 'g1', 'flags').m); ok(d.screen >= d.gone && d.back === 2 && /ended g1 0/.test(d.log), '  it takes the screen only after the menu has gone, and the menu comes back'); ok(left(d) === 0, '  none is left when the launcher has ended'); }
  process.env.READY_DIES = '1'; { const d = await trial(true); ok(d.back === 2 && /ended g1 0/.test(d.log) && /ended by itself/.test(d.log), 'a ready program that dies: the game starts as ever'); } delete process.env.READY_DIES;
  process.env.ULTRA_READY = '0'; { const d = await trial(true); ok(d.back === 2 && !/ready program/.test(d.log), 'ULTRA_READY=0: none is made'); } delete process.env.ULTRA_READY;
  const M = path.join(mkdtempSync(path.join(os.tmpdir(), 'mem-')), 'meminfo'); writeFileSync(M, 'MemAvailable:     250000 kB\n'); process.env.R36_BG_MEMINFO = M; { const d = await trial(true); ok(d.back === 2 && /not now, 244 MB free/.test(d.log) && !d.E.some(e => e.id === 'ready'), 'little memory: none is made'); } delete process.env.R36_BG_MEMINFO;
  for (const k of ['WITH_READY', 'R36_READY_MS', 'ASK_MS']) delete process.env[k]; }
// (29 Dec 2026) THE STARTUP SNAPSHOT MADE WHILE THE MENU RUNS is used by the very next game, in a ready program too; one made for another node, or after menu-mend's help, is not
{ Object.assign(process.env, {ASK_MS: '2200', LATE_SNAP: 'good', R36_READY_MS: '50', R36_READY_LOOK_MS: '100'}); const snap = d => (d.E.filter(e => e.id === 'g1' && e.m.startsWith('snap'))[0] || {}).m;
  { const d = await trial(true); ok(snap(d) === 'snap true true' && d.back === 2 && /ended g1 0/.test(d.log), 'a snapshot made while the menu runs: the next game starts from it (' + snap(d) + ')'); }
  process.env.WITH_READY = '1'; { const d = await trial(true); ok(snap(d) === 'snap true true' && d.E.filter(e => e.m === 'ready made').length >= 2 && /ready program taken for g1/.test(d.log), '  and the ready program is made anew with it, and taken'); } delete process.env.WITH_READY;
  for (const [how, m] of [['other', 'one made for another node'], ['plain', 'after the menu got help'], ['damaged', 'one with a wrong page in it'], ['nosum', 'one without a sum of its own (as until 0.3.17)']]) { process.env.LATE_SNAP = how; const d = await trial(true); ok(snap(d) === 'snap false false' && d.back === 2, '  ' + m + ': not used'); }
  for (const k of ['ASK_MS', 'LATE_SNAP', 'R36_READY_MS', 'R36_READY_LOOK_MS']) delete process.env[k]; }
// (29 Dec 2026) A PROGRAM THAT FALLS: something it loads is wrong in memory (menu-mend.sh). Help comes at the first fall, before the next start, and that start goes without the snapshot
{ const fl = d => (d.E.find(e => e.id === '_home' && e.m.startsWith('flags')) || {}).m || '', snaps = d => d.E.filter(e => e.id === '_home' && e.m.startsWith('snap')).map(e => e.m).join(', '), first = d => (d.E.find(e => e.m === 'menu up') || {}).pid;
  Object.assign(process.env, {HOME_FALLS: '1', NO_ASK: '1', ASK_MS: '99999'}); { const d = await trial(true); ok(d.back === 2 && !d.ended && d.mended === 'fell _home SIGSEGV ' + first(d), 'the menu falls once: help is asked for, with its name, how and its number (' + d.mended + '), and it comes back'); ok(d.note === null && /menu-mend: looked/.test(d.log) && /memory let go after _home SIGSEGV/.test(d.log), '  what was found is in the log, and no note is left'); }
  process.env.HOME_FALLS = '2'; process.env.UPS = '3'; { const d = await trial(true); delete process.env.UPS; ok(d.back === 2 && d.ended && d.note === 'the menu fell twice in a row, SIGSEGV', 'it falls twice: the launcher ends and leaves the note for the next start (' + d.note + ')'); ok(d.mended.split('\n').length === 1 && d.drop === '3', '  memory is looked at once a minute at most, and let go each time'); }
  process.env.HOME_FALLS = '1'; for (const [h, m] of [['none', 'a system without that help'], ['stuck', 'help that never comes back']]) { process.env.HELP = h; process.env.TRIAL_MS = '14000'; const t0 = Date.now(), d = await trial(true); ok(d.back === 2 && d.drop === '3' && !d.ended, m + ': the launcher lets memory go itself, and the menu comes back (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)'); } delete process.env.HELP; delete process.env.TRIAL_MS;
  for (const k of ['HOME_FALLS', 'NO_ASK']) delete process.env[k]; process.env.ASK_MS = '300';
  process.env.DIES = 'SIGSEGV'; { const d = await trial(true); ok(d.back === 2 && !d.ended && /^fell g1 SIGSEGV \d+$/.test(d.mended || '') && /ended g1 SIGSEGV/.test(d.log), 'a game that falls: the same help, and the menu comes back (' + d.mended + ')'); }
  process.env.DIES = 'SIGTERM'; { const d = await trial(true); ok(d.back === 2 && d.mended === null && d.drop === null, 'a game that is told to end is no fall: no help'); } delete process.env.DIES; delete process.env.ASK_MS;
  ok(/--disable-wasm-trap-handler/.test(fl(b)) && !/--disable-wasm-trap-handler/.test((b.E.find(e => e.id === 'g1' && e.m.startsWith('flags')) || {}).m), 'the menu runs so that the kernel can name the place where it falls, a game as ever'); }
process.env.DIES = '1'; for (const [e, how] of [[false, 'started after the menu'], [true, 'started beside the menu']]) { const d = await trial(e); ok(/ended g1 SIGUSR2/.test(d.log) && d.back === 2, 'a game ended by a signal, ' + how + ': the log names the signal and the menu comes back'); } delete process.env.DIES;
ok(a.start >= a.gone && a.early === 'game node started', 'old order (ULTRA_EARLY_START=0): the game node starts after the menu has gone (' + (a.start - a.gone) + ' ms after)');
ok(b.early === 'game node started early' && b.start < b.gone, 'early start: the game node starts while the menu closes (' + (b.gone - b.start) + ' ms before it had gone)');
ok(b.screen >= b.gone, 'early start: the game takes the screen only after the menu has gone (' + (b.screen - b.gone) + ' ms after)');
ok(b.back === 2 && a.back === 2, 'after the game ends the menu comes back (both orders)');
ok(/early start g1 beside the closing menu/.test(b.log) && /ended g1 0/.test(b.log), 'the launcher log says early start and the game ended 0');
// (25 Dec 2026) THE NETWORK NEVER ANSWERS: node's networkInterfaces() is held for ever in the launcher and in what it starts, as the kernel's lock held it on the R36S. A game that needs no network starts, in the same time as ever,
// and the menu gets its list. HOLD proves itself first: a program that asks is still waiting after a second
{ const H = path.join(mkdtempSync(path.join(os.tmpdir(), 'hold-')), 'hold.mjs'); writeFileSync(H, "import os from 'node:os'; import {syncBuiltinESMExports} from 'node:module'; os.networkInterfaces = () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); }; syncBuiltinESMExports();\n");
  const held = spawn(process.execPath, ['--import', H, '--input-type=module', '-e', "import {networkInterfaces} from 'node:os'; networkInterfaces();"]); let out = false; held.on('exit', () => { out = true; }); await new Promise(r => setTimeout(r, 1500));
  ok(!out, 'the hold holds: a program that asks for the network cards is still waiting'); held.kill('SIGKILL');
  process.env.NODE_OPTIONS = '--import=file://' + H; for (const e of [false, true]) { const d = await trial(e), was = e ? b : a; ok(d.start && d.screen && d.back === 2, 'the network never answers' + (e ? ', started beside the menu' : '') + ': the game starts and the menu comes back');
    ok(d.start - d.closing < was.start - was.closing + 1000, '  within a second of its usual time (' + (d.start - d.closing) + ' ms after the menu was asked to close, usually ' + (was.start - was.closing) + ')'); } delete process.env.NODE_OPTIONS;
  // the answer itself, from the kernel's own two files: a cable or Wi-Fi with a network counts, lo and docker's do not, a card that is down does not
  const N = path.dirname(H), route = n => 'Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\n' + (n ? n + '\t0000330A\t00000000\t0001\t0\t0\t0\tFFFFFFFF\n' : ''), state = (n, s) => { mkdirSync(path.join(N, 'net', n), {recursive: true}); writeFileSync(path.join(N, 'net', n, 'operstate'), s + '\n'); };
  const line = readFileSync(L, 'utf8').split('\n').find(l => l.startsWith('const online = ')), f = new Function('readFileSync', 'readdirSync', 'existsSync', 'ROUTES', 'NETD', "const text = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } }; " + line + ' return online();');
  const says = (n, s) => { writeFileSync(path.join(N, 'route'), route(n)); if (n) state(n, s); return f(readFileSync, () => [], existsSync, path.join(N, 'route'), path.join(N, 'net')); };
  ok(says('wlan0', 'up') === true && says('usb0', 'unknown') === true && says('wlan0', 'down') === false && says('docker0', 'up') === false && says('', '') === false, 'online: Wi-Fi up yes, a cable yes, a card that is down no, docker no, nothing no'); }
// (28 Dec 2026) THE BATTERY IN /status IS THE CONSOLE'S OWN: a wireless pad has one too (scope Device), and on a Raspberry Pi, which has none, the menu showed the pad's 100 % as its own
{ const P = mkdtempSync(path.join(os.tmpdir(), 'supply-')), put = (n, o) => { mkdirSync(path.join(P, n), {recursive: true}); for (const [k, v] of Object.entries(o)) writeFileSync(path.join(P, n, k), v + '\n'); };
  const src = readFileSync(L, 'utf8'), at = src.indexOf('function status() {'), end = src.indexOf('hz: 60}; }', at) + 'hz: 60}; }'.length, sh = path.join(P, '..', path.basename(P) + '.mjs');
  writeFileSync(sh, "import {readFileSync, readdirSync} from 'node:fs'; const text = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };\n" + src.slice(at, end) + '\nconsole.log(JSON.stringify(status()));');
  const says = async () => { const c = spawn(process.execPath, [sh], {env: {...process.env, ULTRA_POWER_SUPPLY: P}}); let t = ''; c.stdout.on('data', d => { t += d; }); await new Promise(r => c.on('close', r)); return JSON.parse(t); };
  put('a-pad-battery', {scope: 'Device', type: 'Battery', capacity: 100, status: 'Discharging'}); const none = await says(); ok(none.battery === null && none.plugged === false, 'status: a pad on a console without a battery: no battery at all');
  put('battery', {type: 'Battery', capacity: 42, status: 'Charging'}); const own = await says(); ok(own.battery === 42 && own.plugged === true, "status: the console's own battery, whatever the pad beside it says"); }
// (20 Dec 2026, 0.3.10) the C library's three settings: a game has them, started either way; the menu never, and they can be switched off
{ const libc = (E, id) => [...new Set(E.filter(e => e.id === id && e.m.startsWith('libc ')).map(e => e.m.slice(5)))].join(), ON = '["2","131072","131072"]', NO = '[null,null,null]';
  ok(libc(a.E, 'g1') === ON && libc(b.E, 'g1') === ON, 'a game is started with the memory settings, early or not'); ok(libc(a.E, '_home') === NO && libc(b.E, '_home') === NO, 'the menu is not, before a game or after one');
  process.env.R36_MALLOC = '0'; const c = await trial(false); delete process.env.R36_MALLOC; ok(libc(c.E, 'g1') === NO, 'R36_MALLOC=0: not a game either');
  const M64 = '["2","131072","65536"]'; process.env.R36_MALLOC_64K = '1'; const d = await trial(false); delete process.env.R36_MALLOC_64K; ok(libc(d.E, 'g1') === M64 && libc(d.E, '_home') === NO, 'the 64 KB trial: that game, never the menu');
  process.env.R36_MALLOC_1M = '1'; const m1 = await trial(false); delete process.env.R36_MALLOC_1M; ok(libc(m1.E, 'g1') === '["2","131072","1048576"]' && libc(m1.E, '_home') === NO, 'the 1 MB trial: that game is started with it, never the menu');
  const O = process.env.R36_OS_ROOT = mkdtempSync(path.join(os.tmpdir(), 'osr-')); mkdirSync(O + '/etc/r36', {recursive: true}); mkdirSync(O + '/boot/firmware', {recursive: true}); const ver = v => writeFileSync(O + '/etc/r36/version', 'R36 Games OS for r36-ultra ' + v + '\n'), list = l => writeFileSync(O + '/boot/firmware/r36-malloc64.txt', l);
  ver('0.3.10-TEST4'); list('other\r\ng1\r\n'); ok(libc((await trial(false)).E, 'g1') === M64, 'named in r36-malloc64.txt on a test card: that game'); list('g12\n'); ok(libc((await trial(false)).E, 'g1') === ON, 'another game named: not this one');
  ver('0.3.11'); list('g1\n'); ok(libc((await trial(false)).E, 'g1') === ON, 'not a test card: the list is not read');
  // (24 Dec 2026, game-fence.sh; its own gate is test-game-fence.sh) the file on BOOT asks for the fence on a test card only; this pretend runtime has no save rules, so there the fence cannot be put up and the game must NOT start without it
  writeFileSync(O + '/boot/firmware/r36-game-fence.txt', ''); { const f = await trial(false); ok(f.start && !/fence/.test(f.log), 'r36-game-fence.txt on an ordinary card: not read, the game starts'); }
  ver('0.3.11-TEST1'); for (const e of [false, true]) { const f = await trial(e); ok(!f.start && /fence: could not be put up, so g1 was not started/.test(f.log) && f.back === 2, 'on a test card, the fence cannot be put up' + (e ? ', started beside the menu' : '') + ': the log says so, the game is not started, the menu comes back'); } delete process.env.R36_OS_ROOT;
  const src = readFileSync(L, 'utf8'); for (const g of ['ultra-settings', 'store', 'connect', 'together', 'studio']) ok(new RegExp("OWNAPPS = new Set\\(\\[[^\\]]*'" + g + "'").test(src), 'nor the console\'s own ' + g); }
// NO CLEARING BY THE CLOCK WHILE A GAME PLAYS (26 Dec 2026): --no-memory-reducer for a game on the R36 Ultra, never for the menu, not on an R36S (not measured there), and R36_REDUCER=1 leaves it as it was
{ const D = mkdtempSync(path.join(os.tmpdir(), 'redu-')), red = async (id, door) => { const f = path.join(D, id + '.json'); writeFileSync(f, JSON.stringify({id})); process.env.ULTRA_DEVICE_FILE = f; if (door) process.env.R36_REDUCER = door; const d = await trial(true); delete process.env.ULTRA_DEVICE_FILE; delete process.env.R36_REDUCER;
    const has = who => d.E.filter(e => e.id === who && e.m.startsWith('flags ')).map(e => JSON.parse(e.m.slice(6)).includes('--no-memory-reducer')); return JSON.stringify([has('g1'), has('_home')]); };
  const u = await red('r36ultra'), s = await red('r36s'), off = await red('r36ultra', '1');
  ok(u === '[[true],[false,false]]', 'R36 Ultra: the game has it, the menu before and after it has not: ' + u); ok(s === '[[false],[false,false]]', 'R36S: as before: ' + s); ok(off === '[[false],[false,false]]', 'R36_REDUCER=1: as before: ' + off); }
// DEVKIT (0.3.8): /start?game=g1&dev=<run> takes the run's options from the link's file (ULTRA_DEV_LAUNCH), never the query; a run id
// that does not match gets none; /running says now; /stop ends the game and the menu comes back
{ const R = mkdtempSync(path.join(os.tmpdir(), 'devl-')), EV = path.join(R, 'ev.jsonl'), DL = path.join(R, 'launch.json'); mkdirSync(path.join(R, 'pack')); writeFileSync(EV, '');
  copyFileSync(L, path.join(R, 'pack/launcher.mjs')); copyFileSync(PART, path.join(R, 'pack/catalogue.mjs'));
  writeFileSync(path.join(R, 'ultra-run.mjs'), FAKE); for (const g of ['_home', 'g1']) { mkdirSync(path.join(R, 'games', g), {recursive: true}); writeFileSync(path.join(R, 'games', g, 'ultra-game.json'), '{}'); }
  const port = await freePort(), U = 'http://127.0.0.1:' + port, sl = ms => new Promise(r => setTimeout(r, ms));
  const p = spawn(process.execPath, [path.join(R, 'pack/launcher.mjs')], {cwd: R, env: {...process.env, EV, NO_ASK: '1', DEVTEST: '1', ULTRA_LAUNCHER_PORT: String(port), ULTRA_DEV_LAUNCH: DL, ULTRA_EARLY_START: '0'}, stdio: 'inherit'});
  const evs = () => readFileSync(EV, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)), wait = async f => { for (const t0 = Date.now(); Date.now() - t0 < 6000; await sl(50)) if (f(evs())) return true; return false; };
  await wait(E => E.some(e => e.m === 'menu up'));
  writeFileSync(DL, JSON.stringify({id: 'g1', rid: 'R1', args: ['--devrun=/x', '--seed=5'], env: {ZED: '1'}, at: Date.now()}));
  await fetch(U + '/start?game=g1&dev=R1&seed=9'); await wait(E => E.some(e => e.m.startsWith('dev game')));
  const g = JSON.parse(evs().find(e => e.m.startsWith('dev game')).m.slice(9));
  ok(JSON.stringify(g) === JSON.stringify({args: ['--devrun=/x', '--seed=5'], zed: '1'}), 'devkit: the run options and env come from the link file, not the query: ' + JSON.stringify(g));
  ok((await (await fetch(U + '/running')).json()).now === 'g1', 'devkit: /running says now g1');
  await fetch(U + '/stop'); ok(await wait(E => E.filter(e => e.m === 'menu up').length >= 2), 'devkit: /stop ends the game and the menu comes back');
  await fetch(U + '/start?game=g1&dev=WRONG'); await wait(E => E.filter(e => e.m.startsWith('dev game')).length >= 2);
  const g2 = JSON.parse(evs().filter(e => e.m.startsWith('dev game'))[1].m.slice(9)); ok(g2.args.length === 0 && g2.zed === null, 'devkit: a run id that does not match the file gets no options');
  await fetch(U + '/stop'); await sl(200); ok((await (await fetch(U + '/running')).json()).now === '_home', 'devkit: /stop leaves the menu running (now _home)');
  await fetch(U + '/stop'); await sl(300); ok((await (await fetch(U + '/running')).json()).now === '_home', 'devkit: /stop with only the menu up does nothing');
  // A GAME'S YOUNG MEMORY (max-out pass): a game's node gets --max-semi-space-size=16, the menu does not, and R36_SEMI_MB=0 from a devkit run leaves it off
  const flags = id => evs().filter(e => e.id === id && e.m.startsWith('flags ')).map(e => JSON.parse(e.m.slice(6)));
  ok(flags('g1').length >= 2 && flags('g1').every(f => f.includes('--max-semi-space-size=16')), 'a game starts with a 16 MB young generation: ' + JSON.stringify(flags('g1')[0]));
  ok(flags('_home').length >= 1 && flags('_home').every(f => !f.some(x => /semi-space/.test(x))), 'the menu starts as before');
  writeFileSync(DL, JSON.stringify({id: 'g1', rid: 'R3', args: [], env: {R36_SEMI_MB: '0', R36_HEAP_GROW: '200', R36_TRACE_GC: '1'}, at: Date.now()})); const n0 = flags('g1').length;
  await fetch(U + '/start?game=g1&dev=R3'); await wait(() => flags('g1').length > n0);
  ok(flags('g1').length > n0 && JSON.stringify(flags('g1').pop()) === JSON.stringify(['--heap-growing-percent=200', '--trace-gc']), 'devkit tune: semi 0 starts the game at node\'s own size, heap_grow and trace_gc become node flags: ' + JSON.stringify(flags('g1').pop()));
  await fetch(U + '/stop'); await sl(200);
  p.kill('SIGTERM'); await new Promise(r => p.on('exit', r)); }
// A STOP AT ANY MOMENT (28 Dec 2026): right after the start, while the menu closes, as it goes, and in play: the game is gone, the menu is back, and /running names it as left with code 0. A game that does not listen is ended
for (const [ms, deaf] of [[0], [100], [500], [780], [820], [1200], [1200, true]]) { const R = mkdtempSync(path.join(os.tmpdir(), 'stop-')), EV = path.join(R, 'ev.jsonl'); mkdirSync(path.join(R, 'pack')); writeFileSync(EV, ''); copyFileSync(L, path.join(R, 'pack/launcher.mjs')); copyFileSync(PART, path.join(R, 'pack/catalogue.mjs'));
  writeFileSync(path.join(R, 'ultra-run.mjs'), FAKE); for (const g of ['_home', 'g1']) { mkdirSync(path.join(R, 'games', g), {recursive: true}); writeFileSync(path.join(R, 'games', g, 'ultra-game.json'), '{}'); }
  const port = await freePort(), U = 'http://127.0.0.1:' + port, sl = n => new Promise(k => setTimeout(k, n)), p = spawn(process.execPath, [path.join(R, 'pack/launcher.mjs')], {cwd: R, env: {...process.env, EV, NO_ASK: '1', STAYS: deaf ? 'deaf' : '1', R36_STOP_KILL_MS: '1500', ULTRA_LAUNCHER_PORT: String(port)}, stdio: 'inherit'});
  const evs = () => readFileSync(EV, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)), ups = () => evs().filter(e => e.m === 'menu up').length, till = async (f, n) => { for (const t0 = Date.now(); Date.now() - t0 < n && !await f();) await sl(20); };
  await till(() => ups() === 1, 8000); await fetch(U + '/start?game=g1'); await sl(ms); if (ms === 1200) await till(() => evs().some(e => e.m === 'game screen'), 5000); await fetch(U + '/stop'); const t0 = Date.now(); await till(() => ups() === 2, 6000); const back = Date.now() - t0; await sl(700);
  const run = await (await fetch(U + '/running')).json(), alive = [...new Set(evs().filter(e => e.id === 'g1').map(e => e.pid))].filter(x => { try { process.kill(x, 0); return true; } catch { return false; } });
  ok(ups() === 2 && run.now === '_home' && !alive.length && run.left && run.left.game === 'g1' && run.left.code === 0, (deaf ? 'a game that does not listen: ' : '') + 'stop ' + ms + ' ms after the start: the menu is back after ' + back + ' ms, no game is left running ' + JSON.stringify([run.now, run.left, alive.length, ups()]));
  p.kill('SIGTERM'); await new Promise(k => p.on('exit', k)); }
console.log('node start overlapped with the menu closing: ' + (b.gone - b.start) + ' ms; time from asking to the game screen: old ' + (a.screen - a.closing) + ' ms, early ' + (b.screen - b.closing) + ' ms (fake programs)');
console.log('EARLY START TEST', fails ? 'FAILED (' + fails + ')' : 'PASSED'); process.exit(fails ? 1 : 0);
