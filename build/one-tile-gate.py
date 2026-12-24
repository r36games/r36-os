#!/usr/bin/env python3
"""Checked-against: the launcher's own list rule (pack/launcher.mjs games()), patch-image.sh ("one game, one tile": a preloaded game takes the place of the one with its id), docs R36-PROJECTS.md
(names that differ: Duskwing was Paper Wing, which is also the runtime's own example game in games/demo). 23 Dec 2026.
ONE TILE FOR EACH GAME on a finished card. Test cards with the example game on them showed PAPER WING twice. Every game the menu would list is read off the system drives and the games drive; two that share a
folder name, an id or a name, now or by an older name, are one game twice, and the card is refused. It also prints the list: which game, which version.
  python3 one-tile-gate.py P2_IMAGE [P3_IMAGE [P4_IMAGE]] [--games=devices/<console>/games.txt]      each system drive is looked at together with the games drive; exit 1 on any game twice"""
import json, os, re, subprocess, sys
WAS = {'demo': 'duskwing', 'paperwing': 'duskwing', 'heave': 'barrelbay', 'nightreel': 'reelrescue', 'lastminute': 'getawayrun', 'muster': 'cattlemuster'}   # (an older name or folder: the game it is)
def key(s):
    k = re.sub(r'[^a-z0-9]', '', re.sub(r'-(public|test|ultra)$', '', str(s).lower())); return WAS.get(k, k)
def run(*a): return subprocess.run(a, capture_output=True, env=dict(os.environ, MTOOLS_SKIP_CHECK='1')).stdout
def system(img, base='/opt/r36/games'):
    for l in run('debugfs', '-R', 'ls -p ' + base, img).decode('utf8', 'replace').splitlines():
        f = l.split('/')
        if len(f) > 5 and f[5] not in ('', '.', '..') and re.match(r'0?40', f[2]): yield f[5], run('debugfs', '-R', 'cat %s/%s/ultra-game.json' % (base, f[5]), img)
def drive(img):
    for l in run('mdir', '-b', '-i', img, '::/').decode('utf8', 'replace').splitlines():
        n = l.strip()[3:].rstrip('/')
        if not l.strip().endswith('/') or n.startswith('.'): continue
        m = run('mtype', '-i', img, '::/%s/ultra-game.json' % n)
        if m or n.lower() + '/index.html' in run('mdir', '-b', '-i', img, '::/' + n).decode('utf8', 'replace').lower(): yield n, m
def tiles(where, found):
    for folder, raw in found:
        if folder[0] in '_.': continue
        try: c = json.loads(raw)
        except ValueError:
            if where == 'system': continue   # (no settings file: the launcher does not list it)
            c = {}
        if c.get('menu') is False or c.get('home') or c.get('settingsApp'): continue
        yield {'where': where, 'folder': folder, 'name': c.get('name') or folder.upper(), 'version': c.get('version') or 'none given', 'keys': {key(x) for x in (folder, c.get('id'), c.get('name')) if x}}
def twice(ts): return [(a, b) for i, a in enumerate(ts) for b in ts[i + 1:] if a['keys'] & b['keys']]
def wanted(f):   # the console's games.txt: folder -> (state, version)
    return {w[0]: (w[1], w[2] if len(w) > 2 else '-') for w in (l.split() for l in open(f, encoding='utf8')) if w and w[0][0] != '#'}
def against(ts, want):   # the games on the card are the games of the list, no more, no fewer, and of its versions
    have = {t['folder']: t for t in ts}; out = ['%s (%s) is on the card and %s' % (t['name'], f, 'waits for its check' if want.get(f, ('',))[0] == 'waiting' else 'is not in the list') for f, t in have.items() if want.get(f, ('',))[0] not in ('on', 'system')]
    out += ['%s is in the list as %s and is not on the card' % (f, s) for f, (s, _) in want.items() if s in ('on', 'system') and f not in have]
    return out + ['%s is version %s on the card, %s in the list' % (f, have[f]['version'], v) for f, (s, v) in want.items() if s == 'on' and f in have and str(have[f]['version']) != v]
def main(a):
    want = next((wanted(x[8:]) for x in a if x.startswith('--games=')), None); a = [x for x in a if not x.startswith('--games=')]; bad = 0; games = list(tiles('games drive', drive(a[1]))) if len(a) > 1 and a[1] and os.path.exists(a[1]) else []
    for name, img in [('A', a[0])] + ([('B', a[2])] if len(a) > 2 and os.path.exists(a[2]) else []):
        ts = list(tiles('system', system(img))) + games
        if not ts: print('NOT SHIPPED: tiles: no game could be read off system %s' % name); bad = 1; continue
        for x, y in twice(ts): print('NOT SHIPPED: tiles: one game twice on system %s: %s (%s, %s) and %s (%s, %s)' % (name, x['name'], x['folder'], x['version'], y['name'], y['folder'], y['version'])); bad = 1
        for m in against(ts, want) if want else []: print('NOT SHIPPED: games: ' + m); bad = 1
        print('tiles on system %s: %s' % (name, '; '.join('%s %s' % (t['name'], t['version']) for t in ts)))
    return bad
if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
