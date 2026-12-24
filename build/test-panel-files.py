#!/usr/bin/python3
# Checked-against: overlay panel.py, panel_match.py (match), assemble.sh (the three start files, two labels each), r36-trial.sh (a "trial" label with its own FDT folder). 24 Dec 2026
"""The right screen's board file reaches every file the bootloader may start from. No console.   python3 build/test-panel-files.py [another panel.py]"""
import json, os, shutil, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__)); P = sys.argv[1] if len(sys.argv) > 1 else H + '/r36s-image/overlay/usr/local/lib/r36/panel.py'; bad = 0
A, B = 'rk3326-r36ultra-v1.dtb', 'rk3326-r36ultra-v2.dtb'
def ok(c, s):
    global bad; print('ok  ' if c else 'FAIL', s); bad += not c
def card(extra='', files=('extlinux', 'good', 'factory'), read=None):
    T = tempfile.mkdtemp(); os.makedirs(T + '/boot/extlinux'); os.makedirs(T + '/bin'); os.makedirs(T + '/lib'); shutil.copy(P, T + '/lib/panel.py')
    with open(T + '/lib/panel_match.py', 'w') as f: f.write('def match(panels, d): return %r\n' % ((read, 90, 92) if read else None,))
    with open(T + '/bin/systemctl', 'w') as f: f.write('#!/bin/sh\necho "$*" >> %s/off\n' % T)
    os.chmod(T + '/bin/systemctl', 0o755)
    with open(T + '/device.json', 'w') as f: json.dump({'panels': [A, B]}, f)
    c = 'DEFAULT a\n' + ''.join('LABEL %s\n  LINUX /Image\n  FDT /dtb/%s\n  APPEND root=x r36slot=%s\n' % (l, A, l) for l in 'ab')
    for f in files:
        with open(T + '/boot/extlinux/%s.conf' % f, 'w') as o: o.write(c + (extra if f == 'extlinux' else ''))
    return T, c
def run(T): return subprocess.run([sys.executable, T + '/lib/panel.py'], env={**os.environ, 'R36_BOOT': T + '/boot', 'R36_DEVICE': T + '/device.json', 'R36_PANEL_WAIT': '0', 'PATH': T + '/bin:' + os.environ['PATH']}, capture_output=True, text=True)
get = lambda T, f: open(T + '/boot/extlinux/%s.conf' % f).read()
for how, kw in (('read from the console', {'read': B}), ('no button pressed, the next one tried', {})):
    T, c = card(**kw); r = run(T); want = c.replace(A, B)
    for f in ('extlinux', 'good', 'factory'): ok(get(T, f) == want, '%s: %s.conf has the other screen on both system drives, nothing else changed' % (how, f))
    ok(r.returncode == 0 and os.path.exists(T + '/off') and not [f for f in os.listdir(T + '/boot/extlinux') if f.endswith('.new')], how + ': then off, and no half file is left ' + r.stderr[-200:])
T, c = card(read=A); run(T); ok(all(get(T, f) == c for f in ('extlinux', 'good', 'factory')) and not os.path.exists(T + '/off'), 'the screen is right already: nothing written, no power off')
T, c = card(read=B, files=('extlinux', 'good')); r = run(T); ok(r.returncode == 0 and B in get(T, 'good') and A not in get(T, 'extlinux'), 'an older card with no factory.conf: the others are put right')
T, c = card(read=B, extra='LABEL trial\n  LINUX /trial-best/Image\n  FDT /trial-best/%s\n' % A); run(T); ok('FDT /trial-best/' + A in get(T, 'extlinux') and '/dtb/' + A not in get(T, 'extlinux'), 'only the plain labels are touched')
print('screen files: ' + ('FAILED' if bad else 'passed')); sys.exit(bool(bad))
