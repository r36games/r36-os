#!/usr/bin/python3
"""Checked-against: splash/ultra-splash.c ("ultra-splash still" puts off-<W>x<H>.r36v on fb0: the handheld with the sun gone down),
ultra-run/ultra_system.mjs powerScreen (the menu's own power-off screen ends on exactly that picture), r36-home.service (this runs as its
ExecStopPost, after the menu program has let go of the screen), the Ultra's fb0 (720x720 mode in a 720x1440 buffer, 32 bits, stride 2880)
and /sys/class/backlight. 16 Dec 2026. NOT yet run at a real power-off.
THE LAST MOMENT OF POWER OFF: the off picture, then a 0.5 s fade to dark, then the backlight off, so the screen goes dark cleanly and
nothing else (no console text, no cursor, no black flash then a picture again) is ever seen. Only while the system is stopping: when
the menu just restarts (Restart=always) this does nothing. Any doubt: it ends and changes nothing."""
import glob, mmap, os, re, subprocess, time
def rd(p):
    try: return open(p).read().strip()
    except OSError: return ''
def stopping():
    try: return subprocess.run(['systemctl', 'is-system-running'], capture_output=True, text=True, timeout=3).stdout.strip() == 'stopping'
    except Exception: return False
if os.environ.get('R36_DARK_ALWAYS') != '1' and not stopping(): raise SystemExit(0)
try: subprocess.run(['/usr/local/bin/ultra-splash', 'still'], timeout=5, env=dict(os.environ, ULTRA_SPLASH_DIR=os.environ.get('ULTRA_SPLASH_DIR', '/opt/r36/splash')))
except Exception: pass
try:
    # (0.3.6: the whole buffer fades, every page of it: the Ultra shows 720 rows of a 1440-row buffer, and only the first page faded
    # while the panel could be showing the other one; ultra-splash still now puts the picture on every page)
    m = re.match(r'\w:(\d+)x(\d+)', rd('/sys/class/graphics/fb0/modes')); h = int(m.group(2))
    stride = int(rd('/sys/class/graphics/fb0/stride')); vs = re.match(r'(\d+),(\d+)', rd('/sys/class/graphics/fb0/virtual_size'))
    n = stride * max(h, int(vs.group(2)) if vs else h)
    fd = os.open('/dev/fb0', os.O_RDWR); fb = mmap.mmap(fd, n); pic = fb[:n]
    t0 = time.monotonic()
    while True:   # (every byte scaled through one table a step: the whole screen in a few milliseconds)
        k = min(1.0, (time.monotonic() - t0) / .5); g = (1 - k) ** 2
        fb[:n] = pic.translate(bytes(min(255, int(v * g + .5)) for v in range(256)))
        if k >= 1: break
        time.sleep(.016)
    fb.close(); os.close(fd)
except Exception: pass
for b in glob.glob('/sys/class/backlight/*/'):
    for f, v in (('brightness', '0'), ('bl_power', '4')):
        try: open(b + f, 'w').write(v)
        except OSError: pass
