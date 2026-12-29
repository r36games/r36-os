// Checked-against: games/_home/home.mjs (latestGame, gamesHere, press, add), games/_home/model.mjs (shelves: New), ultra_newgames.mjs (watchNew: no card over the picture), ultra-run.mjs (--notices, --newgames, --keys).
// 18 Dec 2026. 23 Dec: it leads the New row; A adds it, with no sign-in asked.
import './own_tmp.mjs'; import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, mkdirSync} from 'node:fs';
import path from 'node:path'; import os from 'node:os'; import http from 'node:http';
import {spawn} from 'node:child_process';
const HERE = import.meta.dirname;
const GAMES = [{id: 'old-one', name: 'OLD ONE', published: '2026-12-17T00:00:00Z', first: '2026-11-01T00:00:00Z', version: '2', size: 1000, rating: 'everyone'},
  {id: 'fresh-one', name: 'FRESH ONE', published: '2026-12-10T00:00:00Z', first: '2026-12-10T00:00:00Z', version: '1', size: 1000, rating: 'everyone'}];
const fakeStore = () => new Promise(res => { const s = http.createServer((q, r) => { r.setHeader('content-type', 'application/json');
  r.end(JSON.stringify(q.url.startsWith('/store/state') ? {online: true, games: GAMES} : {})); }); s.listen(0, '127.0.0.1', () => res(s)); });
function menu({keys = 'wait:1', at = 6, cached = null, queue = false, port = 1, query = ''} = {}) {
  const st = mkdtempSync(path.join(os.tmpdir(), 'newest-')), home = path.join(st, 'home'), ng = path.join(st, 'ng'), shot = path.join(st, 'h.png'); mkdirSync(home, {recursive: true}); mkdirSync(ng);
  if (cached) writeFileSync(path.join(home, 'localStorage.json'), JSON.stringify({'ultra.latest': JSON.stringify(cached)}));
  // a queued "New game" notice, the kind that used to open the card over the picture
  if (queue) writeFileSync(path.join(ng, '_newgames.json'), JSON.stringify({seen: ['blackline', 'bumper-park', 'connect', 'glam-online', 'my-island', 'heave', 'strike', 'studio', 'demo', 'sunfall'],
    fresh: {duskwing: {name: 'DUSKWING', at: 1}}, queue: [{id: 'duskwing', name: 'DUSKWING', cover: null, at: 1}], gone: {}}));
  return new Promise(res => { let out = ''; const p = spawn(process.execPath, ['ultra-run.mjs', '_home', '--site=' + path.join(HERE, 'games'), '--state=' + home, '--offscreen', '--size=720x720', '--hz=60', '--nosound',
    '--seconds=' + (at + 2), '--query=welcome=0&fake=1' + query, '--keys=' + keys, '--shot=' + shot + '@' + at, '--notices', '--newgames=' + ng],
    {cwd: HERE, env: {...process.env, ULTRA_STATE_ROOT: st, ULTRA_SHOTS: path.join(st, 'shots'), ULTRA_STORE_PORT: String(port), ULTRA_LINK_STATE: '/nonexistent', ULTRA_DEVICE_FILE: '/nonexistent', ULTRA_BOOT: '/nonexistent', ULTRA_START_FILE: ''}});
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); const k = setTimeout(() => p.kill(), 90e3);
    p.on('close', () => { clearTimeout(k); let ls = {}; try { ls = JSON.parse(readFileSync(path.join(home, 'localStorage.json'), 'utf8')); } catch {} res({log: out, shot, ls}); }); }); }

test('the newest game (first published) is one tile, NEW until played; it is kept for no network', {timeout: 120e3}, async () => {
  const srv = await fakeStore(), m = await menu({port: srv.address().port, query: '&place=find&list=1'}); srv.close(); assert.match(m.log, /\[home\] newest game tile: fresh-one NEW/, 'the newest by first published, not the last update'); assert.match(m.log, /\[home\] page Find games: .*g:fresh-one/);
  assert.equal(JSON.parse(m.ls['ultra.latest']).id, 'fresh-one', 'kept for a later start with no network'); });
test('no network: the last known newest game still shows', {timeout: 120e3}, async () => {
  const m = await menu({cached: {id: 'fresh-one', name: 'FRESH ONE', first: '2026-12-10T00:00:00Z', rating: 'everyone'}});
  assert.match(m.log, /\[home\] newest game tile: fresh-one/); });
test('no network and none known: no tile, no empty row', {timeout: 120e3}, async () => {
  const m = await menu({}); assert.doesNotMatch(m.log, /newest game tile/); });
test('a new game arriving opens no card over the menu', {timeout: 120e3}, async () => {
  const m = await menu({queue: true, at: 4}); assert.match(m.log, /new games: duskwing/, 'the queue is read');
  assert.doesNotMatch(m.log, /new game notice/); assert.doesNotMatch(m.log, /data-ultra-layer.*newgames/); });
