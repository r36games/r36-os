// Checked-against: ultra-run/ultra_net.mjs (window.ultraNet: console rooms with a text list and letter codes; no friends,
// no accounts, no pictures, no kid rules), ultra-run/games/together (the console's Play together lobby tile, rooms by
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
import {openSession} from './net.mjs';   // (13 Dec: the Ultra Net session: rejoin, emotes, the two patterns)

export function createOnline(sh, o) {
  const acc = () => {
    const w = window.ULTRA_ACCOUNT || (window.parent && window.parent !== window && window.parent.ULTRA_ACCOUNT) || {};
    let tok = w.token; try { tok = tok || localStorage.getItem('ultra-player-token'); } catch (e) {}
    const base = w.base || (/^\/(play|store)\//.test(location.pathname) ? location.origin : null);   // (only what the device was connected to; nothing built in)
    return {base, token: tok, relay: w.relay, join: w.join}; };
  const api = async (m, p, body) => { const a = acc(); if (!a.token || !a.base) throw new Error('signin');
    const r = await fetch(a.base + p, {method: m, headers: {'content-type': 'application/json', authorization: 'Bearer ' + a.token}, body: body ? JSON.stringify(body) : undefined});
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'http ' + r.status), {status: r.status}); return j; };
  const st = {me: null, friends: [], rooms: [], net: null, room: null, code: '', open: false, msg: '', lastPoll: 0, lastPresence: 0, busy: false};
  const kid = () => st.me && st.me.profile && st.me.profile.kind === 'kid';
  const relayUrl = () => { const a = acc(); return a.relay || (st.me && st.me.relay) || null; };   // (the server says where its relay is; nothing built in)
  const say = (m) => { st.msg = m; sh.refresh(); };
  const load = async () => { try { st.me = st.me || await api('GET', '/api/me'); const [f, r] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/rooms')]); st.friends = f; st.rooms = r; st.msg = ''; }
    catch (e) { st.msg = e.message === 'signin' || e.status === 401 ? t('signIn') : t('offline'); } sh.refresh(); };

  // ---- the waiting room: faces of who is here; the starter has Start ----
  function waiting() {
    const m = {kind: 'tiles', title: o.title || '', back: () => leave(), animate: true, sig: () => JSON.stringify(st.room && st.room.players) + st.msg,
      head: (x, top) => headCode(x, top), items: []};
    let couldStart = false;
    const rebuild = () => { const host = st.net && st.net.seat === 0, n = st.room ? st.room.players.length : 1;
      const can = host && n >= 2; if (can && !couldStart) m.sel = 0; couldStart = can;   // (a friend came in: Start is the next thing to press)
      m.items = [...(host ? [{icon: 'go', label: t('start'), disabled: n < 2, act: () => st.net.launch(o.game, '')}] : []),
        {icon: 'share', label: t('share'), act: () => share()},
        ...(host && !kid() ? [{icon: st.open ? 'open' : 'lock', label: st.open ? t('anyone') : t('friendsOnly'), small: true, act: () => { st.open = !st.open; presence(true); rebuild(); sh.refresh(); }}] : []),
        {icon: 'back', label: t('back'), act: () => leave()}]; m.sel = Math.min(m.sel || 0, m.items.length - 1); };
    m.rebuild = rebuild; rebuild(); st.waitMenu = m; sh.open(m); }
  function headCode(x, top) {   // the 4 pictures, their words, the number, then the faces of who is here
    const u = sh.u, W = sh.W, w = Math.min(W - 40 * u, 520 * u), fs = sh.px(20);
    drawCode(x, st.code, (W - w) / 2, top, w, fs, sh.T.font, sh.T.ink); const s = Math.min(w / 4 * 0.82, 200);
    let y = top + s + fs * 2.5; x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t('orNumber') + ' ' + codeToNumber(st.code), W / 2, y); y += fs * 1.4;
    const ps = (st.room && st.room.players) || [], r = 26 * u; ps.forEach((p, i) => { const cx = W / 2 + (i - (ps.length - 1) / 2) * r * 3; drawFace(x, p.name, ['#ffb347', '#6fd3ff', '#8dd5a0', '#f48fb1'][p.seat % 4], cx, y + r, r, sh.T.font);
      x.font = sh.font(16); x.fillStyle = sh.T.ink; x.fillText(p.name, cx, y + r * 2 + fs * 0.7); });
    if (!ps.length || ps.length < 2) { x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.fillText(t('waitingFor'), W / 2, y + r * 3 + fs * 1.4); }
    if (st.msg) { x.font = sh.font(20); x.fillStyle = sh.T.accent; x.fillText(st.msg, W / 2, y + r * 3 + fs * 2.6); }
    return y + r * 3 + fs * 3.4; }

  function attach(net) {
    st.net = net; st.room = net.room; st.code = net.room.code;
    net.on('room', r => { st.room = r; st.waitMenu && st.waitMenu.rebuild(); sh.refresh(); });
    net.on('launch', () => { const players = st.room.players; sh.play(() => o.onStart && o.onStart({net, seat: net.seat, isHost: net.seat === 0, players, room: st.code})); });
    net.on('error', why => say(t({full: 'full', update: 'update', gone: 'noGame', friends: 'notFriend'}[why] || 'offline')));
    net.on('close', () => { if (st.net === net) { st.net = null; presence(true); } }); }
  function leave() { if (st.net) st.net.close(); st.net = null; st.code = ''; st.waitMenu = null; presence(true); if (sh.menu) sh.menu.back = undefined; sh.back(); }
  async function presence(now) {
    if (now !== true && performance.now() - st.lastPresence < 30000) return; st.lastPresence = performance.now();
    try { await api('POST', '/api/presence', st.net ? {game: o.game, room: st.code, open: st.open} : {game: o.game}); } catch (e) {} }

  async function start() {
    if (st.busy) return; st.busy = true; say(t('starting'));
    try { await load(); const tk = await api('GET', '/api/ticket?host=me'); st.open = false;
      const net = await openSession({url: relayUrl(), op: 'host', game: o.game, ver: o.ver || '1', name: st.me.profile.name, max: o.maxPlayers || 4, lock: st.open ? '' : tk.ticket});
      attach(net); st.msg = ''; await presence(true); waiting(); }
    catch (e) { say(e.message === 'signin' ? t('signIn') : t('offline')); sh.open({kind: 'tiles', title: st.msg, items: [{icon: 'back', label: t('back'), act: () => sh.back()}]}); }
    finally { st.busy = false; } }
  async function joinRoom(code, hostId) {
    if (st.busy) return; st.busy = true; say(t('connecting'));
    try { await load(); let pass = '';
      const known = st.rooms.find(r => r.room === code); hostId = hostId || (known && known.hostId);
      if (hostId) pass = (await api('GET', '/api/ticket?host=' + encodeURIComponent(hostId))).ticket;
      else if (kid()) throw new Error('friends');
      const net = await openSession({url: relayUrl(), op: 'join', game: o.game, ver: o.ver || '1', name: st.me.profile.name, code, pass});
      attach(net); st.msg = ''; waiting(); }
    catch (e) { const w = {friends: 'notFriend', gone: 'noGame', full: 'full', update: 'update', signin: 'signIn'}[e.message] || 'offline';
      sh.open({kind: 'tiles', title: t(w), items: [...(w === 'notFriend' ? [{icon: 'friends', label: t('addFriend'), act: () => { sh.back(); addFriend(); }}] : []), {icon: 'back', label: t('back'), act: () => sh.back()}]}); }
    finally { st.busy = false; } }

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
        for (let i = 0; i < 24; i++) { const cx = (W - cell * 6) / 2 + (i % 6 + 0.5) * cell, cy = top + (Math.floor(i / 6) + 0.5) * cell, on = i === mm.sel;
          x.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.8)'; rr(x, cx - cell * 0.45, cy - cell * 0.45, cell * 0.9, cell * 0.9, 10 * u); x.fill();
          if (on) { x.lineWidth = 5 * u; x.strokeStyle = sh.T.accent; x.stroke(); }
          drawPicture(x, i, cx, cy - cell * 0.08, cell * 0.62); x.font = sh.font(14); x.fillStyle = '#101418'; x.fillText(NAMES[i], cx, cy + cell * 0.32); } }};
    sh.open(m); }
  function joinCode() { picker(t('pickFour'), code => joinRoom(code)); }

  // ---- Add a friend: my 4 pictures to say or send, or type theirs. A grown-up says yes for kids. ----
  async function addFriend() {
    let mine = ''; try { await load(); mine = (await api('POST', '/api/invites', {pics: true})).code; } catch (e) {}
    const m = {kind: 'tiles', title: t('yourCode'), back: undefined, head: (x, top) => { if (!mine) return top; const W = sh.W, w = Math.min(W - 40 * sh.u, 480 * sh.u);
      drawCode(x, mine, (W - w) / 2, top, w, sh.px(20), sh.T.font, sh.T.ink); const s = Math.min(w / 4 * 0.82, 200), y = top + s + sh.px(20) * 1.8;
      x.font = sh.font(18, 400); x.fillStyle = sh.T.dim; x.textAlign = 'center'; x.fillText(t('orNumber') + ' ' + codeToNumber(mine), W / 2, y); return y + sh.px(18) * 1.6; },
      sub: mine ? '' : (st.msg || t('offline')),
      items: [{icon: 'join', label: t('theirCode'), act: () => picker(t('theirCode'), async code => {
          let w = 'friendAdded'; try { const r = await api('POST', '/api/invites/redeem', {code}); if (r.waiting) w = 'askGrownUp'; } catch (e) { w = 'badCode'; }
          sh.open({kind: 'tiles', title: t(w), items: [{icon: 'go', label: t('done'), act: () => { sh.back(); sh.back(); }}]}); })},
        ...(mine ? [{icon: 'share', label: t('share'), act: () => share(mine)}] : []), {icon: 'back', label: t('back'), act: () => sh.back()}]};
    sh.open(m); }

  // ---- Share: the code alone, as big as the screen allows, for a screenshot or reading out on a call ----
  function share(code = st.code) {
    sh.open({prompts: false, animate: false, draw: (x) => { const W = sh.W, H = sh.H, u = sh.u; x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = sh.font(30); x.fillStyle = '#101418'; x.fillText(o.title || '', W / 2, 40 * u);
      const w = Math.min(W - 30 * u, (H - 200 * u) * 4 / 1.3); drawCode(x, code, (W - w) / 2, 80 * u, w, sh.px(30), sh.T.font, '#101418');
      const s = Math.min(w / 4 * 0.82, 200); x.font = sh.font(26); x.fillStyle = '#101418'; x.fillText(codeToNumber(code), W / 2, 80 * u + s + sh.px(30) * 2.6);
      const who = st.me && st.me.profile && st.me.profile.name;   // (the sender's face and name: the friend knows whose game it is and which of their own faces is the friend)
      if (who && code === st.code) { const fy = H - 110 * u, r = 26 * u; drawFace(x, who, (st.me.profile.color || '#ffb347'), W / 2 - 90 * u, fy, r, sh.T.font); x.textAlign = 'left'; x.font = sh.font(24); x.fillStyle = '#101418'; x.fillText(t('gameOf', who), W / 2 - 55 * u, fy); x.textAlign = 'center'; }
      x.font = sh.font(18, 400); x.fillStyle = '#5c636a'; x.fillText(codeToWords(code).join(' · '), W / 2, H - 30 * u); }, items: [{label: t('back'), act: () => sh.back()}]}); }

  // the page that opened the game may ask to go straight into a friend's game (the face tile "Play with <friend>"): once, after the title shows
  setTimeout(() => { const j = acc().join; if (j && j.room) { const w = window.ULTRA_ACCOUNT || (window.parent && window.parent.ULTRA_ACCOUNT); if (w) w.join = null; load().then(() => joinRoom(j.room, j.hostId)); } }, 600);
  return {
    available: () => true, friends, joinCode, start, share, addFriend, joinRoom, state: st, numberToCode,
    /** called by the shell every frame: friends list and presence stay fresh while their screens show */
    frame() { const now = performance.now();
      if (sh.menu && sh.menu === st.friendsMenu && now - st.lastPoll > 4000) { st.lastPoll = now; load().then(() => { st.friendsMenu.rebuild(); sh.refresh(); }); }
      if (st.net) presence(); } };
}
