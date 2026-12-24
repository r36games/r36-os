// Test of link.mjs with a SLOW sender: a file that takes longer than a small call may, a stalled one, a repeated one, a full drive's half file.
// Checked-against: test-link.mjs (its stand-ins for the drive and state; that test sends everything at once, so it never saw the limits)
//   node build/r36s-image/test-link-slow.mjs [link.mjs]          quick, with short limits
//   REAL=1 node build/r36s-image/test-link-slow.mjs [link.mjs]   the real limits: 47 MiB sent over 135 seconds
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, readlinkSync, renameSync} from 'node:fs';
import {spawn} from 'node:child_process'; import http from 'node:http';
import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const LINK = path.resolve(process.argv[2] || path.join(import.meta.dirname, 'overlay/usr/local/lib/r36/link.mjs')), REAL = process.env.REAL === '1';
const ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'slow-')), D = n => { const p = path.join(ROOT, n); mkdirSync(p, {recursive: true}); return p; };
const DIR = D('state'), RUN = D('run'), DRIVE = D('drive'), SITE = D('site'), BOOT = D('boot'), ETC = D('etc'), READY = path.join(ROOT, 'ready'); D('rtstate');
writeFileSync(path.join(DRIVE, '.r36games'), ''); writeFileSync(path.join(ROOT, 'wifi'), ''); writeFileSync(path.join(ETC, 'device.json'), '{"name":"R36S"}'); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.10');
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
writeFileSync(path.join(DIR, 'trusted.json'), JSON.stringify([{pub: PUB, name: 'Test PC'}]));
const names = readFileSync(path.join(import.meta.dirname, 'test-link.mjs'), 'utf8');
const env = {...process.env, R36_LINK_READY: READY, R36_LINK_WIFI_FILE: path.join(ROOT, 'wifi'), R36_LINK_MDNS: '0', R36_STATE_DIR: path.join(ROOT, 'rtstate'), R36_USB_DRIVE_FLAG: path.join(RUN, 'given'), R36_LINK_UP: '1',
  R36_IMPORT: path.join(import.meta.dirname, 'overlay/usr/local/lib/r36/import-games.mjs'), R36_RUNTIME: D('runtime'), R36_LAUNCHER_URL: 'http://127.0.0.1:0',
  R36_LINK_ADDR: '127.0.0.1', R36_LINK_PORT: '0', R36_LINK_DIR: DIR, R36_LINK_RUN: RUN, R36_DRIVE: DRIVE, R36_SITE: SITE, R36_BOOT: BOOT, R36_ETC: ETC, ...(REAL ? {} : {R36_LINK_BODY_MS: '2000', R36_LINK_STALL_MS: '2500'})};
