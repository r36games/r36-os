// Checked-against: ultra_trust.mjs and the OS link.mjs files (ask.json, answer.json, state.json), ultra-run.mjs (--trust, --keys, --shot),
// ultra_system.mjs statusBar (the computer on the cable or Wi-Fi), ultra_settings.mjs (computersList, forgetComputer). 17 Dec 2026.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os';
import {mountTrust} from './ultra_trust.mjs';
const ctx = new Proxy({measureText: s => ({width: String(s).length * 9})}, {get: (o, k) => k in o ? o[k] : () => ({addColorStop() {}})});
const fakeHost = () => { const kids = [], logs = [], lines = []; return {logs, kids, lines, settings: {toast: l => lines.push(l)}, G: {}, keyFilters: [], screen: {w: 640, h: 480}, log: (...a) => logs.push(a.join(' ')), onFinish: [],
  document: {createElement: () => ({setAttribute() {}, getAttribute: () => '', hasAttribute: () => false, remove() {}, style: {}, getContext: () => ctx, hidden: true}), body: {appendChild: c => kids.push(c)}, documentElement: {}, fonts: null}}; };
const seen = host => host.kids.some(k => !k.hidden);   // (the card is in the picture)
const setup = () => { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')); const host = fakeHost(); const tr = mountTrust(host, {run, every: 1e6, quiet: 0}); return {run, host, tr}; };
test('it comes up by itself: a press in its first second is no answer, A after it is Yes', async () => { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(), tr = mountTrust(host, {run, every: 1e6}); ask(run, 'q0'); tr.tick(); tr.press('Enter'); await new Promise(r => setTimeout(r, 700)); assert.equal(tr.isOpen(), true); await new Promise(r => setTimeout(r, 400)); tr.press('Enter'); assert.equal(tr.isOpen(), false); assert.deepEqual(ans(run), {id: 'q0', yes: true}); tr.stop(); });
test('somebody who keeps hitting A in a game answers nothing until the hands are still for a moment', async () => { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(), tr = mountTrust(host, {run, every: 1e6}); ask(run, 'h0'); tr.tick(); for (let i = 0; i < 10; i++) { tr.press('Enter'); await new Promise(r => setTimeout(r, 200)); } assert.equal(tr.isOpen(), true); assert.ok(!existsSync(path.join(run, 'answer.json')));
  await new Promise(r => setTimeout(r, 650)); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'h0', yes: true}); tr.stop(); });
test('nothing to move to: left and right change nothing, A is Yes and B is No', () => { for (const [k, yes] of [['Enter', true], ['Escape', false], [' ', false]]) { const {run, tr} = setup(); ask(run, 'm' + k); tr.tick(); for (const a of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'PageDown']) tr.press(a); assert.equal(tr.isOpen(), true); tr.press(k); assert.deepEqual(ans(run), yes ? {id: 'm' + k, yes} : {id: 'm' + k, yes, why: 'no'}); tr.stop(); } });
test('Kids on, or a child\'s player chosen: A answers Yes all the same, nobody is sent away (27 Dec 2026, on 0.3.13.4)', async () => { const P = await import('./settings/profiles.mjs'), st = mkdtempSync(path.join(os.tmpdir(), 'trust-kid-')); process.env.ULTRA_PROFILES = path.join(st, 'profiles.json');
  try { P.save(st, {list: [{id: 'p1', name: 'SAM', colour: '#fff'}, {id: 'k', name: 'KIT', colour: '#fff'}], active: 'k', kids: true}); assert.equal(P.isKid(st), true); const {run, tr} = setup(); ask(run, 'kid'); tr.tick(); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'kid', yes: true}); tr.stop(); } finally { delete process.env.ULTRA_PROFILES; }
  assert.doesNotMatch(readFileSync(path.join(import.meta.dirname, 'ultra_trust.mjs'), 'utf8'), /mayChange|isKid|ask_grown_up/, 'the plain card asks nobody\'s age'); });
