// Checked-against: ultra-run.mjs (saves: STATE = <saves root>/<game>), ultra_account.mjs (state/_account.json: the device token and who
// plays), ultra_settings.mjs (the sections registry: rows, sub, action, info, the keyboard), ultra_system.mjs (the overlay toast),
// ultra_store_client.mjs (the STORE app's list), PLATFORM.md sec. 2 (kid lock: everyone / everyone10 and kidSafe only). 15 Dec 2026.
// PROFILES AND PARENTS, one small file kept in state/profiles.json.
// - Several profiles on one console. Each has its own saves folder on the games drive: SAVES_ROOT (/games/Saves), the first profile
//   /games/Saves/main/<game>, the others /games/Saves/<id>/<game> (home.sh moved the older state/<game> folders there once). Off a
//   console (no /games) the saves stay in state/<game> and state/profiles/<id>/<game>. Settings, profiles.json and _account.json stay
//   in the system's state folder. Each profile has its own
//   account link (friends, purchases: the player fields of _account.json are swapped in and out on a switch).
// - The home menu shows a picker after the splash only when there is more than one profile, once per power-on.
// - Parents: a PIN of 4 to 8 digits (the desktop app's card setup takes as many). A kid profile sees only kid-safe games in the Store, and Settings opens only with the PIN.
import {readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, unlinkSync, openSync, fsyncSync, closeSync} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';
import path from 'node:path';
import {t} from '../lang/index.mjs';
import {THEME as T} from '../kit/ui/index.mjs';   /* (the console's colours, one place) */

export const COLOURS = [T.gold, '#ff3d7f', '#7a3cff', T.lav, '#3ccf7a', '#ffd23c'];
const KIDRATINGS = ['everyone', 'everyone10'];
const fileOf = st => process.env.ULTRA_PROFILES || path.join(st, 'profiles.json');
const hash = (pin, salt) => createHash('sha256').update(salt + ':' + pin).digest('hex');
const first = () => ({id: 'p1', name: 'PLAYER 1', colour: COLOURS[0], kid: false});

/** the whole file; st is the console's state folder (HERE/state) */
// TWO COPIES (20 Dec 2026): the file and a second one beside it, written one after the other and each on the card before the next. A file damaged by a power cut is read from the second, so the players, the
// parent PIN and who is a child are all still there and nobody is locked out. With both gone nothing is written over them
const good = f => !!f && Array.isArray(f.list) && f.list.length > 0, parse = F => { try { const f = JSON.parse(readFileSync(F, 'utf8')); return good(f) ? f : null; } catch { return null; } };
const read = st => parse(fileOf(st)) || parse(fileOf(st) + '.good');
/** a child lives here and neither copy can be read: the players are not known, so everyone counts as the child until a grown-up sets the card up again (the desktop app's card settings: BOOT/r36-setup.json) */
export const lost = st => { const F = fileOf(st); return !read(st) && (existsSync(F + '.haskid') || (() => { try { return /"kid":\s*true/.test(readFileSync(F, 'utf8')); } catch { return false; } })()); };
const put = (F, s) => { const h = openSync(F + '.new', 'w', 0o600); try { writeFileSync(h, s); fsyncSync(h); } finally { closeSync(h); } renameSync(F + '.new', F); };
export function load(st) { const f = read(st) || {};
  // (a file from before 23 Dec 2026 may also hold a daily limit, play time and extra minutes: taken out, read by nobody, and gone from the file with the next change)
  const list = Array.isArray(f.list) && f.list.length ? f.list.map(({limit, ...p}) => p) : [first()];
  return {list, active: list.some(p => p.id === f.active) ? f.active : list[0].id, pin: f.pin || null, told: !!f.told}; }
export function save(st, d) { const F = fileOf(st);
  mkdirSync(path.dirname(F), {recursive: true}); const s = JSON.stringify({list: d.list, active: d.active, pin: d.pin || null, told: !!d.told}, null, 1); put(F, s); put(F + '.good', s);
  const K = F + '.haskid'; try { if (d.list.some(p => p.kid)) { if (!existsSync(K)) writeFileSync(K, '1'); } else if (existsSync(K)) unlinkSync(K); } catch {} }   // (a child lives here: still known when the file itself cannot be read)
