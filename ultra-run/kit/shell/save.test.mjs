// Checked-against: kit/shell/ultra-shell.mjs createSave, createSaveSync; ultra_store_client.mjs saveHash/onDisk/adoptNewer. 15 Dec 2026.  node --test kit/shell/save.test.mjs
import {test} from 'node:test'; import assert from 'node:assert/strict';
const box = {}; globalThis.localStorage = {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }, removeItem: k => { delete box[k]; }};
globalThis.window = globalThis.window || {addEventListener() {}, innerWidth: 720, innerHeight: 720};
const {createSave, createSaveSync} = await import('./ultra-shell.mjs');
const load = v => { for (const k in box) delete box[k]; box.g = JSON.stringify({v, data: {coins: 5}}); return createSave({key: 'g', version: 3, defaults: () => ({coins: 0, lives: 3}), migrate: {1: d => ({...d, coins: d.coins * 10}), 2: d => ({...d, lives: 9})}}).data; };
test('a save migrates from its own version, also when that was kept as text', () => { assert.deepEqual(load(3), {coins: 5, lives: 3}); assert.deepEqual(load(2), {coins: 5, lives: 9}); assert.deepEqual(load('2'), {coins: 5, lives: 9}); assert.deepEqual(load(1), {coins: 50, lives: 9}); });
test('a damaged version never hangs the game', {timeout: 3000}, () => { for (const v of [-1e200, -5, 1.5, NaN, null, 'x']) assert.equal(load(v).coins, 50); });
// self-update (15 Dec): the pause line shows only when the store client has a newer signed version; it never installs itself
test('self-update: Update ready only when the store client says so; picking it saves, queues a relaunch, then quits', async () => {
  const { selfUpdate } = await import('./ultra-shell.mjs');
  const asked = [], get = u => { asked.push(u); return Promise.resolve(u.includes('mine') ? {update: true, version: '1.1'} : {ok: true}); };
  assert.deepEqual(selfUpdate({id: 'g'}, false, get).item('Update ready', () => {}, () => {}), []);   // (not on the console: nothing asked)
  const none = selfUpdate({id: 'g'}, true, () => Promise.resolve({update: false})); await none.check(); assert.deepEqual(none.item('x', () => {}, () => {}), []);
  const su = selfUpdate({id: 'g'}, true, get); await su.check(); await new Promise(r => setTimeout(r, 0));
  assert.ok(asked.includes('http://127.0.0.1:8083/store/after-quit?id=g'));   // queued to go on after quit, no relaunch
  const [it] = su.item('Update ready', () => asked.push('save'), () => asked.push('quit')); assert.equal(it.label, 'Update ready');
  it.act(); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(asked.slice(-3), ['save', 'http://127.0.0.1:8083/store/after-quit?id=g&relaunch=1', 'quit']);
});


const {saveHash} = await import('./ultra-shell.mjs'), SC = await import('../../ultra_store_client.mjs');
const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
const wrap = (at, coins) => JSON.stringify({v: 1, at, data: {coins}});
const fresh = () => { for (const k in box) delete box[k]; return createSave({key: 's', defaults: () => ({coins: 0})}); };
test('save sync: the shell and the store client hash a save the same way', () => { for (const s of ['', 'a', wrap(5, 7), 'é漢']) assert.equal(saveHash(s), SC.saveHash(s)); });
test('save sync: a push names the exact save written; quit and 5 idle minutes push only a changed save', async () => {
  const sv = fresh(), seen = []; let t = 0; const F = async u => { seen.push(u); return {json: async () => ({ok: true, queued: true})}; };
  const y = createSaveSync({save: sv, key: 's', id: 'g', fetch: F, now: () => t});
  sv.data.coins = 1; assert.equal(await y.push(), true); assert.equal(y.push(), false);
  assert.ok(seen[0].includes('/store/save-sync?id=g&key=s&push=1&want=' + saveHash(box.s)));
  t = 4 * 60e3; sv.data.coins = 2; assert.equal(y.tick(), false); t = 5 * 60e3; assert.equal(await y.tick(), true);
  y.touch(); sv.data.coins = 3; assert.equal(y.tick(), false); assert.equal(seen.length, 2);
  const off = createSaveSync({save: sv, key: 's', id: 'g', fetch: async () => { throw new Error('offline'); }}); sv.data.coins = 4; assert.equal(await off.push(), true); });
test('save sync: the client waits for that save on disk, and skips (sends nothing) when it never comes', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'savesync-')), f = path.join(d, 'localStorage.json'), v = wrap(9, 4);
  fs.writeFileSync(f, JSON.stringify({s: wrap(1, 1)}));
  const late = SC.onDisk(f, 's', SC.saveHash(v), 3000, 20); setTimeout(() => fs.writeFileSync(f, JSON.stringify({s: v})), 300);
  const t0 = Date.now(); assert.equal(await late, true); assert.ok(Date.now() - t0 >= 250, 'not before the write');
  assert.equal(await SC.onDisk(f, 's', SC.saveHash(wrap(10, 5)), 300, 20), false);
  assert.equal(await SC.onDisk(path.join(d, 'none.json'), 's', 'x', 100, 20), false); });
test('save sync: before load, a newer cloud copy is taken and this one kept as -bak', () => {
  const mine = {s: wrap(5, 3), other: 'x'}; assert.deepEqual(SC.adoptNewer(mine, {s: wrap(9, 9), 's-bak': wrap(1, 1), other: 'y'}), {took: ['s'], kept: []});
  assert.equal(mine.s, wrap(9, 9)); assert.equal(mine['s-bak'], wrap(5, 3)); assert.equal(mine.other, 'x');
  const none = {}; assert.deepEqual(SC.adoptNewer(none, {s: wrap(2, 7)}).took, ['s']); assert.deepEqual(none, {s: wrap(2, 7)}); });
test('save sync: a newer local save stays, the older cloud copy is kept as -bak; equal or none changes nothing', () => {
  const mine = {s: wrap(5, 3)}; assert.deepEqual(SC.adoptNewer(mine, {s: wrap(1, 9)}), {took: [], kept: ['s']}); assert.deepEqual(mine, {s: wrap(5, 3), 's-bak': wrap(1, 9)});
  assert.deepEqual(SC.adoptNewer(mine, {s: wrap(1, 9)}), {took: [], kept: []});
  const same = {s: wrap(5, 3)}; assert.deepEqual(SC.adoptNewer(same, {s: wrap(5, 9)}), {took: [], kept: []}); assert.deepEqual(SC.adoptNewer(same, null), {took: [], kept: []});
  assert.deepEqual(SC.adoptNewer(same, {s: 'junk'}), {took: [], kept: []}); assert.deepEqual(same, {s: wrap(5, 3)}); });
