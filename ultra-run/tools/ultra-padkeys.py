#!/usr/bin/python3
"""Turns the R36 Ultra's buttons and sticks into keyboard keys, so games that read a keyboard just work.

Checked-against: the image's r36u-joyd (now disabled) made a mouse pointer from the sticks and clashed with the
kernel controller driver; the browser's own controller layer drops D-pad left/right and flickers held buttons.
The four face buttons go by their place (28 Dec 2026, ultra_padkind.mjs): bottom (printed B) = Enter (choose); right (printed A) and three back buttons = space (back, handbrake); left (printed Y) = s (brake); top (printed X) = r (reset).
Far left back button = x (clutch only); left stick click = r;
D-pad left/right = arrows (steer), D-pad up/down = PageUp/PageDown (menus only, never throttle);
volume keys change the speaker level;
SELECT = c, START = Escape, left stick = left/right arrows, SELECT+START held one second = Home (back to menu).
Right stick up/down is the throttle and the brake, the left stick left/right is the steering. A game that asks for it
gets the sticks' travel, so pedals and steering are progressive: it opens http://127.0.0.1:8081/ (ultra-shim.js does this
for BLACKLINE) and is sent "gas brake steer" (gas and brake 0 to 1, steer -1 left to 1 right) whenever a stick moves.
While no game has that open, the sticks are keys: right stick up = w, down = s; left stick = left/right arrows.
(The D-pad's left/right stay arrows either way: digital steering, and moving the highlight on menus.)
"""
import os, struct, fcntl, select, socket, time, glob, subprocess

def find_pad():
    for p in sorted(glob.glob('/sys/class/input/event*/device/name')):
        if open(p).read().strip() == 'retrogame_joypad':
            return '/dev/input/' + p.split('/')[4]
    return None

K = dict(ESC=1, X=45, W=17, R=19, S=31, C=46, SPACE=57, HOME=102, LEFT=105, RIGHT=106, ENTER=28, PGUP=104, PGDN=109)
# Each button sends one or more keys. The far left back button (L1, 0x136) is the clutch (x); the other three are the handbrake.
# (0x131 choose, 0x130 back, 0x133 second, 0x134 third: jobs. PLACE turns what the pad sends into them, where it is read)
PLACE = {0x130: 0x131, 0x131: 0x130, 0x134: 0x133, 0x133: 0x134}
MAP = {0x131: ['ENTER'], 0x130: ['SPACE'], 0x133: ['S'], 0x134: ['R'],
       0x137: ['SPACE'], 0x136: ['X'], 0x139: ['SPACE'], 0x138: ['SPACE'], 0x13d: ['R'],
       0x13a: ['C'], 0x13b: ['ESC'], 0x220: ['PGUP'], 0x221: ['PGDN'], 0x222: ['LEFT'], 0x223: ['RIGHT']}
# The player's button layout (Settings > Controls, ultra_settings.mjs buttonTarget: map, then the A/B and X/Y swaps), read
# again whenever the settings file changes, so a browser game sees the same remapped pad as an ultra-run game.
SETTINGS = os.environ.get('ULTRA_SETTINGS', '/opt/ultra-run/state/settings.json')
CODE = {'A': 0x131, 'B': 0x130, 'X': 0x133, 'Y': 0x134, 'L1': 0x136, 'R1': 0x137, 'L2': 0x138, 'R2': 0x139, 'L3': 0x13d,
        'SELECT': 0x13a, 'START': 0x13b, 'UP': 0x220, 'DOWN': 0x221, 'LEFT': 0x222, 'RIGHT': 0x223}
NAME = {v: k for k, v in CODE.items()}
layout = {}; layout_at = 0; layout_seen = None; down_keys = {}
def read_layout():
    global layout, layout_at, layout_seen
    if time.time() < layout_at: return
    layout_at = time.time() + 2
    try: m = os.stat(SETTINGS).st_mtime
    except OSError: m = None
    if m == layout_seen: return
    layout_seen = m
    try: import json; c = json.load(open(SETTINGS)).get('controls') or {}; layout = c.get('global') or {}; layout = layout if c.get('by') == 'place' else by_place(layout)
    except (OSError, ValueError): layout = {}
def by_place(c):   # a layout kept by the printed letters, as ultra_padkind.mjs byPlace carries it over: each finger finds what it chose, the rest takes the standard
    out = {}
    for b, m in (c.get('map') or {}).items():
        if not m or m == b: continue
        if c.get('swapAB'): m = {'A': 'B', 'B': 'A'}.get(m, m)
        if c.get('swapXY'): m = {'X': 'Y', 'Y': 'X'}.get(m, m)
        out[{'A': 'B', 'B': 'A', 'X': 'Y', 'Y': 'X'}.get(b, b)] = m
    return {'map': out}
