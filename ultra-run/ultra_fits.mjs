// Checked-against: ultra_store_client.mjs (systemGames, keep, isUpdate), r36os import-games.mjs and link.mjs (the other ways in), ultra_room.mjs (the same shape: one rule for every way a game gets onto the
// console), setup.sh (memory: the kernel's own, and swap in RAM). 24 Dec 2026.
// MAY THIS GAME GO ON THIS CONSOLE: the memory it needs against the memory there. A game's ultra-game.json (and its signed Store package) may say memoryMB: the most it held in the full check, in MB, one number, or one
// for each kind of console ({"r36s": 856, "r36-ultra": 600}: the screen and the graphics memory differ). One that says nothing counts at what we measured ourselves (game-memory.json). One that says nothing and was never
// measured is not held back, and known is false: every screen then says it was not checked, never that it is fine.
import fs from 'node:fs';
const rd = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
/** the games every console comes with. They stand on each one by themselves, so the account's list need not hold them */
export const BUILTIN = new Set(['blackline']);
/** the console's own programs: no game takes their place and no update of games touches them */
export const SYSTEM = new Set(['_home', 'store', 'studio', 'ultra-settings', 'art', 'together', 'connect']);
export const isSystem = id => SYSTEM.has(String(id)) || /^_/.test(String(id));
// what the system, the menu and the background services hold beside a game, in MB. Measured on an R36S (24 Dec 2026): 977 MB in all, 709 to 750 free with the menu up; its BLACKLINE 1.9.19 (727 at most) runs, 1.9.30 (769 to 856) does not
export const SYSTEM_MB = 240;
/** the memory a game can have here, in MB; null when it is not known (not a console: nothing is held back) */
export function memoryThere() { const set = process.env.ULTRA_GAME_MEMORY_MB; if (set !== undefined) return set === '' ? null : +set; if (!fs.existsSync('/etc/r36/version')) return null;
  const kb = +((/^MemTotal:\s+(\d+)/m.exec(rd('/proc/meminfo')) || [])[1] || 0); return kb ? Math.floor(kb / 1024) - SYSTEM_MB : null; }
const model = () => { if (process.env.ULTRA_GAME_CONSOLE) return process.env.ULTRA_GAME_CONSOLE; try { return JSON.parse(rd('/etc/r36/device.json')).id || ''; } catch { return ''; } };
const num = n => { n = +n; return n > 0 && Number.isFinite(n) ? n : 0; };
const MEASURED = (() => { try { return JSON.parse(fs.readFileSync(new URL('./game-memory.json', import.meta.url), 'utf8')); } catch { return {}; } })();
// A FIGURE COUNTS ONLY ON THE CONSOLE IT WAS MEASURED ON (24 Dec 2026: the R36S's 856 MB for BLACKLINE kept it off the Ultra, where it runs). A plain number in game-memory.json is the R36S's; {"r36s": 856, "r36-ultra": 500} has one for each.
// Another console's figure never holds a game back: known is then false (the screens say it was not checked here) and elsewhere is that figure. A console that does not say what it is counts as an R36S
const here = (v, on) => v && typeof v === 'object' ? num(v[on || 'r36s']) : !on || on === 'r36s' ? num(v) : 0;
const later = (a, b) => String(a).localeCompare(String(b), 'en', {numeric: true});
/** what we measured for this version ourselves; for one between two measured ones the larger, for one after the last (or before the first) that one's: a version nobody measured is not taken to need less. 0: never measured */
export function measuredMB(id, version, table = MEASURED, on = model()) { const all = (table.games || {})[(table.same || {})[id] || id]; if (!all) return 0; const g = Object.fromEntries(Object.entries(all).map(([v, n]) => [v, here(n, on)]).filter(([, n]) => n)); if (!Object.keys(g).length) return 0; if (g[version]) return num(g[version]); const vs = Object.keys(g).sort(later);
  if (!version) return Math.max(...vs.map(v => num(g[v]))); const under = vs.filter(v => later(v, version) < 0).pop(), over = vs.find(v => later(v, version) > 0); return Math.max(num(g[under]), num(g[over])); }
/** the memory a game needs on this console, in MB: its own word, else our measure; 0: not known */
export function memoryNeeded(c, id = model()) { const m = c && c.memoryMB; return num(m && typeof m === 'object' ? m[id] : m) || (c ? measuredMB(c.id, c.version, MEASURED, id) : 0); }
/** c: a game's ultra-game.json, its Store entry or its signed package (id and version count when it does not state its need) -> {ok, need, there, known, elsewhere: MB on an R36S when nothing is known for this console} */
export function fits(c, there = memoryThere()) { const need = memoryNeeded(c); return {ok: !need || there == null || need <= there, need, there, known: !!need || there == null, elsewhere: need || !c ? 0 : measuredMB(c.id, c.version, MEASURED, 'r36s')}; }
