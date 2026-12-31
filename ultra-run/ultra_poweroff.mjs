// Checked-against: ultra_system.mjs (powerScreen, the one road to off), ultra_settings.mjs (poke, sleepNow, the Battery and power page), ultra_menu_dark.mjs (holds), ultra_video.mjs (a film's own screen), ultra_music.mjs, no_sleep_mode.test.mjs. 26 Dec 2026.
// THE CONSOLE SWITCHES ITSELF OFF, two ways (Settings > System > Power). No console truly sleeps: "asleep" is a dark screen with the processor running, so these clocks run on and no wake alarm is needed.
//   SLEEP TIMER   for one time: so many minutes from now, whatever goes on, a film too; only an update being written and the games drive lent to a computer put it off, five minutes at a time. It is a file in /run, counted from power-on: every program sees the same one (the menu, a game), a clock that is set changes nothing, and after a restart it is gone.
//   AUTO OFF      so many minutes after the last press, screen dark or not. A film, music that plays, a download, a sync, an update, a computer that tests or the charger holds it, and the minutes begin again when they end. A device without a battery is always on its charger.
// THE WARNING, over everything, for the last 60 seconds. Not used: any button stays on. The timer: A 15 more minutes, B stay on. A press there does nothing else. In the dark the not-used case says nothing and goes off; the timer lights the screen for it.
import {performance, setInterval, clearInterval} from './ultra_realtime.mjs';
import {face} from './kit/controls/hand.mjs'; import os from 'node:os'; import path from 'node:path'; import {readFileSync, writeFileSync, renameSync, rmSync} from 'node:fs';
export const TIMER = [0, 15, 30, 45, 60, 90], UNUSED = [0, 15, 30, 60, 120], UNUSED_AT_FIRST = 30, WARN = 60000, MORE = 15, M = 60000;
export const timerFile = run => path.join(run, 'r36-sleep-timer.json');

/** the timer, shared through its file. up: ms since power-on */
export function sleepTimer(file, up = () => os.uptime() * 1000) {
  const get = () => { let j = null; try { j = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } const n = up(); return j && Number.isFinite(j.at) && Number.isFinite(j.min) && j.at - n < Math.max(...TIMER) * M + 5000 && j.at - n > -5 * M && j.set <= n + 5000 ? j : null; };   /* (one from another start, or nonsense: none) */
  const put = (min, at) => { const n = up(); try { if (!min) return rmSync(file, {force: true}); writeFileSync(file + '.new', JSON.stringify({min, at: Math.round(at), set: Math.round(n)})); renameSync(file + '.new', file); } catch {} };
  return {get, set: min => put(min, up() + min * M), more: (min = MORE) => put(min, up() + min * M), left: () => { const j = get(); return j ? Math.max(0, j.at - up()) : null; }, chosen: () => { const j = get(); return j ? j.min : 0; }}; }

/** what is to be done now. left: ms of the timer, or null; idle: ms since the last press; after: ms of "not used", 0 never; held: why it must stay on, or ''; dark: the screen is off -> {do: '' | 'warn' | 'off' | 'again', kind, left} */
export function decide({left = null, idle = 0, after = 0, held = '', dark = false}) {
  if (left !== null && left <= 0) return {do: 'off', kind: 'timer', left: 0};
  if (left !== null && left <= WARN) return {do: 'warn', kind: 'timer', left};   /* (both at once: the timer's, which can be put off) */
  if (!after) return {do: ''}; if (held) return {do: 'again', why: held}; const rest = after - idle;
  if (rest <= 0) return {do: 'off', kind: 'unused', left: 0}; return rest <= WARN && !dark ? {do: 'warn', kind: 'unused', left: rest} : {do: ''}; }

