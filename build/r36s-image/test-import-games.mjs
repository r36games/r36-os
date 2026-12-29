// Test of overlay/usr/local/lib/r36/import-games.mjs, ONE GAME, ONE TILE: a games drive folder with a built-in game's id takes its
// place (newest version wins, no second tile) and the built-in comes back when the folder is taken off.  node build/r36s-image/test-import-games.mjs
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, unlinkSync, rmdirSync, lstatSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'imp-')), FROM = path.join(ROOT, 'drive'), SITE = path.join(ROOT, 'site');
const del = p => { if (!existsSync(p)) return; if (lstatSync(p).isDirectory()) { for (const n of readdirSync(p)) del(path.join(p, n)); rmdirSync(p); } else unlinkSync(p); };   // file by file
const game = (d, j) => { mkdirSync(d, {recursive: true}); writeFileSync(path.join(d, 'index.html'), '<p>' + JSON.stringify(j)); writeFileSync(path.join(d, 'ultra-game.json'), JSON.stringify(j)); };
const run = () => execFileSync(process.execPath, [path.join(import.meta.dirname, 'overlay/usr/local/lib/r36/import-games.mjs')], {env: {...process.env, ULTRA_DOWNLOAD_MARK: NOTED, R36_DRIVE: FROM, R36_SITE: SITE}}).toString(), NOTED = path.join(ROOT, 'writing-now');
const ver = id => JSON.parse(readFileSync(path.join(SITE, id, 'ultra-game.json'), 'utf8')).version;
const tiles = () => readdirSync(SITE).filter(n => !n.startsWith('.')).sort(), ALL = ['blackline', 'bumper-park', 'heave', 'my-good-dirt'];
try {
  mkdirSync(FROM, {recursive: true}); writeFileSync(path.join(FROM, '.r36games'), '');
  game(path.join(SITE, 'bumper-park'), {name: 'BUMPER PARK', version: '1.0.7'});
  game(path.join(SITE, 'blackline'), {id: 'blackline-public', name: 'BLACKLINE', version: '1.8.11'});
  game(path.join(SITE, 'heave'), {name: 'HEAVE', version: '2.0.0'});
  game(path.join(FROM, 'bumper-park'), {name: 'BUMPER PARK', version: '1.5.0'});          // same folder name, newer: replaces
  game(path.join(FROM, 'blackline-public'), {id: 'blackline-public', version: '1.8.11'});  // same json id, same version: the drive's copy
  game(path.join(FROM, 'heave'), {name: 'HEAVE', version: '1.0.0'});                       // older than the built-in: the built-in stays
  game(path.join(FROM, 'good-dirt'), {name: 'GOOD DIRT', version: '1.0.0'});               // a new game: its own tile
  console.log(run()); assert.ok(existsSync(NOTED), 'the restart card is told that the drive is written'); unlinkSync(NOTED);
  assert.deepEqual(tiles(), ALL, 'one tile a game');
  assert.equal(ver('bumper-park'), '1.5.0'); assert.equal(ver('heave'), '2.0.0'); assert.ok(existsSync(path.join(SITE, 'blackline', '.from-my-drive.json')));
  assert.ok(existsSync(path.join(SITE, '.builtin-bumper-park')) && !existsSync(path.join(SITE, '.builtin-heave')));
  console.log(run()); assert.deepEqual(tiles(), ALL, 'a second start changes nothing'); assert.ok(!existsSync(NOTED), 'nothing written, nothing said');
  del(path.join(FROM, 'bumper-park')); del(path.join(FROM, 'blackline-public'));
  console.log(run());
  assert.equal(ver('bumper-park'), '1.0.7', 'the built-in is back'); assert.ok(!existsSync(path.join(SITE, '.builtin-bumper-park')));
  assert.ok(!existsSync(path.join(SITE, 'blackline', '.from-my-drive.json')), 'the built-in BLACKLINE is back');
  assert.deepEqual(tiles(), ALL);
  // (24 Dec 2026) A GAME TAKEN OFF COMES BACK AS ITSELF: link.mjs noted {folder: its own id}; the same tile, so the same saves, as a folder and as a zip
  const sh = (d, z) => execFileSync('python3', ['-I', '-c', 'import sys,shutil; shutil.make_archive(sys.argv[2][:-4], "zip", sys.argv[1])', d, z]);
  del(path.join(SITE, 'blackline')); writeFileSync(path.join(SITE, '.was.json'), JSON.stringify({blackline: 'blackline-public'})); game(path.join(FROM, 'blackline-public'), {id: 'blackline-public', name: 'BLACKLINE', version: '1.9.19'});
  run(); assert.deepEqual(tiles(), ALL, 'back under its own name'); assert.equal(ver('blackline'), '1.9.19'); run(); assert.deepEqual(tiles(), ALL);
  del(path.join(FROM, 'blackline-public')); run(); assert.ok(!existsSync(path.join(SITE, 'blackline')), 'off the drive: off the console'); 
  game(path.join(ROOT, 'z'), {id: 'blackline-public', name: 'BLACKLINE', version: '1.9.19'}); sh(path.join(ROOT, 'z'), path.join(FROM, 'BLACKLINE.zip')); run(); assert.deepEqual(tiles(), ALL, 'a zip too'); assert.equal(ver('blackline'), '1.9.19');
  // a zip of a game that is built in and newer: its place, no second tile; taken off, the built-in is back
  game(path.join(ROOT, 'y'), {id: 'bumper-park', name: 'BUMPER PARK', version: '2.0.0'}); sh(path.join(ROOT, 'y'), path.join(FROM, 'Bumper Park.zip')); run(); assert.deepEqual(tiles(), ALL); assert.equal(ver('bumper-park'), '2.0.0'); del(path.join(FROM, 'Bumper Park.zip')); run(); assert.equal(ver('bumper-park'), '1.0.7');
  // (28 Dec 2026) a copy sent only to try it (link.mjs notes its file name in SITE/.tests.json) says so in its mark; sent again as a game like any other, it does not
  { const T = path.join(SITE, '.tests.json'), m = () => JSON.parse(readFileSync(path.join(SITE, 'my-hill', '.from-my-drive.json'), 'utf8')).test; game(path.join(ROOT, 'hill'), {id: 'hill', name: 'HILL', version: '1.0.0'}); sh(path.join(ROOT, 'hill'), path.join(FROM, 'hill.zip')); writeFileSync(T, '{"hill.zip":true}');
    run(); assert.equal(m(), true); writeFileSync(T, '{}'); run(); assert.equal(m(), undefined, 'the very same file, now a game'); writeFileSync(T, '{"hill.zip":true}'); run(); assert.equal(m(), true); del(path.join(FROM, 'hill.zip')); del(T); run(); assert.deepEqual(tiles(), ALL); }
  // the system's own folders are never a game's; the reason is there for the desktop app
  game(path.join(FROM, 'store'), {id: 'store', name: 'NOT THE STORE', version: '9.0.0'}); run(); const why = () => readFileSync(path.join(FROM, '.r36', 'problems.json'), 'utf8'); assert.match(why(), /part of the system/); assert.deepEqual(tiles(), ALL); del(path.join(FROM, 'store'));
  // more memory than this console has: not put on, the one there stays, said once in problems.json
  if (process.env.R36_RUNTIME) { process.env.ULTRA_GAME_MEMORY_MB = '741'; game(path.join(ROOT, 'x'), {id: 'blackline-public', name: 'BLACKLINE', version: '1.9.30'}); del(path.join(FROM, 'BLACKLINE.zip')); sh(path.join(ROOT, 'x'), path.join(FROM, 'BLACKLINE.zip')); run();
    assert.equal(ver('blackline'), '1.9.19', 'the version that fits stays'); assert.match(why(), /more memory than this console has/); process.env.ULTRA_GAME_MEMORY_MB = '3000'; run(); assert.equal(ver('blackline'), '1.9.30', 'a console with the memory takes it'); } else console.log('(the memory rule was not asked: no R36_RUNTIME)');
  // (24 Dec 2026) the console's Store brought a newer version into a game's own folder: its file on the drive, the same or an older one, never takes it back; a newer file does
  { const z = v => { const d = path.join(ROOT, 'w' + v); game(d, {id: 'wake', name: 'WAKE', version: v}); del(path.join(FROM, 'wake.zip')); sh(d, path.join(FROM, 'wake.zip')); };
    z('1.0.0'); run(); assert.equal(ver('my-wake'), '1.0.0'); const d = path.join(SITE, 'my-wake'); game(d, {id: 'wake', name: 'WAKE', version: '1.1.0'}); writeFileSync(path.join(d, '.ultra-store.json'), '{}');
    run(); assert.equal(ver('my-wake'), '1.1.0', 'the same file'); z('1.0.5'); run(); assert.equal(ver('my-wake'), '1.1.0', 'an older file'); assert.doesNotMatch(why(), /wake/, 'and nothing is said to be wrong');
    z('1.2.0'); run(); assert.equal(ver('my-wake'), '1.2.0', 'a newer file'); assert.equal(tiles().filter(n => /wake/.test(n)).length, 1, 'one tile'); }
  // (24 Dec 2026) every file of a game goes in, from a zip and from a folder: any ending, none, capitals, and folders called what the drive's own are called
  { const kinds = ['maps/isle.pak', 'maps/isle.bin', 'maps/LICENCE', 'Maps2/BIG ISLE.PAK', 'music/a.ogg', 'Library/b.json', 'photos/c.png', 'saves/slots.json'];
    const make = d => { game(d, {id: path.basename(d), name: path.basename(d).toUpperCase(), version: '1.0.0'}); for (const k of kinds) { mkdirSync(path.dirname(path.join(d, k)), {recursive: true}); writeFileSync(path.join(d, k), 'b ' + k); } };
    make(path.join(ROOT, 'kindz')); sh(path.join(ROOT, 'kindz'), path.join(FROM, 'kindz.zip')); make(path.join(FROM, 'kindf')); run();
    for (const g of ['my-kindz', 'my-kindf']) for (const k of kinds) assert.equal(existsSync(path.join(SITE, g, k)) && readFileSync(path.join(SITE, g, k), 'utf8'), 'b ' + k, g + ' ' + k); }
  // (25 Dec 2026) BIG FILES GO STRAIGHT TO THE GAMES DRIVE (a runtime with ultra_bigfiles.mjs beside this one: R36_RT). The same game reads right from both places; the zip taken off on a computer takes the game off; the zip the console took away itself does not; put back from .removed it is whole; full, locked or on trial
  if (process.env.R36_RT) { const {bigFiles, listOf, tidy} = await import(path.join(process.env.R36_RT, 'ultra_bigfiles.mjs')), {randomBytes} = await import('node:crypto'), BIG = path.join(FROM, '.r36/big'), env = {R36_RUNTIME: process.env.R36_RT, ULTRA_BIG_DIR: BIG}, go = (x = {}) => execFileSync(process.execPath, [path.join(import.meta.dirname, 'overlay/usr/local/lib/r36/import-games.mjs')], {env: {...process.env, R36_DRIVE: FROM, R36_SITE: SITE, ...env, ...x}}).toString();
    const F = {'pics/road one.png': randomBytes(400e3), 'snd/horn.wav': randomBytes(300e3), 'main.js': Buffer.alloc(300e3, 65), 'pics/small.png': randomBytes(900)}, make = (d, id) => { game(d, {id, name: id, version: '1.0.0'}); for (const [k, b] of Object.entries(F)) { mkdirSync(path.dirname(path.join(d, k)), {recursive: true}); writeFileSync(path.join(d, k), b); } };
    const right = id => { const d = path.join(SITE, id), R = bigFiles(d, {big: BIG}); for (const [k, b] of Object.entries(F)) { const f = path.join(d, k); assert.ok((R && R.covers(f) ? R.readSync(f) : readFileSync(f)).equals(b), id + ' ' + k); } return listOf(d) ? listOf(d).size : 0; };
    make(path.join(ROOT, 'b1'), 'b1'); sh(path.join(ROOT, 'b1'), path.join(FROM, 'b1.zip')); make(path.join(FROM, 'b2'), 'b2'); go(); assert.equal(right('my-b1'), 2, 'from a zip'); assert.equal(right('my-b2'), 2, 'from a folder'); assert.ok(!existsSync(path.join(SITE, 'my-b1/pics/road one.png')) && existsSync(path.join(SITE, 'my-b1/main.js'))); assert.deepEqual(readdirSync(SITE).filter(n => /^\.(raw|new)/.test(n)), []); go(); assert.equal(right('my-b1'), 2, 'a second start changes nothing');
    const mark = path.join(SITE, 'my-b1/.from-my-drive.json'); writeFileSync(mark, JSON.stringify({...JSON.parse(readFileSync(mark, 'utf8')), stays: true})); unlinkSync(path.join(FROM, 'b1.zip')); go(); assert.equal(right('my-b1'), 2, 'the console took its zip away: the game stays'); del(path.join(FROM, 'b2')); go(); assert.ok(!existsSync(path.join(SITE, 'my-b2')), 'somebody took it off'); assert.equal(tidy([SITE], {big: BIG}).n, 0, 'the other game has the same pictures');
    { const {cpSync} = await import('node:fs'); cpSync(path.join(SITE, 'my-b1'), path.join(FROM, 'b3'), {recursive: true}); go(); assert.equal(right('my-b3'), 2, 'taken off with its list, and put back'); del(path.join(FROM, 'b3')); go(); }
    make(path.join(ROOT, 'b4'), 'b4'); sh(path.join(ROOT, 'b4'), path.join(FROM, 'b4.zip')); go({ULTRA_BIG_OFF: '1'}); assert.equal(right('my-b4'), 0, 'the drive may not be used now: all of it beside, as before'); console.log('import-games, big files on the games drive: PASS'); }
  console.log('import-games one game, one tile: PASS');
} finally { del(ROOT); }