// ---- WHO IS PLAYING, decided here and nowhere else (20 Dec 2026). The menu, the launcher, every game's start, the store service and Settings ask isKid or kidModeOn below.
// With several profiles the console asks at each switch-on; until somebody is chosen nobody is known, and on a console with a child's profile everyone then counts as the child. The
// choice is noted beside the saved one, with this switch-on's own number, so yesterday's or a power cut's never counts, nor one that does not match what the file says.
const BOOT = (() => { try { return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() || 'here'; } catch { return 'here'; } })();
// (who plays, and that a parent gave the PIN, are marks a game must not write: on a console whose launcher has made this folder they are kept in it, and the fence hides it from games. A mark lying in the open /run then counts for nothing)
export const MARKS = path.join(process.env.R36_DOOR_RUN || '/run', 'r36-marks'); const mark = n => path.join(existsSync(MARKS) ? MARKS : '/run', n);
const pickFiles = st => process.env.ULTRA_PICKED ? [process.env.ULTRA_PICKED] : [mark('ultra-profile-picked'), path.join(st, '.picked')], word = f => { try { return readFileSync(f, 'utf8').trim().split(' '); } catch { return []; } };
const picked = st => { for (const f of pickFiles(st)) { const [b, id] = word(f); if (b === BOOT && id) return id; } return ''; };
/** the note itself, for a copy of the state folder made for a game (ultra_game_door.mjs) */
export const pickWord = id => BOOT + ' ' + id + '\n';
const notePick = (st, id) => { for (const f of pickFiles(st)) try { writeFileSync(f, BOOT + ' ' + id + '\n'); return true; } catch {} return false; };
/** {id, kid, known, due, kids}: the profile that counts as playing, whether it is a child's, whether that is certain, whether the question is still to be asked, whether a child lives here */
export function who(st) { const gone = lost(st);
  const d = load(st), p = d.list.find(x => x.id === d.active) || d.list[0], kids = gone || d.list.some(x => x.kid), due = d.list.length > 1 && picked(st) !== p.id;
  return {id: p.id, kid: !!p.kid, known: !gone && !(due && kids), due, kids}; }
/** is this game NOT for a child: the one age rule every start asks. c: its own ultra-game.json; dir: its folder; st: the state folder. What the Store says about it (kept beside the game when it came) counts
 *  too, and the stricter of the two wins. A game from the Store, a share or a friend that says nothing of its age is not for a child until a grown-up has opened it once; a home-made one, put on by card, cable
 *  or the owner's own account, is. */
export const shutFor = (c, dir = '', st = '') => { const m = c || {}, no = x => x.kidSafe !== true && (x.kidSafe === false || /teen|mature/i.test(String(x.rating || ''))), says = x => typeof x.kidSafe === 'boolean' || !!x.rating;
  if (no(m)) return true; let o = null; if (dir) try { o = JSON.parse(readFileSync(path.join(dir, '.ultra-store.json'), 'utf8')); } catch { return existsSync(path.join(dir, '.ultra-store.json')) && !says(m) && !openedOnce(st, dir); }
  if (!o || o.from === 'mine') return false; const r = o.rated || {}; if (no(r)) return true; return !says(m) && !says(r) && !openedOnce(st, dir); };
const openedFile = st => path.join(st, '_opened.json'), openedList = st => { try { const l = JSON.parse(readFileSync(openedFile(st), 'utf8')).ids; return Array.isArray(l) ? l : []; } catch { return []; } };
const openedOnce = (st, dir) => !!st && openedList(st).includes(path.basename(dir));
/** a grown-up opened it: noted once, only for a game that says nothing of its age */
export const grownupOpened = (st, c, dir) => { const id = path.basename(dir), l = openedList(st); if (l.includes(id) || !shutFor(c, dir, st) || !shutFor({}, dir, st) || shutFor(c)) return false; let r = {}; try { r = JSON.parse(readFileSync(path.join(dir, '.ultra-store.json'), 'utf8')).rated || {}; } catch {} if (shutFor(r)) return false; put(openedFile(st), JSON.stringify({ids: [...l, id]})); return true; };
// A PARENT'S PIN opens Settings on a child's profile: what is done there is the parent's. The store service lets it through while Settings is open, ten minutes at most
const passFiles = st => process.env.ULTRA_PICKED ? [path.join(st, '.parent')] : [mark('ultra-parent'), path.join(st, '.parent')];
export const parentPass = (st, on) => { for (const f of passFiles(st)) try { if (on) { writeFileSync(f, BOOT + ' ' + (Date.now() + 600e3)); return; } if (existsSync(f)) unlinkSync(f); } catch {} };
const passed = st => passFiles(st).some(f => { const [b, t] = word(f); return b === BOOT && +t > Date.now() && +t < Date.now() + 601e3; });
/** may whoever is playing change what is on this console (add, update, remove)? Each door of the store service asks this itself, whatever the screen showed */
export const mayChange = (st, setting = null) => !kidModeOn({st, setting}) || passed(st);
const change = (st, fn) => { const d = load(st), r = fn(d); if (!lost(st)) save(st, d); return r; };
export const active = st => { const d = load(st); return d.list.find(p => p.id === d.active); };
/** THE saves root on the games drive, the one constant every reader uses (ultra-run.mjs, Settings > Saves, cloud saves; the shop demo's
 *  overlay in ultra-run-console.sh and home.sh's move use the same /games/Saves default); null off a console, where state/ holds the saves */
