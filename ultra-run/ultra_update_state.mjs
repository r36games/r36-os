// Checked-against: our notes "Updates that arrive by themselves", ultra_update.mjs (makeBundleUpdater, the one writer), ultra_store_client.mjs (/store/updates), games/_home/home.mjs (draws the card), ultra_settings.mjs (the Updates page),
// the OS's docs/ota-updates.md (this table in words) and ota-link.mjs (/v1/update/status). 25 Dec 2026.
// WHERE A SYSTEM UPDATE IS, ONE TABLE. The store service writes it, everything else reads it: the menu's card, Settings, the dot, the computer's app. One small file, /opt/r36-update/status.json, written whole
// or not at all, so it survives a cut. Nothing here fetches, writes a drive or restarts: it only says what is so and which step may follow.
//   none        up to date                                          loading     being fetched, pct
//   held        waits; why: battery room net play start             available   there is one, and it is fetched only when asked (automatic updates off, or Wi-Fi that counts data); size
//   writing     going onto the spare side, pct                      ready       written: it starts at the next restart or power-on
//   restarting  asked for, going down                               done        this is the new system; said: told once
//   wentback    it did not start and the old one is back; said: told once; it is never put on again by itself
// ONE FLOW (28 Dec 2026: found, fetched and written without a word;
// then ONE notice, the countdown into the restart (ultra_restart_count.mjs). off, offAt: Dismiss was pressed in this power-on, so many seconds after it: no second notice for a day (ultra_restart_count.mjs dayOver), and the next start is the new version. "Later" with its hours and the card before the
// download are gone; what an older version wrote down as put off is simply ready.
// "Looking" is not a state: a look that finds nothing new changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {dayOver} from './ultra_restart_count.mjs';

export const STATES = ['none', 'loading', 'held', 'available', 'writing', 'ready', 'restarting', 'done', 'wentback'];
/** what may follow what. A new version may begin anywhere but in a restart; a cut goes back to loading */
export const NEXT = {none: ['loading', 'held', 'available', 'ready'], loading: ['held', 'available', 'writing', 'ready', 'none'], held: ['loading', 'available', 'writing', 'ready', 'none'], available: ['loading', 'held', 'none'],
  writing: ['ready', 'loading', 'held', 'none', 'done', 'wentback'], ready: ['restarting', 'done', 'wentback', 'none'],
  restarting: ['done', 'wentback', 'ready'], done: ['none', 'loading', 'held', 'available', 'ready'], wentback: ['none', 'loading', 'held', 'available', 'ready']};
/** written onto the spare side and waiting for its first start */
export const WAITS = new Set(['ready', 'restarting']);

