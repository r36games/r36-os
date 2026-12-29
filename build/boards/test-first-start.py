#!/usr/bin/python3
# Checked-against: overlay panel.py (the board part of 28 Dec 2026 and the part from before it), panel_match.py (match), r36-panel.service
# (r36-panel-ok there: panel.py never runs), build/test-panel-files.py (its pretend card and its five cases, all kept here), assemble.sh
# (three start files, labels a and b), our notes on the kinds' format (BOOT/r36-board.json), the rule of 28 Dec (a name counts
# only when it is on BOOT/dtb and in the device's "panels" or "more_boards"). 28 Dec 2026.
"""THE FIRST START WITH A BOARD FILE NAMED ON THE COMPUTER. No console; Linux only (panel.py syncs the card and reads /dev/input).

  python3 build/boards/test-first-start.py OLD_PANEL.py [NEW_PANEL.py]

OLD_PANEL.py is panel.py as it was before the board part:
  git show after-0315-os-20261228:build/r36s-image/overlay/usr/local/lib/r36/panel.py > /tmp/panel-old.py
Part 1: with no BOOT/r36-board.json the new panel.py does what the old one does: every file on the pretend BOOT, every command sent to
        the pretend systemctl, what it prints and how it ends, case by case and start after start.
Part 2: r36-board.json: a board the app is sure of, a list tried in turn, the list used up, a press, the log, the sign.
Part 3: the power cut: the run is ended before each single write in turn; every start file must still name a board file that is on the card.
Part 4: BOOT is full from each single write on, in turn: never an error, never a restart that nothing remembers, never a console left on and dark.
The pretend systemctl writes "off" when it is asked to power off and "again" for any other word (the only other one panel.py has is the
one that starts the console again; this PC's guard refuses a written file that spells it, so the test does not)."""
import json, os, shutil, struct, subprocess, sys, tempfile, time
if not hasattr(os, 'sync') or not os.path.isdir('/dev'): sys.exit('this test runs on Linux only (panel.py calls os.sync and reads /dev/input)')
H = os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) < 2: sys.exit(__doc__)
OLD = sys.argv[1]; NEW = sys.argv[2] if len(sys.argv) > 2 else H + '/../r36s-image/overlay/usr/local/lib/r36/panel.py'
A, B, C3 = 'rk3326-r36ultra-v1.dtb', 'rk3326-r36ultra-v2.dtb', 'rk3326-r36s-type2-with-amplifier.dtb'      # the device folder's own list (C3: on the card, in no list unless a case says so)
D1, D2, D3 = 'rk3326-one.dtb', 'rk3326-two.dtb', 'rk3326-three.dtb'                                            # the device's "more_boards": what the app may name
bad = n_ok = 0; MADE = []      # (every pretend card this run made: taken away again at the end, file by file)
def ok(c, s):
    global bad, n_ok; print('ok  ' if c else 'FAIL', s); bad += not c; n_ok += bool(c)

# the program that stands in for the console: one pretend input device (a pipe, with a button going down in it when R36_PRESS is set), a count
# of every os.replace with the run ended before the R36_CUT-th, a BOOT that is full from the R36_FULL-th write on, and a note of every write to
# a pretend light
RUNNER = r'''
import builtins, errno, fcntl, os, runpy, struct, sys, threading, time
T = os.environ['R36_T']; FULL = int(os.environ.get('R36_FULL') or 0); KEYS = os.environ.get('R36_KEYS') or ''; HELD = os.environ.get('R36_HELD') or ''; LATE = float(os.environ.get('R36_LATE') or 0); BORN = time.monotonic(); LEDS = os.environ.get('R36_LEDS') or '/nowhere'; CUT = int(os.environ.get('R36_CUT') or 0); n = [0]
ls, op, rp, bo, io = os.listdir, os.open, os.replace, builtins.open, fcntl.ioctl
def listdir(p='.'):
    if p != '/dev/input': return ls(p)
    if time.monotonic() - BORN < LATE: raise FileNotFoundError(2, 'No such file or directory', p)      # (a pad whose driver comes late)
    return ['event0', 'mice']
def ioctl(fd, what, arg=0, *a):      # (the keys that are down when the wait starts: EVIOCGKEY)
    if what != 0x80604518: return io(fd, what, arg, *a)
    if not HELD: raise OSError(25, 'Inappropriate ioctl for device')
    b = bytearray(96); c = int(HELD); b[c >> 3] |= 1 << (c & 7); return bytes(b)
def open_(p, flags, *a):
    if p != '/dev/input/event0': return op(p, flags, *a)
    r, w = os.pipe(); os.set_blocking(r, False)
    ev = lambda c, v, t=1: os.write(w, struct.pack('llHHi', 0, 0, t, c, v))
    if os.environ.get('R36_PRESS'): c = int(os.environ['R36_PRESS']); ev(c, 1); ev(0, 0, 0); ev(c, 0); ev(0, 0, 0)      # (down and up again, as a finger does)
    def play():      # R36_KEYS: "seconds:key:value,..."; "seconds:key:shake" is a loose line, 50 times a second for a second and a half
        for x in KEYS.split(','):
            at, c, v = x.split(':'); time.sleep(max(0, t0 + float(at) - time.monotonic()))
            if v == 'shake':
                for _ in range(75): ev(int(c), 1); time.sleep(.01); ev(int(c), 0); time.sleep(.01)
            else: ev(int(c), int(v))
    t0 = time.monotonic(); KEYS and threading.Thread(target=play, daemon=True).start()
    return r
def replace(a, b):
    n[0] += 1
    with bo(T + '/replaces', 'w') as f: f.write(str(n[0]))
    if n[0] == CUT: os._exit(99)          # the power goes: this write and everything after it never happen
    return rp(a, b)
class Light:
    def __init__(s, p, f): s.p, s.f = p, f
    def __enter__(s): return s
    def __exit__(s, *a): s.f.close()
    def write(s, v):
        with bo(T + '/lights', 'a') as f: f.write('%s %s\n' % (os.path.relpath(s.p, LEDS), v))
        return s.f.write(v)
class Full:      # a BOOT with no room: the file is made, the words do not fit
    def __init__(s, f): s.f = f
    def __enter__(s): return s
    def __exit__(s, *a): s.f.close()
    def write(s, v): s.f.write(v[:7]); s.f.flush(); raise OSError(errno.ENOSPC, 'No space left on device')
fulls = [0]
def open2(p, mode='r', *a, **k):
    if FULL and 'w' in mode and str(p).startswith(T + '/boot/'):
        fulls[0] += 1
        with bo(T + '/writes', 'w') as f: f.write(str(fulls[0]))
        if fulls[0] >= FULL: return Full(bo(p, mode, *a, **k))
    f = bo(p, mode, *a, **k)
    return Light(p, f) if 'w' in mode and str(p).startswith(LEDS + '/') else f
os.listdir, os.open, os.replace, builtins.open, fcntl.ioctl = listdir, open_, replace, open2, ioctl
sys.argv = [sys.argv[1]]; runpy.run_path(sys.argv[0], run_name='__main__')
'''

