// Checked-against: home.mjs (the only user), one-look/ONE-LOOK.md rules 1 to 6, our notes (the Games page, 25 Dec 2026), kit/shell/one-look.mjs (PLACE_IDS). 24 Dec 2026.
// WHAT THE CONSOLE'S SCREENS SAY, with no drawing and no asking: which games in which order, each once, and what a game's one page offers.
/** the console's places: the shared list without Builder and Assets, which are for a computer or a phone (. With Kids on there is no Friends, which is all about playing with people; nothing else is missing */
export const placesFor = kid => PLACE_IDS.filter(id => !['builder', 'assets'].includes(id) && !(kid && id === 'friends'));
/** a game's controls as short rows, one control each: [['A', 'Jump'], ...]. A list is one already; words are taken apart where every piece starts with a control
 *  ("Stick grip: left stick steers, A gas. Classic grip: ..." gives a heading row ['', 'Stick grip'] and its controls), else they stay one row of words */
const PAD = /^((?:left |right )?stick(?: up| down| click)?|d-?pad(?: up and down| left and right| up| down)?|start|select|[abxy]|[lr][123])((?: or (?:left |right )?(?:stick|d-?pad|start|select|[abxy]|[lr][123]))*)\s+(?:is |the |to )*(.+)$/i;
/** the controls a game writes, in its ultra-game.json or on the Store's list: rows [[button, what it does]], {button: what it does} or one text; "controls_es" is the same in Spanish, and a game without it shows its English ones */
export const controlsIn = (g, es) => { for (const c of [es && (g || {}).controls_es, (g || {}).controls]) { if (typeof c === 'string' && c) return c; const l = (Array.isArray(c) ? c.filter(Array.isArray) : c && typeof c === 'object' ? Object.entries(c) : []).filter(r => r[0] && typeof r[1] === 'string' && r[1]).slice(0, 12); if (l.length) return l.map(r => [String(r[0]), r[1]]); } return ''; };
export function controlRows(c) { if (Array.isArray(c)) return c; if (!c) return []; const out = [], cap = s => s[0].toUpperCase() + s.slice(1);
  for (const part of String(c).replace(/ up is ([^,.;]+?) and down is /gi, (m, a, at, all) => { const k = /((?:left |right )?stick|d-?pad)$/i.exec(all.slice(0, at)); return k ? ' up is ' + a + ', ' + k[1] + ' down is ' : m; }).split(/\.\s+|\.$/).filter(Boolean)) {
    const h = /^([^:,]{3,24}):\s*/.exec(part); if (h) out.push(['', h[1]]);
    for (const p of part.slice(h ? h[0].length : 0).split(/\s*(?:[,;\u00b7\u2022])\s*(?![^(]*\))/).filter(Boolean)) { const m = PAD.exec(p.trim()); if (!m) return [['', String(c)]]; out.push([cap(m[1]) + m[2], cap(m[3].replace(/\s*\([^)]*\)$/, ''))]); } }
  return out; }
export {title} from '../../kit/shell/names.mjs';
import {PLACE_IDS} from '../../kit/shell/one-look.mjs';
export const key = g => g.builtin || g.id;
const isBlackline = g => key(g) === 'blackline' || /^blackline$/i.test(g.name || '');
const NEW_DAYS = 7;
/** with fewer games than this Find games is one plain list: no shelves and no search, they would show the same few games again */
export const FEW = 12;
const lastOf = (stats, g) => (stats[key(g)] || {}).last || 0, az = l => l.slice().sort((a, b) => a.name.localeCompare(b.name));
/** THE ROW AT THE TOP, it scrolls across (25 Dec 2026): the first featured game, then the one played last, then the other featured ones; a game stands there once. ids: the list kept online in one place (the site's Content page), in its order. No list was ever read: Blackline.
 *  THE ONE PLAYED LAST IS THIS CONSOLE'S OWN (29 Dec 2026: the lists are alike on every console, what was played last is not). own: this console's own times, cleared: only what is later; nothing was played here yet: the account's word (stats) */
