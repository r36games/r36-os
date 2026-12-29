// Checked-against: ultra_store_client.mjs (tooBig, hold, isUpdate, state, mine), ultra_fits.mjs, ultra_store_client.test.mjs (the same small store). 24 Dec 2026.
// A newer version that needs more memory than this console has is never found as an update; the same version on a console with the memory is. No list for one console: /etc/r36/games-kept is read by nobody.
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
const PKGS = {}; let offered = '1.0.0', needs = null;
const pkg = (v, files, lie) => { PKGS[v] = {files: Object.fromEntries(Object.entries(files).map(([k, t]) => [k, Buffer.from(t)])), lie}; };
function manifest(v) { const p = PKGS[v], files = {};
  for (const [k, b] of Object.entries(p.files)) files[k] = {size: b.length, sha256: k === p.lie ? h(Buffer.from('not this')) : h(b)};
  return JSON.stringify({id: G, version: v, name: 'SELF UPDATE TEST', size: Object.values(p.files).reduce((n, b) => n + b.length, 0), files}); }
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), P = u.pathname.split('/').filter(Boolean).map(decodeURIComponent), j = v => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  if (u.pathname === '/api/catalog') return j({games: [{id: G, name: 'SELF UPDATE TEST', version: offered, ...(needs ? {memoryMB: needs} : {})}, {id: 'zz-other', name: 'OTHER', version: '1.0.0', ...(needs ? {memoryMB: needs} : {})}], system: null});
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
test.after(() => srv.close());
test('the rule: what a game says it needs against what is there; one that says nothing is not held back', async () => {
  const {fits, memoryNeeded, memoryThere} = await import('./ultra_fits.mjs');
  assert.equal(fits({memoryMB: 856}, 737).ok, false); assert.equal(fits({memoryMB: 727}, 737).ok, true); assert.equal(fits({}, 737).ok, true); assert.equal(fits(null, 737).ok, true); assert.equal(fits({memoryMB: 856}, null).ok, true);
  assert.equal(memoryNeeded({memoryMB: {'r36s': 856, 'r36-ultra': 600}}, 'r36s'), 856); assert.equal(memoryNeeded({memoryMB: {'r36s': 856}}, 'another'), 0); for (const v of ['x', -1, null, NaN, Infinity]) assert.equal(memoryNeeded({memoryMB: v}), 0);
  // BLACKLINE, measured by us and stating nothing: 1.9.30 is held on a console with an R36S's memory, whatever its name; 1.9.19 is not; a later one nobody measured is not taken to need less; what a game states itself counts first
  for (const id of ['blackline', 'blackline-public']) { const at = (version, there = 737) => fits({id, version}, there).ok; assert.deepEqual([at('1.9.19'), at('1.9.30'), at('1.9.33'), at('1.10.0'), at('1.9.25'), at('1.9.3'), at('1.9.30', 3700)], [true, false, false, false, false, true, true], id); }
  assert.equal(fits({id: 'blackline', version: '1.9.40', memoryMB: 700}, 737).ok, true); assert.equal(fits({id: 'heave', version: '1'}, 737).known, false, 'never measured, says nothing: not known, not fine'); assert.equal(fits({id: 'blackline', version: '1.9.19'}, 737).known, true);
  process.env.ULTRA_GAME_MEMORY_MB = '700'; assert.equal(memoryThere(), 700); process.env.ULTRA_GAME_MEMORY_MB = ''; assert.equal(memoryThere(), null); });
test('a figure counts only on the console it was measured on: the R36S one never keeps BLACKLINE off an Ultra', async () => {
  const {fits, measuredMB} = await import('./ultra_fits.mjs'), was = process.env.ULTRA_GAME_CONSOLE, on = (id, f) => { process.env.ULTRA_GAME_CONSOLE = id; try { return f(); } finally { if (was === undefined) delete process.env.ULTRA_GAME_CONSOLE; else process.env.ULTRA_GAME_CONSOLE = was; } };
  for (const id of ['blackline', 'blackline-public']) for (const version of ['1.9.30', '1.9.33', '1.10.0']) {
    const u = on('r36-ultra', () => fits({id, version}, 737)); assert.deepEqual([u.ok, u.known, u.elsewhere], [true, false, 856], id + ' ' + version); assert.equal(on('r36s', () => fits({id, version}, 737)).ok, false); }
  assert.equal(on('r36-ultra', () => fits({id: 'blackline', version: '1.9.33', memoryMB: {'r36-ultra': 800}}, 737)).ok, false, 'its own word for this console still counts');
  const t = {games: {g: {'1.0': {'r36s': 856, 'r36-ultra': 500}, '1.1': 900}}}; assert.deepEqual(['r36s', 'r36-ultra', ''].map(m => [measuredMB('g', '1.0', t, m), measuredMB('g', '1.1', t, m)]), [[856, 900], [500, 500], [856, 900]]); });
test('a newer version is found; one that needs more memory than is here is not, on any console with too little', async () => {
  const f = path.join(T, 'kept'); process.env.R36_GAMES_KEPT = f; fs.writeFileSync(f, G + '\n'); process.env.ULTRA_GAME_MEMORY_MB = '737'; assert.equal((await client().install(G)).ok, true); offered = '1.1.0';
  const seen = async () => { const c = client(), s = await c.state(); return [s.updates, s.games.find(g => g.id === G).update, (await c.mine(G)).update]; };
  assert.deepEqual(await seen(), [1, true, true], 'it says nothing of memory, and the old list for one console is read by nobody');
  needs = 700; assert.deepEqual(await seen(), [1, true, true]);
  needs = 856; assert.deepEqual(await seen(), [0, false, false]);
  process.env.ULTRA_GAME_MEMORY_MB = '3700'; assert.deepEqual(await seen(), [1, true, true], 'the same version on a console with the memory');
  process.env.ULTRA_GAME_MEMORY_MB = '737'; assert.equal(client().installed()[G].version, '1.0.0'); assert.equal(live('index.mjs'), '// game 1.0.0\n'); });
test('a game not on the console yet: the Store does not show one it cannot run', async () => {
  const shown = async () => (await client().state()).games.some(g => g.id === 'zz-other'); needs = 856; assert.equal(await shown(), false); needs = 700; assert.equal(await shown(), true); needs = null; assert.equal(await shown(), true); });
