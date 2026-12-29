// Checked-against: ultra-run.mjs (saves: STATE = <saves root>/<game>), ultra_account.mjs (state/_account.json: the device token and who
// plays), ultra_settings.mjs (the sections registry: rows, sub, action, info, the keyboard), ultra_system.mjs (the overlay toast),
// ultra_store_client.mjs (the STORE app's list), PLATFORM.md sec. 2 (kid lock: everyone / everyone10 and kidSafe only). 15 Dec 2026.
// WHO PLAYS, KIDS AND ITS PIN, one small file kept in state/profiles.json.
// - ONE CONSOLE, ONE PLAYER, AND THE ACCOUNT IS THE SIGN-IN (28 Dec 2026. There is no list of players, no question who plays and nothing to switch to.
//   A console that had more than one goes on as the one who played last. The file keeps its other entries as they were, so an older system that is gone back to finds what it knew; nobody reads them here.
//   THEIR SAVES: Saves/main/<game> for the first, Saves/<id>/<game> for another, on the games drive. The one who goes on keeps their folder. What only another had is copied in beside it (joinSaves); nothing is ever moved,
//   written over or deleted, so every save of the others stays where it was, in Saves/<id> on the drive.
// - KIDS IS ONE SWITCH AND IT ONLY HIDES (25 Dec 2026, three times: "overcomplicated"): Settings > Kids; turning it off asks the PIN, 0000 until it is changed. On: games that are not for children, and playing with
//   people online, are not shown. NOTHING ELSE CHANGES ANYWHERE: films, music, photos, Settings, updates, sync, adding and removing are as without it. The one silent thing: nothing about play is sent (mayTell), as our privacy
//   page promises. No rule is added here without the owner's word.
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, unlinkSync, openSync, fsyncSync, closeSync, readdirSync, statSync, cpSync, rmSync} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';
import path from 'node:path';
import {t} from '../lang/index.mjs';
import {THEME as T} from '../kit/ui/index.mjs';   /* (the console's colours, one place) */

export const COLOURS = [T.gold, '#ff3d7f', '#7a3cff', T.lav, '#3ccf7a', '#ffd23c'];
const fileOf = st => process.env.ULTRA_PROFILES || path.join(st, 'profiles.json');
const hash = (pin, salt) => createHash('sha256').update(salt + ':' + pin).digest('hex');
const first = () => ({id: 'p1', name: 'PLAYER 1', colour: COLOURS[0]});

/** the whole file; st is the console's state folder (HERE/state) */
// TWO COPIES (20 Dec 2026): the file and a second one beside it, written one after the other and each on the card before the next: a file damaged by a power cut is read from the second. With both gone, Kids that was on is still on (.haskid), with the starting PIN
const good = f => !!f && Array.isArray(f.list) && f.list.length > 0, parse = F => { try { const f = JSON.parse(readFileSync(F, 'utf8')); return good(f) ? f : null; } catch { return null; } };
const read = st => parse(fileOf(st)) || parse(fileOf(st) + '.good');
const lost = st => { const F = fileOf(st); if (existsSync(F + '.haskid')) return true; try { return /"kids?":\s*true/.test(readFileSync(F, 'utf8')); } catch { return false; } };   // (neither copy can be read)
const put = (F, s) => { const h = openSync(F + '.new', 'w', 0o600); try { writeFileSync(h, s); fsyncSync(h); } finally { closeSync(h); } renameSync(F + '.new', F); };
// WHAT WAS THERE BEFORE 0.3.14 COMES OVER BY ITSELF, read here and written with the next change (takeOver below). Before, two things made a child: a mark on a player, and a switch among the settings (access.kid). Either one is Kids on now
const oldSwitch = st => { const F = process.env.ULTRA_SETTINGS || path.join(st, 'settings.json'); let there = false; for (const f of [F, F + '.prev']) try { return (JSON.parse(readFileSync(f, 'utf8')).access || {}).kid === 'on'; } catch (e) { there = there || e.code !== 'ENOENT'; } return there; };   // (settings that are there and cannot be read, neither copy: not known, so on)
const isOld = f => typeof f.kids !== 'boolean';
/** what counts: {list: [the one who plays], pin, kids}; all: every entry of the file, only kept. What older versions kept beside a player (a child's mark, a daily limit, play time, whose name asks for the PIN) is read by nobody and gone with the next change */
export function load(st) { const f = read(st), raw = f ? f.list : [first()], all = raw.map(({limit, kid, tell, own, link, ...p}) => p), i = Math.max(0, f ? all.findIndex(p => p.id === f.active) : 0), one = {...all[i], main: typeof all[i].main === 'boolean' ? all[i].main : i === 0};
  return {list: [one], all, joined: !!(f && f.joined), active: one.id, pin: (f && f.pin) || null, kids: !f ? lost(st) || oldSwitch(st) : isOld(f) ? raw.some(p => p.kid) || oldSwitch(st) : f.kids, ...(f && f.kids && +f.since ? {since: +f.since} : {}), ...(f && Array.isArray(f.was) && f.was.length ? {was: f.was.filter(w => Array.isArray(w)).map(w => [+w[0] || 0, +w[1] || 0])} : {})}; }