const FILE = 'status.json';
/** this power-on, by its own number: a Dismiss counts for it and no longer */
export const BOOT = (() => { try { return fs.readFileSync(process.env.ULTRA_BOOT_ID || '/proc/sys/kernel/random/boot_id', 'utf8').trim() || 'here'; } catch { return 'here'; } })();
/** dismissed, and neither switched off and on nor a day gone by since */
export const isPut = (st, boot = BOOT, up = os.uptime()) => st.off === boot && !dayOver(st.offAt, up);
/** the file as it stands; a missing or damaged one is "none", never an error */
export function readStatus(dir) { let j = null; try { j = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')); } catch {} if (j && ['later', 'tonight'].includes(j.state)) j = {...j, state: 'ready'}; if (j) for (const k of ['sched', 'until', 'times']) delete j[k]; return j && typeof j === 'object' && STATES.includes(j.state) ? j : {state: 'none'}; }
export function writeStatus(dir, v) { const p = path.join(dir, FILE), f = fs.openSync(p + '.tmp', 'w'); try { fs.writeFileSync(f, JSON.stringify(v)); fs.fsyncSync(f); } finally { fs.closeSync(f); } fs.renameSync(p + '.tmp', p);
  try { const d = fs.openSync(dir, 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch {} }

/** the one holder of the state. set() refuses a step the table does not have, so a late answer can never undo a press */
export function makeStatus(dir, {now = Date.now, log = () => {}, have = () => undefined} = {}) {
  let cur = readStatus(dir), saved = 0;
  const same = (a, b) => JSON.stringify({...a, at: 0}) === JSON.stringify({...b, at: 0});
  // start(): what the drives say at a start wins over any step; set(): a step of the table
  const start = (state, more = {}) => set(state, more, true);
  function set(state, more = {}, any = false) {
    if (!any && state !== cur.state && !(NEXT[cur.state] || []).includes(state)) { log('update state: no step from', cur.state, 'to', state); return false; }
    const of = more.version !== undefined && more.version !== cur.version ? {} : cur, keep = {version: of.version, from: of.from, size: of.size, notes: of.notes, important: of.important, off: of.off, offAt: of.offAt, stop: of.stop, ...(state === cur.state ? {go: of.go, pct: of.pct, said: of.said, why: of.why, need: of.need, room: of.room} : ['loading', 'writing', 'ready'].includes(state) ? {go: of.go} : WAITS.has(state) && WAITS.has(cur.state) ? {need: of.need, room: of.room} : {}), lot: cur.lot, have: have()};   // (go: asked for by the player, so it goes on after a cut without asking again)
    const next = Object.fromEntries(Object.entries({state, ...keep, ...more, at: now()}).filter(([, v]) => v !== undefined && v !== null)); if (same(next, cur)) return true;
    // (how far a download is changes all the time: on the card at most every 30 s, the rest at once)
    const only = state === cur.state && (state === 'loading' || state === 'writing') && now() - saved < 30e3; cur = next; if (!only) { writeStatus(dir, cur); saved = now(); } return true; }
  /** 0 to 99, drawn once and kept: which tenth of all consoles this one is in when an update goes out step by step. It is all the site is told, and it names nobody */
  const lot = () => { if (!(cur.lot >= 0 && cur.lot < 100)) { cur = {...cur, lot: Math.floor(Math.random() * 100), have: have()}; writeStatus(dir, cur); } return cur.lot; };
  return {get: () => cur, set, start, lot, reload: () => cur = readStatus(dir)}; }

/** a press on the notice -> the next state, or null when it is not a press this state takes. off: Dismiss; seen: it was said */
export function pressed(st, what, boot = BOOT, up = os.uptime()) {
  if (what === 'off' && ['ready', 'available', 'held'].includes(st.state)) return {state: st.state, off: boot, offAt: Math.floor(up)};
  if (what === 'seen' && ['done', 'wentback'].includes(st.state)) return {state: st.state, said: true};
  return null; }
/** THE RESTART IS ALL THAT IS LEFT, and the menu counts down into it by itself: the version, or ''. auto: automatic updates are on; with them off only what the player asked for (go) */
export const counts = (st, {auto = true, power = {ok: true}, boot = BOOT, up = os.uptime()} = {}) => st.state === 'ready' && !st.need && power.ok && !isPut(st, boot, up) && (auto || st.go) ? st.version || '' : '';

/** the dot on Settings: there is something to do about the system */
export const dot = st => WAITS.has(st.state) || st.state === 'available';

/** what is new in the version the state is about, in the player's language */
export const lines = (st, lang) => { const n = st.notes || {}, l = n[String(lang || 'en').slice(0, 2)] || n.en; return Array.isArray(l) ? l.filter(x => typeof x === 'string' && x).slice(0, 8).map(x => x.slice(0, 120)) : []; };
/** the one percentage the player sees, from the step and how far that step is. Three stretches, each from nothing to 100: step 1, fetched (by its bytes); step 2, installed (checked, then written on the other side; alone: checked earlier, only the writing is left);
 *  and the restart, where this side ends at 60 and the new side's start picture goes on from 60 to 100 (ultra-splash.c UP_FROM) */
export const RESTART_AT = 60;
export const shownPct = l => l.full ? l.pct * RESTART_AT / 100 : l.step === 'loading' ? l.got * 100 / Math.max(1, l.size) : l.step === 'checking' ? l.pct * .1 : l.alone ? l.pct : 10 + l.pct * .9;
/** a game's two steps on one bar, which never runs back: what is fetched fills nine tenths, the check of it the last one; a piece that has to come again does not take it back. A new job (null in between) begins again */
export const oneBar = () => { let id = '', top = 0; return l => { if (!l) { id = ''; return 0; } if (l.id !== id) { id = l.id; top = 0; } return top = Math.max(top, Math.min(99.9, l.step === 'loading' ? l.pct * .9 : 90 + l.pct * .1)); }; };
/** what is happening now, in one line: the two steps by name and number, for the system and for a game alike (one bar for both would be a guess, and 98 % followed by 16 % without a word reads like a step back) */
export function liveSay(l, t) { if (l.wait === 'net') return t('up.s.net'); if (l.full) return t('up.s.' + l.step); return l.step === 'loading' ? t('up.s.one', mbOf(l.got, Math.max(1, l.size || 0), t)) : t('up.s.two'); }
/** the time left, on a line of its own, or ''. left: seconds, or null while that is not known (progress-look.mjs pace) */
export const leftSay = (t, left = null, on = 'up.s.', none = '') => left == null || left < 8 ? none : left < 50 ? t(on + 'seconds', {n: Math.max(10, Math.ceil(left / 10) * 10)}) : left < 90 ? t(on + 'minute') : t(on + 'minutes', {n: Math.round(left / 60)});
/** the same while it is installed: people switch off just then, so the line asks to keep it on, with the time once that is known */
export const onSay = (t, left = null) => leftSay(t, left, 'up.on.', t('up.on'));
/** how much of how much: whole megabytes, and one place after the point under 10 MB, so the words always fit the percentage */
export const mbOf = (got, size, t) => { const k = size < 9.95e6 ? 10 : 1, b = Math.max(1, Math.round(size / 1e6 * k)) / k, a = Math.min(b, Math.floor((got || 0) / size * b * k + 1e-6) / k), n = v => String(v).replace('.', t('num.point')); return {a: n(a), b: n(b)}; };
export const mb = n => Math.max(1, Math.round((+n || 0) / 1e6)) + ' MB';
/** the one card, or null. t: the words; power: {ok, pct, charging}.
 *  -> {id, title, text, rows: [{id, label, main?}], more: [lines]}. asked: the player opened it in Settings, so nothing is held back */
export function card(st, {t, lang = 'en', power = {ok: true}, asked = false, boot = BOOT, up = os.uptime()}) {
  const v = st.version || '', news = lines(st, lang), whats = news.length ? [{id: 'news', label: t('up.news')}] : [], off = {id: 'off', label: t('upd.link.off')};
  if (st.state === 'done') return st.said && !asked ? null : {id: 'done', title: t('up.done', {v}), text: t('up.done.sub'), rows: [{id: 'seen', label: t('up.ok'), main: true}, ...whats], more: news};
  if (st.state === 'wentback') return st.said && !asked ? null : {id: 'wentback', title: t('up.back.title'), text: t('up.back', {v, from: st.from || ''}), rows: [{id: 'seen', label: t('up.ok'), main: true}], more: []};
  if (!asked && isPut(st, boot, up)) return null;
  // (no room, before it is loaded or for what the player added since: the one thing it cannot do by itself, so it is said: straight to the games by size)
  const room = title => ({id: 'room', title, text: t('up.room', {n: mb(st.need)}), rows: [{id: 'space', label: t('up.space'), main: true}, off], more: []});
  if (st.state === 'ready' && st.need) return room(t('up.ready', {v})); if (st.state === 'held' && st.why === 'room') return room(t('up.available', {v}));
  // (everything else is quiet: it is fetched, written, or waits for the charger or Wi-Fi, and goes on by itself. Opened in Settings it says what there is)
  if (!asked) return null; const low = title => ({id: 'battery', title, text: t('up.battery', {n: power.pct}), rows: [{id: 'off', label: t('up.ok'), main: true}], more: []});
  if (st.state === 'ready') return !power.ok ? low(t('up.ready', {v})) : {id: 'ready', title: t('up.ready', {v}), text: t('up.minute'), rows: [{id: 'restart', label: t('upd.link.now'), main: true}, off, ...whats], more: news};
  if (st.state === 'available') return !power.ok ? low(t('up.available', {v})) : {id: 'available', title: t('up.available', {v}), text: st.size ? t('up.size', {n: mb(st.size)}) : '', rows: [{id: 'get', label: t('up.now'), main: true}, off, ...whats], more: news};
  return st.state === 'held' && st.why === 'battery' ? low(t('up.available', {v})) : null; }
/** the same in one line, for Settings */
export function line(st, t) { const v = st.version || '', n = Math.floor(+st.pct || 0);
  return {loading: () => t('up.l.loading', {v, n}), held: () => t('up.l.held.' + (st.why || 'net'), {v}), available: () => t('up.available', {v}), writing: () => t('up.l.writing', {v}), ready: () => t('up.l.ready', {v}),
    restarting: () => t('up.l.restarting'), wentback: () => t('up.l.back', {v})}[st.state]?.() || t('set.upd.upToDate'); }
