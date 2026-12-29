// Checked-against: ultra_mygames.mjs (makeMyGames: pass, view, front, pendingOf, _mygames.json), ultra_store_client.mjs (makeClient,
// install -> installSigned with opt.signal, the space check, run, opt.busy), settings/profiles.mjs (isKid, kidOk: rating everyone or
// everyone10 and kidSafe), the proposed GET /api/account/mygames.json (Bearer: the console's site token). 17 Dec 2026.
// My games, console side, with a local fake site and store and temp folders (nothing outside os.tmpdir() is touched, no device):
// the list makes tiles at once and installs them one at a time; a kid profile gets kid-safe games only; a cut download resumes
// from what landed; a game starting mid-download stops it and it finishes later; an offline start keeps the tiles; a full card
// waits as "full"; a game taken off My games stays installed; the door off is quiet.   node --test ultra-run/ultra_mygames.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'mygames-test-'));
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
const PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('hex');
const h = b => crypto.createHash('sha256').update(b).digest('hex');
const TOKEN = 'dev-token-' + crypto.randomBytes(6).toString('hex');
// the Store: game -> {files, rating, kidSafe, size (the signed size; huge = a full card)}
const GAMES = {
  'zz-alpha': {files: {'index.mjs': '// alpha\n', 'big.bin': 'a'.repeat(300000)}, rating: 'everyone', kidSafe: true},
  'zz-bravo': {files: {'index.mjs': '// bravo\n'}, rating: 'teen', kidSafe: false},
  'zz-huge': {files: {'index.mjs': '// huge\n'}, rating: 'everyone', kidSafe: true, size: 5e15},
  'zz-slow': {files: {'index.mjs': '// slow\n', 'big.bin': 's'.repeat(400000)}, rating: 'everyone', kidSafe: true}};
for (const g of Object.values(GAMES)) g.bufs = Object.fromEntries(Object.entries(g.files).map(([k, v]) => [k, Buffer.from(v)]));
const man = id => { const g = GAMES[id]; return JSON.stringify({id, version: '1.0.0', name: id.toUpperCase(), size: g.size || Object.values(g.bufs).reduce((n, b) => n + b.length, 0),
  files: Object.fromEntries(Object.entries(g.bufs).map(([k, b]) => [k, {size: b.length, sha256: h(b)}]))}); };
let more = {}, playedDoor = true; const told = [];
let mine = [], door = true, cutOnce = new Set(), slowMs = 0; const ranges = [], authOk = [], reports = [];
const srv = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x'), P = u.pathname.split('/').filter(Boolean).map(decodeURIComponent), j = (c, v) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  if (u.pathname === '/api/account/mygames.json') { authOk.push(q.headers.authorization === 'Bearer ' + TOKEN); if (!door) return j(404, {error: 'Not found.'});
    if (q.headers.authorization !== 'Bearer ' + TOKEN) return j(401, {error: 'Pair this device first.'}); return j(200, {device: 'dev1', games: mine.map(id => ({id, name: id, addedAt: '2026-12-17T00:00:00Z'})), ...more}); }
  if (u.pathname === '/api/account/played.json') { let b = ''; for await (const c of q) b += c; told.push(JSON.parse(b)); return j(playedDoor ? 200 : 404, {ok: true}); }
  if (u.pathname === '/api/account/installed') { let b = ''; for await (const c of q) b += c; reports.push(Object.assign(JSON.parse(b), {auth: q.headers.authorization === 'Bearer ' + TOKEN})); return j(200, {ok: true}); }
  if (u.pathname === '/api/catalog') return j(200, {games: Object.entries(GAMES).map(([id, g]) => ({id, name: id.toUpperCase(), version: '1.0.0', rating: g.rating, kidSafe: g.kidSafe})), system: null});
  if (P[1] === 'pkgsig') { const m = man(P[2]); return j(200, {manifest: m, sig: {alg: 'ed25519', key: PUB, sig: crypto.sign(null, Buffer.concat([Buffer.from('r36games-package-v1\0', 'latin1'), Buffer.from(m)]), privateKey).toString('hex')}}); }
  if (P[1] === 'file') { const id = P[2], rel = P.slice(4).join('/'), b = GAMES[id].bufs[rel]; if (!b) { r.writeHead(404); return r.end(); }
    const m = /bytes=(\d+)-/.exec(q.headers.range || ''), from = m ? +m[1] : 0; if (rel === 'big.bin') ranges.push([id, from]);
    r.writeHead(from ? 206 : 200, {'content-length': b.length - from}); const body = b.subarray(from);
    if (rel === 'big.bin' && cutOnce.has(id)) { cutOnce.delete(id); r.write(body.subarray(0, 100000)); return setTimeout(() => r.socket.destroy(), 50); }   // (the network drops)
    if (rel === 'big.bin' && slowMs) { for (let i = 0; i < body.length; i += 20000) { if (r.destroyed) return; r.write(body.subarray(i, i + 20000)); await new Promise(k => setTimeout(k, slowMs)); } return r.end(); }
    return r.end(body); }
  return j(200, {ok: true}); });