export function save(st, d) { const F = fileOf(st);
  mkdirSync(path.dirname(F), {recursive: true}); const one = d.list[0], s = JSON.stringify({list: (d.all || d.list).map(p => { const {main, ...q} = p.id === one.id ? one : p; return q; }), active: d.active || one.id, ...(d.joined ? {joined: true} : {}), pin: d.pin || null, kids: !!d.kids, ...(d.kids && d.since ? {since: d.since} : {}), ...(d.was && d.was.length ? {was: d.was} : {})}, null, 1); put(F, s); put(F + '.good', s);
  const K = F + '.haskid'; try { if (d.kids) { if (!existsSync(K)) writeFileSync(K, '1'); } else if (existsSync(K)) unlinkSync(K); } catch {} }   // (Kids is on here: still known when the file itself cannot be read)
/** the menu asks this once as it starts: an older file is written in the new way, and what only another player had is copied over. Nothing to do: nothing written */
export function takeOver(st, log = () => {}) { const f = read(st), d = load(st), old = f ? isOld(f) || f.list.some(p => p.kid || p.own) : d.kids; let joined = d.joined; if (d.all.length > 1 && !joined) joined = joinSaves(st, d, log); if (!old && joined === d.joined) return false; save(st, {...d, joined}); return true; }
/** THE SAVES OF A PLAYER WHO IS NOT ASKED FOR ANY MORE. A game that only they had a save of: the whole folder is copied to the one who goes on, beside it first and then named in one step, so a cut leaves nothing half. Both have one: the one in use stays.
 *  Theirs is read and never touched. -> true when all of it is done; false: the drive is away, locked or full, and it is tried again at the next start of the menu */
export function joinSaves(st, d = load(st), log = () => {}) { const top = savesTop(); if (!top || lockedSaves() || !existsSync(top)) return false; const mine = savesRoot(st, d.list[0]), first1 = d.all[0].id; let ok = true;
  for (const p of d.all) { if (p.id === d.list[0].id) continue; const from = path.join(top, p.id === first1 ? 'main' : p.id); if (from === mine || !existsSync(from)) continue;
    for (const g of readdirSync(from)) { const a = path.join(from, g), b = path.join(mine, g), half = path.join(mine, '.joining-' + g); if (g.startsWith('.') || !statSync(a).isDirectory() || existsSync(b)) continue;
      try { rmSync(half, {recursive: true, force: true}); mkdirSync(mine, {recursive: true}); cpSync(a, half, {recursive: true, preserveTimestamps: true}); flush(half); renameSync(half, b); log('saves of ' + g + ' brought over; the others stay in ' + from); } catch (e) { ok = false; try { rmSync(half, {recursive: true, force: true}); } catch {} log('saves of ' + g + ' not brought over: ' + e.message); } } }
  return ok; }
