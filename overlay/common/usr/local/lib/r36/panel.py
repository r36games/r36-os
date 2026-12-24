#!/usr/bin/python3
# Screen check for consoles sold with different panels under one name (R36S clones).
# Until a button has been pressed once, each start waits 90 s for a press. No press: the next
# device tree in the board's list goes into extlinux.conf and the console powers off; the next
# press of power starts it with that panel. One button press locks the panel for good.
import json, os, select, struct, subprocess, sys, time
BOOT = '/boot/firmware'; OK = BOOT + '/r36-panel-ok'; TRY = BOOT + '/r36-panel-try'; EXT = BOOT + '/extlinux/extlinux.conf'
if os.path.exists(OK): sys.exit(0)
dev = json.load(open('/etc/r36/device.json')); panels = dev.get('panels', [])
if len(panels) < 2: open(OK, 'w').write('single\n'); sys.exit(0)
cur = [l.split('/')[-1].strip() for l in open(EXT) if l.strip().startswith('FDT')][0]
fds = []
for n in sorted(os.listdir('/dev/input')):
    if n.startswith('event'):
        try: fds.append(os.open('/dev/input/' + n, os.O_RDONLY | os.O_NONBLOCK))
        except OSError: pass
end = time.time() + 90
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
txt = open(EXT).read().replace('/dtb/' + cur, '/dtb/' + nxt)
open(EXT + '.new', 'w').write(txt); os.replace(EXT + '.new', EXT); open(TRY, 'w').write(str(tries + 1)); os.sync()
subprocess.run(['systemctl', 'poweroff'])
