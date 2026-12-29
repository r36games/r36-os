// Checked-against: ultra_people.mjs (makePeople: hello, list, playWith, sendHosted, invites, join), ultra-run.mjs (_netstart.json,
// _hosted.json). Two consoles on 127.0.0.1 with their own ports; temp folders only. 18 Dec 2026.   node --test ultra-run/ultra_people.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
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
  await sleep(400); assert.equal(A.list().filter(p => p.nearby).length, 0, 'nobody calls out by itself'); await A.look(); assert.equal(B.list().filter(p => p.nearby).length, 1, 'the one who is asked knows who asked');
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

test('Kids is on: Play with is the console at the end of the cable and nobody else, near or online; People lists who was played with and Remove forgets one', async () => {
  const s = tmp(), posts = []; let kid = true; fs.writeFileSync(path.join(s, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit', at: 1}, {device: 'dev-d', name: 'Sam', at: 2}]}));
  const A = makePeople({state: s, device: () => 'dev-a', name: () => 'Jo', cableOnly: () => kid, site: async (p, i) => { posts.push(p); return {status: 200}; }});
  assert.deepEqual(A.playable(), [], 'nobody nearby: nobody to play with online');
  assert.deepEqual(A.playWith('blackline', 'dev-c'), {ok: false, error: 'kid', why: 'kid'});
  fs.writeFileSync(path.join(s, '_hosted.json'), JSON.stringify({code: 'Z9', game: 'blackline', to: 'dev-c', at: Date.now()})); await A.sendHosted(); assert.deepEqual(posts, [], 'no invite through the account');
  assert.deepEqual(A.played().map(p => p.name), ['Kit', 'Sam']);
  assert.equal(A.forget('dev-c'), true); assert.deepEqual(A.played().map(p => p.name), ['Sam']);
  kid = false; assert.equal(A.playable().length, 1, 'a grown-up sees the remembered people'); assert.equal(A.playWith('blackline', 'dev-d').where, 'online'); });

test('Settings > People: the list with Remove on each, nothing to add', async () => {
  const here = tmp(), st = path.join(here, 'state'); fs.mkdirSync(st); process.env.ULTRA_PROFILES = path.join(st, 'profiles.json');
  fs.writeFileSync(path.join(st, '_people.json'), JSON.stringify({people: [{device: 'dev-c', name: 'Kit', at: 1}]}));
  const toasts = [], k = {HERE: here, info: (l, v) => ({info: l}), action: (l, fn) => ({act: l, fn}), sub: (l, page, val) => ({sub: l, val: val()}), toast: x => toasts.push(x), draw: () => {}};
  const {sections} = await import('./settings/account.mjs');
  const people = sections(k).find(x => x.id === 'people'); assert.equal(people.row().val, '1');
  let rows = people.page().rows(); assert.deepEqual(rows.map(r => r.act || r.info), ['Remove Kit'], 'a grown-up: the list, no parent line, no Add');
  rows[0].fn(); assert.deepEqual(toasts, ['Removed']); assert.deepEqual(people.page().rows().map(r => r.act || r.info), ['Nobody yet. People you play with show here']);
  delete process.env.ULTRA_PROFILES; });
test('Kids is on, two consoles: with no cable neither hears the other, and an ask from the Wi-Fi does not show; with the cable in they play', async () => {
  const sa = tmp(), sb = tmp(), fa = path.join(tmp(), 'cable'), p1 = 48620, mk = (s, id, a, b) => makePeople({state: s, device: () => id, name: () => id, port: a, peerPort: b, every: 60, addrs: () => ['127.0.0.1'], cableOnly: () => true, cableFlag: fa}).start(), A = mk(sa, 'dev-a', p1, p1 + 1), B = mk(sb, 'dev-b', p1 + 1, p1); await sleep(300);
  assert.deepEqual([A.playable(), B.playable()], [[], []]); assert.equal(A.playWith('g', 'dev-b').why, 'kid'); fs.writeFileSync(path.join(sb, '_invites.json'), JSON.stringify({invites: [{id: '1', game: 'g', code: 'ABCD', name: 'X', addr: '192.168.50.9', at: Date.now()}, {id: '2', kind: 'share', kids: true, game: 'g', name: 'X', addr: '127.0.0.1', at: Date.now()}]})); assert.deepEqual(B.invites(), []);
  fs.writeFileSync(fa, 'up'); await sleep(300); await A.look(); assert.deepEqual(A.playable().map(p => p.device), ['dev-b']); const r = A.playWith('g', 'dev-b'); assert.equal(r.ok, true); assert.equal(r.where, 'lan'); assert.deepEqual(B.invites().map(x => x.kind || x.game), ['share'], 'a game shared over the cable, not the Wi-Fi\'s ask'); A.stop(); B.stop(); });
test('Kids is on: a game shared over the cable is offered when the console that shares it says it is for children, and not otherwise', async () => { const p1 = 48660, sa = tmp(), sb = tmp(), fa = path.join(tmp(), 'cable'); fs.writeFileSync(fa, 'host'); let kid = true;
  const A = makePeople({state: sa, device: () => 'dev-a', name: () => 'A', port: p1, peerPort: p1 + 1, every: 100, addrs: () => ['127.0.0.1'], cableFlag: fa, cableAddrs: () => ['127.0.0.1', '127.0.0.1'], forKids: g => { if (g === 'broken') throw new Error('no file'); return g === 'farm'; }}).start(), B = makePeople({state: sb, device: () => 'dev-b', name: () => 'B', port: p1 + 1, peerPort: p1, every: 100, addrs: () => ['127.0.0.1'], cableFlag: fa, cableOnly: () => kid}).start(); await sleep(200);
  for (const g of ['farm', 'club', 'broken']) A.share(g); await sleep(250); assert.deepEqual(B.invites().map(x => [x.game, x.kids]), [['farm', true]]); kid = false; assert.deepEqual(B.invites().map(x => x.game).sort(), ['broken', 'club', 'farm'], 'without Kids all of them'); kid = true;
  fs.writeFileSync(path.join(sb, '_invites.json'), JSON.stringify({invites: [{kind: 'share', game: 'old', name: 'A', addr: '127.0.0.1', at: Date.now()}, {kind: 'share', game: 'odd', kids: 'yes', name: 'A', addr: '127.0.0.1', at: Date.now()}]})); assert.deepEqual(B.invites(), [], 'a console from before does not say: not shown'); A.stop(); B.stop(); });
test('two consoles nobody named can be told apart', () => { assert.equal(shownName('R36 Ultra', 'r36games-3f9a'), 'R36 Ultra 3F9A'); assert.equal(shownName('R36 Ultra', 'r36games-0b1c'), 'R36 Ultra 0B1C'); assert.equal(shownName('', 'r36games'), 'R36 console'); assert.equal(shownName('R36 Ultra', 'kitchen'), 'R36 Ultra'); });
