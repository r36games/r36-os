// Test of overlay/usr/local/lib/r36/link.mjs, THE APP LINK: hello, the trust question (yes, no, busy), signed calls (good, bad,
// stale, replay, not paired), a game sent while the console has the drive (installed: a tile) and while a computer has it (queued,
// then placed when the drive comes back), and the start report.   node build/r36s-image/test-link.mjs
import {statSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync, readdirSync} from 'node:fs';
import {spawn, execFileSync} from 'node:child_process';
import crypto from 'node:crypto'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const HERE = import.meta.dirname, ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'link-'));
const D = n => { const p = path.join(ROOT, n); mkdirSync(p, {recursive: true}); return p; };
const WIFI = path.join(ROOT, 'wifi-addrs'), MPORT = 20000 + Math.floor(Math.random() * 20000); writeFileSync(WIFI, '127.0.0.2');
const DIR = D('state'), RUN = D('run'), DRIVE = D('drive'), SITE = D('site'), BOOT = D('boot'), ETC = D('etc'), READY = path.join(ROOT, 'ready'), GIVEN = path.join(RUN, 'given');
writeFileSync(path.join(DRIVE, '.r36games'), ''); writeFileSync(path.join(ETC, 'device.json'), JSON.stringify({name: 'R36S'})); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.1');
writeFileSync(path.join(ETC, 'build.json'), JSON.stringify({build: '0.3.1-b4'})); writeFileSync(path.join(BOOT, 'r36-report.json'), JSON.stringify({reached_menu: true}));
mkdirSync(path.join(SITE, 'blackline')); writeFileSync(path.join(SITE, 'blackline', 'ultra-game.json'), JSON.stringify({name: 'BLACKLINE', version: '1.8.17'}));
// (18 Dec) hardware.py's state: /v1/info reports the board, lights and amplifier from it
const HW = path.join(ROOT, 'hardware.json'); writeFileSync(HW, JSON.stringify({board: {variant: 'r36s-clone-type2-amp', known: true, reason: null, model: 'Clone R36s Type 2 With Amplifier', tf_slots: 2, wifi: false},
  lights: {present: false}, amp: {present: true}, defaults: {speaker: 'HP', volume: 50}}));
// (18 Dec) the device page's extra numbers: the runtime's state files, the battery, the Wi-Fi signal, screenshots and clips, and a stand-in launcher
const STATE = D('rtstate'), PSU = D('power'), WLESS = path.join(ROOT, 'wireless'), SHOTS = D('Screenshots'), CLIPS = D('Clips');
D('power/battery'); D('power/usb'); writeFileSync(path.join(PSU, 'battery', 'type'), 'Battery'); writeFileSync(path.join(PSU, 'battery', 'capacity'), '76'); writeFileSync(path.join(PSU, 'battery', 'status'), 'Charging');
writeFileSync(path.join(PSU, 'usb', 'type'), 'USB'); writeFileSync(path.join(PSU, 'usb', 'online'), '1');
writeFileSync(WLESS, 'Inter-| sta-|   Quality        |   Discarded packets\n face | tetus | link level noise |  nwid  crypt\n wlan0: 0000   49.  -61.  -256        0      0\n');
writeFileSync(path.join(STATE, '_plays.json'), JSON.stringify({blackline: {last: Date.parse('2026-12-17T09:30:00Z'), secs: 4321.4}}));
writeFileSync(path.join(STATE, '_updates.json'), JSON.stringify({ids: ['blackline']})); writeFileSync(path.join(STATE, '_wanted.json'), JSON.stringify({games: [{id: 'dustline', name: 'DUSTLINE', at: 1}]}));
writeFileSync(path.join(SHOTS, 'blackline-1.png'), 'png!'); writeFileSync(path.join(CLIPS, 'drift.mp4'), 'mp4 bytes'); writeFileSync(path.join(SHOTS, 'notes.txt'), 'no');
const LAUNCH = {running: false, game: '_home', started: []}, LPORT = 20000 + Math.floor(Math.random() * 20000);
const launcher = (await import('node:http')).createServer((q, r) => { const u = new URL(q.url, 'http://x'); if (u.pathname === '/start') { LAUNCH.started.push(u.searchParams.get('game')); r.end(LAUNCH.no ? '{"ok":false,"why":"off"}' : '{"ok":true}'); } else r.end(JSON.stringify(LAUNCH)); });
await new Promise(r => launcher.listen(LPORT, '127.0.0.1', r)); launcher.unref();
const SYSCTL = path.join(ROOT, 'systemctl.sh'), SYSCTL_OUT = path.join(ROOT, 'systemctl.out');
writeFileSync(SYSCTL, '#!/bin/sh\necho "$1" > ' + SYSCTL_OUT + '\n', {mode: 0o755});
// (0.3.7) a stand-in for python3 timeset.py: writes the words it was given
const PYS = path.join(ROOT, 'python.sh'), PY_OUT = path.join(ROOT, 'timeset.out');
writeFileSync(PYS, '#!/bin/sh\nshift; echo "$*" > ' + PY_OUT + '\necho "timeset: stand-in"\n', {mode: 0o755});
const HOSTF = path.join(ROOT, 'hostname'), HOSTSH = path.join(ROOT, 'sethost'); writeFileSync(HOSTF, 'r36games\n'); writeFileSync(HOSTSH, '#!/bin/sh\necho "$1" >> ' + ROOT + '/hostset\n', {mode: 0o755});
const WMARK = path.join(ROOT, 'writing-now'); const env = {...process.env, ULTRA_DOWNLOAD_MARK: WMARK, R36_RUN: path.join(ROOT, 'check-run'), R36_HOSTNAME_FILE: HOSTF, R36_HOSTNAME: HOSTSH, R36_DEVMODE_FILE: path.join(ROOT, 'devmode.json'), R36_LINK_CABLE77: '127.0.0.3', R36_STATE_DIR: STATE, R36_POWER_SUPPLY: PSU, R36_WIRELESS: WLESS, R36_MEDIA_DIRS: SHOTS + ':' + CLIPS, R36_LAUNCHER_URL: 'http://127.0.0.1:' + LPORT, R36_PYTHON: PYS, R36_ROOT: path.join(ROOT, 'zroot'), R36_SYSTEMCTL: SYSCTL, R36_LINK_POWER_GAP: '600000',R36_LINK_ADDR: '127.0.0.1', R36_LINK_PORT: '0', R36_LINK_DIR: DIR, R36_LINK_RUN: RUN, R36_DRIVE: DRIVE, R36_SITE: SITE, R36_BOOT: BOOT, R36_ETC: ETC, R36_HW_STATE: HW,
  R36_USB_DRIVE_FLAG: GIVEN, R36_LINK_READY: READY, R36_LINK_ASK_MS: '3000', R36_LINK_WIFI_FILE: WIFI, R36_MDNS_PORT: String(MPORT), R36_LINK_SEEN_MS: '1500', R36_LINK_PAIR_MAX: '30', R36_NAME_FILE: path.join(ROOT, 'none'), R36_INCOMING_FILE: path.join(ROOT, 'incoming.json'), R36_RUNTIME: D('runtime'), R36_MENU_UP: path.join(ROOT, 'menu-up'), R36_GAMES_CHANGED: path.join(ROOT, 'games-changed'), R36_JOURNALCTL: '/bin/echo', R36_LOGFILES: path.join(ROOT, 'menu-log.txt'), R36_IMPORT: path.join(HERE, 'overlay/usr/local/lib/r36/import-games.mjs')};