await new Promise(k => srv.listen(0, '127.0.0.1', k));
const BASE = 'http://127.0.0.1:' + srv.address().port;
fs.mkdirSync(path.join(T, 'state'), {recursive: true});
const ACC = path.join(T, 'state', '_account.json'), signIn = base => fs.writeFileSync(ACC, JSON.stringify({site: {base, token: TOKEN}}));
signIn(BASE);
Object.assign(process.env, {ULTRA_ACCOUNT_FILE: ACC, ULTRA_STORE_URL: BASE, ULTRA_TRUST_KEYS: PUB, ULTRA_STORE_NOPROC: '1', ULTRA_PROFILES: path.join(T, 'state', 'profiles.json'),
  ULTRA_SETTINGS: path.join(T, 'state', 'settings.json'), ULTRA_NET_METERED: '0', ULTRA_POWER_DIR: path.join(T, 'nopower'), ULTRA_MYGAMES_WATCH_MS: '50'});
const L = {kind: 'ultra', device: 'test-ultra', profile: 'ultra', store: path.join(T, 'store'), site: path.join(T, 'games'), state: path.join(T, 'state'), links: process.platform !== 'win32', release: path.join(T, 'rel'), installedRelease: path.join(T, 'rel', 'INSTALLED.json')};
fs.mkdirSync(L.site, {recursive: true});
const {makeClient} = await import('./ultra_store_client.mjs');
const {pendingOf} = await import('./ultra_mygames.mjs');
let playing = null; const logs = [], client = () => makeClient(L, {log: (...a) => logs.push(a.join(' ')), busy: async () => playing});
const live = (g, rel) => fs.readFileSync(path.join(L.site, g, rel), 'utf8');
const kid = on => fs.writeFileSync(process.env.ULTRA_PROFILES, JSON.stringify({list: [{id: 'p1', name: 'P1', kid: on}], active: 'p1'}));
const tiles = () => Object.fromEntries(pendingOf(L.state).map(g => [g.id, g.phase]));
test.after(() => srv.close());

test('the list: every new game is a tile at once, then each installs, one at a time, through the signed Store install', async () => {
  mine = ['zz-alpha', 'zz-bravo']; const c = client(), seen = [];
  const tick = setInterval(() => seen.push(tiles()), 2); const r = await c.mygames.pass(); clearInterval(tick);
  assert.ok(seen.some(t => t['zz-alpha'] && t['zz-bravo']), 'both were tiles before the first finished: ' + JSON.stringify(seen.slice(0, 3)));
  assert.deepEqual(r.installed, ['zz-alpha', 'zz-bravo']); assert.equal(live('zz-alpha', 'index.mjs'), '// alpha\n'); assert.equal(live('zz-bravo', 'index.mjs'), '// bravo\n');
  assert.deepEqual(tiles(), {}, 'a game that landed has its own tile, not a pending one');
  assert.ok(authOk.length && authOk.every(Boolean), 'the console token is the Bearer');
  assert.equal(c.mygames.view('zz-alpha').phase, 'ready');
  assert.deepEqual(reports.map(x => [x.id, x.version, x.target, x.auth]), [['zz-alpha', '1.0.0', 'console', true], ['zz-bravo', '1.0.0', 'console', true]], 'each install told to the account');
  await c.mygames.pass(true); assert.equal(reports.length, 2, 'not told again for the same version'); });

test('on start, a My games game already here is reported once', async () => {
  fs.writeFileSync(path.join(L.state, '_mygames.json'), '{}'); reports.length = 0; mine = ['zz-alpha'];
  await client().mygames.pass(true); assert.deepEqual(reports.map(x => x.id), ['zz-alpha']); await client().mygames.pass(true); assert.equal(reports.length, 1); reports.length = 0; });

test('a game taken off My games on the site stays on the console', async () => {
  mine = []; const r = await client().mygames.pass(); assert.deepEqual(r.installed, []); assert.equal(live('zz-alpha', 'index.mjs'), '// alpha\n'); assert.equal(live('zz-bravo', 'index.mjs'), '// bravo\n'); });

