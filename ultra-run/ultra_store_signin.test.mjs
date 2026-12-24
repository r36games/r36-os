// Checked-against: ultra_store_client.mjs (signinStart, signinPoll, signinCancel, /store/signin), ultra_account.mjs (siteStart,
// sitePoll, siteSignedIn) and the site's api/account/[action].js (pair/start -> {code, pair, verification_uri,
// verification_uri_complete, interval, expires_in}; pair/poll {pair} -> {status: pending|approved|denied|expired, token?, account?}).
// 15 Dec 2026. The console's sign-in against a local fake site, in temp folders: approved (token saved, the page never sees it, the
// inbox is checked at once), denied, expired by the site, expired by the clock, no site; the QR and the sign-in screen draw.
//   node --test ultra-run/ultra_store_signin.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'store-signin-test-')), TOKEN = Buffer.from(JSON.stringify({v: 'dev9', a: 'acct', k: 'dev'})).toString('base64url') + '.sig';
let answer = 'pending', expiresIn = 600, startBody = null; const seen = [];
const srv = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x'), j = (c, v) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  let body = ''; for await (const c of q) body += c; seen.push(u.pathname + ' ' + (q.headers.authorization || ''));
  if (u.pathname === '/api/pair/start') { startBody = JSON.parse(body); return j(200, {code: 'QWERTY', pair: 'secret-pair-1', verification_uri: SITE + '/setup/', verification_uri_complete: SITE + '/setup/?code=QWERTY', interval: 0, expires_in: expiresIn}); }
  if (u.pathname === '/api/pair/poll') { assert.equal(JSON.parse(body).pair, 'secret-pair-1');
    return j(200, answer.startsWith('approved') ? {status: 'approved', token: TOKEN, device: {id: 'dev9'}, account: 'Sam', ...(answer === 'approved-kid' ? {profile: 'kid', kid: {id: 'kid-7', name: 'Kit'}} : {})} : {status: answer}); }
  if (u.pathname === '/api/account/inbox.json') return j(200, {items: []});
  return j(404, {}); });
await new Promise(k => srv.listen(0, '127.0.0.1', k));
const SITE = 'http://127.0.0.1:' + srv.address().port, ACC = path.join(T, 'state', '_account.json');
fs.mkdirSync(path.join(T, 'state'), {recursive: true});
Object.assign(process.env, {ULTRA_ACCOUNT_FILE: ACC, ULTRA_SITE_URL: SITE, ULTRA_STORE_URL: 'http://127.0.0.1:9', ULTRA_STORE_NOPROC: '1', ULTRA_SETTINGS: path.join(T, 'state', 'settings.json'),
  ULTRA_NET_METERED: '0', ULTRA_POWER_DIR: path.join(T, 'nopower'), ULTRA_LIBRARY_DIR: path.join(T, 'library'), ULTRA_UNIT_FILE: path.join(T, 'boot', 'unit.json')});
const L = {kind: 'ultra', device: 'test-ultra', profile: 'ultra', store: path.join(T, 'store'), site: path.join(T, 'games'), state: path.join(T, 'state'), links: process.platform !== 'win32', release: path.join(T, 'rel'), installedRelease: path.join(T, 'rel', 'INSTALLED.json')};
fs.mkdirSync(L.site, {recursive: true});
const {makeClient} = await import('./ultra_store_client.mjs');
const logs = [], client = () => makeClient(L, {log: (...a) => logs.push(a.join(' '))});
const until = async (f, ms = 3000) => { const end = Date.now() + ms; for (;;) { if (f()) return; if (Date.now() > end) throw new Error('timed out'); await new Promise(k => setTimeout(k, 20)); } };
test.after(() => srv.close());

