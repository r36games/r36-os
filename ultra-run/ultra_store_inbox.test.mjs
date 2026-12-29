// Checked-against: ultra_store_client.mjs (inbox, receive, installSigned, unit, /store/new sent), ultra_account.mjs (siteAuth, siteStart),
// the site's api/account/[action].js on account-platform-20261215 (inbox.json, received.json, mine.json, pair/start {name, model}). 15 Dec 2026.
// Send to my R36 with a local fake site and temp folders (nothing outside os.tmpdir() is touched):
// signed items (site key, manifest = item, this console) of every kind install and are marked received; a bad sha, a rogue
// key, an altered item, another console or an unsigned store package are refused and not marked; 503 (not signing) is quiet;
// the door off (404) is quiet and waits 30 minutes; the unit code comes from the file, then the account, then the cache.
//   node --test ultra-run/ultra_store_inbox.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'store-inbox-test-')), G = 'zz-sent-test';
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
const PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('hex');
const h = b => crypto.createHash('sha256').update(b).digest('hex');
const DEV = 'dev1abc', TOKEN = Buffer.from(JSON.stringify({v: DEV, a: 'acct', k: 'dev'})).toString('base64url') + '.' + crypto.randomBytes(8).toString('base64url');
// the website's store key: signs the exact manifest string, no prefix, base64 (api/account/[action].js send())
const site = crypto.generateKeyPairSync('ed25519'), SITE_PUB = site.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('hex');
const rogue = crypto.generateKeyPairSync('ed25519');
// a stored zip (method 0), enough for the console's reader
function zip(files) { const parts = [], cen = []; let off = 0;
  for (const [name, data0] of Object.entries(files)) { const data = Buffer.from(data0), n = Buffer.from(name), lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, n, data); cen.push(ch, n); off += 30 + n.length + data.length; }
  const c = Buffer.concat(cen), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(c.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, c, end]); }

// the package: files and its signed manifest, served beside each other under /pkg/
const FILES = {'index.mjs': Buffer.from('// sent game\n'), 'ultra-game.json': Buffer.from('{"name":"SENT TEST"}'), 'art/cover.png': Buffer.from('png')};
const man = JSON.stringify({id: G, version: '1.0.0', name: 'SENT TEST', size: 16, files: Object.fromEntries(Object.entries(FILES).map(([k, b]) => [k, {size: b.length, sha256: h(b)}]))});
const signed = Buffer.from(JSON.stringify({manifest: man, sig: {alg: 'ed25519', key: PUB, sig: crypto.sign(null, Buffer.concat([Buffer.from('r36games-package-v1\0', 'latin1'), Buffer.from(man)]), privateKey).toString('hex')}}));
const unsigned = Buffer.from(JSON.stringify({manifest: man.replace(G, 'zz-unsigned'), sig: null}));
const asset = Buffer.from('glTF-model-bytes');
const broken = zip({'x/index.html': 'x'.repeat(40)}); broken.writeUInt16LE(8, broken.length - 22 - 58 + 10);   // (says it is packed, and is not)
const BLOBS = {'/b/broken.zip': broken, '/pkg/game.json': signed, '/u/unsigned.json': unsigned, '/a/crate.glb': asset, '/a/bad.glb': asset,
  '/b/maze.zip': zip({'maze/index.html': '<html></html>', 'maze/ultra-game.json': '{"name":"MAZE RUN"}', 'maze/main.mjs': '// maze\n'}),
  '/c/props.zip': zip({'barrel.glb': 'glb1', 'tex/wood.png': 'png1'})};

// THE OWNER'S OWN GAME (18 Dec): the site's package door (api/account/[action].js pkgFor): the Store package shape, signed by the site
// key over the exact manifest string, base64, and an address for every file (content addressed: an unchanged file keeps its address)
const MINEFILES = {}, MINE = {}, mineGets = [];
function minePkg(g, v, files, key = site.privateKey) {
  const list = {}, urls = {}; let size = 0;
  for (const [rel, b0] of Object.entries(files)) { const b = Buffer.from(b0), sha = h(b); MINEFILES[sha] = b; list[rel] = {sha256: sha, size: b.length}; urls[rel] = 'http://SITE/m/' + sha; size += b.length; }
  const manifest = JSON.stringify({id: g, version: v, name: g, size, files: list, by: 'site'});
  return {manifest, sig: crypto.sign(null, Buffer.from(manifest), key).toString('base64'), urls}; }
