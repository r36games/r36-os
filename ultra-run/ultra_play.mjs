// Checked-against: ultra-run.mjs (finish(): the "done" report fields faults/faultList/droveSeconds/fps/frameMs/reports, asked =
// back-to-menu, host.onDone, host.playStarted, host.shown, host.wantsFrames, host.paused, keyFilters, host.pad.recent, layers
// marked data-ultra-layer/data-ultra-top), ultra_newgames.mjs (a card over the home menu, window.ultraNewGames.redraw),
// ultra_settings.mjs (each button its own key on a screen), ultra_store_client.mjs (deviceLayout, tick sends the queue),
// tools/store/ultra_store_server.mjs (POST /api/play), factory/qa/uf_telemetry.py (reads what arrives). 12 Dec 2026.
// PLAY REPORTS AND RATINGS, every device. Silent and on by default; Settings > Privacy turns either off (state/privacy.json).
//   Play report: one small JSON per session, queued in state/_play/queue/ and sent by the store client when the device is
//   online (the Ultra over Wi-Fi; the R36S over its USB cable, a computer passing it on to the relay). It holds the device id,
//   game, version, platform, the day, seconds played, how it ended (menu / error), early quit (under 60 s of play), how many
//   errors (never their text), freezes (no new picture for over 1 s while playing) and frame-rate figures. No names, saves,
//   text, clock times or addresses.
//   KIDS (25 Dec 2026): while Kids is on nothing about play is written down to send and nothing is sent, no report, no thumbs, no crash, and no
//   switch opens that (settings/profiles.mjs mayTell). A child is never asked about crash reports.
//   Rating: industry practice. Asked at most once per game, after the 2nd (or a later) session of 3+ minutes that ended with
//   a normal quit to the menu; never mid-play: the card shows on the home menu. One small card: thumbs up, thumbs down,
//   "Don't ask again" (ratings off for the whole device). B (or no press for 20 s) skips: no answer, not asked again for that
//   game for 7 days.
// CRASH REPORTS (15 Dec, opt-in): the first time a game ends in an error, the home menu asks once, "Send crash reports to help fix
//   games?" (Yes / No; B or no press for 20 s is No). Yes sends that crash and every later one: the game, its version, the OS
//   version, the error and the last lines of the runtime log (network addresses taken out), queued like play reports, sent by the
//   store client (POST /api/play, kind "crash") into the factory's fix queue (factory/qa/uf_telemetry.py files a ticket per new
//   crash). Settings > Privacy > Send crash reports changes the answer.
import {ownLayer} from './ultra_over.mjs';
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {swap as swapFile} from './ultra_saves.mjs';
import {readFileSync, writeFileSync, renameSync, readdirSync, existsSync, mkdirSync, unlinkSync, openSync, fstatSync, readSync, closeSync} from 'node:fs';
import path from 'node:path';
import {osVersion} from './ultra_update.mjs';
import {t} from './lang/index.mjs';
import {mayTell, kidsAt, isKid} from './settings/profiles.mjs';

const LONG_S = 180, EARLY_S = 60, FREEZE_MS = 1000, SNOOZE_MS = 7 * 864e5, QUEUE_MAX = 300, ASK_AFTER = 2;
const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { try { mkdirSync(path.dirname(f), {recursive: true}); swapFile(f, JSON.stringify(v)); return true; } catch { return false; } };
const NOT_GAMES = new Set(['_home', 'store', 'ultra-settings', 'together', 'art']);

