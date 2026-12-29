// Test of the app link's two calls of 28 Dec 2026: THE APP SIGNS THE CONSOLE IN (/v1/signin) and THE COMPUTER CARRIES THE INTERNET (/v1/carry, carry-link.mjs). Checked-against: test-link.mjs (the same stand-ins) and the runtime's
// ultra_carry.test.mjs, which has the console's own side. A pretend store, a pretend app and a pretend website, all on 127.0.0.1.   node build/r36s-image/test-link-signin.mjs
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync} from 'node:fs'; import {spawn} from 'node:child_process';
import crypto from 'node:crypto'; import http from 'node:http'; import net from 'node:net'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const HERE = import.meta.dirname, ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'link-signin-')), D = n => { const p = path.join(ROOT, n); mkdirSync(p, {recursive: true}); return p; };
const RUN = D('run'), DRIVE = D('drive'), READY = path.join(ROOT, 'ready'), ROUTES = path.join(ROOT, 'route'), CARRY = path.join(RUN, 'carry.json'), CABLE = path.join(ROOT, 'cable'), ASK = path.join(RUN, 'ask.json'), sleep = ms => new Promise(r => setTimeout(r, ms)), HEAD = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\n';
const cable = HEAD + 'usb0\t0000370A\t00000000\t0001\t0\t0\t0\tFCFFFFFF\n', wifi = cable + 'wlan0\t00000000\t0100A8C0\t0003\t0\t0\t600\t00000000\n'; writeFileSync(ROUTES, wifi); writeFileSync(path.join(DRIVE, '.r36games'), ''); writeFileSync(CABLE, '');
const ME = {state: 'none', mark: ''}, asked = []; let game = null, given = {status: 'pending', code: 'QWERTY'};
const store = http.createServer((q, r) => { asked.push(q.url); r.end(JSON.stringify(q.url.startsWith('/store/linked') ? ME : q.url.startsWith('/store/signin?start=1') ? given : {})); }), launcher = http.createServer((q, r) => r.end(JSON.stringify({running: !!game, game: game || '_home'})));
for (const s of [store, launcher]) { await new Promise(r => s.listen(0, '127.0.0.1', r)); s.unref(); }
const env = {...process.env, R36_ROUTES: ROUTES, R36_CARRY_HOLD_MS: '1500', R36_STORE_URL: 'http://127.0.0.1:' + store.address().port, R36_LAUNCHER_URL: 'http://127.0.0.1:' + launcher.address().port, R36_LINK_ADDR: '127.0.0.1', R36_LINK_UP: CABLE, R36_SIGN_ASK_MS: '2500', R36_LINK_PORT: '0', R36_LINK_DIR: D('state'), R36_LINK_RUN: RUN, R36_DRIVE: DRIVE, R36_SITE: D('site'), R36_BOOT: D('boot'), R36_ETC: D('etc'), R36_LINK_READY: READY, R36_LINK_MDNS: '0', R36_LINK_WIFI_FILE: path.join(ROOT, 'none'), R36_LINK_CABLE77: '127.0.0.9',
  R36_HOSTNAME_FILE: path.join(ROOT, 'hostname'), R36_USB_DRIVE_FLAG: path.join(ROOT, 'given'), R36_RUNTIME: D('runtime'), R36_STATE_DIR: D('rt'), R36_NAME_FILE: path.join(ROOT, 'n'), R36_POWER_SUPPLY: D('psu'), R36_MENU_UP: path.join(ROOT, 'mu')};
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
writeFileSync(path.join(ROOT, 'state', 'trusted.json'), JSON.stringify([{pub: PUB, name: 'Test PC', at: 1}]));
let out = ''; const srv = spawn(process.execPath, [path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs')], {env, stdio: ['ignore', 'pipe', 'inherit']}); srv.stdout.on('data', d => { out += d; });
// the console's screen (ultra_trust.mjs): it answers a card as `reply` says; null: nobody could see it
let reply = {yes: true}, cards = [], card1 = ''; setInterval(() => { let a = null; try { a = JSON.parse(readFileSync(ASK, 'utf8')); } catch {} if (!a || a.id === card1) return; card1 = a.id; cards.push(a); if (reply) writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: a.id, ...reply})); }, 30).unref();
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; }, is = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
try {
  for (let i = 0; i < 100 && !existsSync(READY); i++) await sleep(50); const PORT = +readFileSync(READY, 'utf8'), B = 'http://127.0.0.1:' + PORT;
  let last = 0; const heads = (m, p, body = '', key = privateKey, pub = PUB) => { const t = last = Math.max(Date.now(), last + 1); return {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + crypto.createHash('sha256').update(body).digest('hex')), key).toString('base64url')}; };
  const call = async (m, p, body = '', ...k) => { const r = await fetch(B + p, {method: m, body: body || undefined, headers: heads(m, p, body, ...k)}); return {c: r.status, j: await r.json()}; }, say = (o = {}) => call('POST', '/v1/signin', JSON.stringify(o));
  const hello = await (await fetch(B + '/v1/hello')).json(); let r = await call('GET', '/v1/info'); ok(r.j.can.includes('signin') && r.j.can.includes('signin-asks') && r.j.can.includes('carry')); is([r.j.internet, r.j.own_internet], [true, true]);

  // who may: only a computer this console is paired with
  const other = crypto.generateKeyPairSync('ed25519'), OP = other.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url'); for (const [m, p] of [['GET', '/v1/signin'], ['POST', '/v1/signin'], ['GET', '/v1/carry']]) is((await call(m, p, m === 'POST' ? '{}' : '', other.privateKey, OP)).c, 401, m + p); is((await fetch(B + '/v1/signin')).status, 401); is(asked.length, 0);

  // the code comes with the console's own signature over it, and stands in no log
  r = await call('GET', '/v1/signin'); is(r, {c: 200, j: {state: 'none', mark: ''}}); r = await say(); is(r.c, 200); is(r.j.code, 'QWERTY');
  const devPub = crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(hello.device_pub, 'base64url')]), format: 'der', type: 'spki'}), signed = c => crypto.verify(null, Buffer.from('r36-link-v1 signin\n' + PUB + '\n' + hello.device_id + '\n' + c), devPub, Buffer.from(r.j.proof, 'base64url'));
  ok(signed('QWERTY') && !signed('ZZZZZZ'), 'another code in its place is seen');

  // never: another account, somebody who signed out here (but for a press), a game on the screen
  const starts = () => asked.filter(x => x.includes('start=1')).length, s0 = starts(); Object.assign(ME, {state: 'in', mark: 'abc'}); is(await say(), {c: 409, j: {error: 'signed in', mark: 'abc'}}); is(await say({asked: true}), {c: 409, j: {error: 'signed in', mark: 'abc'}});
  for (const state of ['left', 'again']) { Object.assign(ME, {state, mark: ''}); is(await say(), {c: 409, j: {error: 'signed out here'}}, state); is(await say({asked: 'yes'}), {c: 409, j: {error: 'signed out here'}}); } is(starts(), s0); is((await say({asked: true})).c, 200);
  Object.assign(ME, {state: 'none'}); game = 'blackline'; is(await say(), {c: 409, j: {error: 'busy'}}); game = null; given = {status: 'error', error: 'x'}; is((await say()).c, 503); given = {status: 'pending', code: 'QWERTY'};

  // IT ASKS FIRST, on its own screen: whose account, and nothing of a sign-in before the yes
  const begun = () => asked.filter(x => x.includes('start=1')).length; cards.length = 0; reply = null; let b0 = begun(); const waits = say({name: 'Sam'}); await sleep(600); is(cards.length, 1); is([cards[0].signin, cards[0].account], [true, 'Sam']); is(begun(), b0, 'nothing has begun while the card is up'); is((await say({name: 'Sam'})).j, {error: 'busy'}, 'one card at a time');
  writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: cards[0].id, yes: true})); is((await waits).j.code, 'QWERTY'); is(begun(), b0 + 1); ok(!existsSync(ASK));
  // whose: a name and no address, short, one line; an app that says none: the computer's name
  reply = {yes: true}; for (const [name, want] of [['  Sam\n\u202e Lee ', {account: 'Sam Lee'}], ['a@b.example', {app_name: 'Test PC'}], [undefined, {app_name: 'Test PC'}], [7, {app_name: 'Test PC'}], ['x'.repeat(90), {account: 'x'.repeat(40)}]]) { cards.length = 0; await say({name}); is({...cards[0], id: 0, until: 0}, {id: 0, signin: true, ...want, until: 0}); }
  // nobody could see it: no No, asked again later
  b0 = begun(); reply = {yes: false, why: 'busy'}; is(await say(), {c: 409, j: {error: 'busy'}}); reply = null; is(await say(), {c: 409, j: {error: 'busy'}}, 'no answer at all'); ok(!existsSync(ASK)); is(begun(), b0);
  // Not now: not asked again, but for a press in the app, until the cable is plugged in again
  reply = {yes: false, why: 'no'}; is(await say(), {c: 409, j: {error: 'not now'}}); cards.length = 0; for (let i = 0; i < 3; i++) is(await say(), {c: 409, j: {error: 'not now'}}); is(cards.length, 0, 'no second card'); is(begun(), b0); reply = {yes: true}; is((await say({asked: true})).c, 200, 'pressed in the app'); is(cards.length, 1); is((await say()).j, {error: 'not now'});
  rmSync(CABLE); await sleep(2600); writeFileSync(CABLE, ''); await sleep(2600); cards.length = 0; is((await say()).c, 200, 'plugged in again'); is(cards.length, 1);
  // another account signed in by hand while the card was up: it stays
  b0 = begun(); reply = null; cards.length = 0; const late = say(); await sleep(400); Object.assign(ME, {state: 'in', mark: 'other'}); writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: cards[0].id, yes: true})); is(await late, {c: 409, j: {error: 'signed in', mark: 'other'}}); is(begun(), b0); cards.length = 0; is((await say({asked: true})).j.error, 'signed in'); is(cards.length, 0, 'signed in: no card at all'); Object.assign(ME, {state: 'none', mark: ''});
  // the app goes while the card is up: the card goes, nothing begins, and that is no Not now
  { const body = '{}', q = http.request({host: '127.0.0.1', port: PORT, method: 'POST', path: '/v1/signin', headers: heads('POST', '/v1/signin', body), agent: false}); q.on('error', () => {}); q.end(body); await sleep(500); ok(existsSync(ASK)); q.destroy(); await sleep(400); ok(!existsSync(ASK), 'the card is taken away'); await sleep(300); is(begun(), b0); reply = {yes: true}; is((await say()).c, 200); }

  // the internet of its own: nothing is carried
  is(await call('GET', '/v1/carry'), {c: 409, j: {error: 'own internet'}}); ok(!existsSync(CARRY));
  // none: it says so, nobody is signed in blindly, and a paired computer that asks makes the door
  writeFileSync(ROUTES, cable); r = await call('GET', '/v1/info'); is([r.j.internet, r.j.own_internet], [false, false]); is(await say(), {c: 409, j: {error: 'no internet'}});
  is(await call('GET', '/v1/carry'), {c: 200, j: {open: []}}, 'held, then nothing was wanted'); ok(existsSync(CARRY)); r = await call('GET', '/v1/info'); is([r.j.internet, r.j.own_internet], [true, false]); is((await say()).c, 200);
  // a line: the console's program asks its door, the computer opens it and comes back, the bytes go both ways
  const site = net.createServer(s => s.on('data', b => s.write('site heard ' + b))); await new Promise(k => site.listen(0, '127.0.0.1', k)); site.unref();
  const knock = to => new Promise(k => { const q = http.request({host: '127.0.0.1', port: JSON.parse(readFileSync(CARRY, 'utf8')).port, method: 'CONNECT', path: to, agent: false}); q.on('connect', (r2, s) => { s.on('error', () => {}); k({c: r2.statusCode, s}); }); q.on('error', () => k({c: 0})); q.end(); });
  const held0 = call('GET', '/v1/carry'); await sleep(50);   // (a computer that carries is there meanwhile: on a busy machine these seven took longer than the time between two calls)
  for (const bad of ['192.168.0.1:443', '127.0.0.1:443', 'example.com:443', 'r36sgames.com:22', 'r36sgames.com.example.com:443', 'evilr36sgames.com:443', 'router:80']) is((await knock(bad)).c, 403, bad);
  await held0;
  const bring = async (w, want = 101) => { const p = '/v1/carry/' + w.id, h = heads('GET', p); return new Promise((k, no) => { const q = http.request({host: '127.0.0.1', port: PORT, path: p, headers: {...h, Connection: 'Upgrade', Upgrade: 'r36-carry'}, agent: false}); q.on('upgrade', (r2, s) => { s.on('error', () => {}); if (r2.statusCode !== want) no(new Error('' + r2.statusCode)); const o = net.connect(site.address().port, '127.0.0.1'); o.on('error', () => {}); s.pipe(o); o.pipe(s); k(101); }); q.on('response', r2 => { r2.resume(); k(r2.statusCode); }); q.on('error', no); q.end(); }); };
  const poll = call('GET', '/v1/carry'); await sleep(100); const line = knock('r36sgames.com:443'); r = await poll; is(r.j.open.length, 1); is([r.j.open[0].host, r.j.open[0].port], ['r36sgames.com', 443]); is(await bring(r.j.open[0]), 101); const L = await line; is(L.c, 200);
  const got = new Promise(k => L.s.once('data', b => k(String(b)))); L.s.write('locked bytes'); is(await got, 'site heard locked bytes'); is(await bring(r.j.open[0]), 404, 'a line is taken once'); L.s.destroy();
  // the computer cannot open one: the console's program hears it at once
  const p2 = call('GET', '/v1/carry'), l2 = knock('dl.r36sgames.com:443'); const w2 = (await p2).j.open[0]; is((await call('GET', '/v1/carry/' + w2.id + '?no=1')).j, {ok: true}); is((await l2).c, 502);
  // its own Wi-Fi is back: the door goes
  writeFileSync(ROUTES, wifi); for (let i = 0; i < 60 && existsSync(CARRY); i++) await sleep(100); ok(!existsSync(CARRY)); r = await call('GET', '/v1/info'); is([r.j.internet, r.j.own_internet], [true, true]);
  // THE COMPUTER GOES: the door is shut in under two seconds, and every line through it is closed with it. The app that ends; the cable pulled out, where no call and no line hears anything by itself
  writeFileSync(ROUTES, cable); for (const how of ['the app ends', 'the app ends between two calls', 'the cable is pulled out']) { const p3 = call('GET', '/v1/carry'); await sleep(150); const l3 = knock('r36sgames.com:443'), w3 = (await p3).j.open[0]; is(await bring(w3), 101, how); const open = await l3; let shut = 0; open.s.on('close', () => { shut = Date.now(); }); open.s.resume();
    const hold = http.request({host: '127.0.0.1', port: PORT, path: '/v1/carry', headers: heads('GET', '/v1/carry'), agent: false}, r2 => r2.resume()); hold.on('error', () => {}); if (how !== 'the app ends between two calls') { hold.end(); await sleep(300); } ok(existsSync(CARRY) && !shut, how + ': open until then'); const t0 = Date.now(); if (how === 'the app ends') hold.destroy(); if (how === 'the cable is pulled out') rmSync(CABLE);
    while ((existsSync(CARRY) || !shut) && Date.now() - t0 < 6000) await sleep(20); const ms = Date.now() - t0; ok(!existsSync(CARRY) && shut && ms < 2000, how + ': ' + ms + ' ms, line closed ' + !!shut); console.log('  ' + how + ': shut after ' + ms + ' ms'); is((await call('GET', '/v1/info')).j.internet, false); hold.destroy(); writeFileSync(CABLE, ''); await sleep(100); }
  // held call after held call, with a line open: it stays open, nothing shuts between two calls
  { let on = true, gaps = 0; const app = (async () => { while (on) await call('GET', '/v1/carry').then(async a => { for (const w of a.j.open || []) bring(w).catch(() => {}); }); })(); await sleep(300); const s4 = await knock('r36sgames.com:443'); is(s4.c, 200); let shut = false; s4.s.on('close', () => { shut = true; }); s4.s.resume(); for (let i = 0; i < 100; i++) { await sleep(50); if (!existsSync(CARRY)) gaps++; } is([gaps, shut], [0, false], 'five seconds, three calls'); on = false; await app; s4.s.destroy(); }
  ok(!/QWERTY|proof|locked bytes/.test(out), 'no code and nothing of what went through is in the log');
  console.log('test-link-signin: ' + n + ' checks, all right');
} finally { srv.kill(); await sleep(200); try { rmSync(ROOT, {recursive: true, force: true}); } catch {} }
process.exit(process.exitCode || 0);