const flush = d => { for (const e of readdirSync(d, {withFileTypes: true})) { const f = path.join(d, e.name); if (e.isDirectory()) { flush(f); continue; } if (!e.isFile()) continue; const h = openSync(f, 'r+'); try { fsyncSync(h); } finally { closeSync(h); } } };
/** IS KIDS ON: the one question, asked by the menu and by whatever plays online */
export const isKid = st => load(st).kids;
export const setKids = (st, on) => { change(st, d => { if (!on && d.kids) { const a = d.since || 0, b = Date.now(), w = [...(d.was || []), [Math.min(a, b), Math.max(a, b)]]; while (w.length > 40) w.splice(0, 2, [Math.min(w[0][0], w[1][0]), Math.max(w[0][1], w[1][1])]); d.was = w; } d.since = !on ? 0 : d.kids ? d.since : Date.now(); d.kids = !!on; }); if (globalThis.ultraKidsChanged) globalThis.ultraKidsChanged(!!on); };
/** {id, kid}: who plays, and whether Kids is on */
export function who(st) { const d = load(st); return {id: d.active, kid: d.kids}; }
// IS A GAME FOR CHILDREN: its own rating says it. Everyone: yes, unless it says "not for kids". Everyone 10: when it is marked for children. 13+, and a game that says nothing: no
const EVERYONE = /^(everyone|all|kids)$/i, TEN = /^everyone ?10\+?$/i;
export const kidOk = g => { const r = String((g && g.rating) || '').trim(); return !!g && g.kidSafe !== false && (EVERYONE.test(r) || (TEN.test(r) && g.kidSafe === true)); };
const storeSays = dir => { if (!dir) return null; const F = path.join(dir, '.ultra-store.json'); try { return JSON.parse(readFileSync(F, 'utf8')) || {}; } catch { return existsSync(F) ? {} : null; } };
/** c: the game's own ultra-game.json; dir: its folder, where what the Store says of its age lies beside it. Both must say yes; where its own file says nothing, the Store's word stands for it (so a game added with Kids on does not go once it is here) */
export const forKids = (c, dir = '') => { const o = storeSays(dir), r = (o && o.rated) || {}, says = r.rating || r.kidSafe != null; return !!c && kidOk({rating: c.rating || r.rating, kidSafe: c.kidSafe ?? r.kidSafe}) && (!says || kidOk(r)); };
/** THE START DOOR (ultra-run.mjs): is this game hidden here and now? Every road to a game ends there: the menu, an invitation, a link, a computer, a phone, another game. HIDDEN: how that program ends, and the menu says why.
 *  own: the console's own state folder, asked too when the program was given another (a developer's run with a fresh one) */
export const HIDDEN = 95, hiddenNow = (c, dir, st, own = []) => (isKid(st) || own.some(o => !!read(o) && isKid(o))) && !forKids(c, dir);
/** the programs of the system, by name: the menu, Settings, the Store, and the start test of a system on trial. Never by what a game's file says of itself, nor by a kind of name: no game can be put on under one (ID in ultra_store_client.mjs) */
export const OURS = ['_home', '_playcheck', 'ultra-settings', 'store'];
const change = (st, fn) => { const d = load(st), r = fn(d); save(st, d); return r; };
export const active = st => load(st).list[0];
/** EASY, a row in Settings: 'on', 'off', or nothing said (each game decides). Not the Kids switch, and no PIN is asked for it */
export const EASY = ['', 'on', 'off'], easyOf = p => p && EASY.includes(p.easy) ? p.easy : '', easyNow = st => easyOf(active(st)) || undefined;
/** THE saves root on the games drive, the one constant every reader uses (ultra-run.mjs, Settings > Saves, cloud saves; the shop demo's
 *  overlay in ultra-run-console.sh and home.sh's move use the same /games/Saves default); null off a console, where state/ holds the saves */
