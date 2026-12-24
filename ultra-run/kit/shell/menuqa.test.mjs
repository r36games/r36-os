// Checked-against: kit/shell/ultra-shell.mjs qaNote and sh.frame, qa/uqa.mjs (window.uqa when ?uqa=1). 14 Dec 2026.
// node --test kit/shell/menuqa.test.mjs   A shell menu tells behaviour QA when it REALLY changes, never on a dead press.
import {test} from 'node:test'; import assert from 'node:assert/strict';
const box = {};
const any = () => new Proxy(function () {}, {get: (t, k) => k === 'width' ? 10 : k === Symbol.toPrimitive ? () => 0 : any(), apply: () => any(), set: () => true});
const canvas = () => ({width: 1, height: 1, hidden: true, style: {}, setAttribute() {}, getContext: () => any(), addEventListener() {}});
globalThis.localStorage = {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }, removeItem: k => { delete box[k]; }};
globalThis.document = {createElement: canvas, body: {appendChild() {}, lastChild: null}, addEventListener() {}, hidden: false};
const logged = [];
globalThis.window = {addEventListener() {}, innerWidth: 720, innerHeight: 720, uqa: {on: true, event: (n, d) => logged.push({n, ...d})}};
Object.defineProperty(globalThis, "navigator", {value: {getGamepads: () => []}, configurable: true});
globalThis.performance = globalThis.performance || {now: () => Date.now()};
globalThis.requestAnimationFrame = () => 0;
const {createShell} = await import('./ultra-shell.mjs');
test('menu events: one per real change, none for a press that changes nothing', () => {
  const sh = createShell({id: 'menuqa', title: 'T', save: {key: 'menuqa', version: 1, defaults: () => ({})}});
  const menus = () => logged.filter(e => e.n === 'menu');
  sh.frame(); const n0 = menus().length;
  sh.open({title: 'Results', items: [{label: 'Next', act() {}}, {label: 'Replay', act() {}}, {label: 'Title', act() {}}]});
  sh.frame(); assert.equal(menus().length, n0 + 1); assert.equal(menus().at(-1).menu, 'Results');
  for (let i = 0; i < 5; i++) sh.frame();                       // nothing pressed: nothing logged
  assert.equal(menus().length, n0 + 1);
  sh.menu.sel = 2; sh.frame(); assert.equal(menus().length, n0 + 2); assert.equal(menus().at(-1).sel, 2);
  sh.frame(); assert.equal(menus().length, n0 + 2);
  sh.close(); sh.frame(); assert.equal(menus().length, n0 + 3);
});
