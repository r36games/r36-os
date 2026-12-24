#!/usr/bin/python3
# Checked-against: gauge.py (Book); the readings are those of two R36 Ultras, nights of 23/24 and 24/25 Dec 2026: ultra-runs-1224/join/battery-2.txt, online/t5/long6/volt.txt, mars-v23/new4 and new5/volt.txt, the console reports of
# online/ and kept-first-df979efe/. 25 Dec 2026.   python3 test-gauge-nights.py [show]
# WHAT IS REAL AND WHAT IS NOT: every line in SECOND_CHARGE, FIRST_EVENING and STARTS was read from a console. Between two of them the values are drawn straight, one every 10 s. Nobody wrote down the voltage while the second Ultra played
# before 00:24:34 (only: under 3.52 V for a minute in a game, 3.62 V in the menu after): that part is played with such values and says so.
import os, sys
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(H, 'overlay/usr/local/lib/r36')); sys.dont_write_bytecode = True
import gauge as g
bad = 0; SHOW = 'show' in sys.argv
def ok(c, n):
    global bad
    print(('ok   ' if c else 'FAIL ') + n); bad |= not c
sec = lambda t: sum(int(x) * k for x, k in zip(t.split(':'), (3600, 60, 1)))
def play(b, rows, status='', held=False):
    """rows: (time, percent the old number said, mV, mA). Every 10 s one reading; gives (time, mV, mA, shown)"""
    out = []
    for (t0, _, v0, i0), (t1, _, v1, i1) in zip(rows, rows[1:]):
        a, z = sec(t0), sec(t1)
        for t in range(a, z, 10): k = 0 if held else (t - a) / (z - a); mv, ma = v0 + (v1 - v0) * k, i0 + (i1 - i0) * k; out.append((t, mv, ma, b.step(t, mv, ma * 1000, status)))
    return out
def smooth(run): return max([abs(x[3] - y[3]) / max(1, x[0] - y[0]) * 30 for x, y in zip(run[1:], run)] + [0])
def fits(b, rows, run):
    """at every real reading: how far outside what the factory's curve allows is the number"""
    at = {x[0]: x[3] for x in run}; worst = 0
    for t, old, mv, ma in rows[:-1]:
        x = at[sec(t)]; lo, hi = g.band(mv, ma * 1000, b.ohm); worst = max(worst, lo - x, x - hi)
        if SHOW: print('     %s  old %3s %%  new %5.1f %%  counted %5.1f  voltage allows %3.0f to %3.0f  (%d mV, %d mA)' % (t, old, x, b.est, lo, hi, mv, ma))
    return worst

SECOND_CHARGE = [('00:31:50', 15, 3974, 638), ('00:38:57', 18, 3995, 637), ('00:49:25', 22, 4015, 627), ('00:57:35', 25, 4023, 611), ('01:13:29', 30, 4052, 619), ('01:29:23', 36, 4078, 611), ('01:35:56', 38, 4089, 606),
                 ('01:43:52', 41, 4098, 591), ('01:45:44', 42, 4106, 608), ('01:53:44', 84, 4112, 588)]
FIRST_EVENING = [('00:34:10', 73, 3845, -405), ('00:35:11', 73, 3847, -392), ('00:36:05', 73, 3847, -380), ('00:37:02', 72, 3805, -614), ('00:38:00', 72, 3810, -558), ('00:49:09', 69, 3818, -382), ('00:50:07', 69, 3785, -573),
                 ('00:51:05', 68, 3755, -716), ('00:52:03', 68, 3754, -698), ('00:53:17', 67, 3752, -693), ('00:54:15', 67, 3749, -696), ('00:55:16', 67, 3747, -689), ('00:56:14', 66, 3747, -678), ('00:57:12', 66, 3743, -691),
                 ('00:58:10', 65, 3744, -671), ('00:59:07', 65, 3740, -690), ('01:00:06', 65, 3737, -698), ('01:01:19', 64, 3737, -685), ('01:23:27', 59, 3776, -379)]
# (the first reading of a start, the load of the menu a minute later)
STARTS = [('second, 24 Dec 00:36', 8, 4081, -145, 3974, -534), ('second, 24 Dec 01:55', 78, 3966, -152, 3867, -538), ('first, 24 Dec 16:49', 61, 3941, -145, 3867, -572)]

