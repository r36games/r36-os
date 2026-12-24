#!/usr/bin/python3
# Screen check for consoles sold with different panels under one name (R36S clones).
# Until a button has been pressed once, each start waits 90 s for a press. No press: the next
# device tree in the board's list goes into extlinux.conf and the console powers off; the next
# press of power starts it with that panel. One button press locks the panel for good.
import json, os, select, struct, subprocess, sys, time
BOOT = os.environ.get('R36_BOOT') or '/boot/firmware'; OK = BOOT + '/r36-panel-ok'; TRY = BOOT + '/r36-panel-try'; EXT = BOOT + '/extlinux/extlinux.conf'
def use(old, new):
    """the screen's board file in every file the bootloader may start from: extlinux.conf, and good.conf and factory.conf, which it turns to after a start that failed (24 Dec 2026: they kept the first screen, so a V2
    Ultra had one start with a black screen after a frozen one). The spare ones first: a cut in between leaves extlinux.conf as it was, and this runs again at the next start"""
    for f in (BOOT + '/extlinux/factory.conf', BOOT + '/extlinux/good.conf', EXT):
        try: txt = open(f).read()
        except OSError:
            if f == EXT: raise
            continue
        out = '\n'.join(l.replace('/dtb/' + old, '/dtb/' + new) if l.strip().startswith('FDT') and l.strip().endswith('/dtb/' + old) else l for l in txt.split('\n'))
        if out == txt: continue
        with open(f + '.new', 'w') as o: o.write(out); o.flush(); os.fsync(o.fileno())
        os.replace(f + '.new', f)
    os.sync()
if os.path.exists(OK): sys.exit(0)
dev = json.load(open(os.environ.get('R36_DEVICE') or '/etc/r36/device.json')); panels = dev.get('panels', [])
if len(panels) < 2: open(OK, 'w').write('single\n'); sys.exit(0)
cur = [l.split('/')[-1].strip() for l in open(EXT) if l.strip().startswith('FDT')][0]
# first: read which screen this is from the console's own system (panel_match.py); a sure answer needs no button press
TRIED = BOOT + '/r36-panel-read'
if not os.path.exists(TRIED):
    open(TRIED, 'w').write('read\n'); os.sync()
    try:
        sys.path.insert(0, os.path.dirname(os.path.realpath(__file__))); import panel_match
        m = panel_match.match(panels, BOOT + '/dtb')
    except Exception as e: m = None; print('panel read failed:', e)
    if m:
        print('screen read from the console: %s, %d of %d commands' % m)
        open(OK, 'w').write(m[0] + ' read\n')
        if m[0] != cur:
            use(cur, m[0])
            subprocess.run(['systemctl', 'poweroff'])   # (the right screen from the next power on; one press of power)
        sys.exit(0)
fds = []
for n in sorted(os.listdir('/dev/input')):
    if n.startswith('event'):
        try: fds.append(os.open('/dev/input/' + n, os.O_RDONLY | os.O_NONBLOCK))
        except OSError: pass
end = time.time() + float(os.environ.get('R36_PANEL_WAIT') or 90)
while time.time() < end:
    r, _, _ = select.select(fds, [], [], 1)
    for fd in r:
        try: data = os.read(fd, 24 * 64)
        except OSError: continue
        for i in range(0, len(data) - 23, 24):
            _, _, typ, code, val = struct.unpack('llHHi', data[i:i + 24])
            if typ == 1 and val == 1 and code != 116:  # any button except power
                open(OK, 'w').write(cur + '\n'); os.sync(); sys.exit(0)
tries = int(open(TRY).read() or 0) if os.path.exists(TRY) else 0
if tries >= 2 * len(panels): sys.exit(0)  # every panel tried twice: keep the last one
nxt = panels[(panels.index(cur) + 1) % len(panels)] if cur in panels else panels[0]
use(cur, nxt); open(TRY, 'w').write(str(tries + 1)); os.sync()
subprocess.run(['systemctl', 'poweroff'])
