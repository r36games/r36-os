// Checked-against: ultra_sync.mjs (makeSync once/poke/start, applyNotes, liveLine), system-design-final.md sec. 5.1, 5.4, 5.5.
// A fake account (queue, ack, safety) and fake store parts; temp folders only. 18 Dec 2026.   node --test ultra-run/ultra_sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {makeSync, applyNotes, liveLine} from './ultra_sync.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function rig({notes = [], safety = [], have = {}, open = '', busyNow = false} = {}) {
  const st = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), calls = {install: [], remove: [], ack: [], pull: [], status: 0, inbox: 0, pass: 0, since: [], tiles: []};
  let rm = {}; const d = {L: {state: st}, log: () => {},
    site: async (p, init = {}) => { if (p.startsWith('/api/account/queue.json')) { calls.since.push(new URL(p, 'http://x').searchParams.get('since')); const n = notes; notes = []; return {status: 200, j: {cursor: 'c' + calls.since.length, notes: n}}; }
      if (p === '/api/account/queue/ack') { calls.ack.push(...JSON.parse(init.body).ids); return {status: 200, j: {ok: true}}; }
      if (p === '/api/account/safety.json') return {status: 200, j: {remove: safety}}; return {status: 404}; },
    status: async () => { calls.status++; }, installed: () => have, busy: async () => busyNow, running: async () => open,
    install: async g => { calls.install.push(g); await sleep(5); have[g] = {version: '2'}; return {ok: true, version: '2'}; },
    remove: async g => { calls.remove.push(g); delete have[g]; return {ok: true}; },
    removing: () => rm, setRemoving: f => { f(rm); }, removePending: async t => { for (const [g, e] of Object.entries(rm)) if (e.at < t) { calls.remove.push(g); delete have[g]; delete rm[g]; } },
    inbox: async () => { calls.inbox++; }, mygames: {pass: async () => { calls.pass++; }, pull: async c => { calls.pull.push(c.id); }}, setTile: (g, v) => calls.tiles.push([g, v && v.phase])};
  return {st, d, calls, S: makeSync(d), rm: () => rm}; }

test('last action wins by time; a note seen twice changes nothing', () => {
  const q = applyNotes({}, [{id: 'n2', op: 'remove', game: 'tank', at: 200}, {id: 'n1', op: 'add', game: 'tank', at: 100}, {id: 'n3', op: 'add', game: 'golf', at: 50}]);
  assert.equal(q.games.tank.op, 'remove'); applyNotes(q, [{id: 'n1', op: 'add', game: 'tank', at: 300}]); assert.equal(q.games.tank.op, 'remove', 'n1 again is the same note');
  applyNotes(q, [{id: 'n4', op: 'add', game: 'tank', at: 400}]); assert.equal(q.games.tank.op, 'add'); });

test('one sync: status, queue applied and acked, installs with the pills, safety removes, the older doors, status again', async () => {
  const {S, calls, st} = rig({notes: [{id: 'a1', op: 'add', game: 'tank', at: 1}, {id: 'a2', op: 'add', game: 'golf', version: '2', at: 2}], safety: [{game: 'bad', why: 'safety'}], have: {golf: {version: '1'}, bad: {version: '1'}}});
  const r = await S.poke('press');
  assert.deepEqual(calls.install.sort(), ['golf', 'tank']); assert.deepEqual(calls.ack, ['a1', 'a2']); assert.deepEqual(r.safety, ['bad']); assert.ok(calls.remove.includes('bad'));
  assert.ok(calls.tiles.some(([g, p]) => g === 'tank' && p === 'downloading'), 'the tile shows the pills'); assert.ok(calls.tiles.some(([g, p]) => g === 'tank' && p == null), 'then the tile is the game');
  assert.equal(calls.status, 2); assert.equal(calls.inbox, 1); assert.equal(calls.pass, 1); assert.equal(JSON.parse(fs.readFileSync(path.join(st, '_sync.json'), 'utf8')).why, 'press');
  await S.poke('press'); assert.deepEqual(calls.since, ['', 'c1'], 'the queue is read from the cursor'); assert.equal(calls.install.length, 2, 'nothing to do the second time'); });

test('a game on screen is staged for Reload; other games wait for the menu (busy)', async () => {
  const a = rig({notes: [{id: 'b1', op: 'add', game: 'tank', at: 1}], open: 'tank'}); await a.S.poke('live'); assert.deepEqual(a.calls.pull, ['tank']); assert.equal(a.calls.install.length, 0);
  const b = rig({notes: [{id: 'b2', op: 'add', game: 'golf', at: 1}], busyNow: true}); const r = await b.S.poke('live'); assert.deepEqual(r.waiting, ['golf']); assert.ok(b.calls.tiles.some(([g, p]) => g === 'golf' && p === 'waiting')); });

test('a remove note shows Removed with Undo, and is done at the next sync', async () => {
  const {S, calls, rm} = rig({notes: [{id: 'r1', op: 'remove', game: 'tank', at: 1}], have: {tank: {version: '1'}}});
  await S.poke('live'); assert.ok(rm().tank, 'marked: Undo until the next sync'); assert.ok(!calls.remove.includes('tank'));
  await sleep(2); await S.poke('timer'); assert.ok(calls.remove.includes('tank'), 'removed at the next sync'); });

test('pokes coalesce: one sync at a time, one more after', async () => {
  const {S, calls} = rig({notes: [{id: 'c1', op: 'add', game: 'tank', at: 1}]}); const p1 = S.poke('live'); S.poke('live'); S.poke('wifi'); await p1;
  assert.equal(calls.since.length, 2, 'the running sync plus one more'); });

test('triggers: Wi-Fi coming up and a computer connecting each start a sync', async () => {
  const {d, calls} = rig(); let net = false; d.network = () => ({ok: net}); d.linkRun = fs.mkdtempSync(path.join(os.tmpdir(), 'link-'));
  const s = makeSync(d).start({every: 3600e3, look: 30}); await sleep(3300); const n0 = calls.since.length; assert.equal(n0, 1, 'the start sync');
  net = true; await sleep(120); assert.equal(calls.since.length, 2, 'Wi-Fi up');
  fs.writeFileSync(path.join(d.linkRun, 'state.json'), JSON.stringify({trusted: true})); await sleep(120); assert.equal(calls.since.length, 3, 'a computer connected'); s.stop(); });

test('the live line: "sync" over the relay pokes; after three failures the long poll takes over', async () => {
  const pokes = []; let made = 0; class FakeWS { constructor(u) { made++; this.u = u; FakeWS.last = this; setTimeout(() => this.onopen && this.onopen(), 5); } close() {} }
  const L = liveLine({url: 'wss://relay.test/live', token: 'tok', device: 'd1', onPoke: w => pokes.push(w), WS: FakeWS}); await sleep(20);
  assert.match(FakeWS.last.u, /device=d1&t=tok/); FakeWS.last.onmessage({data: 'sync'}); FakeWS.last.onmessage({data: JSON.stringify({t: 'sync'})}); FakeWS.last.onmessage({data: 'hello'});
  assert.deepEqual(pokes, ['live', 'live']); L.stop();
  let fb = 0; class Dead { constructor() { setTimeout(() => this.onclose && this.onclose(), 1); } close() {} }
  const L2 = liveLine({url: 'wss://x', token: 't', onPoke: () => {}, WS: Dead, fallback: () => { fb++; return {stop() {}}; }}); await sleep(7000); assert.equal(fb, 1, 'the long poll once, not again and again'); L2.stop(); });
