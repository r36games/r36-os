// Checked-against: ultra_menu_dark.mjs, ultra_settings.mjs (idle look, poke, wakeKey), games/_home/home.mjs, r36-keys.py (volume buttons). 25 Dec 2026.
import {test} from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawn} from 'node:child_process';
import {holds, idleLook, markDownload, MENU_MINUTES} from './ultra_menu_dark.mjs'; import {DEFAULTS} from './ultra_settings.mjs';
const HERE = import.meta.dirname, tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), n)), M = 60000;
test('five minutes in the menu, whatever was chosen for games; a game only by the choice; behind a game never', () => {
  assert.equal(MENU_MINUTES, 5); assert.equal(DEFAULTS.display.menuOff, 5); assert.equal(DEFAULTS.display.screenOff, 0);
  const at = (min, o) => idleLook({idle: min * M, ...o}); assert.equal(at(4.9, {isMenu: true}), ''); assert.equal(at(5.1, {isMenu: true}), 'off'); assert.equal(at(5.1, {isMenu: true, isOpen: true}), 'off', 'Settings open over the menu too');
  assert.equal(at(500, {}), '', 'a game: never, as it was'); assert.equal(at(11, {chosen: 10}), 'off'); assert.equal(at(11, {chosen: 10, isOpen: true}), ''); assert.equal(at(2.1, {isMenu: true, chosen: 2}), 'off', 'the shorter one'); assert.equal(at(500, {isMenu: true, menu: 0}), '', 'turned off in Settings');
  assert.equal(at(500, {isMenu: true, parked: true}), 'again', 'the menu that waits behind a game'); assert.equal(at(6, {isMenu: true, held: () => 'film'}), 'again', 'held: the five minutes begin again'); });
test('what holds the screen on, and what does not', () => {
  const run = tmp('md-run-'), state = tmp('md-st-'), mark = path.join(run, 'dl'), lib = path.join(state, '_library_sync.json'), now = Date.now(), h = (G = {}) => holds({G, state, run, now, mark, lib}), put = (f, o) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, JSON.stringify(o)); }, old = f => fs.utimesSync(f, now / 1000 - 300, now / 1000 - 300);
  assert.equal(h(), ''); assert.equal(h({ultraMedia: {movieOn: () => true}}), 'film'); assert.equal(h({ultraMenuShows: () => true}), 'film', 'a photo on the whole screen'); assert.equal(h({ultraMedia: {movieOn: () => false}}), '', 'music alone goes on in the dark');
  put(mark, 1); assert.equal(h(), 'download'); old(mark); assert.equal(h(), '', 'a download that ended five minutes ago');
  put(path.join(state, '_incoming.json'), {total: 5, done: 2, at: now, from: 'computer'}); assert.equal(h(), 'sync'); put(path.join(state, '_incoming.json'), {total: 5, done: 5, at: now - 600e3}); assert.equal(h(), '');
  put(lib, {games: {a: {phase: 'downloading', at: now}}}); assert.equal(h(), 'sync'); put(lib, {games: {a: {phase: 'downloading', at: now - 300e3}, b: {phase: 'ready', at: now}}}); assert.equal(h(), '', 'one that was cut off');
  const u = path.join(run, 'r36-link/update.json'); put(u, {stage: 'writing', at: now}); assert.equal(h(), 'update'); put(u, {stage: 'ready', at: now - 3600e3}); assert.equal(h(), 'update', 'it waits for A'); put(u, {stage: 'failed', at: now}); assert.equal(h(), '');
  const w = path.join(run, 'r36-link/screen/want.json'); put(w, {}); assert.equal(h(), 'computer'); old(w); assert.equal(h(), ''); put(path.join(run, 'ultra-bench.lock'), 1); assert.equal(h(), 'computer'); });
test('the Store marks a download as it runs, the photo screen and the volume buttons say so too', () => {
  assert.doesNotThrow(() => markDownload()); assert.match(fs.readFileSync(HERE + '/ultra_store_client.mjs', 'utf8'), /markDownload\(\); onBytes\(c\.length\)/); assert.match(fs.readFileSync(HERE + '/games/_home/home.mjs', 'utf8'), /ultraMenuShows = \(\) => mode === 'photo' \|\| mode === 'movie'/); });
const menu = (keys, set, wake) => new Promise(done => { const st = tmp('md-home-'), run = tmp('md-r-'), f = path.join(st, 'settings.json'); fs.writeFileSync(f, JSON.stringify({display: set})); let log = ''; const T0 = Date.now();
  const p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + path.join(st, 'home'), '--offscreen', '--size=720x720', '--hz=60', '--nosound', '--seconds=16', '--query=welcome=0&fake=1', '--keys=' + keys, '--wifistate=connected3', '--verbose'],
    {cwd: HERE, env: {...process.env, ULTRA_SETTINGS: f, ULTRA_STATE_ROOT: st, ULTRA_RUN_ROOT: run, ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
  if (wake) { const iv = setInterval(() => { if (/screen off/.test(log)) { clearInterval(iv); setTimeout(() => fs.writeFileSync(path.join(run, 'ultra-wake'), '1'), 700); } }, 100); }
  const see = b => { log += b; }; p.stdout.on('data', see); p.stderr.on('data', see); p.on('exit', () => done(log)); });
test('the real menu: dark after its time, the first press only wakes it, the second one works', {timeout: 90e3}, async () => {
  const one = await menu('wait:11 F10:.1 wait:4', {menuOff: .05}); assert.match(one, /screen off/); assert.match(one, /screen on/); assert.doesNotMatch(one, /TypeError|ReferenceError/); assert.doesNotMatch(one, /settings: open/, 'the press that wakes does not open Settings');
  const two = await menu('wait:11 F10:.1 wait:1 F10:.1 wait:2', {menuOff: .05}); assert.match(two, /screen on[\s\S]*settings: open/, 'the next one does'); });
test('the real menu: a volume button (a file from the OS) brings it back; turned off in Settings it stays on', {timeout: 90e3}, async () => {
  const one = await menu('wait:14', {menuOff: .05}, true); assert.match(one, /screen off[\s\S]*screen on/); const two = await menu('wait:14', {menuOff: 0}); assert.doesNotMatch(two, /screen off/); });
test('the stick that wakes the screen moves nothing until it is let go; FN and the picture buttons only wake it too', async () => {
  const {stickSteps} = await import('./ultra_stickmenu.mjs'), step = stickSteps(), at = (x, t, on) => step(x, 0, 0, 0, t, on);
  at(0, 0, true); assert.equal(at(1, 100, false), '', 'dark'); assert.equal(at(1, 500, true), '', 'awake again, still held'); assert.equal(at(1, 2000, true), ''); assert.equal(at(0, 2100, true), ''); assert.equal(at(1, 2200, true), 'R', 'the next flick moves');
  assert.match(fs.readFileSync(HERE + '/ultra_stickmenu.mjs', 'utf8'), /st > 0 && !\(host\.settings && host\.settings\.waking && host\.settings\.waking\(\)\)/); assert.match(fs.readFileSync(HERE + '/ultra_system.mjs', 'utf8'), /if \(v && SET && SET\.waking && SET\.waking\(\)\) \{ SET\.wake\(\); fnAlone = false; return; \}/); });
