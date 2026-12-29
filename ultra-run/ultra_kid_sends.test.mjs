// Checked-against: ultra_play.mjs (endPlay, toSend, pendingCrashAsk, answerCrash), ultra_store_client.mjs (sendPlay, status, checkin), ultra_account.mjs (cloudApi playing), settings/profiles.mjs (mayTell),
// ultra_store_inbox.test.mjs (the status post's shape). 25 Dec 2026.
// WHAT LEAVES A CONSOLE ABOUT PLAY: a grown-up's as the switches say; while Kids is on nothing, and no switch opens that. What is the player's own (time played, saves, achievements) is never touched by it.
//   node --test ultra-run/ultra_kid_sends.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'kid-sends-')), GOT = []; let playSays = 200;
const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { const u = q.url.split('?')[0]; GOT.push({u, b: b ? JSON.parse(b) : null}); const c = u === '/api/play' ? playSays : 200;
  r.writeHead(c, {'content-type': c === 404 ? 'text/html' : 'application/json'}); r.end(c === 404 ? '<html>no</html>' : '{"games":[]}'); }); });
await new Promise(r => srv.listen(0, '127.0.0.1', r)); srv.unref(); const URL0 = 'http://127.0.0.1:' + srv.address().port;
let n = 0; process.env.ULTRA_STORE_URL = URL0; process.env.ULTRA_CRASH_URL = URL0 + '/api/crash/'; process.env.ULTRA_PICKED = path.join(T, 'picked'); process.env.ULTRA_ACCOUNT_FILE = path.join(T, 'account.json'); process.env.ULTRA_SETTINGS = path.join(T, 'settings.json');
fs.writeFileSync(process.env.ULTRA_ACCOUNT_FILE, JSON.stringify({base: URL0, device: 'x.y'}));
const PLAY = await import('./ultra_play.mjs'), P = await import('./settings/profiles.mjs'), {makeClient} = await import('./ultra_store_client.mjs'), {cloudApi, progressApi} = await import('./ultra_account.mjs');
const DEV = {device: 'r36-test', platform: '0.3.13'}, KID = 'k1';
/** a console with two players; 'child': Kids is on */
const box = (who, {tell = false, priv = {}} = {}) => { const st = path.join(T, 'st' + ++n); fs.mkdirSync(st); try { fs.unlinkSync(process.env.ULTRA_SETTINGS); } catch {}
  const f = JSON.stringify({list: [{id: 'main', name: 'GROWNUPNAME', colour: '#fff'}, {id: KID, name: 'CHILDNAME', colour: '#fff', ...(tell ? {tell: true} : {})}], active: who === 'child' ? KID : 'main', pin: null, kids: who === 'child'}); for (const c of ['', '.good']) fs.writeFileSync(path.join(st, 'profiles.json' + c), f);
  fs.writeFileSync(path.join(st, 'privacy.json'), JSON.stringify(priv)); return st; };
const sum = (o = {}) => ({version: '1.0', start: Date.now() - 400e3, end: Date.now(), played: 390, how: 'menu', faultList: ['SECRET ERROR TEXT'], error: '', faults: 2, freezes: {n: 0}, fps: {avg: 30}, ...o});
const waits = st => PLAY.queued(st).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
const client = (st, more = {}) => { const root = path.join(st, 'root'), site = path.join(root, 'site'); fs.mkdirSync(path.join(site, 'games'), {recursive: true}); return makeClient({kind: 'ultra', device: 'r36-test', profile: 'ultra', state: st, store: path.join(st, 'store'), site, links: false, release: path.join(st, 'rel'), installedRelease: path.join(st, 'none.json'), ...more}, {log: () => {}, busy: async () => null}); };

test('a grown-up\'s play: one report, how many errors and the day only, no error text, no clock times', () => {
  const st = box('grownup'); PLAY.endPlay(st, 'one', 'One', DEV, sum()); const [r] = waits(st); assert.equal(waits(st).length, 1);
  assert.equal(r.faults, 2); assert.match(r.day, /^\d{4}-\d\d-\d\d$/); for (const k of ['start', 'end', 'crashes', 'error', 'faultList']) assert.ok(!(k in r), k); assert.doesNotMatch(JSON.stringify(r), /SECRET|NAME/); });

