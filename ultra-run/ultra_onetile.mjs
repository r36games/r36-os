// Checked-against: ultra_run_launcher.py /menu (a game's id is its folder), games/blackline/ultra-game.json (id "blackline-public"), a game added over
// Wi-Fi as games/my-blackline-1-9-32-handheld with that same id, settings/profiles.mjs savesRoot (a save is <saves>/<folder>/). 23 Dec 2026.
// ONE GAME, ONE TILE, ONE SAVE. A newer version of a built-in game, added as a folder of its own, takes the built-in one's place: the menu shows the
// newest only, and both play on the built-in one's save. The built-in copy stays on the card as the way back: when the newer one did not
// start, "Play the built-in version" notes the added folder and why in <state>/_onetile.json; a newer one added later takes the place again. A note with no reason is
// from the row a game's page had until 0.3.14: with that row gone it would keep an old version for good, so it no longer counts (25 Dec 2026). Nothing is ever deleted here.
import fs from 'node:fs';
import path from 'node:path'; import {swap as putFile} from './ultra_saves.mjs';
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
  for (const g of games) { const b = builtinOf(g.id, cfgOf(g.id), cfgOf, ids); if (!b) continue; of.set(g.id, b); if ((off[g.id] || {}).why) continue; const v = versionOf(g.id, cfgOf(g.id)), was = best.get(b); if (newer(v, was ? was.v : versionOf(b, cfgOf(b))) > 0) best.set(b, {g, v}); }
  return games.filter(g => of.has(g.id) ? (best.get(of.get(g.id)) || {}).g === g : !best.has(g.id)).map(g => of.has(g.id) ? Object.assign(g, {builtin: of.get(g.id), builtinVersion: versionOf(of.get(g.id), cfgOf(of.get(g.id))), versionHere: versionOf(g.id, cfgOf(g.id))}) : g); }
