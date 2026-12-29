#!/usr/bin/env python3
# Checked-against: docs/boards-kinds.md (format 1 of devices/kinds.json), build/r36s-image/overlay/usr/local/lib/r36/panel_match.py
# (props, commands: how a board file is read), hardware.py (BOARDS: root compatible names a board), build/r36s-image/overlay/etc/r36/boards.json
# (the sound route by model), devices/*/device.json ("panels"), build/patch-image.sh (what it does to the files named in "panels"). 28 Dec 2026.
"""The table of kinds, checked against the board files a card really carries, and the lists the system reads made from it.
   python3 build/boards/kinds.py check DTB_FOLDER      every rule below; exit 1 on any miss
   python3 build/boards/kinds.py panels LINE           the board files of one card line (r36s, r36-ultra), proven first, one a line
   python3 build/boards/kinds.py count                 how many kinds have a board file, how many cannot run
Rules of `check`:
  1. ids are unique, lower case, digits and hyphens; rows 1 to 41 each appear once.
  2. a kind that runs and names a board file: the file is in DTB_FOLDER, its model and root compatible are the ones the record gives,
     something in it starts a screen, it is on the "panels" or "more_boards" list of its card line's device.json, and, for a kind not yet seen on a real console, its built-in storage is off (status of
     /mmc@ff390000 is "disabled") when the folder is a card's. (The files of the kinds on cards today see it read only: patch-image.sh EMMC_READ.)
  3. `also_try` holds only files of kinds with the same `rails` letter, and never the kind's own file.
  4. `dtb_source` has repo, commit, path and licence for every board file named.
  5. `state` other than "unseen" needs `seen` (a real console's report); nothing else may claim more.
  6. a kind that cannot run has `why_not` and no board file.
  7. two kinds that share every fingerprint key (cmds_sha, rst, mux_en, amp, pad) must say so in `same_as`, so the checker knows it has to ask."""
import glob, hashlib, json, os, re, sys
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.dirname(os.path.dirname(H))
sys.path.insert(0, R + '/build/r36s-image/overlay/usr/local/lib/r36')
def load(): return json.load(open(R + '/devices/kinds.json', encoding='utf-8'))
def tree(path):
    """model, first root compatible, screen command count and key, eMMC status of one board file (depth-aware: root properties only)"""
    import struct
    b = open(path, 'rb').read()
    if b[:4] != b'\xd0\x0d\xfe\xed': return None
    tot, so, st = struct.unpack('>III', b[4:16]); ss = struct.unpack('>I', b[32:36])[0]; strs = b[st:st + ss]; p = so; depth = 0; node = []; out = {'model': None, 'compatible': [], 'emmc': None}
    while p + 4 <= tot:
        tag = struct.unpack('>I', b[p:p + 4])[0]; p += 4
        if tag == 1:
            e = b.index(b'\0', p); node.append(b[p:e].decode('latin1')); p = (e + 4) & ~3; depth += 1
        elif tag == 2: depth -= 1; node.pop()
        elif tag == 3:
            ln, no = struct.unpack('>II', b[p:p + 8]); p += 8; nm = strs[no:strs.index(b'\0', no)].decode('latin1'); v = b[p:p + ln]; p = (p + ln + 3) & ~3
            if depth == 1 and nm == 'model': out['model'] = v.rstrip(b'\0').decode('latin1')
            if depth == 1 and nm == 'compatible': out['compatible'] = [x.decode('latin1') for x in v.split(b'\0') if x]
            if depth == 2 and node[-1] == 'mmc@ff390000' and nm == 'status': out['emmc'] = v.rstrip(b'\0').decode('latin1')
        elif tag == 4: continue
        else: break
    import panel_match
    # (two screens send no command from the board file: the genuine R36S's first one, whose commands are in the kernel's panel driver, and one of the Y3506's, which needs none)
    out['screen'] = b'panel_description\0' in strs or b'gameconsole,r36s-panel' in b
    c = panel_match.commands(b); out['n'] = len(c); out['cmds_sha'] = hashlib.sha256('\n'.join(c).encode()).hexdigest()[:16] if c else ''
    return out
