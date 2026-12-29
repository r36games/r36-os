// Checked-against: ultra_net.mjs (window.ultraNet: list, host, join, ready, launch, go, nearby), kit/shell/one-look.mjs (createLook), library of words
// lang/en.mjs and lang/es.mjs. 12 Dec 2026; one list of servers in the shared R36 screens 23 Dec 2026.
// PLAY ONLINE: the servers you can join now, on this Wi-Fi and online, in one list (servers.mjs), one press each; Host a server makes one. No codes and nothing to be ready for:
// who joins is in, and the host starts when he likes. BLACKLINE's own servers are in the list too: a press starts the game on that server.
// No Wi-Fi: Play nearby, one console makes a small network and the others join it with its 4 numbers. Drawn only when something changes.
import {createLook, LOOK} from '../../kit/shell/one-look.mjs';
import {title} from '../../kit/shell/names.mjs';
import {serverList} from './servers.mjs';
const gc = document.createElement('canvas'); gc.width = innerWidth; gc.height = innerHeight; document.body.appendChild(gc);
const gl = gc.getContext('webgl2'); requestAnimationFrame(() => { if (gl) { gl.clearColor(.11, .07, .21, 1); gl.clear(gl.COLOR_BUFFER_BIT); } });
const net = window.ultraNet, t = (id, v) => globalThis.ultraT ? globalThis.ultraT(id, v) : id;   // (lang/<language>.mjs through kit/shell/strings.mjs)
const textSize = () => globalThis.ultraSettings && ultraSettings.textScale ? ultraSettings.textScale() : 1;
const ui = createLook({id: 'together', handheld: true, text: textSize}), qs = new URLSearchParams(location.search), auto = qs.get('auto');
globalThis.ultraOnLanguage && globalThis.ultraOnLanguage(() => draw());
let screen = 'rooms', rooms = null, games = [], relay = '', mine = null, nets = null, busy = false, timer = 0, launching = false, fresh = true;
const WHY = ['kid', 'full', 'update', 'gone', 'game', 'host-left', 'limit', 'relay', 'bad'], why = e => { const k = String(e && e.message || e); return WHY.includes(k) ? t('tog.why.' + k) : k; };
const gameOf = id => games.find(g => g.id === id || g.room === id), gameName = id => title((gameOf(id) || {name: String(id)}).name);
const kids = () => !!(net && net.kids), near = () => !!(net.nearby && net.nearby.on), leaveApp = () => location.replace('/');
const nearOk = () => !kids() && (near() || !!(net.nearby && net.nearby.able));   // (playing with no router: the one switch is in ultra_net.mjs, NEARBY_PLAY. Off: no row and no word of it)
const go = s => { screen = s; fresh = true; clearTimeout(timer); if (s === 'rooms') look(); if (s === 'nearby' && !near()) lookNear(); draw(); };
// one thing at a time, said on the message line; what went wrong is said there too
async function doing(words, f) { if (busy) return; busy = true; ui.say(words, 60000); try { await f(); ui.say(''); } catch (e) { ui.say(why(e), 6000); } busy = false; draw(); }
async function look() { clearTimeout(timer); let l = []; try { l = net.available || near() ? await net.list() : []; } catch {} if (screen !== 'rooms') return; if (!rooms) fresh = true; rooms = l; draw();   /* (the first answer: the busiest server is the chosen row) */ timer = setTimeout(look, 3000); }
async function lookNear() { nets = null; draw(); try { nets = await net.nearby.scan(); } catch { nets = []; } if (screen === 'nearby') draw(); }
const query = () => { const g = gameOf(net.room && net.room.game), q = g && g.multiplayer.query; return 'net=1' + (q ? '&' + q : '') + (auto ? '&netbot=1' : ''); };
// (a game with servers of its own is started and makes its server itself; with no internet it is hosted here like any other)
const start = (game, query, name) => { launching = true; ui.say(t('tog.busy.joining', {name}), 20000); setTimeout(() => net.play(game, query), 400); };
const host = (g, where = relay && !near() && !kids() ? 'online' : 'lan') => where === 'online' && !auto && g.multiplayer.servers ? start(g.id, 'net=host', g.name)
  : doing(t('tog.opening'), async () => { await net.host({game: g.id, maxPlayers: g.multiplayer.max || 4, mode: (g.multiplayer.modes || [])[0] || '', where}); go('room'); });
