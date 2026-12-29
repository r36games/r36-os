// Checked-against: overlay/usr/local/lib/r36/link.mjs unit(), test-link-heat.mjs (how the link is started on stand-in folders), the PC app's src/link.rs one_unit (16 or more hex letters, or it is passed over). 27 Dec 2026.
// ONE CONSOLE IS ONE DEVICE: `unit` in /v1/info. The same with another card; another for another console; nothing at all when the chip has no number of its own; told to a paired computer only, and in no other place.
// Runs on Linux and on Windows.   node build/r36s-image/test-link-unit.mjs
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, unlinkSync, renameSync} from 'node:fs'; import {spawn} from 'node:child_process';
import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const HERE = import.meta.dirname, ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'link-unit-')), LINK = path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)); let passed = 0; const ok = w => console.log('ok ' + ++passed + ' ' + w); let out = '';
const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url'), EMPTY = crypto.createHash('sha256').digest('hex');
const SER = path.join(ROOT, 'serial'), A = '9f3c1e07b52ad846', B = '41d7be9038fc62a5';
// a card: everything the link keeps, new for each
const card = async n => { const D = x => { const p = path.join(ROOT, n, x); mkdirSync(p, {recursive: true}); return p; }, RUN = D('run'), BOOT = D('boot'), READY = path.join(ROOT, n, 'ready'), ETC = D('etc'); mkdirSync(path.join(BOOT, 'dtb')); writeFileSync(path.join(BOOT, 'dtb', 'r36s.dtb'), 'board file\0serial-number\0');
  writeFileSync(path.join(ETC, 'device.json'), '{"id":"r36s","name":"R36S"}'); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.14'); writeFileSync(path.join(ETC, 'build.json'), '{"build":"t"}'); writeFileSync(path.join(ROOT, n, 'wifi'), '');
  const s = spawn(process.execPath, [LINK], {stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, R36_SERIAL_FILE: SER, R36_LINK_ADDR: '127.0.0.1', R36_LINK_PORT: '0', R36_LINK_DIR: D('state'), R36_LINK_RUN: RUN, R36_DRIVE: D('drive'), R36_SITE: D('site'), R36_BOOT: BOOT, R36_ETC: ETC, R36_HW_STATE: path.join(ROOT, 'none'),
    R36_STATE_DIR: D('rtstate'), R36_USB_DRIVE_FLAG: path.join(RUN, 'given'), R36_LINK_WIFI_FILE: path.join(ROOT, n, 'wifi'), R36_LINK_MDNS: '0', R36_LINK_UP: '1', R36_NAME_FILE: path.join(ROOT, 'none'), R36_INCOMING_FILE: path.join(ROOT, n, 'incoming.json'), R36_RUNTIME: D('runtime'), R36_TEST_RT_DIR: D('test-runtimes'),
    R36_DEVMODE_FILE: path.join(ROOT, n, 'devmode.json'), R36_LAUNCHER_URL: 'http://127.0.0.1:9', R36_HOSTNAME_FILE: path.join(ROOT, n, 'hostname'), R36_LINK_READY: READY}}); s.stdout.on('data', d => out += d); s.stderr.on('data', d => out += d);
  for (let i = 0; i < 200 && !existsSync(READY); i++) await sleep(50); assert.ok(existsSync(READY), 'the link started\n' + out); const U = 'http://127.0.0.1:' + readFileSync(READY, 'utf8');
  const call = (p, {key = privateKey, pub = PUB} = {}) => { const t = Date.now(); return fetch(U + p, {headers: {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\nGET\n' + p + '\n' + t + '\n' + EMPTY), key).toString('base64url')}}); };
  const pair = async () => { const q = fetch(U + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB, app_name: 'Test PC'})}); for (let i = 0; i < 100; i++) { try { const a = JSON.parse(readFileSync(path.join(RUN, 'ask.json'), 'utf8')); writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: a.id, yes: true})); break; } catch {} await sleep(50); } const r = await q, x = await r.text(); assert.equal(r.status, 200, x); return x; };
  return {U, BOOT, call, pair, info: async () => { await sleep(2); const r = await call('/v1/info'); assert.equal(r.status, 200); return r.json(); }, stop: async () => { s.kill(); await new Promise(r => s.exitCode !== null || s.signalCode ? r() : s.on('exit', r)); }}; };
