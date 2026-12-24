// Every word the kit can ask for is in words.mjs or strings.mjs, and never in both (words.mjs wins). On a console lang/ fills any gap; in a browser nothing does, and the player sees the id.
// Checked-against: tools/i18n_check.mjs (lang/en against lang/es, never the kit's own file) and kit/controls/*.test.mjs (none read the words), 20 Dec 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, existsSync} from 'node:fs';
import {STRINGS as S0, t} from './strings.mjs';
import {WORDS} from './words.mjs';
import {listRows} from '../controls/card.mjs';
const STRINGS = {en: {...S0.en, ...WORDS.en}, es: {...S0.es, ...WORDS.es}};
const KIT = new URL('../', import.meta.url), files = readdirSync(KIT, {recursive: true}).map(f => String(f).replace(/\\/g, '/')).filter(f => f.endsWith('.mjs') && !/test/.test(f));
const asked = new Map(); for (const f of files) for (const m of readFileSync(new URL(f, KIT), 'utf8').matchAll(/['"`](ui\.[\w.]*\w)['"`]/g)) asked.set(m[1], f);
for (const lang of ['en', 'es']) test('every id the kit asks for has its words: ' + lang, () => { assert.ok(asked.size > 30); assert.deepEqual([...asked].filter(([id]) => typeof STRINGS[lang][id] !== 'string' || !STRINGS[lang][id]), []); });
test('no word is in both files', () => { for (const l of ['en', 'es']) assert.deepEqual(Object.keys(WORDS[l]).filter(k => k in S0[l]), [], l); });
test('both languages have the same ids', () => { const ids = l => Object.keys(STRINGS[l]).filter(k => k.startsWith('ui.')).sort(); assert.deepEqual(ids('es'), ids('en')); });
test('the words are the console\'s own', async t2 => { if (!existsSync(new URL('../../lang/en.mjs', import.meta.url))) return t2.skip('no lang/ beside this copy');
  for (const l of ['en', 'es']) { const T = (await import('../../lang/' + l + '.mjs')).default; for (const k in STRINGS[l]) if (k.startsWith('ui.')) assert.equal(STRINGS[l][k], T[k], l + ' ' + k); } });
test('with no language tables, as in a browser, the buttons screen shows words', () => {
  assert.equal(t('ui.ctl.move'), 'Move'); const rows = [{b: ['LS'], text: t('ui.ctl.move')}, {b: ['RS'], text: t('ui.ctl.lookShort')}, {b: ['A'], text: 'Jump'}, {b: ['START'], text: t('ui.ctl.pause')}];
  for (const source of ['keys', 'touch', 'pad']) for (const mouse of [true, false]) { const shown = JSON.stringify(listRows(rows, source, {mouse, drag: true})); assert.ok(!/ui\./.test(shown), source + ' ' + shown); }
});