/** o: {file, after(): ms, idle(): ms, again(): the minutes begin again, held(): why or '' (may be a promise), mayNot(): the word for what even the sleep timer does not cut off (an update being written, the games drive lent to a computer) or '', dark(), light(), quiet(on), off(kind), parked(), draw(s, kind, film), hide(), film(): {draw, free} or null, log, now, up} */
export function powerOff(o) {
  const T = sleepTimer(o.file, o.up), now = o.now || (() => performance.now()); let warn = null, over = false, busy = false, said = -1, gone = -1e9, heldAt = -1e9;
  const end = why => { if (!warn) return; const w = warn; warn = null; said = -1; gone = now(); o.hide(); if (w.film) w.film.free(); o.quiet(false); o.log('power: the warning ends:', why); };
  const stay = why => { if (warn && warn.kind === 'timer') T.set(0); o.again(); end(why); };
  const begin = (kind, left) => { warn = {kind, at: now()}; o.log('power: warning', kind, Math.round(left / 1000) + ' s'); if (o.dark()) o.light(); o.quiet(true); };
  /** a button went down while the warning is up: 'a', 'b' or any other. The caller lets nobody else have it */
  function press(name) { if (!warn) return; if (warn.kind === 'unused') return stay('a button'); if (name !== 'a' && name !== 'b' || now() - warn.at < 1000) return;   /* (it comes by itself: a press that was meant for the film or the game a moment ago is not an answer) */
    const w = warn, go = () => { if (warn !== w) return; if (name === 'a') { T.more(); o.again(); end('15 more minutes'); } else stay('cancelled'); };
    go(); }
  const look = async () => { if (over || busy) return; if (o.parked()) { o.again(); return void (warn && end('something else is in front')); } busy = true;
    try { let left = T.left(); const after = o.after(), near = after && o.idle() >= after - WARN - 5000; let held = '';
      const no = left !== null && left <= WARN && o.mayNot ? o.mayNot() : ''; if (no) { T.more(5); left = T.left(); o.log('power: the sleep timer waits five minutes for: ' + no); }
      if (after && now() - heldAt >= (near ? 1000 : 30000)) { heldAt = now(); held = await o.held(); } if (over) return;   /* (looked at twice a minute, so the minutes begin where a film ends, and every second at the end) */
      const d = decide({left, after, held, idle: o.idle(), dark: o.dark() && !warn});
      if (d.do === 'again') { o.again(); if (warn) end('held: ' + d.why); }
      else if (d.do === 'warn') { if (!warn) begin(d.kind, d.left); if (warn && !warn.film && o.film) { const w = warn, f = await o.film(); if (warn === w) { w.film = f; if (f) said = -1; } else if (f) f.free(); }   /* (a film that came on meanwhile) */ if (warn) { const s = Math.max(1, Math.ceil(d.left / 1000)), other = warn.kind !== d.kind; warn.kind = d.kind; if (s !== said || other) { said = s; o.draw(s, d.kind, warn.film); } } }
      else if (d.do === 'off') { over = true; T.set(0); o.log('power: switches off,', d.kind); const w = warn; warn = null; o.off(d.kind); o.hide(); if (w && w.film) w.film.free(true); }
      else if (warn) end('no longer due'); } catch (e) { o.log('power:', String(e.message || e)); } finally { busy = false; } };
  const iv = o.every === 0 ? 0 : setInterval(look, o.every || 250); if (iv && iv.unref) iv.unref();
  return {timer: T, press, look, warning: () => warn && warn.kind, /** the first moment after it: the same press, coming a second time by the other way */ just: () => now() - gone < 350, stop: () => clearInterval(iv), /** it did not go off after all */ failed: () => { over = false; said = -1; o.again(); }}; }

/** the warning's picture on any 2D canvas: the words, and a ring round the power sign that runs out */
export function drawWarning(x, W, H, {left, kind, t, T, FONT}) { const q = Math.min(W, H) / 720, cx = W / 2, cy = H / 2 - 104 * q, r = 84 * q, timer = kind === 'timer'; x.globalAlpha = 1; x.fillStyle = '#0b0b18'; x.fillRect(0, 0, W, H); x.textAlign = 'center'; x.textBaseline = 'middle';
  const line = (s, y, px, col, k) => { do x.font = k + ' ' + Math.round(px * q) + 'px ' + FONT; while (x.measureText(s).width > W - 48 * q && --px > 14); x.fillStyle = col; x.fillText(s, cx, y); };
  x.lineWidth = 12 * q; x.strokeStyle = 'rgba(183,163,255,.16)'; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
  const g = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r); T.sunset.forEach((c, i) => g.addColorStop(i / Math.max(1, T.sunset.length - 1), c)); x.strokeStyle = g; x.lineCap = 'round'; x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(.004, Math.min(.9999, left / 60))); x.stroke();
  x.strokeStyle = T.text; x.lineWidth = 8 * q; x.beginPath(); x.arc(cx, cy + 3 * q, 30 * q, -Math.PI * .3, Math.PI * 1.3); x.stroke(); x.beginPath(); x.moveTo(cx, cy - 38 * q); x.lineTo(cx, cy - 4 * q); x.stroke(); x.lineCap = 'butt';
  if (timer) line(t('pw.timer'), cy + 142 * q, 27, T.lav, 600); line(t(left === 1 ? 'pw.off.in1' : 'pw.off.in', {n: left}), cy + (timer ? 188 : 164) * q, 38, T.text, 700);
  if (!timer) return line(t('pw.off.any'), cy + 222 * q, 27, T.muted, 400);
  [[face('bottom'), t('pw.off.more')], [face('right'), t('pw.off.cancel')]].forEach(([k, s], i, l) => { const y = cy + (258 + i * 52) * q, cr = 18 * q; x.font = '600 ' + Math.round(27 * q) + 'px ' + FONT; const x0 = cx - (Math.max(...l.map(b => x.measureText(b[1]).width)) + 52 * q) / 2; x.lineWidth = 3 * q; x.strokeStyle = T.lav; x.beginPath(); x.arc(x0 + cr, y, cr, 0, 7); x.stroke(); x.fillStyle = T.text; x.textAlign = 'left'; x.fillText(s, x0 + 52 * q, y + 1); x.textAlign = 'center'; x.font = '700 ' + Math.round(21 * q) + 'px ' + FONT; x.fillText(k, x0 + cr, y + 1); }); }
