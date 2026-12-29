// Checked-against: ultra-run.mjs readFile/readFileSync and ultra_worker_boot.mjs (the only two places a game's files are read), ultra_coming.mjs (a file that is not here: {away: true} is answered with 503), ultra_store_client.mjs (.ultra-store.json: size and sha256 of every file), Linux fs/fat/namei_vfat.c vfat_rename and file.c fat_file_fsync (v6.12). 25 Dec 2026.
// A GAME'S BIG FILES ON THE GAMES DRIVE (our notes, "0.3.14: added games on the games drive"). Code, pages, JSON, shaders, small files and the signed list stay on the system drive. Pictures, sounds and models over 256 KB may lie on the games drive, each named by its sum:
//   <games>/<id>/.big.json      {v: 1, files: {"assets/road.ktx2": {sha256, size}}}, on the system drive: which files of this game are not beside it
//   /games/.r36/big/<aa>/<sha256>    (aa: its first two letters, so that no FAT folder holds thousands of long names) one copy for both system sides, for the old and the new version, and for every game that has the same file
// A computer can write to that drive and games run with full rights. So the sum is worked out at EVERY read, over the very bytes that are then handed on; they are never read a second time after it. Nothing else decides: not the name, not the size, not the date.
// WHAT THE GAMES DRIVE PROMISES (FAT, no journal): what was flushed is on the card. A rename first writes the new name and then takes the old one away, with no order kept when the power goes: afterwards there may be the new name, the old one, both on the same bytes, or neither. put() is made so that each of these
// is harmless: a file that is missing, short or bent is fetched again. Because of "both", a left over .part is only taken away by halves() and tidy(), which run after the drive's own check at the start of the console (r36-fat-check).
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import path from 'node:path'; import crypto from 'node:crypto'; import {spawnSync} from 'node:child_process';
export const BIG_FROM = 256 * 1024, LIST = '.big.json', KINDS = /\.(ktx2?|basis|png|jpe?g|webp|hdr|exr|dds|raw|bin|glb|wav|ogg|oga|opus|mp3|m4a|aac|flac)$/i, SUM = /^[0-9a-f]{64}$/;
export const bigDir = () => process.env.ULTRA_BIG_DIR || '/games/.r36/big';
/** may this file of a game lie on the games drive? Everything not named here stays on the system drive */
// (what the menu itself shows of a game stays beside it: the menu, the loading picture and the Store page read those without this file. own: the pictures the game's settings file names for that, ownOf)
export const mayBeBig = (rel, size, own = null) => size > BIG_FROM && KINDS.test(rel) && !/^(art|shell|pack|screenshots)\//.test(rel) && !rel.split('/').some(p => p.startsWith('.')) && !(own && own.has(rel));
export const ownOf = dir => { try { const a = JSON.parse(fs.readFileSync(path.join(dir, 'ultra-game.json'), 'utf8')).art; return new Set(Object.values(a && typeof a === 'object' ? a : {}).filter(x => typeof x === 'string').map(x => path.posix.normalize(x))); } catch { return new Set(); } };
/** where a big file lies */
export const fileOf = (big, sha256) => path.join(big, sha256.slice(0, 2), sha256);
/** MAY GAMES' FILES GO THERE NOW? The drive is mounted, may be written, is not with a computer, and no system is on trial (a console that went back to 0.3.13 or older would find holes in its games) */
export function bigReady({env = process.env, read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }, there = fs.existsSync} = {}) { if (env.ULTRA_BIG_DIR) return !env.ULTRA_BIG_OFF;
  if (!there('/etc/r36/version') || there(env.R36_USB_DRIVE_FLAG || '/run/r36-usb-drive') || !there('/games/.r36games')) return false; const m = read('/proc/mounts').split('\n').map(l => l.split(' ')).find(f => f[1] === '/games'); if (!m || !/^rw(,|$)/.test(m[3])) return false;
  const s = read('/boot/firmware/r36slot.txt'); return !/^r36try=\S/m.test(s); }
// Asked for in pieces of this size, as node's own readFile does, and never a whole file at once: during a cold start the chip's prepared shaders come off the same card, and behind one ask of 11 MB each of them waited. Blackline sends its
// shaders one by one and stretches every rest after a late answer: 1.5 to 2 s more until it was ready (Raspberry Pi, 25 Dec 2026; the sum itself cost nothing that could be measured)
export const PIECE = 512 * 1024;
const sumOf = b => crypto.createHash('sha256').update(b).digest('hex');
const away = (rel, why) => Object.assign(new Error('not usable on the games drive (' + why + '): ' + rel), {away: true, big: why, rel});   // i18n-ok