def card(panel, extra='', files=('extlinux', 'good', 'factory'), read=None, panels=(A, B), more=(D1, D2, D3), fdt=A, crlf=False, match=None):
    """a pretend card and system in a new folder: BOOT with the three start files and the board files, the device's lists, a systemctl and
    an aplay that only write down what they were asked, a panel_match that answers `read`, three pretend lights and the stick lights"""
    T = tempfile.mkdtemp(prefix='first-start.'); MADE.append(T); os.makedirs(T + '/boot/extlinux'); os.makedirs(T + '/boot/dtb'); os.makedirs(T + '/bin'); os.makedirs(T + '/lib')
    shutil.copy(panel, T + '/lib/panel.py')
    with open(T + '/lib/runner.py', 'w') as f: f.write(RUNNER)
    with open(T + '/lib/panel_match.py', 'w') as f:
        f.write(match or 'def match(panels, d):\n    open(%r, "a").write(repr(list(panels)) + "\\n"); return %r\n' % (T + '/asked', (read, 90, 92) if read else None))
    with open(T + '/bin/systemctl', 'w') as f: f.write('#!/bin/sh\ncase "$*" in poweroff) echo off;; *) echo again;; esac >> %s/off\n' % T)
    with open(T + '/bin/aplay', 'w') as f: f.write('#!/bin/sh\ncat > %s/played.wav\necho "aplay $*" >> %s/sounds\n' % (T, T))
    os.chmod(T + '/bin/systemctl', 0o755); os.chmod(T + '/bin/aplay', 0o755)
    dev = {}
    if panels is not None: dev['panels'] = list(panels)
    if more is not None: dev['more_boards'] = list(more)
    with open(T + '/device.json', 'w') as f: json.dump(dev, f)
    for n in (A, B, C3, D1, D2, D3):
        with open(T + '/boot/dtb/' + n, 'wb') as f: f.write(b'\xd0\x0d\xfe\xed' + struct.pack('>I', 8 + len(n)) + n.encode())
    c = 'DEFAULT a\n' + ''.join('LABEL %s\n  LINUX /Image\n  FDT /dtb/%s\n  APPEND root=x r36slot=%s\n' % (l, fdt, l) for l in 'ab')
    for f in files:
        with open(T + '/boot/extlinux/%s.conf' % f, 'w', newline='') as o: o.write((c + (extra if f == 'extlinux' else '')).replace('\n', '\r\n' if crlf else '\n'))
    for d, b, t in (('green:power', '1', 'none [default-on] timer'), ('red:charging', '0', '[none] timer'), ('blue:card', '0', 'none [mmc1] timer')):
        os.makedirs(T + '/leds/' + d)
        for k, v in (('brightness', b), ('max_brightness', '255' if d.startswith('blue') else '1'), ('trigger', t)):
            with open(T + '/leds/%s/%s' % (d, k), 'w') as f: f.write(v + '\n')
    os.makedirs(T + '/leds/joyled')
    for k, v in (('brightness', '7'), ('max_brightness', '255'), ('pulse', '')):
        with open(T + '/leds/joyled/' + k, 'w') as f: f.write(v)
    return T, c
def run(T, wait='0', press=None, cut=0, **env):
    e = {**os.environ, 'R36_T': T, 'R36_BOOT': T + '/boot', 'R36_DEVICE': T + '/device.json', 'R36_PANEL_WAIT': wait, 'R36_LEDS': T + '/leds', 'R36_BLINK': '0.01',
         'PATH': T + '/bin:' + os.environ['PATH'], 'R36_CUT': str(cut), **env}
    if press: e['R36_PRESS'] = str(press)
    else: e.pop('R36_PRESS', None)
    return subprocess.run([sys.executable, '-B', T + '/lib/runner.py', T + '/lib/panel.py'], env=e, capture_output=True, text=True)
def rd(p, mode='r'):
    try:
        with open(p, mode, **({} if 'b' in mode else {'newline': ''})) as f: return f.read()
    except OSError: return None
def boot(T):
    """every file on the pretend BOOT, by name"""
    out = {}
    for d, _, fs in os.walk(T + '/boot'):
        for f in fs: out[os.path.relpath(d + '/' + f, T + '/boot')] = rd(d + '/' + f, 'rb')
    return out
def seen(T, r): return (boot(T), rd(T + '/off'), r.returncode, r.stdout.replace(T, 'T'), (r.stderr.replace(T, 'T').strip().split('\n') or [''])[-1])      # (of an error: its own line; the lines above it name line numbers, which moved)
get = lambda T, f: rd(T + '/boot/extlinux/%s.conf' % f)
def named(T):
    """the board file names on every plain FDT line of the three start files (a start file that is not there gives nothing)"""
    out = []
    for f in ('factory', 'good', 'extlinux'):
        for l in (get(T, f) or '').split('\n'):
            w = l.split()
            if len(w) == 2 and w[0] == 'FDT' and w[1].startswith('/dtb/'): out.append(w[1][5:])
    return out
def starts_ok(T): n = named(T); return len(n) == 6 and all(os.path.isfile(T + '/boot/dtb/' + x) for x in n) and all(get(T, f).count('APPEND root=x') == 2 for f in ('factory', 'good', 'extlinux'))
def board(T, **b):
    with open(T + '/boot/r36-board.json', 'w') as f: json.dump({'format': 1, **b}, f)
def result(T):
    try: return json.loads(rd(T + '/boot/r36-board-result.json'))
    except Exception: return {}