export const stateRoot = host => process.env.ULTRA_STATE_ROOT || path.join(host.HERE, 'state');
export function privacy(root) { return Object.assign({reports: true, ratings: true, crashes: null}, rj(path.join(root, 'privacy.json'), {}) || {}); }   // (crashes: null until asked)
let outside = null; export const askOutside = f => { outside = f; };   // (a fenced game's Settings: the store service keeps the choice, ultra_game_door.mjs)
export function setPrivacy(root, k, v) { if (outside) outside('privacy', k, !!v); const p = privacy(root); p[k] = !!v; return wj(path.join(root, 'privacy.json'), p); }
// DEVELOPER MODE (OS 0.3.8, Settings > About): off unless switched on here. On, a trusted paired computer may run, watch and drive
// games over the link (the OS's devkit-link.mjs reads state/developer.json {"on": true}); off, the console exposes none of it.
// THE SHAPE OF WHAT WAITS (25 Dec 2026): 2. Anything without it was written before a child's play was told apart, and nothing in it says who played: thrown away unsent
export const ITEM = 2;
/** may this waiting item go -> what is sent, or null (thrown away). who: 'all' is a grown-up's play; anything else was a child's under the rules before 0.3.14, and goes nowhere */
export function toSend(root, x, p = privacy(root)) { if (!x || x.v !== ITEM || !x.who) return null; if (x.who !== 'all') return null;
  if (!(x.kind === 'rating' ? true : x.kind === 'crash' ? p.crashes === true : x.kind === 'session' && p.reports)) return null; const {who, ...out} = x; return x.kind === 'crash' ? out : counted(out); }
/** what a play report or a thumb carries to the site: exactly what the site reads (its api/play.js), nothing about which console or when. count: written with the report, for a grown-up or a child a grown-up turned it on for; the site counts nothing without it */
const counted = ({kind, count, game, vote, played, ended, faults, freezes, fps}) => kind === 'rating' ? {kind, count, game, vote} : {kind, count, game, played, ended, faults, freezes: {n: freezes && freezes.n || 0}, fps: {avg: fps && fps.avg != null ? fps.avg : null}};
const dayOf = ms => { const d = new Date(ms), n = v => String(v).padStart(2, '0'); return d.getFullYear() + '-' + n(d.getMonth() + 1) + '-' + n(d.getDate()); };
export const devMode = root => rj(path.join(root, 'developer.json'), {})?.on === true;
export function setDevMode(root, v) { return wj(path.join(root, 'developer.json'), {on: !!v, at: new Date().toISOString()}); }
// (Settings > Privacy: turning ratings back on also undoes a "Don't ask again")
export function setRatings(root, v) { setPrivacy(root, 'ratings', v); if (v) { const f = path.join(root, '_play', 'rating.json'), r = rj(f, null); if (r && r.off) { delete r.off; wj(f, r); } } }

// queue one item (a session or a rating); the oldest go when the queue is over QUEUE_MAX (a device that is never online)
export function enqueue(root, item) {
  const q = path.join(root, '_play', 'queue'); mkdirSync(q, {recursive: true});
  const n = new Date().toISOString().replace(/[-:.]/g, '') + '-' + item.kind + '-' + String(item.game || '').replace(/[^\w.-]/g, '') + '.json';
  wj(path.join(q, n), item);
  try { const all = readdirSync(q).filter(f => f.endsWith('.json')).sort(); for (const f of all.slice(0, Math.max(0, all.length - QUEUE_MAX))) unlinkSync(path.join(q, f)); } catch {}
  return n; }
export function queued(root) { const q = path.join(root, '_play', 'queue'); try { return readdirSync(q).filter(f => f.endsWith('.json')).sort().map(f => path.join(q, f)); } catch { return []; } }

// the rating rule, as data (state/_play/rating.json): {off, games: {g: {long, answered, skipUntil}}, pending}
export function noteSession(root, game, name, playedS, normal, now = Date.now()) {
  const f = path.join(root, '_play', 'rating.json'), r = Object.assign({games: {}, pending: null}, rj(f, {}) || {});
  if (!privacy(root).ratings || r.off || NOT_GAMES.has(game)) return null;
  const g = r.games[game] || (r.games[game] = {long: 0});
  if (playedS >= LONG_S && normal) g.long++;
  if (normal && playedS >= LONG_S && g.long >= ASK_AFTER && !g.answered && now >= (g.skipUntil || 0)) r.pending = {game, name: name || game, at: now};
  wj(f, r); return r.pending && r.pending.game === game ? r.pending : null; }