export function featured(list, {stats = {}, own = null, cleared = 0, ids = []} = {}) { if (own && list.some(g => lastOf(own, g) > cleared)) stats = Object.fromEntries(Object.entries(own).filter(([, s]) => (s || {}).last > cleared)); const f = (ids.length ? ids : ['blackline']).map(id => list.find(g => g.id === id && !g.storeOnly) || list.find(g => key(g) === id) || (id === 'blackline' ? list.find(isBlackline) : null)).filter(Boolean), last = list.filter(g => lastOf(stats, g) && !g.test && (g.listed ? g.nothere !== 'other' : !g.storeOnly && !g.noplay)).sort((a, b) => lastOf(stats, b) - lastOf(stats, a))[0];
  return [...new Set([f[0], last, ...f.slice(1)].filter(Boolean))].map(g => ({g, last: g === last})); }
/** can it be started here now? Taken from what is installed, whichever way it came */
export const isHere = g => !g.noplay && !g.storeOnly;
/** MY GAMES: everything that is here, was added, made or given, the one played last first, then what can be started here, what is new first, A to Z, then what is not here yet the same way. A copy put on only to try it stands after all of them */
export function myGames(list, {stats = {}, came = null} = {}) { const l = az(list).sort((a, b) => !!a.test - !!b.test || lastOf(stats, b) - lastOf(stats, a) || isHere(b) - isHere(a) || !!b.isNew - !!a.isNew); if (!came || !came.size) return l;
  const way = l.filter(g => came.has(g)).sort((a, b) => came.get(a) - came.get(b)), rest = l.filter(g => !came.has(g)); rest.splice(rest[0] && !rest[0].test && lastOf(stats, rest[0]) ? 1 : 0, 0, ...way); return rest; }
/** WHAT IS ON ITS WAY stands right behind the one played last, in the order it was added (29 Dec 2026), and it keeps that place when it is here, until the page is opened again: a tile never goes away under somebody's thumb.
 *  notes: {a name of the game: when it was added}, kept by the page; anew: the page has just been opened. Gives back Map(game -> when). An update of a game that is here moves nothing */
export function cameHere(list, notes, {anew = false, now = Date.now()} = {}) { const names = g => [g.id, g.sid, ownFolder(g.id)].filter(Boolean), out = new Map(), keep = {}; for (const g of list) { const had = names(g).map(n => notes[n]).find(Boolean), on = onWay(g) && !isHere(g); if (!on && (anew || !had)) continue; const at = had || +g.listedAt || now; out.set(g, at); for (const n of names(g)) keep[n] = at; }
  for (const k of Object.keys(notes)) delete notes[k]; Object.assign(notes, keep); return out; }