def logl(T): return [l for l in (rd(T + '/boot/r36-board-log.txt') or '').split('\n') if l]
def calls(T): return (rd(T + '/off') or '').split()
def tones(T):
    """how many tones the pretend aplay was given: stretches of sound with silence between them, in a proper WAV"""
    w = rd(T + '/played.wav', 'rb')
    if not w or w[:4] != b'RIFF' or w[8:16] != b'WAVEfmt ' or w[36:40] != b'data' or struct.unpack('<I', w[40:44])[0] != len(w) - 44: return -1
    s = struct.unpack('<%dh' % ((len(w) - 44) // 2), w[44:]); n = 0; quiet = 9999
    for v in s:
        if abs(v) > 2000:
            if quiet > 800: n += 1
            quiet = 0
        else: quiet += 1
    return n

# ---------------------------------------------------------------- part 1: no r36-board.json: the old answer, to the byte
print('== part 1: a card with no r36-board.json: old panel.py and new, side by side (the device has "more_boards" too: never used here)')
TRIAL = 'LABEL trial\n  LINUX /trial-best/Image\n  FDT /trial-best/%s\n' % A
RAISES = 'def match(panels, d): raise OSError(5, "Input/output error")\n'
CASES = [   # (what, the card, [each start in turn: (run words, files put on BOOT before it)])
 ('the screen read from the console is the other one', dict(read=B), [({}, {})]),
 ('no button pressed, the next one tried', {}, [({}, {})]),
 ('the screen read is the one in use', dict(read=A), [({}, {})]),
 ('an older card with no factory.conf', dict(read=B, files=('extlinux', 'good')), [({}, {})]),
 ('a trial label with its own folder', dict(read=B, extra=TRIAL), [({}, {})]),
 ('a button pressed', {}, [(dict(wait='5', press=304), {})]),
 ('only the power button pressed', {}, [(dict(wait='0.2', press=116), {})]),
 ('a press on the second start', {}, [({}, {}), (dict(wait='5', press=305), {}), ({}, {})]),
 ('no press, start after start, until every screen was tried twice and beyond', {}, [({}, {})] * 7),
 ('three screens, no press, nine starts', dict(panels=(A, B, C3)), [({}, {})] * 9),
 ('three screens, a press on the fourth start', dict(panels=(A, B, C3)), [({}, {})] * 3 + [(dict(wait='5', press=304), {}), ({}, {})]),
 ('one screen only', dict(panels=(A,)), [({}, {}), ({}, {})]),
 ('a device with no list', dict(panels=None), [({}, {})]),
 ('a device with no "more_boards"', dict(more=None), [({}, {}), ({}, {})]),
 ('r36-panel-ok is there', {}, [({}, {'r36-panel-ok': 'x\n'})]),
 ('the start file names a screen that is not on the list', dict(fdt=C3), [({}, {}), ({}, {})]),
 ('the start file names one of "more_boards"', dict(fdt=D2), [({}, {}), ({}, {})]),
 ('the reading fails', dict(match=RAISES), [({}, {}), ({}, {})]),
 ('the reading was tried before', dict(read=B), [({}, {'r36-panel-read': 'read\n'})]),
 ('all tried twice already', {}, [({}, {'r36-panel-try': '4', 'r36-panel-read': 'read\n'})]),
 ('start files with Windows line ends', dict(crlf=True), [({}, {}), ({}, {})]),
 ('start files with Windows line ends, the screen read', dict(crlf=True, read=B), [({}, {})]),
 ('a card with no extlinux.conf', dict(files=('good', 'factory')), [({}, {})]),
 ('a count file that is not a number', {}, [({}, {'r36-panel-try': 'x', 'r36-panel-read': 'read\n'})]),
 ('the files this part leaves behind are there, but no r36-board.json', {}, [({}, {'r36-board-result.json': '{"format": 1, "result": "no picture seen", "candidates": ["%s"], "starts": 2}\n' % D1, 'r36-board-log.txt': 'x\n'}), ({}, {})]),
]
for what, kw, runs in CASES:
    (To, _), (Tn, _) = card(OLD, **kw), card(NEW, **kw); same = True; why = ''
    for i, (rk, files) in enumerate(runs):
        for T in (To, Tn):
            for f, v in files.items():
                with open(T + '/boot/' + f, 'w') as o: o.write(v)
        o, n = seen(To, run(To, **rk)), seen(Tn, run(Tn, **rk))
        if o != n: same = False; why = ' start %d: %s' % (i + 1, [k for k, (x, y) in zip(('BOOT', 'systemctl', 'exit', 'printed', 'errors'), zip(o, n)) if x != y]); break
    ok(same, 'no r36-board.json, %s (%d start%s): the same files, commands, words and ending%s' % (what, len(runs), '' if len(runs) == 1 else 's', why))
# a broken r36-board.json is treated as not there: the same again, but for one printed line that says why
for what, txt in (('cut short', '{"format": 1, "dtb": "rk'), ('empty', ''), ('a list, not a record', '["rk3326-one.dtb"]'), ('not text', '\x00\x01\x02')):
    (To, _), (Tn, _) = card(OLD), card(NEW); same = True
    for T in (To, Tn):
        with open(T + '/boot/r36-board.json', 'w') as f: f.write(txt)
    for i in range(3):
        ro, rn = run(To), run(Tn); o, n = seen(To, ro), seen(Tn, rn); said = [l for l in n[3].split('\n') if l.startswith('r36-board.json cannot be read')]
        same = same and o[:3] == n[:3] and o[4] == n[4] and len(said) == 1 and o[3] == '\n'.join(l for l in n[3].split('\n') if l not in said)
    ok(same, 'r36-board.json %s: three starts as if it were not there, the reason printed each time' % what)

# ---------------------------------------------------------------- part 2: the board named on the computer
print('== part 2: r36-board.json')
both = lambda T, name: named(T) == [name] * 6
def as_without(what, more=(D1, D2, D3), device=None, **b):
    """r36-board.json names nothing this card can use: one line in the log, then exactly what a card with no such file does, three starts long"""
    (To, _), (Tn, _) = card(OLD, more=more), card(NEW, more=more); board(Tn, **b); same = True; lg = b''
    for T in (To, Tn):
        if device is not None: open(T + '/device.json', 'w').write(device)
    for i in range(3):
        ro, rn = run(To), run(Tn); bn = boot(Tn); lg = bn.pop('r36-board-log.txt', b''); bn.pop('r36-board.json')
        same = same and bn == boot(To) and rd(To + '/off') == rd(Tn + '/off') and ro.returncode == rn.returncode
    ok(same and b'can be used on this card' in lg and 'r36-board-result.json' not in boot(Tn), what + ': said in the log, then exactly what a card with no such file does')
# a. the app is sure, and this start used another file
T, c = card(NEW, extra=TRIAL); board(T, kind='k1', dtb=D2, how='exact: the old card\'s board file', sure=True, candidates=[D2]); r = run(T)
ok(r.returncode == 0 and both(T, D2) and get(T, 'extlinux') == (c + TRIAL).replace('/dtb/' + A, '/dtb/' + D2) and get(T, 'good') == c.replace(A, D2), 'sure, the start files named another: all three name it on both system drives, the trial label and everything else untouched ' + r.stderr[-300:])
ok(rd(T + '/boot/r36-panel-ok') == D2 + ' app\n' and calls(T) == ['again'], 'sure: r36-panel-ok says "<file> app", and the console starts again once, by itself')
x = result(T); ok(x.get('result') == 'named' and x.get('dtb') == D2 and x.get('kind') == 'k1' and x.get('format') == 1, 'sure: r36-board-result.json says named, which file and which kind')
L = logl(T); ok(len(L) == 1 and len(L[0].split(' | ')) == 5 and L[0].split(' | ')[1] == A and D2 in L[0], 'sure: one line in the log, five parts, the file this start used and the one that comes next')
ok(not os.path.exists(T + '/asked') and not os.path.exists(T + '/boot/r36-panel-read') and not [f for f in os.listdir(T + '/boot/extlinux') + os.listdir(T + '/boot') if f.endswith('.new')], 'sure: nothing is read from a second card, no half file is left')
before = seen(T, r)[0]; r = run(T); ok(r.returncode == 0 and boot(T) == before and calls(T) == ['again'], 'sure, the next start: nothing more is written, no second restart')
# b. sure and already right
T, c = card(NEW, fdt=D2); board(T, kind='k1', dtb=D2, sure=True); r = run(T)
ok(r.returncode == 0 and all(get(T, f) == c for f in ('extlinux', 'good', 'factory')) and rd(T + '/boot/r36-panel-ok') == D2 + ' app\n' and calls(T) == [] and result(T).get('result') == 'named', 'sure, the start files right already, no r36-panel-ok (a half write): it is written, no restart')
T, c = card(NEW); board(T, dtb=B, sure=True); r = run(T)
ok(both(T, B) and rd(T + '/boot/r36-panel-ok') == B + ' app\n' and calls(T) == ['again'], 'sure, a file of the device\'s own "panels": put in the same way')
# c. sure and r36-panel-ok there
T, c = card(NEW, fdt=D2); board(T, kind='k1', dtb=D2, sure=True); open(T + '/boot/r36-panel-ok', 'w').write(D2 + ' app\n'); before = boot(T); r = run(T)
ok(r.returncode == 0 and boot(T) == before and calls(T) == [] and r.stdout == '', 'sure and r36-panel-ok there: nothing at all, as today')
# d. sure, a half write of the start files
T, c = card(NEW); board(T, dtb=D2, sure=True)
for f in ('factory', 'good'): open(T + '/boot/extlinux/%s.conf' % f, 'w').write(c.replace(A, D2))
r = run(T); ok(both(T, D2) and calls(T) == ['again'] and rd(T + '/boot/r36-panel-ok') == D2 + ' app\n', 'sure, only two of the three start files named it: the third is put right, one restart')
T, c = card(NEW, fdt=D2); board(T, dtb=D2, sure=True); open(T + '/boot/extlinux/factory.conf', 'w').write(c.replace(D2, D3)); r = run(T)
ok(both(T, D2) and calls(T) == ['again'], 'sure, a spare start file named a third board file: put right too')
T, c = card(NEW, files=('extlinux', 'good')); board(T, dtb=D2, sure=True); r = run(T)
ok(r.returncode == 0 and named(T) == [D2] * 4 and not os.path.exists(T + '/boot/extlinux/factory.conf'), 'sure, an older card with no factory.conf: the two that are there are put right')
T, c = card(NEW, crlf=True); board(T, dtb=D2, sure=True); r = run(T)
ok(r.returncode == 0 and both(T, D2) and starts_ok(T), 'sure, start files with Windows line ends: put right')
# e. names this card cannot use: not on BOOT/dtb, or on it but in neither of the device's lists
T, c = card(NEW); board(T, dtb='rk3326-not-here.dtb', sure=True, candidates=['rk3326-not-here.dtb', D1, D2]); r = run(T)
ok(r.returncode == 0 and not os.path.exists(T + '/boot/r36-panel-ok') and both(T, D1) and calls(T) == ['again'] and any('left out: rk3326-not-here.dtb' in l for l in logl(T)), 'sure, but its board file is not on the card: named in the log, never put in a start file; the rest of the list is used')
T, c = card(NEW); board(T, dtb=C3, sure=True, candidates=[C3, D1, D2]); r = run(T)
ok(r.returncode == 0 and not os.path.exists(T + '/boot/r36-panel-ok') and both(T, D1) and C3 not in named(T) and any('left out: ' + C3 in l for l in logl(T)), 'sure, but its board file is in neither "panels" nor "more_boards" (though it is on the card): named in the log, never put in a start file')
T, c = card(NEW, fdt=D1); board(T, candidates=[D1, C3, D2]); r = run(T); ok(result(T).get('candidates') == [D1, D2] and both(T, D2), 'a list with such a file in the middle: it is left out, the others are tried')
T, c = card(NEW, more=None); board(T, candidates=[D1, B, D2]); r = run(T); ok(result(T) == {} and both(T, B) and calls(T) == ['again'], 'a device with no "more_boards": only names from its "panels" count')
as_without('the one file named is not on the card', dtb='rk3326-not-here.dtb', sure=True)
as_without('the one file named is on the card but in neither list', dtb=C3, sure=True, candidates=[C3])
as_without('a device with no "more_boards" and a list of new kinds', more=None, candidates=[D1, D2, D3])
as_without('an r36-board.json with no names in it', kind='x', how='nothing found')
as_without('the device\'s own file cannot be read', device='{"panels": [', candidates=[D1, D2])
T, c = card(NEW); board(T, dtb=D2, sure='true', candidates=[D2, D1]); r = run(T)
ok(not os.path.exists(T + '/boot/r36-panel-ok') and both(T, D2), '"sure" must be true itself: the word "true" in quotes is a list, not a lock')

# g. a list of three, nobody presses: every file twice, then the sign and off, and no new round by itself
T, c = card(NEW, fdt=D1, extra=TRIAL); board(T, kind=None, dtb=D1, how='the owner\'s answers', sure=False, candidates=[D1, D2, D3]); want = [D2, D3, D1, D2, D3]; good = True; why = ''
for i, nxt in enumerate(want):
    for f in ('played.wav', 'lights'): os.path.exists(T + '/' + f) and os.remove(T + '/' + f)
    r = run(T); x = result(T)
    if not (r.returncode == 0 and both(T, nxt) and calls(T) == ['again'] * (i + 1) and x.get('result') == 'trying' and x.get('starts') == i + 1 and x.get('dtb') == nxt and tones(T) == 1 and starts_ok(T) and TRIAL in get(T, 'extlinux')):
        good = False; why = 'start %d: %s %s %s %s' % (i + 1, named(T), calls(T), x, r.stderr[-300:]); break
ok(good, 'a list of three, no press, starts 1 to 5: each ends with the next file in all three start files, one restart by itself, one tone, the count kept ' + why)
ok(rd(T + '/asked') == repr([D1, D2, D3]) + '\n' and not os.path.exists(T + '/boot/r36-panel-ok') and not os.path.exists(T + '/boot/r36-panel-try'), 'the list: the second-card reading is asked once, about the list\'s files only, and comes first')
for f in ('played.wav', 'lights'): os.path.exists(T + '/' + f) and os.remove(T + '/' + f)
r = run(T); x = result(T)
ok(r.returncode == 0 and calls(T) == ['again'] * 5 + ['off'] and both(T, D1), 'start 6, no press: the first of the list is back in the start files and the console switches off (no restart) ' + r.stderr[-300:])
ok(x.get('result') == 'no picture seen' and x.get('tried') == [D1, D2, D3] and x.get('starts') == 6 and x.get('format') == 1 and isinstance(x.get('at'), (int, float)), 'the list used up: r36-board-result.json says "no picture seen", the files tried and when')
ok(tones(T) == 3, 'the list used up: three tones through aplay (a proper WAV, three stretches of sound)')
lights = (rd(T + '/lights') or '').split('\n')
ok(lights.count('green:power/brightness 0') == 3 and lights.count('green:power/brightness 1') == 3 and lights.count('red:charging/brightness 1') == 3 and lights.count('blue:card/brightness 255') == 3 and lights.count('blue:card/brightness 0') == 3, 'the list used up: every plain light blinks three times')
ok(rd(T + '/leds/green:power/brightness').strip() == '1' and rd(T + '/leds/red:charging/brightness').strip() == '0' and rd(T + '/leds/green:power/trigger') == 'default-on' and rd(T + '/leds/blue:card/trigger') == 'mmc1' and rd(T + '/leds/red:charging/trigger') == '[none] timer\n', 'the lights are left as they were: on stays on, off stays off, a light that followed something follows it again')
ok(not [l for l in lights if l.startswith('joyled')] and rd(T + '/leds/joyled/brightness') == '7', 'a light with colours of its own (the stick lights) is never touched')
L = logl(T); ok(len(L) == 12 and all(len(l.split(' | ')) == 5 for l in L) and [l.split(' | ')[1] for l in L[::2]] == [D1, D2, D3, D1, D2, D3] and all(l.split(' | ')[3] == 'waiting' for l in L[::2]) and all(l.split(' | ')[3] == 'no press' for l in L[1::2]), 'the log: two lines a start (waiting, then no press), the file each start used, in order')
before = boot(T); os.remove(T + '/played.wav'); r = run(T)
ok(r.returncode == 0 and calls(T) == ['again'] * 5 + ['off'] * 2 and both(T, D1) and result(T) == json.loads(before['r36-board-result.json']) and tones(T) == 3, 'switched on again after that: the first file, the wait, the sign and off; no new round, no restart, the start files and the result untouched')
r = run(T, wait='5', press=304); x = result(T)
ok(r.returncode == 0 and rd(T + '/boot/r36-panel-ok') == D1 + ' pressed\n' and x.get('result') == 'pressed' and x.get('dtb') == D1 and calls(T) == ['again'] * 5 + ['off'] * 2 and logl(T)[-1].split(' | ')[3] == 'press', 'and a press then: locked, r36-panel-ok "<file> pressed", the result says which, nothing switched off')
# h. a list of three, the second is right
T, c = card(NEW, fdt=D1); board(T, dtb=D1, sure=False, candidates=[D1, D2, D3]); run(T); r = run(T, wait='5', press=304); x = result(T)
ok(r.returncode == 0 and both(T, D2) and rd(T + '/boot/r36-panel-ok') == D2 + ' pressed\n' and calls(T) == ['again'] and x.get('result') == 'pressed' and x.get('dtb') == D2 and x.get('tried') == [D1, D2], 'the second of three is right: one restart by itself, a press, locked on the second; the result names it and what was tried')
before = boot(T); r = run(T); ok(boot(T) == before and calls(T) == ['again'], 'after the lock: nothing more')
T, c = card(NEW, fdt=D1); board(T, dtb=D1, sure=False, candidates=[D1, D2, D3]); r = run(T, wait='0.2', press=116)
ok(not os.path.exists(T + '/boot/r36-panel-ok') and both(T, D2), 'the power button is not a press: the next file is tried')
T, c = card(NEW, fdt=D1); board(T, dtb=D1, sure=False, candidates=[D1, D2, D3]); run(T); open(T + '/boot/extlinux/good.conf', 'w').write(c); r = run(T, wait='5', press=304)
ok(both(T, D2) and rd(T + '/boot/r36-panel-ok') == D2 + ' pressed\n', 'a press while a spare start file still names another: the lock puts all three on the file in use')
# i. the start files name a file that is not on the list
T, c = card(NEW); board(T, sure=False, candidates=[D1, D2, D3]); r = run(T)
ok(r.returncode == 0 and both(T, D1) and calls(T) == ['again'] and result(T) == {} and not os.path.exists(T + '/asked'), 'the start files name a file that is not on the list: the first of the list goes in, one restart, not counted as a try')
r = run(T); ok(result(T).get('starts') == 1 and both(T, D2), 'and the start after it is try 1')
# j. names that are not on the card or are not names
T, c = card(NEW, fdt=D1); board(T, sure=False, candidates=[D1, 'rk3326-nope.dtb', '../boot.scr', 7, D2, D1, 'dtb/' + D3, None, {'a': 1}]); r = run(T); x = result(T)
ok(r.returncode == 0 and x.get('candidates') == [D1, D2] and both(T, D2) and any('left out: rk3326-nope.dtb, ../boot.scr, 7, dtb/' + D3 + ', None, ' in l for l in logl(T)), 'names that are not on the card, paths and things that are not names are left out and named in the log ' + r.stderr[-200:])
T, c = card(NEW, fdt=D2); board(T, dtb=D2, candidates=[D1, D3]); r = run(T); ok(result(T).get('candidates') == [D2, D1, D3], '"dtb" is tried first when the list forgot it')
T, c = card(NEW, fdt=D2); board(T, dtb=D2); run(T); r = run(T); ok(result(T).get('result') == 'no picture seen' and calls(T) == ['again', 'off'] and both(T, D2), 'one file, not sure, no list: tried twice, then the sign and off')
T, c = card(NEW, panels=(A,), fdt=D1); board(T, sure=False, candidates=[D1, D2]); r = run(T); ok(both(T, D2) and not os.path.exists(T + '/boot/r36-panel-ok'), 'a card made for one screen ("panels" of one) still tries the app\'s list')
# k. the second-card reading, limited to the list
T, c = card(NEW, fdt=D1, read=D3); board(T, kind='k9', sure=False, candidates=[D1, D2, D3]); r = run(T); x = result(T)
ok(r.returncode == 0 and rd(T + '/asked') == repr([D1, D2, D3]) + '\n' and both(T, D3) and rd(T + '/boot/r36-panel-ok') == D3 + ' read\n' and calls(T) == ['again'] and x.get('result') == 'read' and x.get('dtb') == D3, 'the console\'s own system names a file of the list: locked on it, one restart by itself (no power press)')
T, c = card(NEW, fdt=D1, read=D1); board(T, sure=False, candidates=[D1, D2, D3]); r = run(T)
ok(rd(T + '/boot/r36-panel-ok') == D1 + ' read\n' and calls(T) == [] and all(get(T, f) == c for f in ('extlinux', 'good', 'factory')), 'the reading names the file in use: locked, nothing else written to the start files, no restart')
T, c = card(NEW, fdt=D1, match=RAISES); board(T, sure=False, candidates=[D1, D2]); r = run(T); ok(r.returncode == 0 and both(T, D2) and 'panel read failed' in r.stdout, 'the reading fails: said, and the list goes on')
# l. the log holds 40 lines
T, c = card(NEW, fdt=D1); board(T, sure=False, candidates=[D1, D2]); open(T + '/boot/r36-board-log.txt', 'w').write(''.join('old %d\n' % i for i in range(60))); r = run(T); L = logl(T)
ok(len(L) == 40 and L[0] == 'old 22' and L[-1].split(' | ')[3] == 'no press' and L[-2].split(' | ')[3] == 'waiting', 'the log never holds more than 40 lines: the oldest go')
# m. the sign cannot fail
T, c = card(NEW, fdt=D1); board(T, candidates=[D1]); run(T); r = run(T, R36_APLAY=T + '/bin/no-such-player', R36_LEDS=T + '/no-lights')
ok(r.returncode == 0 and calls(T) == ['again', 'off'] and 'no tone' in r.stdout and 'no lights' in r.stdout, 'no player and no lights folder: said, left out, and the console still switches off ' + r.stderr[-300:])
T, c = card(NEW, fdt=D1); board(T, candidates=[D1]); run(T); os.remove(T + '/leds/green:power/max_brightness'); os.chmod(T + '/leds/red:charging/brightness', 0o444)
with open(T + '/bin/aplay', 'w') as f: f.write('#!/bin/sh\nexit 1\n')
r = run(T); ok(r.returncode == 0 and calls(T) == ['again', 'off'], 'a player that fails, a light with a file missing, a light that cannot be written: still no error, still off ' + r.stderr[-300:])
with open(T + '/bin/aplay', 'w') as f: f.write('#!/bin/sh\nexec sleep 30\n')
r = run(T); ok(r.returncode == 0 and calls(T) == ['again', 'off', 'off'] and 'did not end' in r.stdout, 'a player that hangs: waited for 6 s at most, said, still off ' + r.stderr[-300:])
# n. a new list from the app begins again; the same list with the result removed begins again
T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2]); [run(T) for _ in range(4)]; ok(result(T).get('result') == 'no picture seen', '(a list of two used up after four starts)')
board(T, candidates=[D1, D3]); r = run(T); x = result(T); ok(x.get('result') == 'trying' and x.get('starts') == 1 and x.get('candidates') == [D1, D3] and both(T, D3), 'the app writes another list: the trying begins again with it')
T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2]); [run(T) for _ in range(4)]; os.remove(T + '/boot/r36-board-result.json'); r = run(T)
ok(result(T).get('result') == 'trying' and result(T).get('starts') == 1, 'the same list with r36-board-result.json removed (the app\'s way to ask again): the trying begins again')
T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2]); open(T + '/boot/r36-board-result.json', 'w').write('{"format": 1, "resu'); r = run(T)
ok(r.returncode == 0 and result(T).get('starts') == 1, 'a result file cut short: read as none')
# o. what counts as a press: a wrong board file must never lock itself
def heard(what, want, **kw):
    T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2, D3]); r = run(T, **{'wait': '2.5', **kw}); got = rd(T + '/boot/r36-panel-ok')
    ok(r.returncode == 0 and got == (D1 + ' pressed\n' if want else None) and (both(T, D1) and calls(T) == [] if want else both(T, D2) and calls(T) == ['again']), 'press: %s: %s %s' % (what, 'counts, locked' if want else 'does not count, the next file is tried', r.stderr[-300:]))
    return r
