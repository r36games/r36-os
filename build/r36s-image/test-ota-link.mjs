// Checked-against: overlay/usr/local/lib/r36/ota-link.mjs and the desktop app's src/ota.rs contract (POST /v1/update {manifest, sig,
// sha256, size} -> {ok, id}; PUT /v1/update/<id> the bundle -> 202; GET /v1/update/status {stage, done, total, version, error}), the
// runtime's ultra_update.mjs checkSigned (the console's own verifier, a throwaway test key through ULTRA_OS_TRUST_KEYS). 17 Dec 2026, 0.3.7.
// THE UPDATE ENDPOINT TEST, no card touched: a real tar.zst bundle signed as build/sign-update.sh signs, stand-ins for slot.sh and
// systemctl and a fake power_supply. (The pairing and request signatures are link.mjs's, proved in test-link.mjs.)
//   R36_RT=<runtime ultra-run folder> node test-ota-link.mjs      exit 1 on any failure
import assert from 'node:assert/strict'; import crypto from 'node:crypto'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import {openSync, closeSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, unlinkSync} from 'node:fs'; import {execFileSync} from 'node:child_process';
const HERE = path.dirname(new URL(import.meta.url).pathname), T = mkdtempSync(path.join(os.tmpdir(), 'ota-')), ROOT = path.join(T, 'root'), RUN = path.join(T, 'run', 'r36-link'), PS = path.join(T, 'ps');
mkdirSync(path.join(ROOT, 'etc/r36'), {recursive: true}); writeFileSync(path.join(ROOT, 'etc/r36/version'), 'R36 Games OS for r36-ultra 0.3.6.2\n'); writeFileSync(path.join(ROOT, 'etc/r36/device.json'), '{"id": "r36-ultra"}');
mkdirSync(path.join(PS, 'battery'), {recursive: true}); const bat = (pct, st) => { writeFileSync(path.join(PS, 'battery/type'), 'Battery'); writeFileSync(path.join(PS, 'battery/capacity'), String(pct)); writeFileSync(path.join(PS, 'battery/status'), st); }; bat(80, 'Discharging');
const SLOTS = path.join(T, 'slots'), SLOT = path.join(T, 'slot.sh'), SYS = path.join(T, 'systemctl.sh'), WROTE = path.join(T, 'wrote.txt'), SYSOUT = path.join(T, 'sys.txt');
writeFileSync(SLOTS, '2');
writeFileSync(SLOT, `#!/bin/bash\ncase $1 in status) [ "$(cat ${SLOTS})" = 1 ] && echo '{"slots":1}' || echo '{"slots":2,"slot":"a","good":"a","try":""}';;\n write) find "$2" -type f | sed "s#^$2/##" | sort > ${WROTE}; echo "slot b written: on trial at the next start";; esac\n`, {mode: 0o755});
writeFileSync(SYS, `#!/bin/sh\necho "$1" > ${SYSOUT}\n`, {mode: 0o755});
const {privateKey, publicKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('hex');
const PAD = path.join(T, 'pad'); writeFileSync(PAD, '');   // (the pad: 24-byte input_event records)
const ev = (code, v) => { const b = Buffer.alloc(24); b.writeUInt16LE(1, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(v, 20); return b; };
Object.assign(process.env, {R36_PAD: PAD, R36_OS_ROOT: ROOT, R36_SLOT: SLOT, R36_SYSTEMCTL: SYS, R36_OTA_DIR: path.join(T, 'ota'), R36_PS: PS, ULTRA_OS_TRUST_KEYS: PUB, R36_RT: process.env.R36_RT || '/opt/r36'});
const {makeOta} = await import(path.join(HERE, 'overlay/usr/local/lib/r36/ota-link.mjs'));
const send = (res, code, body) => { res.writeHead(code, {'Content-Type': 'application/json'}); res.end(JSON.stringify(body)); };
// (19 Dec: each update left its unpacked files on the card until none fitted) left(): what lies in the folder cable updates land in
const OTA = path.join(T, 'ota'), left = () => { try { return readdirSync(OTA); } catch { return []; } };
mkdirSync(path.join(OTA, 'stage/opt'), {recursive: true}); writeFileSync(path.join(OTA, 'stage/opt/old'), 'x'); writeFileSync(path.join(OTA, 'bundle.tar.zst.part'), 'x');
const O = makeOta({RUN, log: () => {}, check: () => null, send});
const srv = http.createServer((q, r) => q.method === 'POST' ? O.post(q, r) : q.method === 'PUT' ? O.put(q, r, q.url.split('/').pop()) : O.get(r)); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const B = 'http://127.0.0.1:' + srv.address().port;
function bundle(files) { const d = mkdtempSync(path.join(T, 'b-')); for (const [f, c] of Object.entries(files)) { mkdirSync(path.dirname(path.join(d, f)), {recursive: true}); writeFileSync(path.join(d, f), c); }
  const out = d + '.tar.zst'; execFileSync('tar', ['--zstd', '-cf', out, '-C', d, ...[...new Set(Object.keys(files).map(f => f.split('/')[0]))]]); return readFileSync(out); }
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const signed = (man, key = privateKey) => { const text = JSON.stringify(man); return {manifest: text, sig: {alg: 'ed25519', key: PUB, sig: crypto.sign(null, Buffer.concat([Buffer.from('r36os-bundle-v1\0', 'latin1'), Buffer.from(text)]), key).toString('hex')}}; };
const start = (b, man, key) => fetch(B + '/v1/update', {method: 'POST', body: JSON.stringify({...signed(man, key), sha256: sha(b), size: b.length})});
const st = async () => (await fetch(B + '/v1/update/status')).json(); let fails = 0;
const ok = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { fails++; console.log('FAIL', name, '::', e.message); } };
const good = bundle({'opt/r36/hello.txt': 'new runtime file', 'etc/r36/version': 'R36 Games OS for r36-ultra 0.3.7\n'});
const M = b => ({kind: 'r36os-bundle', device: 'r36-ultra', devices: ['r36-ultra'], version: '0.3.7', min_from: '0.3.2', size: b.length, sha256: sha(b)});
const refused = async (r, re) => { assert.equal(r.status, 400); assert.match((await r.json()).error, re); assert.ok(!existsSync(WROTE)); };
await ok('what an earlier update left is gone at the start', async () => assert.deepEqual(left(), []));
await ok('too big for the drive: 400 with both figures, before anything is sent', async () => { const r = await fetch(B + '/v1/update', {method: 'POST', body: JSON.stringify({...signed({...M(good), size: 9e14}), sha256: sha(good), size: 9e14})}); await refused(r, /^not enough space: needs \d+ MB, \d+ MB free$/); });
await ok('a one-slot card: 400 with a plain reason', async () => { writeFileSync(SLOTS, '1'); await refused(await start(good, M(good)), /one system drive/); writeFileSync(SLOTS, '2'); });
await ok('the battery at 20 % off the charger: 400', async () => { bat(20, 'Discharging'); await refused(await start(good, M(good)), /battery is at 20 %/); bat(20, 'Charging');
  const r = await start(good, {...M(good), version: '0.0.1'}); assert.equal(r.status, 400); assert.doesNotMatch((await r.json()).error, /battery/, 'on the charger the battery is fine'); bat(80, 'Discharging'); });
await ok('a signature by another key: 400', async () => refused(await start(good, M(good), crypto.generateKeyPairSync('ed25519').privateKey), /signature that does not match/));
await ok('another console: 400', async () => refused(await start(good, {...M(good), device: 'r36s', devices: ['r36s']}), /for r36s, not this r36-ultra/));
await ok('not newer: 400', async () => refused(await start(good, {...M(good), version: '0.3.6.2'}), /not newer/));
await ok('under min_from: 400', async () => refused(await start(good, {...M(good), min_from: '0.3.7'}), /needs 0.3.7 or later/));
await ok('a sha256 that is not the signed one: 400', async () => { const r = await fetch(B + '/v1/update', {method: 'POST', body: JSON.stringify({...signed(M(good)), sha256: '0'.repeat(64), size: good.length})}); await refused(r, /sha256 is not the signed one/); });
const evil = bundle({'boot/evil.txt': 'x'});
await ok('a path outside opt, etc and usr: the PUT is refused, failed status, nothing written', async () => {
  const a = await start(evil, M(evil)); assert.equal(a.status, 200); const {id} = await a.json();
  const p = await fetch(B + '/v1/update/' + id, {method: 'PUT', body: evil}); assert.equal(p.status, 400); assert.match((await p.json()).error, /outside opt, etc and usr: boot/);
  const s = await st(); assert.equal(s.stage, 'failed'); assert.ok(!existsSync(WROTE)); assert.deepEqual(left(), [], 'nothing left behind'); });
if (existsSync('/dev/full')) await ok('the drive fills while it arrives: said plainly, the link goes on, nothing left', async () => {
  const a = await start(good, M(good)); assert.equal(a.status, 200); const {id} = await a.json(); symlinkSync('/dev/full', path.join(OTA, 'bundle.tar.zst.part'));
  const p = await fetch(B + '/v1/update/' + id, {method: 'PUT', body: good}); assert.equal(p.status, 400); assert.match((await p.json()).error, /system drive is full/);
  assert.equal((await st()).stage, 'failed'); assert.ok(!existsSync(WROTE)); assert.deepEqual(left(), []); });
await ok('a good update: {ok, id}, receiving with its total, 409 while busy, PUT 202, onto the spare slot, then ready: no press on the pad restarts it from here (the menu does), and the screen may go off', async () => {
  const a = await start(good, M(good)); assert.equal(a.status, 200); const j = await a.json(); assert.equal(j.ok, true); assert.match(j.id, /^[0-9a-f]{24}$/);
  let s = await st(); assert.deepEqual([s.stage, s.done, s.total, s.version, s.error], ['receiving', 0, good.length, '0.3.7', '']);
  assert.ok(existsSync(path.join(path.dirname(RUN), 'ultra-updating')), 'the screen says Updating from the first call');
  assert.equal((await start(good, M(good))).status, 409, 'busy');
  assert.equal((await fetch(B + '/v1/update/' + 'f'.repeat(24), {method: 'PUT', body: good})).status, 404, 'an unknown id');
  const p = await fetch(B + '/v1/update/' + j.id, {method: 'PUT', body: good}); assert.equal(p.status, 202);
  for (let i = 0; i < 100 && (await st()).stage !== 'ready'; i++) await new Promise(z => setTimeout(z, 100));
  assert.deepEqual(readFileSync(WROTE, 'utf8').trim().split('\n'), ['etc/r36/version', 'opt/r36/hello.txt']);
  s = await st(); assert.equal(s.stage, 'ready'); assert.match(s.message, /^Update ready\. The console restarts/); assert.deepEqual(left(), [], 'nothing left behind');
  // (27 Dec 2026: the menu restarts, the runtime's ultra_restart_count.test.mjs. An A on the pad, in a game for one, is nothing to this service: before, it restarted the console)
  writeFileSync(PAD, Buffer.concat([ev(0x131, 0), ev(0x131, 1)])); await new Promise(z => setTimeout(z, 3500)); assert.ok(!existsSync(SYSOUT), 'this service never restarts'); assert.ok(!existsSync(path.join(T, 'run', 'ultra-updating')), 'and holds the screen on no longer');
  assert.equal((await start(good, M(good))).status, 409, 'a second one while it waits'); s = await st(); assert.equal(s.stage, 'ready'); assert.equal(s.version, '0.3.7'); });
// ---- the same update from the card's R36GAMES/.r36/update (24 Dec 2026) ----
{ const BOX = path.join(T, 'box'), F = n => path.join(BOX, n), P = makeOta({RUN: path.join(T, 'run', 'r36-link-2'), log: () => {}, check: () => null, send}); mkdirSync(path.join(T, 'run', 'r36-link-2'), {recursive: true});
  const lay = (b, man, key, cut) => { mkdirSync(BOX, {recursive: true}); const s = signed(man, key); writeFileSync(F('manifest.json'), s.manifest); writeFileSync(F('manifest.json.sig'), JSON.stringify(s.sig)); writeFileSync(F('bundle.tar.zst'), cut ? b.subarray(0, cut) : b); };
  const stage = () => { try { return JSON.parse(readFileSync(F('status.json'), 'utf8')); } catch { return {}; } }, go = () => P.fromDrive(BOX, {again: 0}), clear = () => { for (const n of ['status.json', 'manifest.json']) if (existsSync(F(n))) unlinkSync(F(n)); if (existsSync(WROTE)) unlinkSync(WROTE); };
  clear(); await ok('from the card: an empty letter box does nothing', async () => assert.equal(await go(), false));
  await ok('from the card: another key, another console, not whole, a path outside: refused with the reason, nothing written', async () => {
    for (const [b, m, k, cut, re] of [[good, M(good), crypto.generateKeyPairSync('ed25519').privateKey, 0, /signature/], [good, {...M(good), device: 'r36s', devices: ['r36s']}, undefined, 0, /for r36s/], [good, M(good), undefined, 40, /not whole/], [evil, M(evil), undefined, 0, /outside opt, etc and usr/]]) {
      clear(); lay(b, m, k, cut); await go(); assert.equal(stage().stage, 'refused'); assert.match(stage().error, re); assert.ok(!existsSync(WROTE)); assert.equal(await go(), false, 'said once'); } });
  await ok('from the card: a low battery waits and goes on by itself later', async () => { clear(); lay(good, M(good)); bat(20, 'Discharging'); await go(); assert.equal(stage().stage, 'waiting'); assert.ok(!existsSync(WROTE)); bat(80, 'Discharging'); });
  await ok('from the card: cut off in the middle three times: tried again twice, then it stops with a reason', async () => { const key = sha(good); for (const n of [1, 2]) { writeFileSync(F('status.json'), JSON.stringify({stage: 'writing', sha256: key, tries: n})); assert.ok(stage().tries === n); }
    writeFileSync(F('status.json'), JSON.stringify({stage: 'writing', sha256: key, tries: 3})); await go(); assert.equal(stage().stage, 'refused'); assert.match(stage().error, /three times/); assert.ok(!existsSync(WROTE)); });
  await ok('from the card: a write that fails is said with its reason and tried again by itself, not within the minute', async () => { const W = makeOta({RUN: path.join(T, 'run', 'r36-link-4'), log: () => {}, check: () => null, send}); clear(); lay(good, M(good)); const real = readFileSync(SLOT, 'utf8'); writeFileSync(SLOT, real.replace('write) ', 'write) echo "/dev/x is mounted; will not make a filesystem here!" >&2; exit 1; '));
    try { await W.fromDrive(BOX, {again: 0}); for (let i = 0; i < 100 && stage().stage !== 'failed'; i++) await new Promise(z => setTimeout(z, 100)); } finally { writeFileSync(SLOT, real); }
    assert.deepEqual([stage().stage, stage().tries], ['failed', 1]); assert.match(stage().error, /is mounted/); assert.ok(!existsSync(WROTE)); assert.equal(await W.fromDrive(BOX), false, 'not within the minute'); assert.equal(stage().stage, 'failed');
    await W.fromDrive(BOX, {again: 0}); for (let i = 0; i < 100 && stage().stage !== 'ready'; i++) await new Promise(z => setTimeout(z, 100)); assert.deepEqual([stage().stage, stage().tries, stage().error], ['ready', 2, '']); assert.ok(existsSync(WROTE)); });
  // (29 Dec 2026: the new side is open to the writer alone, so how far it is comes from the writer's own words; and with those words the reason of a failed write was lost: "the spare slot could not be written" was all the app had)
  await ok('how far it is and why it stopped come from the writer\'s own words', async () => { const LOGS = [], R4 = path.join(T, 'run', 'r36-link-5'), W = makeOta({RUN: R4, log: (...a) => LOGS.push(a.join(' ')), check: () => null, send}); clear(); lay(good, M(good)); const real = readFileSync(SLOT, 'utf8'), seen = new Set();
    writeFileSync(SLOT, real.replace('write) ', 'write) for p in 20 55; do echo "pct $p copy"; sleep .4; done; echo "pct 97 check"; sleep .4; echo "the other system drive could not be opened [mount: /run/r36-slot-b: busy; open in x]"; exit 1; '));
    try { await W.fromDrive(BOX, {again: 0}); for (let i = 0; i < 200 && stage().stage !== 'failed'; i++) { try { const s = JSON.parse(readFileSync(path.join(R4, 'update.json'), 'utf8')); if (s.stage === 'writing' && s.total > 0) seen.add(Math.round(s.done * 100 / s.total)); } catch {} await new Promise(z => setTimeout(z, 40)); } } finally { writeFileSync(SLOT, real); }
    assert.deepEqual([...seen], [0, 20, 55, 97]); assert.equal(stage().error, 'the other system drive could not be opened', 'plain words for the person'); assert.ok(LOGS.some(x => /slot write stopped: .*busy; open in x/.test(x)), 'all of it in the log');
    clear(); lay(good, M(good)); LOGS.length = 0; writeFileSync(SLOT, real.replace('write) ', 'write) echo "pct 55 copy"; echo "cp: error writing /run/r36-slot-b/opt/x: No space left on device" >&2; exit 1; ')); try { await W.fromDrive(BOX, {again: 0}); for (let i = 0; i < 200 && stage().stage !== 'failed'; i++) await new Promise(z => setTimeout(z, 40)); } finally { writeFileSync(SLOT, real); }
    assert.equal(stage().error, 'the spare slot could not be written', 'never another program\'s own line'); assert.ok(LOGS.some(x => /No space left on device/.test(x)), LOGS.join(' | ')); });
  await ok('from the card: a good one is written to the spare side and waits for the restart; the version that then runs clears its bundle; one that went back says so and is not put on again', async () => {
    clear(); writeFileSync(F('status.json'), JSON.stringify({stage: 'writing', sha256: sha(good), tries: 1})); lay(good, M(good)); await go(); for (let i = 0; i < 100 && stage().stage !== 'ready'; i++) await new Promise(z => setTimeout(z, 100));
    assert.deepEqual([stage().stage, stage().tries, stage().version], ['ready', 2, '0.3.7']); assert.deepEqual(readFileSync(WROTE, 'utf8').trim().split('\n'), ['etc/r36/version', 'opt/r36/hello.txt']); assert.deepEqual(left(), []);
    const Q = makeOta({RUN: path.join(T, 'run', 'r36-link-3'), log: () => {}, check: () => null, send}); unlinkSync(WROTE); await Q.fromDrive(BOX, {again: 0}); assert.equal(stage().stage, 'wentback'); assert.match(stage().error, /did not start/); await Q.fromDrive(BOX, {again: 0}); assert.ok(!existsSync(WROTE));
    const VF = path.join(ROOT, 'etc/r36/version'), v = readFileSync(VF, 'utf8'); writeFileSync(F('status.json'), JSON.stringify({stage: 'ready', sha256: sha(good), tries: 1})); writeFileSync(VF, 'R36 Games OS for r36-ultra 0.3.7\n'); await Q.fromDrive(BOX, {again: 0}); assert.equal(stage().stage, 'installed'); assert.ok(!existsSync(F('bundle.tar.zst')), 'the room is back'); writeFileSync(VF, v); }); }
srv.close(); console.log('OTA LINK TEST', fails ? 'FAILED (' + fails + ')' : 'PASSED'); process.exit(fails ? 1 : 0);
