// Checked-against: ultra_trust.mjs and the OS link.mjs files (ask.json, answer.json, state.json), ultra-run.mjs (--trust, --keys, --shot),
// ultra_system.mjs statusBar (the computer on the cable or Wi-Fi), ultra_settings.mjs (computersList, forgetComputer). 17 Dec 2026.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {mountTrust} from './ultra_trust.mjs';
const ctx = new Proxy({}, {get: (o, k) => k in o ? o[k] : () => ({addColorStop() {}})});
const fakeHost = () => { const kids = [], logs = []; return {logs, kids, keyFilters: [], screen: {w: 640, h: 480}, log: (...a) => logs.push(a.join(' ')), onFinish: [],
  document: {createElement: () => ({setAttribute() {}, getContext: () => ctx, hidden: true}), body: {appendChild: c => kids.push(c)}}}; };
const setup = () => { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')); const host = fakeHost(); const tr = mountTrust(host, {run, every: 1e6}); return {run, host, tr}; };
const ask = (run, id, until = Date.now() + 60e3) => writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id, app_name: 'Sam\'s PC', code: 'ABC123', until}));
const ans = run => JSON.parse(readFileSync(path.join(run, 'answer.json'), 'utf8'));
test('nothing asked: no card, keys pass through', () => { const {tr, host} = setup(); tr.tick(); assert.equal(tr.isOpen(), false); assert.equal(host.keyFilters.length, 0); tr.stop(); });
test('A on Yes trusts the computer', () => { const {run, tr, host} = setup(); ask(run, 'q1'); tr.tick(); assert.equal(tr.isOpen(), true); assert.equal(host.kids[0].hidden, false);
  assert.equal(host.keyFilters.length, 1, 'the card takes the keys'); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'q1', yes: true}); assert.equal(tr.isOpen(), false); assert.equal(host.keyFilters.length, 0); tr.stop(); });
test('B, or A on No, does not', () => { let {run, tr} = setup(); ask(run, 'q2'); tr.tick(); tr.press('Escape'); assert.deepEqual(ans(run), {id: 'q2', yes: false}); tr.stop();
  ({run, tr} = setup()); ask(run, 'q3'); tr.tick(); tr.press('ArrowRight'); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'q3', yes: false}); tr.stop(); });
test('while a child plays: A does not trust a computer, and says who to ask; a grown-up can', () => { for (const [may, want] of [[false, false], [true, true]]) { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(); const tr = mountTrust(host, {run, every: 1e6, may: () => may}); ask(run, 'k'); tr.tick(); tr.press('Enter'); assert.deepEqual(ans(run), want ? {id: 'k', yes: true} : {id: 'k', yes: false, why: 'ask_grown_up'}); assert.equal(!!tr.note(), !may); assert.equal(host.kids[0].hidden, may); assert.equal(host.keyFilters.length, 0); assert.equal(tr.isOpen(), false); tr.stop(); } });
test('the same question is never shown twice, a new one is', () => { const {run, tr} = setup(); ask(run, 'q4'); tr.tick(); tr.press('Enter'); unlinkSync(path.join(run, 'answer.json'));
  tr.tick(); assert.equal(tr.isOpen(), false); assert.ok(!existsSync(path.join(run, 'answer.json'))); ask(run, 'q5'); tr.tick(); assert.equal(tr.isOpen(), true); tr.stop(); });
test('a question past its time, or taken away, closes the card without an answer', () => { const {run, tr} = setup(); ask(run, 'q6', Date.now() - 1); tr.tick(); assert.equal(tr.isOpen(), false);
  ask(run, 'q7'); tr.tick(); assert.equal(tr.isOpen(), true); unlinkSync(path.join(run, 'ask.json')); tr.tick(); assert.equal(tr.isOpen(), false); assert.ok(!existsSync(path.join(run, 'answer.json'))); tr.stop(); });

