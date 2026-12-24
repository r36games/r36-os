// (18 Dec) layout.card_at shows the controls card in QA runs (?qa, ?save), where the gate's controls and prompts checks look
// for it; without it a QA run still skips the card. createIntro is the kit's (controls/card.mjs).
import test from 'node:test'; import assert from 'node:assert/strict';
import {createIntro} from './card.mjs';
const fakeWin = (search) => ({location: {search}, localStorage: {getItem: () => '0', setItem() {}}, addEventListener() {}, ULTRA: 1,
  document: {createElement: () => ({setAttribute() {}, getContext: () => null, hidden: false}), body: {appendChild() {}, lastChild: null}}});
const C = {cardRows: () => [], flush() {}};
const start = (search, o) => createIntro(C, o, {win: fakeWin(search), cfg: () => ({}), held: () => false}).start();
test('card_at shows the card in a QA run', () => { assert.equal(!!start('?qa=1', {cardAt: 0}), true); assert.equal(!!start('?save=p1', {cardAt: 0}), true); });
test('a QA run with no card_at still skips it', () => { assert.equal(!!start('?qa=1', {}), false); });
test('?card=0 still turns it off', () => { assert.equal(!!start('?qa=1&card=0', {cardAt: 0}), false); });
test('a normal run shows it either way', () => { assert.equal(!!start('', {}), true); });
