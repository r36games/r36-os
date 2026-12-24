#!/usr/bin/env python3
"""Checked-against: build/r36s-image/overlay/usr/local/lib/r36/rumble.py (detect, verdict, main's once-per-key state) and
ultra-run's ultra_rumble.mjs (reads the state it writes). 17 Dec 2026.
THE RUMBLE DETECTION TEST: a fake PMIC (a power_supply battery whose current_now the fake motor pulls down while it runs),
a fake FF pad and fake GPIO chips, every outcome: the pad's motor, a motor on a plain known pin, no motor, a noisy reading,
and a new build or console measuring again.
  python3 devices/test-rumble.py      exit 1 on any failure"""
import importlib.util, json, os, random, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, '..', 'build/r36s-image/overlay/usr/local/lib/r36/rumble.py')
root = tempfile.mkdtemp(prefix='rumble-'); os.environ['R36_SYSROOT'] = root; os.environ['R36_RUMBLE_STATE'] = os.path.join(root, 'var/rumble.json')
spec = importlib.util.spec_from_file_location('rumble', SRC); R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)
fails = 0
def ok(c, msg):
    global fails; print(('PASS ' if c else 'FAIL ') + msg); fails += 0 if c else 1
def w(p, v): os.makedirs(os.path.dirname(root + p), exist_ok=True); open(root + p, 'w').write(v)
BASE = -350000                                                        # the console's own draw: 350 mA out of the battery
w('/sys/class/power_supply/battery/type', 'Battery\n'); w('/sys/class/power_supply/rk817-charger/type', 'USB\n')
def amps(ua): w('/sys/class/power_supply/battery/current_now', '%d\n' % ua)
w('/sys/class/input/event2/device/capabilities/ff', '107030000 0\n'); w('/sys/class/input/event0/device/capabilities/ff', '0\n')
for addr, chip in (('ff040000', 'gpiochip0'), ('ff270000', 'gpiochip3')):
    d = root + '/sys/devices/platform/pinctrl/%s.gpio/%s' % (addr, chip); os.makedirs(d, exist_ok=True)
    os.makedirs(root + '/sys/bus/gpio/devices', exist_ok=True); os.symlink(d, root + '/sys/bus/gpio/devices/' + chip)
def rig(draw):
    """draw: {'pad': mA, ('gpiochip3', 6): mA}; returns the openers and what was pulsed"""
    log = []
    class H:
        def __init__(s, *where): s.k = where[0] if where[0] == '/dev/input/event2' else tuple(where)
        def on(s, ms): log.append((s.k, ms)); amps(BASE - 1000 * draw.get('pad' if s.k == '/dev/input/event2' else s.k, 0))
        def off(s): amps(BASE)
        def close(s): amps(BASE)
    return {'pad': H, 'pin': H}, log
nosleep = lambda t: None
free = {('gpiochip3', 6): True, ('gpiochip0', 15): False}                       # 15 is the pad driver's (claimed)
R.line_free = lambda chip, bank, line: free.get((chip, line), False)

amps(BASE); op, log = rig({'pad': 90}); r = R.detect(nosleep, op)
ok(r['motor'] is True and r['via'] == {'kind': 'pad', 'dev': '/dev/input/event2'} and 80 <= r['step_ma'] <= 100, 'the pad motor: a 90 mA step found, through the pad')
ok(all(k != ('gpiochip0', 15) for k, _ in log), 'a pin the pad driver holds is never driven directly')
ok(len(log) == R.TRIALS and all(ms == R.PULSE_MS for _, ms in log), 'three 150 ms pulses')

op, log = rig({('gpiochip3', 6): 120}); r = R.detect(nosleep, op)
ok(r['motor'] is True and r['via'] == {'kind': 'pin', 'chip': 'gpiochip3', 'line': 6}, 'no step on the pad, a 120 mA step on gpio3 A6: the motor is on that pin')

op, log = rig({}); r = R.detect(nosleep, op)
ok(r['motor'] is False and r['via'] is None and len(r['tried']) == 2, 'no step on any candidate: no motor')

free[('gpiochip3', 6)] = False; op, log = rig({}); r = R.detect(nosleep, op)
ok(r['motor'] is False and len(r['tried']) == 1 and all(k == '/dev/input/event2' for k, _ in log), 'a claimed candidate pin is skipped'); free[('gpiochip3', 6)] = True

real = R.current_ma; R.current_ma = lambda: 350 + random.uniform(-80, 80)
op, log = rig({'pad': 90}); r = R.detect(nosleep, op); R.current_ma = real
ok(r['motor'] is None, 'a noisy battery reading (a charger in): unsure, not "no motor"')
ok(R.verdict(60, [60, 55, 10], 5) == 'unsure' and R.verdict(5, [5, 3, 4], 5) == 'none' and R.verdict(600, [600] * 3, 5) == 'unsure', 'only a steady 30-400 mA step is a motor')

# main: once per (build, board, tree); a new OS version or another console measures again; unsure is tried again
calls = []; R.detect = lambda *a, **k: (calls.append(1), {'motor': False, 'via': None, 'tried': []})[1]
w('/etc/r36/version', '0.3.7\n'); w('/proc/device-tree/compatible', 'gameconsole,r36u\0rockchip,rk3326\0'); w('/proc/device-tree/serial-number', 'aaa\0')
R.main([]); R.main([]); ok(len(calls) == 1, 'measured once, then read from the state'); st = json.load(open(os.environ['R36_RUMBLE_STATE']))
ok(st['motor'] is False and st['key'].startswith('0.3.7|gameconsole,r36u'), 'the state holds the result and its key')
w('/etc/r36/version', '0.3.8\n'); R.main([]); ok(len(calls) == 2, 'an OS update measures again')
w('/proc/device-tree/serial-number', 'bbb\0'); R.main([]); ok(len(calls) == 3, 'another console (the card moved) measures again')
R.detect = lambda *a, **k: (calls.append(1), {'motor': None, 'via': None, 'tried': []})[1]; R.main(['--force']); R.main([]); ok(len(calls) == 5, 'unsure is measured again at the next start')

# no live battery current (our kernel: current_avg only, 8 s old): nothing is pulsed, "cannot tell" is kept for this build, looked at again after an update or once there is a live reading
os.remove(root + '/sys/class/power_supply/battery/current_now'); w('/sys/class/power_supply/battery/current_avg', '-350000\n'); w('/etc/r36/version', '0.3.9\n'); n = len(calls); R.main([]); st = json.load(open(os.environ['R36_RUMBLE_STATE']))
ok(len(calls) == n and st['motor'] is None and st['via'] is None and 'why' in st and st['key'].startswith('0.3.9|'), 'no live battery current: nothing pulsed, "cannot tell" with the reason')
was = os.stat(os.environ['R36_RUMBLE_STATE']).st_mtime_ns; R.main([]); ok(len(calls) == n and os.stat(os.environ['R36_RUMBLE_STATE']).st_mtime_ns == was, 'and the answer is kept at the next start')
amps(BASE); R.main([]); ok(len(calls) == n + 1, 'a live reading there after all: measured')
sys.exit(1 if fails else 0)