/** the list of a game folder: null when all its files are beside it. A list that cannot be read, or says something odd, is an error and never "nothing is big": the game would start with holes */
export function listOf(dir, name = LIST) { let t; try { t = fs.readFileSync(path.join(dir, name), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const j = JSON.parse(t), files = new Map(); if (j.v !== 1 || !j.files || typeof j.files !== 'object') throw new Error('not a list of big files: ' + dir);   // i18n-ok
  for (const [rel, f] of Object.entries(j.files)) { if (!f || !SUM.test(f.sha256) || !(f.size > 0) || rel !== path.posix.normalize(rel) || rel.startsWith('..') || rel.startsWith('/')) throw new Error('not a list of big files: ' + rel); files.set(rel, {sha256: f.sha256, size: f.size}); }   // i18n-ok
  return files.size ? files : null; }

/** before a game starts: which of its big files are not there or not of the right size. Only the drive's own table is read: a quick, early word; the reads decide */
export function missing(dir, {big = bigDir(), list = listOf(dir)} = {}) { const out = []; if (list) for (const [rel, f] of list) { let s = -1; try { s = fs.statSync(fileOf(big, f.sha256)).size; } catch {} if (s !== f.size) out.push({rel, ...f, has: s}); } return out; }

/** what a game ends with when one of its files on the games drive cannot be used: the menu then says so (home.mjs, the card "files"), the Store fetches them again, and it does not count as a version that did not start */
export const FILES_GONE = 96, LOST = 'ultra-big-lost';
/** has this folder anything that could move? */
export function hasBig(dir) { const own = ownOf(dir), w = (p, rel) => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { const r = rel + e.name; if (e.isDirectory()) { if (!e.name.startsWith('.') && w(path.join(p, e.name), r + '/')) return true; } else if (e.isFile() && KINDS.test(r) && mayBeBig(r, fs.statSync(path.join(p, e.name)).size, own)) return true; } return false; }; try { return w(dir, ''); } catch { return false; } }
/** the reader for one game: null when nothing of it is big (nothing to ask, nothing to pay). covers(file) says whether this file is one of them; read and readSync give its bytes, or throw {away: true} */
export function bigFiles(dir, {big = bigDir(), log = () => {}, gone = () => {}, sum = async b => Buffer.from(await crypto.webcrypto.subtle.digest('SHA-256', b)).toString('hex')} = {}) {
  const list = listOf(dir); if (!list) return null; const roots = [path.resolve(dir)]; try { const r = fs.realpathSync(dir); if (r !== roots[0]) roots.push(r); } catch {}   // (a Store game's tile is a link to its folder)
  const nameOf = f => { const p = path.resolve(f instanceof URL ? decodeURIComponent(f.pathname) : String(f)); for (const r of roots) if (p.startsWith(r + path.sep)) return p.slice(r.length + 1).split(path.sep).join('/'); return ''; };
  const said = new Set(), no = (rel, why) => { if (!said.has(rel)) { said.add(rel); log('games drive:', why, rel); } gone(rel, why); return away(rel, why); }, as = (b, enc) => { const e = typeof enc === 'string' ? enc : enc && enc.encoding; return e ? b.toString(e) : b; };
  // (read whole into memory of our own, the size first: a file somebody swapped for a huge one is not read at all)
  const got = (rel, f, b, h) => { if (b.length !== f.size || h !== f.sha256) throw no(rel, 'not the file that was signed'); return b; };
  const lost = (rel, e) => e.away ? e : no(rel, e.code === 'ENOENT' ? 'missing' : 'cannot be read (' + (e.code || e.message) + ')');
  return {list, covers: f => list.has(nameOf(f)),
    /** is it there, by its size? (a game still arriving waits for it, ultra_coming.mjs) */
    here(file) { const f = list.get(nameOf(file)); try { return !!f && fs.statSync(fileOf(big, f.sha256)).size === f.size; } catch { return false; } },
    readSync(file, enc) { const rel = nameOf(file), f = list.get(rel); try { const d = fs.openSync(fileOf(big, f.sha256), 'r'); try { if (fs.fstatSync(d).size !== f.size) throw no(rel, 'not the size that was signed'); const b = Buffer.allocUnsafeSlow(f.size); let n = 0; for (let k; n < f.size && (k = fs.readSync(d, b, n, Math.min(PIECE, f.size - n), n)); n += k); return as(got(rel, f, b.subarray(0, n), sumOf(b.subarray(0, n))), enc); } finally { fs.closeSync(d); } } catch (e) { throw lost(rel, e); } },
    // (the sum is worked out on a thread of the pool, as the read is: the picture on the screen does not wait for it)
    async read(file, enc) { const rel = nameOf(file), f = list.get(rel); let d; try { d = await fsp.open(fileOf(big, f.sha256), 'r'); if ((await d.stat()).size !== f.size) throw no(rel, 'not the size that was signed'); const b = Buffer.allocUnsafeSlow(f.size); let n = 0; for (;;) { const {bytesRead: k} = await d.read(b, n, Math.min(PIECE, f.size - n), n); n += k; if (!k || n >= f.size) break; } const w = b.subarray(0, n); return as(got(rel, f, w, await sum(w)), enc); } catch (e) { throw lost(rel, e); } finally { if (d) await d.close().catch(() => {}); } }}; }

// WHOSE HALF-WRITTEN FILE IS IT (27 Dec 2026)? Its name says which start of the console wrote it, which program, and when that program began: <sum>.<start>-<number>-<began>.part. After a cut the start is another one; within one start a number can be given out again, but not with the same beginning. No clock is asked: an R36S has none that runs while it is off
const rd = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }, bootOf = () => rd('/proc/sys/kernel/random/boot_id').slice(0, 8) || '00000000', beganAt = p => rd('/proc/' + p + '/stat').split(') ').pop().split(' ')[19] || '0';
export const markOf = (pid = process.pid) => bootOf() + '-' + pid + '-' + beganAt(pid);
/** does the program that began to write this still run? */
export const writing = mark => { const p = mark.split('-')[1]; return mark === markOf() || beganAt(p) !== '0' && mark === markOf(p); };
// (only a number in the name: from before 27 Dec, never in a released system. Nothing writes such a file any more, so whoever began it is gone)
const HALF = /^[0-9a-f]{64}\.(?:([0-9a-f]{8}-\d+-\d+)|\d+)\.part$/, dead = (f, alive) => { const m = HALF.exec(f); return !!m && !(m[1] && alive(m[1])); };
/** what a cut left half written goes, at every start, with or without the Store. Only by its name: a whole file, a loading that goes on later (<sum>.part) and what somebody is writing now all stay, and no list has to be read for it */
export function halves({big = bigDir(), alive = writing} = {}) { let n = 0, bytes = 0, tops = []; try { tops = fs.readdirSync(big); } catch {}
  for (const a of tops) { if (!/^[0-9a-f]{2}$/.test(a)) continue; const d = path.join(big, a); let names = []; try { names = fs.readdirSync(d); } catch {} for (const f of names) if (dead(f, alive)) try { const s = fs.statSync(path.join(d, f)).size; fs.unlinkSync(path.join(d, f)); n++; bytes += s; } catch {} } return {n, bytes}; }

