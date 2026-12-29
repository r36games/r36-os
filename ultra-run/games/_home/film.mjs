// Checked-against: ultra_video.mjs (ultraMedia: movieCmd, takeButtons, bothHeld, filmNow, filmBar), home.mjs (mediaPick, filmPress), kit/shell/one-look.mjs (LOOK, FONT, sizeOf, round, icon), mpv overlay-add. 26 Dec 2026.
// THE FILM'S PLAYER, the same file on every console (.
//   UNLOCKED, as every film starts. Any button brings the controls up and does nothing else. They go 5 s after the last press; a paused film keeps them. The D-pad moves the light: Back, Back 10 s, Play or Pause, Forward 10 s, Lock, Sleep timer, what plays after it (Autoplay, Play one, Loop), Add to playlist (it leaves the film where it is, asks in the menu's own card, and the film goes on). Sleep and what plays after it: each press is the next choice. A presses
//     the lit one. Up goes to the time line, where Left and Right move through the film, faster when held; Down comes back. START is play and pause, controls up or not. B LEAVES, AT ONCE, ALWAYS: it is looked at before any state is.
//   LOCKED. Every button does one thing: it shows the padlock and "Hold SELECT + START to unlock" for 3 s. The two held together for 2 s, with no other button down, unlock; a third one starts the ring again. That is asked of the buttons themselves at every tick (MED.bothHeld), never counted from presses.
//     The lock is a part of this film and goes with it. It needs a padlock that can be seen: when the player does not take the picture there is no lock, and one that is on is taken off.
// A fault in here ends this file's part for the film (fail): home.mjs then has B to leave, and nothing is locked.
import {LOOK, FONT, sizeOf, round, icon} from '../../kit/shell/one-look.mjs';
import {MODE_ART, LIST_ART, clock} from './model.mjs';
export const STAYS = 5000, SAID = 2000, HINT = 3000, HOLD = 2000, ROW = ['back', 'less', 'play', 'more', 'lock', 'sleep', 'mode', 'add'];
const FIRST = 400, NEXT = 200, SHOW = 500, step = ms => ms < 1500 ? 10 : ms < 3500 ? 30 : 60;   // (moving along the time line: a press is 10 s; held, 10 s five times a second, then 30, then 60. SHOW: how often the picture follows)

/** the buttons and what they do, with no clock and no player of its own: t is in ms, act(command) goes to the player, place() -> {pos, dur}, or null while nothing is known yet, sees(): the player took the last picture of the controls.
 *  A button is 'left', 'right', 'up', 'down', 'a', 'b', 'start' or any other word */
