// Checked-against: ultra_store_client.mjs, ultra_mygames.mjs (pull), ultra_fits.mjs, ultra_store_kept.test.mjs (its small store is taken as it is). 24 Dec 2026.
// A version that needs more memory than this console has goes on by NO way: each way is tried first on a console with the memory (it goes on: the way is real), then on one without (it does not, and says so),
// with the need said in the Store's list, in the signed package, or only in the game's own file.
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
const PKGS = {}; let offered = '1.0.0', says = 'list';
const pkg = (v, files, lie) => { PKGS[v] = {files: Object.fromEntries(Object.entries(files).map(([k, t]) => [k, Buffer.from(t)])), lie}; };
function manifest(v) { const p = PKGS[v], files = {};
  for (const [k, b] of Object.entries(p.files)) files[k] = {size: b.length, sha256: k === p.lie ? h(Buffer.from('not this')) : h(b)};
  return JSON.stringify({id: G, version: v, ...(says === 'package' && v === '1.1.0' ? {memoryMB: 856} : {}), name: 'SELF UPDATE TEST', size: Object.values(p.files).reduce((n, b) => n + b.length, 0), files}); }
const srv = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), P = u.pathname.split('/').filter(Boolean).map(decodeURIComponent), j = v => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  if (u.pathname === '/api/catalog') return j({games: [{id: G, name: 'SELF UPDATE TEST', version: offered, ...(says === 'list' && offered === '1.1.0' ? {memoryMB: 856} : {})}], system: null});
  if (P[1] === 'pkgsig') { const m = manifest(P[3]); return j({manifest: m, sig: {alg: 'ed25519', key: PUB, sig: crypto.sign(null, Buffer.concat([Buffer.from('r36games-package-v1\0', 'latin1'), Buffer.from(m)]), privateKey).toString('hex')}}); }
  if (P[1] === 'file') { const b = PKGS[P[3]].files[P.slice(4).join('/')]; if (!b) { r.writeHead(404); return r.end(); } r.writeHead(200); return r.end(b); }
  if (P[1] === 'share') return j({manifest: manifest(offered), sig: null});
  return j({ok: true}); });
await new Promise(k => srv.listen(0, '127.0.0.1', k));
// (19 Dec: the client ends its address list with r36sgames.com, live since today: "no internet" got an answer from the real site. A test never leaves this computer)
const realFetch = globalThis.fetch; globalThis.fetch = (u, o) => /^https?:\/\/(127\.0\.0\.1|localhost)[:\/]/.test(String(u && u.url || u)) ? realFetch(u, o) : Promise.reject(new TypeError("fetch failed"));
Object.assign(process.env, {ULTRA_STORE_URL: 'http://127.0.0.1:' + srv.address().port, ULTRA_TRUST_KEYS: PUB, ULTRA_STORE_NOPROC: '1', ULTRA_SETTINGS: path.join(T, 'state', 'settings.json')});
const L = {kind: 'ultra', device: 'test-ultra', profile: 'ultra', store: path.join(T, 'store'), site: path.join(T, 'games'), state: path.join(T, 'state'), links: process.platform !== 'win32', release: path.join(T, 'rel'), installedRelease: path.join(T, 'rel', 'INSTALLED.json')};
fs.mkdirSync(L.site, {recursive: true}); fs.mkdirSync(L.state, {recursive: true});
const {makeClient} = await import('./ultra_store_client.mjs');
fs.writeFileSync(path.join(T, 'state', '_mygames.json'), '{}'); const logs = [], client = () => makeClient(L, {log: (...a) => logs.push(a.join(' '))});
const live = rel => fs.readFileSync(path.join(L.site, G, rel), 'utf8');
const big = 'x'.repeat(50000);
pkg('1.0.0', {'index.mjs': '// game 1.0.0\n', 'ultra-game.json': '{"id":"zz-selfupdate-test","name":"KEEP ME","version":"1.0.0"}'}); pkg('1.1.0', {'index.mjs': '// game 1.1.0\n', 'ultra-game.json': '{"id":"zz-selfupdate-test","name":"KEEP ME","version":"1.1.0"}'});
const own = big => pkg('1.1.0', {'index.mjs': '// game 1.1.0\n', 'ultra-game.json': JSON.stringify({id: G, name: 'KEEP ME', version: '1.1.0', ...(big ? {memoryMB: 856} : {})})}); own(false);
test.after(() => srv.close()); const small = on => { process.env.ULTRA_GAME_MEMORY_MB = on ? '737' : '3700'; }, at = () => live('index.mjs').trim(), back = async () => { small(false); offered = '1.0.0'; fs.rmSync(path.join(T, 'state', '_mygames.json'), {force: true}); fs.rmSync(path.join(T, 'store', 'held.json'), {force: true}); await client().install(G); offered = '1.1.0'; assert.equal(at(), '// game 1.0.0'); };
const rjs = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
const tell = async f => { try { const r = await f(); return r; } catch (e) { return 'said: ' + e.message; } };
const ways = {
  'the Store, an update pressed': c => c.install(G), 'the Store, an update by itself': c => c.install(G, 'auto-update'),
  'the live line, the game not open': async c => { c.mygames; const r = await c.mygames.pull({id: G, version: '1.1.0'}); return r; },
  'after the close of play (a new version of the open game)': async c => { try { c.queueAfterQuit(G, true); } finally { await c.afterQuit(async () => {}); } } };
