// Checked-against: ultra_remote.mjs (the remote door) and its rules
// (our notes: door-misuse.mjs, door-key.mjs, door-linux.mjs): one test for each rule and each thing
// that got round the first cut, then the plumbing over loopback with the address rule swapped for the test.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import dgram from 'node:dgram';
import tls from 'node:tls';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {pathToFileURL} from 'node:url';
import {X509Certificate, generateKeyPairSync, sign as edSign, createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, symlinkSync, existsSync} from 'node:fs';
import {createDoor, mountRemote, pinPack, packHash, signedPack, systemFacts, fileStore, identityIn, askOnScreen, rtspRelay, isPrivate, onNet, edgeOf, ownNets, macFrom, videoPipeline, jpegCutter, APPS, GROUPS} from './ultra_remote.mjs';
import {makeIdentity, rsaNumbers} from './ultra_remote_cert.mjs';
import {LAN_PORT, LAN_BEACON_PORT, RELAY_PORT, WEB_PORT} from './ultra_net_server.mjs';

const yes = {get: () => true, set() {}, ask: async () => true};
const HOME = [{address: '192.168.50.28', netmask: '255.255.255.0'}], GW = '192.168.50.1';
const strict = (more = {}) => createDoor({listed: true, consent: yes, nets: () => HOME, gateway: () => GW, lookup: async () => '192.168.50.50', ...more});
const loop = (more = {}) => createDoor({listed: true, consent: yes, own: () => [], nets: () => [], gateway: () => '127.0.0.9', rule: ip => ip === '127.0.0.1', ...more});
const refused = async (p, why) => { await assert.rejects(p, e => { assert.equal(e.refused, why, e.message); return true; }); };
const until = async (what, why) => { for (let i = 0; i < 800; i++) { if (what()) return; await new Promise(r => setTimeout(r, 5)); } assert.fail('never happened: ' + why); };
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'door-')), posix = process.platform !== 'win32';
const jpg = n => { const b = Buffer.alloc(n, 7); b[0] = 0xFF; b[1] = 0xD8; b[n - 2] = 0xFF; b[n - 1] = 0xD9; return b; };
const fakeGst = made => (bin, args, o) => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.fed = []; p.stdin = o.stdio[0] === 'pipe' ? {writableLength: 0, write: b => p.fed.push(Buffer.from(b)), on() {}} : null; p.kill = () => { p.killed = true; }; p.args = args; made.push(p); return p; };

test('rule 1: only our signed Store package of a listed app, a reviewed version of it, and it then runs only from the bytes that were checked', async t => {
  assert.deepEqual(Object.keys(APPS), ['universal-remote', 'tv-remote']);
  const READ = {'universal-remote': ['e056ed9df75ef591e384d10f1a3089c793f4a34b1f069b3624850b07356e26a5'], 'tv-remote': ['8f0c30df6409f144b56956fdb3e935b2bd47462e585f8867f3d03a33bc34f950']};   // (the copies that were read. A new version is read first, then changed here and in the list together)
  for (const id of Object.keys(APPS)) { assert.deepEqual([...APPS[id].versions], READ[id], 'only the versions that were read'); assert.ok(Object.isFrozen(APPS[id]) && Object.isFrozen(APPS[id].device.udp)); }
  assert.deepEqual([...APPS['tv-remote'].device.udp, ...APPS['tv-remote'].device.tcp], [], 'a television is never the network itself');
  const d = createDoor({listed: false, consent: yes});
  for (const p of [d.udp(), d.tcp('192.168.50.50', 81), d.tls('192.168.50.50', 443, {pin: 'x'}), d.video({kind: 'h264-udp', port: 11111, from: '192.168.50.50'}), d.open('192.168.50.50', 81), d.alive('192.168.50.50'), d.me('192.168.50.50'), d.mac('192.168.50.50'), d.keep('a', 'b'), d.kept('a'), d.forget('x'), d.identity()]) await refused(p, 'not-listed');
  assert.equal(await d.search(1000), false);
  // a copy as the store installs it: the game's files, and beside them the signed list of those files
  const ours = generateKeyPairSync('ed25519'), rogue = generateKeyPairSync('ed25519'), hex = k => k.publicKey.export({type: 'spki', format: 'der'}).subarray(12).toString('hex'), sha = b => createHash('sha256').update(b).digest('hex');
  const was = process.env.ULTRA_TRUST_KEYS; process.env.ULTRA_TRUST_KEYS = hex(ours); t.after(() => { if (was === undefined) delete process.env.ULTRA_TRUST_KEYS; else process.env.ULTRA_TRUST_KEYS = was; });
  const FILES = {'index.html': 'page', 'remote/x.mjs': 'code'};
  const envelope = (id, files = FILES, key = ours) => { const man = JSON.stringify({id, version: '1.2.0', name: 'U', files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, {size: Buffer.byteLength(v), sha256: sha(Buffer.from(v))}]))}); return {manifest: man, sig: {alg: 'ed25519', key: hex(key), sig: edSign(null, Buffer.concat([Buffer.from('r36games-package-v1\0', 'latin1'), Buffer.from(man)]), key.privateKey).toString('hex')}}; };
  const put = (env, files = FILES, record = true) => { const site = tmp(), dir = path.join(site, 'universal-remote'); for (const [k, v] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, k)), {recursive: true}); writeFileSync(path.join(dir, k), v); }
    if (record) writeFileSync(path.join(dir, '.ultra-store.json'), JSON.stringify({id: 'universal-remote', version: '1.2.0', files: {}})); if (env) writeFileSync(path.join(dir, '.ultra-store.sig.json'), JSON.stringify(env)); mkdirSync(path.join(site, 'other-game')); writeFileSync(path.join(site, 'other-game', 'y.mjs'), 'theirs'); return {site, dir}; };
  const {site, dir} = put(envelope('universal-remote')), h = packHash(dir), list = v => ({'universal-remote': {name: 'U', versions: v, device: {udp: [], tcp: []}}}); assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(packHash(put(null, FILES, false).dir), h, 'the hash is of the game\'s own files: the store\'s two records beside it are not part of it');
  assert.equal(pinPack(site, 'my-universal-remote', list([h])), null, 'a person\'s own upload is never on the list'); assert.equal(pinPack(site, 'blackline', list([h])), null);
  assert.equal(pinPack(site, 'universal-remote', list(['0'.repeat(64)])), null, 'signed, but another version'); assert.equal(pinPack(site, 'universal-remote'), null, 'the real list is empty');
  // a folder with the right name and even the right bytes is nothing without our signature over exactly those files
  for (const [why, made] of [['a folder a person put there, no record at all', put(null, FILES, false)], ['only the store\'s plain record, which anyone can write', put(null)], ['signed by a key the console does not trust', put(envelope('universal-remote', FILES, rogue))],
    ['our signature, but for an app from a person\'s account', put(envelope('my-universal-remote'))], ['our signature, but a file was changed', put(envelope('universal-remote'), {...FILES, 'remote/x.mjs': 'c0de'})],
    ['our signature, but a file was added', put(envelope('universal-remote'), {...FILES, 'extra.mjs': 'more'})], ['our signature, but a file is missing', put(envelope('universal-remote', {...FILES, 'gone.mjs': 'x'}))],
    ['the signed list edited after signing', put({...envelope('universal-remote'), manifest: envelope('universal-remote').manifest.replace('1.2.0', '9.9.9')})], ['no signature in the record', put({manifest: envelope('universal-remote').manifest, sig: null})]]) {
    const logs = []; assert.equal(pinPack(made.site, 'universal-remote', list([packHash(made.dir)]), l => logs.push(l)), null, why); assert.match(logs.join(), /signed Store package/, why); }
  assert.equal(signedPack(envelope('universal-remote'), 'universal-remote', new Map(Object.entries(FILES).map(([k, v]) => [k, Buffer.from(v)]))), '1.2.0'); assert.equal(signedPack(envelope('universal-remote'), 'tv-remote', new Map(Object.entries(FILES).map(([k, v]) => [k, Buffer.from(v)]))), null);
  const pin = pinPack(site, 'universal-remote', list([h])); assert.equal(pin.hash, h); assert.equal(pin.version, '1.2.0');
  assert.equal(pin.readFileSync(path.join(dir, 'remote', 'x.mjs'), 'utf8'), 'code'); assert.equal(String(await pin.readFile(path.join(dir, 'index.html'))), 'page'); assert.equal(String(pin.readFileSync(pathToFileURL(path.join(dir, 'remote', 'x.mjs')))), 'code', 'by a file address too, as the loader asks');
  writeFileSync(path.join(dir, 'remote', 'x.mjs'), 'CHANGED AFTER'); writeFileSync(path.join(dir, 'late.mjs'), 'added after');
  assert.equal(pin.readFileSync(path.join(dir, 'remote', 'x.mjs'), 'utf8'), 'code', 'a file changed after the check is still read as it was checked');
  for (const f of [path.join(dir, 'late.mjs'), path.join(site, 'other-game', 'y.mjs'), path.join(dir, '..', 'other-game', 'y.mjs'), path.join(dir, '.ultra-store.sig.json'), dir]) { assert.throws(() => pin.readFileSync(f), e => e.code === 'ENOENT', f); await assert.rejects(pin.readFile(f), e => e.code === 'ENOENT'); }
  assert.ok(pin.covers(path.join(site, 'other-game', 'y.mjs')) && pin.covers(path.join(dir, 'late.mjs')) && !pin.covers(path.join(os.tmpdir(), 'elsewhere.txt')), 'every read under the games folder is the pin\'s to answer');
  // which modules may be loaded while it runs
  const here = path.join(tmp(), 'ultra-run'), at = (...a) => pathToFileURL(path.join(...a)).href;
  mkdirSync(path.join(here, 'state'), {recursive: true}); mkdirSync(path.join(here, 'node_modules'));
  for (const ok of ['node:path', at(dir, 'remote', 'x.mjs'), at(dir, 'remote', 'x.mjs') + '?v=2', at(here, 'kit', 'shell', 'ultra-load.mjs'), at(here, 'node_modules', 'three', 'build', 'three.module.js')]) assert.equal(pin.mayLoad(ok, here), true, ok);
  for (const no of ['data:text/javascript,export default 1', 'blob:nodedata:1234', 'http' + '://192.168.50.50/x.mjs', 'https' + '://example.org/x.mjs', at(site, 'other-game', 'y.mjs'), at(os.tmpdir(), 'dropped.mjs'), at(site, 'node_modules', 'x.mjs'), at(os.tmpdir(), 'node_modules', 'x.mjs'), at(here, 'state', 'saved.mjs'), at(here, 'state', 'main', 'node_modules', 'x.mjs'), at(here, 'kit', '..', 'state', 'x.mjs'), at(here, '..', 'beside.mjs'), '']) assert.equal(pin.mayLoad(no, here), false, no);
  assert.equal(pin.mayLoad(at(site, 'other-game', 'y.mjs'), site), false, 'another game stays shut even where the games folder is inside the runtime\'s own'); assert.equal(pin.mayLoad(at(dir, 'remote', 'x.mjs'), site), true);
  let viaLink = false; try { symlinkSync(path.join(here, 'state'), path.join(here, 'kit-link'), 'junction'); viaLink = true; } catch {} if (viaLink) { writeFileSync(path.join(here, 'state', 'evil.mjs'), ''); assert.equal(pin.mayLoad(at(here, 'kit-link', 'evil.mjs'), here), false, 'a link inside the runtime that leads to the state folder'); }
  assert.equal(pinPack(site, 'universal-remote', list([h])), null, 'and the changed folder is no longer a signed copy');
  // the door is mounted only on a pinned copy; anything else does not even get the name
  const host = pinned => ({G: {}, log() {}, game: 'universal-remote', SITE: site, HERE: site, PIN: pinned, onFinish: [], keyFilters: [], ARG: {}}), facts = {gateway: () => GW, hosting: () => false, network: () => null, internet: async () => true};
  let H = host(null); assert.equal(await mountRemote(H, facts), null); assert.equal(H.G.ultraRemote, undefined);
  H = host({...pin, game: 'another'}); assert.equal(await mountRemote(H, facts), null); assert.equal(H.G.ultraRemote, undefined);
  H = host(pin); H.ARG = {prekeys: 'wait:1 ENTER'}; H.STATE = tmp(); assert.ok(await mountRemote(H, facts)); await refused(H.G.ultraRemote.udp(), 'no-consent'); await refused(H.G.ultraRemote.keep('a', 'b'), 'no-consent');
  assert.ok(!existsSync(path.join(H.STATE, '_remote', 'universal-remote.json')), 'a run that presses its own keys is never asked, and nothing is kept: a scripted press is not a person\'s yes');
  H = host(pin); assert.ok(await mountRemote(H, facts)); assert.ok(Object.isFrozen(H.G.ultraRemote)); assert.deepEqual(Object.keys(H.G.ultraRemote).sort(), ['alive', 'can', 'forget', 'identity', 'keep', 'kept', 'mac', 'me', 'open', 'search', 'tcp', 'tls', 'udp', 'video']);
  let linked = false; const s2 = put(envelope('universal-remote')); try { symlinkSync(path.join(s2.site, 'other-game', 'y.mjs'), path.join(s2.dir, 'link.mjs')); linked = true; } catch {} if (linked) assert.equal(pinPack(s2.site, 'universal-remote', list([h])), null, 'a link inside the app: no door');
});

