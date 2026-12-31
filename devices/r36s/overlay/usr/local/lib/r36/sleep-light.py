#!/usr/bin/python3
"""ASLEEP, AN R36S FADES ITS SMALL RED LIGHT UP AND DOWN, as an R36 Ultra does its blue one, and only with no charger in (29 Dec 2026). With a charger in the light is what it was before this program existed.

Checked-against: the R36 Ultra's ultra-lights and ultra-lamp.c (the same small program makes the pulses here; it says how), the kernel's backlight class (it wakes whoever waits on actual_brightness), its pins by number
(/sys/class/gpio, CONFIG_GPIO_SYSFS) and its notes about a charger (netlink, power_supply), and the maker's own board file of a type 2 console, read from one on 12 Dec 2026: charge_red_gpio is GPIO0 C1 (17), charge_blue_gpio GPIO0 A0.
Our board file for it lists both pins and gives them to nobody.
ONLY ON THE BOARDS OF TYPE 2, whose names begin so in the board file. On another kind the same pin is another thing: on the "sauce" boards it switches between the two sticks. A board that is not known keeps its light alone: this program
ends at once and is not started again. NOT SEEN ON A REAL R36S YET: whether that pin lights the red light while no charger is in.
IT CAN HOLD NOTHING UP. It only looks at the screen's light and the charger. No such pin, a pin somebody else has, one that cannot be switched: it says so once and leaves the light alone.
THE PIN IS GIVEN BACK AS IT WAS FOUND, its direction and its level, when the console wakes, when a charger goes in, and when this program is stopped; what was found is kept in /run, so that also a start after a fall gives it back.
Awake it sleeps: the kernel wakes it when the screen's light or the charger changes, and it looks by itself every two seconds in case it was not told.
Test roots: R36_SLEEP_LIGHT_ROOT (stands before every path), R36_SLEEP_LIGHT_LAMP (the program that makes the pulses).   Test: devices/r36s/test-sleep-light.py
"""
import json, os, select, signal, socket, sys, time
R = os.environ.get('R36_SLEEP_LIGHT_ROOT', ''); LAMP = os.environ.get('R36_SLEEP_LIGHT_LAMP', '/usr/local/bin/ultra-lamp')
GPIO, BL, PS, FOUND, UP = R + '/sys/class/gpio', R + '/sys/class/backlight', R + '/sys/class/power_supply', R + '/run/r36-sleep-light.json', R + '/run/r36-menu-up'
PIN, P = None, ''
def rd(p, d=''):
    try:
        with open(p) as f: return f.read().strip().strip('\0')
    except OSError: return d
def wr(p, v):
    try:
        with open(p, 'w') as f: f.write(v)
        return True
    except OSError as e: wr.why = '%s: %s' % (p, e.strerror); return False
def names(d):
    try: return sorted(os.listdir(d))
    except OSError: return []
def dark(): return any(rd('%s/%s/brightness' % (BL, n), '1') == '0' for n in names(BL))
def charger(): return any(rd('%s/%s/online' % (PS, n)) == '1' for n in names(PS))
def give_back():
    """the pin as it was found; what was found is forgotten after that"""
    try: was = json.load(open(FOUND))
    except (OSError, ValueError): return
    if os.path.isdir(P): wr(P + '/direction', {'in': 'in', '1': 'high'}.get(was['is'], 'low')); wr(GPIO + '/unexport', str(PIN))
    try: os.unlink(FOUND)
    except OSError: pass
def take():
    """the pin, as an output that is low. False: it cannot be had"""
    if not os.path.isdir(P) and not wr(GPIO + '/export', str(PIN)): return False
    for _ in range(20):
        if os.path.exists(P + '/direction'): break
        time.sleep(0.005)
    if not os.path.exists(FOUND) and not wr(FOUND, json.dumps({'is': 'in' if rd(P + '/direction', 'in') == 'in' else rd(P + '/value', '0')})): return False
    if wr(P + '/direction', 'low') and os.path.exists(P + '/value'): return True
    give_back(); return False
lamp = 0
def breathe(on):
    """the breath begins or ends. False: it cannot be made"""
    global lamp
    if on and not lamp:
        if not take(): return False
        try: lamp = os.posix_spawn(LAMP, [LAMP, P + '/value', '5', '0.14', '250', str(os.getpid())], os.environ)
        except OSError as e: wr.why = '%s: %s' % (LAMP, e.strerror); give_back(); return False
    elif on and os.waitpid(lamp, os.WNOHANG)[0]: lamp = 0; wr.why = LAMP + ' ended by itself'; give_back(); return False
    elif not on:
        if lamp:
            os.kill(lamp, signal.SIGTERM); end = time.monotonic() + 0.1
            while not os.waitpid(lamp, os.WNOHANG)[0]:
                if time.monotonic() > end: os.kill(lamp, signal.SIGKILL); os.waitpid(lamp, 0); break
                time.sleep(0.002)
            lamp = 0
        give_back()
    return True
def bye(*_): breathe(False); sys.exit(0)

board = rd(R + '/proc/device-tree/model')
for c in names(GPIO) if board.startswith('Clone R36s Type 2') else ():   # (C1 is the 17th pin after the first of the first bank; the kernel says at which number that bank begins)
    if c.startswith('gpiochip') and rd('%s/%s/label' % (GPIO, c)) == 'gpio0' and rd('%s/%s/base' % (GPIO, c)).isdigit(): PIN = int(rd('%s/%s/base' % (GPIO, c))) + 17; P = '%s/gpio%d' % (GPIO, PIN)
if PIN is None: print('the light of this board (%s) is left alone' % board); sys.exit(0)
signal.signal(signal.SIGTERM, bye); signal.signal(signal.SIGINT, bye); give_back()
try: told = socket.socket(socket.AF_NETLINK, socket.SOCK_DGRAM, 15); told.bind((0, 1))   # (15: the kernel's notes about devices)
except OSError: told = None
screen, tired = None, False   # (tired: it could not be made; nothing more is tried until the console was awake)
while True:
    if screen is None:
        try: screen = os.open('%s/%s/actual_brightness' % (BL, names(BL)[0]), os.O_RDONLY | os.O_CLOEXEC)
        except (OSError, IndexError): pass
    if screen is not None: os.pread(screen, 32, 0)
    asleep = dark() and os.path.exists(UP); want = asleep and not charger() and not tired
    if not asleep: tired = False
    if want != bool(lamp) or lamp:
        if not breathe(want): tired = True; print('the light is left alone:', getattr(wr, 'why', 'no reason given'), flush=True)
    a, _, b = select.select([told] if told else [], [], [] if screen is None else [screen], 0.5 if asleep else 2)
    if a:
        try: told.recv(8192, socket.MSG_DONTWAIT)
        except OSError: pass
