// Checked-against: kit/keyboard/index.mjs (the key handling), ultra_menu.mjs mountKeyboard and ultra-run.mjs PADB (the key
// each pad button arrives as; B, R1 and R2 are all a space told apart by the pad's last press). 16 Dec 2026.
// No screen: the pure keyboard, then the console's door driven by pad presses the way a player does it.
//   node --test ultra-run/kit/keyboard/keyboard.test.mjs   (tools/release-build.sh runs it)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createKeyboard, drawKeyboard, legend, PAGES, CYCLE} from './index.mjs';
import {mountKeyboard} from '../../ultra_menu.mjs';

const go = (k, ...ds) => ds.forEach(d => k.move(d));
test('grid wraps at every edge', () => {
  const k = createKeyboard(); assert.equal(k.row, 1); assert.equal(k.col, 0);
  go(k, 'L'); assert.equal(k.col, PAGES.abc[1].length - 1); go(k, 'R'); assert.equal(k.col, 0);
  go(k, 'U', 'U'); assert.equal(k.row, PAGES.abc.length - 1); go(k, 'D'); assert.equal(k.row, 0);
});
test('A types the key, Y caps, X the symbols page', () => {
  const k = createKeyboard(); k.press(); assert.equal(k.typed, 'q');
  k.toggleCaps(); k.press(); assert.equal(k.typed, 'qQ'); k.toggleCaps(); go(k, 'R'); k.press(); assert.equal(k.typed, 'qQw');
  k.togglePage(); assert.equal(k.page, 'sym'); k.move('L'); k.press(); assert.equal(k.typed, 'qQw!'); k.togglePage(); assert.equal(k.page, 'abc');
});
test('L1/R1 move the cursor and typing inserts at it', () => {
  const k = createKeyboard({value: 'ac'}); k.left(); assert.equal(k.cur, 1); go(k, 'D'); /* row a */ k.press(); assert.equal(k.typed, 'aac');
  k.left(); k.left(); k.left(); assert.equal(k.cur, 0); k.right(); assert.equal(k.cur, 1);
  k.right(); k.right(); k.right(); assert.equal(k.cur, 3);
});
test('B deletes before the cursor, a held B repeats but never cancels, a fresh B on empty cancels', () => {
  const k = createKeyboard({value: 'abc'}); k.left(); k.back(); assert.equal(k.typed, 'ac'); assert.equal(k.cur, 1);
  k.back(true); k.back(true); assert.equal(k.typed, 'c'); assert.equal(k.result, undefined);
  k.right(); k.back(); assert.equal(k.typed, ''); k.back(true); assert.equal(k.result, undefined); k.back(); assert.equal(k.result, null);
});
test('START is done; SELECT shows a password', () => {
  const k = createKeyboard({value: 'pw', mode: 'password'}); assert.ok(k.hidden()); k.toggleShow(); assert.ok(!k.hidden()); k.toggleShow(); assert.ok(k.hidden());
  const n = createKeyboard({value: 'x'}); n.toggleShow(); assert.ok(!n.hidden()); k.done(); assert.equal(k.result, 'pw');
});
test('R2 scroll letters: a->b, z->A, 9->symbol, wrap, left/right, A finishes', () => {
  const k = createKeyboard(); k.toggleScroll(); assert.ok(k.scroll);
  k.move('U'); assert.equal(k.typed, 'a'); assert.equal(k.cur, 0); k.move('U'); assert.equal(k.typed, 'b');
  k.typed = 'z'; k.move('U'); assert.equal(k.typed, 'A');
  k.typed = '9'; k.move('U'); assert.equal(k.typed, CYCLE[CYCLE.indexOf('9') + 1]); assert.ok(!/[a-z0-9]/i.test(k.typed));
  k.typed = CYCLE[CYCLE.length - 1]; k.move('U'); assert.equal(k.typed, 'a'); k.move('D'); assert.equal(k.typed, CYCLE[CYCLE.length - 1]);
  k.typed = 'a'; k.move('R'); assert.equal(k.cur, 1); k.move('U'); assert.equal(k.typed, 'aa'); k.move('L'); assert.equal(k.cur, 0);
  k.press(); assert.equal(k.result, 'aa');
});
test('PIN mode is a digit grid', () => {
  const k = createKeyboard({mode: '123', max: 4}); assert.equal(k.page, 'num'); k.press(); go(k, 'R'); k.press(); go(k, 'D', 'D', 'D'); k.press(); assert.equal(k.typed, '120');
  k.togglePage(); k.toggleCaps(); assert.equal(k.page, 'num'); k.press(); k.press(); assert.equal(k.typed, '1200');
  k.toggleScroll(); assert.equal(k.scroll, false); const h = createKeyboard({mode: '123', secret: true, value: '12', note: 'One sentence.'}); h.toggleShow(); assert.equal(h.hidden(), true); assert.deepEqual(legend(h, x => x), [[['B', 'menu.kb.type'], ['A', 'menu.kb.delete'], ['START', 'menu.kb.done']]], 'what a PIN needs and nothing else');
  const words = []; drawKeyboard(new Proxy({measureText: s => ({width: String(s).length * 12})}, {get: (o, q) => q in o ? o[q] : q === 'fillText' ? s => words.push(String(s)) : () => {}, set: () => true}), h, {W: 640, H: 394, scale: 480 / 720, t: x => x, title: 'PIN'}); assert.ok(words.includes('One sentence.')); assert.ok(!words.some(w => /\/|scroll|grid|show|12/.test(w)), words.join(' | '));
});