let hiccup = 0, door = true, signing = true, items = [], mine = {code: 'ACDEF-HJKMN', product: 'R36 Ultra', warranty: {from: '2026-12-01', to: '2027-12-01', order: 'R-1'}}, mineUp = true;
const received = [], authSeen = [], PUBS = [];
const statusPosts = [];   // per-console status (17 Dec): what the console told the site
const srv = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x'), j = (c, v) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  let body = ''; for await (const c of q) body += c;
  if (u.pathname.startsWith('/api/')) { authSeen.push(q.headers.authorization === 'Bearer ' + TOKEN);
    if (!door) return j(404, {error: 'not found'});
    if (u.pathname === '/api/account/inbox.json') return signing ? j(200, {items}) : j(503, {error: 'Sending is not set up'});
    if (u.pathname === '/api/account/received.json') { const id = JSON.parse(body).id; received.push(id); items = items.filter(x => x.id !== id); return j(200, {ok: true}); }
    if (u.pathname === '/api/account/status.json') { statusPosts.push(JSON.parse(body)); return j(200, {ok: true, lastSeen: new Date().toISOString()}); }
    if (u.pathname === '/api/account/mine.json') return mineUp ? j(200, mine) : j(500, {});
    if (u.pathname === '/api/pair/start') return j(200, {got: JSON.parse(body)});
    { const m = /^\/api\/v1\/games\/([\w.-]+)\/publish$/.exec(u.pathname); if (m && q.method === 'POST') { PUBS.push(m[1]); return j(403, {error: 'A console can\'t do that. Use r36sgames.com or the R36 Games app.'}); } }
    if (u.pathname === '/api/account/pkg.json') { const g = u.searchParams.get('game'); return MINE[g] ? j(200, MINE[g]) : j(404, {error: 'No such game in this account.'}); }
    return j(404, {}); }
  if (u.pathname.startsWith('/m/')) { const b = MINEFILES[decodeURIComponent(u.pathname.slice(3))]; mineGets.push(decodeURIComponent(u.pathname.slice(3))); if (!b) { r.writeHead(404); return r.end(); } r.writeHead(200); return r.end(b); }
  const p = u.pathname.startsWith('/pkg/') && u.pathname !== '/pkg/game.json' ? FILES[decodeURIComponent(u.pathname.slice(5))] : BLOBS[u.pathname];
  if (hiccup > 0) { hiccup--; r.writeHead(503); return r.end(); } if (!p) { r.writeHead(404); return r.end(); } r.writeHead(200); r.end(p); });
await new Promise(k => srv.listen(0, '127.0.0.1', k));
const SITE = 'http://127.0.0.1:' + srv.address().port;
// an inbox item as the site makes it: the manifest fields, the manifest string and its signature; over changes the item after signing
const item = (id, p, kind, {over = {}, signed = {}, key = site.privateKey} = {}) => { const m = Object.assign({id, kind, name: id.toUpperCase(), url: SITE + p, bytes: BLOBS[p].length, sha256: h(BLOBS[p]), device: DEV, sentAt: new Date().toISOString()}, signed);
  const manifest = JSON.stringify(m); return Object.assign({}, m, {manifest, sig: crypto.sign(null, Buffer.from(manifest), key).toString('base64')}, over); };

