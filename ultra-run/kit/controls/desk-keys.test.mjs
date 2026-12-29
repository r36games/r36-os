// Checked-against: controls/index.mjs (KEYS_DESK, KEYS_PAD), card.mjs (KEYCAP). 25 Dec 2026: a kit round once lost createControls({desk}) and a racing game's W was no longer the gas.
// A game's own keys at a computer: they work, the picture names them, and the page's on-screen pad and the console keep the house keys.
import test from 'node:test'; import assert from 'node:assert/strict'; const hear = {}; let ultra = false;
globalThis.window = {addEventListener: (n, f) => { (hear[n] ||= []).push(f); }, innerWidth: 1280, innerHeight: 800, location: {search: ''}, localStorage: {getItem: () => null, setItem() {}}, get ULTRA() { return ultra || undefined; }}; Object.defineProperty(globalThis, 'navigator', {value: {getGamepads: () => []}, configurable: true});
const {createControls} = await import('./index.mjs'), {setCaps, listRows} = await import('./card.mjs');
const make = o => { for (const k in hear) delete hear[k]; return createControls({type: 'drive', words: {gas: 'Gas', brake: 'Brake'}, pads: () => [], gap: () => false, ...o}); };
const gas = (C, key, more = {}) => { const e = {key, repeat: false, isTrusted: true, timeStamp: 0, ...more}; for (const f of hear.keydown) f(e); C.frame(.016); const on = C.down('gas'); for (const f of hear.keyup) f(e); C.frame(.016); return on; };
const DESK = {w: 'A', s: 'B'}, first = C => { C.frame(.016); C.frame(.016); return C; };
test('W is the gas where the game says so, and is not where it does not', () => { assert.equal(gas(first(make({desk: DESK})), 'w'), true); assert.equal(gas(first(make({})), 'w'), false); });
test('the page\'s on-screen pad and the console keep the house keys', () => { assert.equal(gas(first(make({desk: DESK})), 'w', {__r36: true}), false); ultra = true; assert.equal(gas(first(make({desk: DESK})), 'w'), false); ultra = false; });
test('the picture names the game\'s own keys', () => { setCaps({A: 'W'}); assert.deepEqual(listRows([{b: ['A'], text: 'Gas'}], 'keys')[0].k, ['W']); });
