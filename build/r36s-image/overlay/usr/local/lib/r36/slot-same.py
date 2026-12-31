#!/usr/bin/python3 -I
# Checked-against: slot.sh write (live: cp -ax of a private view of / with four places covered; lay: the update's files over it; e2fsck afterwards), saves-join.sh, bring-over.sh. 29 Dec 2026.
# THE OTHER SIDE MADE THE SAME, NOT MADE ANEW. An update of 1.8 MB took 5 to 9 minutes, nearly all of it for copying a whole system onto a side that held almost the same one. Here every path of the running system is compared with the other side's,
# its bytes too, not only size and date, and only what differs is written. Afterwards the other side is what cp -ax would have left there. Cut off at any moment, the next run finds what is done to be the same and does the rest.
#   slot-same.py fill FROM TO     says "pct N copy" (0 to 80) as it goes. The list of what was written: TO's own check below reads it from LIST
#   slot-same.py read FROM TO     after TO was taken off and put back (so it comes from the card): everything that was written is read again and compared
#   slot-same.py laid UPDATE TO   every file the update brings is on TO, byte for byte (games that are not the system's own are left out, as lay does, and so is the mark READY of a folder the updater staged)
# (30 Dec 2026) THE STAGED FOLDER'S OWN MARK IS NO FILE OF THE UPDATE. An update that comes by itself lies in a folder the runtime marks with a file READY (ultra_update.mjs: "only when all of it is on the drive"). slot.sh laid it onto the new
# side with the rest and took it off there again; laid then looked for it and stopped every such update at its last check: "did not read back the same: /READY". It was in 0.3.17, 0.3.18 and 0.3.18.1, and no console running one of them could
# take an update over Wi-Fi (seen on an R36 Ultra, 19 minutes of writing each try). An update sent from a computer has no such mark, so those went through. Now lay leaves the mark out and laid does not ask for it; and what laid does find
# wrong it says by its kind: not there, a link, another size, or from which byte on.
# (No file is waited for by itself, on a card that would take minutes: all of it is written out at the end, and then read back.) Any fault: exit 1 with one line, and slot.sh takes the road of before, the whole copy onto a new file system. It never writes outside TO, and never on FROM.
import errno, os, stat, sys, time
LIST = os.environ.get('R36_SAME_LIST', '/run/r36-slot-same.list'); N = 1 << 20
def die(w): print(w); sys.exit(1)
def attrs(p):
    try: return {k: os.getxattr(p, k, follow_symlinks=False) for k in os.listxattr(p, follow_symlinks=False)}
    except OSError as e:
        if e.errno in (errno.ENOTSUP, errno.EPERM): return {}
        raise
def same_bytes(a, b, tell=None):
    with open(a, 'rb', buffering=0) as x, open(b, 'rb', buffering=0) as y:
        for f in (x, y): os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_SEQUENTIAL)
        while True:
            p, q = x.read(N), y.read(N)
            if tell: tell(len(p))
            while len(q) < len(p):
                m = y.read(len(p) - len(q))
                if not m: return False
                q += m
            if p != q: return False
            if not p: return True