fs.mkdirSync(path.join(T, 'state'), {recursive: true});
fs.writeFileSync(path.join(T, 'state', '_account.json'), JSON.stringify({site: {base: SITE, token: TOKEN}}));
Object.assign(process.env, {ULTRA_ACCOUNT_FILE: path.join(T, 'state', '_account.json'), ULTRA_STORE_URL: 'http://127.0.0.1:9', ULTRA_TRUST_KEYS: PUB, ULTRA_SITE_KEYS: SITE_PUB, ULTRA_STORE_NOPROC: '1',
  ULTRA_SETTINGS: path.join(T, 'state', 'settings.json'), ULTRA_NET_METERED: '0', ULTRA_POWER_DIR: path.join(T, 'nopower'), ULTRA_LIBRARY_DIR: path.join(T, 'library'), ULTRA_UNIT_FILE: path.join(T, 'boot', 'unit.json')});
const L = {kind: 'ultra', device: 'test-ultra', profile: 'ultra', store: path.join(T, 'store'), site: path.join(T, 'games'), state: path.join(T, 'state'), links: process.platform !== 'win32', release: path.join(T, 'rel'), installedRelease: path.join(T, 'rel', 'INSTALLED.json')};
fs.mkdirSync(L.site, {recursive: true});
const {makeClient} = await import('./ultra_store_client.mjs');
const {siteStart} = await import('./ultra_account.mjs');
const logs = [], client = () => makeClient(L, {log: (...a) => logs.push(a.join(' '))});

test.after(() => srv.close());

test('signed items: a store game, an asset, a builder game folder and a community asset pack install, then are marked received', async () => {
  items = [item('aaaaaa01', '/pkg/game.json', 'game'), item('aaaaaa02', '/a/crate.glb', 'community'), item('aaaaaa03', '/b/maze.zip', 'builder'), item('aaaaaa04', '/c/props.zip', 'community')];
  const c0 = client(); c0.scan();   // (the first look only learns what is there)
  const r = await c0.inbox(true);
  assert.deepEqual(r.done, ['aaaaaa01', 'aaaaaa02', 'aaaaaa03', 'aaaaaa04']); assert.deepEqual(received, ['aaaaaa01', 'aaaaaa02', 'aaaaaa03', 'aaaaaa04']);
  assert.equal(fs.readFileSync(path.join(L.site, 'maze-run', 'main.mjs'), 'utf8'), '// maze\n');
  assert.equal(fs.readFileSync(path.join(T, 'library', 'aaaaaa04', 'tex', 'wood.png'), 'utf8'), 'png1');
  assert.equal(fs.readFileSync(path.join(L.site, G, 'index.mjs'), 'utf8'), '// sent game\n');
  assert.equal(fs.readFileSync(path.join(T, 'library', 'crate.glb'), 'utf8'), 'glTF-model-bytes');
  assert.equal(JSON.parse(fs.readFileSync(path.join(T, 'library', 'crate.json'), 'utf8')).source, 'sent');
  assert.ok(authSeen.every(Boolean), 'every site call carries the device token');
  assert.equal(statusPosts.length, 1, 'the console posted its status once'); assert.ok(Array.isArray(statusPosts[0].games) && 'os' in statusPosts[0], JSON.stringify(statusPosts[0]));
  assert.ok(statusPosts[0].games.some(g => g.id === G), 'the installed store game is in the status');
  const sent = client().sentList(); assert.deepEqual(sent.map(x => x.kind).sort(), ['builder', 'community', 'community', 'game']);
  const fresh = JSON.parse(fs.readFileSync(path.join(L.state, '_newgames.json'), 'utf8'));
  assert.equal(fresh.fresh[G].via, 'sent', 'the game shows on the home menu NEW list'); assert.equal(fresh.fresh['maze-run'].via, 'sent'); });