export function controls({act, place, sees = () => true}) {
  let locked = false, line = false, i = 2, until = -1, hint = -1, said = false, since = null, paused = false, run = null;
  const shown = t => !locked && (paused || t < until || !!run), toggle = t => { paused = !paused; until = t + STAYS; act(['cycle', 'pause']); };
  const stop = () => { const r = run; run = null; if (r && r.moved) act(['seek', r.to, 'absolute+exact']); };
  const press = (what, t) => {
    if (what === 'back') act(['quit']);
    else if (what === 'less') act(['seek', -10, 'relative+exact']);
    else if (what === 'more') act(['seek', 10, 'relative+exact']);
    else if (what === 'play') toggle(t);
    else if (what === 'sleep' || what === 'mode' || what === 'add') act([what]);
    else if (what === 'lock' && sees()) { if (paused) toggle(t); locked = true; since = null; said = true; hint = t + SAID; until = -1; } };   /* (locking lets a paused film go on: once it is locked nobody could) */
  return {shown, locked: () => locked,
    /** no lock any more: its padlock cannot be seen */
    open(t) { if (!locked) return; locked = false; since = null; until = t + STAYS; },
    /** what the player says of itself */
    paused(yes, t) { if (paused && !yes) until = Math.max(until, t + STAYS); paused = yes; },
    down(b, t) {
      if (locked) { hint = t + HINT; said = false; return; }
      if (b === 'b') return act(['quit']);
      stop(); const there = shown(t), p = place(); until = t + STAYS; if (!there) { line = false; i = 2; }
      if (!p) return;   /* (the film is still starting: only B counts) */
      if (b === 'start') return toggle(t);
      if (!there) return;
      const d = b === 'left' ? -1 : b === 'right' ? 1 : 0;
      if (d && !line) i = Math.max(0, Math.min(ROW.length - 1, i + d));
      else if (d) { act(['seek', 10 * d, 'relative+exact']); run = {b, d, t, next: t + FIRST, show: 0, to: null, moved: false}; }
      else if (b === 'up') line = p.dur > 0;
      else if (b === 'down') line = false;
      else if (b === 'a') line ? toggle(t) : press(ROW[i], t); },
    up(b, t) { if (run && run.b === b) { until = t + STAYS; stop(); } },
    /** asked all the time. both: SELECT and START are down, this moment, and nothing else is */
    tick(t, both) {
      if (!locked || !both) since = null;
      else { if (since === null) since = t; hint = t + HINT; said = false; if (t - since >= HOLD) { locked = false; since = null; line = false; i = 2; until = t + STAYS; } }
      if (!run) return;
      const p = place(); until = t + STAYS; if (!p || !p.dur) return stop();
      while (t >= run.next) { run.next += NEXT; run.to = Math.max(0, Math.min(Math.max(0, p.dur - 3), (run.to ?? p.pos) + run.d * step(run.next - run.t))); run.moved = true; }
      if (run.moved && t >= run.show) { run.show = t + SHOW; act(['seek', run.to, 'absolute+keyframes']); } },
    /** what is on the screen now: null, the padlock or the controls */
    view: t => locked ? t < hint ? {lock: said ? 'said' : 'hint', ring: since === null ? 0 : Math.min(1, (t - since) / HOLD)} : null : shown(t) ? {line, i, paused, to: run && run.moved ? run.to : null} : null}; }

export {clock};
/** left in its middle: worth going on from there */
export const midway = (pos, dur) => pos > 30 && !(dur > 0 && (pos > dur * .95 || (dur > 1800 && dur - pos < 120)));

