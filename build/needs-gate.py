#!/usr/bin/env python3
# Checked-against: sign-update.sh (its finished tree: the overlay, the console's own overlay and the runtime, nothing of a base image), make-rto.sh, check-programs.py (the same idea for programs), start-gate.sh (it starts the games; this reads the system's own programs). 29 Dec 2026.
"""EVERY FILE OUR PROGRAMS NAME IS ONE WE BRING. The 0.3.13 and 0.3.15 cards had programs that open net/nearby.sh, device-art/ and keys/, and no card ever had those: the pack left them out and the programs kept quiet about it.
  python3 -I needs-gate.py [--runtime] TREE...     folders laid out as the card's /: ONLY what we bring, never a base image, so its older leftovers cannot hide a gap. --runtime: only opt/r36 is there, so full paths outside it are not judged
Read: imports, new URL(..., import.meta.url), path.join(HERE, 'a', 'b') in the runtime's .mjs, .js, .cjs; full paths under /opt/r36, /usr/local, /etc/r36 in scripts, programs and units.
Not there and not in needs-known.txt (made on the console, or part of every card, with who makes it): one line for each, exit 1. A line there that nobody needs any more is an error too."""
import fnmatch, os, posixpath as pp, re, sys

args = sys.argv[1:]; only = '--runtime' in args; roots = [a for a in args if a != '--runtime']; here = os.path.dirname(os.path.abspath(__file__))
known = [l.split(None, 2) for l in open(os.path.join(here, 'needs-known.txt'), encoding='utf-8') if l.strip() and l[0] != '#']
bad = ['needs-known.txt: a line without a reason: ' + ' '.join(k) for k in known if len(k) < 3 or k[0] not in ('made', 'card', 'maybe', 'other')]; used = set()
files, dirs = {}, {'/'}
for r in roots:
    for d, ds, fs in os.walk(r):
        rel = '/' + os.path.relpath(d, r).replace(os.sep, '/'); rel = '/' if rel == '/.' else rel; dirs.add(rel)
        for f in fs: files[pp.join(rel, f)] = os.path.join(d, f)
        for x in ds:
            if os.path.islink(os.path.join(d, x)): files[pp.join(rel, x)] = os.path.join(d, x)
if not any(f.startswith('/opt/r36/') for f in files): sys.exit('needs gate: no opt/r36 in ' + ' '.join(roots))
SYS = {'_home', 'store', 'ultra-settings', 'connect', 'together', 'studio'}   # (the system's own pages; games are started by start-gate.sh)
missing = {}


def need(path, src, line):
    # (a line there counts as needed when a program names the file, also in a pack that brings it: an update has two empty logs and the native part, a card's overlay has not)
    path = pp.normpath(path); hit = {i for i, k in enumerate(known) if len(k) == 3 and (only or k[0] != 'other') and (fnmatch.fnmatchcase(path, k[1].rstrip('/')) or k[1].endswith('/') and path.startswith(k[1]))}
    if hit: used.add(min(hit)); return
    if path in files or path in dirs: return
    if only and not path.startswith('/opt/r36'): return
    missing.setdefault(path, []).append(f'{src}:{line}')


STR = r"""(['"`])([^'"`$\n]+)\1"""
IMPORT, URL = re.compile(r'(?:\bfrom\s*|\bimport\s*\(?\s*)' + STR), re.compile(r'new URL\(\s*' + STR + r'\s*,\s*import\.meta\.url')
JOIN = re.compile(r"(?:path\.)?(?:join|resolve)\(\s*(?:host\.)?(?:HERE|import\.meta\.dirname|__dirname)\s*((?:,\s*(['\"`])[^'\"`$\n]+\2\s*)+)[),]")
FULL = re.compile(r'(?<![\w./}$-])((?:/opt/r36|/usr/local/(?:lib|bin|sbin|share)|/etc/r36)/[A-Za-z0-9_.@+/-]*[A-Za-z0-9_])(?![\w*?${<\[(])')
n = 0
for f, real in sorted(files.items()):
    ext = os.path.splitext(f)[1]; run = f.startswith('/opt/r36/')
    if run and f.startswith('/opt/r36/games/') and f.split('/')[4] not in SYS: continue
    if ext in ('.json', '.md', '.txt', '.css', '.html', '.png', '.bgra', '.gz', '.woff2', '.ttf') or os.path.islink(real) or not os.path.isfile(real) or os.path.getsize(real) > 3000000: continue
    b = open(real, 'rb').read()
    if b'\0' in b[:4096]: continue
    n += 1; js = ext in ('.mjs', '.js', '.cjs')
    for i, l in enumerate(b.decode('utf-8', 'replace').split('\n'), 1):
        if re.match(r'\s*(//|#|\*|/\*)', l): continue
        l = re.sub(r'\s//\s.*$|/\*.*?\*/', '', l) if js else re.sub(r'\s#\s.*$', '', l)
        if js and run:
            for m in IMPORT.finditer(l):
                if m[2].startswith('.'): need(pp.join(pp.dirname(f), m[2]), f, i)
            for m in URL.finditer(l): need(pp.join(pp.dirname(f), m[2]), f, i)
            for m in JOIN.finditer(l): need(pp.join('/opt/r36' if 'HERE' in m[0] else pp.dirname(f), *[x[1] for x in re.findall(STR, m[1])]), f, i)
        for m in FULL.finditer(l): need(m[1], f, i)
for p, w in sorted(missing.items()): bad.append(f'{p}: named in {", ".join(w[:3])}{f" and {len(w) - 3} more" if len(w) > 3 else ""}, and nothing we bring has it')
if not only: bad += [f'needs-known.txt: nobody needs {k[1]} any more' for i, k in enumerate(known) if len(k) == 3 and i not in used and k[0] in ('made', 'card')]
if bad: print('\n'.join('NEEDS GATE: ' + b for b in bad)); sys.exit(1)
print(f'needs gate: {n} programs read, every file they name is one we bring ({len(used)} are made on the console or part of every card)')
