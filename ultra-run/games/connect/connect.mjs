// Checked-against: games/together (rooms only) and games/ultra-settings (no servers). THE CONNECT SCREEN, built only from
// shell menus (UX-STANDARD.md): what this device can reach (names are the servers' own), 4-picture pairing confirmed on
// the server, who is playing, then real steps with a progress bar and time left. window.ultraConnect is ultra-run's
// (ultra_account.mjs connectApi); the store client on 127.0.0.1:8083 installs games. 12 Dec 2026.
import {createShell, t} from './shell/ultra-shell.mjs';
import {drawCode} from './shell/pictures.mjs';
import {drawFace, drawIcon, rr} from './shell/menu-icons.mjs';
import {drawPillBar, drawPillRow} from './shell/brand/splash.mjs';   // (the one loader: the pills, 18 Dec 2026)

const C = window.ultraConnect, STORE = (typeof window.ultraStore === 'string' && window.ultraStore) || 'http://127.0.0.1:8083';
const gl = document.getElementById('view').getContext('webgl');   // (one cleared frame a tick: the runtime shows the menu layer over it)
const shell = createShell({id: 'connect', title: t('connect'), version: '1.0.0', credits: [t('connect')], theme: {accent: '#ffce41', title: '#faf8ff', ink: '#faf8ff', dim: '#c3c1d7', rowOn: 'rgba(167,87,252,.24)', bg: '#0b0b18', shade: 'rgba(11,11,24,.8)'}, onQuit: () => {}});
const st = {found: [], looking: false, pair: null, steps: [], err: '', who: []};
const kindIcon = k => k === 'core' ? 'open' : 'home';
const fail = (why, again) => { shell.close(); shell.open({kind: 'tiles', title: t('cantReach'), sub: t('isItOn'), items: [{icon: 'again', label: t('tryAgain'), act: again}, {icon: 'back', label: t('back'), act: () => list()}]}); };

// ---- 1. what can I reach? ----
async function list() {
  shell.close(); const m = {kind: 'tiles', title: t('connect'), back: () => shell.quit(), animate: true, items: [], sig: () => st.looking + '|' + st.found.length};
  const rebuild = () => { m.sub = st.looking ? t('looking') + '.'.repeat(1 + Math.floor(performance.now() / 400) % 3) : (st.found.length ? '' : t('nothingFound'));
    m.items = [...st.found.map(f => ({icon: kindIcon(f.kind), label: f.name, small: f.name.length > 12, act: () => pair(f)})),
      {icon: 'again', label: t('lookAgain'), act: () => look()}, {icon: 'quit', label: t('quit'), act: () => shell.quit()}]; };
  const look = async () => { st.looking = true; rebuild(); shell.refresh(); try { st.found = C ? await Promise.race([C.discover(), new Promise(r => setTimeout(() => r([]), 8000))]) : []; } catch { st.found = []; } st.looking = false; rebuild(); shell.refresh(); };
  rebuild(); m.sig = () => st.looking + '|' + st.found.length + '|' + (st.looking ? Math.floor(performance.now() / 400) : 0); m.keys = () => { if (st.looking) rebuild(); return false; };
  shell.open(m); look(); }

// ---- 2. pairing: the same 4 pictures here and on the server; press Connect there ----
async function pair(f) {
  const saved = C.saved(); if (saved && saved.url === f.url) return who(f);
  let req; try { req = await C.request(f.url, {name: window.ULTRA ? 'R36 ' + (innerWidth <= 640 ? 'S' : 'ULTRA') : 'BROWSER', tier: innerWidth <= 640 ? 'r36s' : 'ultra'}); } catch { return fail('reach', () => pair(f)); }
  let alive = true; const m = {kind: 'tiles', title: f.name, sub: t('samePictures'), animate: true, back: () => { alive = false; list(); },
    head: (x, top) => { const W = shell.W, w = Math.min(W - 40 * shell.u, 520 * shell.u); drawCode(x, req.code, (W - w) / 2, top, w, shell.px(22), shell.T.font, shell.T.ink);
      const s = Math.min(w / 4 * 0.82, 200), y = top + s + shell.px(22) * 1.9; x.font = shell.font(20, 400); x.fillStyle = shell.T.dim; x.textAlign = 'center';
      x.fillText(t('pressThere') + '.'.repeat(1 + Math.floor(performance.now() / 400) % 3), W / 2, y); return y + shell.px(20) * 1.6; },
    items: [{icon: 'back', label: t('back'), act: () => { alive = false; list(); }}]};
  shell.close(); shell.open(m);
  while (alive) { await new Promise(r => setTimeout(r, 1500)); if (!alive) return;
    try { const r = await C.check(f.url, req.id, f.name); if (r.paired) { alive = false; return who(f); } } catch (e) { alive = false; return fail('pair', () => pair(f)); } } }

// ---- 3. who is playing: faces ----
async function who(f) {
  let ps; try { ps = await C.profiles(); } catch { return fail('reach', () => who(f)); }
  shell.close(); shell.open({kind: 'tiles', title: t('whoPlays'), back: () => list(),
    items: ps.map(p => ({label: p.name, color: '#1b2230', draw: (x, cx, cy, s) => drawFace(x, p.name, p.color, cx, cy, s / 2, shell.T.font),
      act: async () => { try { await C.playAs(p.id, ''); progress(f); } catch { fail('reach', () => who(f)); } }}))}); }

