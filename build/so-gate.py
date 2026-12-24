#!/usr/bin/env python3
"""THE LIBRARY LOAD CHECK, read straight out of a card's system partition (an ext4 file, read with debugfs, nothing mounted).

  python3 build/so-gate.py P2 /usr/lib/ultra-mesa/lib/libEGL_mesa.so.0 ...

Every named library, and every library it needs (NEEDED, found the way the card's loader finds it: the ultra-mesa folder, then
/usr/lib/aarch64-linux-gnu, /usr/lib), must be on the card, and every symbol any of them imports (versions included) must be defined
by one of them: the same answer dlopen(RTLD_NOW) would give on the card. Also refused: a library linking wayland, X or LLVM.
Why: on 16 Dec an ultra-mesa built on the Pi (wayland 1.24 from Raspberry Pi backports) needed wl_fixes_interface, which Debian
13's wayland 1.23 lacks; libEGL_mesa failed to load on the Ultra and BLACKLINE would not start. Exit 1 with the missing symbols.
Needs only debugfs and readelf (binutils reads any architecture).
"""
import os, re, subprocess, sys, tempfile

P2, wanted = sys.argv[1], sys.argv[2:]
SEARCH = ['/usr/lib/ultra-mesa/lib', '/usr/lib/aarch64-linux-gnu', '/usr/lib', '/lib/aarch64-linux-gnu']
BANNED = re.compile(r'^lib(wayland|X11|xcb|LLVM)')
tmp = tempfile.mkdtemp(prefix='sogate.', dir=os.environ.get('GATE_TMP'))

_c = {}
def dbg(cmd):
    if cmd in _c: return _c[cmd]
    _c[cmd] = subprocess.run(["debugfs", "-R", cmd, P2], capture_output=True, text=True).stdout
    return _c[cmd]
    return subprocess.run(['debugfs', '-R', cmd, P2], capture_output=True, text=True).stdout

def real(path, depth=0):
    """follow symlinks inside the image (merged /usr: /lib -> usr/lib)"""
    if depth > 20: return None
    parts, cur = path.strip('/').split('/'), ''
    for i, p in enumerate(parts):
        nxt = cur + '/' + p
        st = dbg('stat "%s"' % nxt)
        if 'Type: symlink' in st:
            m = re.search(r'Fast link dest: "(.*)"', st)
            if not m:   # slow symlink: the target is the file body
                m2 = dbg('cat "%s"' % nxt); target = m2.strip()
            else: target = m.group(1)
            base = target if target.startswith('/') else (cur or '/') + '/' + target
            return real(os.path.normpath(base + '/' + '/'.join(parts[i+1:])), depth + 1)
        if 'Type:' not in st: return None
        cur = nxt
    return cur

files = {}
def fetch(path):
    r = real(path)
    if not r: return None
    if r in files: return files[r]
    out = os.path.join(tmp, str(len(files)))
    subprocess.run(['debugfs', '-R', 'dump "%s" %s' % (r, out), P2], capture_output=True)
    files[r] = out if os.path.getsize(out) else None
    return files[r]

def needed(f):
    return re.findall(r'\(NEEDED\).*\[(.*)\]', subprocess.run(['readelf', '-dW', f], capture_output=True, text=True).stdout)

def syms(f):
    d, u = set(), set()
    for line in subprocess.run(['readelf', '--dyn-syms', '-W', f], capture_output=True, text=True).stdout.splitlines():
        c = line.split()
        if len(c) < 8 or not c[0].endswith(':'): continue
        name = re.sub(r' \(\d+\)$', '', ' '.join(c[7:])).replace('@@', '@')
        if c[6] == 'UND':
            if c[4] != 'WEAK' and name: u.add(name)
        else:
            d.add(name); d.add(name.split('@')[0])
    return d, u

bad, todo, seen, defined, imports = 0, list(wanted), {}, set(), []
for w in wanted:
    if not fetch(w): print('MISSING on the card: %s' % w); bad = 1
todo = [(w, fetch(w)) for w in wanted if fetch(w)]
while todo:
    name, f = todo.pop()
    if f in seen: continue
    seen[f] = name
    d, u = syms(f); defined |= d; imports.append((name, u))
    for n in needed(f):
        if BANNED.match(n) and name.startswith("/usr/lib/ultra-mesa/"): print('%s links %s (the card runs kmsdrm: no wayland, X or LLVM)' % (name, n)); bad = 1
        for s in SEARCH:
            g = fetch(s + '/' + n)
            if g: todo.append((s + '/' + n, g)); break
        else: print('%s needs %s: not on the card' % (name, n)); bad = 1
for name, u in imports:
    miss = sorted(s for s in u if s not in defined)
    miss = [s for s in miss if not s.startswith('_ITM_') and not s.startswith('__gmon_start__')]
    if miss: print('%s: %d symbols nothing on the card defines: %s' % (name, len(miss), ' '.join(miss[:8]))); bad = 1
print('library load check: %d libraries, %s' % (len(seen), 'FAILED' if bad else 'every symbol resolves on the card'))
sys.exit(bad)
