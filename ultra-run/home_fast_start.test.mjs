// Checked-against: games/_home/home.mjs (THE LAST GOOD LIST: start() draws from the kept list, then freshen() asks /menu again),
// ultra-run.mjs (ULTRA_RUN_PORT is the launcher's port the home asks; localStorage.json in --state). 17 Dec 2026, 0.3.6 fast menu start.
//   node --test home_fast_start.test.mjs
// A launcher that never answers /menu (stalled): the home with a kept list is up anyway, and asks /menu all the same; with no kept
// list (?nocache=1, a new card) the home waits for /menu, as it always has. A launcher that answers fills the kept list first.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {mkdtempSync, writeFileSync, readFileSync, existsSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os'; import http from 'node:http';
import {spawn} from 'node:child_process';
const HERE = import.meta.dirname;
const LIST = {games: [{id: 'duskwing', name: 'DUSKWING', tagline: 'Fly', order: 1}, {id: 'strike', name: 'STRIKE', tagline: 'Bowl', order: 2}], wifi: null, browser: false};
// a fake launcher on a free port: answer (the list) or stall (every request held open, never answered); it records what was asked
function launcher(mode) { const asked = [], held = [];
  const s = http.createServer((q, r) => { asked.push(q.url); if (mode === 'stall') { held.push(r); return; } r.writeHead(200, {'content-type': 'application/json'}); r.end(q.url.startsWith('/menu') ? JSON.stringify(LIST) : '{}'); });
  return new Promise(res => s.listen(0, '127.0.0.1', () => res({port: s.address().port, asked, close: () => { for (const r of held) r.destroy(); s.close(); }}))); }
// the home offscreen for some seconds against that launcher; the log, and when (ms after start) its ready line came, from its own words
function home(st, port, secs, query = '') { return new Promise(res => {
  const p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=640x480', '--hz=60', '--nosound',
    '--seconds=' + secs, '--query=welcome=0' + query, '--wifistate=off'], {cwd: HERE, env: {...process.env, ULTRA_RUN_PORT: String(port), ULTRA_STORE_PORT: String(port),
      ULTRA_SETTINGS: path.join(st, 'settings.json'), ULTRA_STATE_ROOT: st, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  let log = ''; p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; }); p.on('exit', () => res(log)); }); }
