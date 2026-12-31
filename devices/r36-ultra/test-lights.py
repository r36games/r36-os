#!/usr/bin/env python3
"""Checked-against: devices/r36-ultra/overlay/usr/local/bin/ultra-lights (the card's one lights service; the runtime repo's
ultra-lights.py is the same file) and the kernel driver's files (/sys/class/leds/joyled/pulse 0..9, joyled/brightness 0..255,
power:blue power:red blue:status green:status red:charging 0/1; only power:blue can be seen, filmed 27 Dec 2026). 17 Dec 2026.
THE LIGHTS SERVICE TEST: the real service run against a fake /sys/class/leds, battery, /run and backlight, spoken to on UDP as a
game would, its writes read back. The breath of the sleep light (29 Dec 2026) is read by looking at the lamp's file as fast as
this program can: how often it changes, and what share of each quarter second it is on. The breath's own program is built here from ultra-lamp.c
(gcc), with an ordinary turn, because only a console's root is given the real-time one; a second build is refused its turn.
  python3 devices/r36-ultra/test-lights.py [SERVICE]      (SERVICE: default the overlay's ultra-lights)   exit 1 on any failure"""
import hashlib, json, math, os, signal, socket, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
BIN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'overlay/usr/local/bin/ultra-lights')
MODES = dict(off=0, red=1, yellow=2, green=3, cyan=4, blue=5, purple=6, white=7, heartbeat=8, rainbow=9)
NAME = {v: k for k, v in MODES.items()}
T = tempfile.mkdtemp(prefix='lights-test.')
L, B, R, BL = T + '/leds', T + '/battery/', T + '/run', T + '/backlight'
for d in ('joyled', 'power:blue', 'power:red', 'blue:status', 'green:status', 'red:charging'): os.makedirs(L + '/' + d)
for d in (B, R, BL + '/panel'): os.makedirs(d, exist_ok=True)
def put(p, v):
    with open(p, 'w') as f: f.write(str(v))
def get(p):
    try: return open(p).read().strip()
    except OSError: return ''
put(L + '/joyled/pulse', ''); put(L + '/joyled/brightness', 'never written')   # (the driver takes a brightness as a colour)
put(BL + '/panel/brightness', '120')
for d in ('power:blue', 'power:red', 'blue:status', 'green:status', 'red:charging'): put(L + '/' + d + '/brightness', '0')
def battery(status, cap): put(B + 'status', status); put(B + 'capacity', cap)
def settings(**lights): put(T + '/settings.json', json.dumps({'lights': lights}))
battery('Discharging', 70); settings(level='on')
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close()
env = dict(os.environ, ULTRA_LEDS_ROOT=L, ULTRA_BAT=B, ULTRA_RUN=R, ULTRA_BACKLIGHT=BL, ULTRA_LIGHTS_PORT=str(PORT),
           ULTRA_LIGHTS_FILE=T + '/mode', ULTRA_SETTINGS=T + '/settings.json', ULTRA_LIGHTS_BOOT='8')
env.pop('ULTRA_LEDS', None)
SRC = os.path.join(HERE, 'ultra-lamp.c')
for name, turn in (('ultra-lamp', '0'), ('lamp-refused', '-1')): subprocess.run(['gcc', '-O2', '-Wall', '-Wno-unused-function', '-DTURN()=' + turn, '-o', T + '/' + name, SRC, '-lm'], check=True)
env['ULTRA_LAMP'] = T + '/ultra-lamp'
def lamps():
    """the breath's own programs that run now (of this test)"""
    o = []
    for d in os.listdir('/proc'):
        if d.isdigit() and get('/proc/%s/cmdline' % d).startswith(T + '/') and get('/proc/%s/stat' % d).rsplit(')', 1)[-1].split()[:1] != ['Z']: o.append(int(d))
    return o
P = subprocess.Popen([sys.executable, BIN], env=env)
tx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
def say(m): tx.sendto(m.encode(), ('127.0.0.1', PORT))
fails = 0
def pulse(): v = get(L + '/joyled/pulse'); return NAME.get(int(v)) if v.isdigit() else None
def expect(what, want, secs=4.0, keep=None):
    """the stick lights reach WANT within SECS (keep: a word said every 0.1 s meanwhile, as a game does)"""
    global fails; end = time.time() + secs; seen = None
    while time.time() < end:
        if keep: say(keep)
        seen = pulse()
        if seen == want: print('ok  ', what, '->', want); return True
        time.sleep(0.1)
    print('FAIL', what, ': want', want, 'saw', seen); fails += 1; return False