const flushDir = d => { try { const f = fs.openSync(d, 'r'); try { fs.fsyncSync(f); } finally { fs.closeSync(f); } } catch {} };
/** what the card itself holds, not what memory remembers of it: flushed, then the remembered pages are let go (node has no word for that) */
function fromCard(f) { spawnSync('/usr/bin/python3', ['-I', '-c', 'import os,sys\nf=os.open(sys.argv[1],os.O_RDONLY)\nos.posix_fadvise(f,0,0,os.POSIX_FADV_DONTNEED)', f], {stdio: 'ignore', timeout: 10e3}); return sumFile(f); }
export function sumFile(f) { const h = crypto.createHash('sha256'), b = Buffer.allocUnsafe(1 << 20), d = fs.openSync(f, 'r'); try { for (let n; (n = fs.readSync(d, b, 0, b.length, null)) > 0;) h.update(b.subarray(0, n)); } finally { fs.closeSync(d); } return h.digest('hex'); }
/** one file onto the games drive: another name first, flushed, read back from the card and summed, only then its own name. from: a file, or an iterable of buffers. A file that is there and right is not written again. -> 'there' or 'written'; what went wrong is thrown and leaves no file under the sum's name */
export async function put(from, sha256, size, {big = bigDir(), back = fromCard} = {}) { if (!SUM.test(sha256)) throw new Error('not a sum'); const at = fileOf(big, sha256), dir = path.dirname(at); fs.mkdirSync(dir, {recursive: true}); const part = at + '.' + markOf() + '.part';
  try { if (fs.statSync(at).size === size && back(at) === sha256) return 'there'; } catch {}
  const d = fs.openSync(part, 'w'); try { try { let n = 0; for await (const b of typeof from === 'string' ? fs.createReadStream(from, {highWaterMark: 1 << 20}) : from) { if ((n += b.length) > size) throw new Error('longer than signed'); for (let o = 0; o < b.length;) o += fs.writeSync(d, b, o); } if (n !== size) throw new Error('shorter than signed'); fs.fsyncSync(d); } finally { fs.closeSync(d); }   // i18n-ok
    if (back(part) !== sha256) throw new Error('the card did not keep it as it was written'); fs.renameSync(part, at); flushDir(dir); return 'written'; } catch (e) { try { fs.unlinkSync(part); } catch {} throw e; } }   // i18n-ok

