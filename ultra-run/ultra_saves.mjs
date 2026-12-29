// Checked-against: ultra-run.mjs mkStore (the only writer of a game's localStorage.json), ultra_store_client.mjs and games/_home/paint.mjs (they read that file whole), the OS's saves-join.sh. 20 Dec 2026, 0.3.10.
// A GAME'S SAVE IS NEVER LOST TO A SWITCHED-OFF CONSOLE. Before: written half a second late and renamed with the card never told to finish, and a file that could not be read meant a game that quietly began empty and then wrote that over the old one.
//   read(file)          {data, from, ok}  the newest that can be read. A file that cannot be read is kept aside as <file>.damaged-<time>, and the log says so.
//   writer(file, text)  .soon()           off the game's thread: a new file, told to the card (fsync), the old one becomes .prev, the new one takes its place, the folder told to the card. One at a time, the newest text each time
//                       .now()            the same at once, for the end of a game, the way back to the menu and power off
// The names: <file> (the newest), .prev (the one before), .new and .now (on their way in). At every moment one of them is whole: ultra_saves.test.mjs cuts the power after every step.
import {performance} from './ultra_realtime.mjs';
import {readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, unlinkSync, copyFileSync, mkdirSync, promises as P} from 'node:fs'; import path from 'node:path';
export const DISK = {
  read: f => readFileSync(f, 'utf8'), copy: (a, b) => copyFileSync(a, b), unlink: f => unlinkSync(f), rename: (a, b) => renameSync(a, b), mkdir: d => mkdirSync(d, {recursive: true}),
  put: (f, s) => { const h = openSync(f, 'w'); try { writeFileSync(h, s); fsyncSync(h); } finally { closeSync(h); } }, dir: d => { const h = openSync(d, 'r'); try { fsyncSync(h); } finally { closeSync(h); } },
  readLater: f => P.readFile(f, 'utf8'), putLater: async (f, s) => { const h = await P.open(f, 'w'); try { await h.writeFile(s); await h.sync(); } finally { await h.close(); } }, renameLater: (a, b) => P.rename(a, b), dirLater: async d => { const h = await P.open(d, 'r'); try { await h.sync(); } finally { await h.close(); } }};
const whole = (io, f) => { let s; try { s = io.read(f); } catch (e) { return e.code === 'ENOENT' ? {no: true} : {bad: String(e.code || e.message)}; } try { const d = JSON.parse(s); return d && typeof d === 'object' && !Array.isArray(d) ? {data: d} : {bad: 'not a save'}; } catch { return {bad: s.length ? 'damaged' : 'empty'}; } };
/** is there a save that can be read? 'ok', 'none' (nothing was saved yet) or 'bad'. It only looks: nothing is moved */
export function check(file, io = DISK) { const all = ['', '.now', '.new', '.prev'].map(x => whole(io, file + x)); return all.some(a => a.data) ? 'ok' : all.every(a => a.no) ? 'none' : 'bad'; }
export function read(file, {log = () => {}, io = DISK} = {}) { const who = path.basename(path.dirname(file)), a = whole(io, file); if (a.data) return {data: a.data, from: 'newest', ok: true};
  let bad = a.bad; if (a.bad) { const k = file + '.damaged-' + Date.now(); try { io.copy(file, k); } catch {} log('save: ' + who + ' could not be read (' + a.bad + '), kept as ' + path.basename(k)); }
  for (const [x, from] of [['.now', 'newest, not yet in place'], ['.new', 'newest, not yet in place'], ['.prev', 'the one before']]) { const b = whole(io, file + x); if (b.data) { log('save: ' + who + ' taken from ' + from); return {data: b.data, from, ok: false}; } if (b.bad) bad = bad || b.bad; }
  if (bad) log('save: ' + who + ' has no copy that can be read; the game starts new'); return {data: {}, from: bad ? 'lost' : 'none', ok: false}; }
