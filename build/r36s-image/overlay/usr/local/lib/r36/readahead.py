#!/usr/bin/env python3
# Checked-against: readahead.sh (plays the list at power-on), home.sh (runs this once the menu is up), r36-readahead.service.
# THE MENU'S FILES IN MEMORY BEFORE IT ASKS (18 Dec 2026, boot speed: the menu within 3 s of the loading screen). A cold start of the
# home menu reads about 65 MB from the card (54 MB of node, 10 MB of skia, linkedom, the runtime): on an arm64 computer (a Pi 5, SD card) home.mjs
# is ready 2.1 s after node starts from a cold page cache and 0.4 s from a warm one. Once the menu is up this records which parts
# of those files the start read (mincore: the pages in memory) as "path first-page pages" lines; readahead.sh reads exactly those
# at the next power-on, beside udev and the film, so node finds them in memory. The systemd-readahead method, for our files only.
# The menu's own process adds every file it has mapped (/proc/PID/maps: the shared libraries, SDL, Mesa's driver, skia, node).
#   readahead.py learn [LIST] [ROOT] [PID]   (LIST default /var/cache/r36/readahead.list; ROOT, tests: a folder standing for /;
#                                            PID default: the running menu, ultra-run.mjs _home)
import ctypes, os, sys
LIST = sys.argv[2] if len(sys.argv) > 2 else '/var/cache/r36/readahead.list'
ROOT = sys.argv[3] if len(sys.argv) > 3 else ''
# what the menu's start reads: node, its native parts, our Mesa, the runtime and the menu itself (no other game, no state, no saves)
PLACES = ['/opt/r36/node/bin', '/opt/r36/node_modules/@napi-rs', '/opt/r36/out', '/usr/lib/ultra-mesa/lib', '/opt/r36/vendor', '/opt/r36/lang',
          '/opt/r36/kit', '/opt/r36/settings', '/opt/r36/fonts', '/opt/r36/games/_home', '/opt/r36/pack', '/var/cache/r36']
TOP = ['/opt/r36']   # (the top level only: ultra-run.mjs and its modules)
CAP = 160 << 20      # never more than this much is read at power-on
PG = os.sysconf('SC_PAGE_SIZE')
libc = ctypes.CDLL(None, use_errno=True)
libc.mmap.restype = ctypes.c_void_p; libc.mmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_long]
libc.munmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t]; libc.mincore.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_char_p]

def ranges(p):
    """the file's pages in memory, as (first, count), gaps under 64 KB joined (one read is cheaper than two seeks)"""
    n = os.path.getsize(p)
    if n == 0: return []
    fd = os.open(p, os.O_RDONLY)
    try: a = libc.mmap(None, n, 1, 1, fd, 0)
    finally: os.close(fd)
    if a in (None, ctypes.c_void_p(-1).value): return []
    pages = (n + PG - 1) // PG; v = ctypes.create_string_buffer(pages)
    try: libc.mincore(a, n, v)
    finally: libc.munmap(a, n)
    out, s = [], None
    for i, b in enumerate(v.raw):
        if b & 1 and s is None: s = i
        elif not b & 1 and s is not None: out.append([s, i]); s = None
    if s is not None: out.append([s, pages])
    m = []
    for a2, b2 in out:
        if m and a2 - m[-1][1] < (65536 // PG): m[-1][1] = b2
        else: m.append([a2, b2])
    return [(a2, b2 - a2) for a2, b2 in m]

def files():
    for t in TOP:
        d = ROOT + t
        if os.path.isdir(d):
            for f in sorted(os.listdir(d)):
                p = os.path.join(d, f)
                if os.path.isfile(p) and not os.path.islink(p): yield p
    for pl in PLACES:
        for dp, ds, fs in os.walk(ROOT + pl):
            ds.sort()
            for f in sorted(fs):
                p = os.path.join(dp, f)
                if os.path.isfile(p) and not os.path.islink(p) and not p.endswith('readahead.list'): yield p

def mapped(pid):
    """the files a process has mapped (its libraries and native parts), in the order they appear"""
    seen = []
    try:
        for l in open('/proc/%s/maps' % pid):
            k = l.split(None, 5)
            if len(k) == 6 and k[5].startswith('/') and not k[5].startswith(('/dev/', '/proc/', '/sys/', '/run/', '/memfd')):
                p = k[5].strip().replace(' (deleted)', '')
                if p not in seen: seen.append(p)
    except OSError: pass
    return seen

def menu_pid():
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: c = open('/proc/%s/cmdline' % d, 'rb').read().split(b'\0')
            except OSError: continue
            if any(x.endswith(b'ultra-run.mjs') for x in c) and b'_home' in c: return d
    return None

def learn():
    lines, tot = [], 0
    pid = sys.argv[4] if len(sys.argv) > 4 else menu_pid()
    for p in list(dict.fromkeys(mapped(pid) + list(files())) if pid else files()):
        try: rs = ranges(p)
        except OSError: continue
        for a, n in rs:
            if tot + n * PG > CAP: break
            lines.append('%s %d %d' % (p[len(ROOT):] if ROOT and p.startswith(ROOT + '/') else p, a, n)); tot += n * PG
    os.makedirs(os.path.dirname(LIST), exist_ok=True)
    with open(LIST + '.new', 'w') as f: f.write('\n'.join(lines) + '\n')
    os.replace(LIST + '.new', LIST)
    print('readahead: %d ranges, %.1f MB, in %s' % (len(lines), tot / 2**20, LIST))

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'learn': learn()
    else: print(__doc__ or 'readahead.py learn [LIST] [ROOT]'); sys.exit(2)
