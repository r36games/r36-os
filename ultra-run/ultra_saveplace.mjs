// Checked-against: ultra-run.mjs (STATE, the only folder a game saves in; saveLog, every save that fails), ultra_saves.mjs writer, ultra_system.mjs toast, an R36S on 0.3.11 (25 Dec 2026: the kernel had locked the games drive, "Filesystem has been set read-only").
// A GAME OPENS ALSO WHEN NOTHING CAN BE SAVED. The save folder is made at the start; on a locked drive that stopped every game that had none yet, without a word, and the menu came back. Now such a game plays
// with a folder on the system drive (ASIDE, begun as a copy of its save), and the player is told once. Without that place: a folder in memory, gone when the console is switched off. The console mends the drive as soon as no game is
// open (usb-drive.sh) and when it starts, and what was saved here goes back to it (saves-join.sh locked).
import {setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {mkdirSync, accessSync, constants, existsSync, readdirSync, copyFileSync, utimesSync, statSync, renameSync} from 'node:fs'; import path from 'node:path';
export const FULL = e => /ENOSPC|no space left/i.test(String((e && (e.code || e.message)) || e));
export const LOCKED = e => /EROFS|read-only/i.test(String((e && (e.code || e.message)) || e));
const ASIDE = () => process.env.R36_SAVES_ASIDE || (existsSync('/var/lib/r36') ? '/var/lib/r36/saves-locked' : '');
/** the same game's folder on the system drive: dir is .../Saves/<player>/<game>. Made as a copy of what can still be read there. '' when there is no such place */
export function aside(dir, {root = ASIDE(), log = () => {}} = {}) { const m = /[\\/]Saves[\\/]([^\\/]+)[\\/]([^\\/]+)$/.exec(dir); if (!root || !m) return ''; const to = path.join(root, m[1], m[2]); if (existsSync(to)) return to;
  const copy = (a, b) => { mkdirSync(b, {recursive: true}); let l = []; try { l = readdirSync(a, {withFileTypes: true}); } catch {} for (const e of l) { if (e.name === '.compile-cache') continue; const f = path.join(a, e.name), t = path.join(b, e.name); if (e.isDirectory()) copy(f, t); else if (e.isFile()) try { copyFileSync(f, t); const s = statSync(f); utimesSync(t, s.atime, s.mtime); } catch (x) { log('not copied: ' + e.name + ' (' + x.code + ')'); } } };
  try { const n = to + '.new' + process.pid; copy(dir, n); renameSync(n, to); return to; } catch (e) { log('no place on the system drive either (' + e.code + ')'); return ''; } }
/** where this game saves: {dir, saves}. saves false: nothing it writes stays; aside: on the system drive until the games drive is well */
export function savePlace(dir, {log = () => {}, spare = process.env.R36_NOSAVE || '/run/r36-nosave', root} = {}) { const away = e => { const to = LOCKED(e) ? aside(dir, {log, ...(root !== undefined ? {root} : {})}) : ''; if (to) log('the games drive is locked: saved in ' + to); return to ? {dir: to, saves: true, aside: true} : null; };
  let why; try { mkdirSync(dir, {recursive: true}); } catch (e) { why = e; }
  if (!why) try { accessSync(dir, constants.W_OK); return {dir, saves: true}; } catch (e) { const a = away(e); if (a) return a; log('nothing can be saved in ' + dir + ' (' + e.code + ')'); return {dir, saves: false}; }   /* (its own folder is there: the game goes on from its save) */
  const a = away(why); if (a) return a; const to = path.join(spare, path.basename(dir)); mkdirSync(to, {recursive: true}); log('no save folder ' + dir + ' (' + (why.code || why.message) + '), played from memory: ' + to); return {dir: to, saves: false}; }
/** says it once, as soon as there is something to say it with. say(): true when it was shown */
export function teller(say, {every = 1000, first = 4000} = {}) { let asked = false, t = 0; const go = () => { let ok = false; try { ok = say(); } catch {} if (!ok) { t = setTimeout(go, every); t.unref && t.unref(); } };
  return {cannot: () => { if (asked) return false; asked = true; t = setTimeout(go, first); t.unref && t.unref(); return true; }, end: () => clearTimeout(t)}; }
