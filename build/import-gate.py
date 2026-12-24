#!/usr/bin/env python3
"""Checked-against: build/image-gate.sh (reads the card's system drive in place with debugfs), test7 on the R36 Ultra (16 Dec 2026:
r36-library crash-looped 954 times on "No module named 'http'", power-dark.py on mmap: the base's Python was minimal).
THE IMPORT GATE: every Python file of ours on the card (/usr/local/lib/r36 and /usr/local/bin, every .py and every file whose first
line names python) is read off the card, and each module it imports (top level, from-imports, and those inside functions) must be on
the card: /usr/lib/python3.13 (.py, package folder, lib-dynload .so), /usr/lib/python3/dist-packages, a builtin, or beside the file.
  python3 import-gate.py P2_IMAGE        exit 1 and name each missing module and the file that wants it"""
import ast, re, subprocess, sys
P2 = sys.argv[1]
def ls(d):
    r = subprocess.run(['debugfs', '-R', 'ls -p ' + d, P2], capture_output=True, text=True).stdout
    return [l.split('/')[5] for l in r.splitlines() if l.count('/') >= 6 and l.split('/')[5] not in ('.', '..')]
def cat(f): return subprocess.run(['debugfs', '-R', 'cat ' + f, P2], capture_output=True).stdout.decode('utf-8', 'replace')
names = set(sys.builtin_module_names)
for d in ['/usr/lib/python3.13', '/usr/lib/python3/dist-packages', '/usr/local/lib/python3.13/dist-packages']:
    for n in ls(d): names.add(re.sub(r'\.py$', '', n))
for n in ls('/usr/lib/python3.13/lib-dynload'): names.add(n.split('.')[0])
bad, files = [], []
for d in ['/usr/local/lib/r36', '/usr/local/bin']:
    for n in ls(d):
        f = d + '/' + n; t = cat(f) if n.endswith('.py') or True else ''
        if n.endswith('.py') or re.match(r'#!.*python', t.split('\n', 1)[0] if t else ''): files.append((f, t, set(re.sub(r'\.py$', '', x) for x in ls(d))))
for f, t, here in files:
    try: tree = ast.parse(t)
    except SyntaxError as e: bad.append('%s: does not parse (%s)' % (f, e)); continue
    for node in ast.walk(tree):
        mods = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module] if isinstance(node, ast.ImportFrom) and node.module and not node.level else []
        for m in mods:
            top = m.split('.')[0]
            if top not in names and top not in here: bad.append('%s imports %s: not on the card' % (f, m))
print('import gate: %d Python files of ours read' % len(files))
for b in sorted(set(bad)): print('NOT SHIPPED:', b)
sys.exit(1 if bad else 0)
