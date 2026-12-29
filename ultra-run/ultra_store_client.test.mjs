// Checked-against: ultra_store_client.mjs (makeClient, queueAfterQuit, afterQuit, after-quit.json, install, swapIn),
// ultra_update.mjs (checkSigned, CTX.package, ULTRA_TRUST_KEYS). 15 Dec 2026.
// Self-updating games, store-client side, with a local fake store and temp folders (nothing outside os.tmpdir() is touched):
// the after-quit queue survives a restart; after quit the newer version goes on and the game is relaunched; a bad sha in one
// file leaves the old version live and it is still relaunched.   node --test ultra-run/ultra_store_client.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'self-update-test-')), G = 'zz-selfupdate-test';
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
const PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('hex');
const h = b => crypto.createHash('sha256').update(b).digest('hex');
// the store's packages: version -> {files: rel -> bytes, lie: rel whose listed sha is wrong}
const PKGS = {}; let offered = '1.0.0';
const pkg = (v, files, lie) => { PKGS[v] = {files: Object.fromEntries(Object.entries(files).map(([k, t]) => [k, Buffer.from(t)])), lie}; };
function manifest(v) { const p = PKGS[v], files = {};
  for (const [k, b] of Object.entries(p.files)) files[k] = {size: b.length, sha256: k === p.lie ? h(Buffer.from('not this')) : h(b)};
  return JSON.stringify({id: G, version: v, name: 'SELF UPDATE TEST', size: Object.values(p.files).reduce((n, b) => n + b.length, 0), files}); }
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), P = u.pathname.split('/').filter(Boolean).map(decodeURIComponent), j = v => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  if (u.pathname === '/api/catalog') return j({games: [{id: G, name: 'SELF UPDATE TEST', version: offered}], system: null});
  if (P[1] === 'pkgsig') { const m = manifest(P[3]); return j({manifest: m, sig: {alg: 'ed25519', key: PUB, sig: crypto.sign(null, Buffer.concat([Buffer.from('r36games-package-v1\0', 'latin1'), Buffer.from(m)]), privateKey).toString('hex')}}); }
  if (P[1] === 'file') { const b = PKGS[P[3]].files[P.slice(4).join('/')]; if (!b) { r.writeHead(404); return r.end(); } r.writeHead(200); return r.end(b); }
  return j({ok: true}); });
await new Promise(k => srv.listen(0, '127.0.0.1', k));
// (19 Dec: the client ends its address list with r36sgames.com, live since today: "no internet" got an answer from the real site. A test never leaves this computer)
const realFetch = globalThis.fetch; globalThis.fetch = (u, o) => /^https?:\/\/(127\.0\.0\.1|localhost)[:\/]/.test(String(u && u.url || u)) ? realFetch(u, o) : Promise.reject(new TypeError("fetch failed"));
Object.assign(process.env, {ULTRA_STORE_URL: 'http://127.0.0.1:' + srv.address().port, ULTRA_TRUST_KEYS: PUB, ULTRA_STORE_NOPROC: '1', ULTRA_SETTINGS: path.join(T, 'state', 'settings.json')});
const L = {kind: 'ultra', device: 'test-ultra', profile: 'ultra', store: path.join(T, 'store'), site: path.join(T, 'games'), state: path.join(T, 'state'), links: process.platform !== 'win32', release: path.join(T, 'rel'), installedRelease: path.join(T, 'rel', 'INSTALLED.json')};
fs.mkdirSync(L.site, {recursive: true}); fs.mkdirSync(L.state, {recursive: true});
const {makeClient} = await import('./ultra_store_client.mjs');
const logs = [], client = () => makeClient(L, {log: (...a) => logs.push(a.join(' '))});
const live = rel => fs.readFileSync(path.join(L.site, G, rel), 'utf8');
const big = 'x'.repeat(50000);

pkg('1.0.0', {'index.mjs': '// game 1.0.0\n', 'big.bin': big});
pkg('1.1.0', {'index.mjs': '// game 1.1.0\n', 'big.bin': big});
pkg('1.2.0', {'index.mjs': '// game 1.2.0\n', 'big.bin': big, 'extra.mjs': '// extra\n'}, 'extra.mjs');

test.after(() => srv.close());

test('first install of the test game', async () => {
  const r = await client().install(G); assert.equal(r.ok, true); assert.equal(live('index.mjs'), '// game 1.0.0\n'); });

test('the after-quit queue is on disk and survives a store client restart', async () => {
  offered = '1.1.0'; const a = client();
  assert.equal((await a.mine(G)).update, true);
  a.queueAfterQuit(G, true);
  const f = JSON.parse(fs.readFileSync(path.join(L.store, 'after-quit.json'), 'utf8'));
  assert.equal(f[G].relaunch, true);
  assert.ok(!fs.existsSync(path.join(L.store, 'after-quit.json.tmp')), 'written by temp then rename');
  const b = client();   // (a restart: a new client from the same folders)
  assert.deepEqual(Object.keys(b.afterQueue()), [G]); });

