// Checked-against: ultra_update.mjs makeBundleUpdater (stage, swap, rollback, tidy), the updater of 0.3.6.2, renameat2(2), link(2). 23 Dec 2026.
// AN UPDATE NEVER LOSES A PLAYER'S FILE. The old way moved games and saves out of the running system into the half made one, then changed the folders over with two renames: power
// lost in between left them in a folder a later update threw away, or left no system folder at all. Now:
//   the player's files are LINKED into the new system (one file, two names, no room taken), so the running one stays whole; the two folders change places in ONE step (exchange);
//   a half finished folder goes only after every player's file in it is in the running system (rescue).
// A player's file is one in the system folder that the bundle did not bring ("own": the names the bundle brought).
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const lst = p => { try { return fs.lstatSync(p); } catch { return null; } };
export const ino = p => { const s = lst(p); return s ? s.ino : null; };
/** every file, link and folder under dir, folders before what is in them; sockets and the like are passed over */
export function* walk(dir, rel = '') { let es; try { es = fs.readdirSync(path.join(dir, rel), {withFileTypes: true}); } catch (e) { if (e.code === 'ENOENT') return; throw e; }   // (a folder that can't be read is not an empty one)
  for (const e of es) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) { yield {r, dir: true}; yield* walk(dir, r); } else if (e.isFile() || e.isSymbolicLink()) yield {r, dir: false}; } }

function sameFile(a, b) { const x = lst(a), y = lst(b); if (!x || !y) return false; if (x.ino === y.ino && x.dev === y.dev) return true;
  if (x.isSymbolicLink() || y.isSymbolicLink()) return x.isSymbolicLink() && y.isSymbolicLink() && fs.readlinkSync(a) === fs.readlinkSync(b);
  if (!x.isFile() || !y.isFile() || x.size !== y.size) return false;
  const f = fs.openSync(a, 'r'), g = fs.openSync(b, 'r'), p = Buffer.alloc(1 << 20), q = Buffer.alloc(1 << 20);
  try { for (;;) { const n = fs.readSync(f, p, 0, p.length, null); let m = 0; while (m < n) { const k = fs.readSync(g, q, m, n - m, null); if (!k) return false; m += k; } if (!n) return true; if (p.compare(q, 0, n, 0, n)) return false; } } finally { fs.closeSync(f); fs.closeSync(g); } }

/** the file a, at b too, in one step whatever b was; tmp: a name on the same drive. A copy where a link can't be made */
function place(a, b, tmp) { fs.rmSync(tmp, {force: true});
  try { fs.linkSync(a, tmp); } catch (e) { if (!['EXDEV', 'EPERM', 'EMLINK', 'ENOTSUP', 'EOPNOTSUPP'].includes(e.code)) throw e; const s = fs.lstatSync(a);
    if (s.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(a), tmp);
    else { fs.copyFileSync(a, tmp); try { fs.chownSync(tmp, s.uid, s.gid); } catch {} fs.chmodSync(tmp, s.mode & 0o7777); fs.utimesSync(tmp, s.atime, s.mtime); const f = fs.openSync(tmp, 'r+'); try { fs.fsyncSync(f); } finally { fs.closeSync(f); } } }
  fs.renameSync(tmp, b); fs.rmSync(tmp, {force: true}); }   // (renaming one name of a file onto another name of the same file leaves both: the spare name is taken away)

/** the folders down to `rel` under `to`, made like the ones under `from`; false when a file is in the way */
function folders(from, to, rel) { const parts = rel.split('/'); for (let i = 0; i <= parts.length; i++) { const r = parts.slice(0, i).join('/'), d = path.join(to, r), s = lst(d);
    if (s) { if (s.isDirectory() || (s.isSymbolicLink() && fs.statSync(d, {throwIfNoEntry: false})?.isDirectory())) continue; return false; }
    fs.mkdirSync(d, {recursive: true}); const o = lst(path.join(from, r)); if (o && o.isDirectory()) { try { fs.chownSync(d, o.uid, o.gid); } catch {} fs.chmodSync(d, o.mode & 0o7777); } } return true; }
const up = r => r.includes('/') ? r.slice(0, r.lastIndexOf('/')) : '';

