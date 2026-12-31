#!/usr/bin/env python3
# Checked-against: menu-mend.sh ("fell" asks it before memory is let go), readahead.py (its list names the parts of files that a start of the menu reads), home.sh (the startup snapshot). 29 Dec 2026.
# IS WHAT MEMORY HOLDS OF THE CARD WHAT THE CARD HAS? A file is read from the card once and stays in memory; every later start takes it from there. On two real Ultras a piece of it was wrong there and right on the card: a script of the menu (28 Dec, 43 starts
# in a row died with a SyntaxError) and a program file (29 Dec, six died with SIGSEGV). Node catches that signal itself, so the kernel never says where it was. This holds the pages that are in memory now against the same pages read straight
# from the card, for every file that a start reads, and names the ones that differ. It only reads, brings nothing new into memory, and stops after R36_ML_SECS seconds (5): the startup snapshot and the native parts come first.
#   memory-look.py            one line for each wrong place, then one line of what was looked at. Exit 1 when something was wrong
import ctypes, glob, mmap, os, sys, time
ROOT = os.environ.get('R36_OS_ROOT', ''); SECS = float(os.environ.get('R36_ML_SECS') or 5); T0 = time.monotonic(); PG = os.sysconf('SC_PAGE_SIZE'); STEP = 1 << 20
ODD = bytes(b & 1 for b in range(256)); libc = ctypes.CDLL(None, use_errno=True)
libc.mmap.restype = ctypes.c_void_p; libc.mmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_long]
libc.munmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t]; libc.mincore.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_char_p]

def names():
    """the snapshot, the native parts, node, then every other file of the list"""
    said = []
    try:
        with open(ROOT + '/var/cache/r36/readahead.list') as f: said = [ROOT + l.rsplit(' ', 2)[0] for l in f if l.startswith('/')]
    except OSError: pass
    big = glob.glob(ROOT + '/opt/r36/out/*/*.node') + glob.glob(ROOT + '/opt/r36/node_modules/@napi-rs/*/*.node') + glob.glob(ROOT + '/usr/lib/ultra-mesa/lib/*.so*')
    rank = lambda p: 0 if p.endswith('/ultra-run.blob') else 1 if '.so' in p or p.endswith('.node') else 2 if p.endswith('/bin/node') else 3
    seen = set()
    for p in sorted(dict.fromkeys([ROOT + '/var/cache/r36/ultra-run.blob', ROOT + '/opt/r36/node/bin/node'] + big + said), key=rank):
        r = os.path.realpath(p)
        if r not in seen and os.path.isfile(r): seen.add(r); yield r

def held(fd, n):
    """which of its pages are in memory: one byte a page"""
    a = libc.mmap(None, n, 1, 1, fd, 0)
    if a in (None, ctypes.c_void_p(-1).value): return b''
    v = ctypes.create_string_buffer((n + PG - 1) // PG)
    try: libc.mincore(a, n, v)
    finally: libc.munmap(a, n)
    return v.raw

card, looked, files, late, wrong = mmap.mmap(-1, STEP), 0, 0, 0, 0
def look(p):
    """False: the time was over before its end. Neighbouring pages in memory are compared in one go (page by page a whole look took 17 s on an R36 Ultra), and only where they differ page by page"""
    global looked, wrong
    fd = os.open(p, os.O_RDONLY)
    try:
        n = os.fstat(fd).st_size
        if not n: return True
        v = held(fd, n).translate(ODD); d = os.open(p, os.O_RDONLY | os.O_DIRECT); run = None
        try:
            for at in range(0, n, STEP):
                here = v[at // PG:(at + STEP) // PG]
                if 1 not in here: continue
                if time.monotonic() - T0 > SECS: return False
                got = os.preadv(d, [card], at); i = here.find(1)
                while i >= 0:
                    j = here.find(0, i); j = len(here) if j < 0 else j; o, k = i * PG, min(j * PG, got) - i * PG; i = here.find(1, j)
                    if k <= 0: continue
                    looked += k; M, C = os.pread(fd, k, at + o), card[o:o + k]
                    if M == C: continue
                    for q in range(0, k, PG):
                        m, c, w = M[q:q + PG], C[q:q + PG], at + o + q
                        if m == c: continue
                        wrong += 1
                        if run == w: run += PG; continue
                        run = w + PG; print('WRONG IN MEMORY, right on the card: %s from byte %d (%d of %d bytes of that page differ; memory has %s, the card %s)' % (p[len(ROOT):], w, sum(x != y for x, y in zip(m, c)), len(c), 'nothing but zeros' if not any(m) else m[:12].hex(), c[:12].hex()))
        finally: os.close(d)
    finally: os.close(fd)
    return True

for p in names():
    try:
        if time.monotonic() - T0 > SECS or not look(p): late += 1
        else: files += 1
    except OSError: pass   # (a file that went away, or a drive that cannot be read past the memory)
print('memory %s: %d MB of %d files looked at in %.1f s%s' % ('IS WRONG in %d pages' % wrong if wrong else 'is as the card has it', looked >> 20, files, time.monotonic() - T0, ', no time for %d more' % late if late else ''))
sys.exit(1 if wrong else 0)