heard('a button down and up', True, R36_KEYS='0.5:304:1,0.6:304:0')
heard('a volume key down and up', True, R36_KEYS='1.5:115:1,1.6:115:0')
heard('a button pressed eight times in a second', True, R36_KEYS=','.join('%.2f:304:1,%.2f:304:0' % (0.3 + i / 8, 0.36 + i / 8) for i in range(8)))
heard('a button held for 1.5 s (with the repeats a held key sends), then let go', True, R36_KEYS='0.3:304:1,0.8:304:2,1.0:304:2,1.8:304:0')
heard('a button still down when the time is up, let go a second later', True, R36_KEYS='2.2:304:1,3.4:304:0')
heard('a button on a pad whose driver comes 1.5 s late', True, wait='4', R36_LATE='1.5', R36_KEYS='0.4:304:1,0.5:304:0')
heard('nothing at all, no input device ever', False, wait='0.5', R36_LATE='99')
heard('a line that goes down at the start and never comes up', False, R36_KEYS='0.1:304:1')
heard('a line that goes down later and never comes up', False, R36_KEYS='1.6:304:1')
heard('a key that is down before the wait starts and stays down', False, R36_HELD='304')
heard('a key that is down before the wait starts, sends repeats and is let go', False, R36_HELD='304', R36_KEYS='0.2:304:2,0.5:304:0')
heard('a key that was down before the wait, let go, then pressed properly', True, R36_HELD='304', R36_KEYS='0.2:304:0,0.6:304:1,0.7:304:0')
r = heard('a loose line that goes up and down 50 times a second', False, wait='3', R36_KEYS='0.3:114:shake'); ok('not a finger: key 114 of event0' in r.stdout, 'and it is said which key that was')
heard('a loose line, and a finger on another button', True, wait='3', R36_KEYS='0.3:114:shake,1.9:304:1,2.0:304:0')
heard('the power button down and up', False, R36_KEYS='0.5:116:1,0.6:116:0')
# p. the power goes, or somebody switches the console off, inside the wait: that was the file's turn
def killed(T, after=0.8):
    e = {**os.environ, 'R36_T': T, 'R36_BOOT': T + '/boot', 'R36_DEVICE': T + '/device.json', 'R36_PANEL_WAIT': '30', 'R36_LEDS': T + '/leds', 'R36_BLINK': '0.01', 'PATH': T + '/bin:' + os.environ['PATH']}
    p = subprocess.Popen([sys.executable, '-B', T + '/lib/runner.py', T + '/lib/panel.py'], env=e, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        if result(T).get('waiting') is True: break
        time.sleep(0.1)
    time.sleep(0.2); p.kill(); p.wait()
T, c = card(NEW, fdt=D1); board(T, dtb=D1, candidates=[D1, D2, D3]); killed(T); x = result(T)
ok(x.get('waiting') is True and x.get('result') == 'trying' and x.get('dtb') == D1 and x.get('starts') == 0 and both(T, D1), 'switched off in the middle of the wait: the card says which file was waited on')
r = run(T, wait='30'); x = result(T)
ok(r.returncode == 0 and both(T, D2) and calls(T) == ['again'] and x.get('starts') == 1 and x.get('tried') == [D1] and x.get('waiting') is False and 'switched off while it waited' in logl(T)[-1], 'the start after that does not wait on the same dark file again: the next one, one restart by itself')
T, c = card(NEW, fdt=D1); board(T, dtb=D1, candidates=[D1, D2])
for i in range(12):
    if result(T).get('result') == 'no picture seen': break
    killed(T); run(T, wait='30')
ok(result(T).get('result') == 'no picture seen' and result(T).get('starts') == 4 and calls(T) == ['again'] * 3 + ['off'] and both(T, D1), 'switched off in every wait: it still ends after every file had two turns (%d rounds)' % i)
T, c = card(NEW, fdt=D1); board(T, dtb=D1, candidates=[D1, D2, D3]); killed(T)
for f in ('factory', 'good', 'extlinux'): open(T + '/boot/extlinux/%s.conf' % f, 'w').write(c.replace(D1, D2))
r = run(T, wait='2', press=304); x = result(T); ok(both(T, D2) and rd(T + '/boot/r36-panel-ok') == D2 + ' pressed\n' and x.get('starts') == 2 and x.get('tried') == [D1, D2] and calls(T) == [], 'the wait was over and only its count was cut off: counted now, and this start waits on its own file')
# q. result files that are whole but wrong
for what, txt in (('a list', '[1, 2]'), ('no text', '\x00\xff\x01'), ('a count that is a word', {'starts': 'x'}), ('a count that is true', {'starts': True}), ('a count below nothing', {'starts': -9}), ('a count and tried files of the wrong kind', {'starts': 0, 'tried': 5}), ('tried files that are not names', {'starts': 0, 'tried': [None, {}, [], 'x']}), ('a waiting mark on a file nobody knows', {'starts': 0, 'waiting': True, 'dtb': 'x.dtb'}), ('a waiting mark on no name', {'starts': 0, 'waiting': True, 'dtb': {}})):
    T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2])
    with open(T + '/boot/r36-board-result.json', 'w', encoding='latin1') as f: f.write(txt if isinstance(txt, str) else json.dumps({'format': 1, 'result': 'trying', 'dtb': D1, 'candidates': [D1, D2], **txt}))
    ends = [run(T).returncode for _ in range(4)]
    ok(ends == [0] * 4 and result(T).get('result') == 'no picture seen' and calls(T) == ['again'] * 3 + ['off'] and both(T, D1), 'r36-board-result.json with %s: the trying begins again and ends after four starts %s' % (what, (ends, calls(T), result(T)) if calls(T) != ['again'] * 3 + ['off'] else ''))