export function makeSwap({U, log = () => {}}) {
  const TMP = path.join(U, '.placing'), aside = path.join(U, 'kept');
  // what can't stay under its own name (something newer has it) is kept beside, never thrown away
  const keepAside = (from, r, tag) => { const to = path.join(aside, tag); folders(from, to, up(r)); const b = path.join(to, r); if (lst(b) && !sameFile(path.join(from, r), b)) return keepAside(from, r, tag + '-'); if (!lst(b)) place(path.join(from, r), b, TMP); log('kept beside the newer one:', r); return b; };   // i18n-ok

  /** the player's files of `from`, in `to` as well: the newest of each, and what the player took away since an earlier try goes from `to`. `from` is not changed */
  function link(from, to, own, tag) { let n = 0;
    for (const {r, dir} of walk(from)) { if (own.has(r)) continue; const a = path.join(from, r), b = path.join(to, r);
      if (dir) { folders(from, to, r); continue; }
      if (!folders(from, to, up(r)) || lst(b)?.isDirectory()) { keepAside(from, r, tag); continue; }
      if (ino(a) !== ino(b)) place(a, b, TMP); n++; }
    for (const {r, dir} of [...walk(to)]) if (!dir && !own.has(r) && !lst(path.join(from, r))) fs.unlinkSync(path.join(to, r));   // (only names an earlier try put there: `own` has all the others)
    for (const {r, dir} of walk(from)) if (!dir && !own.has(r) && ino(path.join(from, r)) !== ino(path.join(to, r)) && !sameFile(path.join(from, r), path.join(to, r)) && !lst(path.join(aside, tag, r))) throw new Error('a file of the player is not in the new system: ' + r);
    return n; }

  /** straight after the exchange: what another program wrote into the old folder between the link and the exchange is brought over; strip: the player's names then go from the old folder */
  function after(old, live, own, tag, strip) {
    for (const {r, dir} of [...walk(old)]) { if (own.has(r) || dir) continue; const a = path.join(old, r), b = path.join(live, r), x = lst(a), y = lst(b);
      if (!y) { if (folders(old, live, up(r))) place(a, b, TMP); else keepAside(old, r, tag); }
      else if (x.ino !== y.ino && !y.isDirectory() && x.mtimeMs > y.mtimeMs && !sameFile(a, b)) place(a, b, TMP);
      else if (y.isDirectory()) keepAside(old, r, tag);
      if (strip) fs.unlinkSync(a); } }

  /** every player's file in the half finished folder `half` is in the running system `live` (put back where it is missing), then looked over again. own: null when the folder came from an updater that kept
   *  no list: then every name the running system lacks counts as the player's. linked: made by this code, so the running system never lost anything and what differs there is only newer */
  function rescue(half, live, own, tag, linked = false) { let back = 0; const mine = r => !(own && own.has(r));
    for (const {r, dir} of walk(half)) { if (dir || !mine(r)) continue; const a = path.join(half, r), b = path.join(live, r), y = lst(b);
      if (!y && folders(half, live, up(r))) { place(a, b, TMP); back++; }
      else if (!linked && (own || r.startsWith('state/')) && !sameFile(a, b)) keepAside(half, r, tag); }
    for (const {r, dir} of walk(half)) { if (dir || !mine(r)) continue; const a = path.join(half, r), b = path.join(live, r);   // the check: read again from the drive
      if (!lst(b) && !lst(path.join(aside, tag, r))) throw new Error('not put back: ' + r);
      if (!linked && (own || r.startsWith('state/')) && !sameFile(a, b) && !kept(tag, r, a)) throw new Error('not kept: ' + r); }
    if (back) log(back, 'files of the player put back from a half finished update'); return back; }   // i18n-ok
  const kept = (tag, r, a) => { let t = tag; for (; fs.existsSync(path.join(aside, t)); t += '-') if (sameFile(a, path.join(aside, t, r))) return true; return false; };

  /** two folders change places in one step (renameat2, RENAME_EXCHANGE: Node has no call for it). There is no moment with no system folder. Where it can't be done nothing is changed */
  function exchange(a, b) { const x = ino(a), y = ino(b); if (!x || !y) throw new Error('nothing to change over');
    execFileSync('python3', ['-I', '-c', 'import ctypes,os,sys\nc=ctypes.CDLL(None,use_errno=True)\nr=c.renameat2(-100,os.fsencode(sys.argv[1]),-100,os.fsencode(sys.argv[2]),2)\nsys.exit(os.strerror(ctypes.get_errno()) if r else 0)', a, b], {timeout: 60e3, stdio: ['ignore', 'ignore', 'pipe']});
    if (ino(a) !== y || ino(b) !== x) throw new Error('the two system folders did not change places'); }
  /** everything written so far is on the drive before the next step */
  const settle = () => execFileSync('sync', [], {timeout: 300e3, stdio: 'ignore'});
  return {link, after, rescue, exchange, settle}; }
