// Checked-against: ultra_run_launcher.py /menu (a game's id is its folder), games/blackline/ultra-game.json (id "blackline-public"), a game added over
// Wi-Fi as games/my-blackline-1-9-32-handheld with that same id, settings/profiles.mjs savesRoot (a save is <saves>/<folder>/). 23 Dec 2026.
// ONE GAME, ONE TILE, ONE SAVE. A newer version of a built-in game, added as a folder of its own, takes the built-in one's place: the menu shows the
// newest only, and both play on the built-in one's save. The built-in copy stays on the card as the way back: "Play the built-in version" notes the
// added folder in <state>/_onetile.json as not wanted; a newer one added later takes the place again. Nothing is ever deleted here.
import fs from 'node:fs';
import path from 'node:path';
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const wj = (f, v) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); };
const plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const FOLDER = /^my-(.+?)-(\d+(?:-\d+)+)(?:-handheld)?$/;
export const FILE = '_onetile.json', MARK = '.one-save.json';
/** 1.9.32 against 1.9.4: above 0 when a is newer */
export const newer = (a, b) => { const p = v => String(v || '0').split(/[^0-9]+/).filter(Boolean).map(Number), x = p(a), y = p(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
/** the version of a game folder: its own word for it, else the numbers in the folder's name */
export const versionOf = (id, c) => String((c && c.version) || (FOLDER.exec(id) || [])[2]?.replace(/-/g, '.') || '');
/** which built-in game this added folder is a version of ('' for none). Only an added folder (my-...) can be one, and only with the same name as well as the same id */
export function builtinOf(id, c, cfgOf, ids) { if (!/^my-/.test(id) || !c) return ''; const f = (FOLDER.exec(id) || [])[1] || '', own = String(c.id || '');
  for (const b of ids) { if (b === id || /^my-/.test(b)) continue; if (f !== b && own !== b && own !== b + '-public') continue; const bc = cfgOf(b); if (bc && plain(bc.name || b) === plain(c.name || own)) return b; } return ''; }
/** the menu's list with each game once: the newest version that is wanted. A tile in another's place says so: {builtin, builtinVersion, versionHere} */
export function oneTile(games, cfgOf, notes = {}) { const ids = games.map(g => g.id), off = notes.off || {}, best = new Map(), of = new Map();
  for (const g of games) { const b = builtinOf(g.id, cfgOf(g.id), cfgOf, ids); if (!b) continue; of.set(g.id, b); if (off[g.id]) continue; const v = versionOf(g.id, cfgOf(g.id)), was = best.get(b); if (newer(v, was ? was.v : versionOf(b, cfgOf(b))) > 0) best.set(b, {g, v}); }
  return games.filter(g => of.has(g.id) ? (best.get(of.get(g.id)) || {}).g === g : !best.has(g.id)).map(g => of.has(g.id) ? Object.assign(g, {builtin: of.get(g.id), builtinVersion: versionOf(of.get(g.id), cfgOf(of.get(g.id))), versionHere: versionOf(g.id, cfgOf(g.id))})
    : Object.assign(g, {setAside: Object.keys(off).filter(o => of.get(o) === g.id).pop() || ''})); }
export const notes = state => rj(path.join(state, FILE), {}) || {};
/** go back to the built-in copy (on false), or use the added one again (on true) */
export function useAdded(state, id, on, why = '') { const n = notes(state); n.off = n.off || {}; if (on) delete n.off[id]; else n.off[id] = {at: Date.now(), why}; wj(path.join(state, FILE), n); return n; }
const newest = d => { let t = 0; try { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const f = path.join(d, e.name); t = Math.max(t, e.isDirectory() ? newest(f) : e.name === MARK ? 0 : fs.statSync(f).mtimeMs); } } catch {} return t; };
/** the save folder this game plays on. An added version uses the built-in one's; the first time, that save is copied to state-backups/ and, when the added
 *  copy had already been played on its own and later, its save comes over. If the backup cannot be made nothing is moved and it keeps its own folder */
export function saveFolder(saves, site, id, {now = Date.now(), log = () => {}} = {}) { if (!/^my-/.test(id)) return id; const cfgOf = g => rj(path.join(site, g, 'ultra-game.json')); let ids = []; try { ids = fs.readdirSync(site); } catch {}
  const b = builtinOf(id, cfgOf(id), cfgOf, ids); if (!b) return id; const S = path.join(saves, b), A = path.join(saves, id), M = path.join(S, MARK), done = rj(M, {}) || {}; if (done[id]) return b;
  try { const mine = newest(A), theirs = newest(S); if (theirs) { const to = path.join(saves, 'state-backups', b + '-' + now); fs.cpSync(S, to, {recursive: true}); if (!newest(to)) throw new Error('empty backup'); }
    if (mine > theirs) fs.cpSync(A, S, {recursive: true, force: true}); done[id] = now; wj(M, done); log('one save: ' + id + ' plays on the save of ' + b + (mine > theirs ? ', with its own newer save brought over' : '')); return b; }
  catch (e) { log('one save: ' + id + ' keeps its own (' + e.message + ')'); return id; } }
