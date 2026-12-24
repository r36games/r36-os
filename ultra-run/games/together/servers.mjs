// Checked-against: ultra_net.mjs (list, games), ultra_net_server.mjs (GET /rooms: code, game, mode, ver, state, zone, max, name, players), BLACKLINE's servers.mjs (serverRows:
// the same rows and words; its standing servers and ?net=, ?room= links). 23 Dec 2026.   node --test games/together/servers.test.mjs
// THE LIST ON PLAY ONLINE: the servers a person on this console can join with one press. A server waits for its host to start (seat: join it here), or its game runs already
// (play: the game starts and goes straight onto it). A game says it has running servers in its ultra-game.json:
//   "multiplayer": {"servers": {"game": "blackline", "ver": "1.3.0", "standing": [{"id": "touge", "name": "Ridge Touge"}]}}      (standing: always open, listed when empty too)
import {title} from '../../kit/shell/names.mjs';
const person = s => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
export function serverList(rooms, games, serverOf = n => n + '\u2019s server') { const rows = [], own = g => g.multiplayer && g.multiplayer.servers, there = g => (own(g) || {}).game || g.room || g.id;
  const at = r => ({who: (r.who || []).map(person), n: r.players || 0, max: r.max || 4, near: r.where === 'lan'});
  for (const g of games) { const v = own(g); if (!v) continue; const mine = rooms.filter(r => r.game === there(g) && r.ver === v.ver);
    for (const s of v.standing || []) { const r = mine.filter(q => q.zone && q.mode === s.id).sort((a, b) => b.players - a.players)[0]; rows.push({key: g.id + ':' + s.id, name: s.name, game: title(g.name), who: [], n: 0, max: g.multiplayer.max || 8, ...(r ? at(r) : {}), ok: true, play: {game: g.id, query: 'net=' + s.id}}); }
    for (const r of mine) if (!r.zone && r.state === 'playing') rows.push({key: r.code, name: serverOf(person(r.name)), game: title(g.name), ...at(r), ok: true, play: {game: g.id, query: 'room=' + r.code}}); }
  for (const r of rooms) { if (r.zone || r.state === 'playing') continue; const g = games.find(q => there(q) === r.game || q.id === r.game || q.room === r.game); if (g) rows.push({key: r.code, name: serverOf(person(r.name)), game: title(g.name), ...at(r), ok: !!r.ok, seat: r}); }
  return rows.map((r, i) => [r, i]).sort((a, b) => b[0].n - a[0].n || a[1] - b[1]).map(x => x[0]); }
