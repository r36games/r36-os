#!/usr/bin/env node
// Checked-against: build/r36s-image/overlay/usr/local/lib/r36/link.mjs (protocol 1: hello, pair, signed calls) and the desktop app's
// src/link.rs (r36games/r36-games-desktop PR 9: the same key format, signing string and pinning). For OUR machines (the test box): the
// same app link a user's R36 Games app uses, from a shell, so debugging needs no ssh.
//   heat: GET /v1/heat, read only (the sensors, the clocks and their ceilings, the power supplies, which reading the runtime takes)
//   node link-client.mjs pair | info | games | report | heat | logs [unit] [n] | install <file.zip|.html> | push <path under /opt/r36> <file>
// R36_LINK_URL (default http://10.55.0.2:8740), R36_LINK_HOME (default ~/.config/r36-link: key.pem, consoles.json pinned keys).
import crypto from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync, existsSync, statSync, createReadStream} from 'node:fs';
import os from 'node:os'; import path from 'node:path';
const URL0 = (process.env.R36_LINK_URL || 'http://10.55.0.2:8740').replace(/\/$/, ''), HOME = process.env.R36_LINK_HOME || path.join(os.homedir(), '.config', 'r36-link');
mkdirSync(HOME, {recursive: true, mode: 0o700});
const KF = path.join(HOME, 'key.pem'), PF = path.join(HOME, 'consoles.json');
if (!existsSync(KF)) writeFileSync(KF, crypto.generateKeyPairSync('ed25519').privateKey.export({format: 'pem', type: 'pkcs8'}), {mode: 0o600});
const KEY = crypto.createPrivateKey(readFileSync(KF)), PUB = crypto.createPublicKey(KEY).export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
const pins = () => { try { return JSON.parse(readFileSync(PF, 'utf8')); } catch { return {}; } };
const devKey = s => crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(s, 'base64url')]), format: 'der', type: 'spki'});
const code = crypto.createHash('sha256').update(Buffer.from(PUB, 'base64url')).digest('hex').slice(0, 6).toUpperCase();
let offset = 0;
// (0.3.7) a hello the console refuses (429 "wait": its limit per minute) is asked again for up to a minute, and an answer with no key
// is never taken for the console: before, pair compared the proof against an empty hello and said "the console proof does not check"
async function hello() {
  for (let i = 0, t0 = Date.now(); ; i++) {
    let r = null, h = null;
    try { r = await fetch(URL0 + '/v1/hello', {headers: {'X-R36-Key': PUB}, signal: AbortSignal.timeout(3000)}); h = await r.json(); } catch (e) { h = {error: e.message}; }
    if (r && r.ok && h && h.device_pub && h.device_id) { offset = h.time - Date.now(); return h; }
    if (Date.now() - t0 > 60e3) { console.error('the console at', URL0, 'keeps answering hello with', r ? r.status : 'nothing', JSON.stringify(h) + ': try again in a minute'); process.exit(1); }
    await new Promise(ok => setTimeout(ok, Math.min(10e3, 1000 * 2 ** Math.min(i, 3)))); } }
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const shaFile = f => new Promise((ok, no) => { const h = crypto.createHash('sha256'); createReadStream(f).on('data', c => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', no); });
async function signed(method, target, body = null, hash = null) {
  const t = Date.now() + offset, s = crypto.sign(null, Buffer.from('r36-link-v1\n' + method + '\n' + target + '\n' + t + '\n' + (hash || sha(body || Buffer.alloc(0)))), KEY).toString('base64url');
  const r = await fetch(URL0 + target, {method, body: body ?? undefined, duplex: body && typeof body.pipe === 'function' ? 'half' : undefined,
    headers: {'X-R36-Key': PUB, 'X-R36-Time': String(t), 'X-R36-Sig': s, ...(body && body.len != null ? {'Content-Length': String(body.len)} : {})}});
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { j = {raw: txt}; } if (!r.ok) { console.error('console said', r.status, JSON.stringify(j)); process.exit(1); } return j; }
const enc = p => p.split('/').map(encodeURIComponent).join('/');
const [cmd, a, b] = process.argv.slice(2);
const h = await hello(); const pinned = pins()[h.device_id];
if (pinned && pinned.device_pub !== h.device_pub) { console.error('this console answers with another key than the one paired: not trusted (pair again only if you know why)'); process.exit(1); }
if (cmd === 'pair') {
  if (h.trusted && pinned) { console.log('already paired with', pinned.name); process.exit(0); }
  console.log('Press A on the console to trust this computer (code ' + code + ')');
  const r = await fetch(URL0 + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB, app_name: os.hostname().slice(0, 40)}), signal: AbortSignal.timeout(80e3)}); const j = await r.json();
  if (r.status !== 200) { console.error('not paired:', r.status, j.error); process.exit(1); }
  if (j.device_pub !== h.device_pub || !crypto.verify(null, Buffer.from('r36-link-v1 pair\n' + PUB + '\n' + j.device_id), devKey(j.device_pub), Buffer.from(j.proof, 'base64url'))) { console.error('the console proof does not check: not paired'); process.exit(1); }
  writeFileSync(PF, JSON.stringify({...pins(), [j.device_id]: {device_pub: j.device_pub, name: j.name, at: Date.now()}}, null, 1)); console.log('paired:', j.name, '(' + j.device_id + ')'); process.exit(0);
}
if (!h.trusted || !pinned) { console.error('not paired with this console: run "pair" first'); process.exit(1); }
if (cmd === 'info' || cmd === 'games' || cmd === 'report' || cmd === 'heat') console.log(JSON.stringify(await signed('GET', '/v1/' + cmd), null, 1));
else if (cmd === 'logs') { const q = new URLSearchParams(); if (a) q.set('unit', a); if (b) q.set('n', b); const j = await signed('GET', '/v1/logs' + (q.size ? '?' + q : ''));
  process.stdout.write(j.journal); for (const [f, t] of Object.entries(j.files || {})) process.stdout.write('\n==== ' + f + '\n' + t); }