test('Kids on: the account\'s games come as without it (the menu hides what is not for children)', async () => {
  const {clearOff} = await import('./ultra_takeoff.mjs'); for (const g of ['zz-alpha', 'zz-bravo']) await client().remove(g); clearOff(L.state, ['zz-alpha', 'zz-bravo']);
  kid(true); mine = ['zz-bravo', 'zz-alpha']; const r = await client().mygames.pass(); assert.deepEqual(r.hidden, []); assert.deepEqual(r.installed.sort(), ['zz-alpha', 'zz-bravo']); kid(false);
  await client().remove('zz-bravo'); clearOff(L.state, ['zz-bravo']); });

test('a full card: that game waits as "full" (the CARD FULL card when opened), the next still installs', async () => {
  mine = ['zz-huge', 'zz-bravo']; const c = client(), r = await c.mygames.pass();
  assert.deepEqual(r.full, ['zz-huge']); assert.deepEqual(r.installed, ['zz-bravo']); assert.deepEqual(tiles(), {'zz-huge': 'full'});
  assert.match(c.mygames.view('zz-huge').error, /space/); });

test('a cut download goes on by itself from what landed', async () => {
  mine = ['zz-slow']; cutOnce.add('zz-slow'); ranges.length = 0; const c = client();
  const r = await c.mygames.pass(true); assert.deepEqual(r.installed, ['zz-slow']);   // (25 Dec 2026: nobody has to press again)
  assert.deepEqual(ranges.map(x => x[0] === 'zz-slow' && x[1] > 0), [false, true], 'the second try asked only for the rest');
  assert.equal(live('zz-slow', 'big.bin').length, 400000);
  assert.deepEqual(reports.filter(x => x.id === 'zz-slow').map(x => [x.version, x.target, x.auth]), [['1.0.0', 'console', true]], 'reported once, after the resumed install landed');
  await c.remove('zz-slow'); });

test('a game starts mid-download: it stops at once, the tile says waiting, and it finishes later without starting over', async () => {
  mine = ['zz-slow']; slowMs = 150; ranges.length = 0; const c = client();
  const p = c.mygames.pass(true); setTimeout(() => { playing = 'playing some-game'; }, 150); const r1 = await p;
  assert.deepEqual(r1.waiting, ['zz-slow']); assert.equal(tiles()['zz-slow'], 'waiting'); assert.ok(!fs.existsSync(path.join(L.site, 'zz-slow')));
  assert.deepEqual(await c.mygames.pass(true), {skipped: 'playing some-game'}, 'nothing while a game is played');
  playing = null; slowMs = 0; const r2 = await c.mygames.pass(true); assert.deepEqual(r2.installed, ['zz-slow']); assert.ok(ranges[1][1] > 0, 'resumed');
  await c.remove('zz-slow'); });

test('an offline start: nothing fetched, the tiles from last time stay', async () => {
  mine = ['zz-huge']; await client().mygames.pass(true); assert.deepEqual(tiles(), {'zz-huge': 'full'});
  signIn('http://127.0.0.1:9'); const r = await client().mygames.pass(true); assert.deepEqual(r, {skipped: 'offline'}); assert.deepEqual(tiles(), {'zz-huge': 'full'}); signIn(BASE); });

test('opening a tile on its way puts that game first, and the connecting picture can follow it to ready', async () => {
  const c = client(); await c.remove('zz-alpha'); mine = ['zz-alpha', 'zz-slow'];
  fs.writeFileSync(path.join(L.state, '_mygames.json'), JSON.stringify({games: {'zz-alpha': {id: 'zz-alpha', tile: 'zz-alpha', phase: 'queued'}, 'zz-slow': {id: 'zz-slow', tile: 'zz-slow', phase: 'queued'}}}));
  const n = logs.length, v = c.mygames.front('zz-slow'); assert.equal(v.phase, 'queued');
  for (let i = 0; i < 200 && c.mygames.view('zz-alpha').phase !== 'ready'; i++) await new Promise(k => setTimeout(k, 25));
  assert.equal(c.mygames.view('zz-slow').phase, 'ready'); assert.equal(c.mygames.view('zz-alpha').phase, 'ready');
  assert.deepEqual(logs.slice(n).filter(l => /my games: added/.test(l)).map(l => l.split(' ')[3]), ['zz-slow', 'zz-alpha']); });

test('not signed in, signed out on the site, or the door off: quiet', async () => {
  const c = client(); fs.writeFileSync(ACC, '{}'); assert.deepEqual(await c.mygames.pass(true), {skipped: 'not paired'});
  fs.writeFileSync(ACC, JSON.stringify({site: {base: BASE, token: 'wrong'}})); assert.deepEqual(await c.mygames.pass(true), {skipped: 'signin'});
  signIn(BASE); door = false; assert.deepEqual(await c.mygames.pass(), {skipped: 'off'}); const n = authOk.length;
  assert.deepEqual(await c.mygames.pass(), {skipped: 'later'}); assert.equal(authOk.length, n, 'not asked again for 30 minutes'); door = true; });