const LOCKF = process.env.ULTRA_DRIVE_LOCKED || '/run/r36-drive-locked';
/** the kernel has locked the games drive and it could not be mended while the console runs (usb-drive.sh): the folder where saves live meanwhile, with the drive's own copied in; '' otherwise */
export const lockedSaves = () => { try { return readFileSync(LOCKF, 'utf8').trim(); } catch { return ''; } };
/** asked at the moment, for a program that runs on while the drive changes (the launcher) */
export const savesTop = () => process.env.ULTRA_SAVES_ROOT || (existsSync('/games') ? lockedSaves() || '/games/Saves' : null);
export const SAVES_ROOT = savesTop();
/** where this console's game saves live: SAVES_ROOT/main, or SAVES_ROOT/<id> on a console whose second player goes on */
export function savesRoot(st, p = active(st)) { const main = !p || p.main !== false;
  const top = savesTop(); return top ? path.join(top, main ? 'main' : p.id) : main ? st : path.join(st, 'profiles', p.id); }
/** MAY ANYTHING ABOUT PLAY LEAVE THIS CONSOLE now (25 Dec 2026)? 'all': as the switches in Settings say. '': nothing, while Kids is on; no switch opens that */
export const mayTell = st => isKid(st) ? '' : 'all';
/** with Kids on: since when (0: not known). What was made before that waits; what was made since is not sent, then or later */
export const kidsSince = st => load(st).since || 0;
/** WAS KIDS ON at any moment between these two times (28 Dec 2026)? The times it was on are kept (was: [[from, to], ...]), so what was played then is not told later either, once Kids is off: a play, an award still waiting in a game, a game's faults */
export const kidsAt = (st, from, to = Date.now()) => { const d = load(st); return [...(d.was || []), ...(d.kids ? [[d.since || 0, Infinity]] : [])].some(([a, b]) => a <= to && b >= from); };
/** the same question by its older name (a console's launcher may be older than this file). Never from the console model: that hid games on every such console. query '1' / '0' (?kid=) is for tests */
export function kidModeOn({query = null, st} = {}) {
  if (query === '1' || query === '0') return query === '1';
  try { return !!st && isKid(st); } catch { return true; } }

// ---- the PIN: 4 to 8 digits. It turns Kids off, changes itself, and is asked before everything on the console is erased; nothing else asks for it ----
/** no PIN was ever set: this one, until it is changed (24 Dec 2026) */
export const STARTPIN = '0000';
export const PINMAX = 8, pinGood = v => /^\d{4,8}$/.test(String(v));
const pinOf = pin => { const salt = randomBytes(8).toString('hex'); return {salt, hash: hash(pin, salt)}; };
export const hasPin = st => !!load(st).pin;
export const pinOk = (st, pin) => { const p = load(st).pin; return p ? hash(String(pin), p.salt) === p.hash : String(pin) === STARTPIN; };
// WRONG PINS: two tries at once, then a wait that grows to a minute at most, kept on the card so switching off does not end it. Never shut for good
const WAITS = [0, 0, 5, 15, 30, 60], triesFile = st => fileOf(st) + '.tries', tries = st => { try { const x = JSON.parse(readFileSync(triesFile(st), 'utf8')); return {n: Math.max(0, +x.n || 0), at: +x.at || 0}; } catch { return {n: 0, at: 0}; } };
const keepTries = (st, x) => { try { put(triesFile(st), JSON.stringify(x)); } catch {} };
/** seconds until the next try (0: now). A clock that went back starts the same wait again, never a longer one */
export const pinWait = (st, now = Date.now()) => { const x = tries(st), w = x.n ? WAITS[Math.min(x.n, WAITS.length - 1)] : 0; if (!w) return 0; if (now < x.at) { keepTries(st, {n: x.n, at: now}); return w; } return Math.max(0, Math.ceil(w - (now - x.at) / 1000)); };
/** one try, on every screen that takes the PIN -> {ok, wait} */
export const tryPin = (st, pin, now = Date.now()) => { const w = pinWait(st, now); if (w) return {ok: false, wait: w}; if (pinOk(st, pin)) { if (tries(st).n) keepTries(st, {n: 0, at: 0}); return {ok: true, wait: 0}; } keepTries(st, {n: tries(st).n + 1, at: now}); return {ok: false, wait: pinWait(st, now)}; };
export const setPin = (st, pin) => change(st, d => { d.pin = pinOf(pin); });
// (in the program of a fenced game Settings has no Kids and no Easy: these are changed from the home menu)
let inGame = false; export const inAGame = () => { inGame = true; };