test('the AI\'s question is the same card: hands still first, A Yes, B No, the PIN with Kids on, nobody answered is no No; it waits for an open page, a computer\'s does not', async () => { const say = (run, id, more = {}) => writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id, app_name: 'Sam\'s PC', code: 'ABC123', until: Date.now() + 60e3, build: true, ...more}));
  for (const [k, pin, want] of [['Enter', null, {yes: true}], ['Escape', null, {yes: false, why: 'no'}], ['Enter', false, {yes: false, why: 'pin'}], ['Enter', true, {yes: true}]]) { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(); let began = 0; host.ai = {began: () => began++}; const tr = mountTrust(host, {run, every: 1e6, quiet: 0, pin: () => pin === null ? null : Promise.resolve(pin)}); say(run, 'b'); tr.tick(); assert.equal(seen(host), true); tr.press('PageDown'); tr.press(k); await new Promise(r => setTimeout(r, 5)); assert.deepEqual(ans(run), {id: 'b', ...want}); assert.equal(began, want.yes ? 1 : 0); assert.equal(tr.isOpen(), false); tr.stop(); }
  const {run, host, tr} = setup(); host.system = {isOpen: () => true}; say(run, 'w'); tr.tick(); assert.equal(tr.isOpen(), false, 'the open page first'); ask(run, 'p'); tr.tick(); assert.equal(tr.isOpen(), true, 'a computer\'s person stands there'); tr.press('Enter'); host.system = null; say(run, 'n'); tr.tick(); const was = Date.now; Date.now = () => was() + 61e3; try { tr.tick(); } finally { Date.now = was; } assert.deepEqual(ans(run), {id: 'n', yes: false, why: 'none'}); tr.stop(); });
test('nobody answered: it says so, and tells the computer that it was no No', () => { const {run, tr, host} = setup(); ask(run, 'n1', Date.now() + 60e3); tr.tick(); const was = Date.now; Date.now = () => was() + 61e3; try { tr.tick(); } finally { Date.now = was; }
  assert.equal(tr.isOpen(), false); assert.deepEqual(ans(run), {id: 'n1', yes: false, why: 'none'}); assert.equal(tr.says(), 'trust.none'); assert.deepEqual(host.lines, ['Nobody answered. Press Sync on Sam\'s PC to ask again.']); assert.equal(seen(host), false); assert.equal(host.keyFilters.length, 0, 'the line takes no button'); tr.stop(); });
test('the link closed the question first, at its end: the same line', () => { const {run, tr} = setup(); ask(run, 'n2', Date.now() + 60e3); tr.tick(); unlinkSync(path.join(run, 'ask.json')); const was = Date.now; Date.now = () => was() + 60e3; try { tr.tick(); } finally { Date.now = was; } assert.equal(tr.says(), 'trust.none'); tr.stop(); });
test('after a Yes it says the computer is connected; a new question takes the place of the line', () => { const {run, tr} = setup(); ask(run, 'd1'); tr.tick(); tr.press('Enter'); assert.equal(tr.says(), 'trust.done'); ask(run, 'd2'); tr.tick(); assert.equal(tr.says(), ''); assert.equal(tr.isOpen(), true); tr.stop(); });
const ask = (run, id, until = Date.now() + 60e3) => writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id, app_name: 'Sam\'s PC', code: 'ABC123', until}));
const ans = run => JSON.parse(readFileSync(path.join(run, 'answer.json'), 'utf8'));
test('while a film has the screen the card is never up: the computer hears busy at once, no button is taken; the next question after the film is asked', () => { let film = ''; const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(), tr = mountTrust(host, {run, every: 1e6, quiet: 0, covered: () => film});
  film = 'film'; ask(run, 'f1'); tr.tick(); assert.equal(tr.isOpen(), false); assert.equal(host.keyFilters.length, 0); assert.equal(seen(host), false); assert.deepEqual(ans(run), {id: 'f1', yes: false, why: 'busy'}); film = ''; tr.tick(); assert.equal(tr.isOpen(), false, 'answered once'); ask(run, 'f2'); tr.tick(); assert.equal(tr.isOpen(), true);
  film = 'film'; tr.tick(); assert.equal(tr.isOpen(), false, 'a film that starts takes it away'); assert.equal(host.keyFilters.length, 0); assert.equal(ans(run).id, 'f2'); film = 'parked'; unlinkSync(path.join(run, 'answer.json')); ask(run, 'f3'); tr.tick(); assert.equal(tr.isOpen(), false); assert.ok(!existsSync(path.join(run, 'answer.json')), 'behind a game: the game\'s own program asks'); film = ''; tr.tick(); assert.equal(tr.isOpen(), true); tr.stop(); });
