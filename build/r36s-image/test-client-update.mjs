// Checked-against: build/link-client.mjs (update), overlay link.mjs and ota-link.mjs (what hello, POST and PUT /v1/update and /v1/update/status answer). 27 Dec 2026.   node build/r36s-image/test-client-update.mjs
// A CONNECTION THAT DROPS IS NOT A NO: a stand-in console takes an update, or not, and goes away at a bad moment. What the program says, and how it ends, must be what happened there
import http from 'node:http'; import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict'; import {mkdtempSync, writeFileSync} from 'node:fs'; import {spawn} from 'node:child_process';
const T = mkdtempSync(path.join(os.tmpdir(), 'client-update-')), C = path.join(import.meta.dirname, '..', 'link-client.mjs'), raw = k => k.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
const dev = raw(crypto.generateKeyPairSync('ed25519').publicKey), other = raw(crypto.generateKeyPairSync('ed25519').publicKey), bundle = crypto.randomBytes(300000);
writeFileSync(path.join(T, 'consoles.json'), JSON.stringify({c1: {device_pub: dev, name: 'stand-in'}})); writeFileSync(path.join(T, 'bundle.tar.zst'), bundle); writeFileSync(path.join(T, 'manifest.json'), JSON.stringify({version: '9.9.9', size: bundle.length, sha256: 'x'})); writeFileSync(path.join(T, 'manifest.json.sig'), '{}');
// say(n): the answer to the nth question how it stands, null: the connection is cut. put: 'ok', 'cut' (the whole of it came, the answer is lost), 'half' (cut in the middle), or a refusal
const run = async (what, {put = 'ok', say, pub = () => dev, code, words, min = '0.1'}) => { let n = 0, hellos = 0;
  const S = http.createServer((q, r) => { const send = (c, j) => { r.writeHead(c); r.end(JSON.stringify(j)); };
    if (q.url === '/v1/hello') return send(200, {device_id: 'c1', device_pub: pub(hellos++), trusted: true, time: Date.now()});
    if (q.method === 'POST') { q.resume(); return send(200, {ok: true, id: 'j1'}); }
    if (q.method === 'PUT') { let got = 0; q.on('data', d => { got += d.length; if (put === 'half' && got > 60000) q.socket.destroy(); }); q.on('error', () => {}); return q.on('end', () => put === 'ok' ? send(202, {ok: true}) : put === 'cut' ? q.socket.destroy() : send(400, {error: put})); }
    const s = say(n++); return s ? send(200, {done: 1, total: 2, version: '9.9.9', error: '', ...s}) : q.socket.destroy(); });
  await new Promise(ok => S.listen(0, '127.0.0.1', ok)); let out = ''; const p = spawn(process.execPath, [C, 'update', T], {env: {...process.env, R36_LINK_URL: 'http://127.0.0.1:' + S.address().port, R36_LINK_HOME: T, R36_LINK_ASK_MIN: min}}); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  const c = await new Promise(ok => p.on('close', ok)); S.closeAllConnections(); S.close(); assert.equal(c, code, what + ': ended with ' + c + '\n' + out); for (const w of words) assert.match(out, w, what + '\n' + out); console.log('ok   ' + what); };
await run('nothing drops', {say: n => ({stage: n < 2 ? 'writing' : 'ready'}), code: 0, words: [/writing 50 %/, /it is on the console/]});
await run('three answers are lost while it is written', {say: n => n === 0 ? {stage: 'writing'} : n < 4 ? null : {stage: 'ready'}, code: 0, words: [/no answer/, /answers again/, /it is on the console/]});
await run('it came whole, the answer to it was lost', {put: 'cut', say: n => ({stage: n < 1 ? 'writing' : 'ready'}), code: 0, words: [/dropped while it was sent/, /it is on the console/]});
await run('it was cut in the middle', {put: 'half', say: () => ({stage: 'receiving', done: 0}), code: 1, words: [/never got it whole/]});
await run('the console refuses it', {put: 'not signed', say: () => ({stage: 'failed'}), code: 1, words: [/not signed/]});
await run('it fails there', {say: () => ({stage: 'failed', error: 'the spare slot could not be written'}), code: 1, words: [/did not take it: the spare slot/]});
await run('it never answers again', {say: n => n ? null : {stage: 'writing'}, code: 3, words: [/NOT KNOWN/]});
await run('it has started again since', {say: () => ({stage: 'done', version: ''}), code: 3, words: [/NOT KNOWN: the console has started again/]});
await run('another console answers there', {say: n => n ? null : {stage: 'writing'}, pub: n => n ? other : dev, code: 3, words: [/NOT KNOWN/]});
console.log('client update: all passed');