def check(folder):
    d = load(); K = d['kinds']; bad = []; miss = lambda k, s: bad.append('%s: %s' % (k.get('id'), s))
    ids = [k['id'] for k in K]
    for i in set(ids):
        if ids.count(i) > 1: bad.append('id twice: ' + i)
        if not re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', i): bad.append('id not plain: ' + i)
    rows = sorted(k['row'] for k in K if k.get('row'))
    if rows != list(range(1, 42)): bad.append('rows 1 to 41 not each once: %s' % rows)
    card = os.path.exists(os.path.join(folder, '..', 'extlinux')) or os.environ.get('CARD') == '1'
    rails = {f: {x} for x, l in (d.get('rails_of') or {}).items() for f in l}      # (the power family of every board file named, from the supplies written in it)
    for k in K:
        if k.get('dtb'): rails.setdefault(k['dtb'], set()).add(k.get('rails'))
    dev = {}
    for n in ('r36s', 'r36-ultra'): j = json.load(open('%s/devices/%s/device.json' % (R, n), encoding='utf-8')); dev[n] = j['panels'] + j.get('more_boards', [])
    made = lambda k, f: f in dev.get(k.get('line'), [])
    for k in K:
        if not k.get('runs', True):
            if not k.get('why_not'): miss(k, 'cannot run, but no reason')
            if k.get('dtb'): miss(k, 'cannot run, but names a board file')
            continue
        if k.get('state', 'unseen') not in ('unseen', 'starts', 'menu', 'plays-30'): miss(k, 'state not known: %s' % k.get('state'))
        if k.get('state', 'unseen') != 'unseen' and not k.get('seen'): miss(k, 'state %s without a real console\'s report in "seen"' % k['state'])
        f = k.get('dtb')
        if not f: continue
        s = k.get('dtb_source') or {}
        for a in ('repo', 'commit', 'path', 'licence'):
            if not s.get(a): miss(k, 'dtb_source has no ' + a)
        p = os.path.join(folder, f)
        if not os.path.exists(p): miss(k, 'board file not in the set: ' + f); continue
        t = tree(p)
        if not t: miss(k, 'not a board file: ' + f); continue
        if t['model'] not in (k.get('model') or []): miss(k, 'model is "%s", the record says %s' % (t['model'], k.get('model')))
        if (t['compatible'] or [''])[0] not in (k.get('compatible') or []): miss(k, 'root compatible is "%s", the record says %s' % ((t['compatible'] or [''])[0], k.get('compatible')))
        if not t['screen']: miss(k, 'nothing in %s starts a screen' % f)
        if not made(k, f): miss(k, '%s is in neither "panels" nor "more_boards" of devices/%s/device.json: the console would not use it' % (f, k.get('line')))
        if card and t['emmc'] != 'disabled' and k.get('state', 'unseen') == 'unseen': miss(k, 'built-in storage is not switched off in ' + f + ' (a kind not seen on a console)')
        for a in k.get('also_try') or []:
            if a == f: miss(k, 'also_try names its own file')
            if not made(k, a): miss(k, 'also_try %s is not on the lists of devices/%s/device.json' % (a, k.get('line')))
            x = os.path.exists(os.path.join(folder, a)) and tree(os.path.join(folder, a))
            if card and x and x['emmc'] != 'disabled' and k.get('state', 'unseen') == 'unseen': miss(k, 'built-in storage is not switched off in ' + a)
            if not os.path.exists(os.path.join(folder, a)): miss(k, 'also_try file not in the set: ' + a)
            if k.get('rails') is None or rails.get(a, {None}) != {k.get('rails')}: miss(k, 'also_try %s is not known to have the same rails (%s against %s)' % (a, k.get('rails'), sorted(str(x) for x in rails.get(a, {None}))))
    seen = {}
    for k in K:
        for fp in k.get('fingerprints') or []:
            seen.setdefault(tuple(fp.get(x) for x in ('cmds_sha', 'rst', 'mux_en', 'amp', 'pad')), set()).add(k['id'])
            g = fp.get('dtb')
            if g and (not os.path.exists(os.path.join(folder, g)) or not made(k, g) or rails.get(g) != {k.get('rails')}): miss(k, 'the board file of one of its makers\' files (%s) is not on the card, not on the device\'s lists, or of another power family' % g)
            if g and card and tree(os.path.join(folder, g))['emmc'] != 'disabled': miss(k, 'built-in storage is not switched off in ' + g)
    for key, who in seen.items():
        if len(who) > 1:
            for i in who:
                k = next(x for x in K if x['id'] == i)
                if not set(who) - {i} <= set(k.get('same_as') or []): bad.append('%s: shares the maker\'s fingerprint %s with %s but "same_as" does not say so' % (i, key, sorted(set(who) - {i})))
    for b in bad: print('MISS', b)
    n = [k for k in K if k.get('runs', True)]
    print('kinds %d: run %d (board file %d, none yet %d), cannot run %d; kept aside %d; %s' % (len(K), len(n), sum(1 for k in n if k.get('dtb')), sum(1 for k in n if not k.get('dtb')), len(K) - len(n), sum(1 for k in K if k.get('held_out')), 'FAILED %d' % len(bad) if bad else 'passed'))
    return 1 if bad else 0
def panels(line):
    K = [k for k in load()['kinds'] if k.get('runs', True) and k.get('line') == line and k.get('dtb')]
    order = {'plays-30': 0, 'menu': 1, 'starts': 2, 'unseen': 3}; out = []
    for k in sorted(K, key=lambda k: (order.get(k.get('state'), 3), k.get('row') or 99)):
        for f in [k['dtb']] + (k.get('also_try') or []):
            if f not in out: out.append(f)
    return out
if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['check'] and len(a) == 2: sys.exit(check(a[1]))
    if a[:1] == ['panels'] and len(a) == 2: print('\n'.join(panels(a[1])))
    elif a[:1] == ['count']:
        K = load()['kinds']; n = [k for k in K if k.get('runs', True)]
        print(json.dumps({'kinds': len(K), 'runs': len(n), 'board_file': sum(1 for k in n if k.get('dtb')), 'none_yet': sum(1 for k in n if not k.get('dtb')), 'cannot_run': len(K) - len(n)}))
    else: print(__doc__); sys.exit(2)