def expect_file(what, p, want, secs=4.0):
    global fails; end = time.time() + secs
    while time.time() < end:
        if get(p) == want: print('ok  ', what, '->', want); return True
        time.sleep(0.1)
    print('FAIL', what, ': want', want, 'saw', get(p)); fails += 1; return False
BLUE = L + '/power:blue/brightness'
def look(secs, start=False):
    """the blue lamp for SECS (start: counted from the first moment it is on, at most 3 s of waiting): (how often it changed, the share of each quarter second it was on; look.lit: in how many of them it was seen on at all)"""
    t0 = time.time(); rows = []; fd = os.open(BLUE, os.O_RDONLY)
    while start and os.pread(fd, 1, 0) != b'1' and time.time() - t0 < 3: time.sleep(0.0005)
    t0 = time.time()
    while True:
        t = time.time() - t0
        if t >= secs: break
        rows.append((t, os.pread(fd, 1, 0) == b'1'))
    os.close(fd); turns = sum(1 for a, b in zip(rows, rows[1:]) if a[1] != b[1]); parts = [[0, 0] for _ in range(int(secs * 4) + 1)]
    for t, v in rows: parts[int(t * 4)][0] += v; parts[int(t * 4)][1] += 1
    look.lit = sum(1 for a, b in parts if b > 20 and a); return turns, [round(a / b, 2) for a, b in parts if b > 20]
def out_after(secs=1.5):
    """from now on: when the blue lamp was last seen on (0: never), and whether it is off at the end. (between two pulses it is off as well, so one look says nothing)"""
    fd = os.open(BLUE, os.O_RDONLY); t0 = time.time(); last = 0.0
    while time.time() - t0 < secs:
        if os.pread(fd, 1, 0) == b'1': last = time.time() - t0
    os.close(fd); return last, get(BLUE) == '0'
def breath(secs):
    """SECS of the lamp, every change with its time: the light as an eye gets it (smoothed over about 40 ms) against what is meant, one breath in 5 s from .14 to full by the eye's law. (the largest difference in per cent of full, the pulses a second)"""
    fd = os.open(BLUE, os.O_RDONLY); ch = []; last = None; t0 = time.perf_counter()
    while True:
        t = time.perf_counter() - t0
        if t >= secs: break
        v = os.pread(fd, 1, 0) == b'1'
        if v != last: ch.append((t, v)); last = v
    os.close(fd); n = int(secs * 1000); lit = [0.0] * (n + 1); k = 0; had = 0.0   # (lit[i]: how long it was on in the first i ms)
    for i in range(n + 1):
        while k + 1 < len(ch) and ch[k + 1][0] <= i / 1000: had += (ch[k + 1][0] - ch[k][0]) * ch[k][1]; k += 1
        lit[i] = had + max(0.0, i / 1000 - ch[k][0]) * ch[k][1]
    w = 20; box = [(lit[i + w] - lit[i]) / (w / 1000) for i in range(n - w)]; add = [0.0]
    for x in box: add.append(add[-1] + x)
    eye = [(add[i + w] - add[i]) / w for i in range(0, len(box) - w, 5)]; meant = lambda t, p: (.14 + .86 * (.5 - .5 * math.cos(2 * math.pi * (t - p) / 5))) ** 2.2
    off = lambda p: max(abs(g - meant(i * .005 + w / 1000, p)) for i, g in enumerate(eye)); p = min((x * .1 for x in range(50)), key=off); p = min((p + x * .005 for x in range(-20, 21)), key=off); return round(100 * off(p), 1), round(sum(1 for _, v in ch if v) / secs)
def fact(c, what):
    global fails; print('ok  ' if c else 'FAIL', what); fails += not c
