#!/usr/bin/env python3
"""Checked-against: build/r36s-image/mkcard.sh (the base takes python3-minimal only: no http/, socketserver, mmap .so; r36-library,
r36-wifi and power-dark.py crash-looped on test7, 16 Dec 2026), Debian 13 trixie arm64 packages.
THE FULL PYTHON STANDARD LIBRARY for a card made from a minimal base, run inside patch-image.sh's container (Debian, any host arch):
  python3 pystdlib.py STATUS OUTDIR LOCK [--write-lock]
STATUS is the card's /var/lib/dpkg/status. It takes the exact version of the card's libpython3.13-minimal, downloads the arm64
libpython3.13-stdlib of that version and every package it needs that the card does not have, checks each .deb against LOCK
(name version sha256, one a line; --write-lock writes it instead), unpacks them into OUTDIR/root and writes OUTDIR/status (the card's
status with these packages added as installed). Exit 1 on any mismatch: a card is never patched with an unchecked package."""
import hashlib, os, re, subprocess, sys
st, out, lockf = sys.argv[1:4]; write = '--write-lock' in sys.argv
def stanzas(t): return [s for s in t.split('\n\n') if s.strip()]
def field(s, f):
    m = re.search(r'^%s: (.*)$' % f, s, re.M); return m.group(1).strip() if m else None
status = open(st, encoding='utf-8').read(); have = {}
for s in stanzas(status):
    if 'install ok installed' in (field(s, 'Status') or ''): have[field(s, 'Package')] = field(s, 'Version')
ver = have.get('libpython3.13-minimal') or sys.exit('no libpython3.13-minimal on the card')
run = lambda *a: subprocess.run(a, check=True, capture_output=True, text=True).stdout
subprocess.run(['dpkg', '--add-architecture', 'arm64'], check=True); subprocess.run(['apt-get', '-qq', 'update'], check=True, stdout=subprocess.DEVNULL)
def deps(pkg, v=None):
    # (an Architecture: all package such as netbase has no :arm64 stanza: asked again without the architecture, 16 Dec)
    sh = subprocess.run(['apt-cache', 'show', '%s:arm64%s' % (pkg, '=' + v if v else '')], capture_output=True, text=True).stdout
    if not stanzas(sh): sh = subprocess.run(['apt-cache', 'show', '%s%s' % (pkg, '=' + v if v else '')], capture_output=True, text=True).stdout
    if not stanzas(sh): sys.exit('no package %s%s in the mirror (a virtual package with no provider on the card?)' % (pkg, '=' + v if v else ''))
    s = stanzas(sh)[0]; d = field(s, 'Pre-Depends') or ''; d += ', ' + (field(s, 'Depends') or '')
    return (field(s, 'Version'), field(s, 'Architecture') or 'arm64'), [alt.split('|')[0].strip().split(' ')[0].split(':')[0] for alt in d.split(',') if alt.strip()]
# the card's exact version may have left the mirror (a point release since the base): then the card's minimal Python moves to the
# mirror's version with it, so the standard library and the interpreter always match
avail = run('apt-cache', 'madison', 'libpython3.13-stdlib:arm64'); vers = [l.split('|')[1].strip() for l in avail.splitlines() if '|' in l]
if ver not in vers:
    if not vers: sys.exit('no libpython3.13-stdlib in the mirror')
    ver = vers[0]; seed = [('libpython3.13-stdlib', ver), ('libpython3.13-minimal', ver), ('python3.13-minimal', ver)]; print('python: the card has %s, the mirror %s: both move to %s' % (have.get('libpython3.13-minimal'), ver, ver), file=sys.stderr)
    for p in ('libpython3.13-minimal', 'python3.13-minimal'): have.pop(p, None)
else: seed = [('libpython3.13-stdlib', ver)]
want, todo = {}, list(seed)
while todo:
    p, v = todo.pop()
    if p in want or (p in have and p not in dict(seed)): continue
    vv, ds = deps(p, v); want[p] = vv; todo += [(d, None) for d in ds if d and d not in have and d not in want]
os.makedirs(out + '/debs', exist_ok=True); os.makedirs(out + '/root', exist_ok=True)
lock = {} if write else {l.split()[0]: l.split()[1:] for l in open(lockf) if l.strip() and not l.startswith('#')}
lines, add = [], []
for p, (v, ar) in sorted(want.items()):
    subprocess.run(['apt-get', '-qq', 'download', '%s:%s=%s' % (p, ar, v)], check=True, cwd=out + '/debs', stdout=subprocess.DEVNULL)
    f = [x for x in os.listdir(out + '/debs') if x.startswith(p + '_') and x.endswith('_%s.deb' % ar)][0]; h = hashlib.sha256(open(out + '/debs/' + f, 'rb').read()).hexdigest()
    if not write and lock.get(p) != [v, h]: sys.exit('NOT IN THE LOCK (or changed): %s %s %s' % (p, v, h))
    lines.append('%s %s %s' % (p, v, h)); subprocess.run(['dpkg-deb', '-x', out + '/debs/' + f, out + '/root'], check=True)
    c = run('dpkg-deb', '-f', out + '/debs/' + f).strip(); add.append(re.sub(r'^(Package: .*)$', r'\1\nStatus: install ok installed', c, count=1, flags=re.M))
if write: open(lockf, 'w').write('# the Python standard library added to cards made from the minimal base (build/pystdlib.py); name version sha256\n' + '\n'.join(lines) + '\n')
kept = [x for x in stanzas(status) if field(x, 'Package') not in want]   # (a package moved to a new version: its old stanza goes)
open(out + '/status', 'w', encoding='utf-8').write('\n\n'.join(x.strip('\n') for x in kept) + '\n\n' + '\n\n'.join(add) + '\n')
print('python stdlib %s: %d packages (%s)' % (ver, len(lines), ' '.join(sorted(want))))