for (const k of ['R36_LINK_ADDR', 'R36_LINK_PORT', 'R36_LINK_DIR', 'R36_LINK_RUN', 'R36_DRIVE', 'R36_SITE', 'R36_BOOT', 'R36_ETC']) if (!names.includes(k)) console.error('note: test-link.mjs has no', k);
let out = ''; const srv = spawn(process.execPath, [LINK], {env, stdio: ['ignore', 'pipe', 'inherit']}); srv.stdout.on('data', d => out += d);
const sleep = ms => new Promise(r => setTimeout(r, ms)), sha = b => crypto.createHash('sha256').update(b).digest('hex');
let port; const signedHead = (p, b, t) => ({'X-R36-Key': PUB, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\nPUT\n' + p + '\n' + t + '\n' + sha(b)), privateKey).toString('base64url'), 'Content-Length': b.length});
// sent in steps over ms; stopAt: after that share nothing more is sent
const put = (p, b, ms, {head = signedHead(p, b, Date.now()), stopAt = 1} = {}) => new Promise(ok => { const t0 = Date.now(), steps = Math.max(1, Math.round(ms / 250)), q = http.request({host: '127.0.0.1', port, method: 'PUT', path: p, headers: head, agent: false}, r => {
    let s = ''; r.on('data', d => s += d); r.on('end', () => { over = true; ok({status: r.statusCode, j: (() => { try { return JSON.parse(s); } catch { return {}; } })(), s: (Date.now() - t0) / 1000}); }); });
  let over = false; q.on('error', e => { over = true; ok({status: 0, why: e.code, s: (Date.now() - t0) / 1000}); });
  (async () => { for (let i = 0; i < steps && !over; i++) { if (i / steps >= stopAt) return; q.write(b.subarray(Math.floor(b.length * i / steps), Math.floor(b.length * (i + 1) / steps))); if (i < steps - 1) await sleep(250); } if (!over) q.end(); })(); });
const page = n => Buffer.concat([Buffer.from('<!doctype html><title>x</title>'), crypto.randomBytes(n).toString('base64')].map(x => Buffer.from(x)));
try {
  for (let i = 0; i < 100 && !existsSync(READY); i++) await sleep(50); port = +readFileSync(READY, 'utf8');
  if (REAL) {
    const b = Buffer.alloc(47 * 1024 * 1024, 32); page(1024).copy(b);
    const r = await put('/v1/games/slow.html', b, 135e3);
    assert.equal(r.status, 200, JSON.stringify(r)); assert.ok(r.s > 120); assert.equal(r.j.state, 'installed');
    assert.equal(sha(readFileSync(path.join(DRIVE, 'slow.html'))), sha(b));
    console.log('link-slow real: 47 MiB installed after', r.s, 's, exact bytes verified');
  }
  else {
    const parts = () => readdirSync(path.join(DIR, 'incoming')).filter(f => f.endsWith('.part')), fds = () => readdirSync('/proc/' + srv.pid + '/fd').filter(f => { try { return readlinkSync('/proc/' + srv.pid + '/fd/' + f).includes('.part'); } catch { return false; } }).length;
    let b = page(3e5), r = await put('/v1/games/slow.html', b, 6000); assert.equal(r.status, 200, 'three times longer than a small call may take, but always coming: ' + JSON.stringify(r));
    // signed 118 s ago as it arrives, 123 s as it ends: the arrival counts
    b = page(1e5); r = await put('/v1/games/edge.html', b, 5000, {head: signedHead('/v1/games/edge.html', b, Date.now() - 118e3)}); assert.equal(r.status, 200, 'fresh when it came: ' + JSON.stringify(r));
    b = page(1000); r = await put('/v1/games/old.html', b, 0, {head: signedHead('/v1/games/old.html', b, Date.now() - 125e3)}); assert.equal(r.status, 401); assert.equal(r.j.error, 'stale');
    // a copy of a call that is still on its way: one of the two is taken
    b = page(1e5); const head = signedHead('/v1/games/twice.html', b, Date.now()), two = await Promise.all([put('/v1/games/twice.html', b, 500, {head}), put('/v1/games/twice.html', b, 3000, {head})]); assert.deepEqual(two.map(x => x.status).sort(), [200, 401]); assert.equal(two.find(x => x.status === 401).j.error, 'replay');
    // stops half way: ended, nothing left behind, the file closed
    b = page(3e5); r = await put('/v1/games/stuck.html', b, 4000, {stopAt: 0.25}); assert.notEqual(r.status, 200); assert.ok(r.s > 2.4 && r.s < 8, 'ended by the stall limit: ' + r.s); await sleep(300); assert.deepEqual(parts(), []); if (process.platform === 'linux') assert.equal(fds(), 0, 'the half file is closed');
    // a computer nobody trusted does not get the long limit, nor does a small call
    r = await new Promise(ok => { const t0 = Date.now(), q = http.request({host: '127.0.0.1', port, method: 'POST', path: '/v1/pair', headers: {'Content-Length': 1000}, agent: false}, x => { x.resume(); ok({s: (Date.now() - t0) / 1000, status: x.statusCode}); }); q.on('error', e => ok({s: (Date.now() - t0) / 1000, why: e.code})); const t = setInterval(() => { if (q.destroyed) clearInterval(t); else q.write('x'); }, 200); });
    assert.ok(r.s < 5, 'a small call that trickles is ended: ' + JSON.stringify(r));
    // cut off half way, then only the rest is sent
    const signed = (m, q, hash) => { const t = Date.now(); return {'X-R36-Key': PUB, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + q + '\n' + t + '\n' + hash), privateKey).toString('base64url')}; };
    const ask = async h => { await sleep(3); return (await (await fetch('http://127.0.0.1:' + port + '/v1/part/' + h, {headers: signed('GET', '/v1/part/' + h, sha(Buffer.alloc(0)))})).json()).have; };
    const rest = (p, f, from, o = {}) => { const h = o.whole || sha(f), q = p + '?whole=' + h + '&size=' + f.length + '&from=' + from, c = o.body || f.subarray(from); return put(q, c, o.ms || 0, {stopAt: o.stopAt || 1, head: {...signed('PUT', q, o.sign || h), 'Content-Length': c.length}}); };
    assert.equal((await (await fetch('http://127.0.0.1:' + port + '/v1/hello')).json()).resume, true);
    for (const [p, where] of [['/v1/games/cut.html', path.join(DRIVE, 'cut.html')], ['/v1/media/movies/cut.mp4', path.join(DRIVE, 'Movies', 'cut.mp4')]]) {
      const f = page(6e5), h = sha(f); assert.equal(await ask(h), 0); r = await rest(p, f, 0, {ms: 4000, stopAt: 0.5}); assert.notEqual(r.status, 200); await sleep(400);
      const have = await ask(h); assert.ok(have > f.length * 0.4 && have < f.length * 0.6, p + ' kept ' + have + ' of ' + f.length); assert.ok(!existsSync(where), 'nothing put on yet');
      r = await rest(p, f, have - 1); assert.equal(r.status, 409); assert.equal(r.j.have, have); r = await rest(p, f, have, {sign: sha(Buffer.from('x'))}); assert.equal(r.status, 401); assert.equal(await ask(h), have, 'a wrong signature changes nothing');
      r = await rest(p, f, have); assert.equal(r.status, 200, JSON.stringify(r)); assert.equal(await ask(h), 0); if (p.includes('media')) assert.equal(sha(readFileSync(where)), h);
      else { const all = [DRIVE, path.join(DIR, 'incoming')].flatMap(d => readdirSync(d).filter(n => n.startsWith('cut.html')).map(n => path.join(d, n))); assert.ok(all.length && all.every(x => sha(readFileSync(x)) === h), 'the joined file is the file'); } }
    { const f = page(6e5), h = sha(f); await rest('/v1/games/bad.html', f, 0, {ms: 4000, stopAt: 0.5}); await sleep(400); const have = await ask(h); r = await rest('/v1/games/bad.html', f, have, {body: crypto.randomBytes(f.length - have)}); assert.equal(r.status, 400); assert.equal(await ask(h), 0, 'a wrong rest: all of it thrown away');
      assert.ok(!existsSync(path.join(DRIVE, 'bad.html')) && !existsSync(path.join(DIR, 'incoming', 'bad.html'))); }
    { const hs = []; for (let i = 0; i < 3; i++) { const f = page(4e5); hs.push(sha(f)); await rest('/v1/games/many' + i + '.html', f, 0, {ms: 2000, stopAt: 0.5}); await sleep(300); } const k = []; for (const h of hs) k.push(await ask(h)); assert.equal(k[0], 0, 'the oldest of three is gone'); assert.ok(k[2] > 0); }
    // A failed copy of an update must keep the old game and retry without a restart.
    const blocked = path.join(DRIVE, 'blocked.html'), waiting = path.join(DIR, 'incoming', 'blocked.html');
    const original = page(1000), update = page(6000);
    r = await rest('/v1/games/blocked.html', original, 0); assert.equal(r.j.state, 'installed');
    mkdirSync(blocked + '.part'); // copyFileSync cannot replace a directory
    r = await rest('/v1/games/blocked.html', update, 0); assert.equal(r.status, 200); assert.equal(r.j.state, 'queued');
    assert.deepEqual(readFileSync(blocked), original); assert.deepEqual(readFileSync(waiting), update);
    r = await put('/v1/games/after.html', page(1000), 0); assert.equal(r.j.state, 'installed', 'another game can be added');
    renameSync(blocked + '.part', path.join(ROOT, 'unblocked'));
    const tile = path.join(SITE, 'my-blocked', 'index.html');
    for (let i = 0; i < 100 && !(existsSync(tile) && readFileSync(tile).includes(update.subarray(-128))); i++) await sleep(100);
    assert.ok(!existsSync(waiting)); assert.deepEqual(readFileSync(blocked), update);
    assert.ok(readFileSync(tile).includes(update.subarray(-128)), 'the tile was updated by a retry');
    if (process.platform === 'linux') assert.equal(fds(), 0);
    else console.log('link-slow: /proc file descriptor checks require Linux');
    console.log('link-slow: slow uploads, stale and repeated requests, stalls, game and film resume, failed copy and automatic retry passed'); }
} catch (e) { console.error(out); throw e; } finally { srv.kill(); }