test('refused and not marked: bad sha, unsigned store package, rogue key, altered item, another console, no signature', async () => {
  received.length = 0;
  items = [item('bbbbbb01', '/a/bad.glb', 'community', {signed: {sha256: h(Buffer.from('other'))}}),
    item('bbbbbb02', '/u/unsigned.json', 'game'),
    item('bbbbbb03', '/a/crate.glb', 'community', {key: rogue.privateKey}),
    item('bbbbbb04', '/a/crate.glb', 'community', {over: {url: SITE + '/a/bad.glb'}}),
    item('bbbbbb05', '/a/crate.glb', 'community', {signed: {device: 'someone-else'}}),
    item('bbbbbb06', '/a/crate.glb', 'community', {over: {sig: ''}})];
  const c = client(), fetched = authSeen.length, r = await c.inbox(true);
  assert.deepEqual(r.done, []); assert.deepEqual(received, []);
  assert.ok(!fs.existsSync(path.join(T, 'library', 'bad.glb'))); assert.ok(!fs.existsSync(path.join(L.site, 'zz-unsigned')));
  for (const [id, why] of [['bbbbbb01', /checksum differs/], ['bbbbbb02', /not signed/], ['bbbbbb03', /not signed by a key this console trusts/], ['bbbbbb04', /signed url differs/], ['bbbbbb05', /another console/], ['bbbbbb06', /not signed/]])
    assert.ok(logs.some(l => l.includes(id) && why.test(l)), id + ' ' + why);
  const n = logs.length; await c.inbox(true); assert.equal(logs.slice(n).filter(l => /bbbbbb0/.test(l)).length, 0, 'not tried again'); });

test('the file cannot be fetched this moment (503), in English and in Spanish: it stays waiting and comes the next time', async () => { const {setLanguage} = await import('./kit/shell/strings.mjs'); await import('./lang/index.mjs');
  for (const [lang, id] of [['en', 'dddddd01'], ['es-419', 'dddddd02']]) { setLanguage(lang); received.length = 0; items = [item(id, '/a/crate.glb', 'community')]; hiccup = 9; const c = client(); assert.deepEqual((await c.inbox(true)).done, [], id); hiccup = 0; assert.deepEqual((await c.inbox(true)).done, [id], lang); assert.deepEqual(received, [id]); } setLanguage('en'); });
test('a wrong sum is final in Spanish too, a zip that cannot be opened is final, and a mark from before 26 Dec is asked about once more', async () => { const {setLanguage} = await import('./kit/shell/strings.mjs'), box = path.join(L.store, 'sent-bad.json');
  setLanguage('es-419'); items = [item('eeeeee01', '/a/bad.glb', 'community', {signed: {sha256: h(Buffer.from('other'))}}), item('eeeeee02', '/b/broken.zip', 'builder')]; const c = client(); assert.deepEqual((await c.inbox(true)).done, []); const n = logs.length; await c.inbox(true); assert.equal(logs.slice(n).filter(l => /eeeeee0/.test(l)).length, 0, 'not tried again'); setLanguage('en');
  const old = item('eeeeee03', '/a/crate.glb', 'community'); fs.writeFileSync(box, JSON.stringify({eeeeee03: old.sig + old.sha256})); items = [old]; assert.deepEqual((await client().inbox(true)).done, ['eeeeee03']); });
test('the site not signing yet (503): quiet, asked again later', async () => {
  signing = false; const c = client(), n = logs.length;
  assert.deepEqual(await c.inbox(), {notSigning: true}); assert.equal(logs.length, n); assert.deepEqual(await c.inbox(), {skipped: true}); signing = true; });

test('the door off (404): quiet, then waits 30 minutes', async () => {
  door = false; const c = client(), n = logs.length, seen = authSeen.length;
  assert.deepEqual(await c.inbox(), {off: true}); assert.equal(logs.length, n, 'nothing logged');
  assert.deepEqual(await c.inbox(), {skipped: true}); assert.equal(authSeen.length, seen + 1, 'not asked again');
  door = true; });

test('a metered network: the inbox is not fetched', async () => {
  process.env.ULTRA_NET_METERED = '1'; const seen = authSeen.length;
  assert.equal((await client().inbox(true)).skipped, 'metered connection'); assert.equal(authSeen.length, seen);
  process.env.ULTRA_NET_METERED = '0'; });

