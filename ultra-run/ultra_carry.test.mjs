// Checked-against: ultra_carry.mjs and the OS's test-link-signin.mjs (the other end). 28 Dec 2026.
// A console with no internet asks a pretend website through the computer: a pretend door on this computer stands for the cable. Nothing leaves 127.0.0.1.
//   node --test ultra-run/ultra_carry.test.mjs
import './own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import {execFileSync, spawn} from 'node:child_process'; import {fileURLToPath} from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), T = fs.mkdtempSync(path.join(os.tmpdir(), 'carry-'));
let ssl = true; try { execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '//CN=site.test'.slice(process.platform === 'win32' ? 0 : 1), '-addext', 'subjectAltName=DNS:site.test', '-keyout', path.join(T, 'k.pem'), '-out', path.join(T, 'c.pem')], {stdio: 'pipe', env: {...process.env, MSYS_NO_PATHCONV: '1'}}); } catch (e) { ssl = false; }
test('through the computer: the website answers, the door sees only locked bytes and only the name, and without the file nothing is changed', {skip: !ssl && 'no openssl here'}, async () => {
  const site = https.createServer({key: fs.readFileSync(path.join(T, 'k.pem')), cert: fs.readFileSync(path.join(T, 'c.pem'))}, (q, r) => r.end('hello ' + (q.headers.authorization || ''))); await new Promise(k => site.listen(0, '127.0.0.1', k));
  const local = http.createServer((q, r) => r.end('here')); await new Promise(k => local.listen(0, '127.0.0.1', k));
  const asked = []; let bytes = ''; const door = http.createServer(); door.on('connect', (q, s) => { asked.push(q.url); s.on('error', () => {}); if (q.url !== 'site.test:443') { s.end('HTTP/1.1 502 no\r\n\r\n'); return; } const o = net.connect(site.address().port, '127.0.0.1', () => { s.write('HTTP/1.1 200 ok\r\n\r\n'); s.on('data', b => { bytes += b.toString('latin1'); }); s.pipe(o); o.pipe(s); }); o.on('error', () => s.destroy()); }); await new Promise(k => door.listen(0, '127.0.0.1', k));
  for (const s of [site, local, door]) s.unref();
  const child = `import {follow} from './ultra_carry.mjs'; import fs from 'node:fs'; const F = process.env.R36_LINK_RUN + '/carry.json', out = {};
    const get = u => fetch(u, {headers: {authorization: 'Bearer the-key'}, signal: AbortSignal.timeout(5000)}).then(r => r.text()).catch(e => 'no');
    out.port0 = follow(); out.before = await get('https://site.test/'); fs.writeFileSync(F, JSON.stringify({port: ${door.address().port}})); out.on = follow() > 0;
    out.site = await get('https://site.test/'); out.again = await get('https://site.test/x'); out.local = await get('http://127.0.0.1:${local.address().port}/'); out.other = await get('https://elsewhere.test/');
    fs.rmSync(F); out.off = follow(); out.after = await get('https://site.test/'); out.localAfter = await get('http://127.0.0.1:${local.address().port}/'); console.log(JSON.stringify(out)); process.exit(0);`;
  const c = spawn(process.execPath, ['--input-type=module', '-e', child], {cwd: HERE, env: {...process.env, NODE_OPTIONS: '', R36_LINK_RUN: T, NODE_EXTRA_CA_CERTS: path.join(T, 'c.pem')}}); let o = '', e = ''; c.stdout.on('data', b => { o += b; }); c.stderr.on('data', b => { e += b; }); await new Promise(k => c.on('close', k));
  const r = JSON.parse(o || '{}'); assert.deepEqual(r, {port0: 0, before: 'no', on: true, site: 'hello Bearer the-key', again: 'hello Bearer the-key', local: 'here', other: 'no', off: 0, after: 'no', localAfter: 'here'}, e);
  assert.ok(asked.includes('elsewhere.test:443') && asked.includes('site.test:443'), String(asked)); assert.ok(bytes.length > 100 && !bytes.includes('the-key') && !bytes.includes('Bearer'), 'the key is not readable on the way');
  site.close(); local.close(); door.close(); site.closeAllConnections(); local.closeAllConnections();
});
// (an R36S has no radio, so it always counted as connected and had looked in vain long before the cable came)
test('a computer begins to carry the internet: that is a moment, at once, once', async () => {
  const {makeSync} = await import('./ultra_sync.mjs'), S = path.join(T, 'st'); fs.mkdirSync(S, {recursive: true}); let on = false; const looks = [];
  const s = makeSync({L: {state: S}, site: async () => ({status: 200, j: {}}), installed: () => ({}), busy: async () => null, network: () => ({ok: true, up: true}), tick: async w => { looks.push(w); return true; }, playing: () => false, dark: () => false, carried: () => on}).start({first: 0, look: 20});
  const till = async n => { for (let i = 0; i < 100 && looks.length < n; i++) await new Promise(k => setTimeout(k, 20)); }; await till(1); assert.deepEqual(looks, ['start']); await new Promise(k => setTimeout(k, 150)); assert.equal(looks.length, 1, 'five minutes between two looks');
  on = true; await till(2); assert.deepEqual(looks, ['start', 'wifi']); await new Promise(k => setTimeout(k, 150)); assert.equal(looks.length, 2); s.stop(); });