T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2]); open(T + '/boot/r36-board-result.json', 'w').write(json.dumps({'result': 'trying', 'starts': 999, 'candidates': [D1, D2]})); r = run(T)
ok(r.returncode == 0 and result(T).get('result') == 'no picture seen' and calls(T) == ['off'], 'a count far too high: the end, not a round without end')
# r. start files that are missing or cut
T, c = card(NEW, files=('good', 'factory'), fdt=D1); board(T, dtb=D1, candidates=[D1, D2]); r = run(T)
ok(r.returncode == 0 and both(T, D2) and starts_ok(T) and calls(T) == ['again'], 'extlinux.conf is gone (the bootloader started from good.conf): put back from it, and the list goes on ' + r.stderr[-200:])
T, c = card(NEW, files=('good', 'factory'), fdt=A); board(T, dtb=D2, sure=True); r = run(T)
ok(r.returncode == 0 and both(T, D2) and calls(T) == ['again'] and rd(T + '/boot/r36-panel-ok') == D2 + ' app\n', 'the same with a board the app is sure of: all three name it')
T, c = card(NEW, files=('factory',), fdt=D1); open(T + '/boot/extlinux/extlinux.conf', 'w').close(); board(T, dtb=D1, candidates=[D1, D2]); r = run(T)
ok(r.returncode == 0 and named(T) == [D2] * 4 and calls(T) == ['again'], 'extlinux.conf is empty and there is no good.conf: put back from factory.conf')
T, c = card(NEW, files=('extlinux',), fdt=D1); board(T, candidates=[D1, D2]); [run(T) for _ in range(4)]
ok(named(T) == [D1] * 2 and result(T).get('result') == 'no picture seen' and calls(T) == ['again'] * 3 + ['off'] and os.listdir(T + '/boot/extlinux') == ['extlinux.conf'], 'no good.conf and no factory.conf: the whole list is still tried, and no start file is made up')
(To, _), (Tn, _) = card(OLD, files=()), card(NEW, files=()); board(Tn, candidates=[D1, D2]); ro, rn = run(To), run(Tn)
ok(ro.returncode == rn.returncode == 1 and calls(Tn) == [] and 'no start file names a board file' in logl(Tn)[-1], 'no start file at all: said in the log, then as a card with no r36-board.json')
# s. a board file that is on the card but not whole
for what, data in (('empty', b''), ('cut short', b'\xd0\x0d\xfe\xed' + struct.pack('>I', 90000) + b'x' * 500), ('not a board file', b'<html>' * 50)):
    T, c = card(NEW, fdt=D1); open(T + '/boot/dtb/' + D2, 'wb').write(data); board(T, candidates=[D1, D2, D3]); r = run(T)
    ok(r.returncode == 0 and both(T, D3) and result(T).get('candidates') == [D1, D3] and any('left out: ' + D2 in l for l in logl(T)), 'a board file that is %s: never put in a start file, the others are tried' % what)
