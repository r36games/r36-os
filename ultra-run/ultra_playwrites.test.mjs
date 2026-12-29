// Checked-against: ultra_later.test.mjs (the frame loop and the report only), tools/play-writes/spy.cjs (the same over a real game). 23 Dec 2026.
// Nothing that runs by itself in the middle of a game writes, waits for the card or renames on the game's own thread: "running now" (every 5 s) and settings changed in play.
import './own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; import os from 'node:os'; import path from 'node:path';
const sync = []; for (const k of ['writeFileSync', 'appendFileSync', 'writeSync', 'renameSync', 'fsyncSync', 'copyFileSync']) { const f = fs[k]; fs[k] = function (...a) { sync.push(k); return f.apply(this, a); }; } syncBuiltinESMExports();
const {makeLater} = await import('./ultra_later.mjs'), {notePlaying} = await import('./ultra_play.mjs'), {keeper, kept} = await import('./ultra_saves.mjs');
const wait = ms => new Promise(r => setTimeout(r, ms)), box = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
const raw = (st, f) => JSON.parse(fs.readFileSync(path.join(st, f), 'utf8'));

test('running now: no write on the game\'s thread, gone when the game ends, and nothing brings it back', async () => { const st = box(), f = path.join(st, '_playing.json'), L = makeLater(); sync.length = 0; notePlaying(st, 'g', 30, L); assert.deepEqual(sync, []); await L.idle(); assert.equal(raw(st, '_playing.json').fps, 30);
  notePlaying(st, 'g', 31, L); notePlaying(st, null, 0, L); await wait(60); L.atExit(); assert.equal(fs.existsSync(f), false); assert.equal(fs.existsSync(f + '.tmp'), false); });

test('a setting changed in play: the same two files, off the game\'s thread, the newest wins; at the end, at once', async () => { const st = box(), f = path.join(st, 'settings.json'); fs.writeFileSync(f, '{"v":0}'); const K = keeper(f); sync.length = 0; K.soon('{"v":1}'); K.soon('{"v":2}'); K.soon('{"v":3}'); while (K.busy) await wait(5);
  assert.deepEqual(sync, []); assert.equal(kept(f).v, 3); assert.equal(raw(st, 'settings.json.prev').v, 1);
  for (let i = 0; i < 20; i++) { K.soon('{"v":"old"}'); if (i % 3) await wait(i % 4); K.now(`{"v":${i}}`); await wait(12); assert.equal(kept(f).v, i, 'one on its way did not come after it'); }
  fs.writeFileSync(f, '{"v'); K.soon('{"v":9}'); while (K.busy) await wait(5); assert.equal(kept(f).v, 9); assert.ok(raw(st, 'settings.json.prev').v !== undefined, 'a damaged file is not kept as the one before'); });
