#!/usr/bin/env python3
"""Checked-against: overlay/usr/local/lib/r36/sleep-light.py, devices/r36-ultra/ultra-lamp.c, the kernel's /sys/class/gpio (export makes gpioN with "in" or "out" in direction and 0 or 1 in value; direction takes in, out, low, high).
THE R36S'S SLEEPING LIGHT, run for real against made-up files that answer as the kernel's: no R36S was used (29 Dec 2026). The pulses are read by looking at the pin's file as fast as this program can. The program that makes them is
built here from ultra-lamp.c (gcc), with an ordinary turn, because only a console's root is given the real-time one.   python3 devices/r36s/test-sleep-light.py    exit 1 on any failure"""
import filecmp, os, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); BIN = HERE + '/overlay/usr/local/lib/r36/sleep-light.py'; SRC = HERE + '/../r36-ultra/ultra-lamp.c'
T = tempfile.mkdtemp(prefix='sleep-light.'); fails = 0
def put(p, v):
    with open(p, 'w') as f: f.write(str(v))
def get(p):
    try:
        with open(p) as f: return f.read().strip()
    except OSError: return ''
def lit(p):
    try: fd = os.open(p, os.O_RDONLY)
    except OSError: return False
    v = os.read(fd, 1) == b'1'; os.close(fd); return v
def fact(c, what):
    global fails; print('ok  ' if c else 'FAIL', what, flush=True); fails += not c