export function answer(root, game, vote, now = Date.now()) {
  const f = path.join(root, '_play', 'rating.json'), r = Object.assign({games: {}, pending: null}, rj(f, {}) || {}), g = r.games[game] || (r.games[game] = {long: 0});
  r.pending = null;
  if (vote === 'up' || vote === 'down') g.answered = now;
  else if (vote === 'never') { r.off = now; setPrivacy(root, 'ratings', false); }
  else g.skipUntil = now + SNOOZE_MS;   // (skip: no answer; not asked for this game for 7 days)
  wj(f, r); return r; }
export const pendingRating = (root, now = Date.now()) => { const r = rj(path.join(root, '_play', 'rating.json'), {}) || {}; const p = r.pending;
  return p && !r.off && privacy(root).ratings && mayTell(root) && now - p.at < 30 * 60e3 ? p : null; };

// ---------- crash reports: the item, the one question, the answer ----------
const LOG_TAIL = 6000;
/** the last n bytes of a file, and only those are read (26 Dec 2026: the Store read the console's whole log once for every game at each look; with a long log that took the memory of a 1 GB console, and the kernel ended the Store) */
export function fileEnd(f, n) { const h = openSync(f, 'r'); try { const size = fstatSync(h).size, b = Buffer.alloc(Math.min(n, size)); let at = 0; while (at < b.length) { const k = readSync(h, b, at, b.length - at, size - b.length + at); if (!k) break; at += k; } return b.toString('utf8', 0, at); } finally { closeSync(h); } }
export function logTail(host, n = LOG_TAIL) { const fs = [process.env.ULTRA_LOG, path.join(host.HERE || '.', 'log.txt'), '/root/ultra-run.log'].filter(Boolean);
  for (const f of fs) { try { const t = fileEnd(f, n); if (t) return hideSecrets(t); } catch {} } return ''; }
