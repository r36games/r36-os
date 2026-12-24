#!/usr/bin/python3
"""Checked-against: devices/r36-ultra/overlay/usr/local/bin/ultra-charge (the Ultra's charging screen: frames, percent, keys, the
screen off after 20 s, power held 1 s starts, charger out powers off; 0.3.6.1), the ArkOS U-Boot charge mode on the same clone
(charge-animation: uboot-low-power-voltage 3255 mV "Low power, unable to boot, charging...", uboot-exit-charge-voltage 3290 mV,
auto-off-screen-interval 30 s; rk817 battery power_off_thresd 3300 mV), a clone type 2 R36S with amplifier (fb0 640x480 32 bits, virtual 640x960; inputs
"rk805 pwrkey", "adc-keys", "retrogame_joypad"; /sys/class/backlight/backlight), pmic.py. 17 Dec 2026.
THE R36S CHARGING SCREEN (0.3.6.2), run by r36-charge.service only when charge-start.sh says so (decide() is the same rule):
  charge   the charger switched the console on: the battery filling, its percent, "Charging", "Hold the power button to play"
  low      the charger is in but the battery is under the safe start voltage, however the console was switched on: the same screen
           with "Not enough charge to play yet"; holding power does not start it until the battery is over the safe voltage
  empty    no charger and the battery under the critical voltage: "Battery empty", "Plug in the charger", then off
  start    anything else, and any doubt: this program ends and the start goes on
While held: the picture for 20 s, then the screen off; any button shows it again; power held 1 s starts the console (from low, only
once the battery is over the safe voltage); the charger pulled out powers it off. The processor runs at its lowest step, the input
floor and limit and the charger are kept on (pmic.py), and every 5 minutes the battery goes into the start report on BOOT
(devreport.py charging), so a night on the charger can be read in the morning.
Tests: R36_CHARGE_ROOT=<folder> (made-up /sys, /etc, pmic.json): prints the decision and draws nothing - test-charge-start.sh.
  r36s-charge picture KIND PCT OUT.bgra   (KIND charge, low or empty): the picture as the console shows it, for the look check
"""
import glob, gzip, os, re, select, struct, subprocess, sys, time
sys.path.insert(0, os.environ.get('R36_LIB', os.path.dirname(os.path.realpath(__file__))))   # (beside pmic.py and devreport.py; R36_LIB: the tests' copy)
import pmic
R = pmic.R; W, H, PCT_Y = 640, 480, 276   # (PCT_Y: build/r36s-image/make-charge-640.py)
DIRS = ('/opt/r36/splash', os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', '..', '..', 'opt', 'r36', 'splash'))
SHOW_S, HOLD_S, NOTE_S, LIMITS_S, HYST_MV = 20, 1.0, 300, 10, 40


def decide(c=None):
    """(what, why): the whole rule, the same as charge-start.sh"""
    c = c or pmic.power_cfg(); mv, pct, _ = pmic.battery(); src = pmic.read(pmic.ON_SRC); vs = '%s mV' % mv
    if not pmic.plugged():
        if mv is not None and mv < c['critical_mv']: return 'empty', 'no charger, battery %s under %d mV' % (vs, c['critical_mv'])
        return 'start', 'no charger'
    if mv is not None and mv < c['safe_start_mv']: return 'low', 'charger in, battery %s under the safe start %d mV' % (vs, c['safe_start_mv'])
    if src is not None and src & 0x40 and not src & 0x80: return 'charge', 'switched on by the charger (0xF5 0x%02x)' % src
    return 'start', 'charger in, ' + ('register unreadable' if src is None else 'switched on by the power key (0xF5 0x%02x)' % src)


def may_start(c, mv):
    """power held 1 s: start only over the safe voltage (an unreadable battery never holds the console)"""
    return mv is None or mv >= c['safe_start_mv']


def level(pct): return 0 if not pct else max(1, min(5, (pct + 10) // 20))


def find(name):
    for d in DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p): return p
    return None


def frame(kind, pct):
    name = 'empty-640x480.bgra.gz' if kind == 'empty' else 'charge-low-640x480-%d.bgra.gz' % min(2, level(pct)) if kind == 'low' else 'charge-640x480-%d.bgra.gz' % level(pct)
    p = find(name)
    if not p: return None
    f = gzip.open(p).read()
    return f if len(f) == W * H * 4 else None


def sheet():
    """charge-digits-640x480.r36d: 0..9 and % as alpha cells"""
    p = find('charge-digits-640x480.r36d')
    if not p: return None
    b = open(p, 'rb').read()
    if b[:4] != b'R36D': return None
    v = struct.unpack_from('<13H', b, 4); return v[0], v[1], v[2:], b[30:]


def with_percent(f, pct, dg):
    if not dg or pct is None: return f
    cw, ch, adv, cells = dg; out = bytearray(f); idx = ['0123456789%'.index(c) for c in str(pct) + '%']
    x = W // 2 - sum(adv[i] for i in idx) // 2; y0 = PCT_Y - ch // 2; ink = (255, 247, 251)   # (B, G, R of #fbf7ff)
    for i in idx:
        cell = cells[i * cw * ch:(i + 1) * cw * ch]
        for yy in range(ch):
            row = cell[yy * cw:(yy + 1) * cw]
            if not any(row): continue
            o = ((y0 + yy) * W + x - 2) * 4
            for xx, a in enumerate(row):
                if a:
                    p = o + xx * 4
                    for k in range(3): out[p + k] = (out[p + k] * (255 - a) + ink[k] * a) // 255
        x += adv[i]
    return bytes(out)


def show(pic):
    """both pages of the framebuffer (640x960 virtual: the start film may have left either one on screen)"""
    vs = pmic.rd('/sys/class/graphics/fb0/virtual_size').split(','); pages = 2 if len(vs) == 2 and vs[1].isdigit() and int(vs[1]) >= 2 * H else 1
    with open('/dev/fb0', 'wb') as fb:
        for _ in range(pages): fb.write(pic)


def note(kind, why):
    try:
        import devreport; devreport.charging(kind, why)
    except Exception as e: print('charge: report not written:', type(e).__name__, e, flush=True)


def poweroff():
    subprocess.call(['systemctl', 'poweroff']); time.sleep(60)


def main():
    if len(sys.argv) == 5 and sys.argv[1] == 'picture':
        f = frame(sys.argv[2], int(sys.argv[3])); open(sys.argv[4], 'wb').write(with_percent(f, int(sys.argv[3]), sheet()) if sys.argv[2] != 'empty' else f); return
    c = pmic.power_cfg(); kind, why = decide(c)
    print('charge: %s: %s' % (kind, why), flush=True)
    if R or kind == 'start': return
    m = re.match(r'\w:(\d+)x(\d+)', pmic.rd('/sys/class/graphics/fb0/modes'))
    if not m or (int(m.group(1)), int(m.group(2))) != (W, H) or pmic.rd('/sys/class/graphics/fb0/bits_per_pixel') != '32': return
    if frame(kind, 0) is None: return   # (no pictures: never hold a console on a black screen)
    bl = (glob.glob('/sys/class/backlight/*/brightness') or [None])[0]; was = pmic.rd(bl) if bl else ''
    def light(v):
        if bl:
            try: open(bl, 'w').write(str(v))
            except OSError: pass
    for t in glob.glob('/dev/tty[0-9]'):
        try: open(t, 'w').write('\033[?25l\033[2J')
        except OSError: pass
    if kind == 'empty':
        light(60); show(frame('empty', 0)); note('empty', why); time.sleep(4); light(0); poweroff(); return
    keys, power = [], []
    for n in glob.glob('/sys/class/input/event*/device/name'):
        name = pmic.rd(n)
        if any(w in name for w in ('pwrkey', 'adc-keys', 'joypad', 'gpio-keys')):
            try: fd = os.open('/dev/input/' + n.split('/')[4], os.O_RDONLY | os.O_NONBLOCK)
            except OSError: continue
            keys.append(fd); (power.append(fd) if 'pwrkey' in name else None)
    if not power: return   # (no power button to leave by: never hold the start)
    gov = '/sys/devices/system/cpu/cpufreq/policy0/scaling_governor'; gov0 = pmic.rd(gov)
    try: open(gov, 'w').write('powersave')
    except OSError: pass
    try: open('/run/r36-charge-hold', 'w').write(kind + '\n')
    except OSError: pass
    dg = sheet(); shown = None; lit = time.time(); down = 0; nxt_note = 0; nxt_lim = 0
    try:
        while True:
            now = time.time(); mv, pct, _ = pmic.battery()
            if not pmic.plugged():
                time.sleep(1.5)
                if not pmic.plugged(): light(0); note('unplugged', 'charger pulled out while charging: off'); poweroff(); return
            if kind == 'low' and mv is not None and mv >= c['safe_start_mv'] + HYST_MV: kind = 'charge'; shown = None
            if now >= nxt_lim: nxt_lim = now + LIMITS_S; pmic.hold_limits(c); pmic.charge_on(c)
            if now >= nxt_note: nxt_note = now + NOTE_S; note(kind, why)
            on = now - lit < SHOW_S
            if on:
                key = (kind, pct)
                if key != shown:   # (drawn again only when the percent or the kind changes)
                    try: show(with_percent(frame(kind, pct or 0), pct, dg)); shown = key
                    except (OSError, TypeError): return
            else: shown = None
            light(60 if on else 0)
            r, _, _ = select.select(keys, [], [], 1.0)
            for fd in r:
                try: data = os.read(fd, 24 * 32)
                except OSError: continue
                for i in range(0, len(data) - 23, 24):
                    _, _, t, code, v = struct.unpack('qqHHi', data[i:i + 24])
                    if t != 1: continue
                    if v == 1: lit = time.time()
                    if fd in power and code == 116: down = time.time() if v == 1 else (down if v == 2 else 0)
            if down and time.time() - down >= HOLD_S:
                if may_start(c, pmic.battery()[0]): note('start', 'power held: starting'); return   # held: start as usual
                if kind != 'low': kind = 'low'; shown = None
                down = 0; lit = time.time()   # (still too low: the picture says so, and it goes on charging)
    finally:
        light(was or 128)
        try: open(gov, 'w').write(gov0 or 'schedutil')
        except OSError: pass
        try: os.remove('/run/r36-charge-hold')
        except OSError: pass


try: main()
except Exception as e: print('charge: ended on', type(e).__name__, e, flush=True)
