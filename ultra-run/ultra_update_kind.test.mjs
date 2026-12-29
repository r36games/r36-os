// Checked-against: ultra_update.mjs (updaterKind, isOsCard, osRoot), ultra_store_client.mjs (SYS: the updater it runs). 18 Dec 2026.
// An R36 Games OS card takes the signed OS bundles in any device, the Ultra included (its card has /opt/ultra-device.json); a stock
// Ultra with release slots keeps the slot updater.   node --test ultra-run/ultra_update_kind.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {updaterKind} from './ultra_update.mjs';

const root = files => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ukind-')); for (const f of files) { fs.mkdirSync(path.dirname(path.join(r, f)), {recursive: true}); fs.writeFileSync(path.join(r, f), 'x'); } return r; };
test('the R36 Games OS card in an Ultra takes OS bundles', () => assert.equal(updaterKind(root(['etc/r36/version', 'opt/ultra-device.json'])), 'bundle'));
test('the R36 Games OS card in an R36S takes OS bundles', () => assert.equal(updaterKind(root(['etc/r36/version'])), 'bundle'));
test('a stock Ultra with release slots keeps the slot updater', () => assert.equal(updaterKind(root(['opt/ultra-device.json', 'opt/ultra-release/INSTALLED.json'])), 'system'));
test('the store client chooses by updaterKind, not by the device kind', () => {
  const s = fs.readFileSync(new URL('./ultra_store_client.mjs', import.meta.url), 'utf8');
  assert.match(s, /const SYS = \(updaterKind\(\) === 'bundle' \? makeBundleUpdater : makeSystemUpdater\)/);
  assert.doesNotMatch(s, /L\.kind !== 'ultra' && isOsCard\(\)/); });

// (18 Dec) a two-drive card takes the OS update through slot.sh write into the other drive; nothing on the running drive changes
test('a two-drive card writes the update with slot.sh, not in place', async () => {
  const r = root(['etc/r36/version']); fs.writeFileSync(path.join(r, 'etc/r36/version'), 'R36 Games OS for r36-ultra 0.3.7\n');
  const v = '0.3.7.1-test', st = path.join(r, 'opt/r36-update/stage', v); fs.mkdirSync(path.join(st, 'opt/r36'), {recursive: true});
  fs.writeFileSync(path.join(st, 'opt/r36/new.mjs'), 'x'); fs.writeFileSync(path.join(st, 'READY'), '1');
  const log = path.join(r, 'slot-calls.txt'), sh = path.join(r, 'fake-slot.sh');
  fs.writeFileSync(sh, `echo "$@" >> ${log}; [ "$1" = status ] && echo '{"slots":2}'; exit 0\n`);
  process.env.R36_OS_ROOT = r; process.env.R36_SLOT_SH = sh;
  try { const {makeBundleUpdater} = await import('./ultra_update.mjs?slot=' + Date.now());
    const up = makeBundleUpdater({L: {state: path.join(r, 'state')}, log: () => {}, busy: async () => null, lastBusyAt: () => 0});
    const res = await up.apply(v, 'test');
    assert.equal(res.slot, true);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.ok(calls.includes('write ' + st), 'slot.sh write was given the staged update: ' + calls.join(' | '));
    assert.equal(fs.existsSync(path.join(r, 'opt/r36/new.mjs')), false, 'the running drive was not changed');
    assert.equal(fs.readFileSync(path.join(r, 'etc/r36/version'), 'utf8').trim(), 'R36 Games OS for r36-ultra 0.3.7');
  } finally { delete process.env.R36_OS_ROOT; delete process.env.R36_SLOT_SH; } });