export const SAVES_ROOT = process.env.ULTRA_SAVES_ROOT || (existsSync('/games') ? '/games/Saves' : null);
/** where a profile's game saves live: SAVES_ROOT/main for the first profile, SAVES_ROOT/<id> for the others */
export function savesRoot(st, p = active(st)) { const d = load(st), main = !p || (typeof p.main === 'boolean' ? p.main : d.list[0].id === p.id);   // (main: said in the copy a fenced game sees, which holds only who plays)
  return SAVES_ROOT ? path.join(SAVES_ROOT, main ? 'main' : p.id) : main ? st : path.join(st, 'profiles', p.id); }
export const isKid = st => { const w = who(st); return w.kid || (!w.known && w.kids); };
/** the Store's rule for a kid profile (PLATFORM.md sec. 2): rated everyone or everyone10 and marked kidSafe; unrated never */
export const kidOk = g => !!g && KIDRATINGS.includes(g.rating) && !!g.kidSafe;
/** KID MODE, the one rule (0.3.2, 16 Dec 2026; the home menu asks it): OFF by default on every console. On from the active profile
 *  being a kid profile (Settings > Profiles, behind the Parents PIN), or the first start's "Who's playing?" Kids / Settings > Kid mode
 *  (setting access.kid 'on'). Never from the console model: it takes no device at all (it was "every R36S", 3140e9e2, and a public
 *  R36S card hid BLACKLINE). query '1' / '0' (?kid=) overrides, for tests. */
export function kidModeOn({query = null, setting = null, st, drawn = false} = {}) {
  if (query === '1' || query === '0') return query === '1';
  if (setting === 'on') return true;
  // (drawn: for the menu's own look, which is kept dark until somebody is chosen: the profile it is drawn for, so choosing that one needs no new start)
  if (drawn && st) { const w = who(st); if (w.due) return w.kid; }
  try { return !!st && isKid(st); } catch { return true; } }

/** THE LINK ANSWER (Brief 1, system-design 5.10): the website's pair/poll answers {profile: 'kid', kid} when a parent linked this console
 *  for their child (kid: the picked id, or {id, name}). This console then plays as that child's kid profile: the kid rating (kidOk) and
 *  Play with nearby only (ultra_people nearbyOnly), kept in profiles.json like any profile switch. Found again by the kid's id, else
 *  made. An answer without profile 'kid' changes nothing. -> the active profile, or null */
export function fromLink(st, ans, acctFile) { if (!ans || ans.profile !== 'kid') return null;
  const k = ans.kid && typeof ans.kid === 'object' ? ans.kid : {id: ans.kid, name: ans.kid}, link = String(k.id || k.name || '').slice(0, 64);
  const name = String(k.name || k.id || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 12) || 'KID';
  const d = load(st); let p = link ? d.list.find(x => x.link === link) : null;
  if (!p) { p = {id: 'k' + randomBytes(3).toString('hex'), name, colour: COLOURS[d.list.length % COLOURS.length], kid: true, link}; d.list.push(p); save(st, d); }
  else if (!p.kid) change(st, x => { x.list.find(q => q.id === p.id).kid = true; });
  choose(st, p.id, acctFile); return active(st); }

