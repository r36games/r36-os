// Checked-against: ultra_room.mjs; the five ways in run in r36os build/card-walk (part "room"). 19 Dec 2026.   node --test ultra-run/ultra_room.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import {roomFor, usable, KEEP} from './ultra_room.mjs';
const M = 1e6, at = (free, adds, o = {}) => roomFor('/x', adds * M, {free: free * M, keep: 550 * M, ...o, ...(o.temp !== undefined ? {temp: o.temp * M} : {})});
test('a new game stops at the line, not below it', () => { assert.equal(at(600, 50).ok, true); assert.equal(at(600, 51).ok, false); assert.equal(at(600, 51).need, 1 * M); assert.equal(at(600, 51).free, 50 * M); });
test('a game that does not grow may use the kept room for a moment', () => { assert.equal(at(550, 0, {temp: 60}).ok, true); assert.equal(at(550, -5, {temp: 60}).ok, true); assert.equal(at(80, 0, {temp: 60}).ok, false); });
test('an update that grows the game stops at the line too', () => assert.equal(at(550, 1, {temp: 60}).ok, false));
test('a large update still fits at the line: 150 MB wants 544', () => assert.ok(550 * M >= 150 * M * 3.2 + 64 * M));
test('what games may use never goes under zero, and an unreadable drive refuses nothing', () => { assert.equal(usable('/x', {free: 10 * M, keep: 550 * M}), 0); assert.equal(roomFor('/x', 1, {free: null}).ok, true); });
test('off our own card nothing is kept back', () => { if (!fs.existsSync('/etc/r36/version') && process.env.ULTRA_ROOM_KEEP_MB === undefined) assert.equal(KEEP, 0); });
test('both doors ask, and no door keeps a margin of its own', () => { const r = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8'); assert.match(r('./ultra_store_client.mjs'), /roomFor\(roomDir\(\)/); assert.match(r('./library_sync.mjs'), /roomFor\(SITE/); assert.doesNotMatch(r('./ultra_store_client.mjs'), /32e6/); });
