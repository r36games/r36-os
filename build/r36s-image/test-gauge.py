#!/usr/bin/python3
# Checked-against: gauge.py, rk817_charger.c (a full charge sets the counter to 100 %, after 30 minutes off the voltage sets it). 25 Dec 2026.   python3 test-gauge.py
import json, os, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(H, 'overlay/usr/local/lib/r36')); sys.dont_write_bytecode = True; T = tempfile.mkdtemp(); os.environ['R36_BOOT'] = T
import gauge as g
g.R = T; bad = 0
def ok(c, n):
    global bad
    print(('ok   ' if c else 'FAIL ') + n); bad |= not c
def volt(p):   # the factory's curve the other way round
    return next(b + (a - b) * (p - q) / (x - q) for (a, x), (b, q) in zip(g.REST, g.REST[1:]) if q <= p <= x)

# 1. what a voltage can mean
worst = 0
for true in range(0, 101):
    for res in (.05, .12, .2, .3, .4):
        for ua in (-900000, -640000, -380000, -145000, 0, 300000, 600000):
            mv = int((volt(true) + ua * res) / 1000); lo, hi = g.band(mv, ua); worst = max(worst, lo - true, true - hi)
ok(worst <= 1, 'a cell with any resistance from 50 to 400 milliohm at any load: the truth is always inside the band')
b = g.Book({'est': 45, 'ohm': .2}); b.start(3750, -400000, 45); s = [b.step(t * 10, 3500, -700000) for t in range(7)]; ok(min(s) >= 44, 'a minute under 3.52 V in a game: %.1f %%, no 15 %%' % s[-1])
b = g.Book({'est': 60, 'ohm': .2}); b.start(3850, -400000, 60); [b.step(t * 10, 3850 if t % 5 else 3300, -400000) for t in range(300)]; ok(b.est > 40, 'single low readings change nothing: %.0f %%' % b.est)

# 2. a whole battery, used and charged in a computer: a cell with its own true charge, resistance and size; the console never sees the truth
class Cell:
    def __init__(s, size, res, p): s.size, s.res, s.p, s.t = size, res, p, 0.
    def go(s, ma, dt=10): s.p = min(100, max(0, s.p + ma * dt / 3600 / s.size * 100)); s.t += dt; return (volt(s.p) + ma * 1000 * s.res) / 1000
