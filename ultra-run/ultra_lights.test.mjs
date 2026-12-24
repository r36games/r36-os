// Checked-against: ultra_lights.mjs (window.ultraLights, set() and release(), the UDP words the lights service takes) and
// settings/lights.mjs (Settings > Lights: Lights, Effect, Colour, Brightness down to lights.mode and lights.level). 17 Dec 2026.
// The service itself is tested against a fake /sys/class/leds by the OS repo's devices/r36-ultra/test-lights.py (it runs this
// repo's ../ultra-lights.py too: the same file).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import {mountLights, modeOf} from './ultra_lights.mjs';
import {section, partsOf, levelOf} from './settings/lights.mjs';

test('a colour and an effect come down to one mode the lights can show', () => {
  assert.equal(modeOf('red'), 'red'); assert.equal(modeOf('red', 'flash'), 'red'); assert.equal(modeOf('blue', 'breathe'), 'heartbeat');
  assert.equal(modeOf(undefined, 'rainbow'), 'rainbow'); assert.equal(modeOf(undefined, 'off'), 'off');
  assert.equal(modeOf('pink'), null); assert.equal(modeOf('red', 'strobe'), null);
});

// a game's page on the console: the runtime's host as mountLights sees it, the service a UDP socket
async function rig(cfg = {}) {
  const rx = dgram.createSocket('udp4'), got = []; rx.on('message', m => got.push({w: String(m), at: performance.now()}));
  await new Promise(r => rx.bind(0, '127.0.0.1', r)); process.env.ULTRA_LIGHTS_PORT = String(rx.address().port);
  const host = {document: {}, cfg, keyFilters: [], G: {}, playing: () => true, menuActive: () => false, el: () => null, fault: e => { throw e; }};
  mountLights(host); return {host, got, rx, L: host.G.ultraLights};
}
const wait = ms => new Promise(r => setTimeout(r, ms));
test('window.ultraLights.set and release: solid, a limiter flash, unknown colours refused, let go', async () => {
  const {got, rx, L} = await rig();
  assert.equal(typeof L, 'function'); assert.equal(typeof L.set, 'function'); assert.equal(typeof L.release, 'function');
  assert.equal(L.set({color: 'pink'}), false); assert.equal(L.set({color: 'red', effect: 'strobe'}), false);
  assert.equal(L.set({color: 'cyan'}), true); await wait(350); assert.equal(got.at(-1).w, 'cyan');
  got.length = 0; assert.equal(L.set({color: 'red', effect: 'flash', ms: 1500}), true); await wait(1600);
  const words = got.map(g => g.w).filter((w, i, a) => w !== a[i - 1]);
  assert.ok(words.includes('red') && words.includes('off'), 'the flash goes red and off: ' + words.join(' '));
  assert.ok(words.length >= 3 && words.length <= 7, 'about three changes a second, no more: ' + words.length);
  got.length = 0; L.set({effect: 'breathe'}); await wait(250); assert.equal(got.at(-1).w, 'heartbeat');
  got.length = 0; L.release(); await wait(250); assert.deepEqual(got.map(g => g.w), ['release'], 'release tells the service, then nothing more');
  assert.equal(L('purple', 200), true); await wait(250); assert.equal(got.at(-1).w, 'purple');   // (the older call still works)
  rx.close();
});
test('the player\'s fixed mode holds a game\'s lights off', async () => {
  const {got, rx, host, L} = await rig(); host.lightsLocked = true;
  L.set({color: 'red'}); L.release(); await wait(300); assert.deepEqual(got, []); rx.close();
});