let c1, c2;
try {
  // before anybody is trusted: nothing anywhere
  writeFileSync(SER, A + '\0'); c1 = await card('one'); const said = [await (await fetch(c1.U + '/v1/hello')).text(), await (await fetch(c1.U + '/v1/info')).text(), await (await c1.call('/v1/info')).text()];
  assert.equal((await c1.call('/v1/info')).status, 401); said.push(await c1.pair()); said.push(await (await fetch(c1.U + '/v1/hello', {headers: {'X-R36-Key': PUB}})).text());
  const i1 = await c1.info(), u = i1.unit; assert.match(u, /^[0-9a-f]{32}$/); ok('a paired computer gets a name of 32 hex letters');
  for (const x of said) { assert.ok(!x.includes(u) && !x.includes('unit') && !x.toLowerCase().includes(A), x); } ok('before it is trusted, in the pairing itself and in hello: no name and no number');
  const other = crypto.generateKeyPairSync('ed25519'), op = other.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url'); assert.equal((await c1.call('/v1/info', {key: other.privateKey, pub: op})).status, 401); ok('another computer, not paired: 401');
  assert.ok(!JSON.stringify(i1).toLowerCase().includes(A)); ok('the number itself is not in the answer');
  // another card in the same console, then another console
  c2 = await card('two'); await c2.pair(); const i2 = await c2.info(); assert.notEqual(i2.device_id, i1.device_id); assert.equal(i2.unit, u); ok('a new card in the same console: another device_id, the same name');
  for (const w of [A.toUpperCase(), A + '\n', '0000' + A]) { writeFileSync(SER, w); assert.equal((await c2.info()).unit, u, w); } ok('the same number written another way (capitals, zeros in front, a line end): the same name');
  writeFileSync(SER, B + '\0'); const ub = (await c2.info()).unit; assert.match(ub, /^[0-9a-f]{32}$/); assert.notEqual(ub, u); ok('another console: another name');
  // no number of its own: nothing is said
  for (const [w, x] of Object.entries({'an empty one': '', 'zeros': '0000000000000000', 'one digit': 'ffffffffffffffff', 'a row that counts': '0123456789abcdef', 'a row that counts down': 'fedcba9876543210', 'digits in a row': '1234567890123456', 'a piece that repeats': '12fe34ab12fe34ab',
    'an empty chip, all ones': 'd3088d4f44660075', 'one from a public board file': 'c3d9b8674f4b94f6', 'too short': 'c0ffee', 'a word': 'R36S-V2.0-20240611', 'unknown': 'unknown'})) { writeFileSync(SER, x + '\0'); const i = await c2.info(); assert.ok(!('unit' in i), w); assert.ok(i.device_id && i.os); } ok('no number, or one that many consoles share: no name, and the rest of the answer as always');
  unlinkSync(SER); assert.ok(!('unit' in await c2.info())); ok('no such file: no name');
  // a number that stands in the board file is every console's with that board
  const F = path.join(c2.BOOT, 'dtb', 'r36s.dtb'); writeFileSync(F, 'x\0serial-number\0' + '7be1c94420fd3a65' + '\0'); writeFileSync(SER, '7be1c94420fd3a65\0'); assert.ok(!('unit' in await c2.info())); ok('a number that stands in the card\'s own board file: no name');
  // the board files cannot be read now: nothing is said, and it is asked again
  renameSync(path.join(c2.BOOT, 'dtb'), path.join(c2.BOOT, 'away')); writeFileSync(SER, A); assert.ok(!('unit' in await c2.info())); renameSync(path.join(c2.BOOT, 'away'), path.join(c2.BOOT, 'dtb')); assert.equal((await c2.info()).unit, u); ok('board files that cannot be read just now: no name this time, the name again after');
  // nowhere else: the log, every file the link wrote on both cards, and the words of the code that leave the console
  await c1.stop(); await c2.stop(); const all = [out]; const walk = d => { for (const e of readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p !== SER) all.push(readFileSync(p, 'latin1')); } }; walk(ROOT);
  for (const t of all) for (const w of [u, ub, A, B]) assert.ok(!t.toLowerCase().includes(w)); ok('neither the names nor the numbers are in the log or in any file the link wrote (' + (all.length - 1) + ' files)');
  const src = readFileSync(LINK, 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)), uses = src.filter(l => /\bunit\(\)/.test(l)); assert.equal(uses.length, 1); assert.ok(uses[0].includes('device_id: DEVICE_ID, ...(unit()')); ok('one place in the code says it: the answer of /v1/info');
  console.log('link unit: ' + passed + ' checks, all pass');
} catch (e) { console.error(out.slice(-1500)); process.exitCode = 1; throw e; } finally { for (const c of [c1, c2]) if (c) await c.stop().catch(() => {}); }
