// Checked-against: ultra-run/ultra_net.mjs (window.ultraNet: console rooms with a text list and letter codes; no friends,
// no accounts, no pictures, no kid rules), ultra-run/games/together (the console's Multiplayer tile, rooms by
// list), tools/platform/ultra_accounts_server.mjs (friends, presence, tickets) and kit/net connectRoom. 12 Dec 2026.
// ONLINE IN THREE PRESSES, the same in every game (UX-STANDARD.md):
//   Play with friends        -> friends playing now as faces; press one to join. Add a friend from here too.
//   Start a game for friends -> the game runs on our server; a 4-picture code to say or screenshot; Share shows it big.
//   Join a game              -> pick the 4 pictures (or they come from a friend's face).
// Kids: only accepted, parent-approved friends; rooms are always locked to the host's friends; never an open game.
// Sign-in: the console or web player puts {base, token} in window.ULTRA_ACCOUNT, or the token is in localStorage
// 'ultra-player-token' on the accounts origin. Nothing here ever shows typed text from another player.
import {t} from './strings.mjs';
import {drawFace, drawIcon, rr} from './menu-icons.mjs';
import {LETTERS, NAMES, drawPicture, drawCode, codeToNumber, numberToCode, codeToWords} from './pictures.mjs';
import {openSession, zoneSession, onlineNow, quickSession, betterRoom, guestName, EMOTES, nearbyRelay, listRooms, relayHttp, consoleSession} from './net.mjs';   // (13 Dec: the Ultra Net session: rejoin, emotes, the two patterns; 14 Dec: open play)

import {createServers} from './servers.mjs';