const press = r => r.play ? start(r.play.game, r.play.query, r.name) : join(r.seat);
const join = r => r && r.ok === false ? ui.say(String(r.ver).localeCompare(String(net.version), undefined, {numeric: true}) > 0 ? t('tog.why.mineOld') : t('tog.why.theirsOld', {name: r.name || t('That console')}), 6000)
  : doing(t('tog.busy.joining', {name: r.name || r.code || r}), async () => { await net.join(r); net.ready(true); go('room'); });
async function ask(title) { return String((window.ultraKeyboard ? await window.ultraKeyboard({title, value: '', max: 4}) : prompt(title)) || ''); }
async function joinNear(name) { const v = await ask(t('Code on ') + name), code = v.replace(/\D/g, ''); if (code.length !== 4) { if (v) ui.say(t('The code is 4 numbers, shown on the other console')); return; }
  doing(t('Joining ') + name, async () => { try { await net.nearby.join(name, code); } catch { throw new Error(t('Could not join ') + name + t(': check the code')); } go('rooms'); }); }
const startNear = () => doing(t('Starting a local game'), async () => { try { mine = await net.nearby.start(); } catch { throw new Error(t('Could not start a local game')); } go('nearby'); });
const endNear = () => doing(t('Ending the local game'), async () => { mine = null; try { await net.nearby.stop(); } catch {} go('rooms'); });
const leave = () => { net.leave(); go('rooms'); };
const canStart = () => { const ps = net.players, min = (gameOf(net.room && net.room.game) || {multiplayer: {min: 2}}).multiplayer.min || 2; return net.isHost && ps.length >= min && ps.every(p => p.ready || p.seat === 0); };
// a QR (rows of dark modules) on white, its words under it
function qrAt(x, M, X, Y, size, label) { if (!M) return; const n = M.length, cell = size / (n + 8); x.fillStyle = '#ffffff'; x.fillRect(X, Y, size, size); x.fillStyle = '#05090c'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (M[r][c]) x.fillRect(X + (c + 4) * cell, Y + (r + 4) * cell, Math.ceil(cell), Math.ceil(cell));
  x.fillStyle = LOOK.colour.gold; x.font = '700 16px Space, "DejaVu Sans"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, X + size / 2, Y + size + 14); x.textAlign = 'left'; }
const PAGES = {
  rooms: () => { if (net.shut) return {title: t('Play by cable'), onBack: leaveApp, rows: [{kind: 'text', label: t('tog.why.kid')}]};
    const l = net.available || near() ? serverList(rooms || [], near() || kids() ? games.map(g => ({...g, multiplayer: {...g.multiplayer, servers: null}})) : games, n => t('tog.serverOf', {n})) : [], line = r => r.ok ? r.game + '  \u00b7  ' + (r.who.length ? r.who.join(', ') : t('Nobody here yet')) : t('Update needed');
    return {roomy: true, title: t(kids() ? 'Play by cable' : 'Play online'), button: games.length ? {id: 'host', label: t('Host a server'), act: () => go('pick')} : null, onBack: leaveApp,
      rows: [...l.map(r => ({id: r.key, label: r.name, sub: line(r), right: r.n + '/' + r.max, rightColour: r.n ? 'on' : 'muted', button: t('Join'), does: t('Join'), act: () => press(r)})),
        ...(l.length ? [] : [{kind: 'text', label: !net.available && !near() ? t(nearOk() ? 'tog.nowifi.near' : 'tog.nowifi') : !rooms ? t('Looking for servers') : games.length ? t('tog.none') : t('No game here plays together yet')}]),
        ...(!nearOk() ? [] : [{id: 'nearby', label: near() ? t('Local game') : t('Play nearby'), sub: t('No internet needed'), act: () => go('nearby')}])]}; },
  pick: () => ({title: t('Host a server'), onBack: () => go('rooms'), rows: games.map(g => ({id: g.id, label: g.name, right: t('{n} to {max} players', {n: g.multiplayer.min || 2, max: g.multiplayer.max || 4}), rightColour: 'muted', button: t('Host'), act: () => host(g)}))}),
  nearby: () => { const q = !!(mine && mine.wifiQr); return {title: t('Play nearby'), onBack: () => go('rooms'), ...(q ? {hole: 190, artKey: mine.name, art: (x, b) => { const s = b.h - 44; qrAt(x, mine.wifiQr, b.x + 16, b.y + 12, s, '1  ' + t('Wi-Fi')); qrAt(x, mine.urlQr, b.x + 36 + s, b.y + 12, s, '2  ' + t('Play')); }} : {}),
    rows: mine ? [{kind: 'text', label: t('tog.near.code', {name: mine.name})}, {id: 'c', info: true, label: t('Code'), right: mine.code.split('').join(' ')}, ...(q ? [{kind: 'text', label: t('Phones: scan 1 for the Wi-Fi, then 2 to play')}] : []), {kind: 'main', id: 'pick', label: t('Pick a game'), act: () => go('pick')}, {id: 'end', label: t('End the local game'), act: endNear}]
      : near() ? [{id: 'end', label: t('Leave the local game'), sub: t('Back to normal Wi-Fi'), act: endNear}]
      : [{id: 'start', label: t('Start a local game'), sub: t('Friends join your console with a code'), act: startNear}, {kind: 'head', label: t('Join')}, ...(nets && nets.length ? nets.map(n => ({id: n, label: n, button: t('Join'), act: () => joinNear(n)})) : [{kind: 'text', label: nets ? t('No console found close by') : t('Looking for consoles close by')}]), ...(nets ? [{id: 'again', label: t('Retry'), act: lookNear}] : [])]}; },
  room: () => { const r = net.room || {players: [], max: 0, code: ''}, ph = net.nearby && net.nearby.phone && net.nearby.phone(r.game);
    return {title: gameName(r.game), onBack: leave, ...(ph ? {hole: 150, artKey: ph.url, art: (x, b) => qrAt(x, ph.urlQr, b.x + 16, b.y + 10, b.h - 40, t('Phones: scan to play'))} : {}),
      rows: [...(net.isHost && canStart() ? [{kind: 'main', id: 'go', label: t('Start'), act: () => net.launch(r.game, query())}] : [{kind: 'text', label: t(net.isHost ? 'tog.wait.players' : 'tog.wait.host')}]),
        ...r.players.map(p => ({info: true, id: 'p' + p.seat, label: title(p.name) + (p.seat === net.seat ? '  ' + t('tog.you') : ''), right: !p.on ? t('tog.joiningSeat') : p.seat === 0 ? t('tog.hostSeat') : t('tog.ready'), rightColour: p.on ? 'on' : 'muted'})),
        {id: 'leave', label: t(net.isHost ? 'Close the server' : 'Leave the server'), act: leave}]}; }};
function draw() { if (!net) return ui.page({title: t('Play online'), rows: [{kind: 'text', label: t('tog.noRuntime')}], onBack: leaveApp}); if (launching) return; ui.page(PAGES[screen](), fresh ? {fresh: true, row: null, focus: 'content'} : {}); fresh = false; }
ui.show({places: [], onBack: leaveApp, onStart: () => {}});
if (net) { games = net.games(); net.on('room', () => { if (screen === 'room') draw(); }); net.on('error', w => { if (screen === 'room') { net.leave(); go('rooms'); ui.say(why(w), 6000); } });
  net.on('launch', ({game, query: q}) => { if (launching) return; launching = true; ui.say(t('Starting ') + gameName(game), 20000); setTimeout(() => net.go(game, q), 400); });
  net.relayUp().then(v => { relay = v; draw(); }); setInterval(() => { if (screen === 'room') draw(); }, 1000); go('rooms'); } else draw();
// (from the menu: ?game=ID hosts that game at once.  tests: ?auto=nearby, ?auto=host:GAME:lan|online or ?auto=join:lan|online|CODE walks it by itself; &autostart=N starts once N are ready)
if (net && qs.get('game')) { const g = games.find(q => q.id === qs.get('game')); if (g) net.relayUp().then(v => { relay = v; host(g); }); }
if (net && auto) { const [what, a, b] = auto.split(':'), need = +qs.get('autostart') || 2;
  const tryJoin = async () => { const list = await net.list().catch(() => []), r = list.find(q => (a === 'lan' || a === 'online') ? q.where === a && q.ok : q.code === a); if (r) await join(r); if (net.inRoom) net.ready(true); else setTimeout(tryJoin, 1000); };
  if (what === 'nearby') startNear(); else if (what === 'host') host(games.find(g => g.id === a), b || 'lan').then(() => { net.ready(true); const iv = setInterval(() => { if (canStart() && net.players.length >= need) { clearInterval(iv); net.launch(net.room.game, query()); } }, 500); }, e => console.log('[together] auto host failed: ' + (e && e.message || e))); else setTimeout(tryJoin, 500); }
