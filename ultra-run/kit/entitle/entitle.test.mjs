// Checked-against: kit/entitle/index.mjs (13 Dec 2026). node --test entitle.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
const mem = new Map(); globalThis.localStorage = {getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v))};
const {createEntitlement} = await import('./index.mjs');
const L = {location: {search: ''}};
test('no premium block: everything open', () => { const e = createEntitlement({manifest: {}, G: L}); assert.equal(e.full, true); assert.equal(e.online, true); assert.equal(e.freeLimit, null); });
test('premium not owned: free part only, cached answer kept offline', () => { mem.clear(); const m = {premium: {sku: 'x-full', free: '10min'}};
  assert.equal(createEntitlement({manifest: m, G: L}).freeLimit, '10min');
  assert.equal(createEntitlement({manifest: m, G: {...L, ultraStore: {owns: () => true}}}).full, true);
  assert.equal(createEntitlement({manifest: m, G: L}).full, true, 'offline after a yes'); });
// the card's words come from lang/ through ultraT (kit/shell/strings.mjs); the test reads them in English
const EN = (await import('../../lang/en.mjs')).default;
test('kid card never names a store', () => { const c = createEntitlement({manifest: {premium: {sku: 'y'}}, player: {kid: true}, G: {...L, ultraT: id => EN[id] ?? id}}).card(); assert.ok(!/STORE/i.test(c.lines.join(' '))); assert.deepEqual(c.lines, ['That is the end of the free part.']); });
test('qa force', () => { assert.equal(createEntitlement({manifest: {premium: {sku: 'z'}}, G: {location: {search: '?qa&owned=1'}}}).full, true); });
