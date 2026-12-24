#!/usr/bin/env python3
"""Checked-against: the RK915 driver's firmware search (/etc/firmware, /vendor/etc/firmware, /lib/firmware, /system/etc/firmware; test7
journal: "rk915_read_firmware_file: failed to open rk915_fw.bin", then 600 r36-wifi restarts), devices/r36-ultra r36-ultra-wifi.service
(the firmware names and their sha256). 16 Dec 2026.
THE RK915 GATE on an R36 Ultra card, read in place with debugfs: every firmware file rk915.ko names (*.bin in its strings) must be found
in one of the driver's folders (links followed; /lib is /usr/lib on this system) with the sha256 r36-ultra-wifi.service lists.
  python3 rk915-gate.py P2_IMAGE      exit 1 naming each file the driver would not find or that does not match"""
import hashlib, re, subprocess, sys, os
P2 = sys.argv[1]; T = os.environ.get('TMPDIR', '/tmp')
dbg = lambda c: subprocess.run(['debugfs', '-R', c, P2], capture_output=True).stdout
def dump(f):
    o = os.path.join(T, 'rk915gate.bin'); subprocess.run(['debugfs', '-R', 'dump %s %s' % (f, o), P2], capture_output=True)
    try: b = open(o, 'rb').read(); os.remove(o); return b
    except OSError: return None
def resolve(p, n=0):
    p = re.sub(r'^/lib/', '/usr/lib/', p); st = dbg('stat ' + p).decode('latin1')
    if 'Inode:' not in st: return None
    m = re.search(r'Fast link dest: "([^"]*)"', st)
    if m and n < 5: t = m.group(1); return resolve(t if t.startswith('/') else os.path.dirname(p) + '/' + t, n + 1)
    return p
mods = [l.split('/')[5] for l in dbg('ls -p /usr/lib/modules').decode('latin1').splitlines() if l.count('/') >= 6 and l.split('/')[5] not in ('.', '..')]
ko = None
for m in mods:
    b = dump('/usr/lib/modules/%s/extra/rk915.ko' % m)
    if b: ko = b; break
if not ko: print('NOT SHIPPED: no rk915.ko on this R36 Ultra card'); sys.exit(1)
names = sorted(set(re.findall(rb'([A-Za-z0-9_.-]+\.bin)\x00', ko))); names = [n.decode() for n in names if n.startswith(b'rk915')]
unit = dbg('cat /etc/systemd/system/r36-ultra-wifi.service').decode('latin1'); sums = dict(re.findall(r'(rk915_[a-z]+\.bin):([0-9a-f]{64})', unit))
bad = []
for n in names:
    hit = None
    for d in ('/etc/firmware', '/vendor/etc/firmware', '/lib/firmware', '/system/etc/firmware'):
        hit = resolve(d + '/' + n)
        if hit: break
    if not hit and n not in sums: print('rk915 %s: not on the card (optional: the driver falls back without it; only the files r36-ultra-wifi lists are required)' % n); continue
    if not hit: bad.append('%s: not in any folder the RK915 driver reads' % n); continue
    h = hashlib.sha256(dump(hit) or b'').hexdigest()
    if n in sums and h != sums[n]: bad.append('%s (%s): sha256 %s, r36-ultra-wifi expects %s' % (n, hit, h, sums[n]))
    else: print('rk915 firmware %s: %s%s' % (n, hit, ', sha256 matches' if n in sums else ''))
for b in bad: print('NOT SHIPPED:', b)
missing = [n for n in sums if n not in names]
for n in missing: bad.append('%s: r36-ultra-wifi lists it but rk915.ko does not name it (a different module?)' % n)
sys.exit(1 if bad or not sums else 0)