export const hideSecrets = t => String(t).replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/\b([0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, '<mac>').replace(/\b(psk|sae_password|password|passphrase)\s*[=:]\s*("[^"\n]*"|\S+)/gi, '$1=<hidden>');   /* (16 Dec: a Wi-Fi key never leaves in a crash report, whatever wrote it to the log) */
export function crashItem(host, dev, game, version, out) { return {kind: 'crash', v: ITEM, device: dev.device, platform: dev.platform, os: osVersion(), game, version, at: Math.round(Date.now() / 1000),
  error: String((out.faultList || [])[0] || out.error || 'ended with an error').slice(0, 1500), log: logTail(host)}; }
export const pendingCrashAsk = root => privacy(root).crashes == null && !isKid(root) ? rj(path.join(root, '_play', 'crash-ask.json'), null) : null;
export function answerCrash(root, yes) { if (yes && isKid(root)) return false;   /* (a child cannot turn it on for the console) */
  const f = path.join(root, '_play', 'crash-ask.json'), a = rj(f, null); setPrivacy(root, 'crashes', yes);
  if (yes && a && a.item) enqueue(root, a.item); try { unlinkSync(f); } catch {} return yes; }

export function deviceInfo() { return import('./ultra_store_client.mjs').then(m => { const L = m.deviceLayout(); return {device: L.device, platform: (rj(L.installedRelease, {}) || {}).version || '', store: L.store}; }).catch(() => ({device: 'unknown', platform: '', store: null})); }

// ---------- inside every game: watch the session, write the report at the end ----------
// PLAY HISTORY (18 Dec): state/_plays.json {game: {last (ms), secs}}: last played and play time on the desktop app's device page
export function notePlay(root, game, last, secs) { const f = path.join(root, '_plays.json'), all = rj(f, {}) || {}, g = all[game] || (all[game] = {last: 0, secs: 0});
  if (last) g.last = last; g.secs = Math.round((+g.secs || 0) + (+secs || 0)); try { mkdirSync(root, {recursive: true}); } catch {} return wj(f, all); }
// later (ultra_later.mjs): the write goes to the file threads. It was a write, two waits for the card and a rename on the game's own thread, every 5 s of every game (23 Dec 2026)
export function notePlaying(root, game, fps = 0, later = null) { const f = path.join(root, '_playing.json'); if (!game) { if (later) later.drop(f); else try { unlinkSync(f); } catch {} return null; }
  const v = {game, fps: Math.max(0, Math.min(240, Math.round(+fps || 0))), at: Date.now()}; if (later) { later.put(f, JSON.stringify(v), {flush: true}); return true; } return wj(f, v); }
export async function mountPlay(host) {
  const root = stateRoot(host), GAME = host.game, cfg = host.cfg || {};
  const dev = await deviceInfo();
  const version = cfg.version || (dev.store && (rj(path.join(dev.store, 'installed.json'), {}) || {})[GAME]?.version) || dev.platform || '';
  const start = Date.now(), D = host.door; if (D) D.tell('play.start'); else notePlay(root, GAME, start, 0);   /* (fenced: the notes are the store service's to keep, this program only sees a copy of the folder) */
  let fr = {n: 0, longestMs: 0, at: []}, lastShown = -1, lastChange = performance.now(), lastTick = performance.now(), inStall = false;
  // a freeze: while playing (not paused, the game asking for frames) no game frame run for over FREEZE_MS, or the program's own
  // timers held up that long (the main thread blocked). Counted once per stall, the longest kept.
  setInterval(() => { const t = performance.now(), gap = t - lastTick; lastTick = t; const n = host.rafRuns();
    const playing = host.playStarted() > 0 && !(host.paused && host.paused()) && host.wantsFrames();
    if (!playing) { lastChange = t; lastShown = n; inStall = false; return; }
    const stall = Math.max(gap, t - lastChange);
    if (stall > FREEZE_MS) { if (!inStall) { fr.n++; if (fr.at.length < 10) fr.at.push(+((t - host.playStarted()) / 1000).toFixed(1)); } inStall = true; fr.longestMs = Math.max(fr.longestMs, Math.round(stall)); }
    else inStall = false;
    if (n !== lastShown) { lastShown = n; lastChange = t; } }, 100).unref();
  // RUNNING NOW (18 Dec, the site's device event, PR #184): state/_playing.json {game, fps, at} every 5 s while this game runs (fps from
  // frames actually run), gone when it ends; the store client's status post carries it ("Running on your R36 Ultra", 41 fps)
  { let lastN = host.rafRuns ? host.rafRuns() : 0, lastT = performance.now();
    const t = setInterval(() => { const n = host.rafRuns ? host.rafRuns() : 0, now = performance.now(), fps = Math.round((n - lastN) * 1000 / Math.max(1, now - lastT)); lastN = n; lastT = now;
      if (D) D.tell('play.now', fps); else notePlaying(root, GAME, fps, host.later); }, 5000); t.unref(); host.onDone.push(() => { clearInterval(t); if (!D) notePlaying(root, null, 0, host.later); }); }
  host.onDone.push((out, how) => { const live = (out.reports || []).filter(r => r.playing).map(r => r.fps).filter(x => x > 0), F = out.frameMs || {};
    const sum = {version, start, end: Date.now(), played: out.droveSeconds || 0, how, faultList: (out.faultList || []).slice(0, 5).map(s => String(s).slice(0, 1500)), error: String(out.error || '').slice(0, 1500), faults: out.faults || 0, freezes: fr, fps: {avg: out.fps || 0, min5s: live.length ? Math.min(...live) : 0, p50ms: F.p50, p99ms: F.p99, maxms: F.max}};
    if (D) return void D.tell('play.end', {...sum, log: how === 'error' ? logTail(host) : ''}); endPlay(root, GAME, cfg.name, dev, sum, {log: host.log, tail: () => logTail(host)}); });
  return {freezes: () => fr}; }

/** what is written down when a game ends: the time played, the report, the rating question, the crash question */
export function endPlay(root, game, name, dev, s, {log = () => {}, tail = () => ''} = {}) { const secs = Math.max(0, Math.round((s.end - s.start) / 1000)); try { notePlay(root, game, null, secs); } catch {}
  const p = privacy(root), played = s.played, normal = s.how === 'menu', tell = kidsAt(root, s.start, s.end) ? '' : mayTell(root); if (!tell) return;   /* (Kids is on, or was at any time of this play: the time played above stays on the console; nothing else is written down) */
  if (p.reports) enqueue(root, {kind: 'session', v: ITEM, count: true, who: tell, device: dev.device, platform: dev.platform, game, version: s.version, day: dayOf(s.end), seconds: secs, played: Math.round(played), ended: s.how, earlyQuit: normal && played > 0 && played < EARLY_S, faults: s.faults, freezes: s.freezes, fps: s.fps});
  try { if (noteSession(root, game, name, played, normal && !s.faults)) log('rating will be asked on the menu for', game); } catch {}
  if (s.how === 'error' && !NOT_GAMES.has(game)) { const item = {...crashItem({HERE: root}, dev, game, s.version, {faultList: s.faultList, error: s.error}), who: tell, log: tail()};   // (crash reports: sent if yes, asked once if never asked)
    if (p.crashes === true) enqueue(root, item); else if (p.crashes == null && tell === 'all') { wj(path.join(root, '_play', 'crash-ask.json'), {game, name: name || game, at: Date.now(), item}); log('crash reports will be asked on the menu'); } } }

// ---------- a game that hung, or ended by itself (26 Dec 2026) ----------
/** the note a game that hung left in its save folder (ultra_hung.mjs) becomes the report the game itself could not write: the same report, the same question and the same switch as a crash. The note is taken once. Returns {loading} or null */
export async function takeHung(root, folder, game, name) { const f = path.join(folder, '.hung.json'); let raw; try { raw = readFileSync(f, 'utf8'); } catch { return null; } try { unlinkSync(f); } catch {}
  let n; try { n = JSON.parse(raw); } catch { return null; } if (!n || n.game !== game) return null; notePlaying(root, null);   /* (a game wrote it: every part is cut to size here) */
  const t = (v, most) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, most), k = (v, most = 1e6) => Math.max(0, Math.min(most, Math.round(+v || 0))), loading = n.in === 'loading', at = (Array.isArray(n.where) ? n.where : []).slice(0, 8).map(x => t(x, 160)), played = k(n.played, 1e6), end = k(n.at, Date.now()) || Date.now();
  const facts = ['stopped for ' + k(n.stoppedMs) + ' ms, ' + (loading ? 'while loading' : n.in === 'card' ? 'on a card' : 'in play') + ', after ' + played + ' s', 'its thread: ' + ({R: 'runs its own code', D: 'waits for the card'}[n.state] || 'waits'), ...at.map(x => '  at ' + x), 'picture ' + k(n.size, 100) + ' %, cuts ' + k(n.cuts, 99) + ', rate ' + k(n.fps, 240) + ', memory free ' + k(n.freeMB) + ' MB, its own ' + k(n.ownMB) + ' MB, ' + k(n.heat, 200) + ' C'];   // i18n-ok
  const error = 'stopped working ' + (loading ? 'while loading' : 'in play') + (at.length ? ' at ' + at[0] : ''), dev = await deviceInfo();   // i18n-ok
  endPlay(root, game, name, dev, {version: t(n.version, 40), start: end - played * 1000, end, played, how: 'error', faultList: [error], error, faults: 1, freezes: {n: 1, longestMs: k(n.stoppedMs), at: []}, fps: {avg: k(n.fps, 240), min5s: 0}}, {tail: () => facts.join('\n') + '\n' + hideSecrets(String(n.log || '').slice(-LOG_TAIL + 900))}); return {loading}; }
/** how often a game has now ended by itself without one good end between, this version of it. bad: it hung or it crashed this time */
export function endsInARow(root, game, version, bad) { const f = path.join(root, '_play', 'ends.json'), all = rj(f, {}) || {}, was = all[game]; if (!bad) { if (was) { delete all[game]; wj(f, all); } return 0; }
  const n = was && was.version === version ? was.n + 1 : 1; all[game] = {n, version}; wj(f, all); return n; }

// ---------- on the home menu: the one small rating card ----------
export function mountRating(host, opt = {}) {
  const root = stateRoot(host), {document, screen: SC, keyFilters, pad} = host, u = Math.min(SC.w, SC.h) / 720, FONT = 'DejaVu Sans, sans-serif', W = 600, H = 250;
  const crash = pendingCrashAsk(root), p = crash ? {game: crash.game, name: crash.name} : pendingRating(root); if (!p) return null;   // (the crash question first, once)
  const c = ownLayer(document.createElement('canvas')); c.width = Math.round(W * u); c.height = Math.round(H * u);
  c.setAttribute('data-ultra-layer', 'rating'); c.setAttribute('data-ultra-top', '1');
  c.setAttribute('style', 'left:' + Math.round((SC.w - c.width) / 2) + 'px;top:' + Math.round((SC.h - c.height) / 2) + 'px;width:' + c.width + 'px'); c.hidden = true; document.body.appendChild(c);
  const x = c.getContext('2d'); x.scale(u, u);
  const opts = crash ? [{k: 'yes', label: () => t('play.yes')}, {k: 'no', label: () => t('play.no')}] : [{k: 'up', label: () => t('play.up')}, {k: 'down', label: () => t('play.down')}, {k: 'never', label: () => t('play.never')}]; let pick = crash ? 1 : -1, cameAt = 0, open = false, timer = 0;
  const shown = () => { c.__dirty = true; const f = globalThis.ultraNewGames && globalThis.ultraNewGames.redraw; if (typeof f === 'function') try { f(); } catch {} };
  const rr = (X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  const thumb = (cx, cy, up, col) => { x.save(); x.translate(cx, cy); if (!up) x.rotate(Math.PI); x.fillStyle = col;   // a plain drawn thumb (no emoji font on the devices)
    rr(-16, -2, 10, 22, 3); x.fill(); rr(-4, -2, 22, 22, 5); x.fill(); x.beginPath(); x.moveTo(-4, 0); x.lineTo(2, -18); x.quadraticCurveTo(8, -22, 9, -14); x.lineTo(7, -2); x.closePath(); x.fill(); x.restore(); };
  const draw = () => { x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(16,18,24,.96)'; rr(0, 0, W, H, 20); x.fill(); x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = 1.5; rr(.75, .75, W - 1.5, H - 1.5, 20); x.stroke();
    if (crash) { x.textAlign = 'center'; x.fillStyle = '#f4f1ea'; x.font = '700 24px ' + FONT; x.fillText(t('play.crashAsk'), W / 2, 52, W - 30);
      x.fillStyle = '#9aa0ad'; x.font = '15px ' + FONT; x.fillText(t('play.crashed', {name: p.name}), W / 2, 82, W - 30);
      opts.forEach((o, i) => { const bx = i ? W - 250 : 50, on = i === pick; x.fillStyle = on ? '#2f6fed' : '#262a33'; rr(bx, 112, 200, 70, 12); x.fill();
        x.fillStyle = on ? '#fff' : '#c9cdd6'; x.font = '700 22px ' + FONT; x.fillText(o.label(), bx + 100, 155, 190); });
      x.fillStyle = '#6e7480'; x.font = '13px ' + FONT; x.fillText(t('play.crashHint'), W / 2, H - 12, W - 20); shown();
      if (host.ARG && host.ARG.ratingshot) try { writeFileSync(host.ARG.ratingshot, c.__back().toBuffer('image/png')); } catch (e) { host.log('crash card shot', e.message); }
      return; }
    x.textAlign = 'center'; x.fillStyle = '#f4f1ea'; let s = 26; const ask = t('play.enjoy', {name: p.name}); x.font = '700 ' + s + 'px ' + FONT; while (s > 14 && x.measureText(ask).width > W - 40) { s -= 2; x.font = '700 ' + s + 'px ' + FONT; } x.fillText(ask, W / 2, 50);
    opts.forEach((o, i) => { const bw = i < 2 ? 160 : 200, bx = i === 0 ? 60 : i === 1 ? W - 220 : (W - 200) / 2, by = i < 2 ? 76 : 176, bh = i < 2 ? 82 : 40, on = i === pick;
      x.fillStyle = on ? '#2f6fed' : '#262a33'; rr(bx, by, bw, bh, 12); x.fill();
      if (i < 2) { thumb(bx + bw / 2, by + 34, o.k === 'up', on ? '#fff' : '#c9cdd6'); x.fillStyle = on ? '#fff' : '#c9cdd6'; x.font = '600 15px ' + FONT; x.fillText(o.label(), bx + bw / 2, by + 72, bw - 10); }
      else { x.fillStyle = on ? '#fff' : '#9aa0ad'; x.font = '15px ' + FONT; x.fillText(o.label(), bx + bw / 2, by + 26, bw - 10); } });
    x.fillStyle = '#6e7480'; x.font = '13px ' + FONT; x.fillText(t('play.hint'), W / 2, H - 12, W - 20); shown();
    if (host.ARG && host.ARG.ratingshot) try { writeFileSync(host.ARG.ratingshot, c.__back().toBuffer('image/png')); } catch (e) { host.log('rating shot', e.message); } };   /* (tests: --ratingshot=FILE saves the card as drawn) */
  const close = vote => { if (!open) return; open = false; clearTimeout(timer); c.hidden = true; shown(); keyFilters.splice(keyFilters.indexOf(filter), 1);
    if (crash) { answerCrash(root, vote === 'yes'); host.log('crash reports:', vote === 'yes' ? 'on' : 'off'); if (opt.onClose) opt.onClose(vote); return; }   // i18n-ok
    answer(root, p.game, vote);
    const tell = mayTell(root); if (tell && (vote === 'up' || vote === 'down')) deviceInfo().then(d => enqueue(root, {kind: 'rating', v: ITEM, count: true, who: tell, device: d.device, platform: d.platform, game: p.game, vote, at: Math.round(Date.now() / 1000)}));
    host.log('rating card:', p.game, vote); if (opt.onClose) opt.onClose(vote); };   // i18n-ok
  const NO = crash ? 'no' : 'skip';
  const filter = e => { if (!open) return false; if (e.type !== 'keydown' || e.repeat || performance.now() - cameAt < (opt.quiet ?? 1000)) return true; const k = e.key;   /* (it comes up by itself: no press in its first second is an answer, and no answer is chosen before the player moves to one) */ clearTimeout(timer); timer = setTimeout(() => close(NO), 20000);
    if (crash && /^(Arrow|Page)/.test(k)) pick = 1 - pick;
    else if (pick < 0 && /^(Arrow|Page)/.test(k)) pick = /Right|Down/.test(k) ? 1 : 0;   // i18n-ok
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'ArrowUp') pick = pick === 2 ? 0 : (pick + 2) % 3;   // i18n-ok
    else if (k === 'ArrowRight' || k === 'PageDown' || k === 'ArrowDown') pick = (pick + 1) % 3;   // i18n-ok
    else if (k === 'Enter') { if (pick >= 0) close(opts[pick].k); return true; }   // i18n-ok
    else if (k === ' ' || k === 'Backspace' || k === 'Escape') { close(NO); return true; }   // i18n-ok
    draw(); return true; };
  const t0 = Date.now(); const show = () => { if (host.shown && host.shown() === 0 && Date.now() - t0 < 3000) { setTimeout(show, 300); return; }   /* (after the menu's first picture, or 3 s) */
    open = true; keyFilters.unshift(filter); c.hidden = false; cameAt = performance.now(); draw(); timer = setTimeout(() => close(NO), 20000); host.log(crash ? 'crash question shown after' : 'rating card shown for', p.game); };
  setTimeout(show, opt.after ?? 900);
  return {isOpen: () => open, press: k => filter({type: 'keydown', key: k}), pending: p}; }
