// Checked-against: home.mjs (the only user), one-look/ONE-LOOK.md rules 1 to 6, docs/R36-RULINGS.md (BLACKLINE is always the featured game), kit/shell/one-look.mjs (PLACE_IDS). 24 Dec 2026.
// WHAT THE CONSOLE'S SCREENS SAY, with no drawing and no asking: which games in which order, each once, and what a game's one page offers.
/** the console's places: the shared list without Builder and Assets, which are for a computer or a phone (. A child's has no Account either */
export const placesFor = kid => PLACE_IDS.filter(id => !['builder', 'assets', ...(kid ? ['account'] : [])].includes(id));
/** a game's controls as short rows, one control each: [['A', 'Jump'], ...]. A list is one already; words are taken apart where every piece starts with a control
 *  ("Stick grip: left stick steers, A gas. Classic grip: ..." gives a heading row ['', 'Stick grip'] and its controls), else they stay one row of words */
const PAD = /^((?:left |right )?stick(?: up| down| click)?|d-?pad(?: up and down| left and right| up| down)?|start|select|[abxy]|[lr][123])((?: or (?:left |right )?(?:stick|d-?pad|start|select|[abxy]|[lr][123]))*)\s+(?:is |the |to )*(.+)$/i;
export function controlRows(c) { if (Array.isArray(c)) return c; if (!c) return []; const out = [], cap = s => s[0].toUpperCase() + s.slice(1);
  for (const part of String(c).replace(/ up is ([^,.;]+?) and down is /gi, (m, a, at, all) => { const k = /((?:left |right )?stick|d-?pad)$/i.exec(all.slice(0, at)); return k ? ' up is ' + a + ', ' + k[1] + ' down is ' : m; }).split(/\.\s+|\.$/).filter(Boolean)) {
    const h = /^([^:,]{3,24}):\s*/.exec(part); if (h) out.push(['', h[1]]);
    for (const p of part.slice(h ? h[0].length : 0).split(/\s*(?:[,;\u00b7\u2022])\s*(?![^(]*\))/).filter(Boolean)) { const m = PAD.exec(p.trim()); if (!m) return [['', String(c)]]; out.push([cap(m[1]) + m[2], cap(m[3].replace(/\s*\([^)]*\)$/, ''))]); } }
  return out; }
export {title} from '../../kit/shell/names.mjs';
import {PLACE_IDS} from '../../kit/shell/one-look.mjs';
export const key = g => g.builtin || g.id;
const isBlackline = g => key(g) === 'blackline' || /^blackline$/i.test(g.name || '');
/** the Games page: [{feature}, {title, games}, ...]. A game is in the first list it belongs to and in no other */
export function shelves(list, {stats = {}, now = Date.now(), kinds = [], shelf = false} = {}) { const out = [], used = new Set(), last = g => (stats[key(g)] || {}).last || 0, add = (t, l, min = 1) => { l = l.filter(g => !used.has(g.id)); if (l.length < min) return; l.forEach(g => used.add(g.id)); out.push({title: t, games: l}); };
  const order = (a, b) => (a.status === 'in-progress') - (b.status === 'in-progress') || (a.order ?? 100) - (b.order ?? 100) || a.name.localeCompare(b.name);
  const f = !shelf && (list.find(g => isBlackline(g) && !g.storeOnly) || list.find(isBlackline)); if (f) { used.add(f.id); out.push({feature: f}); }
  add('My games', list.filter(g => g.mine).sort((a, b) => last(b) - last(a)));   /* (straight under BLACKLINE and all of them, the ones just played too: "cant find my games", 24 Dec 2026) */
  add('Keep playing', list.filter(g => last(g) && now - last(g) < 2592e6 && !g.storeOnly).sort((a, b) => last(b) - last(a)).slice(0, 4));
  add('Shared with you', list.filter(g => g.sharedBy));
  add('Popular', list.filter(g => g.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 8)); add('New', list.filter(g => g.isNew || g.latest).sort((a, b) => !!b.latest - !!a.latest || order(a, b)).slice(0, 8));
  const rest = list.slice().sort(order); for (const [k, name] of kinds) add(name, rest.filter(g => (g.cats || [])[0] === k), 3); add(out.length > 1 || f ? 'More games' : 'Games', rest); return out; }
/** search: every word somewhere in the game's name, kind or line; a name first */
export const find = (list, q, words = g => g.name) => { const w = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean); return w.length ? list.filter(g => { const t = (' ' + words(g)).toLowerCase(), n = g.name.toLowerCase(); return w.every(x => n.includes(x) || t.includes(' ' + x)); }).sort((a, b) => b.name.toLowerCase().includes(w[0]) - a.name.toLowerCase().includes(w[0]) || a.name.localeCompare(b.name)) : []; };
// WHAT A GAME'S BUTTON SHOWS, on its tile, on the big picture, on its page and under A: worked out here and nowhere else (24 Dec 2026). Two rules, walked through every state by model.test.mjs: a button that shows does
// what it says, and where there is none a line says why. The app on a computer has the same in its src/says.rs.
/** what a press on a game does: play it, add it first, open where the room is, try again, or nothing yet (its page says why) */
export const press = (g, {kid = false} = {}) => g.removing ? 'wait' : g.sync === 'full' ? (kid ? 'wait' : 'room') : g.sync === 'failed' ? (kid ? 'wait' : 'retry') : g.sync ? 'wait' : g.noplay ? (g.mine ? 'mine' : 'wait') : g.storeOnly ? (kid ? 'wait' : 'add') : 'play';
/** the word on that button, in English ('' is no button) */
export const WORDS = {play: 'Play', add: 'Add and play', mine: 'Get it now', room: 'Make room', retry: 'Retry', wait: ''};
/** how a game stands, in English, when that is not simply "here". pct: how far; mb(bytes): the size in words */
export function stands(g, {kid = false, online = true, mb = String} = {}) {
  if (g.removing) return ['Removed']; if (g.sync === 'waiting') return [g.wanted ? 'Syncs when connected to your computer' : 'Waiting to sync']; if (g.sync === 'syncing') return g.pct > 0 && g.pct <= 100 ? ['Syncing', ' ' + Math.floor(g.pct) + '%'] : ['Syncing'];
  if (g.sync === 'full') return g.need ? ['Needs ', mb(g.need), ' more'] : ['Needs more space']; if (g.sync === 'failed') return ['Did not finish']; if (g.sync) return ['Waiting to sync'];
  if (g.noplay && !g.mine) return ['Not ready to play yet']; if (g.storeOnly && kid) return ['Ask a grown-up to add it']; if (g.update && kid) return ['Ask a grown-up to update it']; if ((g.update || g.storeOnly) && !online) return [g.storeOnly ? 'Needs the internet to add it' : 'Needs the internet to update']; return []; }
/** the rows of a game's one page, in order. s: {kid, online, linked, cable, people, multi, removable, undo} */
export function acts(g, s = {}) { const p = press(g, s), here = p === 'play', a = [p === 'wait' || p === 'add' && s.online === false ? '' : p];
  if (g.update && !g.sync && !g.removing && !s.kid && s.online !== false) a.push('update'); if (g.sync === 'waiting' && g.wanted && !s.kid) a.push('cancel'); if (here && s.multi) a.push('playWith'); if (here && g.builtin) a.push('builtin'); if (here && g.setAside) a.push('added'); if (g.mineState && s.linked && s.kid) a.push('ask');
  if (here && s.cable) a.push('share'); if (s.undo) a.push('undo'); else if (s.removable && !s.kid) a.push('remove'); return a.filter(Boolean); }
