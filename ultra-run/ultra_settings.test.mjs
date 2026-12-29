// Checked-against: ultra_settings.mjs mergeSettings, ultra-run.mjs PARKED (the home menu keeps its own copy of the settings behind a game). 15 Dec 2026.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeSettings, DEFAULTS} from './ultra_settings.mjs';
const fresh = () => ({...JSON.parse(JSON.stringify(DEFAULTS)), controls: {global: {}, games: {}}});
test('a save puts in only what this program changed', () => {
  const base = fresh(); base.network.online = 'off'; const menu = JSON.parse(JSON.stringify(base)), disk = JSON.parse(JSON.stringify(base));
  disk.network.online = 'global'; disk.controls.games.strike = {invertY: true};   // set in the Settings app while the menu waited
  menu.display.brightness = 40;                                                   // then the brightness in the menu
  const out = mergeSettings(disk, menu, base);
  assert.equal(out.network.online, 'global'); assert.equal(out.display.brightness, 40); assert.deepEqual(out.controls.games, {strike: {invertY: true}});
});
test('Settings > System and About show the whole version of the card, with four numbers too', async () => { const {cardVersion} = await import('./ultra_settings.mjs');
  for (const [t, v] of [['R36 Games OS for r36-ultra 0.3.15.3\n', '0.3.15.3'], ['R36 Games OS for r36s 0.3.15.2', '0.3.15.2'], ['R36 Games OS for r36s 0.3.10', '0.3.10'], ['R36 Games OS for r36-ultra 0.3.10-TEST4', '0.3.10-TEST4'], ['', ''], ['1a2b3c4d', '']]) assert.equal(cardVersion(t), v, t); });
test('no file, or a broken one: this program\'s own settings are written', () => { const b = fresh(), s = fresh(); s.sound.mute = true; assert.equal(mergeSettings(null, s, b).sound.mute, true); });

// (18 Dec, device journey) Settings > Connected computers: the list from the link's computers.json, Remove writes forget.json
{ const A = (await import('node:assert/strict')).default, fs2 = await import('node:fs'), p2 = await import('node:path'), o2 = await import('node:os');
  const run = fs2.mkdtempSync(p2.join(o2.tmpdir(), 'linkrun-')); fs2.writeFileSync(p2.join(run, 'computers.json'), JSON.stringify([{id: 'abc', name: 'Lounge PC', at: 1766000000000}]));
  const S = await import('./ultra_settings.mjs'); A.deepEqual(S.computersList(run), [{id: 'abc', name: 'Lounge PC', at: 1766000000000, build: false}]);
  S.forgetComputer('abc', run); A.deepEqual(JSON.parse(fs2.readFileSync(p2.join(run, 'forget.json'), 'utf8')), {id: 'abc'});
  const src = fs2.readFileSync(new URL('./ultra_settings.mjs', import.meta.url), 'utf8'); A.ok(src.includes("t('Connected computers')") && src.includes("action(t('Remove')") && src.includes("info(t('Paired')"), 'the words'); }

// (27 Dec 2026) Settings > About, Developer mode: a console that takes no code while it is worked on says so, in both languages; one that does, or an older system, says nothing
test('live code shut: the page says so in plain words', async () => { const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), {liveCodeShut} = await import('./ultra_settings.mjs'), es = (await import('./lang/es.mjs')).default;
  const run = fs.mkdtempSync(path.join(os.tmpdir(), 'live-code-')), f = path.join(run, 'live-code.json'); assert.equal(liveCodeShut(run), false, 'no word from the link'); fs.writeFileSync(f, '{"here":false}'); assert.equal(liveCodeShut(run), true); fs.writeFileSync(f, '{"here":true}'); assert.equal(liveCodeShut(run), false);
  const w = 'Live code comes back in a later version. You can still install a finished game.', src = fs.readFileSync(new URL('./ultra_settings.mjs', import.meta.url), 'utf8'); assert.ok(src.includes("...(liveCodeShut() ? [{text: t('" + w + "')}] : [])")); assert.ok(es[w] && es[w] !== w, 'in Spanish too'); });

// UX Brief 4 (18 Dec): Remove is Undo everywhere on the console (no "press A again"), and the Storage meter is the pills with one line
test('no "press A again" or "cannot be undone" left: every forget and remove is Remove then "Removed", with the top button for Undo', async () => {
  const fs = await import('node:fs'), here = import.meta.dirname, read = f => fs.readFileSync(here + '/' + f, 'utf8');
  for (const f of ['ultra_settings.mjs', 'settings/bluetooth.mjs', 'games/_home/home.mjs', 'lang/en.mjs', 'lang/es.mjs'])
    assert.doesNotMatch(read(f), /again to confirm|(remove|delete|forget)[^\n]{0,12}press A again|cannot be undone|A once more|confirmRemove/i, f);
  const s = read('ultra_settings.mjs');
  for (const k of ["'wifi:'", "'pc:'", "'save:'", "'controls:'", "'layout:'"]) assert.ok(s.includes(k), 'an Undo key for ' + k);
  assert.ok(s.includes("t('Removed.  {top}  Undo')") && !s.includes("t('A Undo')")); assert.match(read('settings/bluetooth.mjs'), /'bt:' \+ d\.mac/); });
