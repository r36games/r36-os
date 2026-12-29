// Checked-against: ultra_play.mjs (fileEnd, logTail), ultra_store_client.mjs (checkin, faultsOf). 26 Dec 2026.
// A LONG LOG COSTS NOTHING. On a real Ultra the Store read /opt/r36/log.txt whole, once for every game, at each look for something new: free memory fell from 547 to 32 MB and the kernel ended the Store at 692 MB.
//   node --test ultra-run/ultra_log_end.test.mjs
import './own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {fileEnd, logTail} from './ultra_play.mjs';
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'log-end-')), F = path.join(T, 'log.txt'), line = 'x'.repeat(1023) + '\n', END = 'game-a FAULT one\nthe last line\n';
{ const h = fs.openSync(F, 'w'), mb = Buffer.from(line.repeat(1024)); for (let i = 0; i < 60; i++) fs.writeSync(h, mb); fs.writeSync(h, END); fs.closeSync(h); }
test('the end of a 60 MB log, twenty times, without the log in memory', () => { const before = process.memoryUsage().rss; let most = 0;
  for (let i = 0; i < 20; i++) { const t = fileEnd(F, 400000); assert.equal(t.length, 400000); assert.ok(t.endsWith(END)); most = Math.max(most, process.memoryUsage().rss - before); }
  assert.ok(most < 40e6, 'it took ' + Math.round(most / 1e6) + ' MB'); });
test('a file shorter than asked comes whole, an empty one is empty, a missing one is an error the callers expect', () => { const s = path.join(T, 's'); fs.writeFileSync(s, 'abc'); assert.equal(fileEnd(s, 100), 'abc'); fs.writeFileSync(s, ''); assert.equal(fileEnd(s, 100), ''); assert.throws(() => fileEnd(path.join(T, 'none'), 9)); });
test('a crash report has the same end of the log as before', () => { const was = process.env.ULTRA_LOG; process.env.ULTRA_LOG = F; try { assert.equal(logTail({HERE: T}, 6000), fs.readFileSync(F, 'utf8').slice(-6000)); } finally { if (was == null) delete process.env.ULTRA_LOG; else process.env.ULTRA_LOG = was; } });
test('the Store reads the end once for all its games', () => { const s = fs.readFileSync(new URL('./ultra_store_client.mjs', import.meta.url), 'utf8'), f = s.slice(s.indexOf('function faultsOf('), s.indexOf('function faultsOf(') + 1200); assert.match(f, /had\[f\] \?\?= fileEnd\(f, 400000\)/); assert.doesNotMatch(f.slice(0, f.indexOf('return d;')), /readFileSync/); assert.match(s, /faultsOf\(g, log\)/); });
test.after(() => { for (const n of fs.readdirSync(T)) fs.unlinkSync(path.join(T, n)); fs.rmdirSync(T); });
