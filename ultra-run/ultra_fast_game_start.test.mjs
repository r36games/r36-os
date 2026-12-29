// Checked-against: ultra-run.mjs (FAST GAME START: with ULTRA_AFTER_PID it loads everything, then waits for that program to go before
// native.open) and the OS's pack/launcher.mjs, which starts a game's node beside the closing menu. 17 Dec 2026, 0.3.7.
//   node --test ultra_fast_game_start.test.mjs
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {spawn} from 'node:child_process';
const HERE = import.meta.dirname;
const run = (env, secs = 2) => new Promise(res => { const st = mkdtempSync(path.join(os.tmpdir(), 'fastgame-')); writeFileSync(path.join(st, 'settings.json'), '{}');
  const t0 = Date.now(), p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=640x480',
    '--nosound', '--seconds=' + secs, '--query=welcome=0', '--wifistate=off'], {cwd: HERE, env: {...process.env, ULTRA_RUN_PORT: '9', ULTRA_STORE_PORT: '9', ULTRA_SETTINGS: path.join(st, 'settings.json'),
      ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: '', ...env}});
  let log = ''; p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; }); p.on('exit', code => res({log, code, ms: Date.now() - t0})); });
test('a game started beside the closing menu waits for it before the screen, and loads meanwhile', {timeout: 120e3}, async () => {
  const hold = spawn('sleep', ['3']), t0 = Date.now(), r = await run({ULTRA_AFTER_PID: String(hold.pid)});
  const m = /fast start: loaded beside the closing menu, waited (\d+) ms/.exec(r.log); assert.ok(m, 'the wait line\n' + r.log.slice(-1500));
  const waited = +m[1], loadMs = 3000 - waited;
  assert.ok(waited > 300 && waited < 3300, 'it waited for the menu (the 3 s holder), ' + waited + ' ms');
  assert.match(r.log, /\[home\] ready|playing/, 'it went on to draw once the holder had gone');
  console.log('# loaded for ' + loadMs + ' ms beside a 3 s close, then waited ' + waited + ' ms');
  hold.kill();
});
test('no ULTRA_AFTER_PID: no wait line, as before', {timeout: 120e3}, async () => {
  const r = await run({}); assert.doesNotMatch(r.log, /fast start: loaded beside/); assert.match(r.log, /\[home\] ready|playing/);
});
test('a pid that has already gone: no wait at all', {timeout: 120e3}, async () => {
  const p = spawn('true'); await new Promise(r => p.on('exit', r)); await new Promise(r => setTimeout(r, 100));
  const r = await run({ULTRA_AFTER_PID: String(p.pid)}); const m = /waited (\d+) ms/.exec(r.log); assert.ok(m && +m[1] < 50, 'no wait: ' + (m && m[1]));
});