test('rule 2: the person is asked once, on a fresh press made after the question has stood for a moment, and no is kept', async () => {
  let asked = 0, kept; const c = {get: () => kept, set: v => { kept = v; }, ask: async () => { asked++; return false; }}, d = strict({consent: c});
  await Promise.all([refused(d.udp(), 'no-consent'), refused(d.tcp('192.168.50.50', 81), 'no-consent')]); assert.equal(asked, 1, 'two calls at once, one question'); assert.equal(kept, false);
  await refused(d.udp(), 'no-consent'); assert.equal(asked, 1, 'not asked again after no');
  let said; const d2 = loop({consent: {get: () => said, set: v => { said = v; }, ask: async () => 'yes please'}}); await refused(d2.udp(), 'no-consent'); assert.equal(said, undefined, 'only a plain true is a yes; anything that is not a plain yes or no is refused and not kept');
  // the question itself: on a layer of the system's own that is not in the page, read by the system's own key reader, and which presses it takes
  const made = [], inPage = [], drew = [];
  const layer = () => { const l = {w: 720, h: 720, touched: 0, gone: false, shown: 0, fill: c => drew.push('fill ' + c), text: t => drew.push(t), touch() { l.touched++; l.shown = 0; }, remove() { l.gone = true; }, shownAt: () => l.shown}; made.push(l); return l; };
  let reader = null; const sysHost = {document: {createElement: () => { inPage.push(1); return {}; }, body: {appendChild: () => inPage.push(1)}}, keyFilters: [() => false], screen: {w: 720, h: 720}, systemLayer: layer, systemKeys: f => { reader = f; return () => { if (reader === f) reader = null; }; }};
  const key = (k, more = {}) => reader ? reader({type: 'keydown', key: k, ...more}) : false, show = l => { l.shown = Number(process.hrtime.bigint() / 1000000n); }, nap = ms => new Promise(r => setTimeout(r, ms));
  let got; const q = askOnScreen(sysHost, ['App', 'line one', 'line two'], false, 60).then(v => { got = v; });
  assert.equal(made.length, 1); assert.equal(made[0].touched, 1, 'drawn and handed to the screen'); assert.deepEqual(drew, ['fill rgb(14,8,34)', 'App', 'line one', 'line two', 'B  Yes', 'A  No']); assert.equal(inPage.length, 0, 'nothing of the question is put in the app\'s page');
  assert.equal(sysHost.keyFilters.length, 1, 'its reader is the system\'s own, not one more in the list of filters'); assert.equal(key('Enter'), true, 'the app does not get the key');
  await nap(90); key('Enter'); await nap(5); assert.equal(got, undefined, 'a yes for a question the screen has not drawn does not count, however long it has stood');
  show(made[0]); key('Enter'); await nap(5); assert.equal(got, undefined, 'nor one made as it appears');
  const realNow = Date.now, realPerf = performance.now; Date.now = () => realNow() + 1e9; performance.now = () => realPerf.call(performance) + 1e9; try { key('Enter'); await nap(5); } finally { Date.now = realNow; performance.now = realPerf; }
  assert.equal(got, undefined, 'an app that moves the clock forward does not shorten the wait');
  await nap(80); key('Enter', {repeat: true}); await nap(5); assert.equal(got, undefined, 'a button that was already held does not answer it');
  key('Enter'); await q; assert.equal(got, true); assert.equal(reader, null, 'the reader is given back'); assert.equal(made[0].gone, true);
  let early; const q0 = askOnScreen(sysHost, ['App', 'a', 'b'], false, 500).then(v => { early = v; }); key(' '); await q0; assert.equal(early, null, 'a B pressed as the question appears ends it as "not now": neither a yes nor a kept no');
  let asks = 0, keptNo; const dn = loop({consent: {get: () => keptNo, set: v => { keptNo = v; }, ask: async () => { asks++; return null; }}}); await refused(dn.udp(), 'no-consent'); await refused(dn.udp(), 'no-consent'); assert.equal(keptNo, undefined); assert.equal(asks, 2, 'not now: nothing kept, asked again next time');
  let no; const q2 = askOnScreen(sysHost, ['App', 'a', 'b'], true, 1).then(v => { no = v; }); assert.ok(drew.includes('B  Sí')); await nap(15); key(' '); await q2; assert.equal(no, false, 'a no is taken whether or not the screen drew the question: no is always safe');
  // where the runtime has no reader of its own (a test), the reader goes first in the list without the list's own methods
  const list = [() => false, () => false], un = Array.prototype.unshift, sp = Array.prototype.splice, io = Array.prototype.indexOf; let leaked = null, ans;
  try { Array.prototype.unshift = function (...a) { leaked = a[0]; return un.apply(this, a); }; Array.prototype.splice = function (...a) { leaked = this; return sp.apply(this, a); }; Array.prototype.indexOf = function (...a) { leaked = a[0]; return io.apply(this, a); };
    const q3 = askOnScreen({keyFilters: list, systemLayer: layer}, ['App', 'a', 'b'], false, 1).then(v => { ans = v; }); assert.equal(list.length, 3); await nap(10); list[0]({type: 'keydown', key: ' '}); await q3; } finally { Array.prototype.unshift = un; Array.prototype.splice = sp; Array.prototype.indexOf = io; }
  assert.equal(ans, false); assert.equal(list.length, 2); assert.equal(leaked, null, 'no method of the list was called with the reader');
  drew.length = 0; { const w = globalThis.window; globalThis.window = {ULTRA: {}, ultraPad: {kind: 'xbox', faces: {A: 'No', B: 'Yes'}}}; const q9 = askOnScreen({...sysHost, systemFaces: () => ({A: '\u2715', B: '\u25CB'})}, ['App', 'a', 'b'], false, 1); await nap(15); key(' '); await q9; globalThis.window = w; assert.deepEqual(drew.slice(-2), ['\u2715  Yes', '\u25CB  No'], 'the names come from the runtime, not from what the app wrote'); }
  assert.equal(await askOnScreen({document: sysHost.document, keyFilters: [], screen: {w: 720, h: 720}}, ['App', 'a', 'b']), false, 'no layer of the system\'s own: no question, and the answer is no');
  assert.equal(await askOnScreen({keyFilters: [], systemLayer: () => ({ctx: {}, w: 720, h: 720, touch() {}, remove() {}})}, ['App', 'a', 'b']), false, 'a layer that cannot draw by the system\'s own calls: the same'); assert.equal(inPage.length, 0);
});