try:
    # 1. power on: the lights follow the splash loader's pills by stage (pink, orange, yellow, cyan, violet: purple red yellow cyan blue)
    expect('boot, no stage yet: the first pill (pink) purple', 'purple', 2)
    for k, c in ((1, 'red'), (2, 'yellow'), (3, 'cyan'), (4, 'blue')):
        put(R + '/r36-stage', k); expect('boot stage %d: pill %d colour' % (k, k + 1), c, 2)
    put(R + '/r36-stage', 1); time.sleep(0.8); ok = pulse() == 'red'; print('ok  ' if ok else 'FAIL', 'boot colour holds within a stage (no stepping), saw', pulse()); fails += not ok
    put(R + '/r36-stage', 4); expect('boot stage 4 again', 'blue', 2)
    put(R + '/r36-menu-up', '1')
    # 2. nobody speaks after the boot window: the menu's slow breathe
    expect('menu glow, battery fine', 'heartbeat', 6)
    # 3. the menu's battery colours
    battery('Charging', 60); expect('menu glow while charging', 'yellow', 5)
    expect_file('status: red charging light on while charging', L + '/red:charging/brightness', '1')
    battery('Full', 100); expect('menu glow when full', 'green', 5)
    battery('Discharging', 9); expect('menu glow at low battery', 'red', 5)
    battery('Discharging', 70); expect('back to the breathe', 'heartbeat', 5)
    # 4. a game speaks, then lets go
    expect('a game asks cyan', 'cyan', 3, keep='cyan')
    expect('a game asks rainbow', 'rainbow', 3, keep='rainbow')
    say('release'); expect('the game releases: the glow at once (under 2 s)', 'heartbeat', 2)
    # 5. the screen asleep: the stick lights off, whatever a game asks, and the blue light breathes (28 and 29 Dec 2026); back when it wakes
    expect_file('awake: the blue light is off', BLUE, '0', 3)
    put(R + '/ultra-screen-off', '120'); expect('the screen dims (the mark, its light still on): off even while a game asks red', 'off', 3, keep='red'); turns, parts = look(1.5); fact(turns == 0 and get(BLUE) == '0', 'only dimmed is not asleep: the blue light stays off (%d changes)' % turns)
    put(BL + '/panel/brightness', '0'); turns, parts = look(5.5, start=True); top = parts.index(max(parts)) if parts else -1
    fact(turns > 1500, 'asleep (the screen\'s light at 0): the blue light is switched on and off all the time (%d changes in 5.5 s)' % turns)
    fact(len(parts) >= 20 and parts[0] < .3 and max(parts) > .8 and 6 <= top <= 14 and min(parts[18:21]) < .3, 'it breathes: dim at first, bright after about 2.5 s, dim again after 5 (the share of each quarter second: %s)' % parts)
    fact(look.lit == len(parts), 'and it never goes out while asleep (seen on in %d of %d quarter seconds)' % (look.lit, len(parts)))
    most, rate = min(breath(6) for _ in range(3)); fact(most < 3 and rate > 200, 'a whole breath is the smooth curve that is meant: the light as an eye gets it is at most %.1f per cent of full beside it (%d pulses a second; the best of three, because here the program has an ordinary turn on a machine that others use)' % (most, rate))
    fact(len(lamps()) == 1, 'one program makes the breath (%s)' % lamps())
    battery('Charging', 60); expect_file('asleep on the charger: the red one too', L + '/red:charging/brightness', '1', 3); turns, _ = look(1); fact(turns > 40, 'beside the blue one, which goes on breathing (%d changes in a second)' % turns); battery('Discharging', 70)
    settings(level='off'); time.sleep(6.5); turns, _ = look(1); fact(turns > 40, 'asleep with all lights turned off in Settings: it breathes all the same, and still does after 6 s (%d changes in a second)' % turns); settings(level='on')
    put(R + '/ultra-updating', '1'); time.sleep(1.2); turns, parts = look(3); fact(2 <= turns <= 12, 'an update while asleep has the blue light for its own slow blink (%d changes in 3 s)' % turns)
    os.remove(R + '/ultra-updating'); time.sleep(1.2); turns, _ = look(1, start=True); fact(turns > 40, 'and the breath comes back after it (%d changes in a second)' % turns); expect_file('the update\'s green light is off again', L + '/green:status/brightness', '0', 2)
    put(BL + '/panel/brightness', '120'); os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); took, dark = out_after(); fact(took < .33 and dark, 'awake: the blue light is out within a third of a second and stays out (last seen on after %.2f s)' % took); fact(not lamps(), 'and the breath\'s own program is gone: awake it costs nothing')
    expect('screen awake: the game\'s red again', 'red', 3, keep='red')
    put(BL + '/panel/brightness', '0'); expect('backlight at 0: off', 'off', 3, keep='red')
    put(BL + '/panel/brightness', '120'); expect('backlight back', 'red', 3, keep='red'); expect_file('awake: the blue light is off again', BLUE, '0', 3)
    # 5b. THE STICK LIGHTS SLEEP AND WAKE WITH THE SCREEN (29 Dec 2026), one row for each road into sleep and out of it. A road is what the runtime really writes, in its order: the mark, then the backlight step by step; awake the
    # backlight first, then the mark away. (These are plain files, so the kernel's word that the screen's light has changed never comes here: the service looks by itself, twenty times a second awake and five asleep. On a console it is told)
    def course(secs, *do):
        """do things, then watch the stick lights for SECS: [(seconds, look), ...], every change, and how long the last thing done took"""
        rows = []; stop_ = threading.Event(); t0 = [time.time()]
        def watch():
            while not stop_.is_set():
                v = pulse()
                if v and (not rows or rows[-1][1] != v): rows.append((round(time.time() - t0[0], 2), v))
                time.sleep(0.002)
        th = threading.Thread(target=watch); th.start()
        for f in do: f()
        t0.append(time.time()); time.sleep(secs); stop_.set(); th.join(); return rows
    def mark(on): put(R + '/ultra-screen-off', '120') if on else os.path.exists(R + '/ultra-screen-off') and os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done')
    def fade(top=120):
        for n in range(1, 12): put(BL + '/panel/brightness', max(1, int(top * (1 - n / 12) ** 1.6))); time.sleep(.042)
        put(BL + '/panel/brightness', '0')
    def tap(): mark(1); fade()
    def wake(): put(BL + '/panel/brightness', '120'); mark(0)
    def late(rows, want): return next((t for t, v in rows if v == want), 9.0)
    put(T + '/mode', 'blue'); say('release'); expect('the player chose Solid blue', 'blue', 3); outs, backs, other = [], [], []
    for i in range(12):
        time.sleep(.37 + i * .043); a = course(.3, tap); time.sleep(.2 + i * .06); b = course(1, wake); outs.append(late(a, 'off')); backs.append(late(b, 'blue')); other += [v for _, v in a + b if v not in ('off', 'blue')]
    fact(max(outs) <= .25, 'the power button, twelve times at any moment: the sticks go out as the screen begins to fade, not after it (after %.2f to %.2f s; the fade takes half a second)' % (min(outs), max(outs)))
    fact(sorted(backs)[6] <= .3 and max(backs) <= .8, 'and are back with the screen (after %.2f to %.2f s, in the middle %.2f; 0.2 s of it is this test\'s, whose files wake nobody. Until 0.3.17: half a second in the middle)' % (min(backs), max(backs), sorted(backs)[6])); fact(not other, 'and no other look is ever seen on the way (%s)' % sorted(set(other)))
    a = course(1.2, lambda: (mark(1), put(BL + '/panel/brightness', '30'))); b = course(1, wake); fact(late(a, 'off') < .25 and late(b, 'blue') < .45, 'nobody presses, the screen dims first: out with it (%.2f s); a press while it is dim: back (%.2f s)' % (late(a, 'off'), late(b, 'blue')))
    a = course(1.2, lambda: (mark(1), put(BL + '/panel/brightness', '30')), lambda: time.sleep(1.5), lambda: fade(30)); b = course(1, wake); fact([v for _, v in a] in (['off'], ['blue', 'off']) and late(b, 'blue') < .45, 'dimmed and then dark: out once and for good (%s), back on waking' % a)
    a = course(1.2, fade); b = course(1, wake); fact(late(a, 'off') < 1.3 and late(b, 'blue') < .45, 'a game behind its fence, whose mark nobody outside sees: out when the screen is black (%.2f s after the fade began), back on waking' % late(a, 'off'))
    battery('Discharging', 6); put(T + '/mode', 'auto'); expect('a low battery, awake: the red glow', 'red', 5); a = course(1, tap); b = course(1, wake); fact(a[-1][1] == 'off' and late(b, 'red') < .45 and {v for _, v in b} <= {'off', 'red'}, 'a low battery: asleep out, awake the red glow at once (%s)' % b); battery('Discharging', 70); time.sleep(2.2)
    expect('a game asks cyan', 'cyan', 3, keep='cyan'); a = course(.3, tap); lit, end = set(), time.time() + 3
    while time.time() < end: say('cyan'); lit.add(pulse()); time.sleep(.05)
    fact(lit == {'off'}, 'a game that goes on asking while the console sleeps: out all the time (%s)' % sorted(str(x) for x in lit)); time.sleep(6); b = course(1.5, wake)
    fact(late(b, 'cyan') < .45 and {v for _, v in b} <= {'off', 'cyan'}, 'a game that said nothing for the last six seconds of its sleep: awake its own colour is back at once, with no other look before it (%s)' % b)
    expect('it is silent: the menu\'s glow after five seconds, as ever', 'heartbeat', 7); a = course(1, tap); b = course(1.5, wake); fact({v for _, v in b} <= {'off', 'heartbeat'} and late(b, 'heartbeat') < .45, 'a game that was over before the sleep is not brought back by it (%s)' % b)
    settings(level='off'); expect('Lights Off', 'off', 6); a = course(1, tap); b = course(2, wake); fact({v for _, v in a + b} == {'off'}, 'Off stays off: nothing is lit asleep or on waking (%s)' % (a + b)); settings(level='on'); put(T + '/mode', 'blue'); expect('Lights On again', 'blue', 6)
    a = course(1, tap); P.kill(); P.wait(5); P = subprocess.Popen([sys.executable, BIN], env=env); a = course(3); fact({v for _, v in a} == {'off'}, 'the service falls while the console sleeps and is started again: out all the time (%s)' % a); b = course(1, wake); fact(late(b, 'blue') < .45, 'and awake the player\'s blue (%.2f s)' % late(b, 'blue'))
    a = course(1, tap); P.terminate(); P.wait(5); a = course(1); fact({v for _, v in a} == {'off'} and get(BLUE) == '0', 'switched off out of its sleep: every light is out (%s)' % a); mark(0); put(BL + '/panel/brightness', '120')
    P = subprocess.Popen([sys.executable, BIN], env=env); a = course(3); fact({v for _, v in a} <= {'off', 'blue'} and a[-1][1] == 'blue' and late(a, 'blue') < 1.5, 'a start: nothing but the player\'s own blue is ever shown (%s)' % a)
    P.terminate(); P.wait(5); a = course(1); fact({v for _, v in a} == {'off'}, 'switched off while it is awake: the sticks go out too (%s)' % a); P = subprocess.Popen([sys.executable, BIN], env=env); expect('started again: blue', 'blue', 3); put(T + '/mode', 'auto')
    # 6. the player's fixed mode (Settings > Lights: Solid blue) wins over the game
    put(T + '/mode', 'blue'); expect('player chose Solid blue: blue while a game asks red', 'blue', 3, keep='red')
    put(T + '/mode', 'heartbeat'); expect('player chose Breathe', 'heartbeat', 3)
    put(T + '/mode', 'auto'); say('release')
    # 7. brightness Low and Lights Off from settings.json
    # (23 Dec 2026: this wanted 64 and 255 written to joyled/brightness. In the driver 64 is green and 255 the rainbow, not a level: the check held a fault in place)
    put(T + '/mode', 'blue'); settings(level='low'); expect('Low with Solid blue: blue', 'blue', 4); time.sleep(2.5); expect('Low: still blue', 'blue', 1)
    settings(level='on'); time.sleep(2.5); expect_file('no level is ever written as a brightness', L + '/joyled/brightness', 'never written', 1); put(T + '/mode', 'auto')
    say('sunset'); seen, end = set(), time.time() + 3.2
    while time.time() < end: say('sunset'); seen.add(pulse()); time.sleep(0.1)
    ok = {'purple', 'red', 'yellow'} <= seen; print('ok  ' if ok else 'FAIL', "a game's loader sunset steps purple red yellow, saw", sorted(x for x in seen if x)); fails += not ok
    battery('Charging', 50); settings(level='off'); expect('Lights Off: stick lights off', 'off', 5)
    expect_file('Lights Off: the charging light off too', L + '/red:charging/brightness', '0', 3)
    settings(level='on'); battery('Discharging', 70); expect('Lights On again: the glow', 'heartbeat', 6)
    # 8. SIGTERM: every status light off
    battery('Charging', 50); expect_file('charging light on', L + '/red:charging/brightness', '1', 3)
    P.terminate(); P.wait(5)
    ok = all(get(L + '/' + d + '/brightness') == '0' for d in ('power:blue', 'green:status', 'red:charging')) and pulse() == 'off'; print('ok  ' if ok else 'FAIL', 'stopped: every status light off, and the stick lights'); fails += not ok
    # 8b. stopped in the middle of a breath: the lamp is off. And the one setting that makes it steady (ULTRA_SLEEP_BREATH=0)
    battery('Discharging', 70); put(BL + '/panel/brightness', '0'); P = subprocess.Popen([sys.executable, BIN], env=env); turns, _ = look(2, start=True); P.terminate(); P.wait(5); time.sleep(.2); after, _ = look(.5)
    fact(turns > 80 and after == 0 and get(BLUE) == '0', 'stopped while it breathes: the blue light is off and stays off (%d changes before, %d after)' % (turns, after))
    fact(not lamps(), 'and its own program is gone with the service')
    # 8c. THE BREATH'S OWN PROGRAM, whatever happens to it (29 Dec 2026). It is killed: the lamp is steady for the rest of that sleep, goes out on waking, and breathes again at the next sleep. The service is killed: it puts the lamp out and ends by itself.
    # Its real-time turn is refused, or it is not there: steady. It is stopped where it stands and does not answer: it is ended all the same when the console wakes
    P = subprocess.Popen([sys.executable, BIN], env=env); look(1.2, start=True); L1 = lamps(); os.kill(L1[0], signal.SIGKILL); expect_file('the breath\'s program is killed: the blue light is on', BLUE, '1', 1.2); time.sleep(.7); turns, _ = look(1.5); fact(turns == 0 and get(BLUE) == '1' and not lamps() and P.poll() is None, 'and steady, the service lives and starts no other (%d changes in 1.5 s)' % turns)
    put(BL + '/panel/brightness', '120'); took, dark = out_after(1); fact(took < .33 and dark, 'awake: it is out (last seen on after %.2f s)' % took); put(BL + '/panel/brightness', '0'); turns, _ = look(2, start=True); fact(turns > 500 and len(lamps()) == 1, 'asleep again: it breathes again (%d changes in 2 s)' % turns)
    os.kill(lamps()[0], signal.SIGSTOP); put(BL + '/panel/brightness', '120'); took, dark = out_after(1); fact(took < .45 and dark and not lamps(), 'the breath\'s program stands still while the console wakes: the light is out all the same, and that program is gone (last seen on after %.2f s)' % took)
    put(BL + '/panel/brightness', '0'); look(1, start=True); P.kill(); took, dark = out_after(1); P.wait(5); fact(took < .1 and dark and not lamps(), 'the service is killed: the breath\'s program puts the light out and ends (%.2f s)' % took)
    for what, prog in (('its real-time turn is refused', T + '/lamp-refused'), ('it is not on the console', T + '/no-such-program')):
        P = subprocess.Popen([sys.executable, BIN], env=dict(env, ULTRA_LAMP=prog)); expect_file(what + ': the blue light is on', BLUE, '1', 4); time.sleep(1.2); turns, _ = look(1.5); fact(turns == 0 and get(BLUE) == '1' and P.poll() is None, 'and steady (%d changes in 1.5 s)' % turns)
        put(BL + '/panel/brightness', '120'); expect_file('awake: it is out', BLUE, '0', 1); P.terminate(); P.wait(5); put(BL + '/panel/brightness', '0')
    P = subprocess.Popen([sys.executable, BIN], env=dict(env, ULTRA_SLEEP_BREATH='0')); expect_file('ULTRA_SLEEP_BREATH=0, asleep: the blue light is on', BLUE, '1', 4); turns, _ = look(1.5); fact(turns == 0 and get(BLUE) == '1', 'and steady (%d changes in 1.5 s)' % turns)
    put(BL + '/panel/brightness', '120'); expect_file('steady too goes out when the screen wakes', BLUE, '0', 3); P.terminate(); P.wait(5); battery('Charging', 50)
    prog = os.path.join(HERE, 'overlay/usr/local/bin/ultra-lamp'); b = open(prog, 'rb').read() if os.path.exists(prog) else b''; fact(b[:4] == b'\x7fELF' and b[18:20] == b'\xb7\x00' and ('ultra-lamp built from ' + hashlib.sha256(open(SRC, 'rb').read()).hexdigest()).encode() in b, 'the program in the overlay is an ARM one, built from this very ultra-lamp.c (build-lamp.sh makes it)')
    # 9. OFF UNTIL THE OWNER TURNS THEM ON (25 Dec 2026): a new card has no settings file. Starting, on the charger, while a game asks: all dark
    def rest(p): os.path.exists(p) and os.rename(p, p + '.was')
    rest(T + '/settings.json'); rest(T + '/mode'); rest(R + '/r36-menu-up'); put(R + '/r36-stage', 2); put(L + '/joyled/pulse', '')
    P = subprocess.Popen([sys.executable, BIN], env=env); lit, end = set(), time.time() + 3
    while time.time() < end: lit.add(pulse()); time.sleep(0.05)
    end = time.time() + 3
    while time.time() < end: say('red'); lit.add(pulse()); time.sleep(0.05)
    ok = lit <= {None, 'off'}; print('ok  ' if ok else 'FAIL', 'a new card: no boot colour and no light for a game, saw', sorted(str(x) for x in lit)); fails += not ok
    expect_file('a new card: the charging light is off too (the screen says it)', L + '/red:charging/brightness', '0', 1)
    settings(mode='auto', color='purple'); time.sleep(1.5); expect('a file that names no choice: off', 'off', 1, keep='red')
    settings(mode='cyan'); put(T + '/mode', 'cyan'); expect('an older file with a light of the owner\'s own: on', 'cyan', 3)
    put(T + '/mode', 'auto'); settings(mode='auto', level='on'); expect('a console where they were on: still on after an update', 'yellow', 8)
    put(T + '/mode', 'off'); expect('the button\'s Off: dark', 'off', 3); expect_file('and the charging light with it', L + '/red:charging/brightness', '0', 3)
    P.terminate(); P.wait(5)
    # 10. DARK, THE DRIVER IS LET GO (26 Dec 2026: it holds a core 33 ms every 2.133 s even for "off"). A driver folder that answers as the kernel's:
    # unbind takes the pulse file away (its timer ends), bind makes it again. Not before the menu is up: the start-up look must still find the driver
    D = T + '/driver'; os.makedirs(D); put(D + '/bind', ''); put(D + '/unbind', ''); calls = []; stop = threading.Event(); refuse = threading.Event()
    def kernel():
        while not stop.is_set():
            for f in ('unbind', 'bind'):
                v = get(D + '/' + f)
                if v:
                    put(D + '/' + f, ''); calls.append((f, v))
                    if f == 'bind' and refuse.is_set(): continue
                    if v != 'joyleds': continue
                    if f == 'unbind' and os.path.isdir(L + '/joyled'): os.rename(L + '/joyled', T + '/joyled.away')
                    elif f == 'bind' and os.path.isdir(T + '/joyled.away'): put(T + '/joyled.away/pulse', ''); os.rename(T + '/joyled.away', L + '/joyled')
            time.sleep(0.01)
    threading.Thread(target=kernel, daemon=True).start(); env2 = dict(env, ULTRA_LEDS_DRIVER=D)
    def here(): return os.path.isdir(L + '/joyled')
    rest(R + '/r36-menu-up'); put(T + '/mode', 'auto'); settings(level='off'); battery('Discharging', 70); put(L + '/joyled/pulse', '')
    P = subprocess.Popen([sys.executable, BIN], env=env2); expect('dark, with a driver that can be let go: told off', 'off', 3); t0 = time.time()
    while time.time() - t0 < 12: say('red'); time.sleep(0.2)
    fact(here() and not calls, 'the menu is not up yet: the driver stays, so the start-up look finds the lights (%s)' % calls)
    put(R + '/r36-menu-up', '1'); t0 = time.time()
    while here() and time.time() - t0 < 4: say('red'); time.sleep(0.05)
    fact(not here() and calls == [('unbind', 'joyleds')], 'the menu is up and it is dark: the driver is let go, once (%s)' % calls); t0 = time.time()
    while time.time() - t0 < 3: say('red'); time.sleep(0.1)
    fact(len(calls) == 1 and not here(), 'and stays let go while a game asks for red with the lights Off')
    settings(level='on'); expect('lights On again: the driver is back, and red', 'red', 3, keep='red'); fact([c[0] for c in calls] == ['unbind', 'bind'], 'one bind, nothing more (%s)' % calls)
    put(R + '/ultra-screen-off', '1'); t0 = time.time(); seen = set()
    while here() and time.time() - t0 < 3: seen.add(pulse()); time.sleep(.002)
    fact(not here() and seen <= {'red', 'off', None}, 'the screen asleep: off (%s)' % sorted(map(str, seen))); time.sleep(.3); os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); expect('awake after a short sleep: red', 'red', 3, keep='red')
    fact([c[0] for c in calls] == ['unbind', 'bind'] * 2, 'going dark lets the driver go at once: it says off twice more, with its own clock stopped (%s)' % calls); del calls[2:]; time.sleep(.5); put(R + '/ultra-screen-off', '1'); put(BL + '/panel/brightness', '0'); t0 = time.time()
    while here() and time.time() - t0 < 9: time.sleep(.01)
    took = time.time() - t0; turns, _ = look(1.5, start=True); fact(not here() and took < .5 and turns > 300, 'asleep with the stick lights on: the driver is let go at once, not after ten seconds, and the blue light breathes (%.2f s, %d changes in 1.5 s)' % (took, turns))
    put(BL + '/panel/brightness', '120'); os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); expect('awake: the driver is back, and red', 'red', 3, keep='red'); fact(len(calls) == 4, 'let go once and taken back once (%s)' % calls); del calls[2:]
    settings(level='off'); t0 = time.time()
    while here() and time.time() - t0 < 16: time.sleep(0.1)
    took = time.time() - t0; fact(not here() and took > 9, 'Off: let go after ten seconds of dark (%.1f s)' % took); P.terminate(); P.wait(5)
    P = subprocess.Popen([sys.executable, BIN], env=env2); time.sleep(3); fact(not here() and len(calls) == 3, 'the service starts again while it is let go: it stays so')
    put(T + '/mode', 'cyan'); settings(level='on'); expect('and the middle button brings it back: cyan', 'cyan', 4); P.terminate(); P.wait(5)
    # 11. A HUNDRED TIMES IN A ROW: every time let go once and taken back once, the right light each time, the same program all along, nothing left behind
    calls.clear(); settings(level='off'); P = subprocess.Popen([sys.executable, BIN], env=dict(env2, ULTRA_LIGHTS_LET_GO='0.4')); wrong = []
    def until(f, secs):
        end = time.time() + secs
        while time.time() < end:
            if f(): return True
            time.sleep(0.01)
        return False
    def held(): return (len(os.listdir('/proc/%d/fd' % P.pid)), [l for l in open('/proc/%d/status' % P.pid) if l.startswith('VmRSS')][0].split()[1]) if os.path.isdir('/proc/%d/fd' % P.pid) else (0, 0)
    first = None; fast = {}
    for i in range(100):
        put(T + '/mode', 'off'); settings(level='off')
        if not until(lambda: not here(), 5): wrong.append('%d not let go' % i); break
        c = ('red', 'cyan', 'blue')[i % 3]; put(T + '/mode', c); settings(level='on')
        if not until(lambda: here() and pulse() == c, 5): wrong.append('%d not %s but %s' % (i, c, pulse())); break
        if i == 9: first = held()
    last = held(); seq = [c[0] for c in calls]
    fact(not wrong and seq == ['unbind', 'bind'] * 100, 'a hundred times off and on: let go and taken back once each, the right light every time (%d calls %s)' % (len(seq), wrong))
    fact(P.poll() is None and first and first[0] == last[0] and int(last[1]) - int(first[1]) < 1024, 'the same program still runs, no file left open, no memory kept (open files %s, memory %s to %s KB)' % (last[0], first and first[1], last[1])); P.terminate(); P.wait(5)
    # 12. A START OR A SLEEP IN THE MIDDLE OF IT: the service killed at any moment of letting go or taking back, or the screen put to sleep there, ends with the light the settings ask for
    bad = []
    for i in range(24):
        on = i % 2 == 0; settings(level='off' if on else 'on'); put(T + '/mode', 'off' if on else 'cyan'); P = subprocess.Popen([sys.executable, BIN], env=dict(env2, ULTRA_LIGHTS_LET_GO='0.4'))
        until((lambda: not here()) if on else (lambda: here() and pulse() == 'cyan'), 5); put(T + '/mode', 'cyan' if on else 'off'); settings(level='on' if on else 'off'); time.sleep(.05 + i * .045)
        P.kill(); P.wait(5); P = subprocess.Popen([sys.executable, BIN], env=dict(env2, ULTRA_LIGHTS_LET_GO='0.4'))
        if not until((lambda: here() and pulse() == 'cyan') if on else (lambda: not here()), 6): bad.append((i, 'on' if on else 'off', here(), pulse()))
        P.terminate(); P.wait(5)
    fact(not bad, 'killed in the middle and started again, 24 moments: the light the settings ask for each time (%s)' % bad); bad = []
    settings(level='on'); put(T + '/mode', 'cyan'); P = subprocess.Popen([sys.executable, BIN], env=dict(env2, ULTRA_LIGHTS_LET_GO='0.4')); until(lambda: here() and pulse() == 'cyan', 5)
    for i in range(24):
        put(R + '/ultra-screen-off', '1'); time.sleep(.3 + i * .05); os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done')
        if not until(lambda: here() and pulse() == 'cyan', 5): bad.append((i, 'awake', here(), pulse()))
    put(R + '/ultra-screen-off', '1'); dark = until(lambda: not here(), 5); fact(not bad and dark, 'put to sleep and woken in the middle, 24 moments: lit when awake, dark and let go asleep (%s)' % bad)
    os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); until(here, 5)
    # 13. THE KERNEL REFUSES to take the driver back for five seconds: the service goes on trying, calmly, and the light is there soon after the first one that works
    put(T + '/mode', 'off'); settings(level='off'); until(lambda: not here(), 5); refuse.set(); calls.clear(); put(T + '/mode', 'cyan'); settings(level='on'); time.sleep(5)
    tries = len(calls); fact(P.poll() is None and not here() and 3 <= tries <= 8, 'taking back is refused for five seconds: the service lives and tries about once a second (%d tries)' % tries)
    refuse.clear(); t0 = time.time(); back = until(lambda: here() and pulse() == 'cyan', 5); took = time.time() - t0; fact(back and took < 2.5 and P.poll() is None, 'the first one that works brings the light: cyan after %.1f s' % took)
    settings(level='off'); put(T + '/mode', 'off'); fact(until(lambda: not here(), 5), 'and Off lets it go again'); P.terminate(); P.wait(5); stop.set()
finally:
    if P.poll() is None: P.kill()
print('LIGHTS SERVICE TEST', 'PASSED' if not fails else 'FAILED (%d)' % fails)
sys.exit(1 if fails else 0)