def target(code):
    b = NAME.get(code)
    if not b: return code
    t = (layout.get('map') or {}).get(b) or b
    if layout.get('swapAB'): t = {'A': 'B', 'B': 'A'}.get(t, t)
    if layout.get('swapXY'): t = {'X': 'Y', 'Y': 'X'}.get(t, t)
    return None if t == 'NONE' else CODE.get(t, code)

while not (dev := find_pad()): time.sleep(1)
pad = os.open(dev, os.O_RDONLY)
vol = None
for p in glob.glob('/sys/class/input/event*/device/name'):
    if open(p).read().strip() == 'adc-keys': vol = os.open('/dev/input/' + p.split('/')[4], os.O_RDONLY)
# Volume: the level is kept across restarts in VOL_FILE, and every change is shown on screen by the volume bar
# (ultra-volume-ui reads percentages from VOL_FIFO; if it is not running the write is skipped).
VOL_FILE, VOL_FIFO = '/var/lib/ultra-volume', '/run/user/0/ultra-volume.fifo'
try: level = max(0, min(255, int(open(VOL_FILE).read())))
except (OSError, ValueError): level = 200
vol_dir = 0; vol_next = 0
def set_volume(step):
    global level
    level = max(0, min(255, level + step))
    subprocess.run(['amixer', '-c', '0', 'cset', 'name=Master Playback Volume', f'{level},{level}'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        fd = os.open(VOL_FIFO, os.O_WRONLY | os.O_NONBLOCK); os.write(fd, b'%d\n' % round(level * 100 / 255)); os.close(fd)
    except OSError: pass
    try: open(VOL_FILE, 'w').write(str(level))
    except OSError: pass
set_volume(0)
lo, hi = struct.unpack('6i', fcntl.ioctl(pad, 0x80184540, bytes(24)))[1:3]   # EVIOCGABS(ABS_X): value, min, max, ...
mid, span = (lo + hi) / 2, max(1, (hi - lo) / 2)

ui = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
fcntl.ioctl(ui, 0x40045564, 1)                       # UI_SET_EVBIT EV_KEY
for code in K.values(): fcntl.ioctl(ui, 0x40045565, code)   # UI_SET_KEYBIT
fcntl.ioctl(ui, 0x405c5503, struct.pack('HHHH80sI', 0x06, 0x1, 0x1, 1, b'Ultra buttons as keys', 0))   # UI_DEV_SETUP
fcntl.ioctl(ui, 0x5501)                              # UI_DEV_CREATE

state = {}
def key(name, on):
    if state.get(name, 0) == on: return
    state[name] = on
    now = time.time(); s, us = int(now), int(now % 1 * 1e6)
    os.write(ui, struct.pack('qqHHi', s, us, 1, K[name], on) + struct.pack('qqHHi', s, us, 0, 0, 0))

RY = 4   # right stick up/down (ABS_RY)
held = {}; stick = 0; both_since = 0; refs = {}
def press(name, src, on):
    refs.setdefault(name, set())
    (refs[name].add if on else refs[name].discard)(src)
    key(name, 1 if refs[name] else 0)

# The right stick: its travel goes to every game that has the stream open, otherwise it is the w and s keys.
srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(('127.0.0.1', 8081)); srv.listen(4); srv.setblocking(False)
asking = []; games = []; ry = 0.0; lx = 0.0; rstick = 0; told = None; beat = 0
# How far each stick really travels. The pad reports a range of -1800 to 1800 but this unit's sticks stop short of it
# (measured 9 Dec: a full throttle push read 74 %, full left 70 %, full right 91 %), so a full push never gave a full
# pedal. The furthest reading seen in each direction is kept in REACH_FILE and a full push is 90 % of that
# (his own full pushes on the throttle varied from 74 to 78 %, so 95 % left some of them short).
REACH_FILE = '/var/lib/ultra-stick-reach'
peak = {'up': 0.0, 'down': 0.0, 'left': 0.0, 'right': 0.0}; last3 = {RY: [0.0] * 3, 0: [0.0] * 3}; reach_saved = 0; reach_dirty = False
try:
    for line in open(REACH_FILE):
        k, v = line.split('=')
        if k.strip() in peak: peak[k.strip()] = max(0.0, min(1.0, float(v)))
except (OSError, ValueError): pass
def learn(code, v):
    # a reading counts once three in a row have reached it, so one stray spike teaches nothing
    global reach_dirty
    h = last3[code]; h.pop(0); h.append(v)
    if not (min(h) > 0 or max(h) < 0): return
    d = ('down' if v > 0 else 'up') if code == RY else ('right' if v > 0 else 'left')
    far = min(1.0, min(abs(x) for x in h))
    if far > peak[d] + 0.01:
        peak[d] = far; reach_dirty = True
def keep_reach():
    # written at most once every 5 s, from the main loop
    global reach_saved, reach_dirty
    if reach_dirty and time.time() > reach_saved:
        reach_saved = time.time() + 5; reach_dirty = False
        try: open(REACH_FILE, 'w').write(''.join('%s=%.3f\n' % kv for kv in peak.items()))
        except OSError: pass
def full(d):
    return min(0.92, 0.90 * peak[d]) if peak[d] >= 0.5 else 0.92
def pedals():
    # stick travel to pedal travel: nothing in the first 12 % (the stick's slack at rest), all of it by the stick's
    # real reach; steering: nothing in the first 8 %, full lock by the real reach, in proportion between
    steer = max(0.0, min(1.0, (abs(lx) - 0.08) / (full('right' if lx > 0 else 'left') - 0.08)))
    return (round(max(0.0, min(1.0, (-ry - 0.12) / (full('up') - 0.12))), 2), round(max(0.0, min(1.0, (ry - 0.12) / (full('down') - 0.12))), 2), round(steer if lx > 0 else -steer, 3))
def stick_keys():
    global rstick
    if games: rstick = 0
    else: rstick = -1 if ry < -0.4 else 1 if ry > 0.4 else 0 if abs(ry) < 0.25 else rstick
    press('W', 'rstick', rstick < 0); press('S', 'rstick', rstick > 0)
def lstick_keys():
    global stick
    if games: want = 0
    else: want = -1 if lx < -0.45 else 1 if lx > 0.45 else 0 if abs(lx) < 0.3 else stick
    if want != stick:
        stick = want
        press('LEFT', 'stick', stick < 0); press('RIGHT', 'stick', stick > 0)
def send(c, data):
    try: c.send(data)
    except BlockingIOError: pass      # a game that is not reading just misses this update
    except OSError: gone(c)
def gone(c):
    for group in (asking, games):
        if c in group: group.remove(c)
    c.close(); stick_keys(); lstick_keys()
def tell(again=False):
    global told
    now = pedals()
    if now == told and not again: return
    told = now
    for c in games[:]: send(c, b'data: %.2f %.2f %.3f\n\n' % now)

while True:
    r, _, _ = select.select([pad, srv] + ([vol] if vol else []) + asking + games, [], [], 0.1)
    keep_reach(); read_layout()
    if srv in r:
        c, _ = srv.accept(); c.setblocking(False); asking.append(c)
    for c in [c for c in r if c in asking or c in games]:
        try: data = c.recv(4096)
        except BlockingIOError: continue
        except OSError: data = b''
        if not data: gone(c)
        elif c in asking:   # the game's request has arrived: answer it and keep the line open
            asking.remove(c); games.append(c)
            send(c, b'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\n\r\nretry: 1000\n\n')
            stick_keys(); lstick_keys(); tell(again=True)
    if games and time.time() > beat:   # an empty line every 2 s shows up a game that has gone away
        beat = time.time() + 2
        for c in games[:]: send(c, b':\n\n')
    if vol in r:
        vd = os.read(vol, 24 * 16)
        for i in range(0, len(vd) - 23, 24):
            _, _, typ, code, val = struct.unpack('qqHHi', vd[i:i + 24])
            if typ == 1 and code in (0x72, 0x73):
                vol_dir = (12 if code == 0x73 else -12) if val else 0
                if val == 1: set_volume(vol_dir); vol_next = time.time() + 0.35
    if vol_dir and time.time() > vol_next: set_volume(vol_dir); vol_next = time.time() + 0.12
    if pad in r:
        data = os.read(pad, 24 * 32)
        for i in range(0, len(data) - 23, 24):
            _, _, typ, code, val = struct.unpack('qqHHi', data[i:i + 24])
            if typ == 1 and val != 2:
                code = PLACE.get(code, code); held[code] = val
                if val: down_keys[code] = MAP.get(target(code), ()) if target(code) is not None else ()
                for name in (down_keys.get(code, ()) if val else down_keys.pop(code, MAP.get(code, ()))): press(name, code, val)
            elif typ == 3 and code == RY:
                ry = (val - mid) / span; learn(RY, ry)
                if games: tell()
                else: stick_keys()
            elif typ == 3 and code == 0:
                lx = (val - mid) / span; learn(0, lx)
                if games: tell()
                else: lstick_keys()
    if held.get(0x13a) and held.get(0x13b):
        if not both_since: both_since = time.time()
        elif time.time() - both_since > 1 and both_since > 0:
            key('HOME', 1); key('HOME', 0); both_since = -1
    else: both_since = 0
