#!/usr/bin/env python3
# Checked-against: make-rto.sh (the only caller), runtime-top.txt (the two lists), start-gate.sh and needs-gate.py (they look at what the lists brought). 29 Dec 2026.
"""WHAT OF THE RUNTIME GOES ONTO A CONSOLE, by name.   python3 -I runtime-top.py REPO COMMIT [LIST]
Prints one name a line for tar, ultra-run/... Exit 1, with a line for each, when something at the top of the runtime stands in neither list, stands in both, or a line names something that is not there."""
import os, subprocess, sys

repo, commit = sys.argv[1:3]; lst = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'runtime-top.txt')
git = lambda *a: subprocess.run(['git', '-C', repo, *a], capture_output=True, text=True, check=True).stdout
top = {l.split('\t')[1][len('ultra-run/'):]: l.split()[1] for l in git('ls-tree', commit, 'ultra-run/').splitlines()}
rows = [l.split(None, 2) for l in open(lst, encoding='utf-8') if l.strip() and not l.startswith('#')]; bad = []
into, out = [r[1] for r in rows if r[0] == 'in'], {r[1]: (r[2:] or [''])[0].strip() for r in rows if r[0] == 'out'}
test = lambda n: n.endswith(('.test.mjs', '_test.mjs'))
for r in rows:
    if len(r) < 2 or r[0] not in ('in', 'out'): bad.append('a line that says neither in nor out: ' + ' '.join(r))
for n in top:
    if test(n): continue
    if (n in into) == (n in out): bad.append(f'{n} stands in {"both lists" if n in into else "neither list"}: put "in {n}" or "out {n} <why>" into build/runtime-top.txt')
for n in into:
    if '/' in n:
        if n.split('/')[0] not in out: bad.append(f'{n}: its folder has no line of its own')
        if subprocess.run(['git', '-C', repo, 'cat-file', '-e', f'{commit}:ultra-run/{n}'], capture_output=True).returncode: bad.append(f'{n} is listed and is not in the runtime')
    elif n not in top: bad.append(f'{n} is listed and is not in the runtime')
for n, why in out.items():
    if not why: bad.append(f'{n} stays out and nobody says why')
    if n not in top: bad.append(f'{n} is listed and is not in the runtime')
if bad: print('\n'.join('RUNTIME TOP: ' + b for b in bad)); sys.exit(1)
print('\n'.join('ultra-run/' + n + ('/*' if top.get(n) == 'tree' else '') for n in into))
