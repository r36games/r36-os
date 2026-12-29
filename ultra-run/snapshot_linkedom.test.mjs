// Checked-against: vendor/snapshot-entry.cjs (linkedom in the node startup snapshot), ultra-run.mjs (globalThis.__r36linkedom first),
// the OS home.sh (builds the blob on the console, checks globalThis.__r36linkedom, starts node with --snapshot-blob). 18 Dec 2026.
//   node --test snapshot_linkedom.test.mjs
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, existsSync, rmSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os'; import http from 'node:http';
import {spawnSync, spawn} from 'node:child_process';
import {createRequire} from 'node:module';
const HERE = import.meta.dirname, T = mkdtempSync(path.join(os.tmpdir(), 'snap-')), BLOB = path.join(T, 'b.blob');
test('the startup snapshot holds linkedom, and it parses and formats as the required bundle does', {timeout: 120e3}, () => {
  const b = spawnSync(process.execPath, ['--snapshot-blob', BLOB, '--build-snapshot', path.join(HERE, 'vendor', 'snapshot-entry.cjs')], {encoding: 'utf8'});
  assert.equal(b.status, 0, b.stderr.slice(-800)); assert.ok(existsSync(BLOB));
  const probe = 'const L = globalThis.__r36linkedom || require(process.argv[1]); const {document} = L.parseHTML(\'<p style="width:1.5px;opacity:.25">x<b>y</b></p>\');' +
    'const p = document.querySelector("p"); p.style.height = "2.125px"; process.stdout.write(JSON.stringify([!!globalThis.__r36linkedom, p.textContent, p.style.width, p.style.cssText, typeof L.NodeFilter]))';
  const lib = path.join(HERE, 'vendor', 'linkedom.cjs');
  const a = JSON.parse(spawnSync(process.execPath, ['--snapshot-blob', BLOB, '-e', probe, lib], {encoding: 'utf8'}).stdout);
  const r = JSON.parse(spawnSync(process.execPath, ['-e', probe, lib], {encoding: 'utf8'}).stdout);
  assert.equal(a[0], true, 'from the blob'); assert.equal(r[0], false, 'by require');
  assert.deepEqual(a.slice(1), r.slice(1), 'the same document, styles (Intl formatter made at first use) and NodeFilter');
  assert.equal(Intl.NumberFormat.name, 'NumberFormat'); });
test('the home menu starts from the snapshot (NODE_OPTIONS, as home.sh sets it) and is ready', {timeout: 120e3}, async () => {
  const L = {games: [{id: 'duskwing', name: 'DUSKWING', order: 1}], wifi: null, browser: false};
  const s = http.createServer((q, r) => { r.writeHead(200, {'content-type': 'application/json'}); r.end(q.url.startsWith('/menu') ? JSON.stringify(L) : '{}'); });
  await new Promise(k => s.listen(0, '127.0.0.1', k)); const port = s.address().port; writeFileSync(path.join(T, 'settings.json'), '{}');
  const log = await new Promise(res => { let o = ''; const p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(T, 'home'), '--offscreen',
    '--size=640x480', '--hz=60', '--nosound', '--seconds=5', '--query=welcome=0', '--wifistate=off'], {cwd: HERE, env: {...process.env, NODE_OPTIONS: '--snapshot-blob=' + BLOB,
      ULTRA_RUN_PORT: String(port), ULTRA_STORE_PORT: String(port), ULTRA_SETTINGS: path.join(T, 'settings.json'), ULTRA_STATE_ROOT: T, ULTRA_LINK_STATE: '/nonexistent',
      ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
    p.stdout.on('data', d => { o += d; }); p.stderr.on('data', d => { o += d; }); p.on('exit', () => res(o)); });
  s.close(); rmSync(T, {recursive: true, force: true});
  assert.match(log, /\[home\] ready \d+ ms after the program started, \d+ games/, log.slice(-1500)); });
