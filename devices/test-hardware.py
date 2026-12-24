#!/usr/bin/env python3
"""Checked-against: build/r36s-image/overlay/usr/local/lib/r36/hardware.py (board, lights, amp, defaults, setup, the once-per-key
state), setup.sh (reads "KHZ T1 T2 LIGHTS"), r36-keys.py (the first volume from /run/r36-board.json), link.mjs /v1/info. 18 Dec 2026.
THE HARDWARE DETECTION TEST: a fake /proc/device-tree, /sys (PMIC on i2c, joyled with its driver, the amplifier driver, wlan) and
/etc and /boot, laid out as each real tree on the 0.3.7 card has them: the R36 Ultra and its V2, the genuine R36S, the type 2 clones
with and without an amplifier, a board we do not know, another PMIC, a tree whose probes disagree, lights that do not answer.
  python3 devices/test-hardware.py      exit 1 on any failure"""
import importlib.util, io, json, os, shutil, sys, tempfile, contextlib
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, '..', 'build/r36s-image/overlay/usr/local/lib/r36/hardware.py')
BJ = os.path.join(HERE, '..', 'build/r36s-image/overlay/etc/r36/boards.json')
fails = 0
def ok(c, msg):
    global fails; print(('PASS ' if c else 'FAIL ') + msg); fails += 0 if c else 1
def load(root):
    os.environ['R36_SYSROOT'] = root; os.environ['R36_HW_STATE'] = root + '/var/lib/r36/hardware.json'
    spec = importlib.util.spec_from_file_location('hardware', SRC); H = importlib.util.module_from_spec(spec); spec.loader.exec_module(H); return H
def w(root, p, v):
    os.makedirs(os.path.dirname(root + p), exist_ok=True); open(root + p, 'wb' if isinstance(v, bytes) else 'w').write(v)
def console(compat, model, slots=2, sdio_wifi=False, amp=False, led=False, led_bound=None, pmic='rk817', dtb='x.dtb', card='r36s', lights_stuck=False, experience=None):
    """one fake console under a new folder; returns (root, module)"""
    r = tempfile.mkdtemp(prefix='hw-'); DT = '/proc/device-tree'
    w(r, DT + '/compatible', b'\0'.join(c.encode() for c in compat + ['rockchip,rk3326']) + b'\0'); w(r, DT + '/model', model.encode() + b'\0')
    w(r, DT + '/serial-number', b'c0ffee\0'); w(r, '/etc/r36/version', 'R36 Games OS for %s 0.3.7\n' % card)
    w(r, '/sys/bus/i2c/devices/0-0020/name', pmic + '\n')
    for i, a in enumerate(['ff370000', 'ff380000', 'ff390000']):
        n = DT + '/mmc@' + a; w(r, n + '/status', 'okay\0')
        if i < slots: w(r, n + '/cd-gpios', b'\0')
        elif i == 1 and sdio_wifi: w(r, n + '/supports-sdio', b''); w(r, n + '/wifi@1/compatible', b'brcm,bcm4329-fmac\0')
        else: w(r, n + '/non-removable', b'')
    if amp: w(r, DT + '/audio-amplifier/compatible', b'simple-audio-amplifier\0'); os.makedirs(r + '/sys/bus/platform/drivers/simple-amplifier/audio-amplifier')
    if led: w(r, DT + '/leds-joy/compatible', b'r36ultra,led\0')
    if led_bound if led_bound is not None else led:
        # (23 Dec 2026) as the real driver: a brightness written does not read back (/dev/null), and pulse is the file that sets a mode.
        # The plain file that stood here gave back what was written, so the probe passed here and failed on every real Ultra
        os.makedirs(r + '/sys/class/leds/joyled/device/driver'); os.symlink('/dev/null', r + '/sys/class/leds/joyled/brightness')
        if not lights_stuck: w(r, '/sys/class/leds/joyled/pulse', 'untouched')
    w(r, '/boot/firmware/extlinux/extlinux.conf', 'LABEL r36\n  FDT /dtb/%s\n' % dtb); w(r, '/boot/firmware/r36-panel-ok', dtb + '\n')
    shutil.copy(BJ, r + '/etc/r36/boards.json'); w(r, '/etc/r36/device.json', json.dumps({'id': card, 'name': card, 'clock_max_khz': 1008000, 'thermal_c': [90, 95]}))
    w(r, '/opt/ultra-device.json', json.dumps({'id': card, 'experience': experience if experience is not None else {'powerKey': True}}))
    return r, load(r)
