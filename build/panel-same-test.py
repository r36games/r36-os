#!/usr/bin/env python3
# Checked-against: bg-test.sh (six made-up trees, the new code alone). 19 Dec 2026.
# THE SCREEN CHECK GIVES THE OLD ANSWER: panel_match.py before and after it read in small pieces, on the same storage: every device tree given, as each of our
# cards holds it and turned into the maker's own form, at many places; cut short, with a block that cannot be read, slow, empty and full of noise.
#   python3 panel-same-test.py OLD.py NEW.py DTB_FOLDER DEVICE.json... [--real FILE...]
import sys, os, glob, json, struct, random, tempfile, importlib.util, builtins, time, io, resource
a = sys.argv[1:]; real = a[a.index('--real') + 1:] if '--real' in a else []; a = a[:a.index('--real')] if '--real' in a else a
OLD, NEW, DTB, DEVS = a[0], a[1], a[2], a[3:]; T = tempfile.mkdtemp(); ro, rp, bo = os.open, os.pread, builtins.open; BAD = None; SLOW = 0; PARTS = []
def load(p, n): s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
argv = sys.argv; sys.argv = ['x', DTB]; O, N = load(OLD, 'pm_old'), load(NEW, 'pm_new'); sys.argv = argv
hit = lambda at, n: BAD is not None and at < BAD + 4096 and at + n > BAD
class F:
    def __init__(s, p): s.f = bo(p, 'rb')
    def __enter__(s): return s
    def __exit__(s, *x): s.f.close()
    def read(s, n):
        time.sleep(SLOW * 4)
        if hit(0, min(n, os.fstat(s.f.fileno()).st_size)): raise OSError(5, 'Input/output error')
        return s.f.read(n)
dev = lambda p: T + '/' + os.path.basename(p)
def fake(m):
    class G:
        @staticmethod
        def glob(p): return ['/sys/block/mmcblk9'] if p == '/sys/block/mmcblk[0-9]' else PARTS if p.startswith('/sys/block/mmcblk9') else glob.glob(p)
    m.glob = G; m.open = lambda p, *x: F(dev(p)) if str(p).startswith('/dev/mmcblk9') else bo(p, *x)
    class OS: pass
    for k in dir(os): setattr(OS, k, getattr(os, k))
    def pread(fd, n, at):
        time.sleep(SLOW)
        if hit(at, min(n, max(0, os.fstat(fd).st_size - at))): raise OSError(5, 'Input/output error')
        return rp(fd, min(n, random.choice([n, n, 65536, 1 << 20])), at)     # (short reads, as a slow card gives)
    OS.pread = staticmethod(pread); OS.open = staticmethod(lambda p, f: ro(dev(p), f)); m.os = OS
fake(O); fake(N); names = [json.load(open(d)).get('panels', []) for d in DEVS]; trees = sorted(glob.glob(DTB + '/*.dtb')); n = bad = found = 0
def ans(m, fn):
    try: return fn(m)
    except Exception as e: return 'error ' + type(e).__name__      # (panel.py takes any error as: no answer)
def check(what):
    global n, bad, found
    for q in names + [None]:
        def f(m):
            if q is not None: return m.match(q, DTB)
            b = io.StringIO(); so = sys.stdout; sys.stdout = b
            try: m.main()
            finally: sys.stdout = so
            return b.getvalue()
        x, y = ans(O, f), ans(N, f); n += 1; found += bool(x) and 'error' not in str(x)
        if x != y: bad += 1; print('DIFFERENT', what, x, y)
def put(size, items, name='mmcblk9p1'):
    with bo(T + '/' + name, 'wb') as o:
        o.truncate(size)
        for at, b in items: o.seek(at); o.write(b[:max(0, size - at)])
def vendor(blob):      # the maker's own form: the same commands in a panel-init-sequence property
    c = O.commands(blob); v = b''.join(bytes([0x15, 0, len(x) // 2]) + bytes.fromhex(x) for x in c if len(x) // 2 < 256); nm = b'panel-init-sequence\0'
    st = struct.pack('>I', 1) + b'\0\0\0\0' + struct.pack('>III', 3, len(v), 0) + v + b'\0' * (-len(v) % 4) + struct.pack('>III', 2, 9, 0); st += b'\0' * max(0, 5000 - len(st)); so = 56
    return struct.pack('>10I', 0xd00dfeed, so + len(st) + len(nm), so, so + len(st), 40, 17, 16, 0, len(nm), len(st)) + b'\0' * 16 + st + nm
random.seed(7); M = 1 << 20; PARTS[:] = ['/sys/block/mmcblk9/mmcblk9p1']
for t in trees:
    b = bo(t, 'rb').read()
    for k, x in (('ours', b), ('maker', vendor(b))): put(24 * M, [(random.choice([0, 4 * M - 2, 4 * M, 8 * M - len(x) // 2, 12 * M - 1, random.randrange(20 * M)]), x)]); check(f'{os.path.basename(t)} {k}')
e = [bo(t, 'rb').read() for t in trees if O.commands(bo(t, 'rb').read())]; print(len(trees), 'device trees,', len(e), 'with screen commands')
for i in range(40):      # several trees on one storage, some cut off by its end, sizes that are not whole pieces
    sz = random.choice([130 * M, 128 * M, 127 * M + 5, 16 * M + 3, 4 * M, 4 * M + 4, 70000]); put(sz, [(random.randrange(sz), random.choice([random.choice(e), vendor(random.choice(e)), b'\xd0\x0d\xfe\xed', os.urandom(3000)])) for _ in range(random.randrange(1, 6))]); check(f'mixed {i} {sz}')
for at in (0, 5 * M, 4 * M - 4096, 15 * M): 
    for p in (1 * M, 9 * M): BAD = at; put(16 * M, [(p, vendor(e[0]))]); check(f'unreadable at {at}, tree at {p}')
PARTS.append('/sys/block/mmcblk9/mmcblk9p2'); BAD = 5 * M; put(16 * M, [(1 * M, vendor(e[0]))]); put(5 * M, [(2 * M, vendor(e[3]))], 'mmcblk9p2'); check('first part unreadable, second good'); BAD = None
PARTS[:] = PARTS[:1]; SLOW = 0.25; put(16 * M, [(7 * M, vendor(e[1]))]); check('very slow'); SLOW = 0
put(0, []); check('empty'); os.remove(T + '/mmcblk9p1'); check('no such drive'); put(8 * M, [(0, os.urandom(8 * M))]); check('noise')
for end in range(1, 9): put(8 * M, [(8 * M - end, b'\xd0\x0d\xfe\xed')]); check(f'a mark {end} bytes before the end')
for f in real:
    os.path.exists(T + '/mmcblk9p1') and os.remove(T + '/mmcblk9p1'); os.symlink(os.path.abspath(f), T + '/mmcblk9p1'); check('real ' + f); print('real', os.path.basename(f), ans(N, lambda m: m.match(names[0], DTB)))
print(n, 'comparisons,', found, 'with an answer,', bad, 'different'); sys.exit(1 if bad or not found else 0)