for name, turn in (('lamp', '0'), ('refused', '-1')): subprocess.run(['gcc', '-O2', '-Wall', '-Wno-unused-function', '-DTURN()=' + turn, '-o', T + '/' + name, SRC, '-lm'], check=True)
class Console:
    """a made-up console: board name, screen, charger, and a kernel for one pin. BASE: the number the first bank begins at. FIRST: how the pin is found. BUSY: somebody else has it. STUCK: it cannot be switched"""
    def __init__(s, model, first=('in', '0'), base=0, busy=False, lamp='lamp', stuck=False, banks=True):
        s.r = tempfile.mkdtemp(dir=T); s.g = s.r + '/sys/class/gpio'; s.num = str(base + 17); s.pin = s.g + '/gpio' + s.num; s.log = []; s.state = list(first); s.end = False; s.busy = busy; s.stuck = stuck; s.word = ''
        for d in ('/proc/device-tree', '/run', '/sys/class/backlight/panel', '/sys/class/power_supply/battery', '/sys/class/power_supply/rk817-charger', '/sys/class/gpio'): os.makedirs(s.r + d)
        if model is not None: put(s.r + '/proc/device-tree/model', model + '\0')
        for i, b in enumerate((base, base + 32)) if banks else (): os.makedirs(s.g + '/gpiochip%d' % b); put(s.g + '/gpiochip%d/base' % b, b); put(s.g + '/gpiochip%d/label' % b, 'gpio%d' % i)
        put(s.g + '/unexport', '')
        if busy: os.makedirs(s.g + '/export')   # (a write is refused, as the kernel refuses a pin that is taken)
        else: put(s.g + '/export', '')
        s.screen(120); s.charger(0); put(s.r + '/sys/class/power_supply/battery/status', 'Discharging'); put(s.r + '/run/r36-menu-up', '1')
        threading.Thread(target=s.kernel, daemon=True).start(); s.env = dict(os.environ, R36_SLEEP_LIGHT_ROOT=s.r, R36_SLEEP_LIGHT_LAMP=T + '/' + lamp); s.start()
    def turned(s):   # (a word was written into direction)
        v = get(s.pin + '/direction')
        if not v or v == s.word: return
        s.word = v; s.log.append(v); s.state = ['in', '0'] if v == 'in' else ['out', '0' if v == 'low' else '1']
        if v != 'in' and not s.stuck: put(s.pin + '/value', s.state[1])
    def kernel(s):
        while not s.end:
            v = '' if s.busy else get(s.g + '/export')
            if v: put(s.g + '/export', ''); s.log.append('export ' + v)
            if v == s.num and not os.path.isdir(s.pin):
                d = s.pin + '.new'; os.makedirs(d); put(d + '/value', s.state[1]); put(d + '/direction', s.state[0]); s.word = s.state[0]
                if s.stuck: os.chmod(d + '/value', 0o444)
                os.rename(d, s.pin)
            s.turned(); v = get(s.g + '/unexport')
            if v: s.turned(); put(s.g + '/unexport', ''); s.log.append('unexport ' + v)
            if v == s.num and os.path.isdir(s.pin):
                if s.state[0] == 'out': s.state[1] = get(s.pin + '/value')
                os.rename(s.pin, tempfile.mkdtemp(dir=T) + '/gone')
            time.sleep(0.002)
    def start(s): s.p = subprocess.Popen([sys.executable, '-I', '-B', BIN], env=s.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    def screen(s, v): put(s.r + '/sys/class/backlight/panel/brightness', v)
    def charger(s, v): put(s.r + '/sys/class/power_supply/rk817-charger/online', v)
    def look(s, secs):
        """(changes, [share of each quarter second it was on], pulses a second)"""
        rows = []; t0 = time.perf_counter()
        while (t := time.perf_counter() - t0) < secs: rows.append((t, lit(s.pin + '/value')))
        n = sum(1 for a, b in zip(rows, rows[1:]) if a[1] != b[1]); q = [[0, 0] for _ in range(int(secs * 4) + 1)]
        for t, v in rows: q[int(t * 4)][0] += v; q[int(t * 4)][1] += 1
        return n, [round(a / b, 2) for a, b in q if b > 20], round(n / 2 / secs)
    def until(s, f, secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            if f(): return round(time.time() - t0, 2)
            time.sleep(0.005)
        return 99
    def given(s): return not os.path.isdir(s.pin) and not os.path.exists(s.r + '/run/r36-sleep-light.json')
    def lamps(s): return [d for d in os.listdir('/proc') if d.isdigit() and s.pin in get('/proc/%s/cmdline' % d) and get('/proc/%s/stat' % d).rsplit(')', 1)[-1].split()[:1] != ['Z']]
    def stop(s):
        if s.p.poll() is None: s.p.terminate()
        out = s.p.communicate(timeout=5)[0]; time.sleep(0.05); s.end = True; return out

# 1. another board: nothing is touched. The same pin switches between the two sticks on the "sauce" boards
for m in ('Sauce R36s Panel4', 'Game Console R36S Panel1', 'Game Console R36S Panel4 Type2', 'Clone R36s Type 3 Panel1', 'Clone R36s Type 4', 'AISLPC K36S', 'XiFan R36Pro', None):
    c = Console(m); c.screen(0); code = c.p.wait(5); time.sleep(.1); out = c.stop(); fact(code == 0 and not c.log and 'left alone' in out, 'board %s: left alone, and the program is gone (%s)' % (m, out.strip()))
c = Console('Clone R36s Type 2 With Amplifier', banks=False); c.screen(0); code = c.p.wait(5); out = c.stop(); fact(code == 0 and not c.log, 'type 2 on a kernel that names no pins: left alone too (%s)' % out.strip())
# 2. asleep with no charger: it fades up and down. Awake, with the charger in, before the menu was ever up: not touched
c = Console('Clone R36s Type 2 With Amplifier'); time.sleep(2.5); fact(c.p.poll() is None and not c.log, 'type 2, awake: nothing is touched')
def turns(): return sum(int(x.split()[1]) for x in open('/proc/%d/status' % c.p.pid) if 'ctxt_switches' in x)
a = turns(); time.sleep(6); b = turns(); fact(b - a <= 12, 'awake it wakes %d times in six seconds' % (b - a))
os.rename(c.r + '/run/r36-menu-up', c.r + '/run/away'); c.screen(0); time.sleep(3); fact(not c.log, 'dark while the console starts: nothing'); os.rename(c.r + '/run/away', c.r + '/run/r36-menu-up')
t = c.until(lambda: c.lamps(), 4); n, parts, rate = c.look(6); fact(t < 3 and n > 1500 and max(parts) > .85 and min(parts) < .08 and 200 < rate < 300, 'asleep: it fades (%d changes in 6 s, %d pulses a second, the share of each quarter second: %s)' % (n, rate, parts))
fact(max(abs(y - x) for x, y in zip(parts, parts[1:])) < .3, 'softly: no quarter second differs from the one before by a third')
c.charger(1); t = c.until(lambda: c.given() and not c.lamps(), 3); fact(t <= .75 and c.state == ['in', '0'], 'a charger goes in: it stops and the pin is what it was (after %.2f s; a console is told at once, these files tell nobody). %s' % (t, c.log[-2:]))
time.sleep(1.5); fact(c.given() and len(c.log) == 4, 'and is left alone as long as it is in (%s)' % c.log); c.charger(0); t = c.until(lambda: c.lamps(), 3); n, _, rate = c.look(1.5); fact(t <= .75 and n > 300, 'it is pulled out: it fades again (after %.2f s)' % t)
c.screen(120); t = c.until(lambda: c.given() and not c.lamps(), 3); fact(t <= .75 and c.state == ['in', '0'], 'awake: out, and the pin is what it was (after %.2f s)' % t); c.screen(0); c.until(lambda: c.lamps(), 3); c.look(.5); out = c.stop(); fact(c.given() and not c.lamps() and c.state == ['in', '0'] and not out, 'stopped while it fades: the same')
c = Console('Clone R36s Type 2 With Amplifier'); c.charger(1); c.screen(0); time.sleep(3); fact(not c.log, 'asleep on its charger from the start: the light is not touched at all'); c.stop()
# 3. a pin that was found lit is lit again; a bank that begins at another number
c = Console('Clone R36s Type 2 Without Amplifier', first=('out', '1'), base=512); c.screen(0); c.until(lambda: c.lamps(), 4); n, _, _ = c.look(1); c.screen(120); c.until(c.given, 3); time.sleep(.05); fact(n > 200 and c.state == ['out', '1'] and c.log[0] == 'export 529', 'a pin that was on before is on again after it (%s)' % c.log); c.stop()
# 4. killed while it fades: the pulses end, and the next start gives the pin back as it was
c = Console('Clone R36s Type 2 Stick B4 With Amplifier', first=('out', '1')); c.screen(0); c.until(lambda: c.lamps(), 4); c.look(.5); c.p.kill(); c.p.communicate(); t = c.until(lambda: not c.lamps(), 2); fact(t < .5, 'killed: the program that makes the pulses ends too (after %.2f s)' % t); c.screen(120); c.start(); t = c.until(c.given, 3); time.sleep(.05); fact(t < 2 and c.state == ['out', '1'], 'and the next start gives the pin back as it was found'); c.stop()
# 5. it cannot be made: said once, the light left alone, no trying again and again, and at the next sleep one more try
for what, k in (('somebody else has the pin', dict(busy=True)), ('the program for the pulses is not there', dict(lamp='none')), ('its real-time turn is refused', dict(lamp='refused')), ('the pin cannot be switched', dict(stuck=True))):
    if k.get('stuck') and os.geteuid() == 0: print('--   (not as root: %s)' % what); continue
    c = Console('Clone R36s Type 2 With Amplifier', **k); c.screen(0); time.sleep(4); m = len(c.log); time.sleep(2); alive = c.p.poll() is None; still = len(c.log) == m; c.screen(120); time.sleep(2.6); c.screen(0); time.sleep(3); out = c.stop()
    fact(alive and still and c.given() and c.state == ['in', '0'] and out.count('left alone') == 2, '%s: left alone, once for each of two sleeps (%s)' % (what, ' | '.join(x[:140] for x in out.strip().split('\n'))))
fact(filecmp.cmp(HERE + '/overlay/usr/local/bin/ultra-lamp', HERE + '/../r36-ultra/overlay/usr/local/bin/ultra-lamp', False), "the program that makes the pulses is the R36 Ultra's own, byte for byte")
print('SLEEP LIGHT TEST', 'PASSED' if not fails else 'FAILED (%d)' % fails); sys.exit(1 if fails else 0)