// ---- in Settings: Kids, its page, and Easy, one row ----
export function sections(k) {
  const st = path.join(k.HERE, 'state'), L = () => load(st), toast = (w, c = T.bad) => k.toast(w, c);
  /** the PIN on the number pad -> true. Nobody ever set one and Kids is off: it says which one it is */
  const askPin = async () => { const w0 = pinWait(st); if (w0) { toast(t('prof.pinwait', {s: w0})); return false; } const v = await k.keyboard({title: t('kids.pin'), note: !isKid(st) && pinOk(st, STARTPIN) ? t('kids.start') : '', value: '', max: PINMAX, mode: '123', secret: true}); if (v == null || v === '') return false;
    const r = tryPin(st, v); if (r.ok) return true; k.draw(); toast(r.wait ? t('prof.wrongwait', {s: r.wait}) : t('prof.wrongpin')); return false; };
  // EASY: one row, for every game
  const easy = () => k.row(t('prof.easy'), {val: () => { const v = easyNow(st); return v ? t('set.' + v) : t('prof.easyeach'); }, step: s => { change(st, d => { const q = d.list[0], v = EASY[(EASY.indexOf(easyOf(q)) + s + EASY.length) % EASY.length]; if (v) q.easy = v; else delete q.easy; }); k.draw(); }});

  // FORGOT PIN? (25 Dec 2026): after three wrong tries. Its page only says where a new one is set: the card in a computer (setup-import.py writes it at the next start). Nothing on the console opens Kids without the PIN
  const forgotPage = () => ({title: t('kids.forgot'), rows: () => [{text: t('kids.forgotText')}, k.action(t('OK'), () => k.back())]});
  const forgot = () => tries(st).n >= 3 ? [k.sub(t('kids.forgot'), forgotPage)] : [];
  // KIDS: the one switch, and the PIN that turns it off
  const newPin = async () => { if (!(await askPin())) return;   /* (always: a PIN set by a child while Kids is off would shut the grown-up out the day it is turned on) */ const v = await k.keyboard({title: t('prof.newpin'), value: '', max: PINMAX, mode: '123'}); if (v == null) return; if (!pinGood(v)) return toast(t('prof.pin4')); setPin(st, v); k.toast(t('prof.pinsaved')); };
  const turn = async () => { const on = !isKid(st); if (!on && !(await askPin())) return; setKids(st, on); if (on && pinOk(st, STARTPIN)) k.toast(t('kids.start')); k.draw(); };
  const onOff = () => isKid(st) ? t('set.on') : t('set.off');
  const kidsPage = () => ({title: t('Kids'), rows: () => [k.row(t('kids.mode'), {val: onOff, step: turn, act: turn}), k.action(t('prof.changepin'), newPin), ...forgot(), {text: t(isKid(st) ? 'kids.on' : 'kids.off')}]});

  return [{id: 'kids', under: 'main', askPin, page: kidsPage, row: () => inGame ? null : k.sub(t('Kids'), kidsPage, onOff)},
    {id: 'easy', under: 'main', row: () => inGame ? null : easy(), page: kidsPage}]; }