test('approved: the code and both addresses shown, never the pair secret or the token; the token saved; the inbox checked at once', async () => {
  const c = client(); answer = 'pending'; assert.equal((await c.signinPoll()).status, 'none', 'not signed in yet');
  const v = await c.signinStart();
  assert.deepEqual(startBody, {name: 'R36', model: 'R36 Ultra'});
  assert.equal(v.status, 'pending'); assert.equal(v.code, 'QWERTY'); assert.equal(v.uri, SITE + '/setup/'); assert.equal(v.uriComplete, SITE + '/setup/?code=QWERTY'); assert.ok(v.left > 590);
  assert.ok(!JSON.stringify(v).includes('secret-pair-1'), 'the page never gets the pair secret');
  assert.equal((await c.signinPoll()).status, 'pending');
  answer = 'approved'; const a = await c.signinPoll();
  assert.equal(a.status, 'approved'); assert.equal(a.account, 'Sam'); assert.ok(!JSON.stringify(a).includes(TOKEN), 'the page never gets the token');
  const saved = JSON.parse(fs.readFileSync(ACC, 'utf8')); assert.equal(saved.site.token, TOKEN); assert.equal(saved.site.base, SITE); assert.equal(saved.site.account, 'Sam');
  await until(() => seen.includes('/api/account/inbox.json Bearer ' + TOKEN));
  assert.deepEqual(c.signinCancel(), {status: 'signed-in', account: 'Sam'});
  assert.equal((await c.state()).signedIn, true, 'the Store list knows'); });

test('denied: says so, nothing saved', async () => {
  fs.rmSync(ACC, {force: true}); const c = client(); answer = 'pending'; await c.signinStart(); answer = 'denied';
  assert.equal((await c.signinPoll()).status, 'denied'); assert.ok(!fs.existsSync(ACC));
  const n = seen.length; assert.equal((await c.signinPoll()).status, 'denied'); assert.equal(seen.length, n, 'a finished sign-in asks nothing more'); });

test('expired by the site, then a new code works', async () => {
  const c = client(); answer = 'pending'; await c.signinStart(); answer = 'expired';
  assert.equal((await c.signinPoll()).status, 'expired');
  answer = 'pending'; const v = await c.signinStart(); assert.equal(v.status, 'pending'); assert.equal(v.code, 'QWERTY'); });

test('expired by the clock: the console stops asking when the code runs out', async () => {
  expiresIn = 1; const c = client(); answer = 'pending'; await c.signinStart(); await new Promise(k => setTimeout(k, 1100));
  const n = seen.length; const v = await c.signinPoll(); assert.equal(v.status, 'expired'); assert.equal(v.left, 0); assert.equal(seen.length, n); expiresIn = 600; });

test('no site: an error to show, not a crash', async () => {
  const was = process.env.ULTRA_SITE_URL; process.env.ULTRA_SITE_URL = 'http://127.0.0.1:9';
  const v = await client().signinStart(); process.env.ULTRA_SITE_URL = was; assert.equal(v.status, 'error'); assert.ok(v.error); });

test('the QR: the sign-in address as a version 3 code with its three finders', async () => {
  const {qr} = await import('./kit/shell/qr.mjs'), q = qr('https://r36sgames.com/setup/?code=QWERTY');
  assert.equal(q.version, 3); assert.equal(q.size, 29);
  for (const [ox, oy] of [[0, 0], [22, 0], [0, 22]]) for (let i = 0; i < 7; i++) { assert.ok(q.at(ox + i, oy) && q.at(ox, oy + i), 'finder edge'); assert.ok(q.at(ox + 3, oy + 3), 'finder middle'); } });

test('a link for a child: the console plays as the kid profile, and the next QR names the child; a plain link changes nothing', async () => {
  const P = await import('./settings/profiles.mjs'); assert.equal(P.isKid(L.state), false, 'the plain links above made no kid profile');
  const c = client(); answer = 'pending'; let v = await c.signinStart(); assert.equal(v.uriComplete, SITE + '/setup/?code=QWERTY', 'no kid in the QR for a grown-up');
  answer = 'approved-kid'; const a = await c.signinPoll(); assert.equal(a.status, 'approved');
  assert.equal(P.isKid(L.state), true); assert.equal(P.active(L.state).link, 'kid-7');
  answer = 'pending'; v = await c.signinStart(); assert.equal(v.uriComplete, SITE + '/setup/?code=QWERTY&kid=kid-7', 'the QR is the primary: the address with the child');
  P.activate(L.state, 'p1', ACC); });
