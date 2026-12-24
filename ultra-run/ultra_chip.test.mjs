// Checked-against: ultra_chip.mjs. 23 Dec 2026. The grade is worked out as the maker's own system does it, the helper is sound Python, and it never sets a voltage.
import test from 'node:test'; import assert from 'node:assert/strict'; import {spawnSync} from 'node:child_process'; import {grade, VOLTS, HELPER, startChip} from './ultra_chip.mjs';
const at = (ring, c = 40) => [{mv: 950, ring: ring - 5000, c}, {mv: 1050, ring: ring + 5000, c}];
test('each of the four grades, and its edges', () => { for (const [r, g] of [[45000, 0], [50000, 0], [50001, 1], [54000, 1], [54001, 2], [60000, 2], [60001, 3], [70000, 3]]) assert.equal(grade(at(r)).grade, g, String(r)); });
test('heat is allowed for as the maker does: a warm ring counts slower', () => { const g = grade(at(52000, 60)); assert.equal(g.ring, 52000 - 20 * 56); });
test('close to an edge is said to be unsure', () => { assert.equal(grade(at(54500)).sure, false); assert.equal(grade(at(57000)).sure, true); });
test('no guess from one side of 1.0 V, or from a ring that never answered', () => { assert.equal(grade([{mv: 1050, ring: 60000, c: 40}]), null); assert.equal(grade([{mv: 950, ring: 0, c: 40}, {mv: 1050, ring: 60000, c: 40}]), null); });
test('a better grade never asks for more voltage', () => { for (const t of Object.values(VOLTS)) for (const row of Object.values(t)) row.reduce((a, b) => { assert.ok(b <= a); return b; }); });
test('the helper is sound Python and writes no voltage', () => { const p = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', 'import ast,sys;ast.parse(sys.stdin.read())'], {input: HELPER, encoding: 'utf8'}); assert.equal(p.status, 0, p.stderr);
  assert.doesNotMatch(HELPER, /wr\([^)]*(microvolts|regulator)/); });
test('order alone starts no helper; a helper that cannot start is a quiet line', async () => { const L = [], log = (...a) => L.push(a.join(' ')); await startChip('order', {log, run: () => assert.fail('started')})();
  const {EventEmitter} = await import('node:events'); const bad = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); setImmediate(() => p.emit('error', new Error('none'))); return p; };
  assert.equal(await startChip('read', {log, run: bad})(), null); assert.ok(L.at(-1).includes('no helper')); });