export function createOnline(sh, o) {
  // Router-free (15 Dec 2026): a page served by a console on its nearby Wi-Fi or cable (net.mjs nearbyRelay) has no internet
  // and no account; its online tiles are the console's own room flow: the rooms on that console, join one, ready, the host starts.
  const near = nearbyRelay();
  // (15 Dec: Multiplayer > Online / Local (no internet). On the console its own room server is the local relay, port 47800 as on a
  //  nearby phone page; a phone page served by a console has only Local)
  const localUrl = near || (typeof window !== 'undefined' && window.ULTRA ? 'ws://127.0.0.1:47800' : null);
  const acc = () => {
    const w = window.ULTRA_ACCOUNT || (window.parent && window.parent !== window && window.parent.ULTRA_ACCOUNT) || {};
    let tok = w.token; try { tok = tok || localStorage.getItem('ultra-player-token'); } catch (e) {}
    const base = w.base || (/^\/(play|store)\//.test(location.pathname) ? location.origin : null);   // (only what the device was connected to; nothing built in)
    return {base, token: tok, relay: w.relay, join: w.join}; };
  const api = async (m, p, body) => { const a = acc(); if (!a.token || !a.base) throw new Error('signin');
    const r = await fetch(a.base + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.token}, body: body ? JSON.stringify(body) : undefined});   // i18n-ok
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'http ' + r.status), {status: r.status}); return j; };
  const st = {me: null, friends: [], rooms: [], net: null, room: null, code: '', open: false, msg: '', lastPoll: 0, lastPresence: 0, busy: false, emotes: {}, lastBetter: 0};
  // OPEN PLAY (14 Dec 2026): a player with no account still plays online. Their name is a picture name ("FROG 42"), made
  // once and kept on the device; other players' names show only if they are picture names (net.mjs safeNames). A room made
  // by code is never listed. Play now joins any open game of this title or opens one; kid mode never gets Play now.
  const guest = () => { const a = acc(); return !(a.token && a.base); };
  const myName = () => { let n = ''; try { n = localStorage.getItem('ultra-guest-name') || ''; } catch (e) {} if (!/^[A-Z]{3,5} \d\d$/.test(n)) { n = guestName(); try { localStorage.setItem('ultra-guest-name', n); } catch (e) {} } return n; };
  /** another made-up name, for the next time this player goes on (the place Player) */
  const newName = () => { const was = myName(); let n = was; for (let i = 0; i < 20 && n === was; i++) n = guestName(); try { localStorage.setItem('ultra-guest-name', n); } catch (e) {} return n; };
  const openOpts = extra => Object.assign({url: relayUrl() || undefined, game: o.game, ver: o.ver || '1', name: myName(), max: o.maxPlayers || 4, safeNames: true}, o.dropIn ? {handover: true, hold: 90} : {}, extra);
  const kid = () => !!(sh.player && sh.player.kid) || !!(st.me && st.me.profile && st.me.profile.kind === 'kid');   // (kid mode on the console counts too, 14 Dec)
  // WHO MAY PLAY WITH OTHERS, in this order (25 Dec 2026): the family's switch "Playing online" first, for everybody on the account; then a child with no account: nobody; then a child with one: friends only.
  // In a browser the page's own script knows the switch (r36Online.closed, r36-inner.js). On a console Kids mode hides the Online place (ultra-shell.mjs) and holds every line (ultra_kidnet.mjs). Nobody is asked anything
  const familyShut = () => { try { return !!(typeof window !== 'undefined' && window.r36Online && window.r36Online.closed); } catch (e) { return false; } };
  const whyNot = () => familyShut() ? 'familyOnline' : kid() && guest() ? 'kidOnline' : '', barred = () => !!whyNot();   // (24 Dec 2026: a child with no account has no friends to be checked against, so every way into somebody's room asks this first: its letters, a link or an invitation, a game nearby. And opens none: whoever hears its letters could come in)
  const relayUrl = () => { const a = acc(); return a.relay || (st.me && st.me.relay) || null; };   // (the server says where its relay is; nothing built in)
  const say = (m) => { st.msg = m; sh.refresh(); };
  // Why it did not work, said truly (15 Dec 2026: a console with Online play switched off said "No internet"): the player's own
  // switch first, with the way to it; then whether the internet itself answers; the relay's own words (gone, full...) as they are.
  const isOff = () => { try { return !!window.ultraSettings && window.ultraSettings.get('network.online') === 'off'; } catch (e) { return false; } };
  const backTile = () => ({icon: 'back', label: t('back'), act: () => sh.back()});
  const showOff = () => { st.msg = ''; sh.open({kind: 'tiles', form: true, title: t('onlineOff'), sub: t('turnOnline'), items: [{icon: 'settings', label: t('settings'), act: () => { sh.back(); window.ultraSettings.open('network'); }}, backTile()]}); };
  // a web page whose own rule names no address for other players can never open a line (25 Dec 2026, Wakeburn on the web): then there is no Online there at all, rather than one that asks and fails
  let allowed = null; const lineAllowed = () => { if (allowed !== null) return allowed; allowed = true; if (window.ULTRA) return true; try { const m = document.querySelector('meta[http-equiv="Content-Security-Policy"]'), r = m && /connect-src([^;]*)/i.exec(m.content); if (r) allowed = /(^|\s)(\*|wss?:|wss?:\/\/\S+)(\s|$)/i.test(r[1]); } catch (e) {} return allowed; };
  const internet = () => { const d = window.ultraDevice; return d && typeof d.online === 'boolean' ? d.online : navigator.onLine !== false; };   // (the device's own word; a game never calls out to look)
  async function showWhy(w = 'offline', extra = []) {
    if (w === 'offline' && isOff()) return showOff();
    if (w === 'offline' && internet()) w = 'noServer';
    st.msg = ''; sh.open({kind: 'tiles', form: true, title: t(w), items: [...extra, backTile()]}); }
  const load = async () => { try { st.me = st.me || await api('GET', '/api/me'); const [f, r] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/rooms')]); st.friends = f; st.rooms = r; st.msg = ''; }
    catch (e) { st.msg = e.message === 'signin' || e.status === 401 ? t('signIn') : t('offline'); } sh.refresh(); };

  // ---- the waiting room: faces of who is here; the starter has Start ----
  const meReady = () => { const p = st.net && st.room && st.room.players.find(q => q.seat === st.net.seat); return !!(p && p.ready); };
  function waiting() {
    const m = {kind: 'tiles', title: st.localHosting && st.net && st.net.isHost ? t('localWait') : o.title || '', back: () => leave(), animate: true, sig: () => JSON.stringify(st.room && st.room.players) + st.msg + JSON.stringify(st.emotes),
      head: (x, top) => headCode(x, top), items: []};
    let couldStart = false;
    const rebuild = () => { const host = st.net && st.net.seat === 0, n = st.room ? st.room.players.length : 1;
      const can = host && n >= 2; if (can && !couldStart) m.sel = 0; couldStart = can;   // (a friend came in: Start is the next thing to press)
      m.items = [...(host ? [{icon: 'go', label: t('start'), disabled: n < 2, act: () => st.net.launch(o.game, '')}] : []),
        ...(near && !host ? [{icon: meReady() ? 'back' : 'go', label: meReady() ? t('notReady') : t('ready'), act: () => { st.net.ready(!meReady()); }}] : []),   // (the console's host starts when everyone is ready)
        ...(near ? [] : [{icon: 'share', label: t('share'), act: () => share()}]),
        ...(host && !kid() && !guest() ? [{icon: st.open ? 'open' : 'lock', label: st.open ? t('anyone') : t('friendsOnly'), small: true, act: () => { st.open = !st.open; presence(true); rebuild(); sh.refresh(); }}] : []),
        {label: t('emote_wave'), color: '#33414d', draw: (x, cx, cy, s) => drawEmote(x, 'wave', cx, cy, s * 0.5), act: () => emotes()},   // (no text, no voice: 8 pictures to say hello with)
        {icon: 'back', label: t('back'), act: () => leave()}];
      m.cols = m.items.length; m.sel = Math.min(m.sel || 0, m.items.length - 1); };   // (one row of tiles: the pictures and faces above need the height)
    m.rebuild = rebuild; rebuild(); st.waitMenu = m; sh.open(m); }
  // the 8 emotes as tiles: press one and it shows on this player's face on every screen in the room
  function emotes() { sh.open({kind: 'tiles', title: o.title || '', cols: 4, items: EMOTES.map((w, i) => ({label: t('emote_' + w), small: true, color: '#33414d', draw: (x, cx, cy, s) => drawEmote(x, w, cx, cy, s * 0.5),
    act: () => { if (st.net) { st.net.emote(i); showEmote(st.net.seat, w); } sh.back(); }}))}); }
  function headCode(x, top) {   // the 4 pictures, their words, the number, then the faces of who is here
    const u = sh.u, W = sh.W, w = Math.min(W - 40 * u, 520 * u), fs = sh.px(20);
    let y; x.textAlign = 'center'; x.textBaseline = 'middle';
    if (near) { x.font = sh.font(52); x.fillStyle = sh.T.title; x.fillText(st.code.split('').join(' '), W / 2, top + sh.px(52) * 0.7); y = top + sh.px(52) * 1.8; }   // (nearby: the room's letters, as the console shows them)
    else { drawCode(x, st.code, (W - w) / 2, top, w, fs, sh.T.font, sh.T.ink); const s = Math.min(w / 4 * 0.82, 200);
      y = top + s + fs * 2.5; x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t('orNumber') + ' ' + codeToNumber(st.code), W / 2, y); y += fs * 1.4; }
    const ps = (st.room && st.room.players) || [], r = (ps.length > 4 ? 20 : 26) * u; x.font = sh.font(16); const wide = ps.reduce((a, p) => Math.max(a, x.measureText(p.name).width), 0), gap = Math.min(Math.max(r * 3, wide + 14 * u), (W - 30 * u) / Math.max(1, ps.length)); ps.forEach((p, i) => { const cx = W / 2 + (i - (ps.length - 1) / 2) * gap; drawFace(x, p.name, ['#ffb347', '#6fd3ff', '#8dd5a0', '#f48fb1'][p.seat % 4], cx, y + r, r, sh.T.font);
      x.font = sh.font(16); x.fillStyle = sh.T.ink; x.fillText(p.name, cx, y + r * 2 + fs * (ps.length > 4 && i % 2 ? 1.6 : 0.7));   // (a full room: names on two lines, so picture names never run into each other)
      const e = st.emotes[p.seat]; if (e && e.until > performance.now()) drawEmote(x, e.word, cx + r * 0.9, y + r * 0.2, r * 0.75); });
    if (!ps.length || ps.length < 2) { x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.fillText(t('waitingFor'), W / 2, y + r * 3 + fs * 1.4); }
    if (st.msg) { x.font = sh.font(20); x.fillStyle = sh.T.accent; x.fillText(st.msg, W / 2, y + r * 3 + fs * 2.6); }
    return y + r * 3 + fs * 3.4; }

  function attach(net) {
    st.net = net; st.room = net.room; st.code = net.room.code;
    net.on('room', r => { st.room = r; if (st.hostMenu && r.players.length > 1 && net.isHost) drive();   // (a friend is here: on to the track together)
      if (net.pit && net.waits && net.isHost && r.state === 'lobby' && r.players.length > 1) net.launch(o.game, '');   // (the pit's local game: it waits to be found, then starts for everyone)
      st.waitMenu && st.waitMenu.rebuild(); sh.refresh(); told('room'); });
    const begin = () => { if (net.started || st.net !== net) return; net.started = true; const players = st.room.players; st.waitMenu = st.hostMenu = null;
      if (o.dropIn && net.isHost) net.open(true);   // (a game that takes players while it runs: friends with the code, or anyone for Play now, may still arrive)
      const go = () => o.onStart && o.onStart({net, seat: net.seat, isHost: net.isHost, players, room: st.code, quick: !!net.quick, zone: net.zone || '', keep: !!net.keep, pit: !!net.pit});
      if (net.keep || net.pit) go(); else sh.play(go); };   // (keep: moved to another open session while driving; nothing on the screen changes. pit: the room starts under the pit menu, which stays up)
    net.on('launch', begin);
    if (!net.isHost && net.room.state === 'playing') setTimeout(begin, 1200);   // (arrived in a running game: the relay says launch at once; this covers a relay that did not)
    net.on('emote', (from, word) => showEmote(from, word));
    net.on('error', why => { if (net.served) return; say(t({full: 'full', update: 'update', gone: 'noGame', friends: 'notFriend'}[why] || 'offline')); told('error', why); });
    net.on('gone', () => { if (!net.served) told('gone'); });
    net.on('close', () => { if (net.served) { if (SV.session === net) SV.leave(); return; } if (st.net === net) { st.net = null; st.code = ''; presence(true); told('close'); } });
    if (net.served) begin(); }   // (a server is a running game: no waiting room)
  const told = (what, why) => { try { o.onChange && o.onChange(what, why); } catch (e) {} };
  function showEmote(seat, word) { st.emotes[seat] = {word, until: performance.now() + 2500}; sh.refresh(); setTimeout(() => sh.refresh(), 2600); }
  function leave() { if (st.net) st.net.close(); st.net = null; st.code = ''; st.waitMenu = st.hostMenu = null; presence(true); if (sh.menu) sh.menu.back = undefined; sh.back(); }
  async function presence(now) {
    if (now !== true && performance.now() - st.lastPresence < 30000) return; st.lastPresence = performance.now();
    try { await api('POST', '/api/presence', st.net ? {game: o.game, room: st.code, open: st.open} : {game: o.game}); } catch (e) {} }

  // ---- Play with friends, no account (15 Dec): the room is made while this screen opens. Send a link is the phone's own share
  // sheet; once sent, or with Drive, the player is on the track at once and friends drop in as they tap the link. ----
  const link = () => (o.link || 'https://r36sgames.com/games/' + o.game + '/') + '?room=' + st.code;
  /** -> 'sent', 'copied', '' (closed without sending) */
  async function invite() { if (!st.code) return ''; const url = link();
    if (navigator.share) try { await navigator.share({title: o.title || '', text: t('Drive with me in ') + (o.title || t('this game')), url}); return 'sent'; } catch (e) { if (e && e.name === 'AbortError') return ''; }
    try { await navigator.clipboard.writeText(url); return 'copied'; } catch (e) {}
    try { const a = document.createElement('textarea'); a.value = url; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); if (ok) return 'copied'; } catch (e) {}
    return url; }   // (nothing worked: the link itself, to show)
  const drive = () => { if (st.net && st.net.isHost) st.net.launch(o.game, ''); };
  async function together() {
    if (barred()) return showWhy(whyNot());
    const m = {kind: 'tiles', title: t('playFriends'), sub: st.net ? t('linkSub') : t('starting'), back: () => leave(), get cols() { return sh.W > sh.H ? 4 : 2; }, sig: () => st.code + st.msg, items: []};
    const rebuild = () => { const on = !!st.net; m.items = [
      {icon: 'share', label: t('sendLink'), disabled: !on, act: async () => { const r = await invite(); if (!r || st.hostMenu !== m) return; if (r === 'sent') return drive(); m.sub = r === 'copied' ? t('linkCopied') : r; m.sel = 1; sh.refresh(); }},
      ...(sh.inviteFriend && !guest() && !kid() ? [{icon: 'friends', label: t('invite'), disabled: !on || !st.code, act: () => sh.inviteFriend(st.code, o.game)}] : []),   // (16 Dec: a friend on the account gets the room in Invites on their title, rooms.json)
      {icon: 'go', label: t('drive'), disabled: !on, act: drive}, {icon: 'join', label: t('haveCode'), act: () => joinCode()}, {icon: 'back', label: t('back'), act: () => leave()}]; };
    m.head = (x, top) => { if (!st.code) return top; const w = Math.min(sh.W - 40 * sh.u, (sh.W > sh.H ? 420 : 640) * sh.u); drawCode(x, st.code, (sh.W - w) / 2, top, w, sh.px(18), sh.T.font, sh.T.ink); return top + Math.min(w / 4 * 0.82, 200) + sh.px(18) * 1.7; };
    rebuild(); sh.open(m); st.hostMenu = m;
    while (st.busy) { await new Promise(r => setTimeout(r, 120)); if (st.hostMenu !== m) return; }   // (opened again before the last try ended)
    if (st.net) return; st.busy = true;
    try { const net = await openSession(openOpts({op: 'host', hidden: true})); if (st.hostMenu !== m) { net.close(); return; } attach(net); st.msg = ''; m.sub = t('linkSub'); rebuild(); sh.norm(m); m.sel = 0; }
    catch (e) { if (st.hostMenu === m) m.sub = t(isOff() ? 'onlineOff' : internet() ? 'noServer' : 'offline'); } finally { st.busy = false; sh.refresh(); } }

  async function start() {
    if (barred()) return showWhy(whyNot());
    if (st.busy) return; if (isOff()) return showOff(); st.busy = true; say(t('starting'));
    if (guest()) { try { attach(await openSession(openOpts({op: 'host', hidden: true}))); st.msg = ''; waiting(); }
      catch (e) { await showWhy(); }
      finally { st.busy = false; } return; }
    try { await load(); const tk = await api('GET', '/api/ticket?host=me'); st.open = false;
      const net = await openSession({url: relayUrl(), op: 'host', game: o.game, ver: o.ver || '1', name: st.me.profile.name, max: o.maxPlayers || 4, lock: st.open ? '' : tk.ticket});
      attach(net); st.msg = ''; await presence(true); waiting(); }
    catch (e) { await showWhy(e.message === 'signin' ? 'signIn' : 'offline'); }
    finally { st.busy = false; } }
  async function joinRoom(code, hostId) {
    if (barred()) return showWhy(whyNot());
    if (SV) return enterCode(code, hostId);
    if (st.busy) return; if (isOff()) return showOff(); if (st.net) { const n = st.net; st.net = null; st.hostMenu = null; n.close(); } st.busy = true; say(t('connecting'));
    if (guest()) { try { attach(await openSession(openOpts({op: 'join', code}))); st.msg = ''; waiting(); }
      catch (e) { if (e.message === 'gone') await showWhy('roomOver', [{icon: 'friends', label: t('playFriends'), act: () => { sh.back(); together(); }}, ...(kid() || o.quick === false ? [] : [{icon: 'go', label: t('playOnline'), act: () => { sh.back(); o.zones ? zones() : quick(); }}])]);
        else await showWhy({full: 'full', update: 'update', friends: 'notFriend'}[e.message]); }
      finally { st.busy = false; } return; }
    try { await load(); let pass = '';
      const known = st.rooms.find(r => r.room === code); hostId = hostId || (known && known.hostId);
      if (hostId) pass = (await api('GET', '/api/ticket?host=' + encodeURIComponent(hostId))).ticket;
      else if (kid()) throw new Error('friends');
      const net = await openSession({url: relayUrl(), op: 'join', game: o.game, ver: o.ver || '1', name: st.me.profile.name, code, pass});
      attach(net); st.msg = ''; waiting(); }
    catch (e) { const w = {friends: 'notFriend', gone: 'noGame', full: 'full', update: 'update', signin: 'signIn'}[e.message] || 'offline';
      await showWhy(w, w === 'notFriend' ? [{icon: 'friends', label: t('addFriend'), act: () => { sh.back(); addFriend(); }}] : []); }
    finally { st.busy = false; } }

  // ---- Play now: any open game of this title, or a new one that others can find. A game that sets dropIn starts at once
  // and stays open on the relay, so others arrive while it runs. ----
  async function quick(moved) {
    if (barred()) return showWhy(whyNot()); if (st.busy || kid()) return; if (isOff()) return showOff(); st.busy = true; if (!moved) say(t('looking'));
    try { const net = moved || await quickSession(openOpts({mode: 'quick'}));
      attach(net); st.msg = '';
      if (!o.dropIn) waiting();                                    // a game that needs everyone at the start: wait for a second player, then Start
      else if (net.isHost) net.launch(o.game, '');             // a drop-in game: start now; attach() opens it so others arrive while it runs
      else if (net.room.state !== 'playing') waiting(); }          // (joined one that has not started yet)
    catch (e) { await showWhy(); }
    finally { st.busy = false; } }
  // alone in a quick game while another one is open (two players pressed Play now in the same second): move over to it
  async function seekBetter() {
    const net = st.net; if (!net || !net.quick || st.busy) return; const r = await betterRoom(net, openOpts());
    if (!r || st.net !== net || net.players.length > 1) return;
    try { const next = await openSession(openOpts({op: 'join', code: r.code})); next.quick = true; st.net = null; net.close(); quick(next); } catch (e) {} }
  // ---- Play online now: always-open sessions (15 Dec). o.zones = [{id, label, icon}]: pick one, be on the track; no host, no waiting. ----
  const people = n => n === 1 ? t('driverOn') : t('driversOn', n);
  async function count() { if (kid() || isOff() || !o.zones) return; if (st.counting || performance.now() - (st.countAt || -1e9) < 15000) return; st.counting = true; st.countAt = performance.now();
    const c = await onlineNow({url: relayUrl() || undefined, game: o.game}); st.counting = false; if (c) { st.on = c; sh.refresh(); } }
  /** the line under the title: how many real drivers are on now; with nobody on, an open door and no number */
  const onlineLine = () => { if (kid() || isOff() || !o.zones) return ''; count(); return st.on && st.on.online > 0 ? people(st.on.online) : t('openDoor'); };
  function zones() { if (isOff()) return showOff();
    const m = {kind: 'tiles', title: t('playOnline'), get sub() { return st.zoneMsg || onlineLine(); }, sig: () => st.zoneMsg + JSON.stringify(st.on || 0), cols: sh.W > sh.H ? 3 : 1, back: () => { st.zoneWant = ''; st.zoneMsg = ''; m.back = undefined; sh.back(); }, items: []};
    m.items = [...o.zones.map(z => ({icon: z.icon || 'go', label: z.label, act: () => zone(z.id)})), {icon: 'back', label: t('back'), act: () => m.back ? m.back() : sh.back()}]; st.zoneMsg = ''; sh.open(m); }
  /** into an open session. keep: the car stays where it is (the session ended, or the player moved away from somebody) */
  async function zone(id, {keep = false, not = ''} = {}) {
    if (familyShut()) { showWhy(whyNot()); return false; } if (st.busy || kid()) return false; st.busy = true; st.zoneWant = id; if (!keep) { st.zoneMsg = t('connecting'); sh.refresh(); }
    try { const net = await zoneSession(openOpts({mode: id, not, max: 8})); if (st.zoneWant !== id) { net.close(); return false; }
      net.keep = keep; const old = st.net; st.net = null; if (old) old.close(); attach(net); st.msg = st.zoneMsg = '';
      if (net.isHost && net.room.state !== 'playing') net.launch(o.game, ''); return true; }
    catch (e) { st.zoneMsg = ''; if (!keep) await showWhy({limit: 'busy', rest: 'rest', update: 'update'}[e.message]); return false; }
    finally { st.busy = false; } }
  function stopZone() { st.zoneWant = ''; }

  /** the tiles the title shows for online play (ultra-shell.mjs): with an account the three friend tiles, without one open play */
  // ---- Games nearby: the rooms on the console this page came from, as the console's Play together lists them ----
  async function nearLoad() { try { st.nearRooms = await listRooms({url: localUrl, game: o.game}); st.nearMsg = ''; } catch (e) { st.nearRooms = []; st.nearMsg = t('noServer'); }
    if (st.nearMenu) { st.nearMenu.rebuild(); sh.refresh(); } }
  function nearby() {
    const m = {kind: 'tiles', title: t('nearbyGames'), animate: true, items: [], sig: () => JSON.stringify(st.nearRooms || []) + (st.nearMsg || ''), back: () => { st.nearMenu = null; m.back = undefined; sh.back(); }};
    m.rebuild = () => { const rs = st.nearRooms || [];
      m.items = [...rs.map(r => ({icon: 'join', label: r.code.split('').join(' '), sub: r.players.length + '/' + r.max, act: () => nearJoin(r)})), {icon: 'back', label: t('back'), act: () => m.back()}];
      m.sub = st.nearMsg || (rs.length ? t('nearbyPick') : t('noNearby')); m.sel = Math.min(m.sel || 0, m.items.length - 1); };
    m.rebuild(); st.nearMenu = m; st.lastPoll = performance.now(); sh.open(m); nearLoad(); }
  function multi() {   // Multiplayer: Online (friends, open play) and Local (no internet)
    const on = near ? [] : [{icon: 'go', label: t('online'), act: () => sh.open({kind: 'tiles', title: t('online'), items: [{icon: 'friends', label: t('playFriends'), act: () => guest() ? together() : friends()}, ...(kid() || o.quick === false ? [] : [{icon: 'go', label: t('playOnline'), act: () => o.zones ? zones() : quick()}]), {icon: 'back', label: t('back'), act: () => sh.back()}]})}];
    sh.open({kind: 'tiles', title: t('multiplayer'), items: [...on, ...(localUrl ? [{icon: 'friends', label: t('localPlay'), act: () => local()}] : []), {icon: 'back', label: t('back'), act: () => sh.back()}]}); }
  function local() {
    sh.open({kind: 'tiles', title: t('localPlay'), items: [{icon: 'start', label: t('hostGame'), act: () => localHost()}, {icon: 'join', label: t('joinGame'), act: () => nearby()}, {icon: 'back', label: t('back'), act: () => sh.back()}]}); }
  async function localHost() {
    if (barred()) return showWhy(whyNot());
    if (st.busy) return; st.busy = true; say(t('starting'));
    try { attach(await openSession(openOpts({op: 'host', hidden: true, url: localUrl}))); st.localHosting = true; st.msg = ''; waiting(); }
    catch (e) { await showWhy({limit: 'busy'}[e.message] || 'noServer'); }
    finally { st.busy = false; } }
  async function nearJoin(r) { if (barred()) return showWhy(whyNot());   // (the room's own release: this page came from the console that runs it, so they always match)
    if (st.busy) return; st.busy = true; say(t('connecting'));
    try { attach(await openSession(openOpts({op: 'join', code: r.code, ver: r.ver, url: localUrl}))); st.nearMenu = null; st.msg = ''; waiting(); }
    catch (e) { await showWhy({full: 'full', update: 'update', gone: 'noGame'}[e.message] || 'noServer'); }
    finally { st.busy = false; } }

  function tiles() {   // (15 Dec: two plain ones, whoever is playing)
    if (near) return [{icon: 'friends', label: t('multiplayer'), act: () => multi()}];
    if (SV) return [{icon: 'friends', label: t('online'), act: () => servers()}];
    if (o.dropIn) return [{icon: 'friends', label: t('multiplayer'), act: () => multi()}];
    if (!guest()) return [{icon: 'friends', label: t('playFriends'), act: () => friends()}, {icon: 'join', label: t('join'), act: () => joinCode()}, {icon: 'start', label: t('startFriends'), small: true, act: () => start()}];
    return [...(kid() || o.quick === false ? [] : [{icon: 'friends', label: t('playNow'), act: () => quick()}]), {icon: 'join', label: t('join'), act: () => joinCode()}, {icon: 'start', label: t('startGame'), act: () => start()}]; }

  // ---- THE SERVERS (25 Dec 2026): Online is one list and one press, the same in every game. online: {game, ver, maxPlayers, dropIn: true, servers: true}, or
  // servers: [{id, name}] for a game with standing servers of its own (an id is fixed for good). onStart gets {net, seat, isHost, players, zone, keep}: keep is
  // true when the player comes back onto the same server after a drop: go on where you are. onLeave() when the player is on no server any more: go on alone.
  // onHide(seat): stop drawing that player. A child with no account is let onto none; with one, onto friends' servers only, and theirs is for friends only.
  const SV = o.servers && !near ? createServers({standing: o.servers === true ? [{id: 'open', get name() { return t('svOpen'); }}] : o.servers, seats: o.maxPlayers || 8, game: o.game, ver: o.ver || '1', name: myName, url: () => relayUrl() || undefined,
    why: () => isOff() ? 'off' : internet() ? '' : 'offline', may: S => familyShut() ? 'family' : !kid() ? '' : guest() ? 'kid' : S.id || (S.hosted && !S.friends) ? 'friends' : '', words: () => ({serverOf: t('svOf')}),
    start(net, S, back) { Object.assign(net, {served: true, keep: back}); net.zone = S.id || ''; V.was = S; V.in = true; if (!back) V.on = false; st.open = !S.friends; attach(net); if (!guest()) presence(true); },
    stop() { st.net = null; st.room = null; st.code = ''; if (!guest()) presence(true); },
    on(what, S) { if (what === 'family') return void 0;   /* (the page's own script says that line) */ note({lost: t('svLost'), back: t('svBack', {n: S.name}), away: t('svAway'), closed: t('svClosed'), rest: t('rest'), update: t('update'), kid: t('kidOnline'), friends: t('friendsOnly')}[what] || t('noServer')); }}) : null;
  const V = {list: null, heard: -1e9, asked: -1e9, turn: 0, newest: 0, menu: null, was: null, on: false, in: false}, OLD = 9000, fresh = () => performance.now() - V.heard < OLD;
  /** one line: in a menu its own message, in play the game's (say) or one drawn over it for a moment */
  const note = (s, ms = 5000) => { if (sh.menu) sh.toast(s, ms); else if (o.say) o.say(s); else if (sh.look && sh.look.line) sh.look.line(s, ms); };
  const whyLine = w => t({off: 'onlineOff', offline: 'offline', full: 'svFull', closed: 'svClosed', gone: 'svClosed', busy: 'busy', rest: 'rest', update: 'update', signIn: 'signIn', friends: 'notFriend', kid: 'kidOnline', family: 'familyOnline'}[w] || 'noServer');
  async function onto(run, line) { if (V.busy) return; V.busy = true; sh.toast(line, 12000); let r; try { r = await run(); } catch (e) { r = {why: 'noServer'}; } V.busy = false;
    if (r && r.ok && sh.look && sh.look.say) sh.look.say(''); if (r && (r.ok || r.why === 'left' || r.why === 'wait')) return; note(whyLine(r && r.why)); look(true); }
  // (a friend's own room: the host's ticket is asked for at each try, so a friend who was taken off the list does not come back on)
  const ticket = async id => { await load(); return (await api('GET', '/api/ticket?host=' + encodeURIComponent(id))).ticket; }, mine = x => ({url: relayUrl(), game: o.game, ver: o.ver || '1', name: st.me.profile.name, hold: 90, tryMs: 8000, ...x});
  const friendRow = r => ({key: 'f' + r.room, name: t('svOf', {n: r.host}), friends: true, enter: async () => { const pass = await ticket(r.hostId); return openSession(mine({op: 'join', code: r.room, pass})); }});
  const own = () => ({hosted: true, friends: true, name: t('svOf', {n: (st.me && st.me.profile && st.me.profile.name) || myName()}), enter: async () => { const lock = await ticket('me'); if (!lock) throw new Error('friends'); return openSession(mine({op: 'host', max: o.maxPlayers || 8, lock, handover: true})); }});
  const host = () => barred() ? note(t(whyNot())) : onto(() => kid() ? SV.join(own()) : SV.host(), t('svHosting'));
  /** by its letters: a friend's link or invitation */
  function enterCode(code, hostId) { const known = st.rooms.find(r => r.room === code); hostId = hostId || (known && known.hostId);
    const S = hostId && !guest() ? friendRow({room: code, hostId, host: (known && known.host) || ''}) : {code, name: '', friends: !guest(), enter: async () => { if (kid()) throw new Error('friends'); return openSession(openOpts({op: 'join', code, tryMs: 8000})); }};
    if (!known) S.name = ''; if (kid() && !hostId) return showWhy('notFriend'); return onto(() => SV.join(S), t('connecting')); }
  const rowsNow = () => { const l = V.list, pals = st.rooms.filter(r => r.game === o.game && !guest()).map(friendRow); if (kid()) return pals;
    return [...pals, ...(!l ? SV.standing() : fresh() ? l.rows || [] : (l.rows || SV.standing()).map(r => ({...r, n: null, who: [], more: 0})))]; };
  const rowOf = r => ({key: r.key, label: r.name, sub: r.friends ? t('svFriend') : r.n == null ? t('svAsking') : r.who.length ? r.who.join(', ') : r.more ? t('svSecond') : t('svEmpty'), right: r.n == null ? '' : r.n + '/' + r.max, rightColor: r.n ? 'on' : 'muted', button: t('svJoin'), does: t('svJoin'), act: () => onto(() => SV.join(r), t('svJoining', {n: r.name}))});
  function servers() {
    const m = {kind: 'list', wide: true, title: t('online'), sub: '', items: [], sig: () => V.sig}; V.menu = m; V.list = null; V.moved = false; fill(m); sh.open(m); look(true); }
  function fill(m) { const no = barred() ? familyShut() ? 'family' : 'kid' : isOff() ? 'off' : !internet() ? 'offline' : V.list && V.list.why, rows = no ? [] : rowsNow(), was = m.items[m.sel | 0], wasKey = was && was.key;
    const extra = [...(sh.invited && sh.invited() && !no ? [{key: 'inv', icon: 'friends', label: t('invites') + ' (' + sh.invited() + ')', act: () => sh.invites()}] : []), ...rows.map(rowOf)];
    m.sub = no ? whyLine(no) + (no === 'off' ? '. ' + t('turnOnline') : '') : kid() ? t(rows.length ? 'svKid' : 'svNoFriends') : '';
    m.items = [...(no && no !== 'kid' && no !== 'family' && no !== 'off' ? [{key: 'again', icon: 'go', main: true, label: t('tryAgain'), act: () => { V.list = null; fill(m); sh.refresh(); look(true); }}] : []), ...extra,
      ...(!guest() && !kid() && !no ? [{key: 'mine', icon: 'friends', label: t('startFriends'), act: () => onto(() => SV.join(own()), t('svHosting'))}] : []), ...(localUrl && !barred() ? [{key: 'local', icon: 'friends', label: t('localPlay'), act: () => local()}] : [])];
    m.button = no ? undefined : {label: t('svHost'), act: host}; const at = V.moved ? m.items.findIndex(i => i.key === wasKey) : 0; m.sel = Math.max(0, at); V.sel = m.sel; if (!m.items.length) m.items = [{key: 'none', icon: 'back', label: t('back'), act: () => sh.back()}];
    V.sig = JSON.stringify([m.sub, m.items, no]); }
  /** the list: asked when the place opens and every 2.5 s while it is on the screen */
  async function look(now) { const m = V.menu; if (!m || sh.menu !== m || (!now && performance.now() - V.asked < 2500)) return; V.asked = performance.now(); if (barred()) return; const n = ++V.turn;
    const [l] = await Promise.all([kid() ? {ok: true, rows: []} : SV.list(), guest() ? null : load()]); if (n < V.newest) return; V.newest = n;
    if (l.why === 'noServer' && V.list && V.list.ok && fresh()) return;   // (one lost question: what is shown is still fresh)
    V.list = l; if (l.ok) V.heard = performance.now(); if (sh.menu === m) redo(m); }
  const redo = m => { if ((m.sel | 0) !== V.sel) V.moved = true; const old = V.sig; fill(m); if (V.sig !== old) sh.refresh(); };
  const others = () => (st.room ? st.room.players : []).filter(p => p.on !== false && !(st.net && p.seat === st.net.seat));
  function who() { sh.open({title: t('svWho'), sub: others().length ? '' : t('svEmpty'), get items() { return [...others().map(p => ({label: p.name, ...(o.onHide ? {act: () => one(p)} : {info: true})})), {icon: 'back', label: t('back'), act: () => sh.back()}]; }}); }
  // (no Report here: the relay writes a report into its own log and nobody reads it. The row comes with a place where a person does, 25 Dec 2026)
  function one(p) { sh.open({title: p.name, sub: t('svHideSub'), items: [{label: t('svHide'), act: () => { o.onHide(p.seat); sh.back(); note(t('svHidden', {n: p.name})); }}, {icon: 'back', label: t('back'), act: () => sh.back()}]}); }
  /** what the pause menu adds: on a server, or after losing one */
  const pauseRows = () => { if (!SV) return []; const S = SV.server; if (!S) return V.was && V.on ? [{icon: 'go', label: t('svBackTo', {n: V.was.name}), act: () => { const W = V.was; sh.resume(); note(t('svJoining', {n: W.name}), 12000); SV.join(W, true).then(r => note(r.ok ? t('svBack', {n: W.name}) : whyLine(r.why))); }}] : [];
    const phone = !!(navigator.share || navigator.clipboard) && !(typeof window !== 'undefined' && window.ULTRA);
    return [{icon: 'friends', label: t('svWho'), act: who}, ...(st.code && !kid() && (guest() ? phone : !!sh.inviteFriend) ? [{icon: 'share', label: t('invite'), act: () => guest() ? invite().then(r => { if (r === 'copied') note(t('linkCopied')); }) : sh.inviteFriend(st.code, o.game)}] : []), {icon: 'back', label: t('svLeave'), act: () => { SV.leave(); sh.title(); }}]; };
  const where = () => { const S = SV && SV.server; return S ? S.name + (st.room ? '   ' + (others().length + 1) + '/' + (st.room.max || o.maxPlayers || 8) : '') : ''; };
  // the player is there: a key, a finger or a stick. Ten minutes without one gives the seat to somebody else
  let padAt = 0; const pads = now => { if (now - padAt < 1000) return; padAt = now; try { for (const p of navigator.getGamepads() || []) if (p && (p.axes.some(v => Math.abs(v) > .4) || p.buttons.some(b => b && b.value > .3))) SV.touch(); } catch (e) {} };
  if (SV) { try { sh.input.onKey(() => { if (sh.screen === 'play') SV.touch(); }); } catch (e) {} if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pointerdown', () => { if (sh.screen === 'play') SV.touch(); }, {capture: true, passive: true}); }
  const tick = now => { if (V.in && !SV.server && !SV.busy) { V.in = false; if (sh.screen !== 'title') try { o.onLeave && o.onLeave(); } catch (e) {} }   // (left, or given up: the game goes on alone)
    if (sh.screen === 'play') { if (SV.server) V.on = true; if (V.on) pads(now); } else if (sh.screen === 'title' && V.on) { V.on = false; V.was = null; SV.leave(); }
    const m = V.menu; if (m && sh.menu === m) { if (V.list && V.list.ok && !fresh() && !V.stale) { V.stale = true; redo(m); } else if (fresh()) V.stale = false; look(); } };

  // ---- Play with friends: faces of friends playing this game now ----
  function friends() {
    const m = {kind: 'tiles', title: t('friendsNow'), animate: true, items: [], sig: () => JSON.stringify(st.rooms) + st.msg};
    const rebuild = () => {
      const here = st.rooms.filter(r => r.game === o.game);
      m.items = [...here.map(r => ({label: r.host, color: '#1c4f7a', draw: (x, cx, cy, s) => drawFace(x, r.host, r.color, cx, cy, s / 2, sh.T.font), act: () => joinRoom(r.room, r.hostId)})),
        {icon: 'start', label: t('startFriends'), small: true, act: () => start()}, {icon: 'add', label: t('addFriend'), act: () => addFriend()}, {icon: 'back', label: t('back'), act: () => sh.back()}];
      m.sub = st.msg || (here.length ? '' : t('noFriendsNow')); m.sel = Math.min(m.sel || 0, m.items.length - 1); };
    m.rebuild = rebuild; rebuild(); st.friendsMenu = m; sh.open(m); load().then(() => { rebuild(); sh.refresh(); }); }

  // ---- pick 4 pictures (Join a game, and a friend's code) ----
  function picker(title, done) {
    const pick = [], m = {title, back: () => { if (pick.length) { pick.pop(); sh.refresh(); } else { m.back = undefined; sh.back(); } }, sel: 0, items: [], aWord: t('choose'),
      sig: () => pick.join('') + m.sel,
      keys: (mm) => { const I = sh.input; const c = 6;
        if (I.took('LEFT')) mm.sel = (mm.sel + 23) % 24; else if (I.took('RIGHT')) mm.sel = (mm.sel + 1) % 24;
        else if (I.took('UP')) mm.sel = (mm.sel + 24 - c) % 24; else if (I.took('DOWN')) mm.sel = (mm.sel + c) % 24;
        else if (I.took('A')) { pick.push(LETTERS[mm.sel]); sh.audio.play('click', 1) || sh.audio.play('ui-ok'); if (pick.length === 4) { const code = pick.join(''); pick.length = 0; m.back = undefined; sh.back(); done(code); } }
        else if (I.took('B')) mm.back(); else return false; sh.refresh(); return true; },
      draw: (x, mm) => { const u = sh.u, W = sh.W, H = sh.H; x.fillStyle = sh.T.shade; x.fillRect(0, 0, W, H); x.textAlign = 'center'; x.textBaseline = 'middle';
        x.font = sh.font(30); x.fillStyle = sh.T.title; x.fillText(title, W / 2, 36 * u);
        const sw = Math.min(110 * u, (W - 80 * u) / 4); for (let i = 0; i < 4; i++) { const cx = W / 2 + (i - 1.5) * (sw + 14 * u), y = 70 * u;
          x.fillStyle = pick[i] ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.12)'; rr(x, cx - sw / 2, y, sw, sw, 12 * u); x.fill();
          if (pick[i]) drawPicture(x, LETTERS.indexOf(pick[i]), cx, y + sw / 2, sw * 0.85); else { x.font = sh.font(30); x.fillStyle = sh.T.dim; x.fillText(String(i + 1), cx, y + sw / 2); } }
        const top = 70 * u + sw + 18 * u, cell = Math.min((W - 30 * u) / 6, (H - top - 80 * u) / 4);
        mm._cells = [];   // (where each picture is, so a finger can pick it)
        for (let i = 0; i < 24; i++) { const cx = (W - cell * 6) / 2 + (i % 6 + 0.5) * cell, cy = top + (Math.floor(i / 6) + 0.5) * cell, on = i === mm.sel; mm._cells.push([cx - cell / 2, cy - cell / 2, cell, cell]);
          x.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.8)'; rr(x, cx - cell * 0.45, cy - cell * 0.45, cell * 0.9, cell * 0.9, 10 * u); x.fill();
          if (on) { x.lineWidth = 5 * u; x.strokeStyle = sh.T.accent; x.stroke(); }
          drawPicture(x, i, cx, cy - cell * 0.08, cell * 0.62); x.font = sh.font(14); x.fillStyle = '#101116'; x.fillText(NAMES[i], cx, cy + cell * 0.32); } }};
    sh.open(m); }
  function joinCode() { if (barred()) return void showWhy(whyNot()); picker(t('pickFour'), code => joinRoom(code)); }

  // ---- Add a friend: my 4 pictures to say or send, or type theirs. The site says when a request waits: Request sent. ----
  async function addFriend() {
    let mine = ''; try { await load(); mine = (await api('POST', '/api/invites', {pics: true})).code; } catch (e) {}
    const m = {kind: 'tiles', title: t('yourCode'), back: undefined, head: (x, top) => { if (!mine) return top; const W = sh.W, w = Math.min(W - 40 * sh.u, 480 * sh.u);
      drawCode(x, mine, (W - w) / 2, top, w, sh.px(20), sh.T.font, sh.T.ink); const s = Math.min(w / 4 * 0.82, 200), y = top + s + sh.px(20) * 1.8;
      x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.textAlign = 'center'; x.fillText(t('orNumber') + ' ' + codeToNumber(mine), W / 2, y); return y + sh.px(18) * 1.6; },
      sub: mine ? '' : (st.msg || t('offline')),
      items: [{icon: 'join', label: t('theirCode'), act: () => picker(t('theirCode'), async code => {
          let w = 'friendAdded'; try { const r = await api('POST', '/api/invites/redeem', {code}); if (r.waiting) w = 'asked'; } catch (e) { w = 'badCode'; }
          sh.open({kind: 'tiles', form: true, title: t(w), items: [{icon: 'go', label: t('done'), act: () => { sh.back(); sh.back(); }}]}); })},
        ...(mine ? [{icon: 'share', label: t('share'), act: () => share(mine)}] : []), {icon: 'back', label: t('back'), act: () => sh.back()}]};
    sh.open(m); }

  // ---- Share: the code alone, as big as the screen allows, for a screenshot or reading out on a call ----
  function share(code = st.code) {
    sh.open({prompts: false, animate: false, draw: (x) => { const W = sh.W, H = sh.H, u = sh.u; x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = sh.font(30); x.fillStyle = '#101116'; x.fillText(o.title || '', W / 2, 40 * u);
      const w = Math.min(W - 30 * u, (H - 200 * u) * 4 / 1.3); drawCode(x, code, (W - w) / 2, 80 * u, w, sh.px(30), sh.T.font, '#101116');
      const s = Math.min(w / 4 * 0.82, 200); x.font = sh.font(26); x.fillStyle = '#101116'; x.fillText(codeToNumber(code), W / 2, 80 * u + s + sh.px(30) * 2.6);
      const who = st.me && st.me.profile && st.me.profile.name;   // (the sender's face and name: the friend knows whose game it is and which of their own faces is the friend)
      if (who && code === st.code) { const fy = H - 110 * u, r = 26 * u; drawFace(x, who, (st.me.profile.color || '#ffb347'), W / 2 - 90 * u, fy, r, sh.T.font); x.textAlign = 'left'; x.font = sh.font(24); x.fillStyle = '#101116'; x.fillText(t('gameOf', who), W / 2 - 55 * u, fy); x.textAlign = 'center'; }
      x.font = sh.font(18, 400); x.fillStyle = '#5c636a'; x.fillText(codeToWords(code).join(' · '), W / 2, H - 30 * u); }, items: [{label: t('back'), act: () => sh.back()}]}); }

  // ---- THE PIT'S DOOR (21 Dec 2026): the game's own menu (BLACKLINE's pit lane) runs the same rooms with none of this file's
  // screens. Every call answers {ok: true} or {why}: off (the console's Online play switch), offline (the device says no
  // internet), noServer (the relay does not answer), gone, full, update, friends, signIn, busy, rest, noLocal (nothing here can
  // play local), noService (the console's room service did not answer), noWifi (a console on no network: its own hotspot can
  // be started). Kid rules are the ones above: no open game, friends' rooms only, a locked room when a kid starts one.
  const PIT_TRY = 8000;
  const why = e => { const m = e && e.message; if (m === 'signin' || (e && e.status === 401)) return {why: 'signIn'};
    return {why: {full: 'full', update: 'update', gone: 'gone', game: 'gone', bad: 'gone', friends: 'friends', limit: 'busy', rest: 'rest'}[m] || (isOff() ? 'off' : internet() ? 'noServer' : 'offline')}; };
  const pre = () => isOff() ? 'off' : internet() && !near ? '' : 'offline';   // (a page a console handed out on its own Wi-Fi or cable has no internet: local only)
  /** does the relay answer at all? asked twice, 3 s each: a closed door is known in under a second, not after every retry */
  async function reach() { const u = relayHttp(relayUrl() || undefined) + '/rooms?game=' + encodeURIComponent(o.game);
    for (let i = 0; i < 2; i++) { try { const r = await fetch(u, {cache: 'no-store', signal: AbortSignal.timeout(3000)}); if (r.ok) { try { await r.arrayBuffer(); } catch (e) {} return true; } } catch (e) {} if (!i) await new Promise(r => setTimeout(r, 400)); } return false; }
  const into = (net, extra) => { Object.assign(net, {pit: true}, extra); const old = st.net; st.net = null; if (old) old.close(); attach(net); st.msg = ''; return {ok: true}; };
  const un = () => { const u = typeof window !== 'undefined' && window.ULTRA ? window.ultraNet : null; return u && typeof u.host === 'function' && typeof u.list === 'function' ? u : null; };   // (the console's own door: its room service starts when a room is hosted through it)
  const nearUrl = u => /^ws:\/\/(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(u || ''));
  const guard = async f => { if (st.busy) return {why: 'wait'}; st.busy = true; try { return await f(); } catch (e) { return why(e); } finally { st.busy = false; } };
  const online = async f => { const p = pre(); if (p) return {why: p}; return guard(async () => { if (!await reach()) return {why: internet() ? 'noServer' : 'offline'}; return f(); }); };
  const pit = {
    kid, guest, state: st, zones: () => kid() ? [] : (o.zones || []), canQuick: () => !kid() && o.quick !== false,
    hasLocal: () => !!localUrl || !!un(), hotspot: () => st.hotspot || null,
    /** straight into a game with whoever is on: the open session of one zone (o.zones), else the fullest open room or a new one */
    quick: id => kid() ? Promise.resolve({why: 'friends'}) : online(async () => {
      const net = o.zones && id ? await zoneSession(openOpts({mode: id, max: 8, tryMs: PIT_TRY})) : await quickSession(openOpts({mode: 'quick', tryMs: PIT_TRY}));
      const r = into(net); if (net.isHost && net.room.state !== 'playing') net.launch(o.game, ''); return r; }),
    /** a room for friends, never listed: its 4 letters are the way in. It runs at once, so the starter can drive while friends arrive */
    host: () => barred() ? Promise.resolve({why: familyShut() ? 'family' : 'kid'}) : online(async () => { let net;
      if (guest()) net = await openSession(openOpts({op: 'host', hidden: true, tryMs: PIT_TRY}));
      else { await load(); const tk = await api('GET', '/api/ticket?host=me'); st.open = false;
        net = await openSession({url: relayUrl(), op: 'host', game: o.game, ver: o.ver || '1', name: st.me.profile.name, max: o.maxPlayers || 4, lock: tk.ticket, tryMs: PIT_TRY}); }
      const r = into(net); net.launch(o.game, ''); if (!guest()) presence(true); return r; }),
    /** a friend's room by its 4 letters (hostId: from a friend's row, for the ticket a locked room asks for) */
    join: (code, hostId) => barred() ? Promise.resolve({why: familyShut() ? 'family' : 'kid'}) : online(async () => { let net;
      if (guest()) net = await openSession(openOpts({op: 'join', code, tryMs: PIT_TRY}));
      else { await load(); let pass = ''; const known = st.rooms.find(r => r.room === code); hostId = hostId || (known && known.hostId);
        if (hostId) pass = (await api('GET', '/api/ticket?host=' + encodeURIComponent(hostId))).ticket; else if (kid()) throw new Error('friends');
        net = await openSession({url: relayUrl(), op: 'join', game: o.game, ver: o.ver || '1', name: st.me.profile.name, code, pass, tryMs: PIT_TRY}); }
      return into(net); }),
    /** friends on the account playing this game now: [{name, room, hostId}] ([] for a player with no account) */
    friends: async () => { if (guest()) return []; await load(); return st.rooms.filter(r => r.game === o.game).map(r => ({name: r.host, room: r.room, hostId: r.hostId})); },
    /** a local game on this console (its own room service) or, for a page a console handed out, on that console.
     *  hotspot: true starts the console's own small Wi-Fi first, for a console that is on no network */
    localHost: ({hotspot = false} = {}) => barred() ? Promise.resolve({why: familyShut() ? 'family' : 'kid'}) : guard(async () => { const u = un();
      if (u) { if (!u.available && !(u.nearby && u.nearby.on)) { if (!hotspot || !u.nearby || !u.nearby.start) return {why: 'noWifi'}; const h = await u.nearby.start(); st.hotspot = {name: h.name, code: h.code, pass: h.pass}; }
        try { await u.host({game: o.game, maxPlayers: o.maxPlayers || 4, where: 'lan'}); return into(await consoleSession(u), {waits: true, local: true}); } catch (e) { return {why: 'noService'}; } }
      if (!localUrl) return {why: 'noLocal'};
      try { return into(await openSession(openOpts({op: 'host', hidden: true, url: localUrl, tryMs: 4000})), {waits: true, local: true}); } catch (e) { return {why: e.message === 'limit' ? 'busy' : 'noService'}; } }),
    /** the local games that can be joined from here: {rooms: [{code, players, max, ...}], hotspots: ['R36-...']} */
    localRooms: async () => { const u = un();
      try { if (u) { const all = await u.list(), rooms = all.filter(r => r.game === o.game && (r.where === 'lan' || nearUrl(r.url))).map(r => ({...r, players: typeof r.players === 'number' ? r.players : (r.players || []).length}));
          let hotspots = []; if (!rooms.length && u.nearby && !u.nearby.on && u.nearby.scan) try { hotspots = await u.nearby.scan(); } catch (e) {}
          return {ok: true, rooms, hotspots}; }
        if (!localUrl) return {why: 'noLocal'};
        return {ok: true, rooms: (await listRooms({url: localUrl, game: o.game})).map(r => ({...r, players: r.players.length})), hotspots: []}; } catch (e) { return {why: 'noService'}; } },
    localJoin: r => barred() ? Promise.resolve({why: familyShut() ? 'family' : 'kid'}) : guard(async () => { const u = un();
      try { if (u) { await u.join(r); return into(await consoleSession(u), {local: true}); }
        return into(await openSession(openOpts({op: 'join', code: r.code, ver: r.ver, url: localUrl, tryMs: 4000})), {local: true}); } catch (e) { const w = why(e).why; return {why: w === 'full' || w === 'update' || w === 'gone' ? w : 'noService'}; } }),
    /** another console's hotspot, by its name and the 4 digits on its screen */
    hotspotJoin: (name, code) => barred() ? Promise.resolve({why: familyShut() ? 'family' : 'kid'}) : guard(async () => { const u = un(); if (!u || !u.nearby || !u.nearby.join) return {why: 'noLocal'}; try { await u.nearby.join(name, code); return {ok: true}; } catch (e) { return {why: 'gone'}; } }),
    /** the room starts for everybody in it (its first driver only; a room made here has started already) */
    launch() { if (st.net && st.net.isHost) st.net.launch(o.game, ''); },
    leave() { const n = st.net; st.net = null; st.code = ''; st.room = null; if (n) n.close(); if (!guest()) presence(true);
      if (st.hotspot) { st.hotspot = null; const u = un(); try { u && u.nearby && u.nearby.stop && Promise.resolve(u.nearby.stop()).catch(() => {}); } catch (e) {} } },
    link, invite,
    /** friends on the account who can be asked into this room, and the asking: -> [{id, name, playing}] | null */
    pals: async () => { try { const f = sh.cloud && sh.cloud().friends(); return f ? await f.list() : null; } catch (e) { return null; } },
    ask: async id => { try { const f = sh.cloud().friends(), r = await f.invite(id, sh.cloud().id, st.code); return r && r.ok ? {ok: true} : {why: (r && r.error) || 'offline'}; } catch (e) { return {why: 'offline'}; } },
    /** Add a friend: this player's own code to say, and a friend's code to enter */
    myCode: async () => { try { await load(); const c = (await api('POST', '/api/invites', {pics: true})).code; return {ok: true, code: c, number: codeToNumber(c)}; } catch (e) { return why(e); } },
    redeem: async code => { try { const r = await api('POST', '/api/invites/redeem', {code}); return {ok: true, waiting: !!r.waiting}; } catch (e) { return {why: 'badCode'}; } },
  };
  // the page that opened the game may ask to go straight into a friend's game (the face tile "Play with <friend>"): once, after the title shows
  setTimeout(() => { const j = acc().join; if (j && j.room) { const w = window.ULTRA_ACCOUNT || (window.parent && window.parent.ULTRA_ACCOUNT); if (w) w.join = null; if (o.onJoinAsked) o.onJoinAsked(j.room, j.hostId); else load().then(() => joinRoom(j.room, j.hostId)); } }, 600);   // (a game with its own menu takes the room there)
  return {
    available: lineAllowed, pit, nearby, near: () => near, friends, joinCode, start, share, invite, together, addFriend, joinRoom, servers: SV, serverList: SV ? servers : null, pauseRows, where, quick, zones, zone, stopZone, onlineLine, tiles, guest, name: myName, newName, state: st, numberToCode,
    /** called by the shell every frame: friends list and presence stay fresh while their screens show */
    frame() { const now = performance.now(); if (SV) tick(now);
      if (near && sh.menu && sh.menu === st.nearMenu && now - st.lastPoll > 3000) { st.lastPoll = now; nearLoad(); }
      if (sh.menu && sh.menu === st.friendsMenu && now - st.lastPoll > 4000) { st.lastPoll = now; load().then(() => { st.friendsMenu.rebuild(); sh.refresh(); }); }
      if (st.net && st.net.quick && now - st.lastBetter > 6000) { st.lastBetter = now; seekBetter(); }
      if (st.net && !guest()) presence(); } };
}