const NO = /said: .* needs more memory than this console has/;
for (const s of ['list', 'package', 'file']) for (const [n, go] of Object.entries(ways)) test(n + ' (said in the ' + s + ')', async () => { says = s; own(s === 'file');
  await back(); await tell(() => go(client())); assert.equal(at(), '// game 1.1.0', 'with the memory there this way does put the newer one on');
  await back(); small(true); const said = await tell(() => go(client())); assert.equal(at(), '// game 1.0.0', 'too big: ' + said);
  assert.equal((rjs(path.join(T, 'state', '_mygames.json')).games || {})[G], undefined, 'no failed tile');
  assert.equal(client().installed()[G].version, '1.0.0'); assert.equal((await client().mine(G)).update, false, 'and it is not offered again'); });
test('found out only from the files: said once, not fetched again; the version after it is a new question', async () => { says = 'file'; own(true); await back(); small(true);
  assert.match(await tell(() => client().install(G)), NO); assert.equal((await client().state()).updates, 0); pkg('1.2.0', {'index.mjs': '// game 1.2.0\n', 'ultra-game.json': '{"id":"zz-selfupdate-test","name":"KEEP ME","version":"1.2.0","memoryMB":700}'}); offered = '1.2.0';
  assert.equal((await client().state()).updates, 1); assert.equal((await client().install(G)).ok, true); assert.equal(at(), '// game 1.2.0'); });
test('the open game: no "new version ready", nothing waits for its close', async () => { says = 'list'; own(false); await back(); small(true); const c = makeClient(L, {log: () => {}, running: async () => G}); await c.state(); assert.equal(await c.mygames.pull({id: G, version: '1.1.0'}), 'kept'); assert.deepEqual(c.afterQueue(), {}); assert.equal(fs.existsSync(path.join(T, 'state', '_reload.json')), false); });
test('every signed package goes through the one door that asks, before a file of it is fetched and again before it goes live', () => {
  const src = fs.readFileSync(new URL('./ultra_store_client.mjs', import.meta.url), 'utf8'), body = src.slice(src.indexOf('async function installSigned('), src.indexOf('async function swapIn(')), first = body.indexOf('hold(g, pkg.version, pkg)'), last = body.lastIndexOf('hold(g, pkg.version, rj('), get = body.search(/steady\(|fetchFile\(|stage/);
  assert.ok(first > 0 && last > first, 'asked twice'); assert.ok(body.indexOf('swapIn(') < 0 || last < body.indexOf('swapIn('), 'before it goes live'); assert.ok(get < 0 || first < body.indexOf('steady({download'), 'before the download'); });