/** the folder library_sync.mjs puts one of the owner's own games in (its tileId): the same game, by its other door */
export const ownFolder = id => 'my-' + (String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
/** one game's row, whether it stands as a tile or in the row at the top */
export const gameOfRow = id => (/^[fgn]:(.+)$/.exec(String(id || '')) || [])[1] || '';
/** THE LIST STANDS STILL UNDER THE CURSOR (29 Dec 2026: the account's list came in after waking, tiles were put in between, and B started another game than the one that was looked at). was: the rows' ids as they stand on the page, at: the chosen one, rows: the new page.
 *  Up to the chosen one everything keeps its place, what is gone goes, and what is new comes in after it; opened again the page has its own order. What says something over the list (a bar, a card) stays over it */
export function holdRows(was, rows, at) { const n = was.indexOf(at); if (n < 1) return rows; const over = r => r.kind !== 'tile' && r.kind !== 'feature', byId = new Map(rows.map(r => [r.id, r])), sameG = id => { const g = gameOfRow(id); return byId.get(id) || g && (byId.get('g:' + g) || byId.get('f:' + g)); };
  const head = [...new Set(was.slice(0, n + 1).map(sameG).filter(r => r && !over(r)))], done = new Set(head); if (!head.length) return rows; return [...rows.filter(over), ...[...head, ...rows.filter(r => !over(r) && !done.has(r))].sort((a, b) => (b.kind === 'feature') - (a.kind === 'feature'))]; }
/** WHAT THE ACCOUNT KNOWS (27 Dec 2026: one list on every console). stats: this console's own; played: {id: ms}, on any of the account's consoles, undefined when nobody is signed in or the website does not say it yet. The later of the two counts. cleared: "Clear play history" was pressed then, on any of them: nothing from before it */
export const playedOn = (list, stats, played, cleared = 0) => { if (!played) return stats; const out = {...stats}; for (const g of list) { const own = lastOf(stats, g), at = Math.max(+played[g.id] || 0, +played[g.sid] || 0, own > cleared ? own : 0); if (at || own) out[key(g)] = {...stats[key(g)], last: at}; } return out; };
/** A GAME ENDED: its time and its place among the last played, for this console. tell: when it was last played with Kids off from its start to its end. Only that is ever told to the account, also after Kids is turned off (the parents' page: "We don't keep which game is running then"). A play from before this was written down, or of which it is not known, is not told */
export function noteRun(stats, r, kid, now = Date.now()) { const secs = Math.max(0, Math.min(21600, (now - r.at) / 1000)), s = stats[r.id] || (stats[r.id] = {secs: 0, last: 0, runs: 0}); s.secs += secs; s.last = now; s.runs = (s.runs || 0) + 1; if (r.kid === false && !kid) s.tell = now; return secs; }
/** NEW: added in the last seven days and not played yet, on every console of the account alike (28 Dec 2026: a page full of "New" says nothing). A game on the account's list by the account's day; any other by this console's own record: newHere, the time it came, or true when no time was kept */
export const isNewOne = (g, {played, now = Date.now()} = {}) => { if (g.test || played && (+played[g.id] || +played[g.sid])) return false; const told = played && g.listed && g.listedAt; if (!told && !g.newHere) return false; const at = told || (g.newHere === true ? 0 : +g.newHere); return !at || now - at < NEW_DAYS * 864e5; };
/** ONLY TO TRY: a copy from a computer that says so itself, or one of a game of the Store that is newer than the Store's */
export const isTest = (g, {mark = null, row = null} = {}) => !!(mark && (mark.test || row && g.version && row.version && later(g.versionHere || g.version, row.version)));
const later = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** FIND GAMES, every public game: [{title: 'New', games}], [{title: 'Categories', cats}] one row each with its games A to Z, and [{title: 'All games', games}], every one, also those shown above */
export function findGames(list, {stats = {}, now = Date.now(), kinds = []} = {}) { if (list.length < FEW) return list.length ? [{title: '', games: az(list)}] : []; const out = [], order = (a, b) => (a.status === 'in-progress') - (b.status === 'in-progress') || (a.order ?? 100) - (b.order ?? 100) || a.name.localeCompare(b.name);
  const fresh = list.filter(g => !lastOf(stats, g) && (g.isNew || g.latest || g.first && now - g.first < NEW_DAYS * 864e5)).sort((a, b) => (b.first || 0) - (a.first || 0) || !!b.latest - !!a.latest || order(a, b)).slice(0, 8); if (fresh.length) out.push({title: 'New', games: fresh});   /* (a game that came to the Store these two weeks and was not played yet) */
  const cats = kinds.map(([id, name]) => ({id, name, games: az(list.filter(g => (g.cats || [])[0] === id))})).filter(c => c.games.length); if (cats.length) out.push({title: 'Categories', cats}); if (list.length) out.push({title: 'All games', games: az(list)}); return out; }
/** a game only its maker or their friends see is not among the public ones; one that is only in the Store is not among mine */
export const isPublic = g => !g.sharedBy && !(g.mine && g.visibility !== 'store') && !(g.listed && g.noplay), isMine = g => !g.storeOnly || !!g.sync || !!g.wanted || !!g.listed;
/** WHO MADE A GAME: {name, page, picture} or null. s: the Store's row of it, note: what came with the installed copy (.ultra-store.json), drive: put on from a computer. A game the Store has is its maker's there, wherever this copy came from; any other copy from a computer, and a private game, name nobody: what such a file says about itself is not checked */
export const HOUSE = {name: 'R36 Games', page: '/by/r36-games/', picture: ''};
export function makerOf(g, {s = null, note = null, drive = false} = {}) { if (g.sys) return null;
  if (s && s.author) { const p = /^https:\/\/r36sgames\.com(\/by\/[a-z0-9][a-z0-9-]{0,63}\/)$/.exec(s.authorPage || ''); return {name: s.author, page: p ? p[1] : '', picture: /^[a-z]{2,20}$/.test(s.authorPicture || '') ? s.authorPicture : ''}; }
  if (g.builtin) return HOUSE; if (drive || g.mine || g.sharedBy || g.storeOnly || g.noplay || note && ['mine', 'share', 'sent'].includes(note.from)) return null; if (note && note.author && note.author !== HOUSE.name) return {name: String(note.author).slice(0, 40), page: '', picture: ''}; return HOUSE; }
/** a maker's games, the newest first, as on r36sgames.com/by/<name>/ */
export const madeBy = (list, page, who) => list.filter(g => (who(g) || {}).page === page).sort((a, b) => (b.first || 0) - (a.first || 0) || a.name.localeCompare(b.name));
/** search: every word somewhere in the game's name, kind or line; a name first */
export const find = (list, q, words = g => g.name) => { const w = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean); return w.length ? list.filter(g => { const t = (' ' + words(g)).toLowerCase(), n = g.name.toLowerCase(); return w.every(x => n.includes(x) || t.includes(' ' + x)); }).sort((a, b) => b.name.toLowerCase().includes(w[0]) - a.name.toLowerCase().includes(w[0]) || a.name.localeCompare(b.name)) : []; };
// WHAT A GAME'S BUTTON SHOWS, on its tile, on the big picture, on its page and under A: worked out here and nowhere else (24 Dec 2026). Two rules, walked through every state by model.test.mjs: a button that shows does
// what it says, and where there is none a line says why. The app on a computer has the same in its src/says.rs.
/** what a press on a game does: play it, add it first, open where the room is, try again, or nothing yet (its page says why) */
export const press = g => g.removing ? 'wait' : g.sync === 'full' ? 'room' : g.sync === 'failed' ? 'retry' : g.sync ? 'wait' : g.noplay ? (g.mine ? 'mine' : 'wait') : g.storeOnly ? 'add' : 'play';
/** the word on that button, in English ('' is no button) */
/** the word on the button of a game that is not here yet: this one word, for the Store's and for a person's own (29 Dec 2026: changed here, it is changed everywhere) */
export const GETIT = 'Install';
export const WORDS = {play: 'Play', add: GETIT, mine: GETIT, room: 'Make room', retry: 'Try again', wait: ''};
/** a game on the account's list that is not here, in English, where its page says why: only what the picture and the button do not say already. off and sync: the cloud and Install say it */
export const NOTHERE = {off: '', wifi: 'Waiting for Wi-Fi', sync: '', other: 'Not available yet'};
/** THE SIGN ON A TILE, one or none (28 Dec 2026). ring: it is coming; wait: its turn comes; cloud: not on this console yet. A game that is here has none, also while a newer version of it comes by itself: it can be played */
export const sign = g => g.removing ? '' : g.sync === 'syncing' ? 'ring' : g.sync === 'waiting' ? 'wait' : g.nothere === 'other' ? '' : g.sync || g.storeOnly || g.nothere || g.noplay && g.mine ? 'cloud' : '';
/** how a game stands, in English, when that is not simply "here". pct: how far; mb(bytes): the size in words */
export function stands(g, {online = true, wifi = false, mb = String} = {}) {
  if (g.removing) return ['Removed']; if (g.sync === 'waiting') return g.wanted ? ['Installs when it is connected to your computer'] : wifi ? [NOTHERE.wifi] : []; if (g.sync === 'syncing') return [];
  if (g.sync === 'full') return g.need ? ['Needs ', mb(g.need), ' more'] : ['Needs more space']; if (g.sync === 'failed') return ['Couldn\'t download ', g.name]; if (g.sync) return []; if (g.nothere) return [NOTHERE[g.nothere]].filter(Boolean);
  if (g.noplay && !g.mine) return ['Not ready to play yet']; if ((g.update || g.storeOnly) && !online) return [g.storeOnly ? 'Needs the internet to install it' : 'Needs the internet to update']; return []; }
