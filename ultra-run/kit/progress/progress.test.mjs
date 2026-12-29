// Checked-against: kit/progress/index.mjs (13 Dec 2026). node --test progress.test.mjs
import '../../own_tmp.mjs'; import test from 'node:test'; import assert from 'node:assert/strict';
const mem = new Map(); globalThis.localStorage = {getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k)};
const {createProgress, checkDefs} = await import('./index.mjs');
const M = {version: '1.0.0', achievements: [{id: 'first', name: 'First'}, {id: 'ten', name: 'Ten', goal: 10}, {id: 'hid', name: 'Hidden', secret: true}], boards: [{id: 'lap', name: 'Lap', unit: 'time', order: 'asc'}]};
const G = s => ({location: {search: s || ''}});
test('defs check', () => { assert.deepEqual(checkDefs(M), []); assert.ok(checkDefs({achievements: [{id: 'A B', name: 'x'}]}).length); assert.ok(checkDefs({boards: [{id: 'b', name: 'b', unit: 'x', order: 'asc'}]}).length); });
test('unlock once, step to goal, secret hidden', () => { mem.clear(); const got = []; const p = createProgress({game: 'g', manifest: M, G: G(), onUnlock: a => got.push(a.id)});
  assert.equal(p.unlock('first'), true); assert.equal(p.unlock('first'), false); for (let i = 0; i < 9; i++) p.step('ten'); assert.equal(p.list()[1].got, false); p.step('ten'); assert.equal(p.list()[1].got, true);
  assert.deepEqual(got, ['first', 'ten']); assert.equal(p.list()[2].name, '???'); assert.deepEqual(p.count(), {got: 2, of: 3}); });
test('board keeps best first, refuses NaN, survives reload and a corrupt primary', () => { mem.clear(); let p = createProgress({game: 'g', manifest: M, player: {profile: 'SAM'}, G: G()});
  p.submit('lap', 70); assert.equal(p.submit('lap', 61.5), 0); assert.equal(p.submit('lap', NaN), -1); p.unlock('first');
  mem.set('ultra-progress-g', '{broken'); p = createProgress({game: 'g', manifest: M, G: G()}); assert.equal(p.top('lap')[0].v, 61.5); assert.equal(p.top('lap')[0].who, 'SAM'); });
test('QA never unlocks unless it opts in; outbox flushes to the console', async () => { mem.clear(); const q = createProgress({game: 'g', manifest: M, G: G('?qa')}); assert.equal(q.unlock('first'), false);
  const sent = []; const p = createProgress({game: 'g', manifest: M, G: {location: {search: ''}, ultraProgress: {send: b => { sent.push(...b); return true; }}}}); p.unlock('first'); assert.equal(await p.flush(), 1); assert.equal(p.outbox.length, 0); assert.equal(sent[0].k, 'ach'); });

// ---- the site door (ultra_account.mjs progressApi) against a fake site ----
import {mkdtempSync, writeFileSync as wf} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'uprog-')); process.env.ULTRA_ACCOUNT_FILE = join(dir, '_account.json');
const acct = kind => wf(process.env.ULTRA_ACCOUNT_FILE, JSON.stringify({base: 'http://site', device: 'DEV', player: 'PL', profileName: 'MIA', profileKind: kind}));
const {progressApi} = await import('../../ultra_account.mjs'); const {PoseTape} = await import('../replay/index.mjs');
function site(mode = {}) { const S = {posts: [], calls: 0}; S.fetch = async (url, o) => { S.calls++;
  if (mode.offline) throw new TypeError('fetch failed'); if (mode.off) return new Response('{}', {status: 404});
  const u = new URL(url); assert.equal(o.headers.authorization, 'Bearer DEV');
  if (u.pathname === '/api/account/score.json') { const b = JSON.parse(o.body); S.posts.push(b); return Response.json({ok: true, best: b.score, rank: 1}); }
  if (u.pathname === '/api/account/board.json') { S.boardQ = u.search; return Response.json({game: 'g', board: u.searchParams.get('board'), period: 'all', week: '', rows: [
    {rank: 1, id: '111111111111', player: '111111111111', name: 'X', score: 40, at: 1, ghost: false}, {rank: 2, id: 'abcdef012345', player: 'abcdef012345', name: 'Y', score: 50, at: 1, ghost: true}]}); }
  if (u.pathname === '/api/account/ghost.json') { S.ghostQ = u.search; return Response.json({game: 'g', board: u.searchParams.get('board'), player: u.searchParams.get('player'), score: 50, ghost: S.ghost}); } return new Response('{}', {status: 404}); }; return S; }