// the console's door, pad presses only
const ctx = new Proxy({measureText: s => ({width: String(s).length * 14})}, {get: (t, k) => k in t ? t[k] : () => {}, set: () => true});
let marked = 0, markedAt = 0;
const host = {document: {createElement: () => ({setAttribute() {}, getContext: () => ctx, hidden: true}), body: {appendChild() {}}}, screen: {w: 640, h: 480}, keyFilters: [], cfg: {}, ARG: {}, log() {}, G: {},
  pad: {live: () => true, real: false, recent: (codes, ms) => codes.includes(marked) && Date.now() - markedAt < ms ? marked : 0}};
mountKeyboard(host);
const PADB = {A: ['Enter', 0x131], B: [' ', 0x130], X: ['s', 0x133], Y: ['r', 0x134], L1: ['x', 0x136], R1: ['e', 0x137], R2: ['f', 0x139], SELECT: ['c', 0x13a], START: ['Escape', 0x13b], DUP: ['PageUp', 0x220], DDOWN: ['PageDown', 0x221], DLEFT: ['ArrowLeft', 0x222], DRIGHT: ['ArrowRight', 0x223]};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const send = (type, key) => { for (const f of [...host.keyFilters]) if (f({type, key, repeat: false})) return; };
const pad = async (b, hold = 0) => { const [key, code] = PADB[b]; marked = code; markedAt = Date.now(); send('keydown', key); if (hold) await sleep(hold); else if (key === ' ') await sleep(80); send('keyup', key); await sleep(key === ' ' && hold ? 80 : 0); };
const st = () => host.keyboardState();
test('pad: a Wi-Fi password typed, shown, edited mid-text and given by START', async () => {
  const p = host.keyboard({title: 'PASSWORD FOR HOME', max: 63, mode: 'password'});
  await pad('A'); await pad('Y'); await pad('DRIGHT'); await pad('A'); await pad('Y'); await pad('X'); await pad('DLEFT'); await pad('A');
  assert.equal(st().typed, 'qW!'); assert.ok(st().hide); await pad('SELECT'); assert.ok(!st().hide);
  await pad('L1'); await pad('B'); assert.equal(st().typed, 'q!'); await pad('R1'); assert.equal(st().cur, 2);
  await pad('START'); assert.equal(await p, 'q!');
});
test('pad: held B repeats, B on empty cancels with null', async () => {
  const p = host.keyboard({title: 'NAME', value: 'abcdefghijkl'}); await pad('B', 800); const n = st().typed.length; assert.ok(n >= 1 && n <= 8, 'held B deleted ' + (12 - n));
  while (st().typed) await pad('B'); assert.ok(host.keyboardOpen(), 'emptying the field does not cancel'); await pad('B'); assert.equal(await p, null);
});
test('pad: R2 scroll letters, A finishes', async () => {
  const p = host.keyboard({title: 'CODE'}); await pad('R2'); assert.ok(st().scroll); await pad('DUP'); await pad('DUP'); await pad('DRIGHT'); await pad('DDOWN');
  assert.equal(st().typed, 'b' + CYCLE[CYCLE.length - 1]); await pad('A'); assert.equal(await p, 'b' + CYCLE[CYCLE.length - 1]);
});
test('pad: PIN mode', async () => {
  const p = host.keyboard({title: 'PIN', max: 4, mode: '123'}); await pad('A'); await pad('DDOWN'); await pad('A'); await pad('START'); assert.equal(await p, '14');
});