/** it was added and is on its way: its page keeps the button where Add was, saying so, and it turns into Play. (With no button there the marker had nowhere to stand and went to the places on the left. 27 Dec 2026) */
export const onWay = g => !g.removing && (g.sync === 'syncing' || g.sync === 'waiting' && !g.wanted);
/** the rows of a game's one page, in order. s: {kid, online, linked, cable, people, multi, removable, undo}. kid: Kids is on, so play with others only over the cable */
export function acts(g, s = {}) { const p = press(g), here = p === 'play', a = [p === 'wait' ? (onWay(g) ? 'coming' : '') : p === 'add' && s.online === false || p === 'room' && s.kid ? '' : p];
  if (g.update && !g.sync && g.quiet == null && !g.removing && s.online !== false) a.push('update'); if (g.sync === 'waiting' && g.wanted) a.push('cancel'); if (here && s.multi && (!s.kid || s.cable)) a.push('playWith');
  if (here && s.cable) a.push('share'); if (s.undo) a.push('undo'); else { if (s.removable) a.push('remove'); if (s.linked && g.listed && !g.removing) a.push('unlist'); } return a.filter(Boolean); }

// ---------- Movies, Music, Photos: what plays next, and what is a favourite ----------
// (our notes "The player has favourites and one play-mode button")
// An order is the list a person started from, as it stood then: paths, one after the other. home.mjs keeps and draws all this
/** one button, its next press is the next of these. auto: what stands next in the list plays by itself; one: this one, then the list; loop: this one again and again */
export const MODES = ['auto', 'one', 'loop'], modeOf = m => MODES.includes(m) ? m : MODES[0], modeAfter = m => MODES[(MODES.indexOf(modeOf(m)) + 1) % MODES.length];
/** their pictures, 24 x 24 lines in the hand of one-look's own: a list with a play sign, play up to a stop line, two arrows going round */
export const MODE_ART = {auto: 'M3.5 6h13M3.5 12h7M3.5 18h7M14.5 10.5v9l7-4.5z', one: 'M6 5v14l10-7zM19.5 5v14', loop: 'M17 2.8 20.3 6 17 9.2M20.3 6H8a4.5 4.5 0 0 0-4.5 4.5v1M7 14.8 3.7 18 7 21.2M3.7 18H16a4.5 4.5 0 0 0 4.5-4.5v-1'};
/** what plays after path: the next in the order that is still there; null at its end, or when path is not in it. It never begins again */
export function nextIn(order, path, there = () => true) { const i = order.indexOf(path); if (i < 0) return null; for (const p of order.slice(i + 1)) if (there(p)) return p; return null; }
/** favourites: {movies: {path: 'card' or 'external', where it is}, music: {...}, photos: {...}}, one person's. The same with this one in or out of it */
export function withHeart(all, kind, f, on) { const l = {...(all || {})[kind]}; if (on) l[f.path] = f.source || 'card'; else delete l[f.path]; return {...all, [kind]: l}; }
export const isHeart = (all, kind, path) => !!path && Object.hasOwn((all || {})[kind] || {}, path);