# 1. THE SECOND ULTRA: 65 to 15 % in three seconds, then 42 to 84 % on its charger
b = g.Book({'est': 66, 'ohm': .275}); b.start(3700, -400000, 66); b.est = b.shown = 66.0; b.out = []
game = play(b, [('00:22:40', 66, 3530, -690), ('00:24:34', 65, 3512, -700), ('00:24:40', 15, 3620, -380), ('00:31:40', 14, 3620, -380)]); game = [(x[0], x[1], x[2], x[3]) for x in game]
ok(smooth(game) <= 1.0001 and game[11][3] > 61, 'second Ultra, in the game under 3.52 V (voltages put in, not recorded): from 66 to %.0f %% in two minutes, no fall to 15' % game[11][3])
sunk = game[-1][3]; ok(40 <= sunk <= 66, 'and in the menu after it, at 3.62 V, it goes down slowly to %.0f %%' % sunk)
run = play(b, SECOND_CHARGE); w = fits(b, SECOND_CHARGE, run)
ok(smooth(run) <= 1.0001, 'on its charger, 00:31 to 01:53, all real readings: never faster than %.2f points in 30 s (the old one: 42 points in some minutes)' % smooth(run))
r2 = {x[0]: x[3] for x in run}; j = r2[sec('01:45:44')]; e = run[-1][3]; ok(abs(e - j) <= 4, 'from 01:45:44 to 01:53:44: %.0f to %.0f %% (the old one: 42 to 84)' % (j, e))
n = g.Book({'ohm': .275}); n.start(3620, -380000, None); s0 = n.shown; run = play(n, SECOND_CHARGE); w = fits(n, SECOND_CHARGE, run)
ok(30 <= s0 <= 40 and 58 <= run[-1][3] <= 68 and w <= 1, 'the same charge from the voltage at 00:29 (3.62 V): %.0f to %.0f %%, counted, and inside what the voltage allows at every reading' % (s0, run[-1][3]))
mah = sum(x[2] * 10 / 3600 for x in run); up = g.cap(g.rest(4112, 588000, .275)) - g.cap(g.rest(3974, 638000, .275)); ok(True, 'its battery: %d mAh went in for %.0f points of rest voltage, so about %d mAh in all (a guess from a third of a charge, 3,124 is new)' % (mah, up, mah / up * 100))

# 2. THE FIRST ULTRA, the same night, menu, Mars, BLACKLINE for twelve minutes, menu
b = g.Book(); b.start(3845, -405000, 73); x0 = b.shown; run = play(b, FIRST_EVENING); w = fits(b, FIRST_EVENING, run)
ok(smooth(run) <= 1.0001 and w <= 1, 'first Ultra, 00:34 to 01:23, begun from the voltage: %.0f to %.0f %%, never over a point in 30 s, inside what the voltage allows at every reading (the old one: 73 to 59)' % (x0, run[-1][3]))
b = g.Book({'est': 62, 'ohm': .18}); b.start(3845, -405000, 73); run = play(b, FIRST_EVENING); w = fits(b, FIRST_EVENING, run); truth = g.cap(g.rest(3776, -379000, .18))
ok(b.why.startswith('the number') and w == 0 and abs(run[-1][3] - truth) <= 4, 'with its last number kept (62): counted to %.0f %%, the rest voltage at the end says %.0f' % (run[-1][3], truth))
b = g.Book(); b.start(3845, -405000, 73); play(b, FIRST_EVENING, held=True); ok(b.ohm and .1 <= b.ohm <= .3, 'and it has measured the resistance of this battery on the way: %d milliohm' % round((b.ohm or 0) * 1000))

# 3. THE STARTS OF BOTH NIGHTS: a console the card has not met
for who, old, mv, ma, mv2, ma2 in STARTS:
    b = g.Book(); x = b.start(mv, ma * 1000, old); run = play(b, [('00:00:10', old, mv, ma), ('00:01:00', old, mv2, ma2), ('00:21:00', old, mv2 - 12, ma2)])
    ok(smooth(run) <= 1.0001 and x - run[-1][3] <= 12, '%s: the chip said %d %%, the start says %.0f %%, twenty minutes in the menu later %.0f %%' % (who, old, x, run[-1][3]))
# 4. 24 Dec 01:22, the first Ultra in a game: 40 % at 3.347 V, then off. The number cannot save that; the warnings and the switch-off go by the voltage (ultra_battery.test.mjs, test-empty-in-play.py). It must not say more than the voltage can mean
b = g.Book({'ohm': .23}); b.start(3699, -513000, 73); run = play(b, [('00:24:58', 73, 3699, -513), ('00:52:27', 40, 3347, -751), ('00:53:00', 40, 3347, -751)])
ok(smooth(run) <= 1.0001 and run[-1][3] <= 25, 'first Ultra, 24 Dec 01:22, at 3.347 V in a game: %.0f %% (the old one: 40)' % run[-1][3])
print('gauge nights: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