test('unit code: the file, then the account, then the cache', async () => {
  const c = client();
  fs.mkdirSync(path.join(T, 'boot'), {recursive: true}); fs.writeFileSync(path.join(T, 'boot', 'unit.json'), JSON.stringify({code: 'BCDEF-GHJKL'}));
  assert.deepEqual([(await c.unit()).code, (await c.unit()).from], ['BCDEF-GHJKL', 'file']);
  fs.unlinkSync(path.join(T, 'boot', 'unit.json'));
  const a = await c.unit(); assert.equal(a.code, 'ACDEF-HJKMN'); assert.equal(a.from, 'account'); assert.equal(a.warranty.order, 'R-1');
  mineUp = false; const k = await c.unit(); assert.equal(k.code, 'ACDEF-HJKMN'); assert.equal(k.from, 'cache');
  door = false; assert.equal((await c.unit()).from, 'cache'); door = true; });

test('pairing starts with the name and model', async () => {
  assert.deepEqual((await siteStart(SITE)).got, {name: 'R36', model: 'R36 Ultra'}); });

// (18 Dec) the MCP's remove_from_r36: a signed remove note shows at once as Removed with Undo, and is done at the next sync, saves kept
const note = (id, game, {over = {}, key = site.privateKey, device = DEV} = {}) => { const m = {id, kind: 'remove', game, device, sentAt: new Date().toISOString()}, manifest = JSON.stringify(m);
  return Object.assign({}, m, {manifest, sig: crypto.sign(null, Buffer.from(manifest), key).toString('base64')}, over); };
test('a signed remove note: Removed with Undo until the next sync, then removed with saves kept; forged notes refused', async () => {
  const c = client(); assert.ok(fs.existsSync(path.join(L.site, G)), 'the sent game from the first test is here');
  const saves = path.join(L.state, G); fs.mkdirSync(saves, {recursive: true}); fs.writeFileSync(path.join(saves, 'save.json'), '{"lap":3}');
  received.length = 0; items = [note('rrrrrr01', G, {key: rogue.privateKey}), note('rrrrrr02', G, {over: {game: 'blackline'}}), note('rrrrrr03', G, {device: 'other'})];
  await c.inbox(true); assert.deepEqual(received, [], 'forged, altered and other-console notes are refused'); assert.deepEqual(c.removing(), {});
  items = [note('rrrrrr04', G)]; let r = await c.inbox(true); assert.deepEqual(r.done, ['rrrrrr04']);
  assert.equal(c.removing()[G].by, 'account', 'shown as removed at once'); assert.ok(fs.existsSync(path.join(L.site, G)), 'not gone yet: Undo until the next sync');
  c.undoRemove(G); await c.inbox(true); assert.ok(fs.existsSync(path.join(L.site, G)), 'undone: it stays');
  items = [note('rrrrrr05', G)]; await c.inbox(true); assert.ok(c.removing()[G]); await new Promise(k => setTimeout(k, 5));
  await c.inbox(true); assert.ok(fs.existsSync(path.join(L.site, G)), 'reading the letters again takes nothing off'); await c.removePending(Date.now()); assert.ok(!fs.existsSync(path.join(L.site, G)), 'removed at the next sync'); assert.deepEqual(c.removing(), {});
  assert.equal(fs.readFileSync(path.join(saves, 'save.json'), 'utf8'), '{"lap":3}', 'saves kept'); });

// (18 Dec) Share over the cable: the console at the other end serves the signed package (link.mjs /v1/share); a tampered file is refused
test('Share over the cable: the signed package installs through the normal check; a changed file is refused', async () => {
  const c = client(); await c.inbox(true); items = [item('ssssss01', '/pkg/game.json', 'game')]; await c.inbox(true);
  const dir0 = fs.realpathSync(path.join(L.site, G)), dir = fs.mkdtempSync(path.join(T, 'peer-')); fs.cpSync(dir0, dir, {recursive: true}); const sg = JSON.parse(fs.readFileSync(path.join(dir, '.ultra-store.sig.json'), 'utf8'));   // (the other console's copy) assert.ok(sg.manifest && sg.sig, 'the signed manifest is kept beside the game');
  let tamper = false; const peer = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u === '/v1/share/' + G) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify(sg)); }
    const rel = u.slice(('/v1/share/' + G + '/file/').length); const b = fs.readFileSync(path.join(dir, rel)); r.end(tamper && rel === 'index.mjs' ? Buffer.from('// evil\n') : b); });
  await new Promise(k => peer.listen(0, '127.0.0.1', k)); const port = peer.address().port; peer.unref();
  await c.remove(G); assert.ok(!fs.existsSync(path.join(L.site, G)));
  const x = await c.receiveShare(G, '127.0.0.1', port); assert.equal(x.ok, true); assert.equal(fs.readFileSync(path.join(L.site, G, 'index.mjs'), 'utf8'), '// sent game\n');
  await c.remove(G); tamper = true; await assert.rejects(() => c.receiveShare(G, '127.0.0.1', port)); assert.ok(!fs.existsSync(path.join(L.site, G, 'index.mjs')), 'nothing placed');
  assert.deepEqual(await c.receiveShare(G, '8.8.8.8', port), {ok: false, error: 'bad request'}, 'only the cable link'); peer.close(); });