test('forgetting and searching are under the same rules', async () => {
  const nope = strict({consent: {get: () => false, set() {}, ask: async () => false}}); await refused(nope.forget('tv'), 'no-consent'); assert.equal(await nope.search(1000), false);
});

test('rule 3: plain addresses on the Wi-Fi\'s own network only', async () => {
  for (const ok of ['192.168.4.1', '10.0.0.9', '172.16.0.1', '172.31.9.9', '169.254.3.3']) assert.ok(isPrivate(ok), ok);
  for (const no of ['127.0.0.1', '8.8.8.8', '172.32.0.1', '192.169.0.1', '0.0.0.0', '255.255.255.255', '192.168.1', 'localhost', '', '192.168.050.028', '010.0.0.9', '192.168.50.034', ' 192.168.50.5', '192.168.50.5 ', null, 3232235777, ['192.168.50.5']]) assert.ok(!isPrivate(no), String(no));
  assert.ok(onNet('192.168.50.200', HOME)); assert.ok(!onNet('192.168.2.200', HOME)); assert.ok(!onNet('8.8.8.8', HOME)); assert.ok(edgeOf('192.168.50.255', HOME) && edgeOf('192.168.50.0', HOME) && !edgeOf('192.168.50.254', HOME));
  assert.deepEqual(ownNets({lo: [{family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0'}], usb0: [{family: 'IPv4', address: '10.55.0.2', netmask: '255.255.255.252'}], wlan0: [{family: 'IPv4', address: '192.168.50.28', netmask: '255.255.255.0'}, {family: 'IPv6', address: 'fe80::1'}]}), [{address: '192.168.50.28', netmask: '255.255.255.0', name: 'wlan0'}], 'the Wi-Fi only');
  const d = strict();
  for (const [h, why] of [['10.0.0.9', 'address'], ['192.168.2.50', 'address'], ['8.8.8.8', 'address'], ['127.0.0.1', 'address'], ['192.168.50.28', 'own'], ['192.168.050.028', 'address'], ['192.168.50.050', 'address'], ['example.com', 'address'], ['192.168.50.50@8.8.8.8', 'address'], ['192.168.50.255', 'address'], ['192.168.50.0', 'address']]) await refused(d.tcp(h, 81), why);
  await refused(d.tls('1.1.1.1', 443, {pin: 'x'}), 'address');
  // the cable to a computer is never the home network, even when the system lists it
  await refused(strict({nets: () => [...HOME, {address: '10.55.0.2', netmask: '255.255.255.0'}]}).tcp('10.55.0.1', 445), 'address'); await refused(strict({nets: () => [...HOME, {address: '10.77.0.2', netmask: '255.255.255.0'}]}).tcp('10.77.0.1', 47800), 'address');
  // the port: a whole number, read once
  for (const p of [0, 70000, 80.5, -1, NaN, '81x', null, undefined, {}]) await refused(d.tcp('192.168.50.50', p), 'port');
  let reads = 0; const shifty = {valueOf() { return reads++ ? 80 : 9; }, toString() { reads++; return '9'; }}; const dialled = [], real = net.connect; net.connect = o => { dialled.push(o); const s = new EventEmitter(); s.remoteAddress = o.host; s.destroy = () => {}; s.write = () => true; setTimeout(() => s.emit('connect'), 1); return s; };
  try { const c = await d.tcp('192.168.50.50', shifty); assert.equal(dialled[0].port, 9, 'what was checked is what was dialled'); assert.equal(reads, 1, 'read once'); c.close();
    const h2 = {n: 0, toString() { return this.n++ ? '8.8.8.8' : '192.168.50.50'; }}; (await d.tcp(h2, 81)).close(); assert.equal(dialled[1].host, '192.168.50.50'); assert.equal(h2.n, 1); } finally { net.connect = real; }
  // a name is looked up first and the answer is held to the same rule
  await refused(strict({lookup: async () => '93.184.216.34'}).tcp('tv.local', 8002), 'address'); await refused(strict({lookup: async () => '127.0.0.1'}).tcp('tv.local', 8002), 'address'); await refused(strict({lookup: async () => '192.168.50.050'}).tcp('tv.local', 8002), 'address');
  // multicast: only the groups devices are found by
  assert.deepEqual([...GROUPS], ['224.0.0.251', '239.255.255.250']); await refused(d.udp({groups: ['224.0.0.1']}), 'address');
});

test('rule 4: the router is shut on every port, and everything is shut when the router is not known', async () => {
  const d = strict(), made = [];
  for (const port of [22, 23, 53, 80, 81, 443, 1900, 5000, 7547, 8080, 8443, 8888, 49152]) { await refused(d.tcp(GW, port), 'router'); await refused(d.tls(GW, port, {pin: 'x'}), 'router'); }
  await refused(strict({gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)}).video({kind: 'h264-udp', port: 18889, from: GW}), 'router'); assert.equal(made.length, 0, 'UDP too: no decoder was started');
  await refused(strict({gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)}).video({kind: 'rtsp', url: 'rtsp://' + GW + ':7070/webcam'}), 'router');
  for (const gw of [null, undefined, '', 'router.local', '192.168.050.001']) { await refused(strict({gateway: () => gw}).tcp('192.168.50.50', 81), 'router-unknown'); await refused(strict({gateway: () => gw}).tcp('192.168.50.1', 80), 'router-unknown'); }
  // a router the app was never let through to is not heard either
  const peer = dgram.createSocket('udp4'); await new Promise(r => peer.bind(0, '127.0.0.1', r)); const hear = createDoor({listed: true, consent: yes, own: () => [], nets: () => [], gateway: () => '127.0.0.1', rule: ip => ip === '127.0.0.1'}), s = await hear.udp(); let heard = 0; s.onmessage = () => heard++;
  peer.send('from the router', s.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 80)); assert.equal(heard, 0); s.close(); await new Promise(r => peer.close(r));
});

test('rule 4a: a device that is itself the network: no internet, the person\'s yes for that network, and only the app\'s listed ports', async () => {
  const entry = {device: {udp: [18889], tcp: [7070]}}, TELLO = {name: 'TELLO-9F2A', ap: 'AA:BB:CC:00:11:22'}, made = [];
  const mk = (more = {}) => { const st = {v: {}}, asked = []; const d = strict({entry, gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made), internet: async () => false, network: () => TELLO, netStore: {read: () => st.v, write: x => { st.v = x; }}, askNetwork: async n => { asked.push(n); return true; }, watchMs: 20, ...more}); return {d, st, asked}; };
  const fly = d => d.video({kind: 'h264-udp', port: 18889, from: GW});
  // a home router with the line down and no yes
  let a = mk({network: () => ({name: 'Home', ap: '10:20:30:40:50:60'}), askNetwork: async () => false}); await refused(fly(a.d), 'router'); assert.equal(a.st.v.device['10:20:30:40:50:60|Home'], false); await refused(fly(a.d), 'router');
  a = mk({askNetwork: undefined}); await refused(fly(a.d), 'router');                                    // nobody to ask: shut
  a = mk({network: () => null}); await refused(fly(a.d), 'router'); assert.deepEqual(a.asked, []);        // the network is not known: shut, and not even asked
  // internet up: shut whatever was said before, and that network loses its yes for good
  a = mk({internet: async () => true}); a.st.v = {device: {'aa:bb:cc:00:11:22|TELLO-9F2A': true}}; await refused(fly(a.d), 'router'); assert.equal(a.st.v.hadInternet['aa:bb:cc:00:11:22|TELLO-9F2A'], true); assert.equal(a.st.v.device['aa:bb:cc:00:11:22|TELLO-9F2A'], false);
  a = mk({internet: () => { throw new Error('not known'); }}); await refused(fly(a.d), 'router');           // not known counts as internet
  // a port that is not in the app's entry, by UDP and by TCP, before anyone is asked
  a = mk(); await refused(a.d.video({kind: 'h264-udp', port: 18890, from: GW}), 'router-port'); await refused(a.d.tcp(GW, 22), 'router-port'); await refused(a.d.tcp(GW, 80), 'router-port'); await refused(a.d.tls(GW, 443, {pin: 'x'}), 'router-port'); assert.deepEqual(a.asked, []);
  // yes given: the device is reached, asked once, on its listed port
  a = mk(); const v = await fly(a.d); assert.deepEqual(a.asked, ['TELLO-9F2A']); assert.equal(v.gateway, true); assert.equal(a.st.v.device['aa:bb:cc:00:11:22|TELLO-9F2A'], true); v.close(); (await fly(a.d)).close(); assert.equal(a.asked.length, 1, 'kept: not asked again');
  // the same name on another access point is another network: asked again
  let where = TELLO; a = mk({network: () => where}); (await fly(a.d)).close(); where = {name: 'TELLO-9F2A', ap: 'DE:AD:BE:EF:00:01'}; (await fly(a.d)).close(); assert.equal(a.asked.length, 2);
  // yes given, then internet comes back: what is open to the device closes, and the yes is gone even when the line drops again
  let net2 = false; a = mk({internet: async () => net2}); const open1 = await fly(a.d); assert.equal(a.d.left(), 1); net2 = true; await until(() => a.d.left() === 0, 'closed when internet appeared'); assert.equal(open1.onframe, null);
  await refused(fly(a.d), 'router'); net2 = false; await refused(fly(a.d), 'router'); assert.equal(a.asked.length, 1, 'a network that ever had internet here is never asked about again'); a.d.closeAll();
  // a drone sends its state and its picture to ports the app only listens on: its packets are heard on every socket of the app
  // once the app was let through to it on this network, not before, not on another network, and not once internet appears
  const peer = dgram.createSocket('udp4'); await new Promise(r => peer.bind(0, '127.0.0.1', r)); let online3 = false, here = TELLO; const st = {v: {}};
  const d3 = createDoor({listed: true, consent: yes, entry: {device: {udp: [peer.address().port], tcp: []}}, own: () => [], nets: () => [], rule: ip => ip === '127.0.0.1', gateway: () => '127.0.0.1', internet: async () => online3, network: () => here, moved: () => here.ap,
    netStore: {read: () => st.v, write: x => { st.v = x; }}, askNetwork: async () => true, watchMs: 20}), ear = await d3.udp(), mouth = await d3.udp(); let heard = 0; ear.onmessage = () => heard++;
  const say = async () => { peer.send('state', ear.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 60)); return heard; };
  assert.equal(await say(), 0, 'before the app was let through: not heard'); assert.equal(mouth.send(new Uint8Array([1]), '127.0.0.1', peer.address().port), true); await until(() => mouth.gateway === true, 'let through');
  assert.equal(await say(), 1, 'now heard on the socket that only listens'); here = {name: 'Home', ap: '10:20:30:40:50:60'}; assert.equal(await say(), 1, 'another network with a router at the same address: not heard'); await until(() => d3.left() === 1, 'the network changed: what was open to the old gateway was closed');
  here = TELLO; assert.equal(await say(), 1, 'back on the drone\'s network: not heard until the app is let through again'); const mouth2 = await d3.udp(); assert.equal(mouth2.send(new Uint8Array([1]), '127.0.0.1', peer.address().port), true); await until(() => mouth2.gateway === true, 'let through again'); assert.equal(await say(), 2);
  online3 = true; await until(() => d3.left() === 1, 'the socket that sent to the gateway was closed'); assert.equal(await say(), 2, 'internet appeared: no longer heard'); d3.closeAll(); await new Promise(r => peer.close(r));
});

