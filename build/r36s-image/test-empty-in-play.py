#!/usr/bin/python3
# Checked-against: r36-keys.py (runtime_up, empty_policy), gauge.py (in_play, tick), launcher.mjs spawnGame, the first R36 Ultra's log of 24 Dec 2026 01:22:25 (40 %, 3347 mV, "no runtime up", then the save "no such file"). 24 Dec 2026
# AN EMPTY BATTERY IN THE MIDDLE OF A GAME: the number comes down, a running game is seen.   python3 test-empty-in-play.py [another overlay]
import ast, os, re, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__)); O = sys.argv[1] if len(sys.argv) > 1 else os.path.join(H, 'overlay'); L = os.path.join(O, 'usr/local/lib/r36'); sys.path.insert(0, L); sys.dont_write_bytecode = True
os.environ['R36_BOOT'] = tempfile.mkdtemp(); bad = 0
def ok(c, n):
    global bad
    print(('ok   ' if c else 'FAIL ') + n); bad |= not c
# only the named functions of r36-keys.py: the program itself opens the console's buttons as it starts
T = ast.parse(open(os.path.join(L, 'r36-keys.py'), encoding='utf8').read()); K = {'os': os, 'subprocess': subprocess}
exec(compile(ast.Module([n for n in T.body if isinstance(n, ast.FunctionDef) and n.name in ('is_runtime', 'runtime_up', 'empty_policy')], []), 'r36-keys.py', 'exec'), K)
import gauge as g

# 1. what is running, as the launcher starts it: the command lines are laid out like /proc
js = open(os.path.join(O, 'opt/r36/pack/launcher.mjs'), encoding='utf8').read(); ok("nf.push('--max-semi-space-size='" in js and "[...nf, path.join(T || HERE, 'ultra-run.mjs')" in js, 'the launcher still puts options of node before the program')
def up(*lines):
    d = tempfile.mkdtemp()
    for i, a in enumerate(lines): os.mkdir('%s/%d' % (d, 100 + i)); open('%s/%d/cmdline' % (d, 100 + i), 'wb').write(b'\0'.join(x.encode() for x in a) + b'\0')
    if 'is_runtime' in K: return K['runtime_up'](d)
    real, op = os.listdir, open   # (the older program, which only knows /proc)
    class o: listdir = staticmethod(lambda p: real(d))
    K['os'] = o; K['open'] = lambda f, m: op(f.replace('/proc', d), m)
    try: return K['runtime_up']()
    finally: K['os'] = os; del K['open']
N = '/opt/r36/node/bin/node'; R = '/opt/r36/ultra-run.mjs'
ok(up([N, R, '_home', '--site=/opt/r36/games']), 'the menu is seen')
ok(up([N, '--max-semi-space-size=16', R, 'blackline']), 'a game is seen, with an option of node before the program')
ok(up([N, '--max-semi-space-size=16', '--heap-growing-percent=50', '--trace-gc', R, 'blackline']), 'and with three')
ok(not up([N, 'pack/launcher.mjs'], ['/usr/bin/python3', '/usr/local/lib/r36/r36-keys.py'], ['grep', 'ultra-run.mjs', 'log.txt'], ['']), 'the launcher, this program and a search for the name are not')

# 2. the stop itself
C = {'empty_percent': 2, 'critical_mv': 3350}; n = 0; log = []
for i in range(1, 10): n, off, why = K['empty_policy'](n, False, 40, 3347, C, up([N, '--max-semi-space-size=16', R, 'blackline'])); log.append(off)
ok(log.index(True) == 8, 'a game is running at 3.347 V: this program waits its 90 s, the game shows its own screen long before')
# (that the game ends, and its save is on the drive, before the console goes off: test-switch-off.sh, under a real systemd)

# 3. (0.3.12) THE NUMBER DOES NOT DECIDE: it may be wrong and it moves slowly, so the switch-off goes by the voltage alone, and no line under load pins the number any more
ok(not hasattr(g, 'LINES') and not hasattr(g, 'in_play'), 'no voltage line sets the number')
b = g.Book({'est': 40, 'ohm': .2}); b.start(3560, -850000, 40); n = 0; went = None; seen = []
for i in range(0, 260):   # (a millivolt every 10 s, from 3.56 V down)
    mv = 3560 - i; seen.append(b.step(i * 10, mv, -850000)); n, off, why = K['empty_policy'](n, False, round(seen[-1]), mv, C, True)
    if off: went = mv; break
ok(went is not None and 3335 <= went <= 3349, 'the console goes off by the real voltage, at %s mV, with %d %% on the screen' % (went, seen[-1]))
ok(max(abs(x - y) for x, y in zip(seen[1:], seen)) <= .334 and seen[-1] < 25, 'the number has come down with it, never over a point in 30 s: 40 to %d %%' % seen[-1])
n = 0; r = [K['empty_policy'](n, False, 2, 3700, C, True)[1] for _ in range(20)]; ok(not any(r), 'a wrong 2 % at 3.7 V switches nothing off')
print('empty in play: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
