// Checked-against: ultra_mygames.mjs (live: the long poll GET /api/account/mygames/live?since=, pull, mineOf, MINE_STATES),
// ultra_newgames.mjs (markUpdated, updatedList), ultra_play.mjs (notePlay, state/_plays.json for the OS link's /v1/games),
// games/_home/home.mjs (the state table words, the Projects row, Y actions, Undo), ultra-run.mjs (_reload.json: the reload toast).
// 18 Dec 2026, device journey. A fake account server and temp folders only.   node --test ultra-run/ultra_device_journey.test.mjs
import './own_tmp.mjs'; import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import {makeMyGames, mineOf} from './ultra_mygames.mjs';
import {updatedList} from './ultra_newgames.mjs';
import {notePlay} from './ultra_play.mjs';
const HERE = import.meta.dirname, sleep = ms => new Promise(r => setTimeout(r, ms));
// the R36 in this test has home Wi-Fi and no battery, whatever radio and battery the machine running it has (27 Dec 2026: a factory box with a Wi-Fi radio of its own answered "no Wi-Fi", so nothing was fetched)
process.env.ULTRA_NET_METERED = '0'; process.env.ULTRA_POWER_DIR = path.join(os.tmpdir(), 'no-power-supply-here');

// the fake account: a queue of answers for the live door; each ask records its since=
function account(answers, list = []) { const asks = []; const s = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://x');
    if (u.pathname === '/api/account/mygames/live') { asks.push(u.searchParams.get('since')); const a = answers.shift() || {wait: 60e3, code: 204}; await new Promise(go => { const w = setTimeout(go, a.wait || 0); if (a.wait > 1e3) w.unref(); });
      if (r.destroyed) return; r.writeHead(a.code || 200, {'content-type': 'application/json'}); return r.end(a.code === 204 ? '' : JSON.stringify(a.body)); }
    if (u.pathname === '/api/account/mygames.json') { r.writeHead(200, {'content-type': 'application/json'}); return r.end(JSON.stringify({device: 'd1', games: list})); }
    r.writeHead(404); r.end(); });
  s.unref();   /* a test that fails ends too, with its door still open */
  return new Promise(res => s.listen(0, '127.0.0.1', () => res({s, asks, url: 'http://127.0.0.1:' + s.address().port}))); }
const deps = (A, st, extra = {}) => { const calls = {install: [], after: []}; return {calls, d: {L: {state: st, device: 'd1'}, log: () => {},
  site: async (p, init = {}) => { const r = await fetch(A.url + p, init); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return {status: r.status, j}; },
  api: async () => ({games: []}), run: f => f(), busy: async () => null, installed: () => ({}), systemGames: () => new Set(), job: () => ({}),
  install: async (id, why) => { calls.install.push([id, why, (JSON.parse(fs.readFileSync(path.join(st, '_mygames.json'), 'utf8')).games[id] || {}).phase]); return {ok: true, version: '2'}; },
  queueAfterQuit: (id, re) => calls.after.push([id, re]), ...extra}}; };
const tmp = () => { const st = fs.mkdtempSync(path.join(os.tmpdir(), 'devjourney-')); fs.writeFileSync(path.join(st, '_newgames.json'), JSON.stringify({seen: ['my-tank'], fresh: {}, queue: [], gone: {}, updated: {}})); return st; };

test('live sync: a new version saved to the account is pulled within seconds, pills then Updated, the cursor goes forward', {timeout: 20e3}, async () => {
  const A = await account([{wait: 100, code: 204}, {wait: 50, body: {cursor: 'c1', changed: [{id: 'my-tank', version: '2'}]}}]), st = tmp();
  const {d, calls} = deps(A, st, {running: async () => ''}), MG = makeMyGames(d), t0 = Date.now(), L = MG.live({wifi: () => true, gap: 100});
  while (!calls.install.length && Date.now() - t0 < 5000) await sleep(20);
  assert.ok(Date.now() - t0 < 3000, 'within seconds'); assert.deepEqual(calls.install[0], ['my-tank', 'mygames-live', 'downloading'], 'the tile shows the pills while it comes');
  await sleep(150); assert.ok(updatedList(st)['my-tank'], 'then Updated'); assert.equal(MG.state().games['my-tank'], undefined, 'no tile left waiting');
  assert.deepEqual(A.asks.slice(0, 3), ['', '', 'c1'], 'asks again at once, from the new cursor'); L.stop(); A.s.closeAllConnections(); A.s.close(); });

