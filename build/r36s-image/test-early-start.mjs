// Checked-against: overlay/opt/r36/pack/launcher.mjs (FAST GAME START: the game's node starts beside the closing menu with
// ULTRA_AFTER_PID) and the runtime's ultra-run.mjs (it waits for that pid before native.open). 17 Dec 2026, 0.3.7.
// THE EARLY START TEST: the real launcher with a fake ultra-run.mjs. The fake menu asks for a game, then takes 800 ms to close; the
// fake game notes when it started and, as ultra-run.mjs does, takes "the screen" only once ULTRA_AFTER_PID has gone.
//   node build/r36s-image/test-early-start.mjs        exit 1 on any failure
import {mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, existsSync} from 'node:fs';
import {spawn} from 'node:child_process'; import path from 'node:path'; import os from 'node:os'; import net from 'node:net';
const HERE = path.dirname(new URL(import.meta.url).pathname), L = path.join(HERE, 'overlay/opt/r36/pack/launcher.mjs');
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const FAKE = `import {appendFileSync} from 'node:fs'; const ev = process.env.EV, id = process.argv[2], t = () => Date.now();
const note = m => appendFileSync(ev, JSON.stringify({id, m, at: t(), pid: process.pid}) + '\\n');
note('flags ' + JSON.stringify(process.execArgv)); note('libc ' + JSON.stringify(['MALLOC_ARENA_MAX', 'MALLOC_TRIM_THRESHOLD_', 'MALLOC_MMAP_THRESHOLD_'].map(k => process.env[k] || null)));
if (id === '_home') { note('menu up'); let asked = 0;
  if (!process.env.NO_ASK) setTimeout(() => { asked = 1; fetch('http://127.0.0.1:' + process.env.ULTRA_LAUNCHER_PORT + '/start?game=g1').catch(() => {}); }, 300);
  process.on('SIGTERM', () => { note('menu closing'); setTimeout(() => { note('menu gone'); process.exit(0); }, 800); });
  setInterval(() => {}, 1000); }
else if (process.env.DEVTEST) { note('dev game ' + JSON.stringify({args: process.argv.slice(3).filter(a => !/^--(site|server)=/.test(a)), zed: process.env.ZED || null})); setInterval(() => {}, 1000); }
else if (process.env.DIES) process.kill(process.pid, 'SIGUSR2');
else { note('game node started' + (process.env.ULTRA_AFTER_PID ? ' early' : ''));
  const pid = +process.env.ULTRA_AFTER_PID || 0; const gone = () => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
  const t0 = t(); while (pid > 1 && !gone() && t() - t0 < 15e3) await new Promise(r => setTimeout(r, 4));
  note('game screen'); setTimeout(() => { note('game ended'); process.exit(0); }, 300); }
`;
let fails = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); fails += !c; };
async function trial(early) {
  const R = mkdtempSync(path.join(os.tmpdir(), 'early-')), EV = path.join(R, 'ev.jsonl'); mkdirSync(path.join(R, 'pack')); writeFileSync(EV, '');
  copyFileSync(L, path.join(R, 'pack/launcher.mjs')); writeFileSync(path.join(R, 'pack/catalogue.mjs'), 'export const makeCatalogue = () => ({serve: () => ({close() {}})});\n');
  writeFileSync(path.join(R, 'ultra-run.mjs'), FAKE); for (const g of ['_home', 'g1']) { mkdirSync(path.join(R, 'games', g), {recursive: true}); writeFileSync(path.join(R, 'games', g, 'ultra-game.json'), '{}'); }
  const port = await freePort(), env = {...process.env, EV, ULTRA_LAUNCHER_PORT: String(port), ULTRA_EARLY_START: early ? '1' : '0'};
  const p = spawn(process.execPath, [path.join(R, 'pack/launcher.mjs')], {cwd: R, env, stdio: 'inherit'});
  const evs = () => readFileSync(EV, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  for (const t0 = Date.now(); Date.now() - t0 < 8000 && evs().filter(e => e.m === 'menu up').length < 2;) await new Promise(r => setTimeout(r, 50));
  p.kill('SIGTERM'); await new Promise(r => p.on('exit', r));
  const E = evs(), at = m => (E.find(e => e.m.startsWith(m)) || {}).at, log = existsSync(path.join(R, 'log.txt')) ? readFileSync(path.join(R, 'log.txt'), 'utf8') : '';
  return {E, at, log, start: at('game node started'), screen: at('game screen'), gone: at('menu gone'), closing: at('menu closing'), back: E.filter(e => e.m === 'menu up').length, early: (E.find(e => e.m.startsWith('game node started')) || {}).m || ''};
}
const a = await trial(false), b = await trial(true);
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
// (20 Dec 2026, 0.3.10) the C library's three settings: a game has them, started either way; the menu never, and they can be switched off
{ const libc = (E, id) => [...new Set(E.filter(e => e.id === id && e.m.startsWith('libc ')).map(e => e.m.slice(5)))].join(), ON = '["2","131072","131072"]', NO = '[null,null,null]';
  ok(libc(a.E, 'g1') === ON && libc(b.E, 'g1') === ON, 'a game is started with the memory settings, early or not'); ok(libc(a.E, '_home') === NO && libc(b.E, '_home') === NO, 'the menu is not, before a game or after one');
  process.env.R36_MALLOC = '0'; const c = await trial(false); delete process.env.R36_MALLOC; ok(libc(c.E, 'g1') === NO, 'R36_MALLOC=0: not a game either');
  const M64 = '["2","131072","65536"]'; process.env.R36_MALLOC_64K = '1'; const d = await trial(false); delete process.env.R36_MALLOC_64K; ok(libc(d.E, 'g1') === M64 && libc(d.E, '_home') === NO, 'the 64 KB trial: that game, never the menu');
  const O = process.env.R36_OS_ROOT = mkdtempSync(path.join(os.tmpdir(), 'osr-')); mkdirSync(O + '/etc/r36', {recursive: true}); mkdirSync(O + '/boot/firmware', {recursive: true}); const ver = v => writeFileSync(O + '/etc/r36/version', 'R36 Games OS for r36-ultra ' + v + '\n'), list = l => writeFileSync(O + '/boot/firmware/r36-malloc64.txt', l);
  ver('0.3.10-TEST4'); list('other\r\ng1\r\n'); ok(libc((await trial(false)).E, 'g1') === M64, 'named in r36-malloc64.txt on a test card: that game'); list('g12\n'); ok(libc((await trial(false)).E, 'g1') === ON, 'another game named: not this one');
  ver('0.3.11'); list('g1\n'); ok(libc((await trial(false)).E, 'g1') === ON, 'not a test card: the list is not read');
  // (24 Dec 2026, game-fence.sh; its own gate is test-game-fence.sh) the file on BOOT asks for the fence on a test card only; this pretend runtime has no save rules, so there the fence cannot be put up and the game must NOT start without it
  writeFileSync(O + '/boot/firmware/r36-game-fence.txt', ''); { const f = await trial(false); ok(f.start && !/fence/.test(f.log), 'r36-game-fence.txt on an ordinary card: not read, the game starts'); }
  ver('0.3.11-TEST1'); for (const e of [false, true]) { const f = await trial(e); ok(!f.start && /fence: could not be put up, so g1 was not started/.test(f.log) && f.back === 2, 'on a test card, the fence cannot be put up' + (e ? ', started beside the menu' : '') + ': the log says so, the game is not started, the menu comes back'); } delete process.env.R36_OS_ROOT;
  const src = readFileSync(L, 'utf8'); for (const g of ['ultra-settings', 'store', 'connect', 'together', 'studio']) ok(new RegExp("OWNAPPS = new Set\\(\\[[^\\]]*'" + g + "'").test(src), 'nor the console\'s own ' + g); }
// DEVKIT (0.3.8): /start?game=g1&dev=<run> takes the run's options from the link's file (ULTRA_DEV_LAUNCH), never the query; a run id
// that does not match gets none; /running says now; /stop ends the game and the menu comes back
{ const R = mkdtempSync(path.join(os.tmpdir(), 'devl-')), EV = path.join(R, 'ev.jsonl'), DL = path.join(R, 'launch.json'); mkdirSync(path.join(R, 'pack')); writeFileSync(EV, '');
  copyFileSync(L, path.join(R, 'pack/launcher.mjs')); writeFileSync(path.join(R, 'pack/catalogue.mjs'), 'export const makeCatalogue = () => ({serve: () => ({close() {}})});\n');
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
console.log('node start overlapped with the menu closing: ' + (b.gone - b.start) + ' ms; time from asking to the game screen: old ' + (a.screen - a.closing) + ' ms, early ' + (b.screen - b.closing) + ' ms (fake programs)');
console.log('EARLY START TEST', fails ? 'FAILED (' + fails + ')' : 'PASSED'); process.exit(fails ? 1 : 0);