// ---- the account link: _account.json holds the device token and the player now playing; each profile keeps its own player ----
const ACCT = ['player', 'profileName', 'relay'];
function swapAccount(acctFile, from, to) { let a = {}; try { a = JSON.parse(readFileSync(acctFile, 'utf8')); } catch { if (!to.account) return; }
  from.account = Object.fromEntries(ACCT.filter(k => a[k] != null).map(k => [k, a[k]])); for (const k of ACCT) delete a[k]; Object.assign(a, to.account || {});
  writeFileSync(acctFile + '.new', JSON.stringify(a), {mode: 0o600}); renameSync(acctFile + '.new', acctFile); }
export function activate(st, id, acctFile = process.env.ULTRA_ACCOUNT_FILE || path.join(st, '_account.json')) {
  return change(st, d => { const from = d.list.find(p => p.id === d.active), to = d.list.find(p => p.id === id); if (!to || from === to) return to;
    try { swapAccount(acctFile, from, to); } catch {} d.active = id; return to; }); }
/** somebody was chosen: at switch-on, or playing as them in Settings. Saved first, then noted for this switch-on, then the menu is told (games/_home/home.mjs: it starts again as them) */
// A GROWN-UP'S PROFILE IS CHOSEN WITH THE PIN (20 Dec 2026), where a PIN is set and a child's profile exists: at "Who's playing?" and at playing as them. Without it a child could pick the parent and every other lock
// was for show. Not asked of a grown-up who is already playing, nor in Settings just opened with the PIN. The choice itself refuses, so no screen can forget to ask: null unless {proved: true}
export const behindPin = (st, id) => { const d = load(st), to = d.list.find(p => p.id === id); return !!to && !to.kid && !!d.pin && d.list.some(p => p.kid); };
export const asksPin = (st, id) => { if (!behindPin(st, id)) return false; const w = who(st); return !(w.known && !w.due && !w.kid) && !passed(st); };
// ASLEEP: up to five minutes and the same grown-up carries on; longer, and who is playing is asked again (the game that was on stays on: the question waits in the menu, and Settings asks for the PIN)
const REST = 300, upNow = () => { try { return +readFileSync('/proc/uptime', 'utf8').split(' ')[0]; } catch { return Date.now() / 1000; } }; let sleptAt = 0;   // (the kernel's own count: it goes on while asleep, and no clock setting moves it)
export const slept = (at = upNow()) => { sleptAt = at; };
export const woke = (st, now = upNow()) => { const s = sleptAt ? now - sleptAt : 0; sleptAt = 0; if (s <= REST) return false; const d = load(st), w = who(st); if (w.kid || w.due || !d.pin || !w.kids) return false; for (const f of pickFiles(st)) try { if (existsSync(f)) unlinkSync(f); } catch {} return true; };
export function choose(st, id, acctFile, {proved = false} = {}) { if (!proved && asksPin(st, id)) return null; const was = load(st).active, p = acctFile ? activate(st, id, acctFile) : activate(st, id); if (!p) return p; notePick(st, id); if (globalThis.ultraWhoPicked) globalThis.ultraWhoPicked(id, was !== id); return p; }

// ---- the PIN: 4 to 8 digits, on every screen that takes one and in the card's setup file ----
export const PINMAX = 8, pinGood = v => /^\d{4,8}$/.test(String(v));
export const hasPin = st => !!load(st).pin;
export const pinOk = (st, pin) => { const p = load(st).pin; return !!p && hash(String(pin), p.salt) === p.hash; };
// WRONG PINS: two tries at once, then a wait that grows to a minute at most, kept on the card so switching off does not end it. Never shut for good
const WAITS = [0, 0, 5, 15, 30, 60], triesFile = st => fileOf(st) + '.tries', tries = st => { try { const x = JSON.parse(readFileSync(triesFile(st), 'utf8')); return {n: Math.max(0, +x.n || 0), at: +x.at || 0}; } catch { return {n: 0, at: 0}; } };
const keepTries = (st, x) => { try { put(triesFile(st), JSON.stringify(x)); } catch {} };
/** seconds until the next try (0: now). A clock that went back starts the same wait again, never a longer one */
export const pinWait = (st, now = Date.now()) => { const x = tries(st), w = x.n ? WAITS[Math.min(x.n, WAITS.length - 1)] : 0; if (!w) return 0; if (now < x.at) { keepTries(st, {n: x.n, at: now}); return w; } return Math.max(0, Math.ceil(w - (now - x.at) / 1000)); };
/** one try, on every screen that takes the PIN -> {ok, wait} */
export const tryPin = (st, pin, now = Date.now()) => { const w = pinWait(st, now); if (w) return {ok: false, wait: w}; if (pinOk(st, pin)) { if (tries(st).n) keepTries(st, {n: 0, at: 0}); return {ok: true, wait: 0}; } keepTries(st, {n: tries(st).n + 1, at: now}); return {ok: false, wait: pinWait(st, now)}; };
export const setPin = (st, pin) => change(st, d => { const salt = randomBytes(8).toString('hex'); d.pin = {salt, hash: hash(pin, salt)}; });
// THE STARTING PIN (24 Dec 2026, "set the pin as 0000 for now and default"): whoever turns Kid mode on, or makes a child's profile, where no PIN is set gets this one, so Kid mode never stands open.
// A PIN that is there is never replaced. True when it was set now. While it is still this one, Parents says so
export const STARTPIN = '0000';
export const startPin = st => { if (lost(st) || hasPin(st)) return false; setPin(st, STARTPIN); return true; };