test('live sync: the open game is not replaced under the player: after-quit relaunch, and the reload toast is asked for', {timeout: 20e3}, async () => {
  const A = await account([{wait: 20, body: {cursor: 'c2', changed: [{id: 'my-tank', version: '3'}]}}]), st = tmp();
  const {d, calls} = deps(A, st, {running: async () => 'my-tank'}), MG = makeMyGames(d), L = MG.live({wifi: () => true, gap: 100});
  const t0 = Date.now(); while (!fs.existsSync(path.join(st, '_reload.json')) && Date.now() - t0 < 5000) await sleep(20);
  const rl = JSON.parse(fs.readFileSync(path.join(st, '_reload.json'), 'utf8')); assert.equal(rl.id, 'my-tank'); assert.equal(rl.version, '3');
  assert.deepEqual(calls.after, [['my-tank', true]]); assert.equal(calls.install.length, 0); L.stop(); A.s.closeAllConnections(); A.s.close(); });

test('live sync: no Wi-Fi, no connection; a site with no live door is asked again only after a long wait', {timeout: 20e3}, async () => {
  const A = await account([{code: 404, body: {}}]), st = tmp(), {d} = deps(A, st);
  let L = makeMyGames(d).live({wifi: () => false, gap: 50}); await sleep(300); assert.equal(A.asks.length, 0); L.stop();
  L = makeMyGames(d).live({wifi: () => true, gap: 50}); await sleep(400); assert.equal(A.asks.length, 1); L.stop(); A.s.closeAllConnections(); A.s.close(); });

test('Projects: the owner\'s own games with In progress, Passed check and Published', {timeout: 20e3}, async () => {
  const A = await account([], [{id: 'my-tank', name: 'My Tank', mine: true, state: 'in_progress'}, {id: 'my-golf', mine: true, state: 'passed'}, {id: 'my-pub', mine: true, state: 'published'}, {id: 'store-x'}]), st = tmp();
  const {d} = deps(A, st); await makeMyGames(d).pass(true);
  assert.deepEqual(mineOf(st).map(m => [m.id, m.state]), [['my-tank', 'in_progress'], ['my-golf', 'passed'], ['my-pub', 'published']]); A.s.close(); });

test('play history for the device page: last played and seconds, added up', () => { const st = fs.mkdtempSync(path.join(os.tmpdir(), 'plays-'));
  notePlay(st, 'blackline', 1000, 0); notePlay(st, 'blackline', null, 61); notePlay(st, 'blackline', 5000, 0); notePlay(st, 'blackline', null, 9);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(st, '_plays.json'), 'utf8')).blackline, {last: 5000, secs: 70}); });

test('the open game: "New version ready" and "Reload new version" on hold START, never on A', () => {
  const r = fs.readFileSync(path.join(HERE, 'ultra-run.mjs'), 'utf8'), y = fs.readFileSync(path.join(HERE, 'ultra_system.mjs'), 'utf8');
  assert.ok(r.includes("toast('New version ready', null, 4000)") && !r.includes('Press A to reload')); assert.match(y, /id: 'reload', label: t\('Reload new version'\)/); assert.match(y, /id: 'reload'.*host\.quit\(0\)/); });

test('the console draws the one state table and the Y actions, in the standard\'s words, with no popup on Install', () => {
  const s = ['home.mjs', 'model.mjs'].map(f => fs.readFileSync(path.join(HERE, 'games/_home', f), 'utf8')).join('\n');   // (how a game stands is worked out in model.mjs since 24 Dec 2026; model.test.mjs walks every state)
  for (const w of ['Needs ', ' more', 'Try again', 'Make room', "GETIT = 'Install'", "tr('Downloads')", "tr('Update')",
    "tr('home.takeOff')", ' removed.  {top}  Undo', "tr('Who can see it')", "tr('Play with')", "tr('Nearby')"]) assert.ok(s.includes(w), w);
  for (const w of ['Waiting to sync', 'Did not finish', 'In progress', 'Not installed', 'Syncing', 'Syncs when']) assert.ok(!s.split('\n').some(l => new RegExp("['\"`][^'\"`]*" + w).test(l.replace(/\/\*.*?\*\/|\/\/ .*$/g, '').replace(/console\.log\(.*$/, ''))), 'never on a screen: ' + w);   // (29 Dec 2026: ring, cloud and Downloads say it)
  assert.ok(!/tr\('(Get|Add)'\)/.test(s), 'Install, never Get or Add'); assert.match(s, /g\.sync = 'syncing'; g\.pct = 0; draw\(\);/, 'it comes on its own tile, with no connecting picture over the menu');
  assert.ok(!/Delete: press A again/.test(s.split('A GAME\'S ACTIONS')[1] || ''), 'no "are you sure" in the actions'); });

test('Settings > Storage: each game by size, A removes it and Y undoes, the same queue as Home and the account', () => {
  const st = fs.readFileSync(path.join(HERE, 'ultra_settings.mjs'), 'utf8'), sc = fs.readFileSync(path.join(HERE, 'ultra_store_client.mjs'), 'utf8');
  assert.ok(st.includes("'/store/remove-later?id='") && st.includes("'/store/undo-remove?id='") && st.includes("t(' removed.  {top}  Undo')"));
  assert.match(sc, /case '\/store\/remove-later'.*setRemoving/); });
