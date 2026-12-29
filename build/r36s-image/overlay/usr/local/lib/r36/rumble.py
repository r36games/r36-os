#!/usr/bin/python3
# Which pin drives THIS console's vibration motor, measured on the console itself (17 Dec 2026), in the spirit of panel_match.py.
# Checked-against: ROCKNIX rocknix-singleadc-joypad 7f3272ff (FF_RUMBLE on rumble-gpio or pwm "enable"), every RK3326 tree in
# that family read 17 Dec (rumble-gpio <gpio0 15> on 12 boards: r36ultra, r36ultra-v2, r36ultrax, xifan dc/r36max2/rf45;
# <gpio3 6> on 5: aislpc r36tmax, xifan rf35h/rf40h/xf35h/xf40h; pwm0 on 24, the R36S family), the kernel GPIO v2 character
# device (linux/gpio.h), and the RK817 fuel gauge (power_supply battery current_now, uA, negative while it discharges).
# A motor draws 50-150 mA. Each candidate is pulsed in turn and the battery current read before and during: the one with a
# clear step is the motor; no step on any candidate is "no motor"; a noisy reading (a charger in) is "unsure" and is tried
# again next start.
# (20 Dec 2026) WITH NO LIVE BATTERY CURRENT THERE IS NOTHING TO MEASURE: our kernel's rk817 driver has no current_now, and its current_avg is
# read from the chip once in 8 s, so it must never stand in for it (a motor would read as none). Nothing is pulsed then, the answer is
# "cannot tell" (motor null, why), kept until the next build, and the runtime goes by device.json. Candidates: the pad's own motor (through its FF_RUMBLE, whatever pin or PWM the driver holds), then only
# the known motor pins from the trees above, and only when no driver or pin function claims them. Never any other GPIO.
#   rumble.py detect [--force]    measure once per (build, board, tree); writes STATE; prints it
#   rumble.py serve CHIP LINE     drive a motor found on a plain pin: reads ms per line on stdin like ultra_rumble.mjs' helper
import fcntl, glob, json, os, struct, sys, time
SYS = os.environ.get('R36_SYSROOT', '')                      # tests: a fake /sys, /dev and /proc laid out under one folder
STATE = os.environ.get('R36_RUMBLE_STATE', '/var/lib/r36/rumble.json')
PIN_CANDIDATES = [('ff040000', 0, 15, 'gpio0 B7 (r36ultra, r36ultra-v2, r36ultrax, xifan)'), ('ff270000', 3, 6, 'gpio3 A6 (r36tmax, xifan rf/xf)')]
PULSE_MS, TRIALS, MIN_MA, MAX_MA, NOISE_MA = 150, 3, 30, 400, 25
def rd(p, d=''):
    try: return open(SYS + p).read()
    except OSError: return d

# ---- the battery current (mA drawn: positive is more load)
def current_ma():
    for p in sorted(glob.glob(SYS + '/sys/class/power_supply/*/type')):
        sc = os.path.dirname(p) + '/scope'
        if open(p).read().strip() == 'Battery' and not (os.path.exists(sc) and open(sc).read().strip() == 'Device'):
            try: return -int(open(os.path.dirname(p) + '/current_now').read()) / 1000
            except (OSError, ValueError): return None
    return None
def window(ms, sleep):
    xs, t = [], 0
    while t < ms:
        v = current_ma()
        if v is not None: xs.append(v)
        sleep(0.02); t += 20
    return xs