// ONE CARD PER COMPUTER (0.3.6): a second app on the same computer joins the card that is up (link.mjs grows count and codes on the
// same id); the card stays one card, takes one press, and that one answer covers the group (the link trusts or refuses every key)
test('two apps of one computer: one card, one press', () => { const {run, host, tr} = setup(); ask(run, 'g1'); tr.tick(); assert.equal(tr.isOpen(), true);
  writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id: 'g1', app_name: 'Sam\'s PC', code: 'ABC123', codes: ['ABC123', 'DEF456'], count: 2, until: Date.now() + 60e3})); tr.tick();
  assert.ok(host.logs.some(l => /one card, 2 apps of "Sam's PC"/.test(l))); assert.equal(host.keyFilters.length, 1, 'still one card');
  tr.press('Enter'); assert.deepEqual(ans(run), {id: 'g1', yes: true}); assert.equal(tr.isOpen(), false); tr.tick(); assert.equal(tr.isOpen(), false, 'no second card'); tr.stop(); });
test('B on a group card refuses the group (one answer for the id)', () => { const {run, tr} = setup();
  writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id: 'g2', app_name: 'PC', code: 'A', codes: ['A', 'B'], count: 2, until: Date.now() + 60e3})); tr.tick(); tr.press('Escape'); assert.deepEqual(ans(run), {id: 'g2', yes: false}); tr.stop(); });