def down(c, b, load=lambda i: -720 if i // 90 % 2 else -380):
    i = 0; last = b.shown; fast = 0; off = 0
    while True:
        ma = load(i); mv = c.go(ma)
        if mv < 3350: return fast, off, c.t
        x = b.step(c.t, mv, ma * 1000); fast = max(fast, abs(x - last)); off = max(off, abs(x - c.p)); last = x; i += 1
def up(c, b):
    last = b.shown; fast = 0; hold = 0
    while hold < 400:
        ma = min(500, max(0, (4200000 - volt(c.p)) / c.res / 1000)); full = c.p >= 99.9 or ma < 60; mv = c.go(0 if full else ma); hold += full; x = b.step(c.t, mv, 0 if full else ma * 1000, 'Full' if full else 'Charging'); fast = max(fast, abs(x - last)); last = x
    return fast
for size, res, name in ((3124, .17, 'a new battery'), (3124, .36, "a new battery with thin leads (one tester's)"), (1900, .3, 'a worn battery, 1,900 of 3,124 mAh')):
    c = Cell(size, res, 95); b = g.Book(); b.start(int((volt(95) - 145000 * res) / 1000), -145000, 8); f1, o1, _ = down(c, b); a1 = b.shown; true = c.p; u = up(c, b); f2, o2, _ = down(c, b)
    ok(max(f1, f2, u) <= .334, name + ': two times down and once up, never over a point in 30 s (%.2f in 10 s)' % max(f1, f2, u))
    ok(b.full and abs(b.full - size) <= size * .08, name + ': measured by itself on the way from full to empty: %d mAh, truly %d' % (b.full or 0, size))
    ok(b.ohm and abs(b.ohm - res) < .03, name + ': resistance %d milliohm, truly %d' % (b.ohm * 1000, res * 1000))
    ok(abs(b.shown - c.p) <= 6, name + ': as it goes off the number says %.0f %%, truly %.0f (off by %.0f at most on the way)' % (b.shown, c.p, o2))
    u = up(c, b); ok(b.shown >= 99.99, name + ': full again says 100'); o3 = down(c, b)[1]; ok(o3 <= 8, name + ': the evening after it is measured: off by %.0f points at most' % o3)
c = Cell(2400, .25, 84); b = g.Book({'est': 70, 'ohm': .25}); b.start(int(volt(84) / 1000), 0, 70); [b.step(c.t, c.go(-5), -5000, 'Not charging') for i in range(70)]; down(c, b); ok(b.full and abs(b.full - 2400) < 200, 'smart charging, held at 84 %% and never full: measured all the same, %d mAh, truly 2400' % (b.full or 0))
b = g.Book({'est': 98}); b.start(4150, 300000, 98); [b.step(t * 10, 4180, 300000, 'Charging') for t in range(400)]; ok(b.shown <= 99, 'never 100 without the charger saying full')
b = g.Book({'est': 50}); b.start(3830, 0, 50); b.step(0, 3830, -5000); x = b.step(8 * 3600, 3820, -5000, '', -200); ok(abs(x - 43.6) < 1, 'eight hours asleep: what the chip counted is taken, and at once: %.1f %%' % x); x = b.step(9 * 3600, 3820, -5000, '', 90000); ok(abs(x - 43.6) < 1, 'a count that cannot be is not')

# 3. in the console: the chip, the first look, the file, the kept numbers
class P:
    def __init__(s, mv, ua, pct, deaf=False): s.r = {g.FCC: 3124 & 255, g.FCC + 1: 3124 >> 8, g.FCC + 2: 0}; s.deaf = deaf; s.n = 0; s.b = [mv, pct, 'Discharging']; s.ua = ua
    def read(s, a): return s.r.get(a, 0)
    def write_run(s, a, b):
        s.n += 1
        for i, v in enumerate(b):
            s.r[a + i] = v
            if not s.deaf: s.r[a + 4 + i] = v
        if not s.deaf: s.b[1] = round(int.from_bytes(b, 'big') / 3600 * 172 / 1000 / 3124 * 100)
        return True
    def battery(s): return tuple(s.b)
    def current(s): return s.ua
said = []
def say(m, **k): said.append(m)
def look(mv, ua, pct, who='0a1b2c3d4e5f6071', new=False, **k):
    for f in (g.FIRST,) + ((g.WHO, g.KEEP) if new else ()):
        if os.path.exists(T + f): os.unlink(T + f)
    os.makedirs(T + '/run', exist_ok=True); os.makedirs(T + '/proc/device-tree', exist_ok=True); open(T + g.WAIT, 'w').close(); open(T + '/proc/device-tree/serial-number', 'w').write(who + '\0'); del said[:]
    p = P(mv, ua, pct, **k); x = g.first(p, 8.2, say); return x, p, json.load(open(T + g.FIRST))
ok(g.counter(3124, 1) == 3124 * 3600 // 172 * 1000 and g.counter(3124, 1) < 1 << 31, 'the counter is worked out as the driver does')
x, c, f = look(4081, -145340, 8, new=True); ok(x == 94 and f == {'pct': 94, 'until': 18.2} and c.b[1] in (93, 94) and not os.path.exists(T + g.WAIT), 'the second Ultra at its first start: 8 %% becomes %s %% before the menu shows a number, in the chip too' % x)
ok(g.first(c, 60, say) is None and c.n == 1, 'one look in a start, also when r36-keys starts again')
now = 20.; last = 94
for i in range(120): now += 10; g.tick(now, c, 3974, c.b[1], -534060, '', say)
k = json.load(open(T + g.KEEP)); r = json.load(open(T + g.NOW)); ok(88 <= c.b[1] <= 91 and abs(k['est'] - c.b[1]) <= 1.5 and r['pct'] <= 94 and r['measured'] is False, 'twenty minutes in the menu: %d %% in the chip, kept on the card, told in %s' % (c.b[1], g.NOW))
c.b[1] = 100; g.tick(now + 10, c, 3974, 100, -534060, '', say); ok(c.b[1] < 92, 'the driver jumps to 100: put back at the next look')
x, c, f = look(4030, -145000, 97); ok(abs(c.b[1] - k['est']) <= 1.5 and 'last time' in said[0], 'off for a night, the driver guesses 97 from its own curve: the number of the last time stays (%d %%)' % c.b[1])
x, c, f = look(3700, -145000, 60); ok(35 >= c.b[1] >= 25 and 'while off' in said[0], 'emptied while off: %d %% from the voltage' % c.b[1])
x, c, f = look(3974, -145000, 60, who='ffeeddccbbaa9988'); ok(70 <= c.b[1] <= 80, 'the card in another console: begun from the voltage, %d %%' % c.b[1]); ok(not any(w in ''.join(said) + open(T + g.WHO).read() + open(T + g.NOW).read() + (open(T + g.KEEP).read() if os.path.exists(T + g.KEEP) else '') for w in ('ffeeddccbbaa9988', '0a1b2c3d4e5f6071')), 'the number of the chip is not kept or said')
x, c, f = look(3420, -145000, 2, new=True); ok(c.b[1] <= 5, 'a battery that is nearly empty is still called so on a new console: %d %%' % c.b[1])
x, c, f = look(4081, -145340, 8, new=True, deaf=True); ok(x is None and f['pct'] is None and 'could not' in said[0], 'a chip that does not take it: its own number, and said so')
x, c, f = look(None, None, None, new=True); ok(x is None and f['pct'] is None and not os.path.exists(T + g.WAIT), 'no reading at all: the menu is let go')
open(T + '/r36-gauge-off', 'w').close(); x, c, f = look(4081, -145340, 8, new=True); y = g.tick(99, c, 4081, 8, -145340, '', say); ok(x is None and y is None and c.n == 0, 'switched off by the file on BOOT'); os.unlink(T + '/r36-gauge-off')
g.S['book'] = None; c = P(3900, -300000, 60); ok(g.tick(500, c, 3900, 60, -300000, '', say) is not None or c.n == 0, 'r36-keys started again in the middle: goes on')
for f, w in ((g.KEEP, '{'), (g.KEEP, '[]'), (g.KEEP, '{"id": 1, "est": "x"}')): open(T + f, 'w').write(w); look(3900, -145000, 60)
ok(g.Book({'est': 'x', 'full': 9, 'ohm': None, 'used': 1e9}).keep() == {}, 'a broken file on the card: as if there were none')
print('gauge: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