test('a film is known by what the players say', () => { const {run, tr} = setup(); try { for (const [k, v] of [['ultraMedia', {movieOn: () => true}], ['ultraVideo', {playing: () => true}]]) { globalThis[k] = v; ask(run, k); tr.tick(); delete globalThis[k]; assert.equal(tr.isOpen(), false); assert.equal(ans(run).why, 'busy'); } } finally { delete globalThis.ultraMedia; delete globalThis.ultraVideo; tr.stop(); } });
// SIGN IN AS SAM? (29 Dec 2026): a paired computer may sign this console in; the console asks, counts from ten and goes ahead
const signs = (run, id, more = {account: 'Sam'}) => writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id, signin: true, ...more, until: Date.now() + 15e3})), nap = ms => new Promise(r => setTimeout(r, ms));
const signing = (o = {}, cfg = {home: true}) => { const run = mkdtempSync(path.join(os.tmpdir(), 'trust-')), host = fakeHost(); host.cfg = cfg; return {run, host, tr: mountTrust(host, {run, every: 1e6, quiet: 0, dark: () => false, ...o})}; };
test('sign in as Sam: the card is shown, counts from ten and confirms itself, once; nothing is said before', async () => { const {run, host, tr} = signing(); signs(run, 's1'); tr.tick(); assert.equal(seen(host), true); const t0 = Date.now(); while (!existsSync(path.join(run, 'answer.json')) && Date.now() - t0 < 14e3) await nap(50); const s = (Date.now() - t0) / 1000; assert.ok(s > 9.5 && s < 11, s + ' s'); assert.deepEqual(ans(run), {id: 's1', yes: true}); assert.equal(seen(host), false); assert.equal(host.keyFilters.length, 0); assert.deepEqual(host.lines, []); tr.stop(); });
test('sign in: A is now; B and any other button are Not now, and do nothing else', () => { for (const [k, yes] of [['Enter', true], ['Escape', false], [' ', false], ['ArrowDown', false], ['s', false], ['PageUp', false]]) { const {run, tr, host} = signing(); signs(run, 'k'); tr.tick(); assert.equal(tr.press(k), true); assert.deepEqual(ans(run), yes ? {id: 'k', yes} : {id: 'k', yes, why: 'no'}, k); assert.equal(seen(host), false); tr.stop(); } });
test('sign in: the first second takes no press, and the count goes on under it', async () => { const {run, tr} = signing({quiet: 1000}); signs(run, 'q'); tr.tick(); tr.press('ArrowDown'); await nap(300); assert.equal(tr.isOpen(), true); assert.ok(!existsSync(path.join(run, 'answer.json'))); await nap(1100); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'q', yes: true}); tr.stop(); });
test('sign in: the app goes in the middle, the card goes with it and nothing is answered, not later either', async () => { const {run, tr, host} = signing(); signs(run, 'g'); tr.tick(); await nap(400); unlinkSync(path.join(run, 'ask.json')); tr.tick(); assert.equal(seen(host), false); await nap(10500); assert.ok(!existsSync(path.join(run, 'answer.json'))); tr.stop(); });
test('sign in: never over a game, and where nobody could see it the computer hears busy: a film, a dark screen, an open page', () => { { const {run, tr, host} = signing({}, {}); signs(run, 'a'); tr.tick(); assert.equal(seen(host), false, 'a game'); assert.ok(!existsSync(path.join(run, 'answer.json'))); tr.stop(); }
  for (const [n, o, h] of [['film', {covered: () => 'film'}], ['dark', {dark: () => true}], ['page', {}, {isOpen: () => true}]]) { const {run, tr, host} = signing(o); if (h) host.system = h; signs(run, n); tr.tick(); assert.equal(seen(host), false, n); assert.deepEqual(ans(run), {id: n, yes: false, why: 'busy'}, n); tr.stop(); } });