// (inside the fence a game's program has no PIN to look at: the store service is asked, ultra_door_client.mjs. Who plays, and the PIN itself, are then changed from the home menu)
let proof = null; export const provePin = f => { proof = f; };

// ---- the Settings sections: Profiles and Parents (main page), and the picker the home menu shows at start ----
export function sections(k) {
  const st = path.join(k.HERE, 'state'), L = () => load(st);
  const askPin = async title => { if (!hasPin(st)) return true; const w0 = pinWait(st); if (w0) { k.toast(t('prof.pinwait', {s: w0}), T.bad); return false; } const v = await k.keyboard({title: title || t('prof.pintitle'), value: '', max: PINMAX, mode: '123', secret: true}); if (v == null || v === '') return false;
    const r = proof ? await proof(String(v)) : tryPin(st, v); if (r.ok) return true; k.toast(r.away ? t('Not available just now, try again') : r.wait ? t('prof.wrongwait', {s: r.wait}) : t('prof.wrongpin'), T.bad); return false; };
  // choosing somebody: a grown-up's profile asks for the PIN first; B, or a wrong one, goes back to the list
  const take = async p => { const ask = asksPin(st, p.id); if (ask && !(await askPin(t('prof.pinfor', {name: p.name})))) return false; return !!choose(st, p.id, undefined, {proved: ask}); };
  const edit = (id, fn) => { change(st, d => { const p = d.list.find(x => x.id === id); if (p) fn(p, d); }); k.draw(); };
  const cleanName = v => String(v || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, 12);

  // PROFILES
  const profile = id => () => ({title: t('prof.title1'), rows: () => { const d = L(), p = d.list.find(x => x.id === id); if (!p) return [k.action(t('prof.back'), () => k.back())]; const main = d.list[0].id === id;
    return [k.row(t('prof.name'), {val: () => p.name, act: () => k.keyboard({title: t('prof.nametitle'), value: p.name, max: 12, mode: 'upper'}).then(v => { v = cleanName(v); if (v) edit(id, q => { q.name = v; }); })}),
      k.row(t('prof.colour'), {val: () => t('prof.leftright'), step: s => edit(id, q => { q.colour = COLOURS[(COLOURS.indexOf(q.colour) + s + COLOURS.length) % COLOURS.length]; })}),
      k.row(t('prof.kidprofile'), {val: () => p.kid ? t('bt.on') : t('bt.off'), act: async () => { if (!(await askPin())) return; edit(id, q => { q.kid = !q.kid; }); if (load(st).list.find(x => x.id === id)?.kid && startPin(st)) k.toast(t('prof.startpin')); }}),
      d.active === id ? k.info(t('prof.playingnow'), t('prof.yes')) : k.action(t('prof.playas', {name: p.name}), async () => { if (!(await take(p))) return k.draw(); k.toast(t('prof.playingas', {name: p.name})); k.back(); }),
      main ? k.info(t('prof.remove'), t('prof.firststays')) : k.action(t('prof.removename', {name: p.name}), async () => { if (!(await askPin())) return;
        change(st, q => { q.list = q.list.filter(x => x.id !== id); if (q.active === id) q.active = q.list[0].id; }); k.toast(t('prof.removed', {name: p.name})); k.back(); }, 2, t('prof.savesstay'))]; }});
  const profilesPage = () => ({title: t('prof.title'), rows: () => { const d = L();
    return [...d.list.map(p => k.sub(p.name, profile(p.id), () => p.id === d.active ? (p.kid ? t('prof.v.playingkid') : t('prof.v.playing')) : p.kid ? t('prof.v.kid') : '')),
      ...(d.list.length < 6 ? [k.action(t('prof.add'), async () => { const v = cleanName(await k.keyboard({title: t('prof.newname'), value: '', max: 12, mode: 'upper'})); if (!v) return;
        change(st, q => { let n = 2; while (q.list.some(x => x.id === 'p' + n)) n++; q.list.push({id: 'p' + n, name: v, colour: COLOURS[q.list.length % COLOURS.length], kid: false}); }); k.toast(t('prof.added', {name: v})); k.draw(); })] : [])]; }});

  // PARENTS (behind the PIN once one is set)
  const newPin = async () => { const v = await k.keyboard({title: t('prof.newpin'), value: '', max: PINMAX, mode: '123'}); if (v == null) return false; if (!pinGood(v)) { k.toast(t('prof.pin4'), T.bad); return false; } setPin(st, v); k.toast(t('prof.pinsaved')); return true; };
  const parentsPage = () => ({title: t('prof.parentstitle'), rows: () => [
      k.action(hasPin(st) ? t('prof.changepin') : t('prof.setpin'), async () => { if (await newPin()) k.draw(); }), ...(pinOk(st, STARTPIN) ? [k.info(t('prof.startpin'), '')] : [])]});

  // A CHILD'S PROFILE AND NO PIN: said once, to a grown-up, the first time Settings opens
  const noPin = () => ({title: t('prof.nopin'), rows: () => [k.action(t('prof.setpin'), async () => { if (await newPin()) k.back(); }), k.action(t('prof.notnow'), () => k.back()), k.info(t('prof.nopinwhy'), '')]});
  const opened = () => { const d = L(), w = who(st); if (d.pin || d.told || !w.kids || w.kid || !w.known) return; change(st, q => { q.told = true; }); k.push(noPin()); };

  // THE PICKER: the names, one row each; A plays as that one; B does nothing (someone must be chosen)
  const picker = () => ({title: t('prof.who'), noBack: true, rows: () => { const d = L(); return d.list.map(p => k.row(p.name, {id: p.id, val: () => p.kid ? t('prof.v.kid') : '', act: async () => { if (!(await take(p))) return k.draw(); k.toast(t('prof.hello', {name: p.name})); k.close(); }})); }, last: L().active});

  return [{id: 'profiles', under: 'main', page: profilesPage, row: () => proof ? null : k.sub(t('prof.row'), profilesPage, () => (active(st) || {}).name)},
    {id: 'parents', under: 'main', page: parentsPage, row: () => proof ? null : k.row(t('prof.parents'), {val: () => hasPin(st) ? t('prof.pinisset') : '', act: async () => { if (await askPin()) k.push(parentsPage()); }})},
    {id: 'picker', under: null, opened, page: picker, row: () => null,
      // (the Settings door: a kid profile never reaches Settings without the parent PIN. No PIN set yet: Settings stays shut
      // and says to ask a grown-up, who switches to their own profile (the picker always opens) and sets one in Parents)
      // (24 Dec 2026: Kid mode turned on without a child's profile asks for the PIN too, where one is set: before, a child could turn it off again. With none set it opens, as before)
      gate: async page => { const byKid = isKid(st); if (page === 'picker' || !byKid && !(hasPin(st) && kidModeOn({st, setting: k.S && k.S.access && k.S.access.kid}))) return true;
        if (!hasPin(st)) { k.toast(t(lost(st) ? 'prof.lost' : L().list.every(p => p.kid) ? 'prof.onlykid' : 'prof.askparent')); return false;   /* (only children here: no grown-up's profile to choose, so the way in is the card in a computer) */ }
        const ok = await askPin(t('prof.pinsettings')); if (ok) parentPass(st, true); return ok; },
      // (the home menu at start: the picker, once per power-on, only when there is more than one profile)
      // (asked again after any start until somebody HAS chosen: before, asking alone counted as answered)
      startup: () => who(st).due}]; }