// ---------- what is drawn: laid over the film by the player itself, because the menu's screen is lent to it ----------
const C = LOOK.colour, ART = {back: 'M19.5 12H5M11 5.5 4.5 12l6.5 6.5', less: 'M12 5.5a7.5 7.5 0 1 1-7.5 7.5M12 5.5l3-3M12 5.5l3 3', more: 'M12 5.5a7.5 7.5 0 1 0 7.5 7.5M12 5.5l-3-3M12 5.5l-3 3', pause: 'M8.5 5.5v13M15.5 5.5v13', play: 'play', lock: 'lock', sleep: 'M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z'};   // (24 x 24 lines, in the hand of one-look's own; play and lock are its own)
const face = (x, px, weight = 700) => { x.font = `${weight} ${px}px ${FONT}`; };
const cut = (x, t, w) => { t = String(t ?? ''); if (x.measureText(t).width <= w) return t; let n = t.length; while (n > 0 && x.measureText(t.slice(0, n).trimEnd() + '\u2026').width > w) n--; return t.slice(0, n).trimEnd() + '\u2026'; };
/** side: -1 X is its left end, 0 its middle, 1 its right end. -> how wide it is */
const say = (x, t, X, Y, w, px, col, weight = 700, side = -1) => { face(x, px, weight); x.fillStyle = col; x.textBaseline = 'middle'; x.textAlign = 'left'; const s = cut(x, t, w), m = x.measureText(s).width; x.fillText(s, side < 0 ? X : side > 0 ? X - m : X - m / 2, Y + px * .05); return m; };
export const CONTROLS = 196;
/** o: {title, pos, dur, paused, line, i, mode: 'auto', 'one' or 'loop'}, W: {back, less, more, play, pause, lock, ...}: words, or functions that give them */
export function drawControls(x, S, o, W) {
  const M = 28, w = S.W, E = w - M, t = S.small, g = x.createLinearGradient(0, 0, 0, CONTROLS);
  g.addColorStop(0, 'rgba(20,10,44,0)'); g.addColorStop(.2, 'rgba(20,10,44,.78)'); g.addColorStop(1, 'rgba(20,10,44,.96)'); x.fillStyle = g; x.fillRect(0, 0, w, CONTROLS);
  say(x, o.title, M, 42, E - M, S.text, C.text);
  const a = say(x, clock(o.pos), M, 72, 130, t, C.text), b = o.dur ? say(x, '-' + clock(o.dur - o.pos), E, 72, 130, t, C.muted, 400, 1) : 0, L = M + a + 16, n = E - (b ? b + 16 : 0) - L, k = o.dur ? Math.max(0, Math.min(1, o.pos / o.dur)) : 0, h = o.line ? 10 : 6;
  round(x, L, 72 - h / 2, n, h, 3); x.fillStyle = C.edge; x.fill();
  if (k > 0) { round(x, L, 72 - h / 2, Math.max(h, n * k), h, 3); x.fillStyle = C.gold; x.fill(); }
  if (o.line) { x.beginPath(); x.arc(L + n * k, 72, 10, 0, 7); x.fillStyle = C.gold; x.fill(); x.lineWidth = 3; x.strokeStyle = C.text; x.stroke(); }
  const bw = 72, bh = 56, gap = 11, X0 = (w - ROW.length * bw - (ROW.length - 1) * gap) / 2, Y = 98, I = 32;
  ROW.forEach((id, j) => { const X = X0 + j * (bw + gap), on = !o.line && j === o.i, name = id === 'play' && !o.paused ? 'pause' : id, col = on ? C.gold : C.text;
    round(x, X + 1, Y + 1, bw - 2, bh - 2, LOOK.radius.button); x.fillStyle = on ? C.raised : 'rgba(43,28,76,.72)'; x.fill(); x.lineWidth = on ? LOOK.focus.edge * 1.5 : 1; x.strokeStyle = on ? C.gold : C.line; x.stroke();
    icon(x, id === 'mode' ? MODE_ART[o.mode] || MODE_ART.auto : id === 'add' ? LIST_ART.add : ART[name], X + (bw - I) / 2, Y + (bh - I) / 2, I, col, 2); if (id === 'less' || id === 'more') say(x, '10', X + bw / 2, Y + (bh - I) / 2 + I * 13 / 24, 40, 11.5, col, 700, 0);
    if (on) { const s = typeof W[name] === 'function' ? W[name]() : W[name]; face(x, t); const h = Math.min(150, x.measureText(String(s ?? '')).width / 2); say(x, s, Math.max(M + h, Math.min(E - h, X + bw / 2)), Y + bh + 20, 300, t, C.text, 700, 0); } }); }   /* (the words of the last button stay on the screen) */
/** the padlock, a ring round it that fills, and its words under it */
export const lockSize = S => ({w: Math.min(S.W - 40, 460), h: 148});
export function drawLock(x, S, o, W) {
  const {w, h} = lockSize(S), cx = w / 2, cy = 52, r = 36;
  round(x, 1, 1, w - 2, h - 2, LOOK.radius.tile); x.fillStyle = 'rgba(28,18,54,.9)'; x.fill(); x.lineWidth = 1; x.strokeStyle = C.edge; x.stroke();
  x.lineCap = 'round'; x.lineWidth = 5; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.strokeStyle = C.line; x.stroke();
  if (o.ring > 0) { x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, o.ring) * 2 * Math.PI); x.strokeStyle = C.gold; x.stroke(); }
  icon(x, ART.lock, cx - 18, cy - 19, 36, C.gold, 2); say(x, o.lock === 'said' ? W.locked : W.unlock, cx, h - 30, w - 28, S.small, C.text, 700, 0); }