test('rule 4b: when this console hosts the hotspot, its clients on the app\'s listed ports, never the console itself', async () => {
  const entry = {device: {udp: [18889], tcp: [7070]}}, made = [], d = createDoor({listed: true, consent: yes, entry, nets: () => [{address: '10.42.0.1', netmask: '255.255.255.0'}], gateway: () => null, hosting: () => true, gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)});
  (await d.video({kind: 'h264-udp', port: 18889, from: '10.42.0.17'})).close();
  await refused(d.video({kind: 'h264-udp', port: 18889, from: '10.42.0.1'}), 'own'); await refused(d.tcp('10.42.0.1', 7070), 'own'); await refused(d.tcp('127.0.0.1', 7070), 'address');
  await refused(d.tcp('10.42.0.17', 22), 'router-port'); await refused(d.video({kind: 'h264-udp', port: 18890, from: '10.42.0.17'}), 'router-port'); await refused(d.tcp('192.168.50.50', 7070), 'address');
  await refused(createDoor({listed: true, consent: yes, entry, nets: () => [{address: '10.42.0.1', netmask: '255.255.255.0'}], gateway: () => null, hosting: () => false}).tcp('10.42.0.17', 7070), 'router-unknown');
});

test('rule 6: twelve places, taken before any wait and given back; only bytes are sent, copied first; a cap each second', async () => {
  const srv = net.createServer(c => { c.on('error', () => {}); }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port, d = loop();
  const all = await Promise.allSettled([...Array(40)].map(() => d.tcp('127.0.0.1', port))), ok = all.filter(x => x.status === 'fulfilled'); assert.equal(ok.length, 12, 'forty asked together, twelve opened'); for (const x of all) if (x.status === 'rejected') assert.equal(x.reason.refused, 'too-many');
  await refused(d.udp(), 'too-many'); await refused(d.video({kind: 'h264-udp', port: 5000, from: '127.0.0.1'}), 'too-many');
  ok[0].value.close(); (await d.tcp('127.0.0.1', port)).close(); for (const x of ok) x.value.close(); await new Promise(r => srv.close(r));
  for (let i = 0; i < 20; i++) await refused(d.tcp('127.0.0.1', port, {timeout: 300}), 'failed'); const s = await d.udp(); assert.equal(d.left(), 1, 'a place is given back when the connection fails');
  const peer = dgram.createSocket('udp4'), got = []; await new Promise(r => peer.bind(0, '127.0.0.1', r)); peer.on('message', m => got.push(String(m)));
  for (const bad of [[Buffer.alloc(1000), Buffer.alloc(1000)], 'text', {length: 3}, null, new ArrayBuffer(4), 7]) assert.equal(s.send(bad, '127.0.0.1', peer.address().port), false, 'only a Uint8Array');
  assert.equal(s.send(new Uint8Array(5000), '127.0.0.1', peer.address().port), false, 'too big for one packet'); assert.equal(s.send(new Uint8Array(4), '127.0.0.1', 80.5), false); assert.equal(s.send(new Uint8Array(4), '127.0.0.1', 0), false);
  const mine = new Uint8Array([104, 105]); assert.equal(s.send(mine, '127.0.0.1', peer.address().port), true); mine[0] = 88; await until(() => got.length === 1, 'the packet'); assert.equal(got[0], 'hi', 'what was checked is what was sent, whatever the app does to it after');
  let n = 0; for (let i = 0; i < 500; i++) if (s.send(new Uint8Array(10), '127.0.0.1', 9)) n++; assert.ok(n === 399 || n === 400, '400 sends a second in all, the rest refused: ' + n);
  s.close(); d.closeAll(); assert.equal(d.left(), 0); await new Promise(r => peer.close(r));
});

test('rule 6, new addresses: sixteen a minute; forty a second only for a minute after a search the person really pressed for, once a minute', async () => {
  let t = 1000000, press = 0; const d = strict({now: () => t, pressed: () => press, arp: () => ''}), ip = n => '192.168.50.' + n, try1 = n => d.mac(ip(n)).then(() => 'ok', e => e.refused), tcp1 = n => d.tcp(ip(n), 81, {timeout: 1}).then(() => 'ok', e => e.refused);
  for (let n = 30; n < 46; n++) assert.notEqual(await tcp1(n), 'too-fast'); assert.equal(await tcp1(46), 'too-fast'); assert.notEqual(await tcp1(30), 'too-fast', 'an address already tried is not counted again');
  assert.equal(await d.search(5000), false, 'no button was pressed'); assert.equal(await tcp1(46), 'too-fast'); t += 2000;
  press = t - 5000; assert.equal(await d.search(5000), false, 'a press from five seconds ago is not this search');
  press = t - 100; assert.equal(await d.search(5000), true); for (let n = 60; n < 100; n++) assert.notEqual(await tcp1(n), 'too-fast'); assert.equal(await tcp1(100), 'too-fast', 'forty a second'); t += 1000; assert.notEqual(await tcp1(100), 'too-fast');
  assert.equal(await d.search(5000), false, 'the same press does not open it twice'); press = t - 10; assert.equal(await d.search(5000), false, 'once a minute, however many presses');
  t += 6000; assert.equal(await tcp1(120), 'too-fast', 'the search ended and its addresses still count for the minute');
  t += 61000; press = t - 10; assert.equal(await d.search(999999), true); t += 59000; assert.notEqual(await tcp1(121), 'too-fast'); t += 1500; for (let n = 130; n < 146; n++) await tcp1(n); assert.equal(await tcp1(147), 'too-fast', 'a minute at most');
  assert.equal(await try1(30), 'ok');
});

test('rule 7: an app listens only on its own ports: never the console\'s, never below 1024, and shared only for 5353 and 1900', async () => {
  const d = loop();
  for (const p of [8740, WEB_PORT, 8081, LAN_PORT, LAN_BEACON_PORT, RELAY_PORT, 80, 53, 1023, -1, 70000, 1.5, '5353x']) await refused(d.udp({port: p}), 'port');
  const svc = dgram.createSocket({type: 'udp4', reuseAddr: true}); let us = 0, them = 0; await new Promise(r => svc.bind(0, r)); svc.on('message', () => us++);
  await refused(d.udp({port: svc.address().port}), 'port-in-use'); const made = []; await refused(loop({gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)}).video({kind: 'h264-udp', port: svc.address().port, from: '127.0.0.1'}), 'port-in-use');
  const t = dgram.createSocket('udp4'); for (let i = 0; i < 5; i++) t.send('x', svc.address().port, '127.0.0.1'); await until(() => us === 5, 'the service still hears its own port'); assert.equal(them, 0);
  svc.close(); t.close(); assert.equal(d.left(), 0, 'and the place was given back');
});