def mean(xs): return sum(xs) / len(xs) if xs else 0
def spread(xs): m = mean(xs); return (sum((x - m) ** 2 for x in xs) / len(xs)) ** .5 if xs else 0
def measure(on, off, sleep=time.sleep, ms=PULSE_MS):
    """step in mA over TRIALS pulses: (median step, every step, the quiet reading's noise)"""
    steps, noise = [], 0
    for _ in range(TRIALS):
        base = window(ms, sleep); on(ms); sleep(0.04); load = window(ms - 40, sleep); off(); sleep(0.25)
        if not base or not load: return None, [], 0
        steps.append(mean(load) - mean(base)); noise = max(noise, spread(base))
    s = sorted(steps)[len(steps) // 2]; return s, steps, noise

# ---- the pad's motor: one FF_RUMBLE effect on the evdev node (as ultra_rumble.mjs' helper does)
def ff_pad():
    for d in sorted(glob.glob(SYS + '/sys/class/input/event*')):
        try: ff = int(''.join(w.zfill(16) for w in open(d + '/device/capabilities/ff').read().split()) or '0', 16)
        except (OSError, ValueError): continue
        if ff >> 0x50 & 1: return '/dev/input/' + os.path.basename(d)
    return None
class Pad:
    def __init__(s, dev): s.fd = os.open(SYS + dev, os.O_RDWR); s.eid = -1
    def on(s, ms):
        b = bytearray(struct.pack('HhHHHHH2x', 0x50, s.eid, 0, 0, 0, ms + 100, 0) + struct.pack('HH', 65535, 65535) + bytes(28))
        fcntl.ioctl(s.fd, 0x40304580, b); s.eid = struct.unpack('h', b[2:4])[0]; os.write(s.fd, struct.pack('qqHHi', 0, 0, 0x15, s.eid, 1))
    def off(s): os.write(s.fd, struct.pack('qqHHi', 0, 0, 0x15, s.eid, 0))
    def close(s): os.close(s.fd)

# ---- a plain pin, through the GPIO v2 character device (linux/gpio.h); released low after
GET_LINEINFO, GET_LINE, SET_VALUES = 0xC100B405, 0xC250B407, 0xC010B40F       # _IOWR(0xB4, 5, 256), (7, 592), (15, 16)
def chip_of(addr):
    for c in sorted(glob.glob(SYS + '/sys/bus/gpio/devices/gpiochip*')):
        if addr in os.path.realpath(c): return os.path.basename(c)
    return None
def line_free(chip, bank, line):
    """no GPIO consumer on it, and no pin function (pinmux-pins says MUX UNCLAIMED, when debugfs is there)"""
    try:
        fd = os.open(SYS + '/dev/' + chip, os.O_RDWR); b = bytearray(256); struct.pack_into('I', b, 64, line); fcntl.ioctl(fd, GET_LINEINFO, b); os.close(fd)
        if struct.unpack_from('Q', b, 72)[0] & 1: return False                       # GPIO_V2_LINE_FLAG_USED
    except OSError: return False
    for f in glob.glob(SYS + '/sys/kernel/debug/pinctrl/*/pinmux-pins'):
        for l in open(f):
            if '(gpio%d-%d)' % (bank, line) in l: return 'MUX UNCLAIMED' in l
    return True
class Pin:
    def __init__(s, chip, line):
        s.cfd = os.open(SYS + '/dev/' + chip, os.O_RDWR); r = bytearray(592); struct.pack_into('I', r, 0, line); r[256:256 + 10] = b'r36-rumble'
        struct.pack_into('Q', r, 288, 1 << 3); struct.pack_into('I', r, 560, 1)            # config.flags OUTPUT, num_lines 1
        fcntl.ioctl(s.cfd, GET_LINE, r); s.fd = struct.unpack_from('i', r, 588)[0]; s.set(0)
    def set(s, v): fcntl.ioctl(s.fd, SET_VALUES, bytearray(struct.pack('QQ', 1 if v else 0, 1)))
    def on(s, ms): s.set(1)
    def off(s): s.set(0)
    def close(s):
        try: s.set(0); os.close(s.fd); os.close(s.cfd)
        except OSError: pass

def key():
    ver = rd('/etc/r36/version').strip(); dtb = rd('/proc/device-tree/compatible').replace('\0', ',').strip(',')
    serial = rd('/proc/device-tree/serial-number').strip('\0\n') or next((l.split(':')[1].strip() for l in rd('/proc/cpuinfo').splitlines() if l.startswith('Serial')), '')
    # (24 Dec 2026: this key is in the device report and the log, which hold no serials: a sum of the number, never the number)
    return '|'.join([ver, dtb, __import__('hashlib').sha256(b'r36-key|' + serial.encode()).hexdigest()[:12] if serial else ''])
def verdict(step, steps, noise):
    if step is None: return None
    if noise > NOISE_MA: return 'unsure'
    if all(MIN_MA <= x <= MAX_MA for x in steps): return 'motor'
    if all(x < MIN_MA / 2 for x in steps): return 'none'
    return 'unsure'
def detect(sleep=time.sleep, opener=None):
    """try each candidate; the result dict that STATE holds"""
    tried, unsure = [], False
    opener = opener or {'pad': Pad, 'pin': Pin}
    dev = ff_pad(); cands = ([('pad', dev, 'the pad (FF_RUMBLE)')] if dev else [])
    for addr, bank, line, why in PIN_CANDIDATES:
        chip = chip_of(addr)
        if chip and line_free(chip, bank, line): cands.append(('pin', (chip, line), why))
    for kind, where, why in cands:
        try: h = opener[kind](where) if kind == 'pad' else opener[kind](*where)
        except OSError as e: tried.append({'try': why, 'error': str(e)}); continue
        try: step, steps, noise = measure(h.on, h.off, sleep)
        finally: h.close()
        v = verdict(step, steps, noise); tried.append({'try': why, 'step_ma': None if step is None else round(step), 'steps_ma': [round(x) for x in steps], 'noise_ma': round(noise), 'verdict': v})
        if v == 'motor': return {'motor': True, 'via': {'kind': kind, 'dev': where} if kind == 'pad' else {'kind': 'pin', 'chip': where[0], 'line': where[1]}, 'step_ma': round(step), 'tried': tried}
        unsure |= v in ('unsure', None)
    return {'motor': None if unsure or not cands and current_ma() is None else False, 'via': None, 'tried': tried}
def main(a):
    if a[:1] == ['serve']:
        p = Pin(a[1], int(a[2])); end = 0
        import select
        while True:
            r, _, _ = select.select([sys.stdin], [], [], 0.01)
            if r:
                l = sys.stdin.readline()
                if not l: break
                ms = int(l.strip() or 0); end = time.monotonic() + ms / 1000 if ms > 0 else 0; p.set(1 if ms > 0 else 0)
            if end and time.monotonic() >= end: p.set(0); end = 0
        p.close(); return 0
    k = key(); live = current_ma() is not None
    try: old = json.load(open(STATE))
    except (OSError, ValueError): old = {}
    if '--force' not in a and old.get('key') == k and (old.get('motor') is not None or old.get('why') and not live): print(json.dumps(old)); return 0
    r = detect() if live else {'motor': None, 'via': None, 'tried': [], 'why': 'no live battery current on this kernel'}; r.update({'key': k, 'at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'format': 1})
    os.makedirs(os.path.dirname(STATE), exist_ok=True); tmp = STATE + '.new'; json.dump(r, open(tmp, 'w')); os.replace(tmp, STATE); print(json.dumps(r)); return 0
if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