const start = () => { const s = spawn(process.execPath, [path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs')], {env, stdio: ['ignore', 'pipe', 'inherit']}); s.stdout.on('data', d => out += d); return s; };
let out = '', srv = start();
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  for (let i = 0; i < 100 && !existsSync(READY); i++) await sleep(50);
  const B = 'http://127.0.0.1:' + readFileSync(READY, 'utf8');
  const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const signed = (m, p, body = Buffer.alloc(0), t = Date.now(), key = privateKey, pub = PUB) => fetch(B + p, {method: m, body: body.length ? body : undefined,
    headers: {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + sha(body)), key).toString('base64url')}});
  const answer = async yes => { for (let i = 0; i < 60; i++) { const a = (() => { try { return JSON.parse(readFileSync(path.join(RUN, 'ask.json'), 'utf8')); } catch { return null; } })();
    if (a) { writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: a.id, yes})); return a; } await sleep(50); } throw new Error('no question'); };
  // the link state for the menu's header: up (the test's address is on lo, which has carrier), nobody trusted yet
  const state = () => { try { return JSON.parse(readFileSync(path.join(RUN, 'state.json'), 'utf8')); } catch { return null; } };
  const stateIs = async want => { for (let i = 0; i < 60; i++) { const s = state(); if (s && s.up === want.up && s.trusted === want.trusted && s.name === want.name && s.transport === want.transport) return s; await sleep(50); } const {at, ...got} = state() || {}; assert.deepEqual(got, want); };
  await stateIs({up: true, trusted: false, name: null, transport: 'cable'});
  const pair = () => fetch(B + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB, app_name: 'Test PC'})});
  // hello: no secrets, not trusted yet; a signed call before pairing is refused
  const h = await (await fetch(B + '/v1/hello', {headers: {'X-R36-Key': PUB}})).json(); assert.equal(h.proto, 1); assert.equal(h.trusted, false); assert.match(h.device_id, /^[0-9a-f]{16}$/);
  let r = await signed('GET', '/v1/games'); assert.equal(r.status, 401); assert.equal((await r.json()).error, 'not paired');
  // No on the console: refused, and nothing stored
  let p = pair(); let a = await answer(false); assert.equal(a.app_name, 'Test PC'); assert.match(a.code, /^[0-9A-F]{6}$/);
  assert.equal(a.code, crypto.createHash('sha256').update(Buffer.from(PUB, 'base64url')).digest('hex').slice(0, 6).toUpperCase()); r = await p; assert.equal(r.status, 403); assert.deepEqual(await r.json(), {error: 'refused', why: 'no'});
  // ONE CARD PER COMPUTER (0.3.6): a second program on the same computer (its own key, the same cable) joins the card that is up: one
  // card, both codes; another computer (the Wi-Fi) asking meanwhile is busy (409), its own card comes after; B refuses the whole group
  const newKey = () => crypto.generateKeyPairSync('ed25519').publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
  const cd = k => crypto.createHash('sha256').update(Buffer.from(k, 'base64url')).digest('hex').slice(0, 6).toUpperCase();
  const pairAs = (pub, name, base = B) => fetch(base + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: pub, app_name: name})});
  const askNow = () => { try { return JSON.parse(readFileSync(path.join(RUN, 'ask.json'), 'utf8')); } catch { return null; } };
  const WB = 'http://127.0.0.2:' + readFileSync(READY, 'utf8'), PUB3 = newKey(), PUB4 = newKey();
  // (26 Dec) a film has the screen: the runtime says busy, the computer hears 409, and it counts as no refusal however often (three refusals lock the question for a minute)
  for (let i = 0; i < 3; i++) { p = pairAs(newKey(), 'Film PC', WB); await sleep(300); writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: askNow().id, yes: false, why: 'busy'})); r = await p; assert.equal(r.status, 409); assert.equal((await r.json()).error, 'busy'); assert.ok(!askNow()); }
  // (27 Dec 2026) NOBODY ANSWERED IS NOT A NO: said as such, by the runtime or by the clock, and however often it happens the next question is asked, never "wait"
  const PN = newKey(); for (const how of ['clock', 'runtime', 'clock', 'runtime']) { p = pairAs(PN, 'Slow PC', WB); await sleep(300); assert.ok(askNow(), 'asked again after nobody answered'); if (how === 'runtime') writeFileSync(path.join(RUN, 'answer.json'), JSON.stringify({id: askNow().id, yes: false, why: 'none'})); r = await p; assert.equal(r.status, 403); assert.deepEqual(await r.json(), {error: 'refused', why: 'none'}); assert.ok(!askNow()); }
  // a program that asks again and again while its card is up is on that card once, and none of it counts against the person
  { const all = []; for (let i = 0; i < 40; i++) all.push(pairAs(PN, 'Eager PC', WB)); await sleep(500); assert.equal(askNow().count, 1); await answer(false); assert.ok((await Promise.all(all)).every(x => x.status === 403), 'one card for all of them, nobody told to wait'); }
  p = pair(); await sleep(300); const id0 = askNow().id; let p3 = pairAs(PUB3, 'Test PC'); await sleep(400);
  let q = askNow(); assert.equal(q.id, id0, 'the same card'); assert.equal(q.count, 2); assert.deepEqual(q.codes, [cd(PUB), cd(PUB3)]);
  r = await pairAs(PUB4, 'Other PC', WB); assert.equal(r.status, 409, 'another computer waits for its own card');
  await answer(false); assert.equal((await p).status, 403); assert.equal((await p3).status, 403, 'B refuses every key in the group');
  assert.equal((await (await fetch(B + '/v1/hello', {headers: {'X-R36-Key': PUB3}})).json()).trusted, false);
  // two computers: the Wi-Fi one now gets its own card (one key); A trusts it (a third refusal would lock the question for a minute)
  p = pairAs(PUB4, 'Other PC', WB); await sleep(300); q = askNow(); assert.notEqual(q.id, id0); assert.equal(q.count, 1); assert.equal(q.app_name, 'Other PC'); await answer(true); assert.equal((await p).status, 200);
  // Yes on one card with two keys from the cable: one press trusts both
  p = pair(); await sleep(300); p3 = pairAs(PUB3, 'Test PC'); await sleep(400); assert.equal(askNow().count, 2); await answer(true);
  assert.equal((await p3).status, 200, 'the second program is trusted by the same press'); assert.equal((await (await fetch(B + '/v1/hello', {headers: {'X-R36-Key': PUB3}})).json()).trusted, true);
  // Yes: paired, the proof is the console's own key
  r = await p; assert.equal(r.status, 200); const j = await r.json(); const OWN = 'R36S ' + h.device_id.slice(0, 4).toUpperCase(); assert.equal(j.name, OWN, 'a console nobody named: its model and four letters of its own');
  { const w = 'r36games-' + h.device_id.slice(0, 4); assert.equal(readFileSync(HOSTF, 'utf8'), w + '\n', 'a network name of its own'); assert.equal(readFileSync(path.join(ROOT, 'hostset'), 'utf8'), w + '\n', 'and in this start already');
    writeFileSync(path.join(ETC, 'name'), 'Kitchen\n'); assert.equal((await (await fetch(B + '/v1/hello')).json()).name, 'Kitchen', 'the name chosen when the card was made'); unlinkSync(path.join(ETC, 'name')); }
  assert.equal(j.device_pub, h.device_pub);
  const dk = crypto.createPublicKey({key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(j.device_pub, 'base64url')]), format: 'der', type: 'spki'});
  assert.ok(crypto.verify(null, Buffer.from('r36-link-v1 pair\n' + PUB + '\n' + j.device_id), dk, Buffer.from(j.proof, 'base64url')));
  assert.equal((await (await fetch(B + '/v1/hello', {headers: {'X-R36-Key': PUB}})).json()).trusted, true);
  await stateIs({up: true, trusted: true, name: 'Test PC', transport: 'cable'});
  r = await pair(); assert.equal(r.status, 200, 'a paired app pairs again silently'); assert.ok(!existsSync(path.join(RUN, 'ask.json')));
  // a third program on the same plugged-in computer later: the cable is physical, trusted without a card
  const PUB5 = newKey(); r = await pairAs(PUB5, 'Test PC'); assert.equal(r.status, 200, 'cable, same session: no card'); assert.ok(!existsSync(path.join(RUN, 'ask.json')));
  // signed calls
  const info = await (await signed('GET', '/v1/info')).json(); assert.equal(info.drive, 'console'); assert.equal(info.build, '0.3.1-b4'); assert.equal(info.os, 'R36 Games OS 0.3.1');
  assert.deepEqual(info.hardware, {board: 'r36s-clone-type2-amp', known: true, reason: null, model: 'Clone R36s Type 2 With Amplifier', tf_slots: 2, wifi: false, lights: false, amp: true, speaker: 'HP', volume: 50});
  const g = await (await signed('GET', '/v1/games')).json(); assert.deepEqual(g.games.map(x => [x.id, x.version, x.mine]), [['blackline', '1.8.17', false]]);
  assert.deepEqual(await (await signed('GET', '/v1/report')).json(), {reached_menu: true});
  // the saves, counted: names, sizes and sums only, for a paired computer only (25 Dec 2026)
  { mkdirSync(path.join(DRIVE, 'Saves/main/blackline'), {recursive: true}); writeFileSync(path.join(DRIVE, 'Saves/main/blackline/save.json'), '{"secret":1}'); const l = await (await signed('GET', '/v1/saves')).json(), s = l.saves.find(x => x.name === 'main/blackline/save.json');
    assert.equal(s.size, 12); assert.equal(s.sha256, crypto.createHash('sha256').update('{"secret":1}').digest('hex')); assert.doesNotMatch(JSON.stringify(l), /secret/); assert.equal((await fetch(B + '/v1/saves')).status, 401); assert.ok(info.can.includes('saves')); }
  const t = Date.now(); assert.equal((await signed('GET', '/v1/games', undefined, t)).status, 200); r = await signed('GET', '/v1/games', undefined, t); assert.equal(r.status, 401); assert.equal((await r.json()).error, 'replay');
  r = await signed('GET', '/v1/games', undefined, Date.now() - 300e3); assert.equal((await r.json()).error, 'stale');
  const other = crypto.generateKeyPairSync('ed25519').privateKey; r = await signed('GET', '/v1/games', undefined, Date.now(), other); assert.equal((await r.json()).error, 'bad signature');
  // a game while the console has the drive: on the drive, imported, a tile
  const html = Buffer.from('<canvas></canvas><script type="module">const g = document.querySelector("canvas").getContext("webgl2");</script>');
  // (29 Dec 2026) THE RESTART CARD STAYS AWAY WHILE THE DRIVE IS WRITTEN: the note its rule reads (the runtime's ultra_menu_dark.mjs) is there for a file that is put in place and for a film while it comes; never for one with a wrong signature
  { const wrong = crypto.createHash('sha256').update('w').digest('hex'); r = await fetch(B + '/v1/media/movies/w.mp4?whole=' + wrong + '&size=1&from=0', {method: 'PUT', body: 'w', headers: {'X-R36-Key': PUB, 'X-R36-Time': String(Date.now()), 'X-R36-Sig': 'AAAA'}}); assert.equal(r.status, 401); assert.ok(!existsSync(WMARK), 'a wrong signature writes no note'); }
  r = await signed('PUT', '/v1/games/Space%20Rocks.html', html); assert.equal(r.status, 200); assert.deepEqual(await r.json(), {state: 'installed', id: 'my-space-rocks'}); assert.ok(Date.now() - statSync(WMARK).mtimeMs < 10e3, 'the drive was being written'); { const src = f => readFileSync(f, 'utf8'), O = path.join(HERE, 'overlay/usr/local/lib/r36'); for (const f of ['link.mjs', 'import-games.mjs']) assert.match(src(path.join(O, f)), /process\.env\.ULTRA_DOWNLOAD_MARK \|\| '\/run\/r36-downloading'|E\.ULTRA_DOWNLOAD_MARK \|\| '\/run\/r36-downloading'/); if (process.env.R36_RT) assert.match(src(path.join(process.env.R36_RT, 'ultra_menu_dark.mjs')), /ULTRA_DOWNLOAD_MARK \|\| '\/run\/r36-downloading'/); } console.log('the restart card is told while the drive is written: ok');
  { const mark = () => JSON.parse(readFileSync(path.join(SITE, 'my-space-rocks', '.from-my-drive.json'), 'utf8')).test; assert.equal(mark(), undefined); r = await signed('PUT', '/v1/games/Space%20Rocks.html?test=1', html); assert.equal(r.status, 200); assert.equal(mark(), true, 'a copy to try'); r = await signed('PUT', '/v1/games/Space%20Rocks.html', html); assert.equal(r.status, 200); assert.equal(mark(), undefined, 'a game like any other'); }
  assert.ok(existsSync(path.join(DRIVE, 'Space Rocks.html'))); assert.ok(existsSync(path.join(SITE, 'my-space-rocks', 'index.html'))); assert.ok(existsSync(env.R36_GAMES_CHANGED), 'the menu is told: the new game gets its tile at once');
  assert.ok((await (await signed('GET', '/v1/games')).json()).games.some(x => x.id === 'my-space-rocks' && x.mine));
  // a body that does not match its signature is thrown away
  r = await fetch(B + '/v1/games/Bad.html', {method: 'PUT', body: html, headers: {'X-R36-Key': PUB, 'X-R36-Time': String(Date.now()), 'X-R36-Sig': 'AAAA'}}); assert.equal(r.status, 401);
  assert.deepEqual(readdirSync(path.join(DIR, 'incoming')), []); assert.equal((await signed('PUT', '/v1/games/..%2Fx.html', html)).status, 400);
  // while a computer has the drive: queued, then placed when the drive comes back
  // MEDIA (18 Dec): PUT into Movies, DELETE to .trash; bad kind, traversal, wrong type, unsigned refused
  const mov = Buffer.from('not really a movie'.repeat(100));
  r = await signed('PUT', '/v1/media/movies/My%20Film.mp4', mov); assert.equal(r.status, 200); let mj = await r.json(); assert.equal(mj.size, mov.length); assert.equal(mj.sha256, sha(mov));
  assert.deepEqual(readFileSync(path.join(DRIVE, 'Movies', 'My Film.mp4')), mov); assert.deepEqual(readdirSync(path.join(DRIVE, 'Movies')), ['My Film.mp4']);
  for (const bad of ['/v1/media/games/x.mp4', '/v1/media/movies/..%2Fx.mp4', '/v1/media/movies/x.exe', '/v1/media/movies/a/b.mp4', '/v1/media/music/.hidden.mp3']) assert.equal((await signed('PUT', bad, mov)).status, 400, bad);
  r = await fetch(B + '/v1/media/music/x.mp3', {method: 'PUT', body: mov, headers: {'X-R36-Key': PUB, 'X-R36-Time': String(Date.now()), 'X-R36-Sig': 'AAAA'}}); assert.equal(r.status, 401); assert.ok(!existsSync(path.join(DRIVE, 'Music', 'x.mp3')));
  assert.equal((await signed('DELETE', '/v1/media/movies/Nope.mp4')).status, 404);
  r = await signed('DELETE', '/v1/media/movies/My%20Film.mp4'); assert.equal(r.status, 200); mj = await r.json(); assert.equal(mj.freed, mov.length); assert.match(mj.token, /^[0-9a-f]{16}$/);
  assert.ok(!existsSync(path.join(DRIVE, 'Movies', 'My Film.mp4'))); assert.deepEqual(readFileSync(path.join(DRIVE, '.trash', mj.token, 'My Film.mp4')), mov);
  assert.equal(JSON.parse(readFileSync(path.join(DRIVE, '.trash', mj.token, '.orig.json'), 'utf8')).files[0][1], path.join(DRIVE, 'Movies', 'My Film.mp4'));
  console.log('media: PUT into Movies, DELETE to .trash, bad names and unsigned refused: pass');
  writeFileSync(GIVEN, 'on'); r = await signed('PUT', '/v1/games/Rocks%202.html', html); assert.deepEqual(await r.json(), {state: 'queued'}); assert.ok(!existsSync(path.join(DRIVE, 'Rocks 2.html')));
  unlinkSync(GIVEN); for (let i = 0; i < 80 && !existsSync(path.join(SITE, 'my-rocks-2')); i++) await sleep(100); assert.ok(existsSync(path.join(SITE, 'my-rocks-2')), 'placed when the drive came back');
  // (24 Dec 2026) ONE GAME, ONE TILE: a newer pack under another file name takes the place of the one that is there, by the drive's own file, a "(2)" file and a folder; a pack that says another id does not
  { const pack = (name, v, id) => { const f = path.join(DIR, 'pack.zip'); execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("g/index.html","<canvas></canvas>"); z.writestr("g/ultra-game.json",sys.argv[2])', f, JSON.stringify({name, version: v, ...(id ? {id} : {})})]); const b = readFileSync(f); unlinkSync(f); return b; };
    const tiles = n => readdirSync(SITE).filter(d => !/^[._]/.test(d)).map(d => { try { return [d, JSON.parse(readFileSync(path.join(SITE, d, 'ultra-game.json'), 'utf8'))]; } catch { return [d, {}]; } }).filter(x => String(x[1].name).toLowerCase() === n).map(x => x[0] + ' ' + x[1].version), send = async (n, b) => (await signed('PUT', '/v1/games/' + encodeURIComponent(n), b)).json();
    assert.deepEqual(await send('waketest (2).zip', pack('Waketest', '2.0.0')), {state: 'installed', id: 'my-waketest-2'}); assert.deepEqual(await send('waketest.zip', pack('WAKETEST', '2.0.1', 'waketest')), {state: 'installed', id: 'my-waketest-2'}, 'the same tile, so the same saves');
    assert.deepEqual(tiles('waketest'), ['my-waketest-2 2.0.1']); assert.deepEqual(readdirSync(DRIVE).filter(n => /waketest/i.test(n)), ['waketest (2).zip'], 'one file on the drive');
    const F = path.join(DRIVE, 'foldgame'); mkdirSync(F); writeFileSync(path.join(F, 'index.html'), '<canvas></canvas>'); writeFileSync(path.join(F, 'ultra-game.json'), JSON.stringify({name: 'Fold Game', version: '1.0.0'})); await send('Rocks 2.html', html); assert.deepEqual(tiles('fold game'), ['my-foldgame 1.0.0']);
    assert.deepEqual(await send('Fold Game.zip', pack('Fold Game', '1.1.0')), {state: 'installed', id: 'my-foldgame'}); assert.deepEqual(tiles('fold game'), ['my-foldgame 1.1.0']); assert.ok(!existsSync(F) && existsSync(path.join(DRIVE, 'foldgame.zip')) && readdirSync(path.join(DRIVE, '.removed')).some(n => n.endsWith('-foldgame')), 'the folder waits in .removed');
    await send('snake.zip', pack('Snaketest', '1', 'snake-a')); assert.deepEqual(await send('snake two.zip', pack('Snaketest', '1', 'snake-b')), {state: 'installed', id: 'my-snake-two'}, 'another game with the same name is another game');
    for (const id of ['my-waketest-2', 'my-foldgame', 'my-snake', 'my-snake-two']) assert.equal((await signed('DELETE', '/v1/games/' + id)).status, 200, id); console.log('one game, one tile: a newer pack under another name takes its place, its tile and its saves: pass'); }
  // the key file is the console's own, readable by root only
  assert.equal(readdirSync(DIR).includes('device.key') && (await import('node:fs')).statSync(path.join(DIR, 'device.key')).mode & 0o077, 0);
  // logs: our units' journal (journalctl stands in as echo: the arguments come back) and the menu's log file
  writeFileSync(path.join(ROOT, 'menu-log.txt'), 'menu up\n');
  let L = await (await signed('GET', '/v1/logs?unit=r36-home&n=50')).json(); assert.match(L.journal, /-u r36-home -n 50 -o short-iso --no-pager/); assert.equal(L.files[path.join(ROOT, 'menu-log.txt')], 'menu up\n');
  L = await (await signed('GET', '/v1/logs')).json(); assert.match(L.journal, /-u r36-\* -n 300/); assert.deepEqual(Object.keys(L.about), Object.keys(L.files), 'each log says which start it is');
  // (27 Dec 2026) why a new version did not stay is among them, and only when there is something to say
  const RD = path.join(ROOT, 'check-run'), WHY = path.join(BOOT, 'r36-check.txt'), TG = path.join(RD, 'r36-trial-good.txt'); assert.equal(L.files[WHY], undefined); mkdirSync(RD, {recursive: true}); writeFileSync(WHY, '9.9.9 Error: no screen\nat 2026\n'); writeFileSync(TG, 'try 1: Error: no screen\n');
  L = await (await signed('GET', '/v1/logs')).json(); assert.equal(L.files[WHY], '9.9.9 Error: no screen\nat 2026\n'); assert.equal(L.about[WHY], 'why the last new version was not kept'); assert.equal(L.files[TG], 'try 1: Error: no screen\n'); assert.equal(L.about[TG], 'the play check of this start'); unlinkSync(WHY); unlinkSync(TG);
  assert.equal((await signed('GET', '/v1/logs?unit=sshd')).status, 400, 'only our own units');
  // POST /v1/power (0.3.6): signed body, restart or off, one per gap; systemctl is a stand-in that writes what it was asked
  assert.equal((await fetch(B + '/v1/power', {method: 'POST', body: '{"action":"restart"}'})).status, 401, 'power: unsigned is refused');
  assert.equal((await signed('POST', '/v1/power', Buffer.from('{"action":"dance"}'))).status, 400, 'power: only restart or off');
  let PW = await signed('POST', '/v1/power', Buffer.from('{"action":"restart"}')); assert.equal(PW.status, 202); assert.equal((await PW.json()).action, 'restart');
  assert.equal(JSON.parse(readFileSync(path.join(RUN, 'power.json'), 'utf8')).action, 'restart', 'power: the menu can see it');
  assert.equal((await signed('POST', '/v1/power', Buffer.from('{"action":"off"}'))).status, 429, 'power: one per gap');
  for (let i = 0; i < 60 && !existsSync(SYSCTL_OUT); i++) await sleep(50);
  assert.equal(readFileSync(SYSCTL_OUT, 'utf8').trim(), 'reboot', 'power: restart runs systemctl reboot after the answer');
  console.log('power: signed restart/off only, one per gap, systemctl reboot after 202: pass');
  // POST /v1/time (0.3.7): signed body from a paired computer, exactly utc_time and timezone, handed to timeset.py
  assert.equal((await fetch(B + '/v1/time', {method: 'POST', body: '{"utc_time":1797499900}'})).status, 401, 'time: unsigned is refused');
  assert.equal((await signed('POST', '/v1/time', Buffer.from('{}'))).status, 400, 'time: nothing asked');
  const TM = await signed('POST', '/v1/time', Buffer.from('{"utc_time":"2026-12-17T09:30:00Z","timezone":"Australia/Sydney"}')); assert.equal(TM.status, 200);
  assert.equal(readFileSync(PY_OUT, 'utf8').trim(), '--timezone Australia/Sydney --utc_time 2026-12-17T09:30:00Z', 'time: both fields go to timeset.py');
  // (29 Dec 2026) a zone chosen on the console itself is not the computer's to change; one that set itself, or a mark for another zone, is
  const ZR = path.join(ROOT, 'zroot'), both = Buffer.from('{"utc_time":"2026-12-17T09:30:00Z","timezone":"Australia/Sydney"}'), said = async (by, now, body = both) => { mkdirSync(path.join(ZR, 'var/lib/r36'), {recursive: true}); mkdirSync(path.join(ZR, 'etc'), {recursive: true}); writeFileSync(path.join(ZR, 'var/lib/r36/zone-by'), by + '\n'); writeFileSync(path.join(ZR, 'etc/timezone'), now + '\n'); writeFileSync(PY_OUT, ''); const r = await signed('POST', '/v1/time', body); assert.equal(r.status, 200); return readFileSync(PY_OUT, 'utf8').trim(); };
  assert.equal(await said('hand Europe/Madrid', 'Europe/Madrid'), '--utc_time 2026-12-17T09:30:00Z', 'time: the zone a person chose stays, the clock is still set'); assert.equal(await said('hand Europe/Madrid', 'Europe/Madrid', Buffer.from('{"timezone":"Australia/Sydney"}')), '', 'time: a zone alone changes nothing then');
  for (const [by, now] of [['net Europe/Madrid', 'Europe/Madrid'], ['hand Europe/Madrid', 'Etc/UTC'], ['', 'Etc/UTC']]) assert.equal(await said(by, now), '--timezone Australia/Sydney --utc_time 2026-12-17T09:30:00Z', by + ' on ' + now);
  console.log('time: signed utc_time and timezone from a paired computer go to timeset.py, unsigned refused, a zone chosen on the console stays: pass');
  // /v1/update (0.3.7, ota-link.mjs; the full contract in test-ota-link.mjs): an unpaired computer is refused; status is a signed GET
  assert.equal((await fetch(B + '/v1/update', {method: 'POST', body: '{}'})).status, 401, 'update: unsigned is refused');
  assert.equal((await fetch(B + '/v1/update/abc', {method: 'PUT', body: 'x'})).status, 401, 'update PUT: unsigned is refused');
  const US = await signed('GET', '/v1/update/status'); assert.equal(US.status, 200); assert.ok('stage' in await US.json(), 'update status has a stage');
  console.log('update: POST and PUT refused unpaired, status signed: pass');
  // a runtime file: written in place, the old copy kept; never outside the runtime, never state/ node/ out/, never an odd file
  const RT = path.join(ROOT, 'runtime'), f1 = Buffer.from('export const a = 1;\n'), f2 = Buffer.from('export const a = 2;\n');
  // (20 Dec 2026: on a customer's card the route is not there; on a test card in developer mode it is)
  assert.equal((await signed('PUT', '/v1/runtime/games/_home/fix.mjs', f1)).status, 404, 'no runtime files from a computer on a customer\'s card'); writeFileSync(path.join(ETC, 'test-key.pub'), 'ab'.repeat(32) + '\n'); assert.equal((await signed('PUT', '/v1/runtime/games/_home/fix.mjs', f1)).status, 404, 'nor with the key alone'); writeFileSync(path.join(ETC, 'version'), 'R36 Games OS 0.3.1-TEST'); writeFileSync(env.R36_DEVMODE_FILE, '{"on": true}');
  r = await signed('PUT', '/v1/runtime/games/_home/fix.mjs', f1); let J = await r.json(); assert.equal(r.status, 200); assert.equal(J.backup, null);
  assert.equal(readFileSync(path.join(RT, 'games/_home/fix.mjs'), 'utf8'), String(f1)); assert.equal(J.sha256, sha(f1));
  r = await signed('PUT', '/v1/runtime/games/_home/fix.mjs', f2); J = await r.json(); assert.equal(readFileSync(path.join(RT, 'games/_home/fix.mjs'), 'utf8'), String(f2));
  assert.match(J.backup, /^runtime-backup\/games\/_home\/fix\.mjs\.\d+$/); assert.equal(readFileSync(path.join(DIR, J.backup), 'utf8'), String(f1));
  for (const bad of ['..%2Fescape.mjs', 'state/profiles.json', 'node/bin/x.js', 'games/.hidden.mjs', 'games/a/../../x.mjs', 'run.sh', 'out/a64/ultra_native.node'])
    assert.ok([400, 401].includes((await signed('PUT', '/v1/runtime/' + bad, f1)).status), bad);   // (400 refused by name; 401 when the client normalised the path under its signature)
  assert.ok(!existsSync(path.join(ROOT, 'escape.mjs')) && !existsSync(path.join(RT, 'x.mjs')) && !existsSync(path.join(RT, 'run.sh')), 'nothing written');
  r = await fetch(B + '/v1/runtime/games/_home/fix.mjs', {method: 'PUT', body: f1, headers: {'X-R36-Key': PUB, 'X-R36-Time': String(Date.now()), 'X-R36-Sig': 'AAAA'}});
  assert.equal(r.status, 401); assert.equal(readFileSync(path.join(RT, 'games/_home/fix.mjs'), 'utf8'), String(f2), 'a bad signature changes nothing');
  // ---- THE HOME WI-FI (17 Dec 2026): the same doors on the Wi-Fi address, found by mDNS; trust once, then silent ----
  const W = 'http://127.0.0.2:' + readFileSync(READY, 'utf8');
  const wsigned = (m, p, key = privateKey, pub = PUB, t = Date.now(), base = W) => fetch(base + p, {method: m, headers: {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + sha(Buffer.alloc(0))), key).toString('base64url')}});
  // mDNS: a one-shot query from another port is answered straight back: PTR -> the console, SRV the port, TXT id/model, A the Wi-Fi address
  const {query, parse, SERVICE} = await import(path.join(HERE, 'overlay/usr/local/lib/r36/link-mdns.mjs')), {default: dg} = await import('node:dgram');
  const md = await new Promise((ok, no) => { const k = dg.createSocket('udp4');
    const t = setTimeout(() => { k.close(); no(new Error('no mDNS answer')); }, 3000); k.on('message', m => { clearTimeout(t); k.close(); ok(parse(m)); }); k.send(query(SERVICE, 12), MPORT, '127.0.0.1'); });
  assert.ok(md.response); const ptr = md.rs.find(x => x.type === 12), srvr = md.rs.find(x => x.type === 33), txt = md.rs.find(x => x.type === 16), arec = md.rs.find(x => x.type === 1);
  assert.equal(ptr.data, 'R36S ' + h.device_id.slice(0, 4).toUpperCase() + '.' + SERVICE); assert.equal(srvr.data.port, +readFileSync(READY, 'utf8')); assert.deepEqual(txt.data, {name: 'R36S ' + h.device_id.slice(0, 4).toUpperCase(), model: 'R36S', id: h.device_id, proto: '1'}); assert.equal(arec.data, '127.0.0.2');
  // hello on Wi-Fi; a stranger on the network gets nothing but hello and the trust question
  assert.equal((await (await fetch(W + '/v1/hello', {headers: {'X-R36-Key': PUB}})).json()).device_id, h.device_id);
  const k2 = crypto.generateKeyPairSync('ed25519'), PUB2 = k2.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
  r = await wsigned('GET', '/v1/info', k2.privateKey, PUB2); assert.equal(r.status, 401); assert.equal((await r.json()).error, 'not paired');
  r = await fetch(W + '/v1/games/x.html', {method: 'PUT', body: html, headers: {'X-R36-Key': PUB2}}); assert.equal(r.status, 401);
  // the paired computer over Wi-Fi: no question, info says wifi, the header says wifi; then the cable again
  r = await wsigned('GET', '/v1/info'); assert.equal(r.status, 200); assert.equal((await r.json()).transport, 'wifi'); assert.ok(!existsSync(path.join(RUN, 'ask.json')));
  await stateIs({up: true, trusted: true, name: 'Test PC', transport: 'wifi'});
  assert.equal((await (await signed('GET', '/v1/info')).json()).transport, 'cable'); await stateIs({up: true, trusted: true, name: 'Test PC', transport: 'cable'});
  // trust over Wi-Fi: a second computer asks, A on the card, then it is listed in Settings, Computers (no key in the list)
  p = fetch(W + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB2, app_name: 'Lounge PC'})}); a = await answer(true); assert.equal(a.app_name, 'Lounge PC');
  assert.equal((await p).status, 200); assert.equal((await wsigned('GET', '/v1/games', k2.privateKey, PUB2)).status, 200);
  await stateIs({up: true, trusted: true, name: 'Lounge PC', transport: 'wifi'});
  const comps = () => { try { return JSON.parse(readFileSync(path.join(RUN, 'computers.json'), 'utf8')); } catch { return []; } };
  for (let i = 0; i < 60 && comps().length !== 5; i++) await sleep(50); assert.deepEqual(comps().map(c => c.name), ['Other PC', 'Test PC', 'Test PC', 'Test PC', 'Lounge PC']);
  // a new key from the address of a trusted Wi-Fi computer is never trusted without a card (an address is no proof)
  const PUB6 = newKey(); p = pairAs(PUB6, 'Lounge PC', W); await sleep(300); assert.ok(askNow(), 'Wi-Fi: always a card'); await answer(false); assert.equal((await p).status, 403);
  assert.ok(!readFileSync(path.join(RUN, 'computers.json'), 'utf8').includes(PUB2), 'the list never holds a key');
  // Forget: gone from the list, refused after, and the header no longer names it
  writeFileSync(path.join(RUN, 'forget.json'), JSON.stringify({id: comps()[4].id})); for (let i = 0; i < 80 && comps().length !== 4; i++) await sleep(50);
  assert.deepEqual(comps().map(c => c.name), ['Other PC', 'Test PC', 'Test PC', 'Test PC']); r = await wsigned('GET', '/v1/info', k2.privateKey, PUB2); assert.equal((await r.json()).error, 'not paired');
  await stateIs({up: true, trusted: false, name: null, transport: 'cable'});
  // after Forget the cable session ends: a new key over the cable is asked again
  p = pairAs(newKey(), 'Test PC'); await sleep(300); assert.ok(askNow(), 'forgotten: the cable asks again'); await answer(false); assert.equal((await p).status, 403);
  // (27 Dec 2026) only pressed Nos in a row make a computer wait, and only that one: the cable's gets "wait" and for how long, the Wi-Fi's is still asked (below)
  for (let i = 0; i < 2; i++) { p = pairAs(newKey(), 'Test PC'); await sleep(300); assert.ok(askNow()); await answer(false); assert.equal((await p).status, 403); }
  r = await pairAs(newKey(), 'Test PC'); assert.equal(r.status, 429); { const w = await r.json(); assert.equal(w.error, 'wait'); assert.ok(w.wait_s > 50 && w.wait_s <= 60); }
  // a stranger asking again and again: one card at a time (409), the trust question limited per address (429; the test's asks all come
  // from 127.0.0.1, so the 5 pair calls above count too: limit 7)
  const asks = []; for (let i = 0; i < 32; i++) { const k = crypto.generateKeyPairSync('ed25519').publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
    asks.push(fetch(W + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: k, app_name: 'Stranger ' + i})}).then(x => x.status)); await sleep(30); }
  await sleep(300); const many = askNow(); await answer(false); const st = await Promise.all(asks); assert.ok(st.every(x => x === 403 || x === 429), 'one card, then limited: ' + st);
  assert.ok(st.includes(429), 'limited: ' + st); assert.equal(many.count, st.filter(x => x === 403).length, 'every stranger on the card is a code on it');
  // Wi-Fi goes: the server on it closes; Wi-Fi comes back: it listens again, the paired computer is let straight in
  writeFileSync(WIFI, ''); let gone = false; for (let i = 0; i < 40 && !gone; i++) { await sleep(150); gone = await fetch(W + '/v1/hello', {signal: AbortSignal.timeout(500)}).then(() => false, () => true); } assert.ok(gone, 'closed when Wi-Fi went');
  writeFileSync(WIFI, '127.0.0.2'); let back = false; for (let i = 0; i < 40 && !back; i++) { await sleep(150); back = await fetch(W + '/v1/hello').then(x => x.ok, () => false); } assert.ok(back, 'back when Wi-Fi came back');
  assert.equal((await wsigned('GET', '/v1/info')).status, 200);
  // the console starts again (power off and on): same key, same trust, the paired computer reconnects over Wi-Fi with no question
  srv.kill(); await new Promise(r => srv.on('exit', r)); unlinkSync(READY); const restartAt = out.length; srv = start(); for (let i = 0; i < 100 && !existsSync(READY); i++) await sleep(50);
  // (17 Dec) the ready file holds the first listener's port, the cable's or the Wi-Fi's, whichever binds first: take the Wi-Fi port from its own line
  let wp = null; for (let i = 0; i < 100 && !wp; i++) { const m = [...out.matchAll(/listening on 127\.0\.0\.2:(\d+) \(wifi\)/g)].pop(); if (m && m.index > restartAt) wp = m[1]; else await sleep(50); }
  assert.ok(wp, 'Wi-Fi listening after starting again'); const W2 = 'http://127.0.0.2:' + wp; assert.equal((await (await fetch(W2 + '/v1/hello', {headers: {'X-R36-Key': PUB}})).json()).device_id, h.device_id);
  r = await wsigned('GET', '/v1/info', privateKey, PUB, Date.now(), W2); assert.equal(r.status, 200); assert.equal((await r.json()).transport, 'wifi'); assert.ok(!existsSync(path.join(RUN, 'ask.json')), 'no question after starting again');
  // (0.3.7) hello limits: a program polling past the limit gets 429, another program on the same computer still gets the console's
  // key, a paired key is never limited, and the refused calls are not counted (on the started-again server's Wi-Fi door)
  { const kp = k => k.publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
    const KP = kp(crypto.generateKeyPairSync('ed25519')), KQ = kp(crypto.generateKeyPairSync('ed25519'));
    const hl = async k => (await fetch(W2 + '/v1/hello', {headers: {'X-R36-Key': k}})).status;
    const st = []; for (let i = 0; i < 40; i++) st.push(await hl(KP));
    assert.equal(st.filter(x => x === 200).length, 30, 'thirty hellos a minute per key'); assert.equal(st[39], 429);
    const hq = await (await fetch(W2 + '/v1/hello', {headers: {'X-R36-Key': KQ}})).json(); assert.ok(hq.device_pub, 'another program on the same computer still gets the console key');
    for (let i = 0; i < 40; i++) assert.equal(await hl(PUB), 200, 'a paired key is never limited on hello'); }
  // (18 Dec) the device page's routes: sizes, Remove, rename, games arriving, connected computers, the screen (on the started-again server)
  { const s2 = (m, p, body = Buffer.alloc(0), key = privateKey, pub = PUB, t = Date.now()) => fetch(W2 + p, {method: m, body: body.length ? body : undefined,
      headers: {'X-R36-Key': pub, 'X-R36-Time': String(t), 'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\n' + m + '\n' + p + '\n' + t + '\n' + sha(body)), key).toString('base64url')}});
    const J = o => Buffer.from(JSON.stringify(o)), list = async () => (await (await s2('GET', '/v1/games')).json()).games;
    // a. bytes: the game's size on disk
    let G = await list(); const bl = G.find(x => x.id === 'blackline'); assert.equal(bl.bytes, readFileSync(path.join(SITE, 'blackline', 'ultra-game.json')).length, 'bytes is the size on disk');
    assert.ok(G.every(x => Number.isInteger(x.bytes)), 'every game has bytes');
    // b. DELETE: 401 unsigned, 404 unknown or a bad id, 409 a system game, a drive game moved out (tile and drive file), never deleted
    assert.equal((await fetch(W2 + '/v1/games/my-space-rocks', {method: 'DELETE'})).status, 401);
    let x = await s2('DELETE', '/v1/games/nope'); assert.equal(x.status, 404); assert.deepEqual(await x.json(), {error: 'no such game'});
    assert.equal((await s2('DELETE', '/v1/games/..%2Fetc')).status, 404); 
    // (24 Dec 2026) a game that came with the console goes off like any other: every file in the games drive's .removed first, its name noted
    const was = readFileSync(path.join(SITE, 'blackline', 'ultra-game.json'), 'utf8'); try { unlinkSync(env.R36_GAMES_CHANGED); } catch {} await s2('DELETE', '/v1/games/nope'); assert.ok(!existsSync(env.R36_GAMES_CHANGED), 'nothing taken off: the menu is told nothing');
    x = await s2('DELETE', '/v1/games/blackline'); assert.deepEqual([x.status, await x.json()], [200, {ok: true}]); assert.ok(!existsSync(path.join(SITE, 'blackline'))); assert.ok(existsSync(env.R36_GAMES_CHANGED), 'the menu is told to read its list again');
    { const d = readdirSync(path.join(DRIVE, '.removed')).find(n => n.endsWith('-blackline')); assert.equal(readFileSync(path.join(DRIVE, '.removed', d, 'ultra-game.json'), 'utf8'), was, 'its files are kept'); assert.ok(JSON.parse(readFileSync(path.join(SITE, '.was.json'), 'utf8')).blackline, 'its name is noted'); }
    mkdirSync(path.join(SITE, 'studio'), {recursive: true}); writeFileSync(path.join(SITE, 'studio', 'ultra-game.json'), '{"name":"R36 Studio","version":"1.0.0"}'); x = await s2('DELETE', '/v1/games/studio'); assert.deepEqual([x.status, (await x.json()).error], [409, 'part of the system']); assert.ok(existsSync(path.join(SITE, 'studio')));
    // THE LETTER BOX (24 Dec 2026), no computer connected: nothing before the menu is up; then every game with where it is from; a name in take-off goes off, its files kept; one that cannot is said
    { const BOX = path.join(DRIVE, '.r36'), con = () => { try { return JSON.parse(readFileSync(path.join(BOX, 'console.json'), 'utf8')); } catch { return null; } }, till = async (f, w) => { for (let i = 0; i < 140; i++) { if (f()) return; await sleep(100); } throw new Error('never: ' + w); };
      const save = path.join(DRIVE, 'Saves', 'main', 'heave', 'localStorage.json'); mkdirSync(path.dirname(save), {recursive: true}); writeFileSync(save, '{"best":"41"}'); assert.ok(!con(), 'nothing before the menu');
      mkdirSync(path.join(SITE, 'heave'), {recursive: true}); writeFileSync(path.join(SITE, 'heave', 'ultra-game.json'), '{"name":"HEAVE","version":"2.0.0"}'); writeFileSync(path.join(SITE, 'heave', 'index.html'), 'x'.repeat(5000));
      writeFileSync(env.R36_MENU_UP, ''); await till(() => (con() || {games: []}).games.some(g => g.id === 'heave'), 'console.json'); let c = con(); assert.deepEqual(c.can, ['take-off', 'update']); assert.match(c.os, /^R36 Games OS 0\.3\.1/); assert.equal(c.v, 1);
      assert.deepEqual(c.games.filter(g => ['heave', 'my-space-rocks'].includes(g.id)).map(g => [g.id, g.from]).sort(), [['heave', 'console'], ['my-space-rocks', 'drive']]);
      LAUNCH.running = true; LAUNCH.game = 'blackline'; mkdirSync(path.join(BOX, 'take-off'), {recursive: true}); writeFileSync(path.join(BOX, 'take-off', 'heave'), ''); writeFileSync(path.join(BOX, 'take-off', 'nope'), ''); await sleep(6000); assert.ok(existsSync(path.join(SITE, 'heave')), 'not while a game is played');
      LAUNCH.running = false; LAUNCH.game = '_home'; await till(() => !existsSync(path.join(SITE, 'heave')) && !readdirSync(path.join(BOX, 'take-off')).length, 'taken off'); await till(() => !con().games.some(g => g.id === 'heave'), 'and off the list');
      const kept = readdirSync(path.join(DRIVE, '.removed')).find(n => n.endsWith('-heave')); assert.equal(readFileSync(path.join(DRIVE, '.removed', kept, 'index.html'), 'utf8').length, 5000); assert.equal(readFileSync(save, 'utf8'), '{"best":"41"}', 'saves stay'); assert.ok(existsSync(env.R36_GAMES_CHANGED), 'the menu reads its list again'); }
    mkdirSync(path.join(SITE, 'blackline'), {recursive: true}); writeFileSync(path.join(SITE, 'blackline', 'ultra-game.json'), was);   // (put back for the lines below)
    x = await s2('DELETE', '/v1/games/my-space-rocks'); assert.equal(x.status, 200); assert.deepEqual(await x.json(), {ok: true});
    assert.ok(!existsSync(path.join(SITE, 'my-space-rocks')) && !existsSync(path.join(DRIVE, 'Space Rocks.html')), 'tile and drive file gone');
    assert.ok(!existsSync(path.join(SITE, 'my-space-rocks')) && !existsSync(path.join(SITE, '.removed')) && readdirSync(path.join(DRIVE, '.removed')).some(n => n.endsWith('Space Rocks.html')), 'its file waits in the games drive .removed; the system drive gets its room back');
    assert.ok(!(await list()).some(g => g.id === 'my-space-rocks'), 'gone from the list');
    // c. rename: trimmed, 1..40, then hello, info and the name file say it
    assert.equal((await s2('POST', '/v1/name', J({name: '   '}))).status, 400); assert.equal((await s2('POST', '/v1/name', J({name: 'x'.repeat(41)}))).status, 400);
    assert.equal((await fetch(W2 + '/v1/name', {method: 'POST', body: '{"name":"Hack"}'})).status, 401);
    x = await s2('POST', '/v1/name', J({name: '  Lounge Ultra '})); assert.deepEqual(await x.json(), {ok: true, name: 'Lounge Ultra'});
    assert.equal((await (await s2('GET', '/v1/info')).json()).name, 'Lounge Ultra'); assert.equal((await (await fetch(W2 + '/v1/hello')).json()).name, 'Lounge Ultra');
    unlinkSync(path.join(ROOT, 'none'));
    // d. games arriving: the menu's file, with a time
    assert.equal((await s2('POST', '/v1/incoming', J({total: -1, done: 0}))).status, 400);
    x = await s2('POST', '/v1/incoming', J({total: 3, done: 1})); assert.deepEqual(await x.json(), {ok: true});
    const inc = JSON.parse(readFileSync(env.R36_INCOMING_FILE, 'utf8')); assert.equal(inc.total, 3); assert.equal(inc.done, 1); assert.ok(Math.abs(inc.at - Date.now()) < 5000);
    // g. the screen: 401 unpaired, the newest picture as jpeg, at most 2 a second
    mkdirSync(path.join(RUN, 'dev', 'screen'), {recursive: true}); const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]); writeFileSync(path.join(RUN, 'dev', 'screen', 'live.jpg'), jpg);
    assert.equal((await fetch(W2 + '/v1/screen')).status, 401);
    x = await s2('GET', '/v1/screen'); assert.equal(x.status, 200); assert.equal(x.headers.get('content-type'), 'image/jpeg'); assert.deepEqual(Buffer.from(await x.arrayBuffer()), jpg);
    assert.equal((await s2('GET', '/v1/screen', undefined, privateKey, PUB, Date.now() + 1)).status, 200); assert.equal((await s2('GET', '/v1/screen', undefined, privateKey, PUB, Date.now() + 2)).status, 429, 'two a second');
    // (20 Dec) the last game's picture is never given as what the screen shows now
    await sleep(1100); { const old = new Date(Date.now() - 60e3), {utimesSync} = await import('node:fs'); utimesSync(path.join(RUN, 'dev', 'screen', 'live.jpg'), old, old); }
    x = await s2('GET', '/v1/screen'); assert.equal(x.status, 404, 'an old picture is not given'); assert.equal((await x.json()).error, 'no picture');
    // h. (18 Dec) the screen with no devkit run: the ask writes want.json, the runtime's watch picture is served
    await sleep(1100); unlinkSync(path.join(RUN, 'dev', 'screen', 'live.jpg')); const jpg2 = Buffer.from([0xff, 0xd8, 9, 9, 0xff, 0xd9]);
    setTimeout(() => writeFileSync(path.join(RUN, 'screen', 'live.jpg'), jpg2), 300);
    x = await s2('GET', '/v1/screen'); assert.equal(x.status, 200); assert.deepEqual(Buffer.from(await x.arrayBuffer()), jpg2, 'the watch picture, waited for');
    assert.ok(Math.abs(JSON.parse(readFileSync(path.join(RUN, 'screen', 'want.json'), 'utf8')).at - Date.now()) < 5000, 'the ask is written for the runtime');
    // i. games: last played, play time, update; the no-Wi-Fi Store list
    const GG = await (await s2('GET', '/v1/games')).json(), bl9 = GG.games.find(g => g.id === 'blackline');
    assert.equal(bl9.last_played, '2026-12-17T09:30:00.000Z'); assert.equal(bl9.play_secs, 4321); assert.equal(bl9.update, true);
    assert.ok(GG.games.filter(g => g.id !== 'blackline').every(g => g.last_played === null && g.play_secs === 0 && g.update === false)); assert.deepEqual(GG.waiting, [{id: 'dustline', name: 'DUSTLINE', at: 1}]);
    // j. info: battery and Wi-Fi signal (49 of 70 = 70)
    const I = await (await s2('GET', '/v1/info')).json(); assert.deepEqual(I.battery, {percent: 76, charging: true, charger_in: true}); assert.equal(I.wifi.signal, 70); assert.equal(I.wifi.up, true);
    // k. play: 404 unknown, 200 starts through the launcher, 429 inside 3 s, 409 while a game plays
    assert.equal((await fetch(W2 + '/v1/play', {method: 'POST', body: '{"id":"blackline"}'})).status, 401);
    assert.equal((await s2('POST', '/v1/play', J({id: 'nope'}))).status, 404);
    x = await s2('POST', '/v1/play', J({id: 'blackline'})); assert.deepEqual(await x.json(), {ok: true, id: 'blackline'}); assert.deepEqual(LAUNCH.started, ['blackline']);
    assert.equal((await s2('POST', '/v1/play', J({id: 'blackline'}))).status, 429);
    await sleep(3100); LAUNCH.no = true; x = await s2('POST', '/v1/play', J({id: 'blackline'})); assert.equal(x.status, 403); assert.equal((await x.json()).error, 'not_started'); LAUNCH.no = false;   // (20 Dec: it said ok before)
    await sleep(3100); Object.assign(LAUNCH, {running: true, game: 'blackline'}); x = await s2('POST', '/v1/play', J({id: 'blackline'})); assert.equal(x.status, 409); x = await x.json(); assert.equal(x.error, 'busy'); assert.equal(x.playing, 'blackline');
    // (20 Dec) which game is on, the room, and what the console can do; a game sent meanwhile waits and goes on afterwards
    x = await (await s2('GET', '/v1/info')).json(); assert.equal(x.playing, 'blackline'); assert.ok(x.can.includes('resume') && x.can.includes('playing')); assert.ok(x.space.games.total >= x.space.games.free && x.space.games.free > 0 && x.space.drive.total > 0);
    const late = Buffer.from('<!doctype html><title>late</title><canvas></canvas>'); x = await (await s2('PUT', '/v1/games/while-playing.html', late)).json(); assert.deepEqual([x.state, x.playing], ['queued', 'blackline']);
    await sleep(6000); assert.ok(!existsSync(path.join(SITE, 'my-while-playing')), 'never put on under a running game');
    Object.assign(LAUNCH, {running: true, game: '_home', now: '_home', left: {game: 'blackline', code: 0}}); x = await (await s2('GET', '/v1/info')).json(); assert.equal(x.playing, null, 'the menu is back: nothing is being played');
    for (let i = 0; i < 30 && !existsSync(path.join(SITE, 'my-while-playing')); i++) await sleep(500); assert.ok(existsSync(path.join(SITE, 'my-while-playing', 'index.html')), 'and it goes on once the menu is back');
    for (const a of ['store', 'ultra-settings']) { Object.assign(LAUNCH, {game: a, now: a}); assert.equal((await (await s2('GET', '/v1/info')).json()).playing, null); } Object.assign(LAUNCH, {game: '_home', now: '_home'});
    // l. media: shots and clips listed (other files not), one fetched by name, bad and unknown names 404
    const Mi = (await (await s2('GET', '/v1/media')).json()).items; assert.deepEqual(Mi.map(m => [m.name, m.kind, m.bytes]).sort(), [['blackline-1.png', 'shot', 4], ['drift.mp4', 'clip', 9]]); assert.ok(Mi.every(m => !m.dir && m.at));
    x = await s2('GET', '/v1/media/drift.mp4'); assert.equal(x.status, 200); assert.equal(x.headers.get('content-type'), 'video/mp4'); assert.equal(Buffer.from(await x.arrayBuffer()).toString(), 'mp4 bytes');
    assert.equal((await s2('GET', '/v1/media/notes.txt')).status, 404); assert.equal((await s2('GET', '/v1/media/..%2F..%2Fetc%2Fpasswd')).status, 404); assert.equal((await fetch(W2 + '/v1/media')).status, 401);
    // (29 Dec 2026) every road that takes a name, with names that lead out of its folder: refused, and no file came, went or changed. The roads are read out of link.mjs itself, so a new one is in this test the day it is written
    { const tree = d => readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? [e.name + '/', ...tree(path.join(d, e.name)).map(x => e.name + '/' + x)] : [e.name + ' ' + sha(readFileSync(path.join(d, e.name)))]).sort(), look = () => [DRIVE, SITE, ETC, BOOT, DIR, STATE].map(tree), txt = readFileSync(path.join(HERE, 'overlay/usr/local/lib/r36/link.mjs'), 'utf8');
      const roads = [...new Set([...txt.matchAll(/P\.startsWith\('(\/v1\/[a-z/]+\/)'\)/g)].map(m => m[1]))].filter(r => r !== '/v1/ai/' && r !== '/v1/carry/'), out_ = ['..%2F..%2Fetc%2Fversion', '%2e%2e%2fetc', '..', '%2Fetc%2Fversion', '..%5C..%5Cetc', 'movies%2F..%2F..%2Fx.mp4', 'movies/..%2F..%2Fx.mp4', 'photos/%2e%2e', '__proto__/x', 'a%00b.zip', '.hidden.zip', '%E0%A4%A']; assert.ok(roads.length >= 7, roads.join()); const was = look();
      for (const r of roads) for (const n of out_) for (const m of ['GET', 'PUT', 'DELETE']) { const y = await s2(m, r + n, m === 'PUT' ? Buffer.from('<p>out') : undefined); await y.arrayBuffer(); assert.ok(y.status >= 400, [m, r + n, y.status].join(' ')); }
      const now = look(); assert.deepEqual(now, was); console.log('names that lead out of a folder:', roads.length, 'roads,', out_.length, 'names, three ways each: all refused, nothing changed'); }
    console.log('device page 18 Dec: screen without devkit (want.json, watch picture), games last_played/play_secs/update/waiting, info battery/wifi signal, play 401/404/200/429/409, media list/file/404: pass');
    // m. (18 Dec) Share over the cable play link: the signed package and its listed files, on the 10.77 link only, no signature needed
    // (18 Dec) a store game with its signed manifest kept beside it, for Share over the cable play link
    mkdirSync(path.join(SITE, 'sharegame', 'art'), {recursive: true}); writeFileSync(path.join(SITE, 'sharegame', 'ultra-game.json'), JSON.stringify({name: 'SHARE GAME'})); writeFileSync(path.join(SITE, 'sharegame', 'art', 'a.txt'), 'abc');
    const SHMAN = JSON.stringify({id: 'sharegame', version: '1.0.0', files: {'art/a.txt': {size: 3}, 'ultra-game.json': {size: 24}}}); writeFileSync(path.join(SITE, 'sharegame', '.ultra-store.sig.json'), JSON.stringify({manifest: SHMAN, sig: {alg: 'ed25519', key: 'k', sig: 's'}}));
    const C3 = 'http://127.0.0.3:' + wp; x = await fetch(C3 + '/v1/share/sharegame'); assert.equal(x.status, 200); assert.deepEqual(await x.json(), {manifest: SHMAN, sig: {alg: 'ed25519', key: 'k', sig: 's'}});
    x = await fetch(C3 + '/v1/share/sharegame/file/art/a.txt'); assert.equal(await x.text(), 'abc');
    assert.equal((await fetch(C3 + '/v1/share/sharegame/file/secret.txt')).status, 404, 'only files the manifest lists'); assert.equal((await fetch(C3 + '/v1/share/sharegame/file/..%2F..%2Fetc%2Fpasswd')).status, 404);
    assert.equal((await fetch(C3 + '/v1/share/blackline')).status, 404, 'not a store game'); assert.equal((await fetch(W2 + '/v1/share/sharegame')).status, 404, 'never over Wi-Fi');
    console.log('cable play link: listened on, share package and listed files only, 404 elsewhere, Wi-Fi refused: pass');
    // f. connected computers: listed from the trust store, one removed by another, then a computer removes itself
    let C = (await (await s2('GET', '/v1/computers')).json()).computers; assert.ok(C.length >= 2 && C.every(c => c.pub && c.name && c.paired_at > 0)); assert.ok(C.some(c => c.pub === PUB5));
    assert.equal((await s2('DELETE', '/v1/computers/nobody')).status, 404);
    x = await s2('DELETE', '/v1/computers/' + PUB5); assert.deepEqual(await x.json(), {ok: true}); C = (await (await s2('GET', '/v1/computers')).json()).computers; assert.ok(!C.some(c => c.pub === PUB5));
    x = await s2('DELETE', '/v1/computers/' + PUB); assert.equal(x.status, 200); assert.equal((await s2('GET', '/v1/games')).status, 401, 'removed itself: no longer paired');
    { let no = 0; for (let i = 0; i < 300; i++) { const y = await fetch(W2 + '/v1/hello', {headers: {'X-R36-Key': 'made-up-' + i}}); await y.arrayBuffer(); if (y.status === 429) no++; } assert.ok(no >= 55, 'a new key each time does not get round the limit: ' + no + ' of 300 refused'); }
    console.log('device page: bytes, DELETE game (404/409/moved out), rename (hello/info), incoming file, computers list/remove/self, screen jpeg 401/200/429: pass'); }
  console.log('link: hello limits per key (a second program on one computer is not starved, a paired key never limited); hello, state.json up/trusted/name, pair yes/no/busy/again, signed info/games/report, replay/stale/bad signature, install now and queued, logs, runtime file push, Wi-Fi (mDNS, stranger refused, trust over Wi-Fi, Computers list and Forget, limits, Wi-Fi gone and back, start again): all pass');
} catch (e) { console.error(out); throw e; } finally { srv.kill(); }
// THE GADGET STAYS PUT (0.3.5, 17 Dec, problem book: the Windows drop loop). No hardware: read usb-drive.sh itself.
{ const sh = readFileSync(path.join(HERE, 'overlay/usr/local/lib/r36/usb-drive.sh'), 'utf8'), lines = sh.split('\n');
  const body = name => { const i = lines.findIndex(l => l.startsWith(name + '() {')); assert.ok(i >= 0, name); let s = ''; for (let j = i; j < lines.length; j++) { s += lines[j] + '\n'; if (/; }\s*$/.test(lines[j])) break; } return s; };
  // UDC is written in two places only: the one unbind before the gadget is (re)built at start, and the bind when it is empty
  // (23 Dec 2026) and one pair more, in rewake alone: a port that felt a computer's 5 V and never attached in 3 s lets go and binds again, at most three times for one plug-in. c33b909 told the image gate, not this test
  const wake = sh.slice(sh.indexOf('\nrewake() {'), sh.indexOf('return 0; }', sh.indexOf('\nrewake() {'))), all = lines.map((l, i) => [l, i]).filter(([l]) => /> *UDC\b/.test(l) && !/^\s*#/.test(l)), pair = all.filter(([l]) => wake.includes(l));
  assert.equal(pair.length, 1, 'rewake writes UDC on one line'); assert.equal(pair[0][0].match(/> *UDC\b/g).length, 2, 'let go, then bind, no more');
  assert.ok(wake.indexOf('[ "$VB" = 1 ] ||') < wake.indexOf('> UDC') && wake.indexOf('[ "$state" = "not attached" ]') < wake.indexOf('> UDC') && /-ge 3 \] && \[ \$\{WAKES:-0\} -lt 3 \] \|\| return 1/.test(wake), 'only with 5 V there, not attached, after 3 s, three times at most');
  const udc = all.filter(x => !pair.includes(x));
  assert.equal(udc.length, 2, 'UDC written only at start (unbind before building) and the bind when empty: ' + udc.map(x => x[1] + 1));
  assert.ok(udc[0][1] < lines.findIndex(l => /^while :; do/.test(l)), 'the unbind is before the loop');
  assert.match(udc[1][0], /rd UDC; .*-z "\$RD"/, 'the loop binds only an unbound gadget');
  for (const f of ['give', 'take', 'link30', 'wifi']) { const b = body(f); assert.ok(!/UDC|configs\/|os_desc|idProduct|bDevice/.test(b), f + ' never rebinds or reconfigures the gadget'); }
  assert.match(body('link30'), /-ge \$GAP/, 'link30 removes the address only after GAP seconds without carrier');
  assert.match(body('link30'), /suspended/, 'a suspended link keeps its address');
  assert.match(sh, /elif \[ -e \$F \] && \{ \[ \$\{OFF:-0\} -ge \$GAP \]/, 'take only after the port is off for GAP seconds (a bus reset is not an unplug)');
  assert.match(sh, /\[ "\$\{GAVE:-0\}" = 0 \]/, 'the drive is offered at most once per plug-in');
  assert.match(sh, /\[ \$\{OFF:-0\} -ge \$GAP \] && \{ GAVE=0; ASK=0; \}/, 'a new plug-in starts only after a real unplug');
  // (18 Dec) the Ultra as the R36S's internet: the host side masquerades, the other routes through its peer and says so; the kernel keeps NCM and NAT
  const inet = body('inet'); assert.match(sh, /addr \$I 10\.77\.0\.1; echo host > \$C; inet 10\.77\.0\.1 10\.77\.0\.2 \$I/); assert.match(sh, /\[ -e \$C \] && inet 10\.77\.0\.2 10\.77\.0\.1 \$I/);
  assert.match(sh, /masquerade/); assert.match(sh, /ip route replace default via \$peer dev \$dev/); assert.match(sh, /r36-internet-via/); assert.ok(!/UDC|configs\//.test(inet), 'inet never touches the gadget');
  const kb = readFileSync(path.join(HERE, 'build-kernel-arm.sh'), 'utf8'); for (const o of ['USB_NET_CDC_NCM', 'NFT_MASQ', 'NF_TABLES']) assert.match(kb, new RegExp('FEAT=.*' + o), o + ' is a checked kernel option');
  assert.match(readFileSync(path.join(HERE, 'mkcard.sh'), 'utf8'), /nftables/);
  console.log('gadget: UDC only at start, give/take/link30 never rebind, take and address removal wait GAP s, one give per plug-in: all pass'); }