const readyOf = log => /\[home\] ready (\d+) ms after the program started, (\d+) games/.exec(log);
// THE STORAGE CHECK (22 Dec 2026): the menu's own lines, run with a stand-in file system. No runtime or launcher needed.
test('Home tells a drive given to a computer from a missing one, and never takes hidden saves for a first use', async () => {
  const source = readFileSync(path.join(HERE, 'games/_home/home.mjs'), 'utf8');
  const decision = source.match(/function driveProblem\(fs\)[\s\S]*?const FIRSTRUN = .*?;/)[0];
  const retry = source.match(/let driveT = null;\nfunction checkDrive\(\)[\s\S]*?function retryDrive\(\)[\s\S]*?\n}/)[0];
  let mounts = 'root / ext4 rw 0 0\ncard /games-old vfat rw 0 0', usb = true, refreshed = 0, closed = 0; const cards = [], polls = [];
  const fsMod = {existsSync: p => p === '/etc/r36/version' || (p === '/run/r36-usb-drive' && usb),
    readFileSync(p) { assert.equal(p, '/proc/mounts'); if (!mounts) throw Error('EIO'); return mounts; }};
  const build = (fs, opts = '', more = {}) => runInNewContext(decision + '\n' + retry + '\n({first:FIRSTRUN,checkDrive,retryDrive})',
    {fsMod: fs, Q: new URLSearchParams(opts), store: () => null, KID: false, SETUP_FROM_CARD: false, mode: 'home', sheet: null, crashKind: '',
      problemCard: k => cards.push(k), refreshAll: async () => { refreshed++; }, kick() {}, closeSheet: () => closed++,
      setInterval: f => { polls.push(f); return polls.length; }, clearInterval() {}, ...more});
  const menu = build(fsMod);
  assert.equal(menu.first, false, 'a drive given to a computer is not a first use'); menu.checkDrive(); assert.deepEqual(cards, ['driveaway']);
  assert.equal(build(fsMod, 'welcome=1').first, true, '?welcome=1 still shows it');
  usb = false; await menu.retryDrive(); assert.equal(build(fsMod).first, false, 'a missing drive is not a first use');
  assert.deepEqual(cards, ['driveaway', 'drive']); assert.equal(refreshed, 0, 'no list is read while the drive is away');
  // the drive is back: Retry reads the list, a new console asks its questions, and the card's own poll closes it
  mounts = 'card /games vfat rw 0 0'; usb = true; await menu.retryDrive();
  assert.equal(refreshed, 1); assert.deepEqual(cards, ['driveaway', 'drive']); assert.equal(build(fsMod).first, true);
  const shown = build(fsMod, '', {mode: 'crash', sheet: 'crash', crashKind: 'drive'}); mounts = 'root / ext4 rw 0 0'; usb = false;
  const before = polls.length; shown.checkDrive(); assert.equal(polls.length, before, 'no second card over a card');
  const home = build(fsMod); home.checkDrive(); assert.equal(polls.length, before + 1); const poll = polls.at(-1);
  poll(); assert.equal(refreshed, 1, 'still away: nothing happens'); mounts = 'card /games vfat rw 0 0'; poll(); await null; assert.equal(refreshed, 2, 'back: the list is read again');
  // off a console (no /etc/r36/version) and in a browser (no file system) nothing changes; ?welcome=0 never asks; unreadable mounts count as missing
  assert.equal(build(null).first, true); assert.equal(build({existsSync: () => false, readFileSync() { throw Error('no'); }}).first, true);
  assert.equal(build(fsMod, 'welcome=0').first, false);
  // a console already in Kid mode is asked nothing, as always; only a card with the mark for a child is, and never while its saves are hidden
  const marked = {...fsMod, existsSync: p => p === '/etc/r36/first-start-kids' || fsMod.existsSync(p)}, kid = {KID: true, process: {env: {}}};
  assert.equal(build(fsMod, '', kid).first, false); assert.equal(build(marked, '', kid).first, true); usb = true; assert.equal(build(marked, '', kid).first, true); mounts = 'root / ext4 rw 0 0'; assert.equal(build(marked, '', kid).first, false); usb = false;
  mounts = ''; const n = cards.length; await menu.retryDrive(); assert.equal(cards.at(-1), 'drive'); assert.equal(cards.length, n + 1);
});
test('a kept list paints the menu before /menu answers (a stalled launcher); no kept list waits for /menu', {timeout: 120e3}, async () => {
  const st = mkdtempSync(path.join(os.tmpdir(), 'homefast-')); writeFileSync(path.join(st, 'settings.json'), '{}');
  // 1. a launcher that answers: the menu comes up from /menu, and keeps that list
  const a = await launcher('answer'), l1 = await home(st, a.port, 7); a.close();
  const r1 = readyOf(l1); assert.ok(r1, 'first start: ready from /menu\n' + l1.slice(-1500)); assert.doesNotMatch(l1, /the last list/, 'nothing kept yet: the /menu path');
  const ls = JSON.parse(readFileSync(path.join(st, 'home', 'localStorage.json'), 'utf8')), kept = JSON.parse(ls['ultra.menu'] || 'null');
  assert.deepEqual(kept && kept.games.map(g => g.id), ['duskwing', 'strike'], 'the good /menu answer is kept');
  // 2. a launcher that never answers: the menu is up from the kept list, the same games, and it did ask /menu
  const b = await launcher('stall'), l2 = await home(st, b.port, 7); b.close();
  const r2 = readyOf(l2); assert.ok(r2, 'kept list: ready while /menu never answered\n' + l2.slice(-1500)); assert.match(l2, /the last list; asked again now/);
  assert.equal(r2[2], r1[2], 'the same tiles as the last /menu'); assert.ok(b.asked.some(u => u.startsWith('/menu')), '/menu still asked: ' + b.asked.join(' '));
  // 3. the same stalled launcher with no kept list (a new card): no menu until /menu answers, which here is never
  const c = await launcher('stall'), l3 = await home(st, c.port, 6, '&nocache=1'); c.close();
  assert.equal(readyOf(l3), null, 'no kept list: the menu waits for /menu'); assert.ok(c.asked.some(u => u.startsWith('/menu')));
  assert.ok(existsSync(path.join(st, 'home'))); });
