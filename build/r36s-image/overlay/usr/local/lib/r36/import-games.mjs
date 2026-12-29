// Checked-against: tools/zip.mjs and pack/catalogue.mjs (games in games/<id>/ with ultra-game.json; "a copy put on by hand" has no
// catalogue mark and is never touched), ultra-run.mjs (a one-file game is an index.html with inline modules; three.js comes from
// /r36/lib), pack/launcher.mjs games(). 14 Dec 2026.
// YOUR OWN GAMES: whatever is on the card's R36GAMES drive becomes a tile. A file "My Game.html", a "my-game.zip" or a folder with an
// index.html. Copied into the player's games folder (ext4), so the drive can be unplugged or pulled at any moment. Taken off the
// drive: the tile goes, the saves stay. A file that cannot be used is named, with the reason, in "GAMES WITH PROBLEMS.txt".
import {readdirSync, statSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, renameSync, cpSync, copyFileSync} from 'node:fs';
import {execFile, execFileSync} from 'node:child_process';
import path from 'node:path';
const FROM = process.env.R36_DRIVE || '/games', SITE = process.env.R36_SITE || '/opt/r36/games', MARK = '.from-my-drive.json', MAX = 600e6;
const NOTE = 'GAMES WITH PROBLEMS.txt', skip = n => /^[.~]|^(system volume information|\$recycle\.bin|lost\+found|found\.\d+|library|movies|music|photos|screenshots|saves)$/i.test(n);
// (29 Dec 2026) while a game is unpacked the menu's restart card stays away: the note link.mjs writes for a file from a computer. It counts for a minute, so it is written again and again
const NOTED = process.env.ULTRA_DOWNLOAD_MARK || '/run/r36-downloading', note = () => { try { writeFileSync(NOTED, String(Date.now())); } catch {} };
const unzip = (src, to) => new Promise((ok, no) => { note(); const t = setInterval(note, 5000); execFile('unzip', ['-qq', '-o', src, '-d', to], {maxBuffer: 32 << 20}, e => { clearInterval(t); note(); e ? no(e) : ok(); }); });
const slug = n => 'my-' + (n.toLowerCase().replace(/\.(html?|zip)$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'game');
const title = n => n.replace(/\.(html?|zip)$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My game';
const inner = n => /^[.~]/.test(n);   // (24 Dec 2026) inside a game only hidden files stay out: a game's own music, photos or library folder was left out in silence, as if it were the drive's
const size = p => { const s = statSync(p); if (!s.isDirectory()) return [s.size, Math.floor(s.mtimeMs)]; let a = 0, m = 0; for (const n of readdirSync(p)) { if (inner(n)) continue; const [x, y] = size(path.join(p, n)); a += x; m = Math.max(m, y); if (a > MAX) break; } return [a, m]; };   // (past 600 MB the walk stops: the answer is already no)
const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const clear = p => rmSync(p, {recursive: true, force: true});   // (only this program's own copies inside SITE)
// the folder that holds the game: the one with index.html, at most two folders down (zips often wrap everything in one folder)
const home = (d, deep = 0) => { if (existsSync(path.join(d, 'index.html'))) return d; if (deep > 1) return null; for (const n of readdirSync(d)) if (!inner(n) && statSync(path.join(d, n)).isDirectory()) { const h = home(path.join(d, n), deep + 1); if (h) return h; } return null; };
// A game an AI made for a browser, made to run in the player: classic scripts become modules (the player runs only modules), three.js from
// the web becomes the player's own copy (no network here), the D-pad's up and down are the arrow keys, and a game drawn only on a plain 2D
// canvas is shown as a full-screen layer over an empty WebGL picture (the player shows WebGL; 14 Dec: such a game ran with a black screen).
const PLAIN = `<script type="module">
const b = document.createElement('canvas'); b.width = innerWidth; b.height = innerHeight; b.id = 'r36-back'; document.body.appendChild(b); const g = b.getContext('webgl2'); g.clearColor(0, 0, 0, 1);
const fit = () => { let c = null; for (const x of document.querySelectorAll('canvas')) if (x.id !== 'r36-back' && !x.hasAttribute('data-ultra-layer') && (!c || x.width * x.height > c.width * c.height)) c = x;
  if (c && c.width && c.height) { const s = Math.min(innerWidth / c.width, innerHeight / c.height); c.setAttribute('data-ultra-layer', 'game'); c.setAttribute('style', 'width:' + Math.round(c.width * s) + 'px'); } };
let n = 0; (function f() { if (n++ % 15 === 0) fit(); g.clear(16384); requestAnimationFrame(f); })();
</script>`;
function adapt(dir, c) { const f = path.join(dir, 'index.html'); let h = readFileSync(f, 'utf8'); const was = h;
  h = h.replace(/<script\b(?![^>]*\btype\s*=)([^>]*)>/gi, '<script type="module"$1>').replace(/<script\b([^>]*)\btype\s*=\s*["']?(?:text|application)\/javascript["']?([^>]*)>/gi, '<script$1type="module"$2>');
  h = h.replace(/https?:\/\/[^"'\s]+\/three(?:\.module)?(?:\.min)?\.js/g, '/r36/lib/three.module.min.js');
  let code = h; for (const m of h.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) try { if (!/^https?:/.test(m[1])) code += readFileSync(path.join(dir, m[1].split('?')[0]), 'utf8'); } catch {}
  if (!/webgl|\bthree\b/i.test(code) && /getContext\(\s*["'`]2d/.test(code) && !/data-ultra-layer/.test(code)) h = /<\/body>/i.test(h) ? h.replace(/<\/body>/i, () => PLAIN + '\n</body>') : h + '\n' + PLAIN;
  if (!c.layout && !c.keymap) c.keymap = {PageUp: 'ArrowUp', PageDown: 'ArrowDown'};
  // a game that listens for touch, the mouse or pointers and never for keys: the pad becomes a finger (ultra_pointer.mjs)
  if (!c.layout && /touchstart|pointerdown|mousedown|['"]click['"]|\.onclick\b/.test(code) && !/keydown|keyup|keypress|getGamepads/.test(code)) c.pointer = true;
  if (h !== was) writeFileSync(f, h); }
// a built-in game (a folder in SITE not put there by this program, or kept aside as .builtin-<id>) whose id is k: its folder name
const builtin = k => { for (const d of readdirSync(SITE)) { if (/^[._]|^my-/.test(d)) continue; const st = path.join(SITE, '.builtin-' + d), m = rj(path.join(SITE, d, MARK));
  if (m && !m.over) continue; const j = existsSync(st) ? st : path.join(SITE, d); if (!statSync(j).isDirectory()) continue; if (((rj(path.join(j, 'ultra-game.json')) || {}).id || d) === k) return d; } return null; };
// (24 Dec 2026) A GAME THAT CAME WITH THE CONSOLE AND WAS TAKEN OFF (link.mjs notes it in SITE/.was.json: {folder: its own id}) comes back under its own name, the same tile and the same saves, whichever way it comes
const WAS = rj(path.join(SITE, '.was.json')) || {}, was = k => Object.keys(WAS).find(d => (d === k || WAS[d] === k) && /^[a-z0-9][\w.-]{0,63}$/i.test(d)) || null;
// (the memory rule and the system's own folders: the runtime's, the same the Store asks; a runtime without them has no rule)
const {fits, isSystem} = await import(path.join(process.env.R36_RUNTIME || '/opt/r36', 'ultra_fits.mjs')).catch(() => ({fits: () => ({ok: true}), isSystem: n => /^(_.*|store|studio|ultra-settings|art|together|connect)$/.test(n)}));
// what a zip says of itself, read without unpacking it: the settings file nearest its top
const inZip = f => { try { const l = execFileSync('unzip', ['-Z1', f], {maxBuffer: 16 << 20}).toString().split('\n').filter(x => /(^|\/)ultra-game\.json$/.test(x) && !/[*?[\]\\]/.test(x)).sort((a, b) => a.split('/').length - b.split('/').length)[0]; return l ? JSON.parse(execFileSync('unzip', ['-p', f, l], {maxBuffer: 1 << 20}).toString()) : null; } catch { return null; } };
const newer = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
// (19 Dec) THE ROOM KEPT FOR UPDATES: the runtime's one rule (ultra_room.mjs), the same the Store client asks; a runtime without it has no rule
const RT = process.env.R36_RUNTIME || '/opt/r36', {roomFor, places = files => ({bigBytes: 0, sysBytes: Object.values(files).reduce((n, f) => n + f.size, 0)}), driveRoom = () => ({ok: true})} = await import(path.join(RT, 'ultra_room.mjs')).catch(() => ({roomFor: () => ({ok: true})}));
// (25 Dec 2026) a game's big pictures, sounds and models go straight to the games drive, named by their sum; code and small files stay here (ultra_bigfiles.mjs). A runtime without it, a locked drive or a system on trial: all of it here, as before
const BIG = await import(path.join(RT, 'ultra_bigfiles.mjs')).catch(() => null), ON = !!(BIG && BIG.bringIn && BIG.bigReady());
/** {rel: {size}} of a zip or a folder, before anything is unpacked */
const filesOf = (src, zip) => { const o = {}; if (zip) { for (const l of execFileSync('unzip', ['-l', src], {maxBuffer: 32 << 20}).toString().split('\n')) { const m = /^\s*(\d+)\s+\S+\s+\S+\s{2,}(.+)$/.exec(l); if (m && !m[2].endsWith('/')) o[m[2]] = {size: +m[1]}; } return o; } const w = p => { for (const e of readdirSync(p, {withFileTypes: true})) { if (inner(e.name)) continue; const f = path.join(p, e.name); if (e.isDirectory()) w(f); else if (e.isFile()) o[path.relative(src, f)] = {size: statSync(f).size}; } }; w(src); return o; };
const TESTS = rj(path.join(SITE, '.tests.json')) || {};   // (28 Dec 2026) {file name: true}: sent with ?test=1 (link.mjs)
const bad = [], want = new Set(); let made = 0, gone = 0;
let names = null; try { names = readdirSync(FROM).filter(n => !skip(n)); } catch (e) { console.log('no games drive:', e.message); process.exit(0); }
if (!existsSync(path.join(FROM, '.r36games')) && !/ \/games vfat /.test((() => { try { return readFileSync('/proc/mounts', 'utf8'); } catch { return ''; } })())) { console.log('the games drive is not mounted: nothing changed'); process.exit(0); }   // (never take tiles away because a mount failed)
for (const n of names) { const src = path.join(FROM, n), dir = statSync(src).isDirectory(); if (!dir && !/\.(html?|zip)$/i.test(n)) continue;
  let id = slug(n), live = path.join(SITE, id), tmp = path.join(SITE, '.new-' + id), raw = path.join(SITE, '.raw-' + id);
  try { if (dir && !home(src)) { if (readdirSync(src).length) throw new Error('this folder has no index.html'); continue; }
    // ONE GAME, ONE TILE: a folder whose ultra-game.json id (or folder name) is a built-in game's id takes that game's place, newest
    // version wins. The built-in is kept aside as .builtin-<id> and comes back when the folder is taken off the drive (also how updates go on).
    // (24 Dec 2026: a zip too. One that has its own second tile already, from before, keeps it: its saves are there)
    const c0 = dir ? rj(path.join(home(src), 'ultra-game.json')) : existsSync(path.join(live, MARK)) ? null : /\.zip$/i.test(n) ? inZip(src) : null, k = c0 ? String(c0.id || n.replace(/\.zip$/i, '')) : '';
    if (c0 && isSystem(k)) throw new Error('this is a part of the system, not a game');
    const b = c0 ? builtin(k) : null, st = b && path.join(SITE, '.builtin-' + b), w = c0 && !b ? was(k) : null; if (w) id = w;
    if (b || w) { id = b || w; live = path.join(SITE, id); tmp = path.join(SITE, '.new-' + id); raw = path.join(SITE, '.raw-' + id); }
    if (want.has(id)) throw new Error('another game here has the same name'); want.add(id);
    const [bytes, at] = size(src), sig = '2|' + n + '|' + bytes + '|' + at; if (bytes > MAX) throw new Error('bigger than 600 MB');
    const old = rj(path.join(live, MARK));
    const c0b = c0 || (old && old.sig !== sig && /\.zip$/i.test(n) ? inZip(src) : null);   // (what a changed file says of itself, before it takes the place of the one that is here)
    const need = c0b ? fits({...c0b, id: c0b.id || b || w || n.replace(/\.zip$/i, '')}) : {ok: true}; if (!need.ok) throw new Error('this version needs more memory than this console has (' + need.need + ' MB, ' + need.there + ' MB there)');
    if (b && newer((rj(path.join(existsSync(st) ? st : live, 'ultra-game.json')) || {}).version, c0.version)) {
      if (old && existsSync(st)) { clear(live); renameSync(st, live); } console.log('kept', id, 'built in: newer than', n); continue; }
    if (old && old.sig === sig) { if (!!old.test !== !!TESTS[n]) { const {test, ...m} = old; writeFileSync(path.join(live, MARK), JSON.stringify(TESTS[n] ? {...m, test: true} : m)); } continue; }
    // (24 Dec 2026) the Store brought a newer version into this folder since: an older file on the drive never takes it back
    if (old && c0b && existsSync(path.join(live, '.ultra-store.json')) && newer((rj(path.join(live, 'ultra-game.json')) || {}).version, c0b.version)) { writeFileSync(path.join(live, MARK), JSON.stringify({...old, sig, from: n})); console.log('kept', id, 'from the Store: newer than', n); continue; }
    if (existsSync(live) && !old && !b) throw new Error('a game with this name is already on the console');
    const zip = !dir && /\.zip$/i.test(n), P = places(dir || zip ? filesOf(src, zip) : {[n]: {size: bytes}}, {on: ON}), un = !zip ? 0 : +((execFileSync('unzip', ['-Zt', src]).toString().match(/(\d+) bytes uncompressed/) || [])[1] || 0), put = un || bytes;   // (a zip is unpacked beside its copy first, so it needs twice its size for a moment)
    const room = roomFor(SITE, (P.bigBytes ? P.sysBytes : put) - (old ? size(live)[0] : 0), {temp: BIG && BIG.bringIn ? un || P.sysBytes : un ? un * 2 : bytes}), dr = driveRoom(P.bigBytes, {dir: FROM}); if (!dr.ok) throw new Error('no room on the games drive: it needs ' + Math.ceil(dr.need / 1e6) + ' MB more. Delete a film or a game you are done with'); if (!room.ok) throw new Error('no room on the console: it needs ' + Math.ceil(room.need / 1e6) + ' MB more. Delete a game you are done with, then start the console again');
    if (b && existsSync(live) && !old) { clear(st); renameSync(live, st); }
    note(); clear(tmp); clear(raw); mkdirSync(tmp, {recursive: true}); const take = async (h, move) => { if (BIG && BIG.bringIn) await BIG.bringIn(h, tmp, {on: ON, move, skip: inner}); else cpSync(h, tmp, {recursive: true, filter: p => p === h || !inner(path.basename(p))}); };
    if (dir) await take(home(src));
    else if (/\.zip$/i.test(n)) { mkdirSync(raw); const list = execFileSync('unzip', ['-Zt', src]).toString().match(/(\d+) bytes uncompressed/); if (list && +list[1] > MAX) throw new Error('bigger than 600 MB unpacked');
      await unzip(src, raw); const h = home(raw); if (!h) throw new Error('no index.html in this zip'); await take(h, true); }
    else copyFileSync(src, path.join(tmp, 'index.html'));
    const c = rj(path.join(tmp, 'ultra-game.json')) || {}; c.name = c.name || title(n); c.tagline = c.tagline || 'Added from your computer'; c.order = c.order ?? 5; for (const k of ['home', 'settingsApp', 'menu', 'needsWifi', 'storeApp']) delete c[k];
    if (!existsSync(path.join(tmp, 'ultra-game.json'))) adapt(tmp, c);   /* (a game that carries its settings file was made for the player: left as it is) */
    writeFileSync(path.join(tmp, 'ultra-game.json'), JSON.stringify(c, null, 1)); writeFileSync(path.join(tmp, MARK), JSON.stringify({sig, from: n, over: !!b, ...(w ? {own: true} : {}), ...(TESTS[n] ? {test: true} : {})}));
    const prev = path.join(SITE, '.old-' + id); clear(prev); if (existsSync(live)) renameSync(live, prev); renameSync(tmp, live); clear(prev); made++; console.log('added', id, 'from', n);
  } catch (e) { const why = /^Command failed/.test(e.message || '') ? 'this zip is damaged' : String(e.message || e).split('\n')[0]; bad.push(n + ': ' + why); console.log('problem', n, why); } finally { clear(tmp); clear(raw); } }
clear(path.join(SITE, '.removed'));   // (games taken off from a computer were kept here, on the drive games and updates share; their own files wait in the games drive's .removed)
for (const id of readdirSync(SITE)) { const m = /^\./.test(id) || want.has(id) ? null : rj(path.join(SITE, id, MARK)); if (!m || m.stays || !(/^my-/.test(id) || m.over || m.own)) continue;   // (stays: the console took the zip away itself, once the game was here and played: ultra_store_client.mjs zipGone)
  clear(path.join(SITE, id)); const st = path.join(SITE, '.builtin-' + id); if (existsSync(st)) renameSync(st, path.join(SITE, id)); gone++; console.log('taken off', id); }
try { mkdirSync(path.join(FROM, '.r36'), {recursive: true}); const f = path.join(FROM, '.r36', 'problems.json'), t = JSON.stringify(bad); let was = ''; try { was = readFileSync(f, 'utf8'); } catch {} if (t !== was) writeFileSync(f, t); } catch {}   // (the desktop app shows them beside the game)
try { const f = path.join(FROM, NOTE); if (bad.length) writeFileSync(f, 'These could not be added to your R36:\r\n\r\n' + bad.join('\r\n') + '\r\n'); else if (existsSync(f)) rmSync(f); } catch {}
console.log('your games: added', made, 'taken off', gone, 'problems', bad.length);