T, c = card(NEW); open(T + '/boot/dtb/' + D2, 'wb').write(b''); board(T, dtb=D2, sure=True); r = run(T); ok(D2 not in named(T) and not (rd(T + '/boot/r36-panel-ok') or '').startswith(D2), 'sure, but its board file is empty: never locked')
T, c = card(NEW, fdt=D1); open(T + '/boot/r36-board.json', 'w').write('{"candidates": ["%s", "\\ud800.dtb", "%s"], "kind": "\\ud800"}' % (D1, D2)); r = run(T); ok(r.returncode == 0 and both(T, D2), 'a name that cannot be printed: left out, no error ' + r.stderr[-200:])
# the old test's own cases still hold for the new file
r = subprocess.run([sys.executable, '-B', H + '/../test-panel-files.py', NEW], capture_output=True, text=True) if os.path.exists(H + '/../test-panel-files.py') else None
ok(r is not None and r.returncode == 0 and 'screen files: passed' in r.stdout, 'build/test-panel-files.py passes with the new panel.py, unchanged')

# ---------------------------------------------------------------- part 3: the power cut
print('== part 3: the power goes before each single write')
def cuts(what, make, starts_before=0, wait='0', press=None, after=8, end=None):
    """make() gives a fresh card. An uncut start counts its writes; then, for each of them in turn, a fresh card is run with the power going before that
    write. Wanted each time: every start file names a board file that is on the card, and the starts after it reach `end`"""
    T = make()
    for _ in range(starts_before): run(T)
    os.path.exists(T + '/replaces') and os.remove(T + '/replaces')
    r = run(T, wait, press); n = int(rd(T + '/replaces') or 0); worst = ''
    for k in range(1, n + 1):
        T = make()
        for _ in range(starts_before): run(T)
        r = run(T, wait, press, cut=k)
        if r.returncode != 99: worst = 'write %d: the run was not cut (%d) %s' % (k, r.returncode, r.stderr[-200:]); break
        if not starts_ok(T): worst = 'write %d: the start files name %s' % (k, named(T)); break
        for _ in range(after):
            r = run(T)
            if r.returncode != 0 or not starts_ok(T): worst = 'write %d: a later start ended %d, start files %s %s' % (k, r.returncode, named(T), r.stderr[-200:]); break
        if worst: break
        if end and not end(T): worst = 'write %d: the starts after it ended with %s, %s, %s' % (k, named(T), result(T), calls(T)); break
    ok(n > 0 and not worst, 'power cut, %s: %d writes, cut before each in turn: the card always names board files that are there%s %s' % (what, n, ', and the starts after it end right' if end else '', worst))