test('the owner\'s own game: installed from the account package (site-signed), then a new version downloads only what changed; a rogue key or another account is refused', async () => {
  const g = 'zz-mine-test', fix = x => { for (const k of Object.keys(x.urls)) x.urls[k] = x.urls[k].replace('http://SITE', SITE); return x; };
  MINE[g] = fix(minePkg(g, '1', {'index.html': '<html>1</html>', 'r36-drive.mjs': '// v1', 'assets/car.glb': 'glb-bytes'}));
  const c = client(); c.scan();
  const r1 = await c.installMine(g); assert.equal(r1.ok, true); assert.equal(r1.version, '1');
  assert.equal(fs.readFileSync(path.join(L.site, g, 'r36-drive.mjs'), 'utf8'), '// v1');
  mineGets.length = 0;
  MINE[g] = fix(minePkg(g, '2', {'index.html': '<html>1</html>', 'r36-drive.mjs': '// v2', 'assets/car.glb': 'glb-bytes'}));
  const r2 = await c.installMine(g); assert.equal(r2.version, '2');
  assert.equal(fs.readFileSync(path.join(L.site, g, 'r36-drive.mjs'), 'utf8'), '// v2');
  assert.deepEqual(mineGets, [h(Buffer.from('// v2'))], 'only the changed file was downloaded (delta)');
  MINE['zz-rogue'] = fix(minePkg('zz-rogue', '1', {'index.html': 'x'}, rogue.privateKey));
  await assert.rejects(c.installMine('zz-rogue'), /refused/);
  await assert.rejects(c.installMine('zz-not-mine'), /not in this account \(404\)/);
});

// (24 Dec) who can see a game is changed on r36sgames.com or in the R36 Games app: a console shows it and has no way to change it
test('a console has no publish: no call for it, no door, and the site is never asked', async () => {
  const c = client(); assert.equal(c.publishGame, undefined); assert.doesNotMatch(fs.readFileSync(new URL('./ultra_store_client.mjs', import.meta.url), 'utf8'), /\/store\/publish|\/publish'/); assert.equal(PUBS.length, 0); });

// (18 Dec) the status post carries playing {game, fps} while a game runs (the site's device event: "Running on your R36 Ultra")
test('status: playing {game, fps} while a game runs, null after; only the fps moving posts at most every 30 s', async () => {
  const {notePlaying} = await import('./ultra_play.mjs'), c = client(); statusPosts.length = 0;
  notePlaying(L.state, 'blackline', 41.4); await c.status(); assert.deepEqual(statusPosts.at(-1).playing, {game: 'blackline', fps: 41});
  notePlaying(L.state, 'blackline', 38); await c.status(); assert.equal(statusPosts.length, 1, 'only the fps moved: not again so soon');
  notePlaying(L.state, null); await c.status(); assert.equal(statusPosts.at(-1).playing, null, 'stopped: posted at once');
  fs.writeFileSync(path.join(L.state, '_playing.json'), JSON.stringify({game: 'old', fps: 30, at: Date.now() - 60e3})); const c2 = client(); await c2.status(); assert.equal(statusPosts.at(-1).playing, null, 'a stale file is not playing'); });