# (24 Dec 2026) the R36S keeps the chip's own heat points: a console of that kind ran at 90 to 100 C with 90/95, and one tested card has 70/85, so an update must not put them back up.
# The same two numbers stand where nothing names any: a missing device.json must never be the hotter choice
_h = os.path.dirname(os.path.abspath(__file__)); _d = json.load(open(os.path.join(_h, 'r36s', 'device.json')))['thermal_c']; ok(_d == [70, 85], 'the R36S: heat points 70 and 85 C, got %s' % _d)
_d = json.load(open(os.path.join(_h, 'r36-ultra', 'device.json')))['thermal_c']; ok(_d == [90, 95], 'the R36 Ultra keeps its own: heat points 90 and 95 C, got %s' % _d)
def setup(r, H, model):
    o = io.StringIO()
    with contextlib.redirect_stdout(o): H.main(['setup', model])
    return o.getvalue().split(), json.load(open(r + '/run/r36-board.json')), json.load(open(r + '/etc/r36/device.json')), json.load(open(r + '/opt/ultra-device.json'))

# the R36 Ultra: one TF slot, Wi-Fi on sdio, an amplifier, the lights node bound and answering
r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra', slots=1, sdio_wifi=True, amp=True, led=True, dtb='rk3326-gameconsole-r36ultra.dtb', card='r36-ultra', experience={'fn': 'lights', 'powerKey': True})
out, b, d, u = setup(r, H, 'Game Console R36Ultra'); h = json.load(open(r + '/var/lib/r36/hardware.json'))
ok(h['board']['variant'] == 'r36ultra' and h['board']['known'] and h['board']['tf_slots'] == 1 and h['board']['wifi'] is True and h['board']['pmic'] == 'rk817', 'R36 Ultra: board r36ultra, rk817, 1 TF slot, Wi-Fi')
ok(h['board']['dtb'] == 'rk3326-gameconsole-r36ultra.dtb' and h['board']['panel'] == 'rk3326-gameconsole-r36ultra.dtb', 'the booted tree and the chosen panel are recorded')
ok(h['lights'] == {'present': True, 'dt': True, 'bound': True, 'probe': True} and open(r + '/sys/class/leds/joyled/pulse').read() == 'untouched', 'R36 Ultra: lights bound and their file there, nothing written to it')
ok(h['amp']['present'] and h['amp']['bound'] and b['speaker'] == 'SPK' and b['volume'] == 50, 'R36 Ultra: amplifier found; route SPK (the codec route), first volume 50')
ok(out == ['1008000', '90', '95', '1'] and b['lights'] is True and b['board'] == 'r36ultra', 'setup prints the clock, heat points and LIGHTS 1; /run/r36-board.json says so')
ok(d['detected'] == {'board': 'r36ultra', 'known': True, 'reason': None, 'tf_slots': 1, 'wifi': True, 'lights': True, 'amp': True, 'speaker': 'SPK', 'volume': 50}, 'device.json "detected" holds all three')
ok(u['experience'] == {'fn': 'lights', 'powerKey': True}, 'lights present: the runtime keeps its lights and the FN lights button')

r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra V2', slots=1, sdio_wifi=True, amp=True, led=True, card='r36-ultra'); out, b, d, u = setup(r, H, 'Game Console R36Ultra V2')
ok(d['detected']['board'] == 'r36ultra-v2', 'the V2 board: the same compatible, told apart by its model')

# an Ultra tree without its lights node (0.3.4 as shipped): the driver never binds; no lights, the runtime told so
r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra', slots=1, sdio_wifi=True, amp=True, led=False, card='r36-ultra', experience={'fn': 'lights', 'powerKey': True})
out, b, d, u = setup(r, H, 'Game Console R36Ultra')
ok(out[3] == '0' and d['detected']['lights'] is False, 'no lights node, no joyled: LIGHTS 0 (setup.sh masks ultra-lights for this start)')
ok(u['experience']['lights'] is None and u['experience']['fn'] == 'home' and u['experience']['powerKey'] is True, 'no lights: experience.lights off (no Lights in Settings, ultraLights has nothing), FN goes home')
r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra', slots=1, sdio_wifi=True, amp=True, led=True, lights_stuck=True, card='r36-ultra')
out, b, d, u = setup(r, H, 'Game Console R36Ultra'); h = json.load(open(r + '/var/lib/r36/hardware.json'))
ok((h['lights']['bound'], h['lights']['probe'], h['lights']['present']) == (True, False, False), 'the driver bound but no pulse file: not present')

r, H = console(['gameconsole,r35s', 'gameconsole,r36s'], 'Game Console R36S Panel1', dtb='rk3326-gameconsole-r36s.dtb'); w(r, '/etc/r36/device.json', '{"id": "r36s"}')
out, b, d, u = setup(r, H, 'Game Console R36S Panel1'); ok(out[1:3] == ['70', '85'], 'no heat points in device.json: 70 and 85 C, got %s' % out[1:3])
_s = open(os.path.join(_h, '..', 'build', 'r36s-image', 'overlay', 'usr', 'local', 'lib', 'r36', 'setup.sh')).read(); ok('echo 1008000 70 85 1' in _s and 'T1=${T1:-70} T2=${T2:-85}' in _s, 'setup.sh falls back to 70 and 85 C')