const gameWith = (U, s = '') => createProgress({game: 'g', manifest: M, player: {profile: 'MIA'}, G: {location: {search: s}, ultraProgress: U, setTimeout: () => 0}});
test('send: achievements ride with the score, dropped only after the site confirms', async () => { mem.clear(); acct('adult'); const S = site(); const U = progressApi({fetch: S.fetch});
  const p = gameWith(U); p.unlock('first'); p.submit('lap', 61.5); assert.equal(p.outbox.length, 2);
  assert.equal(await p.flush(), 2); assert.equal(p.outbox.length, 0); assert.deepEqual(S.posts, [{game: 'g', board: 'lap', order: 'asc', score: 61.5, achievements: ['first']}]);
  p.step('ten', 10); await p.flush(); assert.deepEqual(S.posts[1], {game: 'g', board: 'lap', order: 'asc', score: 61.5, achievements: ['ten']}, 'alone: rides with the best the site took'); });
test('achievements with no score ever sent are held', async () => { mem.clear(); acct('adult'); const {rmSync} = await import('node:fs'); rmSync(join(dir, '_progress_sent.json'), {force: true});
  const S = site(); const p = gameWith(progressApi({fetch: S.fetch})); p.unlock('first'); assert.equal(await p.flush(), 0); assert.equal(p.outbox.length, 1); assert.equal(S.calls, 0); });
test('a 404 door is quiet, keeps the outbox and waits 30 minutes', async () => { mem.clear(); acct('adult'); let t = 1e6; const S = site({off: true}); const U = progressApi({fetch: S.fetch, now: () => t});
  const p = gameWith(U); p.submit('lap', 70); assert.equal(await p.flush(), 0); assert.equal(p.outbox.length, 1); assert.equal(S.calls, 1);
  await p.flush(); assert.equal(S.calls, 1, 'not retried inside 30 minutes'); t += 31 * 60e3; await p.flush(); assert.equal(S.calls, 2); });
test('offline keeps the outbox and backs off', async () => { mem.clear(); acct('adult'); let t = 0; const S = site({offline: true}); const p = gameWith(progressApi({fetch: S.fetch, now: () => t}));
  p.submit('lap', 70); assert.equal(await p.flush(), 0); assert.equal(p.outbox.length, 1); await p.flush(); assert.equal(S.calls, 1); t += 6e3; await p.flush(); assert.equal(S.calls, 2); });
test('kid profile: no names in anything sent', async () => { mem.clear(); acct('kid'); const S = site(); const p = gameWith(progressApi({fetch: S.fetch}));
  p.submit('lap', 55); await p.flush(); const raw = JSON.stringify(S.posts); assert.ok(!/MIA|name|who|profile/i.test(raw), raw); });
test('ghost: sent with a best, capped, and fetched back as a PoseTape', async () => { mem.clear(); acct('adult'); const S = site(); const U = progressApi({fetch: S.fetch});
  const tape = new PoseTape({capacity: 30000, fields: ['x'], linear: ['x']}); for (let i = 0; i < 30000; i++) tape.record({x: i * 1.0001});
  const p = gameWith(U); p.submit('lap', 50, {ghost: tape}); await p.flush(); const g = S.posts.at(-1).ghost; assert.ok(g && g.length <= 192 * 1024);
  S.ghost = g; const back = await p.ghost('lap'); assert.ok(back instanceof PoseTape); assert.match(S.boardQ, /board=lap.*period=all&order=asc/); assert.match(S.ghostQ, /player=abcdef012345&board=lap/); assert.equal(back.at(0).x, 0); assert.ok(back.len > 1000); });
