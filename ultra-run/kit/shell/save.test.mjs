// Checked-against: kit/shell/ultra-shell.mjs createSave. 26 Dec 2026.  node --test kit/shell/save.test.mjs
import {readFileSync} from 'node:fs';
import {test} from 'node:test'; import assert from 'node:assert/strict';
const box = {}; globalThis.localStorage = {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }, removeItem: k => { delete box[k]; }};
globalThis.window = globalThis.window || {addEventListener() {}, innerWidth: 720, innerHeight: 720};
const {createSave} = await import('./ultra-shell.mjs');
const load = v => { for (const k in box) delete box[k]; box.g = JSON.stringify({v, data: {coins: 5}}); return createSave({key: 'g', version: 3, defaults: () => ({coins: 0, lives: 3}), migrate: {1: d => ({...d, coins: d.coins * 10}), 2: d => ({...d, lives: 9})}}).data; };
test('a save migrates from its own version, also when that was kept as text', () => { assert.deepEqual(load(3), {coins: 5, lives: 3}); assert.deepEqual(load(2), {coins: 5, lives: 9}); assert.deepEqual(load('2'), {coins: 5, lives: 9}); assert.deepEqual(load(1), {coins: 50, lives: 9}); });
// 25 Dec 2026: a game moved its own save into the shell, and the version that was out could no longer open it
test('flat: a save of the game\'s own stays the way the game wrote it, so the version that is out still opens it; ours reads it back, versions and all', () => { for (const k in box) delete box[k]; const live = () => JSON.parse(box.own), opt = {key: 'own', version: 2, defaults: () => ({stars: 0, v: 0, data: null, car: 'red'}), migrate: {1: d => ({...d, car: 'blue'})}, flat: true};
  box.own = JSON.stringify({stars: 7, v: 4, data: {laps: 3}}); let s = createSave({...opt, version: 1, migrate: {}}); assert.deepEqual(s.data, {stars: 7, v: 4, data: {laps: 3}, car: 'red'}, 'its own v and data are its own'); s.data.stars = 8; assert.ok(s.write()); assert.equal(live().stars, 8); assert.equal(live().v, 4); assert.deepEqual(live().data, {laps: 3}); assert.equal(live()._r36.v, 1);
  s = createSave(opt); assert.equal(s.data.car, 'blue', 'from version 1 to 2'); assert.equal(s.data.stars, 8); assert.ok(!('_r36' in s.data)); s.write(); s = createSave(opt); assert.equal(s.data.car, 'blue'); assert.equal(live()._r36.v, 2);
  s.data.car = 'gold'; s.write(); assert.equal(createSave(opt).data.car, 'gold', 'not moved up twice'); box.own = '{broken'; assert.equal(createSave(opt).data.car, 'blue', 'the copy beside it opens too');
  assert.deepEqual(createSave({...opt, flat: false}).data.stars, 8, 'a shell without the word reads it as well'); box.w = JSON.stringify({v: 1, at: 5, data: {stars: 2}}); assert.equal(createSave({...opt, key: 'w'}).data.stars, 2, 'and one written in our shape is taken over'); });
test('a damaged version never hangs the game', {timeout: 3000}, () => { for (const v of [-1e200, -5, 1.5, NaN, null, 'x']) assert.equal(load(v).coins, 50); });
// updates (25 Dec): the console looks, loads and asks at its own menu; nothing a game carries does
test('no update code in a game: the shell asks the store for none and offers none', () => { const src = readFileSync(new URL('./ultra-shell.mjs', import.meta.url), 'utf8'); assert.ok(!/after-quit|store\/mine|selfUpdate|updateReady/.test(src)); });
