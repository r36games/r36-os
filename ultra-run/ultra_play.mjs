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
//   a normal quit to the menu; never mid-play: the card shows on the home menu, once nothing else is on it.
//   THE CARD (29 Dec 2026) is the console's one card for a question that comes by itself, ultra_ai.mjs askCard: "Did you enjoy Blackline?"
//   Yes (bottom button), No (left), Dismiss (right). Dismiss has two parts: the same card then asks Ask me later (right: 7 days, that
//   game) or Don't ask again (bottom: ratings off for the whole device). An opinion never answers itself: with no press for a minute the card goes, nothing is
//   written down, and the next long session may ask again.
// CRASH REPORTS (15 Dec, opt-in): the first time a game ends in an error, the home menu asks once, "Send crash reports to help fix
//   games?" on the same card: Yes (bottom), Dismiss (right), and after Dismiss the same two: Ask me later (7 days without the question), Don't ask again (No for
//   good). No press for a minute is no answer: that crash is not sent, a later one may ask. Yes sends that crash and every later one: the game, its version, the OS
//   version, the error and the last lines of the runtime log (network addresses taken out), queued like play reports, sent by the
//   store client (POST /api/play, kind "crash") into the factory's fix queue (factory/qa/uf_telemetry.py files a ticket per new
//   crash). Settings > Privacy > Send crash reports changes the answer.
import {performance, setTimeout, clearTimeout, setInterval, clearInterval} from './ultra_realtime.mjs';
import {swap as swapFile} from './ultra_saves.mjs';
import {readFileSync, writeFileSync, renameSync, readdirSync, existsSync, mkdirSync, unlinkSync, openSync, fstatSync, readSync, closeSync} from 'node:fs';
import path from 'node:path';
import {osVersion} from './ultra_update.mjs';
import {t} from './lang/index.mjs';
import {mayTell, kidsAt, isKid} from './settings/profiles.mjs';
import {title} from './kit/shell/names.mjs';

const LONG_S = 180, EARLY_S = 60, FREEZE_MS = 1000, SNOOZE_MS = 7 * 864e5, QUEUE_MAX = 300, ASK_AFTER = 2;
const rj = (f, d = null) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { try { mkdirSync(path.dirname(f), {recursive: true}); swapFile(f, JSON.stringify(v)); return true; } catch { return false; } };
const NOT_GAMES = new Set(['_home', 'store', 'ultra-settings', 'together', 'art']);