// (19 Dec) every update left its unpacked files in the system it made, until the next had no room. stage/ is tidied at each start
test('nothing of an earlier update stays in stage/, and a download to go on with does', async () => {
  const r = root(['etc/r36/version']), U = path.join(r, 'opt/r36-update'), st = path.join(U, 'stage'), sh = path.join(r, 'fake-slot.sh'); fs.writeFileSync(path.join(r, 'etc/r36/version'), 'R36 Games OS for r36-ultra 0.3.9\n');
  const put = (n, dir) => { const p = path.join(st, n); fs.mkdirSync(dir ? p : path.dirname(p), {recursive: true}); fs.writeFileSync(dir ? path.join(p, 'READY') : p, '1'); };
  put('0.3.9', true); put('0.3.9.manifest.json'); put('0.3.9.manifest.json.sig'); put('0.3.8', true); put('0.4.0.old-1797631131', true); put('undone-0.4.0', true); put('0.3.9.0123456789ab.tar.zst.part');
  put('0.4.1', true); put('0.4.1.manifest.json'); put('0.4.2.0123456789ab.tar.zst.part');
  const outside = path.join(r, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'kept'), '1'); fs.symlinkSync(outside, path.join(st, '0.3.7'));
  fs.writeFileSync(path.join(U, 'BAD.json'), '{}'); fs.writeFileSync(path.join(U, 'LAST.json'), '{"version": "0.3.9"}');
  process.env.R36_OS_ROOT = r; process.env.R36_SLOT_SH = sh;
  try { const {makeBundleUpdater} = await import('./ultra_update.mjs?tidy=' + Date.now()), make = slots => { fs.writeFileSync(sh, `echo '${slots}'\n`); makeBundleUpdater({L: {state: path.join(r, 'state')}, log: () => {}, busy: async () => null, lastBusyAt: () => 0}); };
    make('{"slots":2,"slot":"a","good":"a","try":"b"}'); assert.equal(fs.readdirSync(st).length, 11, 'a trial is open: nothing is touched');
    make('{"slots":2,"slot":"a","good":"a","try":""}'); assert.deepEqual(fs.readdirSync(st).sort(), ['0.4.1', '0.4.1.manifest.json', '0.4.2.0123456789ab.tar.zst.part']);
    assert.ok(fs.existsSync(path.join(outside, 'kept')), 'a link is taken away, not followed'); assert.ok(fs.existsSync(path.join(U, 'BAD.json')) && fs.existsSync(path.join(U, 'LAST.json')), 'the notes stay');
    put('0.3.8', true); make('{"slots":1}'); assert.equal(fs.existsSync(path.join(st, '0.3.8')), false, 'a one-drive card too');
  } finally { delete process.env.R36_OS_ROOT; delete process.env.R36_SLOT_SH; } });

// (19 Dec) a press on Install while the console was looking by itself was dropped, though the screen was told it had started
test('a press during the console\'s own look is acted on after it', async () => {
  const r = root(['etc/r36/version']), sh = path.join(r, 'fake-slot.sh'); fs.writeFileSync(path.join(r, 'etc/r36/version'), 'R36 Games OS for r36-ultra 0.3.9\n'); fs.writeFileSync(sh, `echo '{"slots":2,"slot":"a","good":"a","try":""}'\n`);
  process.env.R36_OS_ROOT = r; process.env.R36_SLOT_SH = sh;
  try { const {makeBundleUpdater} = await import('./ultra_update.mjs?press=' + Date.now()); let asks = 0, open; const gate = new Promise(k => open = k);
    const up = makeBundleUpdater({L: {state: path.join(r, 'state')}, log: () => {}, busy: async () => null, lastBusyAt: () => 0, api: async () => { asks++; if (asks === 1) await gate; throw Object.assign(new Error('none'), {status: 404}); }});
    const own = up.tick(null, false); await new Promise(k => setTimeout(k, 50)); await up.tick(null, true); assert.equal(asks, 1, 'one at a time'); open(); await own; await new Promise(k => setTimeout(k, 300)); assert.equal(asks, 2, 'the press ran after it');
  } finally { delete process.env.R36_OS_ROOT; delete process.env.R36_SLOT_SH; } });