// ---- the real card in a real home menu run, off screen (ultra-run _home --offscreen --trust): the ask written exactly as the OS's
// link.mjs writes it, the card drawn over the menu in the picture, A trusts and B does not. Then the header's computer icon from
// state.json: absent no icon, up an outline, trusted filled (the pixels left of the Wi-Fi bars differ each time).
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const HERE = import.meta.dirname, NC = createRequire(path.join(HERE, 'ultra-run.mjs'))('@napi-rs/canvas');
const menu = (name, {ask, key, link, at = 6, run: given, size = '640x480'}) => { const st = mkdtempSync(path.join(os.tmpdir(), 'trust-menu-')), run = given || path.join(st, 'run'), shot = path.join(st, name + '.png');
  spawnSync('mkdir', ['-p', run]);
  if (ask) writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id: ask, app_name: 'Sam\'s PC', code: '5923AA', until: Date.now() + 60e3}));   // (link.mjs ask(): {id, app_name, code, until})
  const lf = given ? path.join(given, 'state.json') : path.join(st, 'link-state.json'); if (link) writeFileSync(lf, JSON.stringify({...link, at: Date.now()}));
  const r = spawnSync(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--trust', '--size=' + size, '--hz=60', '--nosound',
    '--seconds=' + (at + 4), '--query=welcome=0&fake=1', '--keys=' + (key ? 'wait:' + (at + 1) + ' ' + key + ':.1' : 'wait:1'), '--shot=' + shot + '@' + at, '--evalat=' + (at + 1) + ':const c = ultraSystem.statusBoxes().clock; return {end: c ? (c.x + c.w) * innerWidth / 720 : null}'],
    {cwd: HERE, encoding: 'utf8', timeout: 90e3, env: {...process.env, R36_LINK_RUN: run, ULTRA_LINK_STATE: lf, ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_SHOTS: path.join(st, 'shots'),
      ULTRA_WIFI_FAKE: '1', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  const a = (() => { try { return JSON.parse(readFileSync(path.join(run, 'answer.json'), 'utf8')); } catch { return null; } })();
  const end = +(/evalat \{"end":([\d.]+)/.exec(r.stdout + r.stderr) || [])[1];   /* (where the clock ends, in pixels: its beginning moves with the minute) */
  return {log: (r.stdout || '') + (r.stderr || ''), end, answer: a, shot}; };
const px = async (f, x, y) => { const im = await NC.loadImage(readFileSync(f)), c = NC.createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); };
const region = async (f, x0, y0, w, h) => { const im = await NC.loadImage(readFileSync(f)), c = NC.createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return Buffer.from(g.getImageData(x0, y0, w, h).data); };
const near = (p, q, d = 10) => p.every((v, i) => Math.abs(v - q[i]) <= d);
test('the home menu shows the card for the link\'s question, A trusts', {timeout: 120e3}, async () => { const m = menu('yes', {ask: 'e2e-yes', key: 'ENTER'});
  assert.match(m.log, /trust: watching .*ask\.json/); assert.match(m.log, /trust: asked by "Sam's PC"/);
  assert.ok(near(await px(m.shot, 130, 160), [16, 18, 24]), 'the card is in the picture over the menu: ' + await px(m.shot, 130, 160));
  assert.deepEqual(m.answer, {id: 'e2e-yes', yes: true}); assert.match(m.log, /trust: this computer trusted/); });
test('B on the card refuses', {timeout: 120e3}, async () => { const m = menu('no', {ask: 'e2e-no', key: 'ESC'}); assert.deepEqual(m.answer, {id: 'e2e-no', yes: false}); assert.match(m.log, /not trusted/); });
test('the status bar: no computer icon without a link, an outline while up, filled once trusted', {timeout: 200e3}, async () => {
  const none = menu('none', {}), up = menu('up', {link: {up: true, trusted: false, name: null}}), tr = menu('tr', {link: {up: true, trusted: true, name: 'Sam\'s PC'}}), down = menu('down', {link: {up: false, trusted: false, name: null}});
  // the status bar is at the foot of the places, right aligned (23 Dec: it was across the top): an icon pushes the clock left; the icon is drawn in the bar's text colour, filled once trusted
  const SIDE = 200, TOP = 16, R = f => region(f, 420, TOP, SIDE, 28), lit = (p, i) => p[i] > 200 && p[i + 1] > 200 && p[i + 2] > 200;
  const count = b => { let n = 0; for (let k = 0; k < b.length; k += 4) if (lit(b, k)) n++; return n; };
  const [a, b, c, d] = await Promise.all([R(none.shot), R(up.shot), R(tr.shot), R(down.shot)]);
  assert.equal(down.end, none.end, 'up false: no icon, the clock where it is without a link');
  assert.ok(up.end < none.end - 15, 'up: an icon, the clock moved left (' + up.end + ' vs ' + none.end + ')'); assert.equal(tr.end, up.end, 'trusted: the same place');
  assert.ok(count(c) > count(b) + 40, 'trusted: the icon filled (' + count(c) + ' vs ' + count(b) + ')'); });
// ---- over the home Wi-Fi (17 Dec): the header shows the computer with a wave beside it, further left than on the cable ----
test('the status bar: a computer on Wi-Fi has a wave beside it', {timeout: 120e3}, async () => {
  const cab = menu('cab', {link: {up: true, trusted: true, name: 'Sam\'s PC', transport: 'cable'}}), wif = menu('wif', {link: {up: true, trusted: true, name: 'Sam\'s PC', transport: 'wifi'}});
  const SIDE = 200, TOP = 16, lit = (p, i) => p[i] > 200 && p[i + 1] > 200 && p[i + 2] > 200, R = f => region(f, 420, TOP, SIDE, 28);
  const left = b => { for (let x = 0; x < SIDE; x++) for (let y = 0; y < 28; y++) if (lit(b, (y * SIDE + x) * 4)) return x; return SIDE; }, b = await R(wif.shot); assert.ok(wif.end < cab.end - 8, 'wifi: the wave pushes the clock left (' + wif.end + ' vs ' + cab.end + ')'); assert.ok(left(b) > 3, 'and everything still fits beside the places: ' + left(b)); });

// ---- THE WHOLE LINK, headless: the OS's real link.mjs (R36_LINK_MJS, or the OS repo beside this one) and the real home menu. A computer
// asks over Wi-Fi, the menu draws the card, A trusts it, the computer gets its answer and its signed calls; Settings, Computers lists it
// (computersList) and Forget (forgetComputer) takes the trust away again, so its next call is refused. ----
const LINK = process.env.R36_LINK_MJS || [new URL('../build/r36s-image/overlay/usr/local/lib/r36/link.mjs', import.meta.url).pathname].find(existsSync);
for (const [model, size] of [['R36S', '640x480'], ['R36 Ultra', '720x720']])
test('the real link and the real menu (' + model + '): trust over Wi-Fi with A, listed, forgotten', {timeout: 150e3, skip: !LINK && 'no link.mjs (set R36_LINK_MJS)'}, async () => {
  const {spawn} = await import('node:child_process'), crypto = await import('node:crypto'), {computersList, forgetComputer} = await import('./ultra_settings.mjs');
  const st = mkdtempSync(path.join(os.tmpdir(), 'link-menu-')), D = n => { const p = path.join(st, n); spawnSync('mkdir', ['-p', p]); return p; }, run = D('run'), ready = path.join(st, 'ready');
  writeFileSync(path.join(st, 'wifi'), '127.0.0.2'); writeFileSync(path.join(D('etc'), 'device.json'), JSON.stringify({name: model}));
  const srv = spawn(process.execPath, [LINK], {stdio: ['ignore', 'pipe', 'inherit'], env: {...process.env, R36_LINK_ADDR: '127.0.0.1', R36_LINK_UP: '0', R36_LINK_PORT: '0', R36_LINK_DIR: D('state'), R36_LINK_RUN: run,
    R36_LINK_WIFI_FILE: path.join(st, 'wifi'), R36_LINK_READY: ready, R36_MDNS_PORT: String(20000 + Math.floor(Math.random() * 20000)), R36_ETC: path.join(st, 'etc'), R36_DRIVE: D('drive'), R36_SITE: D('site'), R36_NAME_FILE: '/nonexistent'}});
  let out = ''; srv.stdout.on('data', d => out += d); const sleep = ms => new Promise(r => setTimeout(r, ms));
  try { for (let i = 0; i < 200 && !existsSync(ready); i++) await sleep(50); const W = 'http://127.0.0.2:' + readFileSync(ready, 'utf8');
    const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519'), PUB = publicKey.export({format: 'der', type: 'spki'}).subarray(12).toString('base64url');
    const sha = b => crypto.createHash('sha256').update(b).digest('hex'), info = () => { const t = Date.now(); return fetch(W + '/v1/info', {headers: {'X-R36-Key': PUB, 'X-R36-Time': String(t),
      'X-R36-Sig': crypto.sign(null, Buffer.from('r36-link-v1\nGET\n/v1/info\n' + t + '\n' + sha(Buffer.alloc(0))), privateKey).toString('base64url')}}); };
    assert.equal((await info()).status, 401, 'a stranger on the Wi-Fi gets nothing');
    const asked = fetch(W + '/v1/pair', {method: 'POST', body: JSON.stringify({app_pub: PUB, app_name: 'Lounge PC'})});
    for (let i = 0; i < 100 && !existsSync(path.join(run, 'ask.json')); i++) await sleep(50); assert.ok(existsSync(path.join(run, 'ask.json')), 'link.mjs asked the console');
    const m = menu('real', {key: 'ENTER', run, size}); assert.match(m.log, /trust: asked by "Lounge PC"/);
    const r = await asked; assert.equal(r.status, 200, 'A on the card: trusted'); assert.equal((await r.json()).model, model);
    const i1 = await info(); assert.equal(i1.status, 200); assert.equal((await i1.json()).transport, 'wifi');
    let L = []; for (let i = 0; i < 60 && !(L = computersList(run)).length; i++) await sleep(50); assert.deepEqual(L.map(c => c.name), ['Lounge PC']);
    forgetComputer(L[0].id, run); for (let i = 0; i < 80 && computersList(run).length; i++) await sleep(50); assert.deepEqual(computersList(run), []);
    assert.equal((await info()).status, 401, 'forgotten: refused');
  } catch (e) { console.error(out); throw e; } finally { srv.kill(); } });

// (18 Dec, as asked) the card asks "Sync with this computer?", A syncs
{ const {t} = await import('./lang/index.mjs'); (await import('node:assert/strict')).default.equal(t('trust.ask'), 'Sync with this computer?'); (await import('node:assert/strict')).default.equal(t('trust.yes'), 'Sync'); }