/** seconds as a film's time: 4:05, 1:04:05 */
export const clock = s => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600), z = n => String(n).padStart(2, '0'); return (h ? h + ':' + z(m) : m) + ':' + z(s % 60); };
// ---------- playlists of films and songs, albums of photos ----------
// One same thing for the three kinds, one person's: {movies: [{id, name, items: [{p: path, s: 'card' or 'external', t: title}]}], music: [...], photos: [...], at: {'movies:l1': the path it was left at}}. Favourites is the ready-made first one and stays
// where it was (withHeart), so an older system still has it. A file that is not here keeps its place in the list
/** the longest name: whole on its row at 640x480 */
export const NAMEMAX = 20, cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, NAMEMAX).trim();
const fold = s => cleanName(s).toLocaleLowerCase(), OK = l => !!l && typeof l.id === 'string' && typeof l.name === 'string' && Array.isArray(l.items);
export const listsOf = (all, kind) => { const l = (all || {})[kind]; return Array.isArray(l) ? l.filter(OK) : []; }, listOf = (all, kind, id) => listsOf(all, kind).find(l => l.id === id) || null;
export const nameTaken = (names, name) => names.some(n => fold(n) === fold(name));
/** the ready name: the word and the next number that is free */
export function readyName(word, names) { for (let n = 1; ; n++) if (!nameTaken(names, word + ' ' + n)) return word + ' ' + n; }
const change = (all, kind, id, f) => ({...all, [kind]: listsOf(all, kind).map(l => l.id === id ? f(l) : l)});
export function newList(all, kind, name) { const l = listsOf(all, kind), id = 'l' + (1 + Math.max((all || {}).last || 0, 0, ...l.map(q => +q.id.slice(1) || 0))); return {id, all: {...all, last: +id.slice(1), [kind]: [...l, {id, name: cleanName(name), items: []}]}}; }
export const renameList = (all, kind, id, name) => change(all, kind, id, l => ({...l, name: cleanName(name)}));
export function dropList(all, kind, id) { const at = {...(all || {}).at}; delete at[kind + ':' + id]; return {...all, at, [kind]: listsOf(all, kind).filter(l => l.id !== id)}; }
export const inList = (l, path) => !!l && l.items.some(i => i.p === path), itemOf = f => ({p: f.path, s: f.source || 'card', t: f.title || ''});
/** put in at the end, or taken out */
export const withItem = (all, kind, id, f, on) => change(all, kind, id, l => ({...l, items: [...l.items.filter(i => i.p !== f.path), ...(on ? [itemOf(f)] : [])]}));
/** one place up (-1) or down (1); the same list when it stands at the end already */
export function moved(items, path, by) { const i = items.findIndex(q => q.p === path), j = i + by; if (i < 0 || j < 0 || j >= items.length) return items; const l = [...items]; [l[i], l[j]] = [l[j], l[i]]; return l; }
export const moveItem = (all, kind, id, path, by) => change(all, kind, id, l => ({...l, items: moved(l.items, path, by)}));
/** a film that was deleted here goes out of every list; one that is only not here keeps its place */
export const withoutPath = (all, kind, path) => ({...all, [kind]: listsOf(all, kind).map(l => ({...l, items: l.items.filter(i => i.p !== path)}))});
/** Favourites as a list, in the order they were added; and written back in another order */
export const heartItems = (all, kind) => Object.entries((all || {})[kind] || {}).map(([p, s]) => ({p, s, t: p.split('/').pop().replace(/\.[^.]+$/, '')})), heartsIn = (all, kind, items) => ({...all, [kind]: Object.fromEntries(items.map(i => [i.p, i.s]))});
/** where a list was left: list is 'movies:l1'. Nothing: from its beginning */
export function leftAt(all, list, path) { const at = {...(all || {}).at}; if (path) at[list] = path; else delete at[list]; return {...all, at}; }
/** 24 x 24: a list with a note's stem of its own, two pictures one behind the other, a plus in a ring, a plus, pictures that change */
export const LIST_ART = {movies: 'M3.5 6h17M3.5 12h10M3.5 18h7M15.5 11v8l6-4z', music: 'M3.5 6h17M3.5 12h9M3.5 18h6M13.4 18a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M17.8 18V10.5l3.2-.8', photos: 'M7 7h12.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H7a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 7 7zM3 15V5.5A1.5 1.5 0 0 1 4.5 4H16M6 17l4.5-4.5 3 3 2.5-2.5 4.5 4.5',
  add: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 8v8M8 12h8', plus: 'M12 5v14M5 12h14', show: 'M3 5h18v12H3zM10 8.3v5.4l4.6-2.7zM9 21h6', wall: 'M3.5 4.5h17v15h-17zM3.5 15.5l4.5-4.5 4 4 3-3 5.5 5.5M15 8.8a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6'};

// ---------- a photo behind the menu ----------
/** how a photo of w x h stands on a screen of W x H. how: fill (covers it), fit (whole), zoom (k: a number between the two and four times fill). x, y: how far it was moved, in the screen's points, to its own edges and no further: one that covers the screen goes on covering it, one that is smaller stays whole on it. -> {k, x, y, w, h: its size on the screen, covers} */
export function wallAt({how = 'fill', k = 0, x = 0, y = 0}, w, h, W, H) { const cover = Math.max(W / w, H / h), whole = Math.min(W / w, H / h), s = how === 'fit' ? whole : how === 'zoom' ? Math.max(whole, Math.min(cover * 4, k || cover * 1.5)) : cover, rw = w * s, rh = h * s, mx = Math.abs(rw - W) / 2, my = Math.abs(rh - H) / 2, c = (v, m) => Math.max(-m, Math.min(m, v));
  return {k: s, x: c(x, mx), y: c(y, my), w: rw, h: rh, covers: rw >= W - .5 && rh >= H - .5}; }