export const notes = state => rj(path.join(state, FILE), {}) || {};
/** go back to the built-in copy (on false), or use the added one again (on true) */
export function useAdded(state, id, on, why = '') { const n = notes(state); n.off = n.off || {}; if (on) delete n.off[id]; else n.off[id] = {at: Date.now(), why}; wj(path.join(state, FILE), n); return n; }
const newest = d => { let t = 0; try { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const f = path.join(d, e.name); t = Math.max(t, e.isDirectory() ? newest(f) : e.name === MARK ? 0 : fs.statSync(f).mtimeMs); } } catch {} return t; };
// A GAME OF THE PERSON'S OWN THAT WAS HERE BEFORE IN A "my-" FOLDER (put on from a computer, or by library_sync.mjs, whose tileId makes the same name) and now stands under its own id: what was saved then must not lie where no game plays on it
// (main's rule, 29 Dec 2026; one of our consoles had such a save). One of the two is empty, both are the same, or one is the beginning of the other: the fuller one, without a word. Otherwise nobody here decides which is worth more: the game goes on
// with the one that was saved LATER (with its own, when the times cannot be believed), the other one goes to the account beside it (cloudApi keep), where the person is asked, as after two consoles that were played apart, and can have it back; the console says
// so once (twoSaves). Until the account has it, it stays whole in the old folder. The two folders change places by three renames, and .two-<id> says how far it came: switched off after any of them, the next start finishes it.
const RUNTIMES = /^(load|sharpness|net|net-session|sessionStorage)\.json$|^localStorage\.json|^\.(one-save|two-saves)\.json/;   // (what the console itself notes beside a save)
const oldName = id => 'my-' + (String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
const isIn = (a, b) => a && typeof a === 'object' ? !!b && typeof b === 'object' && Object.keys(a).every(k => isIn(a[k], b[k])) : Object.is(a, b);
/** what a save folder holds: said {key: value} without the times and the copies the shell makes, raw the same as it was written, files {path: whole path}. null: there is something, and it cannot be read */
function holds(d) { const h = {said: {}, raw: {}, files: {}}; let L = null, any = false; for (const x of ['', '.now', '.new', '.prev']) { const f = path.join(d, 'localStorage.json' + x); if (!fs.existsSync(f)) continue; any = true; const j = rj(f); if (j && typeof j === 'object' && !Array.isArray(j)) { L = j; break; } } if (any && !L) return null;
  for (const [k, v] of Object.entries(L || {})) { if (/-(bak|synced)$/.test(k)) continue; h.raw[k] = v; let w = v; try { w = JSON.parse(v); } catch {} if (w && typeof w === 'object' && !Array.isArray(w)) { if (w._r36) { const {_r36, ...own} = w; w = own; } else if ('at' in w && 'data' in w) w = {v: w.v, data: w.data}; } h.said[k] = w; }
  const walk = (p, r) => { let l = []; try { l = fs.readdirSync(p, {withFileTypes: true}); } catch {} for (const e of l) { const q = r ? r + '/' + e.name : e.name; if (!r && RUNTIMES.test(e.name)) continue; if (e.isDirectory()) walk(path.join(p, e.name), q); else h.files[q] = path.join(p, e.name); } }; walk(d, ''); h.none = !Object.keys(h.said).length && !Object.keys(h.files).length;
  h.all = L || {}; h.synced = Object.keys(L || {}).filter(k => k.endsWith('-synced')).map(k => k.slice(0, -7)); return h; }
/** the save as the account keeps it: the shell's one string. '' for a game that has none (it never sends a save) */
const shellKeys = h => Object.keys(h.raw).filter(k => { const v = String(h.raw[k]); return /^\{/.test(v) && (/"_r36":/.test(v) || 'data' in (h.said[k] || {}) && /"at":/.test(v)); });
const shells = h => { const l = shellKeys(h), s = l.filter(k => h.synced.includes(k)), k = s.length === 1 ? s[0] : l.length === 1 ? l[0] : ''; return k ? String(h.raw[k]) : ''; };
/** when it was last saved: the time the shell wrote into it, else that of its files (never of what the console notes beside them) */
const savedAt = (d, h) => { let t = 0; for (const k of shellKeys(h)) { const w = JSON.parse(h.raw[k]); t = Math.max(t, +(w._r36 ? w._r36.at : w.at) || 0); } if (t) return t; for (const f of [path.join(d, 'localStorage.json'), ...Object.values(h.files)]) try { t = Math.max(t, fs.statSync(f).mtimeMs); } catch {} return t; };
const FIRST = Date.UTC(2026, 0, 1), fair = (t, now) => t > FIRST && t < now + 864e5;   // (a console whose clock stood wrong: before there was one of ours, or tomorrow)
/** the old save of this game, when no game stands on it any more: null, or {old, from, to, how: 'mine' (the game's own holds all of it), 'old' (the old one is the fuller), 'two' (they differ: data is what the account can keep)} */
export function oldSave(saves, site, id) { if (/^my-/.test(id)) return null; const old = oldName(id), from = path.join(saves, old), to = path.join(saves, id); if (!fs.existsSync(from) || fs.existsSync(path.join(site, old)) || !fs.existsSync(path.join(site, id))) return null;
  const o = {old, from, to}, A = holds(from), S = holds(to); if (!A || !S) return {...o, how: 'two', data: ''}; if (A.none) return {...o, how: 'mine'}; if (S.none) return {...o, how: 'old'};
  const same = (x, y) => fs.readFileSync(x).equals(fs.readFileSync(y)), apart = Object.keys(A.files).some(f => S.files[f] && !same(A.files[f], S.files[f])); if (!apart && isIn(A.said, S.said)) return {...o, how: 'mine'}; if (!apart && isIn(S.said, A.said)) return {...o, how: 'old'}; return {...o, how: 'two', data: shells(A), at: savedAt(from, A), own: savedAt(to, S)}; }
const aside = (saves, o, now) => { fs.mkdirSync(path.join(saves, 'state-backups'), {recursive: true}); fs.renameSync(o.from, path.join(saves, 'state-backups', o.old + '-' + now)); };
const TWO = '.two-saves.json', put = (f, v) => putFile(f, typeof v === 'string' ? v : JSON.stringify(v)), onCard = d => { try { const h = fs.openSync(d, 'r'); try { fs.fsyncSync(h); } finally { fs.closeSync(h); } } catch {} };
/** the two folders change places. Each step is one rename, so each of the two is whole at every moment, and what is there says which step is next */
function change(saves, o) { const S = path.join(saves, '.two-' + path.basename(o.to)), go = (a, b) => { fs.renameSync(a, b); onCard(saves); }; if (!fs.existsSync(S) && fs.existsSync(o.from) && fs.existsSync(o.to)) go(o.to, S);
  if (!fs.existsSync(o.to) && fs.existsSync(o.from)) go(o.from, o.to); if (fs.existsSync(S) && fs.existsSync(o.to) && !fs.existsSync(o.from)) go(S, o.from); }
const unfinished = (saves, id) => { const o = {from: path.join(saves, oldName(id)), to: path.join(saves, id)}; if (fs.existsSync(path.join(saves, '.two-' + id))) change(saves, o); };
/** the old folder's save becomes the one in use. Its shell must send it to the account again (the mark of what was sent was made under the other name: with it the shell would take the account's over it) */
function takeOld(saves, o, now) { const h = holds(o.from), l = shellKeys(h); if (l.length) put(path.join(o.from, 'localStorage.json'), {...h.all, ...Object.fromEntries(l.map(k => [k + '-synced', 'not yet']))}); put(path.join(o.from, TWO), {at: now, from: o.old}); change(saves, o); }
/** at the start of the game. true when the old one came over */
export function bringAlong(saves, site, id, {now = Date.now(), log = () => {}} = {}) { let o = null; try { unfinished(saves, id); o = oldSave(saves, site, id); if (!o) return false; let old = false;
    if (o.how === 'old' || o.how === 'two' && o.at && !fs.existsSync(path.join(o.to, TWO))) { old = o.how === 'old' || fs.existsSync(path.join(o.from, TWO)) || fair(o.at, now) && fair(o.own, now) && o.at > o.own;
      if (old) takeOld(saves, o, now); else put(path.join(o.to, TWO), {at: now, from: ''}); if (o.how === 'two') log('one save: ' + id + ' had two that differ and plays on with ' + (old ? 'the later one, of ' + o.old : 'its own') + '; the other one stays, the account is given it at a sync'); }
    if (o.how === 'two') return old; if (old) { if (!fs.existsSync(o.from)) { log('one save: ' + id + ' plays on with the save of ' + o.old); return true; } }
    for (const [f, x] of Object.entries((holds(o.from) || {files: {}}).files)) { const t = path.join(o.to, f); if (!fs.existsSync(t)) { fs.mkdirSync(path.dirname(t), {recursive: true}); fs.copyFileSync(x, t + '.new'); fs.renameSync(t + '.new', t); } }
    aside(saves, o, now); log('one save: ' + id + (old ? ' plays on with the save of ' + o.old : ' already holds all of ' + o.old)); return old; }
  catch (e) { log('one save: ' + (o ? o.old : id) + ' stays where it is (' + e.message + ')'); return false; } }
/** at a sync, no game on: the other one of two that differ goes to the account. give(game, data, at) -> true when the account has it beside the one in use. Each is given once: it is out of the old place then. No account, no internet, Kids on, or a save the
 *  account cannot keep: nothing is moved. inUse(game) -> the save the account has in use: one that was given and is in use there now was chosen, so the console says nothing any more. -> how many were given */
const NOTE = saves => path.join(saves, '_twosaves.json'), told = saves => rj(NOTE(saves), {}) || {}, sumOf = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return s.length + '-' + h.toString(16); };
export async function giveOld({saves, site, ids, give, inUse = null, now = Date.now, log = () => {}}) { let n = 0; for (const id of ids) { let o = null; try { const N = told(saves)[id]; if (N && inUse) { const d = await inUse(id); if (typeof d === 'string' && sumOf(d) === N.sum) toldTwo(saves, id); }
      o = oldSave(saves, site, id); if (!o || o.how !== 'two' || !o.data || fs.existsSync(path.join(o.from, TWO)) || !fs.existsSync(path.join(o.to, TWO)) || !(await give(id, o.data, o.at))) continue; const again = oldSave(saves, site, id); if (!again || again.data !== o.data) continue;
      put(NOTE(saves), {...told(saves), [id]: {at: now(), sum: sumOf(o.data)}}); aside(saves, o, now()); n++; log('one save: the account has both saves of ' + id); }
    catch (e) { log('one save: ' + (o ? o.old : id) + ' stays where it is (' + e.message + ')'); } } return n; }
/** is there a choice to make in the account that the console has not said yet? And: it is said (or made) */
export const twoSaves = (saves, id) => !!told(saves)[id];
export function toldTwo(saves, id) { const {[id]: gone, ...rest} = told(saves); if (gone) put(NOTE(saves), rest); }
/** the save folder this game plays on. An added version uses the built-in one's; the first time, that save is copied to state-backups/ and, when the added
 *  copy had already been played on its own and later, its save comes over. If the backup cannot be made nothing is moved and it keeps its own folder */
export function saveFolder(saves, site, id, {now = Date.now(), log = () => {}} = {}) { if (!/^my-/.test(id)) { bringAlong(saves, site, id, {now, log}); return id; } const cfgOf = g => rj(path.join(site, g, 'ultra-game.json')); let ids = []; try { ids = fs.readdirSync(site); } catch {}
  const b = builtinOf(id, cfgOf(id), cfgOf, ids); if (!b) return id; const S = path.join(saves, b), A = path.join(saves, id), M = path.join(S, MARK), done = rj(M, {}) || {}; if (done[id]) return b;
  try { const mine = newest(A), theirs = newest(S); if (theirs) { const to = path.join(saves, 'state-backups', b + '-' + now); fs.cpSync(S, to, {recursive: true}); if (!newest(to)) throw new Error('empty backup'); }
    if (mine > theirs) fs.cpSync(A, S, {recursive: true, force: true}); done[id] = now; wj(M, done); log('one save: ' + id + ' plays on the save of ' + b + (mine > theirs ? ', with its own newer save brought over' : '')); return b; }
  catch (e) { log('one save: ' + id + ' keeps its own (' + e.message + ')'); return id; } }