// (18 Dec, device journey) games arriving: the arrow in the top line, the same file for a computer or the account
test('games arriving, from _incoming.json; nothing when total 0, all done or stale', async () => {
  const NG = await import('./ultra_newgames.mjs'), now = Date.now();
  assert.deepEqual(NG.syncingOf({total: 4, done: 1, at: now}, now), {total: 4, done: 1, left: 3, frac: .25});
  assert.equal(NG.syncingOf({total: 0, done: 0, at: now}, now), null); assert.equal(NG.syncingOf({total: 2, done: 2, at: now}, now), null);
  assert.equal(NG.syncingOf({total: 2, done: 0, at: now - 121e3}, now), null, 'older than 2 minutes: nothing arriving'); assert.equal(NG.syncingOf(null), null);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'incoming-')); NG.writeIncoming(d, 3, 0, 'computer'); assert.equal(NG.readIncoming(d).left, 3); });
test('an account sync drives the same Syncing file: total while it installs, then nothing arriving', async () => {
  mine = ['zz-alpha', 'zz-slow']; for (const g of mine) { try { fs.rmSync(path.join(L.site, g), {recursive: true, force: true}); } catch {} }
  const c = client(), NG = await import('./ultra_newgames.mjs'), seen = [];
  fs.rmSync(path.join(L.store, 'installed.json'), {force: true});
  const tick = setInterval(() => { const g = NG.readIncoming(L.state); if (g) seen.push(g.total + '/' + g.done); }, 2); await c.mygames.pass(true); clearInterval(tick);
  assert.ok(seen.length && seen.every(x => /^\d+\/\d+$/.test(x)) && seen.some(x => x.startsWith('2/')), 'Syncing shown while the account games install: ' + seen.slice(0, 4));
  assert.equal(NG.readIncoming(L.state), null, 'nothing arriving once the pass is over'); });
test('Kids on: a play is not sent, not written down, and not told when Kids is off again; a grown-up play from before waits', async () => { const c = client(), PF = path.join(L.state, '_played.json'), was = [mine, more]; signIn(BASE); door = true; mine = ['zz-alpha']; more = {played: {}, versions: {}}; fs.rmSync(PF, {force: true}); told.length = 0;
  try { fs.writeFileSync(PF, JSON.stringify({games: {'zz-alpha': 5}})); kid(true); await c.mygames.played({'zz-bravo': 7}); await c.mygames.look(); assert.deepEqual(told, []); assert.doesNotMatch(fs.readFileSync(PF, 'utf8'), /zz-bravo/); kid(false); await c.mygames.look(); assert.deepEqual(told, [{games: {'zz-alpha': 5}}]); }
  finally { kid(false); fs.rmSync(PF, {force: true}); [mine, more] = was; told.length = 0; } });
test('one list: the list is read on a phone\'s internet too, only the games wait; what was played is told, and told again when it got lost there', async () => { const c = client(), F = path.join(L.state, '_mygames.json'), r = () => JSON.parse(fs.readFileSync(F, 'utf8')); fs.rmSync(ACC, {force: true}); signIn(BASE); door = true; mine = ['zz-alpha', 'zz-new']; more = {played: {'zz-alpha': 5}, versions: {}}; process.env.ULTRA_NET_METERED = '1';
  try { await c.mygames.look(); assert.deepEqual(r().list.map(x => x.id), ['zz-alpha', 'zz-new']); assert.deepEqual(r().played, {'zz-alpha': 5}); told.length = 0; await c.mygames.played({'zz-alpha': 9, 'no such/id': 4}); assert.deepEqual(told, [{games: {'zz-alpha': 9}}]); assert.equal(r().played['zz-alpha'], 9);
    await c.mygames.played({'zz-alpha': 9}); assert.equal(told.length, 1, 'once'); await c.mygames.look(); await c.mygames.look(); assert.equal(told.length, 2, 'the account does not have it: told again'); playedDoor = false; more = {}; await c.mygames.look(); assert.equal(r().played, undefined, 'a website that does not know it: this console by itself'); playedDoor = true;
    more = {played: {}, removed: [{id: 'zz-alpha', at: new Date(Date.now() + 5e3).toISOString()}]}; mine = ['zz-new']; assert.ok(c.installed()['zz-alpha']); await c.mygames.look(); await c.mygames.look(); assert.ok(!c.installed()['zz-alpha'], 'taken off'); assert.deepEqual(r().leaving, []); c.mygames.out(); assert.equal(r().signed, false); }
  finally { process.env.ULTRA_NET_METERED = '0'; more = {}; mine = []; } });
