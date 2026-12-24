// Checked-against: ultra_people.mjs (makePeople: hello, list, playWith, sendHosted, invites, join), ultra-run.mjs (_netstart.json,
// _hosted.json). Two consoles on 127.0.0.1 with their own ports; temp folders only. 18 Dec 2026.   node --test ultra-run/ultra_people.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import {makePeople, shownName} from './ultra_people.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const p1 = 30000 + Math.floor(Math.random() * 20000), p2 = p1 + 1, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));

test('Play with: nearby people show first; pressing one hosts; the invite reaches them; Join starts their game on the code', async () => {
  const sa = tmp(), sb = tmp(), sent = [];
  const A = makePeople({state: sa, device: () => 'dev-a', name: () => 'Sam Ultra', port: p1, peerPort: p2, every: 100, addrs: () => ['127.0.0.1']}).start();
  const B = makePeople({state: sb, device: () => 'dev-b', name: () => 'Sam R36S', port: p2, peerPort: p1, every: 100, addrs: () => ['127.0.0.1']}).start();
  fs.writeFileSync(path.join(sa, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit (online)', at: 1}]}));
  await sleep(400);
  assert.deepEqual(A.list().map(p => [p.name, p.nearby]), [['Sam R36S', true], ['Kit (online)', false]], 'nearby first, then remembered');
  const r = A.playWith('blackline', 'dev-b'); assert.deepEqual(r, {ok: true, host: true, where: 'lan', direct: false});
  const ns = JSON.parse(fs.readFileSync(path.join(sa, '_netstart.json'), 'utf8')); assert.equal(ns.role, 'host'); assert.equal(ns.to, 'dev-b');
  // the game opened its room (ultra-run writes this)
  fs.writeFileSync(path.join(sa, '_hosted.json'), JSON.stringify({code: 'K7Q2', game: 'blackline', to: 'dev-b', where: 'lan', at: Date.now()}));
  await sleep(400); const iv = B.invites(); assert.equal(iv.length, 1); assert.deepEqual([iv[0].game, iv[0].code, iv[0].name], ['blackline', 'K7Q2', 'Sam Ultra']);
  assert.ok(A.list().some(p => p.device === 'dev-b'), 'and Sam is remembered'); assert.equal(typeof A.list().find(p => p.device === 'dev-b').at, 'number', 'nearby Sam shows when you last played'); assert.equal(JSON.parse(fs.readFileSync(path.join(sa, '_people.json'), 'utf8')).people[0].device, 'dev-b');
  assert.deepEqual(B.join('blackline', 'K7Q2'), {ok: true}); const nb = JSON.parse(fs.readFileSync(path.join(sb, '_netstart.json'), 'utf8')); assert.deepEqual([nb.role, nb.code], ['join', 'K7Q2']); assert.equal(B.invites().length, 0);
  A.stop(); B.stop(); });

test('Play with someone not nearby: online room, the invite goes through the account', async () => {
  const s = tmp(), posts = []; fs.writeFileSync(path.join(s, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit', at: 1}]}));
  const A = makePeople({state: s, device: () => 'dev-a', name: () => 'Sam', site: async (p, i) => { posts.push([p, JSON.parse(i.body)]); return {status: 200}; }});
  assert.equal(A.playWith('blackline', 'dev-c').where, 'online');
  fs.writeFileSync(path.join(s, '_hosted.json'), JSON.stringify({code: 'Z9', game: 'blackline', to: 'dev-c', at: Date.now()})); await A.sendHosted(); await A.sendHosted();
  assert.deepEqual(posts, [['/api/account/invite', {to: 'dev-c', game: 'blackline', code: 'Z9'}]], 'once'); });

test('bad input is refused; our own hello is not a person', () => { const s = tmp(), A = makePeople({state: s, device: () => 'dev-a', name: () => 'A'});
  assert.equal(A.playWith('../x', 'dev-b').ok, false); assert.equal(A.join('blackline', 'bad code!').ok, false);
  A.onMsg(Buffer.from(JSON.stringify({u: 'r36-here', device: 'dev-a', name: 'me'})), {address: '1.2.3.4'}); assert.equal(A.list().length, 0); });

test('on the cable: Play with hosts the direct room; Share tells the other console where the signed package is', async () => {
  const sa = tmp(), sb = tmp(), fa = path.join(sa, 'cable'); fs.writeFileSync(fa, 'host');
  const A = makePeople({state: sa, device: () => 'dev-a', name: () => 'Sam Ultra', port: p1 + 2, peerPort: p1 + 3, every: 100, addrs: () => ['127.0.0.1'], cableFlag: fa, cableAddrs: () => ['127.0.0.1', '127.0.0.1']}).start();
  const B = makePeople({state: sb, device: () => 'dev-b', name: () => 'Sam R36S', port: p1 + 3, peerPort: p1 + 2, every: 100, addrs: () => ['127.0.0.1']}).start(); await sleep(300);
  assert.deepEqual(A.playWith('blackline', 'dev-b'), {ok: true, host: true, where: 'lan', direct: true});
  assert.deepEqual(A.share('blackline'), {ok: true, to: '127.0.0.1'}); await sleep(200);
  const iv = B.invites()[0]; assert.deepEqual([iv.kind, iv.game, iv.addr, iv.name], ['share', 'blackline', '127.0.0.1', 'Sam Ultra']);
  fs.unlinkSync(fa); assert.equal(A.share('blackline').ok, false, 'no cable, no share'); A.stop(); B.stop(); });

test('a kid profile: Play with is nearby only, no online invite; Settings > People lists who was played with and Remove forgets one', async () => {
  const s = tmp(), posts = []; let kid = true; fs.writeFileSync(path.join(s, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit', at: 1}, {device: 'dev-d', name: 'Sam', at: 2}]}));
  const A = makePeople({state: s, device: () => 'dev-a', name: () => 'Jo', nearbyOnly: () => kid, site: async (p, i) => { posts.push(p); return {status: 200}; }});
  assert.deepEqual(A.playable(), [], 'nobody nearby: nobody to play with online');
  assert.deepEqual(A.playWith('blackline', 'dev-c'), {ok: false, error: 'nearby only'});
  fs.writeFileSync(path.join(s, '_hosted.json'), JSON.stringify({code: 'Z9', game: 'blackline', to: 'dev-c', at: Date.now()})); await A.sendHosted(); assert.deepEqual(posts, [], 'no invite through the account');
  assert.deepEqual(A.played().map(p => p.name), ['Kit', 'Sam']);
  assert.equal(A.forget('dev-c'), true); assert.deepEqual(A.played().map(p => p.name), ['Sam']);
  kid = false; assert.equal(A.playable().length, 1, 'a grown-up sees the remembered people'); assert.equal(A.playWith('blackline', 'dev-d').where, 'online'); });

test('Settings > People: the list with Remove on each, nothing to add; a kid profile is told a parent can see it', async () => {
  const here = tmp(), st = path.join(here, 'state'); fs.mkdirSync(st); process.env.ULTRA_PROFILES = path.join(st, 'profiles.json');
  fs.writeFileSync(path.join(st, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit', at: 1}]}));
  const toasts = [], k = {HERE: here, info: (l, v) => ({info: l}), action: (l, fn) => ({act: l, fn}), sub: (l, page, val) => ({sub: l, val: val()}), toast: x => toasts.push(x), draw: () => {}};
  const {sections} = await import('./settings/account.mjs'), P = await import('./settings/profiles.mjs');
  const people = sections(k).find(x => x.id === 'people'); assert.equal(people.row().val, '1');
  let rows = people.page().rows(); assert.deepEqual(rows.map(r => r.act || r.info), ['Remove Kit'], 'a grown-up: the list, no parent line, no Add');
  P.fromLink(st, {profile: 'kid', kid: 'kid-1'}, path.join(st, '_account.json'));
  rows = people.page().rows(); assert.deepEqual(rows.map(r => r.act || r.info), ['A parent can see this list', 'Remove Kit']);
  rows[1].fn(); assert.deepEqual(toasts, ['Removed']); assert.deepEqual(people.page().rows().map(r => r.act || r.info), ['A parent can see this list', 'Nobody yet. People you play with show here']);
  delete process.env.ULTRA_PROFILES; });
test('two consoles nobody named can be told apart', () => { assert.equal(shownName('R36 Ultra', 'r36games-3f9a'), 'R36 Ultra 3F9A'); assert.equal(shownName('R36 Ultra', 'r36games-0b1c'), 'R36 Ultra 0B1C'); assert.equal(shownName('', 'r36games'), 'R36 console'); assert.equal(shownName('R36 Ultra', 'kitchen'), 'R36 Ultra'); });