# the genuine R36S: no amplifier, two TF slots, no Wi-Fi, the swapped routes from boards.json
r, H = console(['gameconsole,r35s', 'gameconsole,r36s'], 'Game Console R36S Panel1', dtb='rk3326-gameconsole-r36s.dtb'); out, b, d, u = setup(r, H, 'Game Console R36S Panel1')
ok(d['detected'] == {'board': 'r36s', 'known': True, 'reason': None, 'tf_slots': 2, 'wifi': False, 'lights': False, 'amp': False, 'speaker': 'HP', 'volume': 70}, 'genuine R36S: r36s, 2 slots, no Wi-Fi, no lights, no amplifier; route HP (boards.json), first volume 70')
ok(b['headphones'] == 'SPK' and u['experience']['lights'] is None, 'genuine R36S: headphones route SPK (swapped); the runtime shows no lights')

r, H = console(['xifan,r36s'], 'Clone R36s Type 2 With Amplifier', amp=True, dtb='rk3326-r36s-type2-with-amplifier.dtb'); out, b, d, u = setup(r, H, 'Clone R36s Type 2 With Amplifier')
ok(d['detected']['board'] == 'r36s-clone-type2-amp' and d['detected']['amp'] and b['speaker'] == 'HP' and b['volume'] == 50, 'clone type 2 with amplifier: found, route HP, volume 50')
r, H = console(['g28,r36s'], 'Clone R36s Type 2 Without Amplifier'); out, b, d, u = setup(r, H, 'Clone R36s Type 2 Without Amplifier')
ok(d['detected']['board'] == 'r36s-clone-type2-noamp' and not d['detected']['amp'] and b['speaker'] == 'SPK' and b['volume'] == 70, 'clone type 2 without amplifier: no amplifier, route SPK, volume 70')
r, H = console(['acme,r36s'], 'Acme R36S Clone', amp=True); out, b, d, u = setup(r, H, 'Acme R36S Clone')

# clones we do not know, and ones whose probes disagree: "unknown", the reason said, the safe defaults
ok(d['detected']['board'] == 'unknown' and not d['detected']['known'] and 'do not know' in d['detected']['reason'], 'an unknown compatible: board "unknown" and the reason')
ok((b['speaker'], b['volume'], b['lights']) == ('SPK', 60, False) and d['detected']['amp'] is True, 'unknown board: safe defaults (SPK, 60, no lights); the amplifier is still reported')
r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra', slots=2, amp=True, card='r36-ultra'); out, b, d, u = setup(r, H, 'Game Console R36Ultra')
ok(d['detected']['board'] == 'unknown' and 'tf_slots 2' in d['detected']['reason'] and 'wifi False' in d['detected']['reason'], 'an Ultra tree on a board with 2 TF slots and no Wi-Fi: unknown, both disagreements named')
r, H = console(['gameconsole,r36s'], 'Game Console R36S Panel1', pmic='axp22x'); out, b, d, u = setup(r, H, 'Game Console R36S Panel1')
ok(d['detected']['board'] == 'unknown' and 'PMIC axp22x' in d['detected']['reason'], 'another PMIC: unknown, said')
rep = json.load(open(r + '/var/lib/r36/hardware.json'))
ok(rep['board']['closest'] == 'r36s' and rep['defaults']['why'].startswith('unknown board'), 'the state names the closest board and why the defaults are the safe ones')

# once per (build, board, console); an update or another console finds again; --force finds again
r, H = console(['gameconsole,r36u'], 'Game Console R36Ultra', slots=1, sdio_wifi=True, amp=True, led=True, card='r36-ultra')
n = []; real = H.detect; H.detect = lambda: (n.append(1), real())[1]
H.run(); H.run(); ok(len(n) == 1, 'found once, then read from the state')
w(r, '/etc/r36/version', 'R36 Games OS for r36-ultra 0.3.8\n'); H.run(); ok(len(n) == 2, 'an OS update finds again')
w(r, '/proc/device-tree/serial-number', b'beef\0'); H.run(); ok(len(n) == 3, 'another console (the card moved) finds again')
H.run(True); ok(len(n) == 4, '--force finds again')
old = json.load(open(r + '/var/lib/r36/hardware.json')); old['format'] = 1; w(r, '/var/lib/r36/hardware.json', json.dumps(old)); H.run(); ok(len(n) == 5, 'a console found the older way (its lights lost, 0.3.9 to 0.3.10-TEST) is looked at again')
# a broken detector never stops the start: setup still writes the board file and prints its line
H.detect = lambda: 1 / 0; os.remove(r + '/var/lib/r36/hardware.json'); out, b, d, u = setup(r, H, 'Game Console R36Ultra')
ok(out == ['1008000', '90', '95', '0'] and b['board'] == 'unknown' and b['speaker'] == 'SPK', 'a detector error: the start goes on with safe defaults')
sys.exit(1 if fails else 0)
