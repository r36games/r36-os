// Checked-against: ultra_watchdog.mjs (startWatchdog), ultra_children.mjs (run, the helpers it kills), ultra-run.mjs tick() (beat()
// every tick, restart = setTimeout(tick)). A fake program with a 16 ms frame loop and a helper (sleep 100) is stalled four ways:
// a 7 s block (helper killed, loop back, no exit), a 15 s block (exits non-zero, the launcher starts the menu again), a loop that
// stopped while the thread lives (started again), and a SIGSTOP of 7 s, as when the menu is parked behind a game (not a stall).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const prog = how => `
import {startWatchdog} from '${path.join(HERE, 'ultra_watchdog.mjs')}';
import {run, live, groupAlive} from '${path.join(HERE, 'ultra_children.mjs')}';
let on = true, ticks = 0; const tick = () => { if (!on) return; ticks++; WD.beat(); setTimeout(tick, 16); };
const WD = startWatchdog({name: 'fake', log: (...a) => console.log('[ultra-run]', ...a), restart: () => { on = true; setTimeout(tick, 0); }});
setTimeout(tick, 0); run('sleep', ['100'], {timeoutMs: 60000}); const helper = live()[0];
setTimeout(() => { const how = '${how}'; console.log('stall ' + how);
  if (how.startsWith('block')) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, +how.slice(5)); const t0 = ticks; setTimeout(() => { console.log('unblocked helper alive ' + groupAlive(helper) + ' ticks after ' + (ticks - t0)); process.exit(0); }, 1000);   /* (a killed helper is reaped once the thread runs again) */ }
  else if (how === 'chain') { on = false; setTimeout(() => { console.log('ticks ' + ticks + ' helper alive ' + groupAlive(helper)); process.exit(0); }, 8000); }
  else { console.log('pid ' + process.pid); setTimeout(() => { console.log('helper alive ' + groupAlive(helper)); process.exit(0); }, 9000); } }, 1000);
`;
const runProg = (how, onLine = () => {}) => new Promise(res => { const ch = spawn(process.execPath, ['--input-type=module', '-e', prog(how)], {stdio: ['ignore', 'pipe', 'pipe']}); let out = '';
  ch.stdout.on('data', d => { out += d; for (const l of String(d).split('\n')) onLine(l, ch); }); ch.stderr.on('data', d => { out += d; });
  ch.on('exit', (code, signal) => res({code, signal, out})); });

test('a 7 s stall: logged, the helper killed, the loop comes back, no exit', async () => {
  const r = await runProg('block7000');
  assert.equal(r.code, 0, r.out); assert.match(r.out, /watchdog: fake frame loop stalled: no frame tick for \d+ ms; ended 1 helper/);
  assert.match(r.out, /unblocked helper alive false ticks after [1-9]\d/); assert.match(r.out, /frame loop back after/); assert.doesNotMatch(r.out, /still stalled/);
});
test('a 15 s stall: exits non-zero so the launcher starts the menu again', async () => {
  const t0 = Date.now(), r = await runProg('block15000');
  assert.equal(r.signal, 'SIGKILL', r.out); assert.match(r.out, /still stalled after \d+ ms: exits non-zero/); assert.ok(Date.now() - t0 < 15000, 'it did not wait for the block');
});
test('a loop that stopped while the program lives: the helper killed, the loop started again', async () => {
  const r = await runProg('chain');
  assert.equal(r.code, 0, r.out); assert.match(r.out, /watchdog: fake frame loop stopped for \d+ ms; ended \d+ helper\(s\); loop started again/); assert.match(r.out, /helper alive false/);
});
test('the menu parked behind a game (SIGSTOP 7 s, then SIGCONT) is not a stall', async () => {
  const r = await runProg('stop', (l, ch) => { if (/^pid \d+/.test(l)) { process.kill(ch.pid, 'SIGSTOP'); setTimeout(() => process.kill(ch.pid, 'SIGCONT'), 7000); } });
  assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /stalled|stopped for/); assert.match(r.out, /helper alive true/);
});
