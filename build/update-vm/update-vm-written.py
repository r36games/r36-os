# Checked-against: signed-lists.py (makes the lists), update-vm-in.sh written (calls this for each side), build/sign-update.sh (ships the two logs empty), hardware.py (writes "detected" and "experience" at a start), home.sh (the logs). 25 Dec 2026. INSIDE THE EMULATOR ONLY
# WHAT IS WRITTEN IS WHAT WAS SIGNED (25 Dec): one side of the card against the signed updates' own lists: every file by its sum and mode, every link by where it goes.   update-vm-written.py SIDE-FOLDER WORDS LISTS
# "exact": every entry, to the byte. That is asked right after an update was written, before that side has ever started.
# "started": a side that has run. The console itself then adds to four files and to no other, and only this much is allowed: "detected" in etc/r36/device.json; in opt/ultra-device.json the signed "experience" kept as "experience_base", and beside it the same again, or with no lights found (lights: none, FN goes home); all else in both as signed; and lines in its two logs, which ship empty (home.sh moves log.txt to log.txt.1 before it opens a new one: switched off just then, log.txt is away and log.txt.1 there)
import hashlib, json, os, pathlib, stat, sys
root, side, lists = sys.argv[1:4]
v = open(root + '/etc/r36/version').read().split()[-1]
say = lambda s: print('R36 ' + s, flush=True)
sha = lambda b: hashlib.sha256(b).hexdigest()
L = sorted(pathlib.Path(lists).glob(v + '@*.json'))
if not L:
    say('written ' + side + ': ' + v + ', no update of ours to compare with'); sys.exit()
ADDS = ('etc/r36/device.json', 'opt/ultra-device.json'); LOGS = ('opt/r36/log.txt', 'opt/r36/log.txt.1'); EMPTY = sha(b'')
def own(p, now, want, texts):
    """is this file as signed but for what the console adds at a start?"""
    if p in LOGS: return want == EMPTY
    if p not in ADDS: return False
    t = texts.get(p)
    if t is None or sha(t.encode()) != want: return False
    try: a, b = json.loads(now), json.loads(t)
    except ValueError: return False
    if p.endswith('r36/device.json'): a.pop('detected', None); return a == b
    was = b.get('experience') or {}; base = a.pop('experience_base', None); x = a.pop('experience', None); b.pop('experience', None)   # (hardware.py record())
    dark = {**was, 'lights': None}; dark['fn'] = 'home' if was.get('fn', 'lights') == 'lights' else was['fn']; return a == b and base == was and x in (was, dark)
best = None   # (two test updates may carry the same version: the one that fits best is meant)
for f in L:
    bad = []; adds = []; n = 0; d = json.loads(f.read_text())
    for p, k, mode, x in d['entries']:
        q = root + '/' + p; n += 1
        try: s = os.lstat(q)
        except OSError: (adds if p == LOGS[0] and os.path.isfile(root + '/' + LOGS[1]) else bad).append('missing ' + p); continue
        if k == 'l': (stat.S_ISLNK(s.st_mode) and os.readlink(q) == x) or bad.append('link ' + p)
        elif k == 'd': stat.S_ISDIR(s.st_mode) or bad.append('folder ' + p)
        elif not stat.S_ISREG(s.st_mode): bad.append('no file ' + p)
        else:
            now = open(q, 'rb').read()
            if sha(now) != x: (adds if own(p, now, x, d['texts']) else bad).append('bytes ' + p)
            elif stat.S_IMODE(s.st_mode) != mode: (adds if p in LOGS and x == EMPTY and stat.S_IMODE(s.st_mode) == 0o644 else bad).append('mode ' + p)   # (26 Dec: home.sh moves the last start's log aside and the menu makes a new one, 0644; switched off before its first line it is still empty. A side that never ran has to be exact all the same)
    if best is None or len(bad) < len(best[2]): best = (f.name[:-5], n, bad, adds)
name, n, bad, adds = best
for b in bad[:12]: say('written ' + side + ': NOT AS SIGNED ' + b)
say(('FAIL' if bad else 'ok') + ' written ' + side + ': ' + name + ', ' + (str(n - len(bad) - len(adds)) + ' of ' + str(n) + ' to the byte, ') + ('exact' if not bad and not adds else 'started, with its own additions in ' + ' '.join(x.split(' ', 1)[1] for x in adds) if not bad else str(len(bad)) + ' other'))