/** the player of one film. MED: ultraMedia; words: {back, less, more, play, pause, lock, locked, unlock, sleep, mode, add}; does: {sleep, mode, add}: what these three do; how() -> {mode}: how it stands; mark(pos, dur): the place reached, every 20 s and at the end, so a console switched off in the middle still knows it; fail(e): this file cannot go on. -> {down(button), up(button), end()} */
export function start({MED, title = '', words, does = {}, how = () => ({}), log = () => {}, mark = null, fail = () => {}, now = () => performance.now(), every = 100, canvas = () => document.createElement('canvas')}) {
  let at = null, askedAt = -1e9, asking = false, turn = 0, over = false, last = '', drawing = false, taken = false, bad = 0, again = 0, markedAt = now();
  const pos = () => at ? Math.min(at.dur || 1e9, at.pos + (at.paused ? 0 : (now() - at.t) / 1000)) : 0;
  // (turn: an answer that was asked for before the last command was carried out tells the old state, and is not used)
  const act = c => { if (c[0] === 'sleep' || c[0] === 'mode' || c[0] === 'add') return void (does[c[0]] && does[c[0]]()); const n = ++turn; asking = true;
    if (at) { const p = pos(); if (c[0] === 'cycle') at.paused = !at.paused; at.pos = c[0] !== 'seek' ? p : Math.max(0, /^abs/.test(c[2] || '') ? c[1] : p + c[1]); at.t = now(); }
    Promise.resolve(MED.movieCmd(c)).catch(() => {}).then(() => { if (n === turn) { asking = false; askedAt = -1e9; } }); };
  const K = controls({act, place: () => at && {pos: pos(), dur: at.dur || 0}, sees: () => taken && !bad});
  const ask = async gap => { if (asking || now() - askedAt < gap) return; const k = turn; asking = true; askedAt = now(); let n = null; try { n = await MED.filmNow(); } catch {} if (over || k !== turn) return; asking = false; if (n) { at = {...n, t: now()}; K.paused(!!n.paused, now()); } };
  const picture = v => { const W = at.w || 640, H = at.h || 480, S = sizeOf(W, H, {handheld: true}), L = v.lock ? lockSize(S) : {w: S.W, h: CONTROLS}, w = Math.min(W, Math.ceil(L.w * S.u)), h = Math.min(H, Math.ceil(L.h * S.u)), c = canvas(); c.width = w; c.height = h; const x = c.getContext('2d'); x.scale(S.u, S.u);
    if (v.lock) drawLock(x, S, v, words); else drawControls(x, S, {...v, ...how(), title, pos: v.to ?? pos(), dur: at.dur || 0}, words);
    const rgba = x.getImageData(0, 0, w, h).data; c.width = c.height = 1; return {rgba, w, h, x: Math.round((W - w) / 2), y: v.lock ? Math.round(H - h - 28 * S.u) : H - h}; };
  const draw = async v => { drawing = true; let ok = false; try { ok = await MED.filmBar(v && picture(v)) === true; } catch (e) { if (!bad) log('film: the controls cannot be drawn: ' + e.message); } drawing = false;
    if (over) return; if (!v) { taken = false; return; } if (ok) { taken = true; bad = 0; return; }
    last = '?'; again = now() + 400; if (++bad === 3) { log('film: the controls cannot be seen, so nothing is locked'); K.open(now()); } };
  const look = () => { const t = now(); K.tick(t, !!MED.bothHeld()); const v = K.view(t); ask(!at || (v && !v.lock) ? 1000 : mark ? 10000 : 60000); if (mark && at && t - markedAt >= 20000) { markedAt = t; mark(pos(), at.dur || 0); }
    if (drawing || !at || t < again) return; if (v && v.lock) v.ring = Math.round(v.ring * 16) / 16;
    const s = !v ? '' : JSON.stringify([v, v.lock ? 0 : [Math.floor(v.to ?? pos()), how(), typeof words.sleep === 'function' ? words.sleep() : ''], at.w, at.h]); if (s === last) return;
    const kind = !v ? 'away' : v.lock ? v.lock : v.line ? 'time line' : ROW[v.i]; if (kind !== look.kind) log('film controls: ' + (look.kind = kind) + ', ' + clock(pos()) + (at.paused ? ' paused' : ' playing')); last = s; draw(v); };
  const safe = f => (...a) => { if (over) return; try { return f(...a); } catch (e) { end(); fail(e); } };
  const end = () => { if (over) return; over = true; clearInterval(T); if (mark && at) try { mark(pos(), at.dur || 0); } catch {} Promise.resolve().then(() => MED.filmBar(null)).catch(() => {}); };
  const T = setInterval(safe(look), every);
  return {down: safe(b => { K.down(b, now()); look(); }), up: safe(b => { K.up(b, now()); look(); }), locked: () => !over && K.locked(), end}; }