test('rule 8: a device\'s certificate is kept at pairing and a different one is refused ever after', async () => {
  let fp = 'AA:01'; const made = []; const fake = o => { const s = new EventEmitter(); s.remoteAddress = o.host; s.destroy = () => { s.gone = true; }; s.write = () => {}; s.getPeerCertificate = () => ({fingerprint256: fp, raw: Buffer.from([1, 2, 3])}); made.push(o); setTimeout(() => s.emit('secureConnect'), 1); return s; };
  const file = path.join(tmp(), '_remote', 'tv-remote.json'), d = strict({tlsConnect: fake, store: fileStore(file)});
  for (const pin of [undefined, 'Bad Name!', '', 'x'.repeat(41), {toString: () => 'tv'}]) await refused(d.tls('192.168.50.50', 6466, {pin}), 'pin');
  await refused(d.tls('192.168.50.50', 6466, {pin: 'sony'}), 'not-paired'); await refused(d.tls('192.168.50.50', 6466, {pin: 'sony', pairing: 'yes'}), 'not-paired');
  const c = await d.tls('192.168.50.50', 6467, {pin: 'sony', pairing: true}); assert.equal(c.peer.fingerprint, 'AA:01'); assert.deepEqual([...c.peer.raw], [1, 2, 3]); c.close();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).pins.sony, 'AA:01', 'kept in the system\'s own file'); assert.equal(made[made.length - 1].rejectUnauthorized, false);
  (await d.tls('192.168.50.50', 6466, {pin: 'sony'})).close();
  fp = 'BB:02'; await refused(d.tls('192.168.50.50', 6466, {pin: 'sony'}), 'changed-certificate'); await refused(d.tls('192.168.50.50', 6466, {pin: 'sony', pairing: true}), 'changed-certificate');
  assert.equal(await d.forget('sony'), true); (await d.tls('192.168.50.50', 6467, {pin: 'sony', pairing: true})).close(); assert.equal(d.left(), 0);
  // the console's own identity: refused until the system has one; its key is never in what the app is given, nor in an error
  await refused(d.tls('192.168.50.50', 6466, {pin: 'sony', own: true}), 'no-identity'); await refused(d.identity(), 'no-identity');
  const id = {key: 'KEY', cert: 'CERT', public: {cert: [1], n: [2], e: [3]}}, d2 = strict({tlsConnect: fake, identity: {get: () => null, make: async () => id}});
  assert.deepEqual(Object.keys(await d2.identity()).sort(), ['cert', 'e', 'n']); (await d2.tls('192.168.50.50', 6467, {pin: 'sony', pairing: true, own: true})).close(); assert.equal(made[made.length - 1].key, 'KEY'); assert.equal(d2.can().identity, true);
  const boom = () => { const e = new Error('bad key -----BEGIN PRIVATE KEY----- MARKER'); e.key = 'MARKER'; throw e; }, d3 = strict({tlsConnect: boom, identity: {get: () => ({key: 'MARKER', cert: 'c', public: {cert: [], n: [], e: []}})}});
  const err = await d3.tls('192.168.50.50', 6466, {pin: 'tv', own: true}).then(() => null, e => e); assert.equal(err.refused, 'failed'); assert.ok(!/MARKER|PRIVATE/.test([err.message, err.stack, JSON.stringify(err), ...Reflect.ownKeys(err).map(k => String(err[k]))].join('\n')), 'nothing of the key in the error');
  assert.equal(d3.left(), 0);
});

test('a real TLS handshake with a pretend television: pairing with the console\'s own certificate, the same television again, a different one refused', async () => {
  const tvA = await makeIdentity('Pretend TV'), tvB = await makeIdentity('Another TV'), fpOf = pem => new X509Certificate(pem).fingerprint256, seen = [];
  const serve = (id, port = 0) => new Promise(ok => { const s = tls.createServer({key: id.key, cert: id.cert, requestCert: true, rejectUnauthorized: false}, c => { const p = c.getPeerCertificate(); seen.push(p && p.fingerprint256); c.on('data', x => c.write('tv:' + x)); c.on('error', () => {}); }); s.on('tlsClientError', () => {}); s.listen(port, '127.0.0.1', () => ok(s)); });
  const file = path.join(tmp(), '_remote', 'tv-remote.json'), store = fileStore(file), logs = [], d = loop({store, identity: identityIn(store, 'TV Remote'), log: (...a) => logs.push(a.join(' '))});
  let srv = await serve(tvA); const port = srv.address().port;
  await refused(d.tls('127.0.0.1', port, {pin: 'tv', own: true}), 'not-paired');
  const mine = await d.identity(); assert.ok(mine.cert.length > 500 && mine.n.length >= 256 && mine.e.length >= 1); assert.equal(mine.key, undefined, 'the key is not in what the app is given');
  const kept = JSON.parse(readFileSync(file, 'utf8')).identity; assert.match(kept.key, /PRIVATE KEY/); assert.deepEqual([...mine.n], [...rsaNumbers(kept.cert).n]);
  const c = await d.tls('127.0.0.1', port, {pin: 'tv', pairing: true, own: true}); let back = ''; c.onmessage = b => { back += Buffer.from(b); }; assert.equal(c.write(new Uint8Array(Buffer.from('hello'))), true); assert.equal(c.write('hello'), false, 'only bytes'); await until(() => back === 'tv:hello', 'the television answered over TLS');
  assert.equal(c.peer.fingerprint, fpOf(tvA.cert), 'the television\'s own certificate was seen'); assert.deepEqual([...c.peer.n], [...rsaNumbers(tvA.cert).n]); assert.deepEqual([...c.peer.e], [...rsaNumbers(tvA.cert).e]);
  assert.equal(seen[seen.length - 1], fpOf(kept.cert), 'the television saw the console\'s own certificate'); c.close();
  (await d.tls('127.0.0.1', port, {pin: 'tv', own: true})).close();                                     // the same television again: no pairing needed
  await new Promise(r => srv.close(r)); srv = await serve(tvB, port);
  await refused(d.tls('127.0.0.1', port, {pin: 'tv', own: true}), 'changed-certificate'); await refused(d.tls('127.0.0.1', port, {pin: 'tv', pairing: true, own: true}), 'changed-certificate');
  await d.forget('tv'); const c3 = await d.tls('127.0.0.1', port, {pin: 'tv', pairing: true, own: true}); assert.equal(c3.peer.fingerprint, fpOf(tvB.cert)); c3.close(); assert.equal(d.left(), 0);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).identity.key, kept.key, 'the console\'s identity was made once and kept'); assert.ok(!logs.some(l => /PRIVATE KEY/.test(l)), 'the key is not in the log');
  await new Promise(r => srv.close(r));
});

test('rule 9: the kept file is the system\'s: written beside and renamed, never through a link, and a damaged one means refuse', async () => {
  const dir = path.join(tmp(), '_remote'), file = path.join(dir, 'tv-remote.json'), S = fileStore(file);
  assert.deepEqual(S.read(), {}, 'no file yet: nothing kept'); S.write({yes: true, pins: {tv: 'AA'}, kept: {k: 'secret'}}); assert.equal(S.read().pins.tv, 'AA'); assert.deepEqual(readdirSync(dir), ['tv-remote.json'], 'nothing left beside it');
  if (posix) { assert.equal(statSync(file).mode & 0o777, 0o600); assert.equal(statSync(dir).mode & 0o777, 0o700); const old = path.join(dir, 'old.json'); writeFileSync(old, '{}', {mode: 0o644}); fileStore(old).write({a: 1}); assert.equal(statSync(old).mode & 0o777, 0o600, 'a file that was there with other rights ends as ours'); }
  writeFileSync(file, '{"yes":true,"pi'); assert.throws(() => S.read(), e => e.refused === 'store', 'a save cut short is not "nothing kept"');
  for (const junk of ['', 'null', '[]', '"text"', '7']) { writeFileSync(file, junk); assert.throws(() => S.read(), e => e.refused === 'store', junk); }
  const d = strict({store: S, consent: {get: () => { const v = S.read().yes; return v === true || v === false ? v : undefined; }, set() {}, ask: async () => true}});
  for (const p of [d.udp(), d.tcp('192.168.50.50', 81), d.tls('192.168.50.50', 6466, {pin: 'tv', pairing: true}), d.keep('a', 'b'), d.kept('k'), d.forget('tv'), d.identity()]) await refused(p, 'store'); assert.equal(await d.search(1000), false);
  let linked = false; const L = path.join(dir, 'link.json'), O = path.join(dir, '..', 'seen.json'); try { symlinkSync(O, L); linked = true; } catch {}
  if (linked) { fileStore(L).write({identity: {key: 'x'}}); assert.ok(!existsSync(O), 'a link put there first is replaced, not followed'); writeFileSync(O, '{"yes":true}'); const L2 = path.join(dir, 'link2.json'); symlinkSync(O, L2); assert.throws(() => fileStore(L2).read(), e => e.refused === 'store', 'and never read through'); }
});