test('sign in: the screen goes dark in the middle of the count: the card goes, it does not confirm itself, and the computer asks again later', async () => { let off = false; const {run, tr, host} = signing({dark: () => off}); signs(run, 'd'); tr.tick(); assert.equal(seen(host), true); await nap(300); off = true; tr.tick(); assert.equal(seen(host), false); assert.deepEqual(ans(run), {id: 'd', yes: false, why: 'none'}); tr.stop(); });
test('sign in: an app that says no name: the computer is named', () => { const {run, host, tr} = signing(); signs(run, 'n', {app_name: 'Test PC'}); tr.tick(); assert.equal(seen(host), true); tr.stop(); const S = readFileSync(path.join(import.meta.dirname, 'ultra_trust.mjs'), 'utf8'); assert.match(S, /cur\.account \? t\('sign\.ask', \{name: cur\.account\}\) : t\('sign\.with', \{name: cur\.app_name\}\)/); });
test('nothing asked: no card, keys pass through', () => { const {tr, host} = setup(); tr.tick(); assert.equal(tr.isOpen(), false); assert.equal(host.keyFilters.length, 0); tr.stop(); });
test('A trusts the computer', () => { const {run, tr, host} = setup(); ask(run, 'q1'); tr.tick(); assert.equal(tr.isOpen(), true); assert.equal(seen(host), true);
  assert.equal(host.keyFilters.length, 1, 'the card takes the keys'); tr.press('Enter'); assert.deepEqual(ans(run), {id: 'q1', yes: true}); assert.equal(tr.isOpen(), false); assert.equal(host.keyFilters.length, 0); tr.stop(); });
test('B does not', () => { const {run, tr} = setup(); ask(run, 'q2'); tr.tick(); tr.press('Escape'); assert.deepEqual(ans(run), {id: 'q2', yes: false, why: 'no'}); assert.equal(tr.says(), ''); tr.stop(); });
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
  writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id: 'g2', app_name: 'PC', code: 'A', codes: ['A', 'B'], count: 2, until: Date.now() + 60e3})); tr.tick(); tr.press('Escape'); assert.deepEqual(ans(run), {id: 'g2', yes: false, why: 'no'}); tr.stop(); });