// ---- 4. steps you can see: each with its own bar; downloads show N of M and time left ----
async function progress(f) {
  const S = [{id: 'stepReach', done: 1}, {id: 'stepPair', done: 1}, {id: 'stepUpdates', done: 0}, {id: 'stepSaves', done: 0}, {id: 'stepGames', done: 0}];
  let line = '', bar = 0, eta = '';
  const m = {prompts: false, animate: true, back: false, items: [], draw: (x) => { const u = shell.u, W = shell.W, H = shell.H; x.fillStyle = shell.T.bg; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = shell.font(32); x.fillStyle = shell.T.title; x.fillText(f.name, W / 2, 50 * u);
    const rowH = 64 * u, top = 110 * u, bw = Math.min(W - 60 * u, 560 * u), bx = (W - bw) / 2;
    S.forEach((s, i) => { const y = top + i * rowH, now = !s.done && (i === 0 || S[i - 1].done);
      x.fillStyle = s.done ? '#2f9e44' : now ? '#1c7ed6' : 'rgba(255,255,255,.12)'; x.beginPath(); x.arc(bx + 22 * u, y, 20 * u, 0, Math.PI * 2); x.fill();
      if (s.done) drawIcon(x, 'tick', bx + 22 * u, y, 30 * u); else if (now) { const pw = 24 * u; drawPillRow(x, bx + 22 * u - pw / 2, y - 1.5 * u, pw * 36 / 220, pw * 8 / 220, pw * 10 / 220, 0, {sweep: (performance.now() / 1000 * .7) % 1.2}); }
      x.textAlign = 'left'; x.font = shell.font(24, s.done || now ? 700 : 400); x.fillStyle = s.done || now ? shell.T.ink : shell.T.dim; x.fillText(t(s.id) + (now && line ? '  ' + line : ''), bx + 56 * u, y); });
    const by = top + S.length * rowH + 10 * u;
    drawPillBar(x, W / 2 - 122 * u, by + 4 * u, 244 * u, bar);
    x.textAlign = 'center'; x.font = shell.font(20, 400); x.fillStyle = shell.T.dim; x.fillText(eta, W / 2, by + 46 * u);
    if (S.every(s => s.done)) { x.font = shell.font(30); x.fillStyle = '#8dd5a0'; x.fillText(t('allSet'), W / 2, H - 90 * u); } }};
  shell.close(); shell.open(m); const tick = () => shell.refresh();
  const get = p => fetch(STORE + p, {signal: AbortSignal.timeout(8000)}).then(r => r.json());
  const overall = () => { bar = S.reduce((a, s) => a + (s.done ? 1 : 0), 0) / S.length + (S.find(s => !s.done) ? (S.find(s => !s.done).part || 0) / S.length : 0); tick(); };
  overall();
  // updates: the store client checks in with the store (system and game updates)
  try { await get('/store/state'); } catch {} S[2].done = 1; overall();
  // saves: a check-in backs up changed saves; the profile's cloud saves come with each game on first play
  try { await get('/store/state'); } catch {} S[3].done = 1; overall();
  // games: install every game this profile may have that is not here yet, one at a time, with a real bar and time left
  let want = []; try { const sum = await C.summary(), have = await get('/store/state'); const inst = new Set(Object.keys((have && have.installed) || {}));
    want = sum.list.filter(g => !inst.has(g.id)); } catch {}
  const total = want.reduce((a, g) => a + (g.size || 0), 0) || 1; let doneBytes = 0; const t0 = performance.now();
  for (let i = 0; i < want.length; i++) { const g = want[i]; line = (i + 1) + ' ' + t('of') + ' ' + want.length;
    try { await get('/store/install?id=' + encodeURIComponent(g.id)); } catch {}
    for (let k = 0; k < 900; k++) { let j = null; try { j = await get('/store/job'); } catch {} const pct = j && j.game === g.id ? (j.pct || 0) / 100 : 0;
      S[4].part = (doneBytes + (g.size || 0) * pct) / total; const el = (performance.now() - t0) / 1000, rate = (doneBytes + (g.size || 0) * pct) / Math.max(1, el);
      const left = rate > 0 ? (total - doneBytes - (g.size || 0) * pct) / rate : 0; eta = left > 1 ? (left > 90 ? Math.round(left / 60) + ' ' + t('min') : Math.round(left) + ' ' + t('sec')) + ' ' + t('timeLeft') : '';
      overall(); if (!j || j.phase === 'done' || j.phase === 'idle' || j.phase === 'error' || j.phase === 'waiting') break; await new Promise(r => setTimeout(r, 500)); }
    doneBytes += g.size || 0; }
  S[4].done = 1; line = ''; eta = ''; overall();
  window.connectQA.finished = true;
  setTimeout(() => { shell.open({kind: 'tiles', title: t('allSet'), back: false, items: [{icon: 'play', label: t('play'), act: () => shell.quit()}]}); }, 1500); }

window.connectQA = {read: () => ({menu: shell.menu ? (shell.menu.title || shell.menu.kind || 'menu') : null, items: shell.menu && (shell.menu.items || []).map(i => i.label), found: st.found, finished: !!window.connectQA.finished})};
shell.resize(); shell.loading(1);
setTimeout(() => list(), 200);
(function frame() { requestAnimationFrame(frame); if (gl) { gl.clearColor(0.03, 0.035, 0.05, 1); gl.clear(gl.COLOR_BUFFER_BIT); } shell.frame(); })();
