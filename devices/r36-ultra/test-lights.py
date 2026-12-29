#!/usr/bin/env python3
"""Checked-against: devices/r36-ultra/overlay/usr/local/bin/ultra-lights (the card's one lights service; the runtime repo's
ultra-lights.py is the same file) and the kernel driver's files (/sys/class/leds/joyled/pulse 0..9, joyled/brightness 0..255,
blue:status green:status red:charging 0/1). 17 Dec 2026.
THE LIGHTS SERVICE TEST: the real service run against a fake /sys/class/leds, battery, /run and backlight, spoken to on UDP as a
game would, its writes read back.
  python3 devices/r36-ultra/test-lights.py [SERVICE]      (SERVICE: default the overlay's ultra-lights)   exit 1 on any failure"""
import json, os, socket, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
BIN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'overlay/usr/local/bin/ultra-lights')
MODES = dict(off=0, red=1, yellow=2, green=3, cyan=4, blue=5, purple=6, white=7, heartbeat=8, rainbow=9)
NAME = {v: k for k, v in MODES.items()}
T = tempfile.mkdtemp(prefix='lights-test.')
L, B, R, BL = T + '/leds', T + '/battery/', T + '/run', T + '/backlight'
for d in ('joyled', 'blue:status', 'green:status', 'red:charging'): os.makedirs(L + '/' + d)
for d in (B, R, BL + '/panel'): os.makedirs(d, exist_ok=True)
def put(p, v):
    with open(p, 'w') as f: f.write(str(v))
def get(p):
    try: return open(p).read().strip()
    except OSError: return ''
put(L + '/joyled/pulse', ''); put(L + '/joyled/brightness', 'never written')   # (the driver takes a brightness as a colour)
put(BL + '/panel/brightness', '120')
for d in ('blue:status', 'green:status', 'red:charging'): put(L + '/' + d + '/brightness', '0')
def battery(status, cap): put(B + 'status', status); put(B + 'capacity', cap)
def settings(**lights): put(T + '/settings.json', json.dumps({'lights': lights}))
battery('Discharging', 70); settings(level='on')
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close()
env = dict(os.environ, ULTRA_LEDS_ROOT=L, ULTRA_BAT=B, ULTRA_RUN=R, ULTRA_BACKLIGHT=BL, ULTRA_LIGHTS_PORT=str(PORT),
           ULTRA_LIGHTS_FILE=T + '/mode', ULTRA_SETTINGS=T + '/settings.json', ULTRA_LIGHTS_BOOT='8')
env.pop('ULTRA_LEDS', None)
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
    # 5. the screen asleep: off, whatever a game asks; back when it wakes
    expect_file('awake: the blue light is off', L + '/blue:status/brightness', '0', 3)
    put(R + '/ultra-screen-off', '120'); expect('screen asleep (mark): off even while a game asks red', 'off', 3, keep='red'); expect_file('asleep: the blue light says so (28 Dec 2026)', L + '/blue:status/brightness', '1', 3)
    battery('Charging', 60); expect_file('asleep on the charger: the red one too', L + '/red:charging/brightness', '1', 3); expect_file('beside the blue one', L + '/blue:status/brightness', '1', 1); battery('Discharging', 70)
    settings(level='off'); expect_file('asleep with all lights turned off in Settings: blue all the same', L + '/blue:status/brightness', '1', 7); time.sleep(6); expect_file('and it stays', L + '/blue:status/brightness', '1', 1); settings(level='on')
    os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); expect('screen awake: the game\'s red again', 'red', 3, keep='red')
    put(BL + '/panel/brightness', '0'); expect('backlight at 0: off', 'off', 3, keep='red')
    put(BL + '/panel/brightness', '120'); expect('backlight back', 'red', 3, keep='red'); expect_file('awake: the blue light is off again', L + '/blue:status/brightness', '0', 3)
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
    ok = all(get(L + '/' + d + '/brightness') == '0' for d in ('blue:status', 'green:status', 'red:charging')); print('ok  ' if ok else 'FAIL', 'stopped: every status light off'); fails += not ok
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
    def fact(c, what):
        global fails; print('ok  ' if c else 'FAIL', what); fails += not c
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
    put(R + '/ultra-screen-off', '1'); expect('the screen asleep: off', 'off', 3, keep='red'); os.rename(R + '/ultra-screen-off', R + '/ultra-screen-off.done'); expect('awake after a short sleep: red', 'red', 3, keep='red')
    fact(len(calls) == 2, 'a short dark moment lets nothing go'); settings(level='off'); t0 = time.time()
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