test('after quit: the newer version goes on (delta) and the game is relaunched', async () => {
  const c = client(), started = [], before = logs.length;
  const done = await c.afterQuit(async g => { started.push(g); });
  assert.deepEqual(done, [G]); assert.deepEqual(started, [G]);
  assert.equal(live('index.mjs'), '// game 1.1.0\n'); assert.equal(c.installed()[G].version, '1.1.0');
  assert.match(logs.slice(before).join('\n'), /1\.0\.0 -> 1\.1\.0 \(0 MB downloaded/);   // (big.bin copied from the installed version)
  assert.deepEqual(c.afterQueue(), {});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(L.store, 'after-quit.json'), 'utf8')), {}); });

test('a bad sha in one file: refused, the old version stays live and is relaunched', async () => {
  offered = '1.2.0'; const c = client(), started = [];
  c.queueAfterQuit(G, true);
  const done = await c.afterQuit(async g => { started.push(g); });
  assert.deepEqual(done, []); assert.deepEqual(started, [G]);
  assert.equal(live('index.mjs'), '// game 1.1.0\n'); assert.equal(c.installed()[G].version, '1.1.0');
  assert.ok(!fs.existsSync(path.join(L.site, G, 'extra.mjs')));
  assert.equal((await c.verify(G)).length, 0, 'the live copy still checks out');
  assert.match(logs.join('\n'), /after-quit update did not happen: checksum differs: extra\.mjs/);
  assert.deepEqual(c.afterQueue(), {}); });

test('the failed version is remembered: not retried, no Update ready, until a newer one is offered', async () => {
  const c = client(), started = [], before = logs.length;
  assert.equal(JSON.parse(fs.readFileSync(path.join(L.store, 'bad-versions.json'), 'utf8'))[G], '1.2.0');
  assert.equal((await c.mine(G)).update, false);
  c.queueAfterQuit(G, true); assert.deepEqual(await c.afterQuit(async g => { started.push(g); }), []);
  assert.deepEqual(started, [G]); assert.match(logs.slice(before).join('\n'), /skipped until a newer version/);
  assert.doesNotMatch(logs.slice(before).join('\n'), /checksum differs/);
  pkg('1.3.0', {'index.mjs': '// game 1.3.0\n', 'big.bin': big}); offered = '1.3.0';
  assert.equal((await c.mine(G)).update, true);
  c.queueAfterQuit(G, true); assert.deepEqual(await c.afterQuit(async () => {}), [G]); assert.equal(live('index.mjs'), '// game 1.3.0\n'); });

// UX Brief 4 (18 Dec): failures say one plain thing; a Remove made on the console is done when its Undo window ends; no internet keeps the list
test('raw stops map to three plain words: no room, no internet, Retry', async () => {
  const {plainError} = await import('./ultra_store_client.mjs');
  for (const m of ['checksum differs: big.bin', 'bad path in package: ../x', 'staged copy differs: a.mjs', 'refused: the signed size differs']) assert.equal(plainError(m), 'retry', m);
  for (const m of ['not enough space: needs 61 MB, 12 MB free', 'ENOSPC: no space left on device']) assert.equal(plainError(m), 'space', m);
  for (const m of ['fetch failed', 'getaddrinfo ENOTFOUND r36sgames.com', 'The operation was aborted due to timeout', 'offline']) assert.equal(plainError(m), 'net', m);
  assert.equal(plainError(''), 'retry'); });
test('Remove on the console: nothing goes before the Undo window ends, then it is done without waiting for a sync', async () => {
  const c = client(); assert.ok(c.installed()[G], 'installed by the tests above');
  c.setRemoving(x => { x[G] = {at: Date.now(), by: 'console'}; }); await c.removeDue();
  assert.ok(c.installed()[G], 'inside the Undo window: still here');
  c.setRemoving(x => { delete x[G]; }); assert.ok(c.installed()[G], 'Undo: still here, nothing lost');
  c.setRemoving(x => { x[G] = {at: Date.now() - 60e3, by: 'account'}; }); await c.removeDue();
  assert.ok(c.installed()[G], 'an account note waits for the next sync');
  c.setRemoving(x => { x[G] = {at: Date.now() - 60e3, by: 'console'}; }); await c.removeDue();
  assert.ok(!c.installed()[G], 'the window is over: removed'); assert.deepEqual(c.removing(), {}); });
test('no internet: the Store keeps the last list it saw (kept on the card for the next start)', async () => {
  const c = client(), on = await c.state(); assert.equal(on.online, true); assert.ok(on.games.some(g => g.id === G));
  assert.ok(fs.existsSync(path.join(L.state, '_catalog.json')), 'the list is kept on the card');
  srv.closeAllConnections(); await new Promise(k => srv.close(k));
  const off = await client().state(); assert.equal(off.online, false); assert.equal(off.saved, true); assert.equal(off.why, 'net', off.error);
  assert.ok(off.games.some(g => g.id === G), 'the saved list, not an empty wall'); });