else if (cmd === 'install' || cmd === 'push') { const f = cmd === 'install' ? a : b; if (!f || !existsSync(f)) { console.error('no such file'); process.exit(1); }
  const target = cmd === 'install' ? '/v1/games/' + encodeURIComponent(path.basename(f)) : '/v1/runtime/' + enc(a || ''); const st = createReadStream(f); st.len = statSync(f).size;
  console.log(JSON.stringify(await signed('PUT', target, st, await shaFile(f)))); }
else if (cmd === 'kernel') console.log(JSON.stringify(a ? await signed('POST', '/v1/dev/kernel', Buffer.from(JSON.stringify({next: a}))) : await signed('GET', '/v1/dev/kernel')));
else if (cmd === 'power' && (a === 'restart' || a === 'off')) { const body = Buffer.from(JSON.stringify({action: a})); console.log(JSON.stringify(await signed('POST', '/v1/power', body))); }
// (0.3.10) a test card only: a signed test runtime sent (test-runtime.sh makes it), a game started with it, a system signed with the test key put on the spare side
else if (cmd === 'testruntime' && a) { const j = await signed('POST', '/v1/dev/runtime', Buffer.from(JSON.stringify({manifest: readFileSync(path.join(a, 'manifest.json'), 'utf8'), sig: readFileSync(path.join(a, 'manifest.sig'), 'utf8').trim()}))); if (j.have) console.log('it is on the console already:', j.name);
  else { const f = path.join(a, 'bundle.tar.zst'), st = createReadStream(f); st.len = statSync(f).size; console.log(JSON.stringify(await signed('PUT', '/v1/dev/runtime/' + j.id, st, await shaFile(f)))); } }
else if (cmd === 'try' && a && b) console.log(JSON.stringify(await signed('POST', '/v1/launch', Buffer.from(JSON.stringify({id: a, runtime: b, ...JSON.parse(process.argv[5] || '{}')})))));
else if (cmd === 'update' && a) { const man = readFileSync(path.join(a, 'manifest.json'), 'utf8'), m = JSON.parse(man), j = await signed('POST', '/v1/update', Buffer.from(JSON.stringify({manifest: man, sig: JSON.parse(readFileSync(path.join(a, 'manifest.json.sig'), 'utf8')), sha256: m.sha256, size: m.size})));
  const f = path.join(a, 'bundle.tar.zst'), st = createReadStream(f); st.len = statSync(f).size; console.log(JSON.stringify(await signed('PUT', '/v1/update/' + j.id, st, await shaFile(f)))); for (let was = ''; ;) { const s = await signed('GET', '/v1/update/status'), t = s.stage + ' ' + Math.round(100 * s.done / (s.total || 1)) + ' % ' + (s.error || ''); if (t !== was) console.log(was = t); if (/ready|done|failed/.test(s.stage)) break; await new Promise(r => setTimeout(r, 1000)); } }
else if (cmd === 'trial') console.log(JSON.stringify(a ? await signed('POST', '/v1/dev/trial', Buffer.from(JSON.stringify({next: a}))) : await signed('GET', '/v1/dev/trial')));
else { console.error('use: testruntime <folder> | try <game> <runtime> [json] | update <folder> | pair | info | games | report | heat | logs [unit] [n] | install <file> | push <runtime path> <file> | kernel [bench|normal] | trial [best|mem|gpu|normal|plain] | power restart|off'); process.exit(2); }