test('Settings > Storage: the size in words with "free of", no [####] bar and no pills (pills are for loading only)', async () => {
  const fs = await import('node:fs'), s = fs.readFileSync(import.meta.dirname + '/ultra_settings.mjs', 'utf8');
  assert.doesNotMatch(s, /'#'\.repeat/); assert.ok(s.includes("t(' free of ')")); assert.doesNotMatch(s, /drawPillBar/); });

// THE PRODUCT REVIEW (18 Dec 2026): the first screen is seven rows; every page that was on it is one level down; sizes read as a person says them
test('Settings: the first screen has Wi-Fi, Storage, Display and sound, Controls, Kids, Easy, People and System, Account in one place only (the list of places), and no page was lost', async () => {
  const fs = await import('node:fs'), s = fs.readFileSync(import.meta.dirname + '/ultra_settings.mjs', 'utf8');
  const cut = (a, b) => s.slice(s.indexOf('    ' + a + ': () => ({title'), s.indexOf('    ' + b + ': () => ({title')), main = cut('main', 'look'), groups = cut('look', 'sys') + s.slice(s.indexOf('    sys: () => ({title'), s.indexOf('    // WI-FI:'));
  assert.ok(main.length > 100 && groups.length > 100, 'the pages are where the test reads them');
  assert.equal((main.match(/\bsub\(t\(/g) || []).length, 5, 'and Kids, Easy and People, which bring their own row'); const at = ['kids', 'easy', 'people'].map(m => main.indexOf("made('" + m + "')")); assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2]); assert.doesNotMatch(s, /'picker'|made\('profiles'\)|playersMore/);
  assert.doesNotMatch(main, /access\.kid/, 'Kids hides no row'); assert.match(s, /privacy: \(\) => \(\{title: t\('Privacy'\), rows: \(\) => \[\.\.\.\(G\.ultraHome \? \[action\(t\('Clear play history'\)/);
  assert.ok(!main.includes('PAGES.account'), 'Account is a place, not a row');
  for (const p of ['wifi', 'storage', 'look', 'controls', 'sys']) assert.ok(main.includes('PAGES.' + p), 'first screen: ' + p);
  for (const p of ['display', 'sound', 'access', 'language', 'updates', 'power', 'computers', 'network', 'player', 'usb', 'clock', 'system']) assert.ok(groups.includes('PAGES.' + p), 'in a group: ' + p); assert.match(s.slice(s.indexOf('    power: () => {'), s.indexOf('    // BATTERY (0.3.6.2)')), /PAGES\.battery/, 'Battery is a row on Power');
  for (const m of ['bluetooth', 'cable']) assert.ok(groups.includes("made('" + m + "')"), 'in a group: ' + m);
  assert.match(groups, /m\.under === 'main' && !GROUPED\.includes\(m\.id\)/, 'a section nobody placed still shows'); });
test('sizes: whole gigabytes from 10 GB, one decimal under', async () => { const {gb} = await import('./ultra_settings.mjs');
  assert.equal(gb(456.3e9), '456 GB'); assert.equal(gb(28.4e9), '28 GB'); assert.equal(gb(7.34e9), '7.3 GB'); });
test('Settings > Account is the page with Sign in: the library section does not take its place', async () => {
  const fs = await import('node:fs'), s = fs.readFileSync(import.meta.dirname + '/ultra_settings.mjs', 'utf8');
  assert.match(s, /for \(const m of MADE\) if \(m\.id !== 'account'\) PAGES\[m\.id\] = m\.page;/); assert.match(s, /row\(again \? t\('Sign in again'\) : t\('Sign in'\)/);
  assert.match(s, /sub\(t\('acct\.library'\), lib\.page, r\.val\)/, 'the library is a row on the Account page, once it is signed in'); });
test('the account reads Signed in, or Playing as guest when nobody is (28 Dec); one sign-in is for everything and the line under it says so', async () => {
  const fs = await import('node:fs'), read = f => fs.readFileSync(import.meta.dirname + '/' + f, 'utf8'), s = read('ultra_settings.mjs');
  assert.match(s, /\? t\('Signed in'\) : j\.status === 'pending' \? t\('Waiting'\) : j\.status === 'again' \? t\('Sign in again'\) : t\('acct\.guest'\)/); assert.match(s, /t\('acct\.for'\)/);
  for (const f of ['ultra_settings.mjs', 'lang/en.mjs', 'lang/es.mjs']) assert.doesNotMatch(read(f).replace(/\/\/[^\n]*/g, ''), /Not signed in|Not linked|Link account|games sent from|Games you send/, f); });