// ---- the real card in a real home menu run, off screen (ultra-run _home --offscreen --trust): the ask written exactly as the OS's
// link.mjs writes it, the card drawn over the menu in the picture, A trusts and B does not. Then the header's computer icon from
// state.json: absent no icon, up an outline, trusted filled (the pixels left of the Wi-Fi bars differ each time).
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const HERE = import.meta.dirname, NC = createRequire(path.join(HERE, 'ultra-run.mjs'))('@napi-rs/canvas');
const menu = (name, {ask, key, link, at = 6, run: given, size = '640x480', who = 'Sam\'s PC', lasts = 60e3, lang = '', shotAt = at, first = ''}) => { const st = mkdtempSync(path.join(os.tmpdir(), 'trust-menu-')), run = given || path.join(st, 'run'), shot = path.join(st, name + '.png');
  spawnSync('mkdir', ['-p', run]);
  if (ask) writeFileSync(path.join(run, 'ask.json'), JSON.stringify({id: ask, app_name: who, code: '5923AA', until: Date.now() + lasts})); if (lang) writeFileSync(path.join(st, 'settings.json'), JSON.stringify({access: {lang}}));   // (link.mjs ask(): {id, app_name, code, until})
  const lf = given ? path.join(given, 'state.json') : path.join(st, 'link-state.json'); if (link) writeFileSync(lf, JSON.stringify({...link, at: Date.now()}));
  const r = spawnSync(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--trust', '--size=' + size, '--hz=60', '--nosound',
    '--seconds=' + (at + 4), '--query=welcome=0&fake=1', '--keys=' + (key ? 'wait:' + (at + 1) + ' ' + key + ':.1' : 'wait:1'), '--shot=' + shot + '@' + shotAt, '--evalat=' + (at + 1) + ':const c = ultraSystem.statusBoxes().clock; return {end: c ? (c.x + c.w) * innerWidth / 720 : null}'],
    {cwd: HERE, encoding: 'utf8', timeout: 90e3, env: {...process.env, R36_LINK_RUN: run, ULTRA_LINK_STATE: lf, ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_SHOTS: path.join(st, 'shots'),
      ULTRA_WIFI_FAKE: '1', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  const a = (() => { try { return JSON.parse(readFileSync(path.join(run, 'answer.json'), 'utf8')); } catch { return null; } })();
  const end = +(/evalat \{"end":([\d.]+)/.exec(r.stdout + r.stderr) || [])[1];   /* (where the clock ends, in pixels: its beginning moves with the minute) */
  return {log: (r.stdout || '') + (r.stderr || ''), end, answer: a, shot}; };
const px = async (f, x, y) => { const im = await NC.loadImage(readFileSync(f)), c = NC.createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); };
const region = async (f, x0, y0, w, h) => { const im = await NC.loadImage(readFileSync(f)), c = NC.createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return Buffer.from(g.getImageData(x0, y0, w, h).data); };
const near = (p, q, d = 10) => p.every((v, i) => Math.abs(v - q[i]) <= d);
test('the home menu shows the card for the link\'s question: one A trusts', {timeout: 120e3}, async () => { const m = menu('yes', {ask: 'e2e-yes', key: 'ENTER'});
  assert.match(m.log, /trust: watching .*ask\.json/); assert.match(m.log, /trust: asked by "Sam's PC"/);
  const {LOOK} = await import('./ultra_look.mjs'), hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); assert.ok(near(await px(m.shot, 320, 170), hex(LOOK.colour.surface)), 'the card is in the picture over the menu: ' + await px(m.shot, 320, 170));
  assert.deepEqual(m.answer, {id: 'e2e-yes', yes: true}); assert.match(m.log, /trust: this computer trusted/); });
test('B on the card refuses', {timeout: 120e3}, async () => { const m = menu('no', {ask: 'e2e-no', key: 'ESC'}); assert.deepEqual(m.answer, {id: 'e2e-no', yes: false, why: 'no'}); assert.match(m.log, /not trusted/); });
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
test('the real link and the real menu (' + model + '): trust over Wi-Fi with one A, listed, forgotten', {timeout: 150e3, skip: !LINK && 'no link.mjs (set R36_LINK_MJS)'}, async () => {
  const {spawn} = await import('node:child_process'), crypto = await import('node:crypto'), {computersList, forgetComputer} = await import('./ultra_settings.mjs');
  const st = mkdtempSync(path.join(os.tmpdir(), 'link-menu-')), D = n => { const p = path.join(st, n); spawnSync('mkdir', ['-p', p]); return p; }, run = D('run'), ready = path.join(st, 'ready');
  writeFileSync(path.join(st, 'wifi'), '127.0.0.2'); writeFileSync(path.join(D('etc'), 'device.json'), JSON.stringify({name: model}));
  const srv = spawn(process.execPath, [LINK], {stdio: ['ignore', 'pipe', 'inherit'], env: {...process.env, R36_LINK_ADDR: '127.0.0.1', R36_LINK_UP: '0', R36_LINK_PORT: '0', R36_LINK_DIR: D('state'), R36_LINK_RUN: run,
    R36_LINK_WIFI_FILE: path.join(st, 'wifi'), R36_LINK_READY: ready, R36_MDNS_PORT: String(20000 + Math.floor(Math.random() * 20000)), R36_ETC: path.join(st, 'etc'), R36_DRIVE: D('drive'), R36_SITE: D('site'), R36_NAME_FILE: '/nonexistent'}});
  let out = ''; srv.stdout.on('data', d => out += d); const sleep = ms => new Promise(r => setTimeout(r, ms));
  try { for (let i = 0; i < 200 && !existsSync(ready); i++) await sleep(50); const port = readFileSync(ready, 'utf8'), W = 'http://127.0.0.2:' + port;
    /* the link says ready when its cable door is open; the Wi-Fi door opens a moment later, so it is waited for */ const {connect} = await import('node:net'), open = () => new Promise(r => { const s = connect(+port, '127.0.0.2', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); }); let door = false; for (let i = 0; i < 200 && !(door = await open()); i++) await sleep(50); assert.ok(door, 'the Wi-Fi door opens');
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

// (18 Dec, as asked) the card asks "Sync with this computer?"; A Yes, B No (flow 24, 27 Dec)
{ const {t} = await import('./lang/index.mjs'); assert.equal(t('trust.ask'), 'Sync with this computer?'); assert.equal(t('ai.yes'), 'Yes'); assert.equal(t('trust.no'), 'No'); assert.match(t('trust.none', {name: 'X'}), /Nobody answered/); }
// TRUST_SHOTS=<folder>: the card, the line after a Yes and the line when nobody answered, on both screens, in both languages
if (process.env.TRUST_SHOTS) test('pictures', {timeout: 600e3}, async () => { const {copyFileSync} = await import('node:fs'); for (const size of ['640x480', '720x720']) for (const lang of ['', 'es-419']) for (const [n, o] of [['card', {}], ['yes', {key: 'ENTER', shotAt: 9}], ['nobody', {lasts: 7e3, shotAt: 9}]]) {
  const m = menu(n, {ask: 'p' + n, size, lang, who: 'LOUNGE-DESKTOP', ...o}); copyFileSync(m.shot, path.join(process.env.TRUST_SHOTS, ['trust', n, size, lang || 'en'].join('-') + '.png')); } });