// Settings > Lights driven as the Settings sheet does: each row's step(+1 / -1), the system's lights setter recording the mode
function settingsRig(lights) {
  const S = {lights: {mode: 'auto', level: 'on', color: 'purple', ...lights}}, told = [];
  const sys = {lights: {get: () => S.lights.mode, set: (m, quiet) => { S.lights.level = m === 'off' ? 'off' : 'on'; if (m !== 'off') S.lights.mode = m; told.push(m); return true; }, names: {}}};
  const rows = {}; let saves = 0;
  const k = {S, sys: () => sys, draw() {}, changed() { saves++; }, row: (label, o) => (rows[label] = o), info: () => null, sub: (l, page, val) => ({l, page, val}), choice() {}};
  const sec = section(k), page = sec.page(); page.rows(); const R = name => rows[name];
  return {S, told, R, sec, saves: () => saves};
}
test('Settings > Lights: on and off, effects and colour all reach the service\'s mode and level', () => {
  const {S, told, R, sec, saves} = settingsRig();
  assert.deepEqual(Object.keys(sec.row()), ['l', 'page', 'val']); assert.equal(sec.row().val(), 'Follow the game');
  assert.equal(R('Lights').val(), 'On');
  R('Lights').step(1); assert.equal(S.lights.level, 'off'); assert.equal(R('Lights').val(), 'Off'); assert.equal(sec.row().val(), 'Off');
  R('Lights').step(1); assert.equal(S.lights.level, 'on'); assert.equal(S.lights.mode, 'auto');
  R('Effect').step(1); assert.equal(S.lights.mode, 'purple', 'Solid shows the kept colour'); assert.equal(R('Effect').val(), 'Solid');
  R('Effect').step(1); assert.equal(S.lights.mode, 'heartbeat'); assert.equal(R('Effect').val(), 'Breathe');
  R('Effect').step(1); assert.equal(S.lights.mode, 'rainbow');
  R('Effect').step(1); assert.equal(S.lights.mode, 'battery');
  R('Effect').step(1); assert.equal(S.lights.mode, 'auto', 'round to Follow the game');
  assert.match(R('Colour').val(), /for Solid/);
  R('Colour').step(1); assert.equal(S.lights.mode, 'red', 'a colour makes the effect Solid'); assert.equal(S.lights.color, 'red'); assert.equal(R('Colour').val(), 'Red');
  R('Colour').step(-1); R('Colour').step(-1); assert.equal(S.lights.mode, 'white', 'back past the first colour');
  R('Effect').step(1); R('Effect').step(-1); assert.equal(S.lights.mode, 'white', 'the colour is kept through other effects');
  R('Lights').step(1); R('Lights').step(1); assert.equal(S.lights.level, 'on'); assert.equal(S.lights.mode, 'white');
  assert.equal(R('Brightness'), undefined, 'the sticks have no levels (23 Dec)');
  assert.ok(saves() >= 12, 'every change is saved (the service reads the level from settings.json)'); assert.ok(told.length >= 12);
});
test('the middle button\'s Off and an old settings file read right', () => {
  assert.deepEqual(partsOf({lights: {mode: 'off', level: 'on'}}), {on: false, effect: 'auto', color: 'purple'});
  assert.deepEqual(partsOf({lights: {mode: 'cyan', level: 'low'}}), {on: true, effect: 'solid', color: 'cyan'});
  assert.deepEqual(partsOf({}), {on: false, effect: 'auto', color: 'purple'});
  const {S, R} = settingsRig({mode: 'off'}); R('Lights').step(1); assert.equal(S.lights.mode, 'auto', 'On from the button\'s Off follows the game again');
});
test('a new console starts with the lights off; what an owner had saved stays (25 Dec)', async () => {
  const {DEFAULTS} = await import('./ultra_settings.mjs'); assert.equal(DEFAULTS.lights.level, 'off');
  assert.equal(levelOf(undefined), 'off'); assert.equal(levelOf({mode: 'auto'}), 'off'); assert.equal(levelOf({mode: 'auto', level: 'on'}), 'on'); assert.equal(levelOf({mode: 'red', level: 'off'}), 'off'); assert.equal(levelOf({mode: 'cyan'}), 'on', 'a light chosen before there was a level');
  const fs = await import('node:fs'), s = fs.readFileSync(import.meta.dirname + '/ultra_system.mjs', 'utf8'); assert.match(s, /e === 'plugged'\) \{ if \(SET && SET\.isDark && SET\.isDark\(\)\) SET\.wake\(\);[^\n]*\n\s*batteryCard\('charging'/, 'a charger that goes in shows the charging card, a dark screen too'); });