def mk(fdt=D1, **b):
    def f():
        T, c = card(NEW, fdt=fdt, extra=TRIAL); board(T, **b); return T
    return f
locked = lambda name, word: lambda T: both(T, name) and rd(T + '/boot/r36-panel-ok') == '%s %s\n' % (name, word)
cuts('the app is sure, the start files named another', mk(fdt=A, dtb=D2, sure=True), end=locked(D2, 'app'))
cuts('the app is sure, the start files right', mk(fdt=D2, dtb=D2, sure=True), end=locked(D2, 'app'))
def used_up(T):
    waits = [l.split(' | ')[1] for l in logl(T) if l.split(' | ')[3] == 'waiting' and 'start' in l.split(' | ')[2]]; c = calls(T)
    return both(T, D1) and result(T).get('result') == 'no picture seen' and c[-1] == 'off' and all(waits.count(d) >= 2 for d in (D1, D2, D3)) and 'again' not in c[c.index('off'):]
for i in range(6): cuts('a list of three, no press, start %d of 6' % (i + 1), mk(dtb=D1, candidates=[D1, D2, D3]), starts_before=i, after=9, end=used_up)
cuts('a list of three, switched on again after it was used up', mk(dtb=D1, candidates=[D1, D2, D3]), starts_before=6, after=2, end=used_up)
cuts('a press on the second of three', mk(dtb=D1, candidates=[D1, D2, D3]), starts_before=1, wait='5', press=304, after=0)
def mk_read():
    T, c = card(NEW, fdt=D1, read=D3); board(T, candidates=[D1, D2, D3]); return T
