// Checked-against: ultra_store_client.mjs (signinStart, signinPoll, signinCancel, /store/signin), ultra_account.mjs (siteStart,
// sitePoll, siteSignedIn) and the site's api/account/[action].js (pair/start -> {code, pair, verification_uri,
// verification_uri_complete, interval, expires_in}; pair/poll {pair} -> {status: pending|approved|denied|expired, token?, account?}).
// NEVER THE LIVE WEBSITE: every address is 127.0.0.1. On 27 Dec 2026 a test of this kind asked the real site for six codes.
// 15 Dec 2026. The console's sign-in against a local fake site, in temp folders: approved (token saved, the page never sees it, the
// inbox is checked at once), denied, expired by the site, expired by the clock, no site; the QR and the sign-in screen draw.
//   node --test ultra-run/ultra_store_signin.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'store-signin-test-')), TOKEN = Buffer.from(JSON.stringify({v: 'dev9', a: 'acct', k: 'dev'})).toString('base64url') + '.sig';
let link = null; let offAnswer = 200, interval = 0, code = 0; let answer = 'pending', expiresIn = 600, startBody = null, starts = 0; const seen = [];
const srv = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x'), j = (c, v) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(v)); };
  let body = ''; for await (const c of q) body += c; seen.push(u.pathname + ' ' + (q.headers.authorization || ''));
  if (u.pathname === '/api/pair/start') { startBody = JSON.parse(body); starts++; return j(200, {code: 'QWERTY', pair: interval ? 'pair-' + ++code : 'secret-pair-1', verification_uri: SITE + '/setup/', verification_uri_complete: SITE + '/setup/?code=QWERTY', interval, expires_in: expiresIn}); }
  if (u.pathname === '/api/pair/poll' && link) return link(q, j);
  if (u.pathname === '/api/pair/poll') { const pr = JSON.parse(body).pair; if (interval) seen.push('asked ' + pr); else assert.equal(pr, 'secret-pair-1');
    return j(200, answer.startsWith('approved') ? {status: 'approved', token: TOKEN, device: {id: 'dev9'}, account: {name: 'My account', email: 'sam@example.org', player: 'Sam'}, ...(answer === 'approved-kid' ? {profile: 'kid', kid: {id: 'kid-7', name: 'Kit'}} : {})} : {status: answer}); }
  if (u.pathname === '/api/account/inbox.json') return j(200, {items: []});
  if (u.pathname === '/api/account/signoff.json') { if (!offAnswer) return q.socket.destroy(); return j(offAnswer, {ok: offAnswer === 200}); }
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

test('a link that names a child is a link like any other: Kids is the switch in Settings and nothing here turns it (0.3.14)', async () => {
  const P = await import('./settings/profiles.mjs'); assert.equal(P.isKid(L.state), false, 'the plain links above made no kid profile');
  const c = client(); answer = 'pending'; let v = await c.signinStart(); assert.equal(v.uriComplete, SITE + '/setup/?code=QWERTY', 'no kid in the QR for a grown-up');
  answer = 'approved-kid'; const a = await c.signinPoll(); assert.equal(a.status, 'approved');
  assert.equal(P.isKid(L.state), false);
  answer = 'pending'; v = await c.signinStart(); assert.equal(v.uriComplete, SITE + '/setup/?code=QWERTY'); });

// (27 Dec 2026, flow 13: leaving the page does not lose the code) the page is up or not: the code stays good, and the console finds out by itself
test('the page is left and opened again: the same code, no second one asked for; New code gives a new one', async () => {
  fs.rmSync(ACC, {force: true}); const c = client(); answer = 'pending'; const n = starts; await c.signinStart(); const v = await c.signinStart(); assert.equal(v.status, 'pending'); assert.equal(starts, n + 1, 'one code'); await c.signinStart(true); assert.equal(starts, n + 2); c.signinCancel(); });
test('nobody asks from the page: the console still finds out that the phone said yes', async () => {
  fs.rmSync(ACC, {force: true}); const c = client(); answer = 'pending'; await c.signinStart(); answer = 'approved'; await until(() => fs.existsSync(ACC) && JSON.parse(fs.readFileSync(ACC, 'utf8')).site, 6000); assert.equal((await c.signinPoll()).account, 'Sam'); });
test('a code that is nearly over is not shown again: a new one is asked for', async () => { fs.rmSync(ACC, {force: true}); expiresIn = 20; const c = client(); answer = 'pending'; const n = starts; await c.signinStart(); await c.signinStart(); assert.equal(starts, n + 2); expiresIn = 600; c.signinCancel(); });