// The 8 preset emotes as pictures (kit/net EMOTES ids; never text from a player)
export function drawEmote(g, word, cx, cy, r) {
  g.save(); g.translate(cx, cy); g.lineWidth = Math.max(2, r * 0.12); g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#101116';
  const face = () => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fillStyle = '#ffce41'; g.fill(); g.stroke(); g.fillStyle = '#101116'; };
  const eyes = () => { for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * 0.36, -r * 0.2, r * 0.1, 0, Math.PI * 2); g.fill(); } };
  if (word === 'wave') { g.fillStyle = '#ffd9b0'; rr(g, -r * 0.5, -r * 0.2, r, r * 1.1, r * 0.3); g.fill(); g.stroke(); for (let i = 0; i < 4; i++) { rr(g, -r * 0.5 + i * r * 0.26, -r * 0.95, r * 0.22, r * 0.85, r * 0.1); g.fill(); g.stroke(); } }
  else if (word === 'thumbs') { g.fillStyle = '#ffd9b0'; rr(g, -r * 0.6, -r * 0.1, r * 1.2, r * 0.95, r * 0.25); g.fill(); g.stroke(); rr(g, -r * 0.2, -r * 0.95, r * 0.4, r * 0.95, r * 0.18); g.fill(); g.stroke(); }
  else if (word === 'laugh') { face(); for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * 0.36, -r * 0.15, r * 0.16, Math.PI, 0); g.stroke(); } g.beginPath(); g.arc(0, r * 0.15, r * 0.5, 0, Math.PI); g.closePath(); g.fill(); }
  else if (word === 'wow') { face(); eyes(); g.beginPath(); g.ellipse(0, r * 0.4, r * 0.2, r * 0.28, 0, 0, Math.PI * 2); g.fill(); }
  else if (word === 'sorry') { face(); eyes(); g.beginPath(); g.arc(0, r * 0.65, r * 0.35, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
  else if (word === 'heart') { g.fillStyle = '#e84a5f'; g.beginPath(); g.moveTo(0, r * 0.85); g.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.6, -r * 1.1, 0, -r * 0.35); g.bezierCurveTo(r * 0.6, -r * 1.1, r * 1.4, -r * 0.1, 0, r * 0.85); g.fill(); g.stroke(); }
  else if (word === 'fire') { g.fillStyle = '#ff7a00'; g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * 0.9, -r * 0.2, r * 0.8, r * 0.9, 0, r * 0.9); g.bezierCurveTo(-r * 0.8, r * 0.9, -r * 0.9, -r * 0.1, -r * 0.3, -r * 0.3); g.bezierCurveTo(-r * 0.2, -r * 0.6, 0, -r * 0.7, 0, -r); g.fill(); g.stroke(); }
  else { g.fillStyle = '#56c271'; rr(g, -r, -r * 0.6, r * 2, r * 1.2, r * 0.3); g.fill(); g.stroke(); g.fillStyle = '#101116'; g.font = '900 ' + Math.round(r * 0.9) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('GG', 0, r * 0.05); }   // (gg: the one that is letters, and it is ours, not typed)
  g.restore();
}