class Same:
    def __init__(s, src, dst): s.src, s.dst = os.fsencode(src), os.fsencode(dst); s.dev = os.lstat(src).st_dev; s.links = {}; s.wrote = []; s.gone = 0; s.done = 0; v = os.statvfs(src); s.all = max(1, (v.f_blocks - v.f_bfree) * v.f_frsize); s.said = -1; s.kept = 0
    def tell(s, n):
        s.done += n; p = min(80, s.done * 80 // s.all)
        if p != s.said: s.said = p; print('pct', p, 'copy', flush=True)
    def away(s, p):
        """takes away what must not be there. Never through a link, never onto another drive"""
        st = os.lstat(p)
        if stat.S_ISDIR(st.st_mode):
            if os.path.ismount(p): die('something is mounted on the other side')
            for e in os.scandir(p): s.away(e.path)
            os.rmdir(p)
        else: os.unlink(p)
    def dress(s, a, b, st, mode=True):
        """owner, mode, attributes and date, as the source has them"""
        now = os.lstat(b)
        if (now.st_uid, now.st_gid) != (st.st_uid, st.st_gid): os.chown(b, st.st_uid, st.st_gid, follow_symlinks=False); now = os.lstat(b)
        if mode and stat.S_IMODE(now.st_mode) != stat.S_IMODE(st.st_mode): os.chmod(b, stat.S_IMODE(st.st_mode))
        want, have = attrs(a), attrs(b)
        for k in have.keys() - want.keys(): os.removexattr(b, k, follow_symlinks=False)
        for k, v in want.items():
            if have.get(k) != v: os.setxattr(b, k, v, follow_symlinks=False)
        if os.lstat(b).st_mtime_ns != st.st_mtime_ns: os.utime(b, ns=(st.st_atime_ns, st.st_mtime_ns), follow_symlinks=False)
    def write(s, a, b, st):
        with open(a, 'rb', buffering=0) as x, open(b, 'xb', buffering=0) as y:
            while True:
                d = x.read(N)
                if not d: break
                y.write(d) if len(d) == 0 else s.put(y, d)
                s.tell(len(d))
        s.wrote.append(b[len(s.dst):])
    @staticmethod
    def put(y, d):
        v = memoryview(d)
        while v: v = v[y.write(v):]
    def one(s, a, b):
        try: st = os.lstat(a)
        except FileNotFoundError: s.gone += 1; return      # (a log turned over while we look: left out, as the whole copy does)
        try: have = os.lstat(b)
        except FileNotFoundError: have = None
        T = stat.S_IFMT(st.st_mode)
        if have and stat.S_IFMT(have.st_mode) != T: s.away(b); have = None
        if T == stat.S_IFDIR:
            if have is None: os.mkdir(b, 0o700)
            names = [] if st.st_dev != s.dev else sorted(e.name for e in os.scandir(a))      # (another drive, or one of the covers: the folder, and nothing in it)
            keep = set(names)
            for e in list(os.scandir(b)):
                if e.name not in keep and not (b == s.dst and e.name == b'lost+found'): s.away(e.path)
            for n in names: s.one(os.path.join(a, n), os.path.join(b, n))
            s.dress(a, b, st); return
        key = (st.st_dev, st.st_ino) if st.st_nlink > 1 and T == stat.S_IFREG else None; first = s.links.get(key) if key else None
        if first:
            if have is None or (have.st_dev, have.st_ino) != s.ino(first):
                if have: os.unlink(b)
                os.link(first, b, follow_symlinks=False)
            return
        if T == stat.S_IFREG:
            # (a file that shares its bytes with another one over there, but not here, is written by itself: a write into it would change both)
            if have and (have.st_nlink > 1 and not s.ours(have, st)): os.unlink(b); have = None
            try:
                before = s.done
                if have is None or have.st_size != st.st_size or not same_bytes(a, b, s.tell):
                    s.done = before
                    if have: os.unlink(b)
                    s.write(a, b, st)
                else: s.kept += 1
            except FileNotFoundError:
                if os.path.lexists(a): raise
                s.gone += 1
                if os.path.lexists(b): os.unlink(b)
                return
        elif T == stat.S_IFLNK:
            if have is None or os.readlink(a) != os.readlink(b):
                if have: os.unlink(b)
                os.symlink(os.readlink(a), b)
        elif T in (stat.S_IFCHR, stat.S_IFBLK):
            if have is None or have.st_rdev != st.st_rdev:
                if have: os.unlink(b)
                os.mknod(b, T | 0o600, st.st_rdev)
        elif T in (stat.S_IFIFO, stat.S_IFSOCK):
            if have is None: os.mknod(b, T | 0o600)
        s.dress(a, b, st, T != stat.S_IFLNK)
        if key: s.links[key] = b
    @staticmethod
    def ino(p): q = os.lstat(p); return (q.st_dev, q.st_ino)
    @staticmethod
    def ours(have, st): return st.st_nlink > 1
def fill(src, dst):
    s = Same(src, dst); t = time.monotonic(); s.one(s.src, s.dst); os.sync()
    with open(LIST, 'wb') as f: f.write(b'\0'.join(s.wrote))
    print(f'same: {s.kept} files kept, {len(s.wrote)} written, {s.gone} went away meanwhile, {round(time.monotonic() - t)} s')
def read(src, dst):
    l = [p for p in open(LIST, 'rb').read().split(b'\0') if p]; src, dst = os.fsencode(src), os.fsencode(dst)
    for p in l:
        a, b = src + p, dst + p
        try:
            t = os.lstat(a)
            if same_bytes(a, b): continue
            if os.lstat(a).st_mtime_ns != os.lstat(b).st_mtime_ns or os.lstat(a).st_size != os.lstat(b).st_size: continue      # (a log that went on being written here)
        except FileNotFoundError:
            if not os.path.lexists(a): continue
        die('a file did not read back the same: ' + os.fsdecode(p))
    print('read back:', len(l))
def first_other(a, b):
    """where two files of one size first differ, None when they are the same"""
    at = 0
    with open(a, 'rb', buffering=0) as x, open(b, 'rb', buffering=0) as y:
        for f in (x, y): os.posix_fadvise(f.fileno(), 0, 0, os.POSIX_FADV_SEQUENTIAL)
        while True:
            p, q = x.read(N), y.read(N)
            while len(q) < len(p):
                m = y.read(len(p) - len(q))
                if not m: break
                q += m
            if p != q: return at + next((i for i in range(min(len(p), len(q))) if p[i] != q[i]), min(len(p), len(q)))
            if not p: return None
            at += len(p)
def laid(up, dst):
    up, dst = os.fsencode(up), os.fsencode(dst); f = up + b'/usr/local/lib/r36/system-folders'
    own = set(open(f, 'rb').read().split(b'\n')) if os.path.exists(f) and os.path.getsize(f) else None; n = 0
    for d, dirs, files in os.walk(up):
        if d == up + b'/opt/r36/games' and own is not None: dirs[:] = [x for x in dirs if x in own]; files = [x for x in files if x in own]
        if d == up: files = [x for x in files if x != b'READY']   # (the staged folder's own mark: lay leaves it out too)
        for x in files:
            a = os.path.join(d, x); b = dst + a[len(up):]; r = os.fsdecode(a[len(up):])
            if os.path.islink(a):
                if not os.path.islink(b): die('a link of the update is not on the new side: ' + r)
                if os.readlink(a) != os.readlink(b): die('a link of the update points elsewhere on the new side: ' + r)
            elif os.path.islink(b): die('a file of the update is a link on the new side: ' + r)
            elif not os.path.isfile(b): die('a file of the update is not on the new side: ' + r)
            elif os.path.getsize(a) != os.path.getsize(b): die('a file of the update has another size on the new side, %d bytes for %d: %s' % (os.path.getsize(b), os.path.getsize(a), r))
            else:
                at = first_other(a, b)
                if at is not None: die('a file of the update did not read back the same, from byte %d of %d on: %s' % (at, os.path.getsize(a), r))
            n += 1
    print('the update, read back:', n)
if __name__ == '__main__':
    if len(sys.argv) != 4 or sys.argv[1] not in ('fill', 'read', 'laid'): die('slot-same.py fill|read|laid FROM TO')
    sys.setrecursionlimit(5000)
    try: {'fill': fill, 'read': read, 'laid': laid}[sys.argv[1]](sys.argv[2], sys.argv[3])
    except OSError as e: die('not done: ' + str(e))