/** many files at once: flushed, and the remembered pages let go, so that whoever sums them next reads the card itself (one start of python for all of them) */
export function toCard(files) { for (let i = 0; i < files.length; i += 200) spawnSync('/usr/bin/python3', ['-I', '-c', 'import os,sys\nfor n in sys.argv[1:]:\n try:\n  f=os.open(n,os.O_RDONLY);os.fsync(f);os.posix_fadvise(f,0,0,os.POSIX_FADV_DONTNEED);os.close(f)\n except OSError: pass', ...files.slice(i, i + 200)], {stdio: 'ignore', timeout: 120e3}); }
/** the list, flushed before it counts; no files: no list */
export function writeList(dir, files, name = LIST) { const at = path.join(dir, name); if (!Object.keys(files).length) { try { fs.unlinkSync(at); } catch {} return; }
  const d = fs.openSync(at + '.tmp', 'w'); try { fs.writeSync(d, JSON.stringify({v: 1, files})); fs.fsyncSync(d); } finally { fs.closeSync(d); } fs.renameSync(at + '.tmp', at); flushDir(dir); }
export const NEXT = LIST + '.next';   // (what a move is about to name. tidy() counts it too, so nothing that has just been written is taken away before the list names it)
/** a game that is on the console: its big files go to the games drive, in idle time. files: {rel: {size, sha256}} from its signed list; without one the sums are worked out here (a game from a computer). go(): asked before each file, false stops it.
 *  First every file is there and right, then the list says so, only then the ones beside it go: cut off anywhere, the game is whole, and the next call goes on. -> {n, bytes, stopped} moved */
export async function moveOut(dir, files = null, {big = bigDir(), back = fromCard, go = () => true} = {}) { const own = ownOf(dir), old = Object.fromEntries(listOf(dir) || []), all = [];
  for (const e of fs.readdirSync(dir, {recursive: true, withFileTypes: true})) if (e.isFile()) { const f = path.join(e.parentPath || e.path, e.name), rel = path.relative(dir, f).split(path.sep).join('/'), size = fs.statSync(f).size; if (mayBeBig(rel, size, own)) all.push({rel, f, size}); }
  if (!all.length) return {n: 0, bytes: 0}; const list = {...old}; let bytes = 0;
  for (const x of all) { if (!await go()) return {n: 0, bytes: 0, stopped: true}; const s = files && files[x.rel]; x.sha256 = sumFile(x.f); if (s && s.sha256 !== x.sha256) throw new Error('not the file that was signed: ' + x.rel); list[x.rel] = {sha256: x.sha256, size: x.size}; }   // i18n-ok
  writeList(dir, list, NEXT); for (const x of all) { if (!await go()) return {n: 0, bytes: 0, stopped: true}; await put(x.f, x.sha256, x.size, {big, back}); bytes += x.size; }
  for (const x of all) if (fs.statSync(fileOf(big, x.sha256)).size !== x.size) throw new Error('gone again from the games drive: ' + x.rel);   // i18n-ok
  fs.renameSync(path.join(dir, NEXT), path.join(dir, LIST)); flushDir(dir); for (const x of all) fs.unlinkSync(x.f); return {n: all.length, bytes}; }
