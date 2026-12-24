// Checked-against: overlay pack/launcher.mjs (games(), /start, watch()), test-held-button.py (a stand-in runtime). 24 Dec 2026.
// TWO PLAIN FILES ON THE BOOT DRIVE: r36-games-off.txt (a game not shown and not started) and r36-watch.txt (its lowest memory and highest heat, written down). Without them nothing changes and nothing is written.
//   R36_RUNTIME=<ultra-run folder> node build/r36s-image/test-boot-files.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawn} from 'node:child_process'; import assert from 'node:assert/strict';
const RT = path.resolve(process.env.R36_RUNTIME || '.'), PACK = path.join(import.meta.dirname, 'overlay/opt/r36/pack'), W = fs.mkdtempSync(path.join(os.tmpdir(), 'offtest-')), H = W + '/r36', B = W + '/boot', wait = ms => new Promise(r => setTimeout(r, ms)), PORT = 18982;
fs.mkdirSync(H + '/games', {recursive: true}); fs.mkdirSync(B); fs.mkdirSync(W + '/run'); fs.cpSync(PACK, H + '/pack', {recursive: true}); fs.cpSync(RT + '/settings', H + '/settings', {recursive: true});
for (const f of fs.readdirSync(RT)) if (/^ultra_.*\.mjs$/.test(f)) fs.copyFileSync(RT + '/' + f, H + '/' + f);
// a stand-in for the runtime: the menu and every game are a program that waits
fs.writeFileSync(H + '/ultra-run.mjs', "setInterval(() => {}, 1000); process.on('SIGTERM', () => process.exit(0));\n");
for (const g of ['_home', 'alpha', 'beta']) { fs.mkdirSync(H + '/games/' + g); fs.writeFileSync(H + '/games/' + g + '/ultra-game.json', JSON.stringify({name: g, version: '1', rating: 'everyone', kidSafe: true, ...(g === '_home' ? {home: true} : {})})); }
const mem = W + '/mem', setMem = mb => fs.writeFileSync(mem, 'MemAvailable: ' + mb * 1024 + ' kB\n'); setMem(700);
const p = spawn(process.execPath, [H + '/pack/launcher.mjs'], {env: {...process.env, ULTRA_LAUNCHER_PORT: String(PORT), R36_BOOT: B, R36_WATCHED: W + '/var', R36_WATCH_SECS: '12', R36_WATCH_COPY_MS: '300', R36_BG_RUN: W + '/run', R36_BG_MEMINFO: mem}, stdio: 'inherit'});
const get = async u => (await fetch('http://127.0.0.1:' + PORT + u)).json(), names = async () => (await get('/menu')).games.map(g => g.id), rep = () => { try { return fs.readFileSync(B + '/r36-reports/watched-alpha.txt', 'utf8'); } catch { return ''; } };
try { for (let i = 0; i < 40; i++) { try { await get('/menu'); break; } catch { await wait(250); } }
  assert.deepEqual(await names(), ['alpha', 'beta']); console.log('ok  no files: both games are there');
  await get('/start?game=alpha'); await wait(2500); assert.equal((await get('/running')).now, 'alpha'); await get('/stop'); await wait(2000); assert.equal(fs.existsSync(B + '/r36-reports'), false); console.log('ok  no files: nothing measured or written');
  fs.writeFileSync(B + '/r36-games-off.txt', 'beta\r\n'); assert.deepEqual(await names(), ['alpha']); assert.equal((await get('/start?game=beta')).why, 'off'); await wait(1500); assert.notEqual((await get('/running')).now, 'beta'); console.log('ok  off: not in the menu, does not start');
  fs.writeFileSync(B + '/r36-watch.txt', 'alpha\r\n'); await get('/start?game=alpha'); await wait(1500); setMem(123); await wait(1300); setMem(400); await wait(1000); assert.equal(fs.existsSync(B + '/r36-reports'), false, 'BOOT is not written while the game runs'); assert.match(fs.readFileSync(W + '/var/watched-alpha.txt', 'utf8'), /lowest free 123 MB.*still running/); await get('/stop'); await wait(2000);
  assert.match(rep(), /^alpha: \d+ s, free when pressed 700 MB, lowest free 123 MB at \d+ s, hottest .* closed\n$/); console.log('ok  watched: ' + rep().trim());
  await get('/start?game=alpha'); await wait(1500); fs.writeFileSync(W + '/run/r36-memory-ended', JSON.stringify({game: 'alpha', free: 20, why: 'low'})); await get('/stop'); await wait(2000); assert.match(rep().split('\n')[1], /ENDED FOR MEMORY$/); console.log('ok  ended for memory is said, the first line is kept');
  await get('/start?game=alpha'); await wait(11000); const l3 = fs.readFileSync(W + '/var/watched-alpha.txt', 'utf8'), at3 = fs.statSync(W + '/var/watched-alpha.txt').mtimeMs; assert.match(l3, /the watch is over\n$/); await wait(2500); assert.equal(fs.statSync(W + '/var/watched-alpha.txt').mtimeMs, at3); await get('/stop'); await wait(2000); assert.equal(rep(), l3);
  await get('/start?game=alpha'); await wait(2500); await get('/stop'); await wait(1500); assert.equal(rep(), l3); console.log('ok  after the set time of play nothing more is written, and a new start is not watched');
  fs.unlinkSync(B + '/r36-games-off.txt'); assert.deepEqual(await names(), ['alpha', 'beta']); console.log('ok  the file gone: the game is back');
} finally { p.kill('SIGTERM'); }
console.log('boot files: PASS'); process.exit(0);