export const stateRoot = host => process.env.ULTRA_STATE_ROOT || path.join(host.HERE, 'state');
export function privacy(root) { return Object.assign({reports: true, ratings: true, crashes: null}, rj(path.join(root, 'privacy.json'), {}) || {}); }   // (crashes: null until asked. crashesAfter: not asked before then, somebody said Ask me later)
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
  else if (vote !== 'none') g.skipUntil = now + SNOOZE_MS;   // (skip: no answer; not asked for this game for 7 days. none: nobody pressed anything, so nothing is held against the game)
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
const mayAskCrash = (root, now = Date.now()) => { const p = privacy(root); return p.crashes == null && now >= (+p.crashesAfter || 0); };
export const pendingCrashAsk = (root, now) => mayAskCrash(root, now) && !isKid(root) ? rj(path.join(root, '_play', 'crash-ask.json'), null) : null;
/** say: true or 'yes'; false or 'never' (no, for good); 'later' (not asked for 7 days); 'none' (nobody answered: only this crash is let go) */
export function answerCrash(root, say, now = Date.now()) { const yes = say === true || say === 'yes'; if (yes && isKid(root)) return false;   /* (a child cannot turn it on for the console) */
  const f = path.join(root, '_play', 'crash-ask.json'), a = rj(f, null); if (yes || say === false || say === 'never') setPrivacy(root, 'crashes', yes); else if (say === 'later') wj(path.join(root, 'privacy.json'), {...privacy(root), crashesAfter: now + SNOOZE_MS});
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
  let fr = {n: 0, longestMs: 0, at: []}, lastShown = -1, lastChange = performance.now(), lastTick = performance.now(), inStall = false, wasOn = false;
  // a freeze: while playing (not paused, the game asking for frames) no game frame run for over FREEZE_MS, or the program's own
  // timers held up that long (the main thread blocked). Counted once per stall, the longest kept.
  setInterval(() => { const t = performance.now(), gap = t - lastTick; lastTick = t; const n = host.rafRuns();
    const playing = host.playStarted() > 0 && !(host.paused && host.paused()) && host.wantsFrames();
    if (!playing) { lastChange = t; lastShown = n; inStall = wasOn = false; return; }
    const stall = Math.max(wasOn ? gap : 0, t - lastChange); wasOn = true;   /* (the first look after a dark screen: the clocks rested, nothing was held up) */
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
    if (p.crashes === true) enqueue(root, item); else if (mayAskCrash(root, s.end) && tell === 'all') { wj(path.join(root, '_play', 'crash-ask.json'), {game, name: name || game, at: Date.now(), item}); log('crash reports will be asked on the menu'); } } }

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

// ---------- on the home menu: the two questions about a game, on the console's one standard card ----------
// (29 Dec 2026. They had a card of their own: other letters, no button named, answers one had to move to, gone by itself after 20 s, and on a television the highlighted tile lay over it. Now it is askCard, as for a computer and for your AI.)
// It comes when the menu is alone on the screen, the light is on and no other question is up, and is put away, unanswered, as soon as that is no longer so; within its half hour it comes again. The menu waits behind a game: looked at again each time it comes back.
const NOBODY_MS = 60e3;
export function mountRating(host, opt = {}) { const root = stateRoot(host), G = host.G || globalThis, now = () => performance.now(); let q = null, card = null, part = 0, saw = 0, freeAt = 0, iv = null, stopped = false;
  const next = () => { const c = pendingCrashAsk(root), p = c || pendingRating(root); return p ? {game: p.game, name: title(p.name || p.game), crash: !!c} : null; };   // (the crash question first, once)
  const free = opt.free || (() => !host.parked && !!(G.ultraHome && G.ultraHome.free && G.ultraHome.free())), others = () => [...(host.questions || [])].some(u => !card || u !== card.ui);
  const end = a => { const x = q; q = null; part = 0; if (x.crash) { answerCrash(root, a); host.log('crash reports:', a === 'yes' ? 'on' : a === 'never' ? 'off' : a === 'later' ? 'asked again later' : 'nobody answered'); }   // i18n-ok
    else { answer(root, x.game, a); const tell = mayTell(root); if (tell && (a === 'up' || a === 'down')) deviceInfo().then(d => enqueue(root, {kind: 'rating', v: ITEM, count: true, who: tell, device: d.device, platform: d.platform, game: x.game, vote: a, at: Math.round(Date.now() / 1000)})); host.log('rating card:', x.game, a); }   // i18n-ok
    rest(); if (opt.onClose) opt.onClose(a); };
  const second = () => { part = 2; saw = now(); card.ask({title: t('play.again'), text: t('play.change'), yes: t('play.never'), no: t('play.later'), more: [], quiet: opt.quiet ?? 600, done: a => end(a === 'yes' ? 'never' : 'later')}); };   /* (Dismiss is said already: with no press here it is asked again later, as the right button says) */
  const first = () => { part = 1; saw = now(); const c = q.crash; card.ask({title: c ? t('play.crashAsk') : t('play.enjoy', {name: q.name}), text: c ? t('play.crashed', {name: q.name}) : '', yes: t('play.yes'), no: t('play.dismiss'), more: c ? [] : [{id: 'down', label: t('play.no'), key: 'x'}],
    done: a => a === 'no' ? second() : end(a === 'yes' ? (c ? 'yes' : 'up') : a)}); host.log(c ? 'crash question shown after' : 'rating card shown for', q.game); };   // i18n-ok
  const rest = () => { clearInterval(iv); iv = null; freeAt = 0; };
  const tick = () => { if (stopped || card && card.asking()) return; const may = free() && !others();
    if (part) { if (!may) { const dismissed = part === 2; part = 0; card.close(); if (dismissed) end('later'); } else if (now() - saw > (opt.nobody ?? NOBODY_MS)) card.end('none'); return; }
    if (!(q = next())) return rest(); if (!may) { freeAt = 0; return; } if (!freeAt) freeAt = now(); if (now() - freeAt >= (opt.after ?? 900)) { freeAt = 0; first(); } };
  // (the card's file draws: only the menu reads it, never the store's service, which keeps its notes with this file too)
  const look = async () => { if (stopped || iv || !next()) return; card = card || (await import('./ultra_ai.mjs')).askCard(host, {id: 'rating', quiet: opt.quiet}); if (iv || stopped) return; iv = setInterval(tick, opt.every || 300); if (iv.unref) iv.unref(); };
  if (host.onResume) host.onResume.push(() => { look().catch(e => host.log('play questions:', e.message)); }); look().catch(e => host.log('play questions:', e.message));   // i18n-ok
  return {isOpen: () => part > 0, part: () => part, press: k => !!card && card.press(k), look, tick, stop: () => { stopped = true; rest(); if (card) card.close(); }}; }