test('a child\'s play: nothing is written down to send, not the report, the thumbs, the crash or its question; the time played is kept', () => {
  const st = box('child', {priv: {crashes: true}}); PLAY.endPlay(st, 'one', 'One', DEV, sum()); PLAY.endPlay(st, 'one', 'One', DEV, sum({faults: 0})); PLAY.endPlay(st, 'one', 'One', DEV, sum({faults: 0})); PLAY.endPlay(st, 'one', 'One', DEV, sum({how: 'error'}));
  assert.deepEqual(waits(st), []); assert.equal(PLAY.pendingRating(st), null); assert.ok(!fs.existsSync(path.join(st, '_play', 'rating.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(st, '_plays.json'), 'utf8')).one.secs, 1600, 'the player\'s own play time');
  const s2 = box('child'); PLAY.endPlay(s2, 'one', 'One', DEV, sum({how: 'error'})); assert.ok(!fs.existsSync(path.join(s2, '_play', 'crash-ask.json')), 'a grown-up is not asked later about what a child played'); });

test('the crash question left by a grown-up is never shown to a child, and a child cannot turn it on', () => {
  const st = box('grownup'); PLAY.endPlay(st, 'one', 'One', DEV, sum({how: 'error'})); assert.ok(PLAY.pendingCrashAsk(st)); P.setKids(st, true);
  assert.equal(PLAY.pendingCrashAsk(st), null); assert.equal(PLAY.answerCrash(st, true), false); assert.equal(PLAY.privacy(st).crashes, null);
  P.setKids(st, false); assert.ok(PLAY.pendingCrashAsk(st), 'the grown-up still has it'); });

test('a child whose play reports were turned on before 0.3.14: nothing is written down any more, and what waited goes nowhere', async () => {
  const st = box('child', {tell: true}); PLAY.endPlay(st, 'one', 'One', DEV, sum()); assert.deepEqual(waits(st), []); PLAY.enqueue(st, {kind: 'session', v: 2, who: KID, game: 'one', count: true, played: 1}); PLAY.enqueue(st, {kind: 'session', v: 1, who: KID, game: 'one'}); GOT.length = 0; await client(st).sendPlay(); assert.equal(GOT.length, 0);
  P.setKids(st, false); await client(st).sendPlay(); assert.equal(GOT.filter(x => x.u === '/api/play').length, 0); assert.deepEqual(waits(st), [], 'thrown away unsent once the console is open'); });

test('a grown-up\'s play that still waits when Kids comes back: held, nothing leaves, and it goes when the console is open again', async () => {
  const st = box('grownup'); PLAY.endPlay(st, 'one', 'One', DEV, sum()); assert.equal(waits(st).length, 1); P.setKids(st, true); GOT.length = 0; const c = client(st); await c.sendPlay(); assert.equal(GOT.length, 0); assert.equal(waits(st).length, 1); P.setKids(st, false); await c.sendPlay();
  const p = GOT.filter(x => x.u === '/api/play'); assert.equal(p.length, 1); assert.doesNotMatch(JSON.stringify(p[0].b), /k1|"who"|NAME|SECRET|r36-test|0\.3\.13|20\d\d-/, 'nothing says whose it was, which console or when'); assert.deepEqual(p[0].b, {items: [{kind: 'session', count: true, game: 'one', played: 390, ended: 'menu', faults: 2, freezes: {n: 0}, fps: {avg: 30}}]}); assert.deepEqual(waits(st), []); });

test('the players unreadable, or the switch from before alone: nothing', () => {
  const s2 = box('grownup'); for (const x of ['', '.good']) fs.writeFileSync(path.join(s2, 'profiles.json' + x), '{"kid": true, broken'); assert.equal(P.mayTell(s2), '');
  const s3 = path.join(T, 'alone'); fs.mkdirSync(s3); assert.equal(P.mayTell(s3), 'all'); fs.writeFileSync(process.env.ULTRA_SETTINGS, JSON.stringify({access: {kid: 'on'}})); assert.equal(P.mayTell(s3), ''); fs.unlinkSync(process.env.ULTRA_SETTINGS); });

test('the status post: a child\'s game is never named and "kid" is true; a grown-up\'s only while play reports are on', async () => {
  const say = async (who, o) => { const st = box(who, o); PLAY.notePlaying(st, 'one', 30); GOT.length = 0; await client(st).status(); const b = GOT.find(x => x.u === '/api/account/status.json').b; assert.doesNotMatch(JSON.stringify(b), /NAME|k1/); return b; };
  let b = await say('child'); assert.equal(b.playing, null); assert.equal(b.kid, true); b = await say('child', {tell: true, priv: {reports: true}}); assert.equal(b.playing, null); assert.equal(b.kid, true);
  b = await say('grownup'); assert.equal(b.playing.game, 'one'); assert.ok(!('kid' in b)); b = await say('grownup', {priv: {reports: false}}); assert.equal(b.playing, null); assert.ok(!('kid' in b)); });

test('"what I\'m playing": the same rule', async () => {
  const say = async (who, o) => { const st = box(who, o), A = cloudApi({auth: () => ({base: URL0, token: 't'}), dir: st, retry: false}); GOT.length = 0; const r = A.playing('one'); await new Promise(f => setTimeout(f, 60)); return [r, GOT.filter(x => x.u === '/api/account/playing.json').map(x => x.b)]; };
  assert.deepEqual(await say('child'), [{local: 'off'}, []]); assert.deepEqual(await say('child', {tell: true}), [{local: 'off'}, []]); assert.deepEqual((await say('grownup'))[1], [{game: 'one'}]); assert.deepEqual((await say('grownup', {priv: {reports: false}}))[1], []); });

// ---- a game's own doors: score with ghost, achievements, counters, the save in the account ----
const calls = () => GOT.filter(x => x.u.startsWith('/api/account/')).map(x => x.u.split('/').pop()), wait = ms => new Promise(f => setTimeout(f, ms)), GHOST = 'g'.repeat(40);
const evs = t => [{n: 's1', t, k: 'score', id: 'main', v: 90, game: 'one', order: 'desc', ghost: GHOST}, {n: 'a1', t, k: 'ach', id: 'first', game: 'one'}];
test('with Kids on no score, no ghost and no achievement leaves; it is out of the game\'s outbox for good, so it is not sent later either', async () => { const st = box('grownup'); P.setKids(st, true); const A = progressApi({dir: st}); GOT.length = 0;
  assert.deepEqual(await A.send(evs(Date.now() + 5)), ['s1', 'a1']); assert.deepEqual(calls(), []); assert.deepEqual(await progressApi({dir: box('child')}).send(evs(5)), ['s1', 'a1'], 'since when is not known: not sent'); assert.deepEqual(calls(), []); });
test('a grown-up\'s score that still waits when Kids comes on: it stays in the outbox, and goes when Kids is off', async () => { const st = box('grownup'), t = Date.now() - 60e3; P.setKids(st, true); const A = progressApi({dir: st}); GOT.length = 0; assert.deepEqual(await A.send(evs(t)), []); assert.deepEqual(calls(), []);
  P.setKids(st, false); assert.deepEqual((await A.send(evs(t))).sort(), ['a1', 's1']); assert.deepEqual(calls(), ['score.json']); assert.equal(GOT.at(-1).b.ghost, GHOST); });
test('counters and unlocks: with Kids on nothing is sent and nothing is written down to send; what waited from before waits on', async () => { const st = box('grownup'), A = cloudApi({auth: () => ({base: URL0, token: 't'}), dir: st, retry: false}); GOT.length = 0; assert.deepEqual(A.stat('one', {laps: 2}), {queued: true}); P.setKids(st, true);
  assert.deepEqual(A.stat('one', {laps: 5}, ['first']), {local: true}); await A.flush(); assert.deepEqual(calls(), []); P.setKids(st, false); await A.flush(); assert.deepEqual(calls(), ['stat.json']); assert.deepEqual(GOT.at(-1).b, {game: 'one', counters: {laps: 2}, unlock: []}); });
test('the save in the account: with Kids on it stays on the console, an older one from the account does not come over it, and the next save after Kids is off takes it along', async () => { const st = box('grownup'), auth = () => ({base: URL0, token: 't'}), A = cloudApi({auth, dir: st, retry: false}); P.setKids(st, true); GOT.length = 0;
  assert.deepEqual(A.save('one', 'made with Kids on'), {local: 'kids'}); await A.flush(); await wait(60); assert.deepEqual(calls(), []); assert.doesNotMatch(fs.readFileSync(path.join(st, '_cloud_queue.json'), 'utf8'), /made with/);
  P.setKids(st, false); const B = cloudApi({auth, dir: st, retry: false, fetch: async (u, o) => String(u).includes('save.json?') ? new Response(JSON.stringify({version: 7, data: 'older, from the other console'})) : fetch(u, o)}); assert.equal(await B.load('one'), null, 'what is here is newer'); assert.deepEqual(B.save('one', 'the next one'), {queued: true}); await B.flush(); assert.deepEqual(GOT.filter(x => x.u.endsWith('/save.json') && x.b).map(x => x.b.data), ['the next one']); });
test('with Kids on nothing is ASKED about a game either: not its save, not its boards, not a recorded run; off again, all three are asked', async () => { const st = box('grownup'), A = cloudApi({auth: () => ({base: URL0, token: 't'}), dir: st, retry: false}), B = progressApi({dir: st}), all = async () => { GOT.length = 0; const r = [await A.load('one'), await B.board('one'), await B.ghost('one', '0123456789ab')]; return [r, calls()]; };
  P.setKids(st, true); assert.deepEqual(await all(), [[null, null, null], []]); assert.deepEqual(GOT, [], 'not one word to the site'); P.setKids(st, false); assert.deepEqual((await all())[1], ['save.json', 'board.json', 'ghost.json']); });
test('a game starts: the account hears its name only while Kids is off and play reports are on; the menu coming back is told as before', async () => { const L = await import('./library_sync.mjs'), say = async (st, g) => { GOT.length = 0; await L.tellPlaying(st, g); return GOT.map(x => [x.u.split('/').pop(), x.b]); };
  const st = box('grownup'); assert.deepEqual(await say(st, 'one'), [['playing.json', {game: 'one'}]]); P.setKids(st, true); assert.deepEqual(await say(st, 'one'), []); assert.deepEqual(await say(st, null), [['playing.json', {game: null}]]); assert.deepEqual(await say(box('grownup', {priv: {reports: false}}), 'one'), []);
  const s = fs.readFileSync(path.join(import.meta.dirname, 'ultra-run.mjs'), 'utf8'); assert.match(s, /L\.tellPlaying\(WHODIR/); assert.doesNotMatch(s, /accountApi\(\)/, 'no other way round it'); });
test('nothing to do with other people with Kids on, in the account module itself, so also on a console whose games run without the fence', async () => { const st = box('grownup'), A = cloudApi({auth: () => ({base: URL0, token: 't'}), dir: st, retry: false}), M = await import('./ultra_account.mjs'), keep = fs.readFileSync(process.env.ULTRA_ACCOUNT_FILE, 'utf8');
  const all = async () => { GOT.length = 0; const r = [await A.friends(), await A.invite('f1', 'one', 'ABCD'), await A.rooms(), await A.clearRoom('i1')]; return [r, calls()]; }; P.setKids(st, true); assert.deepEqual(await all(), [[null, {local: 'kids'}, null, false], []]); P.setKids(st, false); assert.deepEqual((await all())[1], ['friends.json', 'room.json', 'rooms.json', 'rooms.json']);
  const pf = path.join(T, 'profiles.json'), set = kids => { for (const c of ['', '.good']) fs.writeFileSync(pf + c, JSON.stringify({list: [{id: 'main', name: 'A', colour: '#fff'}], active: 'main', pin: null, kids})); }; try { fs.writeFileSync(process.env.ULTRA_ACCOUNT_FILE, JSON.stringify({base: URL0, device: 'x.y', player: 'KEY', profileName: 'A'})); set(false); assert.equal(M.forGame().token, 'KEY'); set(true); assert.equal(M.forGame(), null, 'a game\'s own online menu gets no account'); } finally { fs.writeFileSync(process.env.ULTRA_ACCOUNT_FILE, keep); for (const c of ['', '.good', '.haskid']) try { fs.unlinkSync(pf + c); } catch {} } });
test('a whole game with Kids on, start to end, through every door a game has: nothing reaches the site', async () => { const st = box('grownup', {priv: {reports: true}}), A = cloudApi({auth: () => ({base: URL0, token: 't'}), dir: st, retry: false}), B = progressApi({dir: st}); P.setKids(st, true); GOT.length = 0;
  await A.load('one'); A.playing('one'); await B.board('one', 'all', 'main', 'desc'); await B.ghost('one', '0123456789ab'); A.stat('one', {laps: 1}, ['first']); await B.send(evs(Date.now() + 5)); A.save('one', 'x'); await A.flush(); A.playing(null); await wait(80); assert.deepEqual(GOT, []); });
test('Kids is turned off again: an award, a report and the faults of a game from that time are not told then either; what comes after is', async () => { const st = box('grownup', {priv: {reports: true}}), B = progressApi({dir: st}), t0 = Date.now(); P.setKids(st, true); await wait(30); const mid = Date.now(); await wait(30); P.setKids(st, false); await wait(10);
  assert.equal(P.kidsAt(st, mid, mid), true); assert.equal(P.kidsAt(st, t0 - 9e3, t0 - 5e3), false); assert.equal(P.kidsAt(st, t0 - 9e3), true); assert.equal(P.kidsAt(st, Date.now()), false); for (let i = 0; i < 50; i++) { P.setKids(st, true); P.setKids(st, false); } assert.equal(P.kidsAt(st, mid, mid), true, 'the oldest are joined, not forgotten'); await wait(10);
  GOT.length = 0; const kept = evs(mid), after = evs(Date.now()).map(e => ({...e, n: e.n + 'x'})), took = await B.send([...kept, ...after]); assert.deepEqual(kept.filter(e => !took.includes(e.n)), []); const posts = GOT.filter(x => /score/.test(x.u)); assert.equal(posts.length, after.filter(e => e.k === 'score').length); 
  PLAY.endPlay(st, 'one', 'One', DEV, sum({start: t0 - 5e3, end: mid})); PLAY.endPlay(st, 'one', 'One', DEV, sum({start: mid, end: Date.now()})); assert.deepEqual(waits(st), []); PLAY.endPlay(st, 'one', 'One', DEV, sum({start: Date.now(), end: Date.now() + 5e3})); assert.equal(waits(st).length, 1); });
test('nobody takes the reports (404): thrown away at once and not tried again; no answer (5xx): kept', async () => {
  const st = box('grownup'), c = client(st); PLAY.endPlay(st, 'one', 'One', DEV, sum()); playSays = 503; await assert.rejects(c.sendPlay()); assert.equal(waits(st).length, 1); playSays = 404; await c.sendPlay(); assert.deepEqual(waits(st), []); GOT.length = 0; await c.sendPlay(); assert.equal(GOT.length, 0); playSays = 200; });

test('what waited on the card from before is thrown away unsent, and the player\'s own things are not touched', async () => {
  const st = box('grownup'); PLAY.enqueue(st, {kind: 'session', v: 1, device: 'r36-test', game: 'one', start: 1, end: 2, crashes: ['x']}); PLAY.enqueue(st, {kind: 'crash', v: 1, game: 'one'}); PLAY.setPrivacy(st, 'crashes', true);
  const own = {'_plays.json': '{"one":{"last":5,"secs":70}}', '_progress_sent.json': '{"one":{"a":1}}', '_cloud_queue.json': '{"saves":{"one":{"data":"abc"}},"stats":{"one":{"counters":{"wins":3},"unlock":["first"]}}}', 'one/save.json': '{"level":9}'};
  fs.mkdirSync(path.join(st, 'one')); for (const [f, s] of Object.entries(own)) fs.writeFileSync(path.join(st, f), s); GOT.length = 0; await client(st).sendPlay();
  assert.equal(GOT.length, 0); assert.deepEqual(waits(st), []); for (const [f, s] of Object.entries(own)) assert.equal(fs.readFileSync(path.join(st, f), 'utf8'), s, f); });

test('the check-in never counts a game\'s errors where a child lives', async () => {
  const st = box('grownup'), c = client(st); fs.writeFileSync(path.join(st, 'store', 'installed.json'), JSON.stringify({one: {version: '1'}})); GOT.length = 0; await c.checkin(); const b = GOT.find(x => x.u === '/api/checkin').b; for (const g of Object.values(b.installed)) assert.equal(g.faults, 0); assert.doesNotMatch(JSON.stringify(b), /NAME/); });

test('a game\'s errors from a time with Kids on are never counted, also not at the check-in after it; later ones are', async () => { const st = box('grownup', {priv: {reports: true}}), lg = path.join(st, 'run.log'), c = client(st, {logs: [lg]}), say = async () => { GOT.length = 0; await c.checkin(); return GOT.find(x => x.u === '/api/checkin').b.installed.one.faults; }; fs.writeFileSync(path.join(st, 'store', 'installed.json'), JSON.stringify({one: {version: '1'}}));
  const add = () => fs.appendFileSync(lg, '[ultra-run] one FAULT x\n'); add(); assert.equal(await say(), 0, 'from before it was written down'); add(); assert.equal(await say(), 1); P.setKids(st, true); add(); assert.equal(await say(), 0); add(); P.setKids(st, false); await wait(5); assert.equal(await say(), 0, 'played while it was on'); add(); assert.equal(await say(), 1); });
test('no line of the log takes a name from the profiles or from a player nearby', () => {
  const st = box('child'), said = [], was = console.log; console.log = (...a) => said.push(a.join(' ')); try { PLAY.endPlay(st, 'one', 'One', DEV, sum(), {log: (...a) => said.push(a.join(' '))}); P.takeOver(st, (...a) => said.push(a.join(' '))); } finally { console.log = was; }
  assert.doesNotMatch(said.join('\n'), /NAME/); for (const f of ['ultra_people.mjs', 'settings/profiles.mjs', 'ultra_play.mjs']) for (const l of fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8').split('\n')) for (const m of l.matchAll(/\blog\(([^;]*)\)/g)) assert.doesNotMatch(m[1], /\b(m|nb|w|d)\.name\b/, f + ': ' + m[0].slice(0, 90)); });
