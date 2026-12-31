#!/usr/bin/env python3
"""Checked-against: hardware.py (its fake console folder, R36_SYSROOT), ultra-lights (its test roots, test-lights.py), ultra-run.mjs (--padev, --offscreen), ultra_system.mjs (experienceOf, stepLights),
the kernel's leds-r36ultra.c (brightness answers 255 or 0 whatever was written; pulse takes the mode). 23 Dec 2026.
THE MIDDLE BUTTON, END TO END. On 0.3.9 and 0.3.10-TEST it did nothing: the start-up check found no lights on any real Ultra and stopped their service, and the card's device file sent the button Home.
Every link here is the card's own file; only the board under it is pretended, and it answers as the real driver does:
  the start-up check finds the lights  ->  the button's own signal (BTN_MODE 0x13c) steps the mode  ->  the service writes it to the light  ->  the mode is still there after a restart.
  NODE=<node 22> python3 test-middle-button.py RUNTIME(ultra-run, with out/x64 and node_modules) [CARD(a folder with the card's opt/ and usr/; default: this repo's overlays)]      exit 1 on any failure"""
import json, os, shutil, signal, socket, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__)); RT = os.path.abspath(sys.argv[1]); CARD = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else None
OV, DV = os.path.join(HERE, '../../build/r36s-image/overlay'), os.path.join(HERE, 'overlay')
def own(p):
    for base in ([CARD] if CARD else [DV, OV]):
        if os.path.exists(base + p): return base + p
    print('FAIL', p, 'is not there'); sys.exit(1)
HW, LIGHTS, DEVF, BOARDS = own('/usr/local/lib/r36/hardware.py'), own('/usr/local/bin/ultra-lights'), own('/opt/ultra-device.json'), own('/etc/r36/boards.json')
T = tempfile.mkdtemp(prefix='middle-'); fails = 0
def ok(c, m):
    global fails; print('ok  ' if c else 'FAIL', m, flush=True); fails += not c; return c
def w(p, v=b''):
    os.makedirs(os.path.dirname(T + p), exist_ok=True); open(T + p, 'wb').write(v if isinstance(v, bytes) else v.encode())
def get(p):
    try: return open(p).read().strip()
    except OSError: return ''
DT, LED = '/proc/device-tree', '/sys/class/leds/joyled'
w(DT + '/compatible', b'gameconsole,r36u\0rockchip,rk3326\0'); w(DT + '/model', b'Game Console R36Ultra\0'); w(DT + '/serial-number', b'c0ffee\0'); w('/sys/bus/i2c/devices/0-0020/name', 'rk817\n')
w(DT + '/mmc@ff370000/cd-gpios'); w(DT + '/mmc@ff380000/supports-sdio'); w(DT + '/joyleds/compatible', b'r36ultra,led\0'); w('/boot/firmware/extlinux/extlinux.conf', 'LABEL a\n  FDT /dtb/rk3326-gameconsole-r36ultra.dtb\n')
os.makedirs(T + LED + '/device/driver'); os.symlink('/dev/null', T + LED + '/brightness'); w(LED + '/pulse')
for d in ('power:blue', 'blue:status', 'green:status', 'red:charging'): w('/sys/class/leds/%s/brightness' % d, '0')
w('/etc/r36/version', 'R36 Games OS for r36-ultra test\n'); w('/etc/r36/device.json', '{"id": "r36-ultra", "clock_max_khz": 1008000, "thermal_c": [90, 95]}'); shutil.copy(BOARDS, T + '/etc/r36/boards.json')
os.makedirs(T + '/opt'); shutil.copyfile(DEVF, T + '/opt/ultra-device.json'); w('/bat/status', 'Discharging'); w('/bat/capacity', '70'); w('/bl/panel/brightness', '120'); w('/run/r36-menu-up', '1')
# 1. the start-up check, as setup.sh runs it
o = subprocess.run([sys.executable, '-B', HW, 'setup', 'Game Console R36Ultra'], env=dict(os.environ, R36_SYSROOT=T, R36_HW_STATE=T + '/var/lib/r36/hardware.json'), capture_output=True, text=True)
ok(o.stdout.split()[3:4] == ['1'], 'the start-up check finds the lights, so their service is left running (it printed %r)' % o.stdout.strip())
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(('127.0.0.1', 0)); PORT = str(s.getsockname()[1]); s.close(); MODE = T + '/var/lib/ultra-lights-mode'; SET = T + '/state/settings.json'
env = dict(os.environ, ULTRA_LEDS_ROOT=T + '/sys/class/leds', ULTRA_BAT=T + '/bat/', ULTRA_RUN=T + '/run', ULTRA_BACKLIGHT=T + '/bl', ULTRA_LIGHTS_PORT=PORT, ULTRA_LIGHTS_FILE=MODE, ULTRA_SETTINGS=SET,
           ULTRA_DEVICE_FILE=T + '/opt/ultra-device.json', ULTRA_DEVICE_JSON=T + '/opt/ultra-device.json', ULTRA_RUN_PORT='9', ULTRA_STORE_PORT='9', ULTRA_WIFI_FAKE='1')
env.pop('ULTRA_LEDS', None); env.pop('ULTRA_EXPERIENCE', None)
def light(): return get(T + LED + '/pulse')
def service(): return subprocess.Popen([sys.executable, '-B', LIGHTS], env=env)
def menu(presses, secs):
    """the console's own menu, off screen; presses: seconds after which the middle button is tapped"""
    ev = ','.join('%g:316:1,%g:316:0' % (t, t + .1) for t in presses)
    r = subprocess.run([os.environ.get('NODE', 'node'), 'ultra-run.mjs', '_home', '--site=' + RT + '/games', '--state=' + T + '/state', '--offscreen', '--nosound', '--wifistate=off', '--query=welcome=0', '--size=720x720', '--seconds=%d' % secs] + (['--padev=' + ev] if ev else []), cwd=RT, env=env, capture_output=True, text=True, timeout=120)
    return r.stdout + r.stderr
P = service()
try:
    # 2. a new console: the lights are off (25 Dec 2026); one tap turns them on, red
    menu([], 7); time.sleep(1); ok(light() in ('', '0') and get(MODE) == 'off', 'a new console: dark, the menu up (it was told %r, the mode is %r)' % (light(), get(MODE)))
    out = menu([5], 9); time.sleep(1)
    ok(get(MODE) == 'red', 'one tap of the middle button: the mode is red (it is %r)' % get(MODE)); ok(light() == '1', 'and the light was told red, 1 pulse (it was told %r)' % light())
    if get(MODE) != 'red': print(out[-1500:])
    # 3. a restart: both programs new, the light dark, nothing pressed
    P.send_signal(signal.SIGTERM); P.wait(5); w(LED + '/pulse'); P = service(); time.sleep(2)
    ok(light() == '1', 'after a restart the light is red again before the menu is there (it was told %r)' % light())
    menu([], 7); ok(get(MODE) == 'red' and light() == '1', 'and still red with the menu up'); ok(json.loads(get(SET) or '{}').get('lights', {}).get('mode') == 'red', "kept in the console's settings")
    # 4. one more tap goes on from there
    menu([5], 9); time.sleep(1); ok(light() == '2', 'the next tap: yellow (it was told %r)' % light())
finally:
    if P.poll() is None: P.kill()
print('MIDDLE BUTTON', 'PASSED' if not fails else 'FAILED (%d): %s' % (fails, T)); sys.exit(1 if fails else 0)
