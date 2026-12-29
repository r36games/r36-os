// Checked-against: one-look.mjs (pages, rows and forms, nothing that lies over a running game) and BLACKLINE's own replay (one line of words, any press ended it). 25 Dec 2026.
// WATCHING A REPLAY, the same in every game: play and pause, five seconds back and forward, slow motion, the cameras, the end. A strip along the bottom that goes after three seconds, so the picture holds nothing but the game.
// Buttons: A plays and pauses, LEFT and RIGHT are five seconds, DOWN is slow motion, X (SELECT too) the next camera, B or START ends. A finger or the mouse presses the pictures; a touch on the bare picture brings the strip back.
//   const S = createReplayScreen(sh, {seconds: () => tape.seconds, end: why => {...}, camera: () => next(), cameraName: () => 'Drone', jump: s => {...}});
//   S.open(); every frame: const dt2 = S.step(dt) -> how far the replay goes on in this frame (0 when it stands), S.at is where it is, in seconds. S.end() by hand.
import {face} from './hand.mjs';
import {FONT, LOOK, ICONS, icon, round, sizeOf} from './one-look.mjs';
import {t} from './strings.mjs';
Object.assign(ICONS, {star: 'M12 3.5l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1-5.4-3-5.4 3 1.1-6.1L3.2 9.9l6.1-.8z', replay: 'M4 12a8 8 0 1 0 2.5-5.8M4 3.5v4.5h4.5M10 9v6l5-3z', pause: 'M8.5 5.5v13M15.5 5.5v13', back5: 'M11 6l-6 6 6 6M19 6l-6 6 6 6', on5: 'M5 6l6 6-6 6M13 6l6 6-6 6', camera: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM8.8 13a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0', close: 'M6 6l12 12M18 6L6 18'});
const RATES = [1, .5, .25], WORD = {1: '1x', .5: '1/2', .25: '1/4'}, STAY = 3, JUMP = 5, C = LOOK.colour;
export const clockOf = s => { s = Math.max(0, Math.floor(s + 1e-6)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export function createReplayScreen(sh, o) {
  const S = {at: 0, playing: true, rate: 1, shown: true, on: false, film: false}; let left = STAY, cells = [];
  const wake = () => { S.shown = true; left = STAY; }, len = () => Math.max(.1, o.seconds()), hop = d => { S.at = Math.max(0, Math.min(len() - .05, S.at + d)); o.jump?.(S.at); wake(); };
  const DO = {back: () => hop(-JUMP), play: () => { S.playing = !S.playing; wake(); }, on: () => hop(JUMP), slow: () => { S.rate = RATES[(RATES.indexOf(S.rate) + 1) % RATES.length]; S.playing = true; wake(); }, camera: () => { o.camera?.(); wake(); }, end: () => S.end('pressed')};
  // a film being made plays through at its own speed: there is only the way out
  const parts = () => S.film ? [['end', 'close', t('rpCancel'), {k: 'B'}]] : [['back', 'back5', t('rpBack'), {k: '←'}], ['play', S.playing ? 'pause' : 'play', t(S.playing ? 'rpPause' : 'rpPlay'), {k: 'A'}], ['on', 'on5', t('rpOn'), {k: '→'}], ['slow', '', t('rpSlow'), {k: '↓', big: WORD[S.rate]}], ...(o.camera ? [['camera', 'camera', o.cameraName ? o.cameraName() : '', {k: 'X'}]] : []), ['end', 'close', t('rpEnd'), {k: 'B'}]];
  function draw(x) { cells = []; if (!S.shown) return; const W = sh.W, H = sh.H, L = sizeOf(W, H, {handheld: !!globalThis.window?.ULTRA}), u = L.u || 1, touch = sh.input.family === 'touch', list = parts(), wide = Math.min(W - 24 * u, 720 * u), cw = wide / list.length, h = (touch ? 100 : 104) * u, X = (W - wide) / 2, Y = H - h - (touch ? 10 : 14) * u;
    round(x, X, Y, wide, h, LOOK.radius.tile * u); x.fillStyle = 'rgba(28,18,54,.9)'; x.fill(); const say = (s, cx, cy, px, col, w) => { x.font = `700 ${px}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = col; while (px > 9 * u && x.measureText(s).width > w) { px -= u; x.font = `700 ${px}px ${FONT}`; } x.fillText(s, cx, cy); };
    const bx = X + 66 * u, bw = wide - 132 * u, by = Y + 17 * u, f = Math.min(1, S.at / len()); say(clockOf(S.at), X + 34 * u, by, 15 * u, C.text, 60 * u); say(clockOf(len()), X + wide - 34 * u, by, 15 * u, C.muted, 60 * u); round(x, bx, by - 2.5 * u, bw, 5 * u, 2.5 * u); x.fillStyle = C.edge; x.fill(); round(x, bx, by - 2.5 * u, Math.max(5 * u, bw * f), 5 * u, 2.5 * u); x.fillStyle = C.gold; x.fill(); x.beginPath(); x.arc(bx + bw * f, by, 6 * u, 0, 7); x.fill();
    if (S.film) say(t('rpFilm'), X + cw * .32, Y + 32 * u + 24 * u, 19 * u, C.text, cw * .56);
    const top = Y + 32 * u; list.forEach(([id, pic, word, q], i) => { const cx = X + cw * (S.film ? .82 : i + .5), main = id === 'play'; cells.push([X + cw * i, top - 4 * u, cw, h - 28 * u, id]); if (q.big) say(q.big, cx, top + 16 * u, 21 * u, S.rate < 1 ? C.gold : C.text, cw); else icon(x, pic, cx - 14 * u, top + 2 * u, 28 * u, main ? C.gold : C.text, 2.2); say(word, cx, top + 41 * u, 14 * u, C.text, cw - 8 * u); if (!touch) say(sh.input.family === 'keyboard' ? {A: 'Enter', X: 'C', B: 'Esc'}[q.k] || q.k : face(q.k), cx, top + 58 * u, 12.5 * u, C.muted, cw - 6 * u); });
    x.textAlign = 'left'; }
  const keys = () => { const I = sh.input; for (const [b, id] of [['LEFT', 'back'], ['RIGHT', 'on'], ['DOWN', 'slow'], ['X', 'camera'], ['SELECT', 'camera'], ['UP', '']]) if (I.took(b)) id && !S.film ? DO[id]() : wake(); if (!globalThis.window?.ULTRA && I.took(' ') && !S.film) DO.play();   /* (a browser: the space bar plays and pauses, as in every player) */ const b = I.took('B'), s = I.took('START'); if (I.took('A') && !S.film) DO.play(); if (b || s) { I.clear(); DO.end(); } return true; };
  // a finger or the mouse: the shell's own touch rule knows no mouse and no bare picture
  const touchAt = e => { if (!S.on) return; const L = sh.ownLayer?.() || null, b = L && !L.hidden ? L.getBoundingClientRect() : {left: 0, top: 0, width: innerWidth, height: innerHeight}, W = sh.W, H = sh.H, side = document.documentElement.classList.contains('turned'), px = (side ? (e.clientY - b.top) / b.height : (e.clientX - b.left) / b.width) * W, py = (side ? (b.right - e.clientX) / b.width : (e.clientY - b.top) / b.height) * H; e.stopImmediatePropagation(); if (e.type !== 'pointerup') return;
    if (e.pointerType !== 'mouse') sh.input.family = 'touch'; const c = S.shown && cells.find(r => px >= r[0] && px < r[0] + r[2] && py >= r[1] && py < r[1] + r[3]); if (c) DO[c[4]](); else if (S.shown && S.playing && !S.film) { S.shown = false; } else wake(); };
  Object.assign(S, {
    open(film = false) { Object.assign(S, {at: 0, playing: true, rate: 1, on: true, film: !!film}); wake(); sh.open({replay: true, prompts: false, ownTouch: true, back: false, items: [], animate: false, bare: () => !S.shown, sig: () => [S.film, S.shown, S.playing, S.rate, Math.floor(S.at), o.cameraName ? o.cameraName() : '', sh.W, sh.H].join(), draw, keys}); if (globalThis.window && !window.ULTRA) for (const k of ['pointerdown', 'pointerup']) window.addEventListener(k, touchAt, true); },
    /** the time that passes for the replay in this frame */
    step(dt) { if (!S.on) return 0; if (S.playing && S.shown && !S.film && (left -= dt) <= 0) S.shown = false; if (!S.playing) return 0; const d = dt * S.rate; S.at += d; if (S.at >= len() - .04) { S.at = len(); S.end('over'); return 0; } return d; },
    end(why = '') { if (!S.on) return; S.on = false; if (globalThis.window && !window.ULTRA) for (const k of ['pointerdown', 'pointerup']) window.removeEventListener(k, touchAt, true); sh.input.clear(); o.end(why); }});
  return S;
}

// THE PLACE "REPLAYS", between a game's own places and Settings: the last run first, then the saved ones, newest first. A row opens Watch, Save or Star, Delete.
// o: {shelf: createReplays(...), play: slot => promise, line: e => ({label, sub, right})}
export function replaysPlace(sh, o) {
  let list = null, asked = 0; const load = () => { const n = ++asked; return o.shelf.list().then(l => { if (n !== asked) return; list = l; show(); }); };
  const one = e => { const w = o.line(e), again = p => p.then(ok => { if (ok) { sh.back(); load(); } return ok; });
    sh.open({title: e.last ? t('lastRun') : w.label, sub: [e.last ? w.label : '', w.sub, w.right].filter(Boolean).join('  '), items: [{icon: 'play', label: t('watch'), act: () => { if (one.busy) return; one.busy = true; Promise.resolve(o.play(e.slot)).then(ok => { if (!ok) sh.toast(t('replayGone')); }).finally(() => { one.busy = false; }); }},
      e.last ? {label: t('saveReplay'), act: () => again(o.shelf.keep(e.slot)).then(ok => sh.toast(t(ok ? 'replaySaved' : 'replayNoRoom')))} : {label: t(e.star ? 'unstar' : 'star'), act: () => again(o.shelf.star(e.slot, !e.star))},
      ...(o.film && o.film.can ? [{label: t(globalThis.window?.ULTRA ? 'saveMovie' : 'saveVideo'), act: () => { if (one.busy) return; one.busy = true; Promise.resolve(o.play(e.slot, {film: true, name: (o.title ? o.title + ' ' : '') + w.label})).then(ok => { if (!ok) sh.toast(t('replayGone')); }).finally(() => { one.busy = false; }); }}] : []),
      ...(e.last ? [] : [{label: t('delete'), act: () => again(o.shelf.remove(e.slot))}]), {icon: 'back', label: t('back'), act: () => sh.back()}]}); };
  const rows = () => (list || []).map(e => { const w = o.line(e); return {label: e.last ? t('lastRun') : w.label, sub: e.last ? [w.label, w.sub].filter(Boolean).join('  ') : w.sub, right: w.right, mark: e.star ? 'star' : undefined, act: () => one(e)}; }), told = () => list && !list.length ? [t('noReplays')] : [];
  const show = () => { const m = sh.menu; if (!m || !m.shelf) return; m.items = rows(); m.body = told(); m.sel = Math.max(0, Math.min(m.sel || 0, m.items.length - 1)); sh.refresh(); };
  return {id: 'replays', icon: 'replay', label: () => t('replays'), menu: () => { load(); return {title: t('replays'), shelf: true, items: rows(), body: told()}; }};
}
/** a film is ready: a computer keeps it at once; a phone asks for the press its share sheet wants */
export function filmReady(sh, film, file) { if (!file) { sh.toast(t('videoNot')); return; } const touch = globalThis.window?.matchMedia?.('(pointer: coarse)').matches, done = () => film.give(file).then(() => sh.toast(t('videoSaved'), 4000)); if (!touch) { done(); return; }
  sh.open({title: t('videoReady'), items: [{icon: 'play', main: true, label: t('saveVideo'), act: () => done().then(() => sh.back())}, {icon: 'back', label: t('back'), act: () => sh.back()}]}); }