// ok: the file there now is whole, so it is worth keeping as the one before (read() says; after the first write it always is)
export function writer(file, text, {ok = false, log = () => {}, wrote = () => {}, io = DISK} = {}) { let gen = 0, busy = false, again = false; const D = path.dirname(file), N = file + '.new', T = file + '.now', B = file + '.prev', say = e => log('could not save ' + file + ' ' + String(e && e.message || e));
  async function go() { const g = ++gen, mine = () => g === gen; busy = true; const t0 = performance.now();
    try { await io.putLater(N, text()); if (!mine()) return; if (ok) { await io.renameLater(file, B); ok = false; if (!mine()) return; } await io.renameLater(N, file); if (!mine()) return; ok = true; await io.dirLater(D).catch(() => {}); wrote(performance.now() - t0); }
    catch (e) { if (mine()) say(e); } finally { if (mine()) { busy = false; if (again) { again = false; go(); } } } }
  return {soon: () => { if (busy) again = true; else go(); },
    // (one on its way in the background is called off: it looks before each step, and without its .new its last rename finds nothing. Where it had got to is not known, so the file is looked at once)
    now: () => { const was = busy; gen++; busy = again = false; try { try { io.put(T, text()); } catch (e) { if (e.code !== 'ENOENT') throw e; io.mkdir(D); io.put(T, text()); } if (was) { try { io.unlink(N); } catch {} ok = !!whole(io, file).data; } if (ok) io.rename(file, B); io.rename(T, file); ok = true; try { io.dir(D); } catch {} wrote(0); return true; } catch (e) { say(e); return false; } },
    get busy() { return busy; }}; }
/** for a small file that several programs read at any moment (settings.json): never away, always whole, and the one before kept. At once */
export function keep(file, text, io = DISK) { const was = whole(io, file); if (was.data) { io.put(file + '.prev.new', JSON.stringify(was.data)); io.rename(file + '.prev.new', file + '.prev'); } swap(file, text, io); }
/** keep() for a file that also changes in the middle of play: soon(text) is the same steps on the file threads, one at a time, the newest text next; now(text) is keep() itself, and calls off one on its way */
export function keeper(file, {log = () => {}, io = DISK} = {}) { let gen = 0, busy = false, next = null; const A = file + '.soon', B = file + '.prev.soon', D = path.dirname(file);
  async function go(text) { const g = ++gen, mine = () => g === gen; busy = true;
    try { let was = null; try { const s = await io.readLater(file), d = JSON.parse(s); if (d && typeof d === 'object' && !Array.isArray(d)) was = s; } catch {} if (!mine()) return;
      if (was !== null) { await io.putLater(B, was); if (!mine()) return; await io.renameLater(B, file + '.prev'); if (!mine()) return; }
      await io.putLater(A, text); if (!mine()) return; await io.renameLater(A, file); if (!mine()) return; await io.dirLater(D).catch(() => {}); }
    catch (e) { if (mine()) log('could not save ' + file + ' ' + String(e && e.message || e)); } finally { if (mine()) { busy = false; if (next !== null) { const t = next; next = null; go(t); } } } }
  return {soon: text => { if (busy) next = text; else go(text); }, now: text => { const was = busy; gen++; busy = false; next = null; if (was) for (const f of [A, B]) try { io.unlink(f); } catch {} keep(file, text, io); }, get busy() { return busy; }}; }
/** whole after a cut, with no copy kept: play counts, lists that can be made again */
export function swap(file, text, io = DISK) { io.put(file + '.new', text); io.rename(file + '.new', file); try { io.dir(path.dirname(file)); } catch {} }
export const kept = (file, log = () => {}, io = DISK) => { const a = whole(io, file); if (a.data) return a.data; const b = whole(io, file + '.prev'); if (b.data) log('save: ' + path.basename(file) + (a.no ? ' is gone' : ' could not be read') + ', the one before is used'); return b.data || null; };