test('sign out: this console forgets at once; the website is told with the key alone, asked again until it says yes, and before a new code', async () => {
  const F = path.join(L.state, '_signed_out.json'), offs = () => seen.filter(x => x.startsWith('/api/account/signoff.json')).length, inn = async c => { answer = 'pending'; await c.signinStart(true); answer = 'approved'; await c.signinPoll(); }, c = client(); await inn(c);
  offAnswer = 503; let n = offs(); assert.equal(c.signinOut().status, 'none'); assert.deepEqual(JSON.parse(fs.readFileSync(F, 'utf8')), {base: SITE, token: TOKEN}, 'the key and nothing of the person'); assert.ok(!fs.readFileSync(ACC, 'utf8').includes(TOKEN)); await until(() => offs() === n + 1); await new Promise(k => setTimeout(k, 100)); assert.ok(fs.existsSync(F), 'busy: kept');
  offAnswer = 0; await c.tellOut(); assert.ok(fs.existsSync(F), 'no answer: kept'); offAnswer = 404; await c.tellOut(); assert.ok(fs.existsSync(F), 'a website that does not know the door yet: kept');
  offAnswer = 200; answer = 'pending'; const at = seen.length; await c.signinStart(true); const since = seen.slice(at).map(x => x.split(' ')[0]); assert.ok(since.indexOf('/api/account/signoff.json') < since.indexOf('/api/pair/start') && since[0] === '/api/account/signoff.json', since.join(' ')); assert.ok(!fs.existsSync(F), 'told');
  await inn(c); offAnswer = 401; c.signinOut(); await until(() => !fs.existsSync(F)); });
test('an e-mail address is never shown as the name, also one an older system wrote down', async () => { const c = client(); fs.writeFileSync(ACC, JSON.stringify({site: {base: SITE, token: TOKEN, account: 'sam@example.org'}})); assert.equal((await c.signinPoll()).account, ''); });
test('the page asks at the website\'s own beat for three minutes, then a third as often; a renewed code too, and the one before it half as often as that', async () => { interval = .02; answer = 'pending'; const c = client(), n = p => seen.filter(x => x === 'asked ' + p).length, run = async ms => { const end = Date.now() + ms; while (Date.now() < end) { await c.signinPoll(); await new Promise(k => setTimeout(k, 2)); } };
  await c.signinStart(true); await run(700); const quick = n('pair-1'); await run(300); const from = n('pair-1'); await run(1200); const slow = (n('pair-1') - from) / 1.2; assert.ok(quick / .7 > slow * 1.8, quick + ' in the first .7 s, then ' + slow + ' a second');
  await c.signinStart(true); const old = n('pair-1'); await run(1200); const now2 = n('pair-2'), was = n('pair-1') - old; assert.ok(now2 / 1.2 < quick / .7 / 1.8 && was < now2 * .75 && was > 0, JSON.stringify([quick, slow, now2, was])); c.signinCancel(); interval = 0; });

// A SLOW LINK (28 Dec 2026, a Pi 4: the website answered in 1 to 6.4 s, the console gave up after 6, and the letting-in was lost with the answer)
const wait = ms => new Promise(k => setTimeout(k, ms)), yes = j => j(200, {status: 'approved', token: TOKEN, account: {player: 'Sam'}}), signed = () => fs.existsSync(ACC) && !!JSON.parse(fs.readFileSync(ACC, 'utf8')).site;
test('an answer that takes 6.6 s still lets the console in, and nobody asks a second time meanwhile, however often the page looks', {timeout: 30e3}, async () => { fs.rmSync(ACC, {force: true}); let now = 0, most = 0, n = 0; link = async (q, j) => { n++; most = Math.max(most, ++now); await wait(6600); now--; yes(j); };
  const c = client(); await c.signinStart(true); const first = c.signinPoll(); for (let i = 0; i < 20; i++) { const t0 = Date.now(), v = await c.signinPoll(); assert.equal(v.status, 'pending'); assert.ok(Date.now() - t0 < 300, 'the page is answered at once'); await wait(100); } assert.equal((await first).status, 'approved'); assert.deepEqual([n, most, signed()], [1, 1, true]); link = null; });
test('the yes comes when the code on the screen is over already: it counts', {timeout: 30e3}, async () => { fs.rmSync(ACC, {force: true}); expiresIn = 1; link = async (q, j) => { await wait(1800); yes(j); }; const c = client(); await c.signinStart(true); const first = c.signinPoll(); await wait(1200); assert.equal((await c.signinPoll()).status, 'expired'); assert.equal((await first).status, 'approved'); assert.ok(signed()); link = null; expiresIn = 600; });
test('the answers are lost until the code is over: it is asked for once more afterwards, and the page says the website does not answer', {timeout: 30e3}, async () => { fs.rmSync(ACC, {force: true}); expiresIn = 1; interval = .05; let lost = true; link = (q, j) => { if (lost) return q.socket.destroy(); yes(j); }; const c = client(); await c.signinStart(true); await c.signinPoll(); await wait(1100); assert.equal((await c.signinPoll()).status, 'expired'); lost = false; await until(signed, 5000);
  const was = Date.now; fs.rmSync(ACC, {force: true}); expiresIn = 600; interval = 5; lost = true; await c.signinStart(true); await c.signinPoll(); assert.equal((await c.signinPoll()).quiet, false); try { Date.now = () => was() + 16e3; const v = await c.signinPoll(); assert.deepEqual([v.status, v.quiet], ['pending', true]); lost = false; link = (q, j) => j(200, {status: 'pending'}); Date.now = () => was() + 22e3; assert.equal((await c.signinPoll()).quiet, false, 'it answers again'); } finally { Date.now = was; } c.signinCancel(); link = null; interval = 0; });
test('the page asks for a new code again and again while the website is slow: one code', async () => { const n = starts, c = client(); const l = await Promise.all([c.signinStart(true), c.signinStart(true), c.signinStart()]); assert.equal(starts, n + 1); assert.ok(l.every(v => v.code === 'QWERTY')); c.signinCancel(); });