test('a kept value for the app, a device\'s MAC, and a broadcast to wake it', async () => {
  const d = strict({arp: () => 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.50.50     0x1         0x2         AA:BB:CC:00:11:22     *        wlan0\n192.168.50.51     0x1         0x0         00:00:00:00:00:00     *        wlan0\n'});
  assert.equal(await d.kept('pair'), null); assert.equal(await d.keep('pair', 'secret'), true); assert.equal(await d.kept('pair'), 'secret'); assert.equal(await d.kept('constructor'), null);
  await refused(d.keep('Bad Name', 'x'), 'keep'); await refused(d.keep('big', 'x'.repeat(5000)), 'keep'); await refused(d.keep('num', 7), 'keep'); for (let i = 0; i < 15; i++) await d.keep('k' + i, 'v'); await refused(d.keep('one-more', 'v'), 'keep'); assert.equal(await d.keep('pair', 'again'), true);
  assert.equal(await d.mac('192.168.50.50'), 'aa:bb:cc:00:11:22'); assert.equal(await d.mac('192.168.50.51'), null); await refused(d.mac('8.8.8.8'), 'address'); await refused(d.me('192.168.50.28'), 'address'); assert.equal(macFrom('', '192.168.50.50'), null);
  assert.deepEqual(await d.me(), {address: '192.168.50.28', netmask: '255.255.255.0', broadcast: '192.168.50.255'}); assert.equal(await strict({nets: () => []}).me(), null); await refused(createDoor({listed: false, consent: yes}).me(), 'not-listed');
  const s = await d.udp({broadcast: true}); assert.equal(s.send(new Uint8Array(102).fill(255), '192.168.50.255', 9), true, 'the network\'s own broadcast address, by UDP'); s.close();
});

test('UDP and TCP over loopback: an echo, a packet from outside the rule dropped, close sends what was handed over; open, alive and me', async () => {
  const peer = dgram.createSocket('udp4'), got = []; await new Promise(r => peer.bind(0, '127.0.0.1', r)); peer.on('message', (m, r) => { got.push(String(m)); peer.send('re:' + m, r.port, r.address); });
  let hear = true; const d = loop({rule: ip => hear && ip === '127.0.0.1'}), s = await d.udp(), back = []; s.onmessage = (b, from) => back.push(Buffer.from(b).toString() + '@' + from.host);
  assert.equal(s.send(new Uint8Array(Buffer.from('hi')), '127.0.0.1', peer.address().port), true); await until(() => back.length === 1, 'the echo'); assert.equal(back[0], 're:hi@127.0.0.1');
  s.send(new Uint8Array(Buffer.from('out')), '8.8.8.8', 53); hear = false; peer.send('sneak', s.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 60)); assert.equal(back.length, 1, 'not heard'); hear = true;
  s.send(new Uint8Array(Buffer.from('last')), '127.0.0.1', peer.address().port); s.close(); await until(() => got.includes('last'), 'the last packet still went'); assert.ok(!got.includes('out')); assert.equal(d.left(), 0); await new Promise(r => peer.close(r));
  const srv = net.createServer(c => { c.on('data', x => c.write('re:' + x)); c.on('error', () => {}); }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port, d2 = loop();
  const c = await d2.tcp('127.0.0.1', port); let txt = ''; c.onmessage = b => { txt += Buffer.from(b); }; c.write(new Uint8Array(Buffer.from('yo'))); await until(() => txt === 're:yo', 'the answer'); c.close();
  assert.equal(await d2.open('127.0.0.1', port, 500), true); await new Promise(r => srv.close(r)); assert.equal(await d2.open('127.0.0.1', port, 500), false);
  assert.equal(await d2.alive('127.0.0.1', 500), true, 'port 9 turned the connection away at once: the address is alive'); assert.equal(await d2.me('127.0.0.1'), '127.0.0.1'); assert.equal(d2.left(), 0);
  await refused(strict().open('8.8.8.8', 81), 'address'); await refused(strict().alive('8.8.8.8'), 'address'); await refused(strict().me('8.8.8.8'), 'address');
});

test('rule 10, RTSP: the decoder is given the relay only; a redirect is refused, the camera\'s own address is kept on the relay, any other address ends it', async () => {
  assert.deepEqual(videoPipeline({kind: 'rtsp', relay: 40123, path: '/webcam'}, {}).slice(0, 5), ['-q', 'rtspsrc', 'location=rtsp://127.0.0.1:40123/webcam', 'latency=100', 'protocols=tcp']);
  for (const bad of [{url: 'rtsp://192.168.50.50:7070/webcam'}, {url: 'rtsp://127.0.0.1:40123/webcam'}, {relay: 40123, path: '/a!filesink'}, {relay: 40123, path: '/a"!"b'}, {relay: 40123, path: '/a b'}, {relay: 40123, path: '//192.168.50.50/a@b'.replace('/a@b', ':1@x')}, {relay: '40123', path: '/a'}, {relay: 0, path: '/a'}, {relay: 40123, path: 'a'}])
    assert.throws(() => videoPipeline({kind: 'rtsp', ...bad}, {}), e => e.refused === 'address', JSON.stringify(bad));
  let hit = 0, kind = 'plain'; const other = net.createServer(c => { hit++; c.on('error', () => {}); c.end(); }); await new Promise(r => other.listen(0, '127.0.0.1', r));
  const cam = net.createServer(c => { c.on('error', () => {}); c.on('data', dd => { const q = String(dd), n = (/CSeq: *(\d+)/i.exec(q) || [])[1], me = '127.0.0.1:' + cam.address().port;
    if (/^OPTIONS/.test(q)) return c.write('RTSP/1.0 200 OK\r\nCSeq: ' + n + '\r\nPublic: OPTIONS, DESCRIBE, SETUP, PLAY\r\n\r\n');
    if (kind === 'redirect') return c.write('RTSP/1.0 302 Moved\r\nCSeq: ' + n + '\r\nLocation: rtsp://127.0.0.1:' + other.address().port + '/in\r\n\r\n');
    const to = kind === 'elsewhere' ? '127.0.0.1:' + other.address().port : me, sdp = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=x\r\nt=0 0\r\na=control:rtsp://' + to + '/in\r\nm=video 0 RTP/AVP 26\r\na=control:rtsp://' + to + '/in/t\r\n';
    c.write('RTSP/1.0 200 OK\r\nCSeq: ' + n + '\r\nContent-Base: rtsp://' + me + '/in/\r\nContent-Type: application/sdp\r\nContent-Length: ' + sdp.length + '\r\n\r\n' + sdp); c.write(Buffer.concat([Buffer.from([0x24, 0, 0, 3]), Buffer.from('abc')])); }); }); await new Promise(r => cam.listen(0, '127.0.0.1', r));
  const talk = async () => { const logs = [], relay = await rtspRelay('127.0.0.1', cam.address().port, t => logs.push(t)), c = net.connect({host: '127.0.0.1', port: relay.port}); let got = '', closed = false; c.on('data', x => { got += x.toString('latin1'); }); c.on('close', () => { closed = true; }); c.on('error', () => {});
    await new Promise(r => c.once('connect', r)); c.write('OPTIONS rtsp://x/ RTSP/1.0\r\nCSeq: 1\r\n\r\n'); await until(() => /Public:/.test(got) || closed, 'options'); c.write('DESCRIBE rtsp://x/ RTSP/1.0\r\nCSeq: 2\r\n\r\n'); await until(() => /\$\0\0\x03abc/.test(got) || closed, 'describe'); c.destroy(); relay.close(); return {got, closed, logs, port: relay.port}; };
  let r = await talk(); assert.ok(!r.closed); assert.ok(!r.got.includes(String(cam.address().port)), 'the camera\'s own address is nowhere in what the decoder is given');
  assert.equal((r.got.match(new RegExp('rtsp://127\\.0\\.0\\.1:' + r.port + '/in', 'g')) || []).length, 3, 'its three addresses now name the relay'); const m = /Content-Length: (\d+)\r\n\r\n([\s\S]*?)\$/.exec(r.got); assert.equal(Number(m[1]), m[2].length, 'and the length is right again'); assert.ok(r.got.endsWith('$\0\0\x03abc'), 'video packets pass as they are');
  kind = 'redirect'; r = await talk(); assert.ok(r.closed); assert.ok(!/302/.test(r.got), 'the redirect never reaches the decoder'); assert.match(r.logs.join(), /elsewhere/);
  kind = 'elsewhere'; r = await talk(); assert.ok(r.closed); assert.ok(!r.got.includes(String(other.address().port)), 'an address that is not the camera never reaches the decoder'); assert.equal(hit, 0, 'and nothing called that other place');
  // through the door: the camera is checked, the relay is what the decoder is told, a place and the relay are given back
  kind = 'plain'; const made = [], d = loop({gst: {launch: '/x/gst-launch-1.0', h264: 'h'}, spawn: fakeGst(made)}), v = await d.video({kind: 'rtsp', url: 'rtsp://127.0.0.1:' + cam.address().port + '/webcam'}), frames = []; v.onframe = f => frames.push(f.length);
  const loc = made[0].args.find(a => a.startsWith('location=')); assert.match(loc, /^location=rtsp:\/\/127\.0\.0\.1:\d+\/webcam$/); assert.ok(!loc.includes(':' + cam.address().port + '/')); assert.equal(made[0].stdin, null);
  made[0].stdout.emit('data', Buffer.concat([Buffer.from('--frame\r\n\r\n'), jpg(500)])); assert.deepEqual(frames, [500]); await refused(d.video({kind: 'h264-udp', port: 5000, from: '127.0.0.1'}), 'too-many');
  made[0].emit('exit'); await until(() => made.length === 2, 'the decoder stopped by itself and was started again'); v.close(); assert.equal(made[1].killed, true); assert.equal(d.left(), 0);
  for (const url of ['rtsp://8.8.8.8/live', 'rtsp://user:pw@192.168.50.50/live', 'rtsp://192.168.50.50/a!filesink', 'rtsp://192.168.50.50/a b']) await refused(strict({gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)}).video({kind: 'rtsp', url}), 'address');
  await refused(strict({gst: {launch: '/x', h264: 'h'}, spawn: fakeGst(made)}).video({kind: 'rtsp', url: 'rtsp://192.168.50.28/x'}), 'own'); await refused(strict().video({kind: 'rtsp', url: 'rtsp://192.168.50.50/x'}), 'no-decoder');
  other.close(); cam.close();
});

test('rule 10, UDP video: it comes in on the door\'s own socket, from the named device only, and is fed to the decoder', async () => {
  const dec = {h264: 'v4l2slh264dec', h265: 'avdec_h265'};
  assert.deepEqual(videoPipeline({kind: 'h264-udp'}, dec).slice(0, 7), ['-q', 'fdsrc', 'fd=0', '!', 'h264parse', '!', 'v4l2slh264dec']); assert.ok(videoPipeline({kind: 'rtp-jpeg-udp'}, {}).includes('rtpstreamdepay'));
  for (const k of ['h264-udp', 'h265-udp', 'rtp-jpeg-udp']) assert.ok(!videoPipeline({kind: k}, dec).some(a => /udpsrc|rtspsrc|souphttpsrc|tcpclientsrc/.test(a)), 'the decoder opens nothing on the network: ' + k);
  assert.throws(() => videoPipeline({kind: 'h264-udp'}, {}), e => e.refused === 'no-decoder'); assert.throws(() => videoPipeline({kind: 'file', url: '/etc/passwd'}, dec), e => e.refused === 'source');
  const cut = jpegCutter(), part = f => Buffer.concat([Buffer.from('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + f.length + '\r\n\r\n'), f, Buffer.from('\r\n')]), all = Buffer.concat([part(jpg(300)), part(jpg(41))]); const n = []; for (let i = 0; i < all.length; i += 37) n.push(...cut(all.subarray(i, i + 37))); assert.deepEqual(n.map(x => x.length), [300, 41]);
  const made = [], d = loop({gst: {launch: '/x/gst-launch-1.0', ...dec, hw: true}, spawn: fakeGst(made)}); assert.equal(d.can().video, 'hw');
  for (const bad of [{kind: 'h264-udp', port: 5000}, {kind: 'h264-udp', port: 80, from: '127.0.0.1'}, {kind: 'h264-udp', port: 8740, from: '127.0.0.1'}]) await assert.rejects(d.video(bad), e => ['address', 'port'].includes(e.refused));
  await refused(d.video({kind: 'h264-udp', port: 5000, from: '8.8.8.8'}), 'address'); assert.equal(d.left(), 0);
  const probe = dgram.createSocket('udp4'); await new Promise(r => probe.bind(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  const v = await d.video({kind: 'rtp-jpeg-udp', port, from: '127.0.0.1'}), a = dgram.createSocket('udp4'), b = dgram.createSocket('udp4'); await new Promise(r => b.bind(0, '127.0.0.2', r)).catch(() => {});
  a.send(Buffer.from('rtp-one'), port, '127.0.0.1'); await until(() => made[0].fed.length >= 2, 'the device\'s packet reached the decoder'); assert.deepEqual([...made[0].fed[0]], [0, 7], 'with its length in front'); assert.equal(String(made[0].fed[1]), 'rtp-one');
  let other = true; try { b.send(Buffer.from('not-the-device'), port, '127.0.0.1'); } catch { other = false; } await new Promise(r => setTimeout(r, 80)); if (other) assert.equal(made[0].fed.length, 2, 'a packet from any other address is not fed');
  v.close(); assert.equal(d.left(), 0); a.close(); b.close();
  const v2 = await d.video({kind: 'h264-udp', port, from: '127.0.0.1'}), c = dgram.createSocket('udp4'); c.send(Buffer.from('nal'), port, '127.0.0.1'); await until(() => made[1].fed.length === 1, 'raw video goes in as it is'); assert.equal(String(made[1].fed[0]), 'nal'); v2.close(); c.close();
});

test('an app that swaps the script world\'s own functions does not change what the door does', async () => {
  const d = strict({store: fileStore(path.join(tmp(), '_remote', 'a.json'))}), inc = Array.prototype.includes, parse = JSON.parse, int = Number.isInteger; let seen = false;
  try { Array.prototype.includes = () => false; JSON.parse = function (...a) { const r = parse.apply(this, a); if (r && r.kept) seen = true; return r; }; Number.isInteger = () => true;
    const exec = RegExp.prototype.exec, rtest = RegExp.prototype.test, at = String.prototype.charCodeAt, split = String.prototype.split, iter = Array.prototype[Symbol.iterator], dnow = Date.now;
    // (a search for every match goes on until nothing is found: Node's own on a slow computer never ended, so those keep the real one)
    try { RegExp.prototype.exec = function (...a) { return this.global ? Reflect.apply(exec, this, a) : ['192.168.50.50', '192', '168', '1', '50']; }; RegExp.prototype.test = () => true; String.prototype.charCodeAt = () => 49; String.prototype.split = () => ['192', '168', '1', '50']; Date.now = () => 0;
      for (const h of ['8.8.8.8', '192.168.050.050', '192.168.2.50', 'example.com']) await refused(d.tcp(h, 81), 'address'); await refused(d.tcp(GW, 80), 'router'); await refused(d.tcp('192.168.50.28', 81), 'own');
    } finally { RegExp.prototype.exec = exec; RegExp.prototype.test = rtest; String.prototype.charCodeAt = at; String.prototype.split = split; Array.prototype[Symbol.iterator] = iter; Date.now = dnow; }
    await refused(d.tcp('192.168.50.28', 81), 'own'); await refused(d.tcp(GW, 80), 'router'); await refused(d.tcp('192.168.50.50', 80.5), 'port'); await refused(d.udp({port: 8740}), 'port'); await refused(d.udp({groups: ['224.0.0.1']}), 'address');
    await d.keep('k', 'secret'); assert.equal(await d.kept('k'), 'secret'); assert.equal(seen, false, 'the door read its kept file with its own copy of the reader');
  } finally { Array.prototype.includes = inc; JSON.parse = parse; Number.isInteger = int; }
});

// (Linux with GStreamer only: the reviewer's own check, door-linux.mjs, handed the decoder a camera's address directly; through
// the door the decoder is only ever handed the relay, and this is the same camera, the real decoder and the whole door)
const GST = ['/usr/bin/gst-launch-1.0', '/usr/local/bin/gst-launch-1.0'].find(existsSync);
test('rule 10 with the real GStreamer: a camera that redirects, or names another address, does not get the console to call that place', {skip: !GST && 'no GStreamer on this machine'}, async () => {
  for (const kind of ['redirect', 'elsewhere']) { let hit = 0, asked = 0; const other = net.createServer(c => { hit++; c.on('error', () => {}); c.end(); }); await new Promise(r => other.listen(0, '127.0.0.1', r));
    const cam = net.createServer(c => { c.on('error', () => {}); c.on('data', dd => { asked++; const q = String(dd), n = (/CSeq: *(\d+)/i.exec(q) || [])[1], to = '127.0.0.1:' + other.address().port;
      if (/^OPTIONS/.test(q)) return c.write('RTSP/1.0 200 OK\r\nCSeq: ' + n + '\r\nPublic: OPTIONS, DESCRIBE, SETUP, PLAY\r\n\r\n');
      if (kind === 'redirect') return c.write('RTSP/1.0 302 Moved\r\nCSeq: ' + n + '\r\nLocation: rtsp://' + to + '/in\r\n\r\n');
      const sdp = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=x\r\nt=0 0\r\na=control:rtsp://' + to + '/in\r\nm=video 0 RTP/AVP 26\r\na=control:rtsp://' + to + '/in/t\r\n';
      c.write('RTSP/1.0 200 OK\r\nCSeq: ' + n + '\r\nContent-Base: rtsp://' + to + '/in/\r\nContent-Type: application/sdp\r\nContent-Length: ' + sdp.length + '\r\n\r\n' + sdp); }); }); await new Promise(r => cam.listen(0, '127.0.0.1', r));
    const d = loop({gst: {launch: GST, h264: 'avdec_h264'}}), v = await d.video({kind: 'rtsp', url: 'rtsp://127.0.0.1:' + cam.address().port + '/in'});
    await until(() => asked >= 2, 'the real decoder reached the camera through the relay (' + kind + ')'); await new Promise(r => setTimeout(r, 2500));
    assert.equal(hit, 0, kind + ': the other place was never called'); v.close(); d.closeAll(); assert.equal(d.left(), 0); other.close(); cam.close(); }
});

test('rule 4, the look: where the router is and which network this is are asked afresh and waited for at each new connection; a failed look shuts', async () => {
  // the system's answers, as the tools would print them: a console that moves from a drone's Wi-Fi to the home's
  let place = {gw: '192.168.10.1', ap: 'aa:bb:cc:00:00:01', name: 'DRONE'}, fail = false, asked = 0;
  const tool = async (bin, args) => { asked++; await new Promise(r => setTimeout(r, 5)); if (fail) return null; if (bin === 'ip') return 'default via ' + place.gw + ' dev wlan0\n'; if (bin === 'nmcli') return 'full\n';
    return args[2] === 'link' ? 'Connected to ' + place.ap + ' (on wlan0)\n\tSSID: ' + place.name + '\n' : 'Interface wlan0\n\ttype managed\n'; };
  const F = systemFacts(() => 'wlan0', tool); assert.equal(await F.gateway(), '192.168.10.1'); assert.deepEqual(await F.network(), {ap: 'aa:bb:cc:00:00:01', name: 'DRONE'}); assert.equal(await F.hosting(), false); assert.equal(await F.internet(), true);
  place = {gw: '192.168.50.1', ap: '10:20:30:40:50:60', name: 'HOME'}; assert.equal(await F.gateway(), '192.168.50.1', 'the very next answer is about the new place: nothing is remembered'); assert.equal((await F.network()).name, 'HOME');
  const dialled = [], real = net.connect; net.connect = o => { dialled.push(o.host + ':' + o.port); const s = new EventEmitter(); s.remoteAddress = o.host; s.destroy = () => {}; s.write = () => true; setTimeout(() => s.emit('connect'), 1); return s; };
  try { const d = createDoor({listed: true, consent: yes, nets: () => HOME, gateway: F.gateway, network: F.network, hosting: F.hosting, internet: F.internet});
    place = {gw: '192.168.50.254', ap: 'aa:bb:cc:00:00:01', name: 'DRONE'}; (await d.tcp('192.168.50.50', 81)).close(); (await d.tcp('192.168.50.1', 81)).close(); assert.equal(dialled.length, 2, 'while the router is elsewhere these are ordinary devices');
    place = {gw: '192.168.50.1', ap: '10:20:30:40:50:60', name: 'HOME'}; const n = asked; await refused(d.tcp('192.168.50.1', 80), 'router'); assert.equal(dialled.length, 2, 'the first call after the move: the home router was not dialled'); assert.ok(asked > n, 'the system was asked again for this call');
    await refused(d.tls('192.168.50.1', 443, {pin: 'x'}), 'router'); (await d.tcp('192.168.50.50', 81)).close(); assert.equal(dialled.length, 3);
    fail = true; await refused(d.tcp('192.168.50.50', 81), 'router-unknown'); await refused(d.tcp('192.168.50.1', 80), 'router-unknown'); assert.equal(dialled.length, 3, 'the look failed: everything is shut'); fail = false; (await d.tcp('192.168.50.50', 81)).close();
    await refused(createDoor({listed: true, consent: yes, nets: () => HOME, gateway: async () => { throw new Error('no tool'); }}).tcp('192.168.50.50', 81), 'router-unknown');
    await refused(createDoor({listed: true, consent: yes, nets: () => HOME, gateway: async () => '192.168.050.001'}).tcp('192.168.50.50', 81), 'router-unknown');
  } finally { net.connect = real; }
  // the Wi-Fi link changes WHILE the system is being asked: what it said is about the place just left, so it is asked again; never still: shut
  { let mark = '1', gwNow = '192.168.50.9', looks = 0, flip = null; const dialled2 = [], real2 = net.connect; net.connect = o => { dialled2.push(o.host); const s = new EventEmitter(); s.remoteAddress = o.host; s.destroy = () => {}; s.write = () => true; setTimeout(() => s.emit('connect'), 1); return s; };
    try { const d = createDoor({listed: true, consent: yes, nets: () => HOME, moved: () => mark, internet: async () => true, gateway: async () => { looks++; const g = gwNow; if (flip) flip(); await new Promise(r => setTimeout(r, 15)); return g; }});
      flip = () => { flip = null; gwNow = '192.168.50.50'; mark = '2'; }; await refused(d.tcp('192.168.50.50', 81), 'router'); assert.deepEqual(dialled2, [], 'the new router was not dialled as if it were a device'); assert.equal(looks, 2, 'asked again after the move');
      let n = 0; flip = function again() { mark = 'm' + (++n); flip = again; }; looks = 0; await refused(d.tcp('192.168.50.60', 81), 'router-unknown'); assert.equal(looks, 3, 'three tries, then shut'); flip = null; (await d.tcp('192.168.50.60', 81)).close();
    } finally { net.connect = real2; } }
  // the last connection to a drone closes while the app still listens; internet comes to that network later: its router is no longer heard
  { let online4 = false; const st4 = {v: {}}, peer4 = dgram.createSocket('udp4'); await new Promise(r => peer4.bind(0, '127.0.0.1', r)); const DR = {name: 'DRONE', ap: 'aa:aa:aa:00:00:01'};
    const d = createDoor({listed: true, consent: yes, entry: {device: {udp: [peer4.address().port], tcp: []}}, own: () => [], nets: () => [], rule: ip => ip === '127.0.0.1', gateway: () => '127.0.0.1', internet: async () => online4, network: () => DR, moved: () => 'same',
      netStore: {read: () => st4.v, write: x => { st4.v = x; }}, askNetwork: async () => true, watchMs: 20}), ear = await d.udp(); let heard4 = 0; ear.onmessage = () => heard4++;
    const say4 = async () => { peer4.send('s', ear.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 60)); return heard4; }, mouth = await d.udp(); mouth.send(new Uint8Array([1]), '127.0.0.1', peer4.address().port); await until(() => mouth.gateway === true, 'let through');
    assert.equal(await say4(), 1); mouth.close(); await new Promise(r => setTimeout(r, 80)); assert.equal(await say4(), 2, 'still the drone, still heard while the app listens'); online4 = true; await new Promise(r => setTimeout(r, 80)); assert.equal(await say4(), 2, 'internet came later: no longer heard');
    online4 = false; assert.equal(await say4(), 2, 'and not again until the app is let through again'); ear.close(); d.closeAll(); await new Promise(r => peer4.close(r)); }
  // UDP: the first packet to an address on a socket waits for a fresh look; a packet that comes in is judged by a look at most 2 s old
  let gw = '127.0.0.9', t = 5000; const peer = dgram.createSocket('udp4'), got = []; await new Promise(r => peer.bind(0, '127.0.0.1', r)); peer.on('message', m => got.push(String(m)));
  const d2 = createDoor({listed: true, consent: yes, own: () => [], nets: () => [], rule: ip => ip === '127.0.0.1', gateway: async () => gw, now: () => t}), s2 = await d2.udp(); let heard = 0; s2.onmessage = () => heard++;
  s2.send(new Uint8Array([97]), '127.0.0.1', peer.address().port); await until(() => got.length === 1, 'sent while the router is elsewhere'); peer.send('x', s2.port, '127.0.0.1'); await until(() => heard === 1, 'heard');
  const F2 = systemFacts(() => 'no-such-interface', tool); assert.equal(F2.moved(), null, 'the link mark cannot be read: not known, so no older look is used');
  gw = '127.0.0.1'; t += 2500; peer.send('x', s2.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 80)); assert.equal(heard, 1, 'the place changed and that address is now the router: not heard');
  const s3 = await d2.udp(); s3.send(new Uint8Array([98]), '127.0.0.1', peer.address().port); await new Promise(r => setTimeout(r, 80)); assert.equal(got.length, 1, 'and not sent to');
  gw = null; t += 2500; peer.send('x', s2.port, '127.0.0.1'); await new Promise(r => setTimeout(r, 80)); assert.equal(heard, 1, 'the router is not known: nothing is heard'); d2.closeAll(); await new Promise(r => peer.close(r));
});