/** a game folder from somewhere else (unpacked, on whatever drive) becomes one of ours at dir, a folder no menu shows yet: big files straight to the games drive, the rest beside. The list is written first, so tidy() leaves them alone. skip(name): what stays out. on: false puts everything beside. move: from is a scratch folder on the same drive as dir, so small files are moved, not copied. A folder that was one of ours before (taken off, and put back) still has its list: its big files are on the drive, or it does not come in */
export async function bringIn(from, dir, {big = bigDir(), back = fromCard, on = true, move = false, skip = () => false} = {}) { const own = ownOf(from), had = Object.fromEntries(listOf(from) || []), list = {}, small = [], large = []; let bytes = 0;
  for (const m of missing(from, {big})) throw new Error('some of its files are gone from the games drive: ' + m.rel); Object.assign(list, had);   // i18n-ok
  const walk = p => { for (const e of fs.readdirSync(p, {withFileTypes: true})) { if (skip(e.name) || e.name.startsWith(LIST)) continue; const f = path.join(p, e.name), rel = path.relative(from, f).split(path.sep).join('/'); if (e.isDirectory()) walk(f); else if (e.isFile()) { const size = fs.statSync(f).size; (on && mayBeBig(rel, size, own) ? large : small).push({f, rel, size}); } } }; walk(from);
  fs.mkdirSync(dir, {recursive: true}); for (const x of large) list[x.rel] = {sha256: x.sha256 = sumFile(x.f), size: x.size}; writeList(dir, list);
  for (const x of small) { const to = path.join(dir, x.rel); fs.mkdirSync(path.dirname(to), {recursive: true}); if (move) fs.renameSync(x.f, to); else fs.copyFileSync(x.f, to); } for (const x of large) { await put(x.f, x.sha256, x.size, {big, back}); bytes += x.size; } return {n: large.length, bytes}; }

/** all of a game's big files back beside it, checked, and no list any more: for a computer that works on the folder itself (the devkit) */
export function bringBack(dir, {big = bigDir()} = {}) { const list = listOf(dir); if (!list) return 0; for (const [rel, f] of list) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(fileOf(big, f.sha256), to + '.part'); if (sumFile(to + '.part') !== f.sha256) { fs.unlinkSync(to + '.part'); throw away(rel, 'not the file that was signed'); } fs.renameSync(to + '.part', to); } fs.unlinkSync(path.join(dir, LIST)); return list.size; }

/** takes away what no game names any more. sites: every folder that holds game folders (the menu's, the Store's incoming and old ones, what was taken off); one that cannot be read, or one list that cannot, and nothing at all goes. The first has to be there; any other that is not there has no games. What a program that is no longer running had half written goes too; a download that stopped (.part) stays as long as its file is named */
export function tidy(sites, {big = bigDir(), log = () => {}, alive = writing} = {}) { const keep = new Set(); try { for (const s of sites) { let es; try { es = fs.readdirSync(s); } catch (e) { if (e.code === 'ENOENT' && s !== sites[0]) continue; throw e; }
      for (const e of es) { const d = path.join(s, e); try { if (!fs.statSync(d).isDirectory()) continue; } catch { continue; } for (const n of [LIST, NEXT]) { const l = listOf(d, n); if (l) for (const f of l.values()) keep.add(f.sha256); } } } } catch (e) { log('games drive: nothing taken away:', e.message); return null; }   // i18n-ok
  let n = 0, bytes = 0, tops = []; try { tops = fs.readdirSync(big); } catch {} for (const a of tops) { if (!/^[0-9a-f]{2}$/.test(a)) continue; let names = []; try { names = fs.readdirSync(path.join(big, a)); } catch {}
    for (const f of names) { const m = /^([0-9a-f]{64})(\.[\w.-]+)?$/.exec(f); if (!m || HALF.test(f) && !dead(f, alive) || keep.has(m[1]) && (!m[2] || m[2] === '.part')) continue; try { const s = fs.statSync(path.join(big, a, f)).size; fs.unlinkSync(path.join(big, a, f)); n++; bytes += s; } catch {} } try { fs.rmdirSync(path.join(big, a)); } catch {} }
  return {n, bytes}; }