cuts('the screen read from the console\'s own system', mk_read, after=0)
cuts('the start files name a file that is not on the list', mk(fdt=A, candidates=[D1, D2, D3]), after=9, end=used_up)
def mk_half():
    T, c = card(NEW, fdt=D1); board(T, candidates=[D1, D2, D3]); run(T); open(T + '/boot/extlinux/good.conf', 'w').write(c); return T
cuts('a press while a spare start file names another', mk_half, wait='5', press=304, after=0)

# ---------------------------------------------------------------- part 4: a full BOOT
print('== part 4: BOOT is full from each single write on')
def full(what, make, starts_before=0, press=None, stays=False):
    T = make(); [run(T) for _ in range(starts_before)]; run(T, '1' if press else '0', press, R36_FULL='9999'); n = int(rd(T + '/writes') or 0); worst = ''
    for k in range(1, n + 1):
        T = make(); [run(T) for _ in range(starts_before)]; before = len(calls(T)); was = named(T)
        r = run(T, '1' if press else '0', press, R36_FULL=str(k)); c = calls(T)[before:]; half = [f for d in ('/boot', '/boot/extlinux') for f in os.listdir(T + d) if f.endswith('.new')]
        if r.returncode != 0 or not starts_ok(T) or half: worst = 'write %d: ended %d, %s, %s %s' % (k, r.returncode, named(T), half, r.stderr[-300:]); break
        if stays and c: worst = 'write %d: a console somebody uses was sent %s' % (k, c); break
        if not stays and len(c) != 1: worst = 'write %d: a dark console was left on: %s' % (k, c); break
        if c == ['again'] and named(T) == was and result(T).get('starts', 0) <= starts_before and not rd(T + '/boot/r36-panel-ok'): worst = 'write %d: started again with nothing changed' % k; break
        # each start full from its k-th write on, 24 starts long: at most the list's own restarts (every one of them counted on the card), and off at the end
        T2 = make(); [run(T2) for _ in range(starts_before)]; before = len(calls(T2)); [run(T2, R36_FULL=str(k)) for _ in range(24)] if not stays else None; c = calls(T2)[before:]
        if c.count('again') > 7 or (not stays and c[-1:] != ['off'] and not rd(T2 + '/boot/r36-panel-ok')): worst = 'write %d: full for good, it went %s' % (k, c); break
    ok(n > 0 and not worst, 'BOOT full, %s: %d writes, full from each in turn: %s, no half file, never round and round %s' % (what, n, 'the console stays on' if stays else 'one restart that is kept, or the sign and off', worst))
full('the app is sure, the start files named another', mk(fdt=A, dtb=D2, sure=True))
full('the app is sure, the start files right', mk(fdt=D2, dtb=D2, sure=True), stays=True)
for i in (0, 1, 5): full('a list of three, no press, start %d of 6' % (i + 1), mk(dtb=D1, candidates=[D1, D2, D3]), starts_before=i)
full('a list of three, a press', mk(dtb=D1, candidates=[D1, D2, D3]), press=304, stays=True)
full('the start files name a file that is not on the list', mk(fdt=A, candidates=[D1, D2, D3]))
T = mk(dtb=D1, candidates=[D1, D2])(); r = run(T, R36_FULL='1'); ok(tones(T) == 3 and calls(T) == ['off'] and both(T, D1), 'BOOT full from the first write: three tones and off, the start files untouched')

for T in MADE:
    for d, ds, fs in os.walk(T, topdown=False):
        for f in fs: os.chmod(d + '/' + f, 0o600); os.remove(d + '/' + f)
        os.rmdir(d)
print('first start with a board file: %d passed, %d failed' % (n_ok, bad)); sys.exit(bool(bad))
