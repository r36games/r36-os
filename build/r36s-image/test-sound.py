#!/usr/bin/env python3
"""Checked-against: overlay/etc/asound.conf (A3), overlay/etc/r36/boards.json and hardware.py setup() (the route r36-keys reads from
/run/r36-board.json), overlay/usr/local/lib/r36/r36-keys.py hp_route() and main() (A4, A5). Fix ledger A3 to A5, 18 Dec 2026.
THE SOUND TEST, no sound chip: the mixer is a stand-in amixer that records each call; r36-keys.py is loaded with a fake board file.
  A3  sound latency: one dmix for every program, 48 kHz, buffer 4096 in four periods of 1024: a program may be late by the queue less one period, 64 ms and not 43. max_periods -1, or
      SDL 2 takes two periods only and its real queue is 43 ms, not 85 (24 Dec 2026).
  A4  the genuine R36S speaker plays on the HP route (its codec has the two swapped), headphones then on SPK.
  A5  the R36 Ultra headphone jack: headphones in = Playback Mux HP and the speaker off; out = SPK and the speaker on; the state is
      read at start (EVIOCGSW, SW_HEADPHONE_INSERT) and followed by its switch events.
  python3 build/r36s-image/test-sound.py      exit 1 on any failure"""
import builtins, importlib.util, io, json, os, re, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); O = os.path.join(HERE, 'overlay'); L = os.path.join(O, 'usr/local/lib/r36')
fails = 0
def ok(c, msg):
    global fails; print(('PASS ' if c else 'FAIL ') + msg); fails += 0 if c else 1

# ---- A3: asound.conf
A = open(os.path.join(O, 'etc/asound.conf')).read(); body = '\n'.join(l for l in A.splitlines() if not l.lstrip().startswith('#'))
num = lambda k: int((re.search(r'\b%s\s+(\d+)' % k, body) or [0, 0])[1])
ok(re.search(r'pcm\.!default\s*\{\s*type plug slave\.pcm "r36mix"', body) is not None, 'A3: every program plays through one mixer (default = plug into r36mix)')
ok(re.search(r'pcm\.r36mix\s*\{\s*type dmix', body) is not None and 'pcm "hw:0,0"' in body, 'A3: r36mix is a dmix on hw:0,0, the device the runtime and the splash sound use')
ok(num('rate') == 48000, 'A3: the mixer runs at 48 kHz (%d)' % num('rate'))
p, b = num('period_size'), num('buffer_size')
ok(p == 1024 and b == 4096, 'A3: period 1024, buffer 4096 frames (%d, %d)' % (p, b))
ok(all(re.search(r'pcm\.%s\s*\{[^\n]*\bmax_periods -1\b' % n, body) for n in ('r36mix', 'r36bigmix')), 'A3: max_periods -1 on both mixers: every program gets the whole queue, SDL 2 too, which else takes two periods')
ok(b % p == 0 and (b - p) / 48 >= 60, 'A3: a program may be %.0f ms late before the sound breaks (the queue less one period), in whole periods' % ((b - p) / 48))

# ---- A4, A5: r36-keys.py's route, loaded against a fake /run/r36-board.json
def keys(board):
    calls = []; real_open = builtins.open; real_run = subprocess.run
    bf = tempfile.NamedTemporaryFile('w', suffix='.json', delete=False); json.dump(board, bf); bf.close()
    def fopen(f, *a, **k): return real_open(bf.name if f == '/run/r36-board.json' else ('/nonexistent/keys.json' if f == '/var/lib/r36/keys.json' else f), *a, **k)
    def frun(cmd, *a, **k):
        if cmd and cmd[0] == 'amixer': calls.append(tuple(cmd[4:]))   # (amixer -q -c 0 <what>); return subprocess.CompletedProcess(cmd, 0, '', '')
        return real_run(cmd, *a, **k)
    builtins.open = fopen; subprocess.run = frun; sys.path.insert(0, L)
    try:
        spec = importlib.util.spec_from_file_location('r36keys_%d' % id(board), os.path.join(L, 'r36-keys.py')); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    finally: builtins.open = real_open; sys.path.remove(L)
    m._wrote = {}; m.write = lambda p, t: m._wrote.__setitem__(p, t); m._calls = calls; m._restore = lambda: setattr(subprocess, 'run', real_run); return m
def route(m, inside):
    m._calls.clear(); m.hp_route(inside); c = dict((x[1], x[2]) for x in m._calls if x[0] == 'cset'); return c.get('name=Playback Mux'), c.get('name=Internal Speakers Switch')
BJ = json.load(open(os.path.join(O, 'etc/r36/boards.json')))
dflt = BJ.get('default', {})
# what hardware.py setup() writes for each: the genuine R36S has no amplifier and its codec's routes swapped
R36S = dict(dflt, speaker='HP', headphones='SPK', volume=70, board='r36s'); ULTRA = dict(dflt, speaker='SPK', headphones='HP', volume=50, board='r36ultra')
m = keys(R36S)
try:
    ok(route(m, False) == ('HP', 'on'), 'A4: genuine R36S, no headphones: Playback Mux HP (its speaker), speaker switch on %s' % (route(m, False),))
    ok(route(m, True) == ('SPK', 'off'), 'A4: genuine R36S, headphones in: Playback Mux SPK (its jack), speaker off %s' % (route(m, True),))
    ok(m.cfg['volume'] == 70, 'A4: the first volume without an amplifier is the board\'s 70 (%s)' % m.cfg['volume'])
finally: m._restore()
m = keys(ULTRA)
try:
    ok(route(m, True) == ('HP', 'off'), 'A5: R36 Ultra, headphones in: Playback Mux HP, the speaker off %s' % (route(m, True),))
    ok(route(m, False) == ('SPK', 'on'), 'A5: R36 Ultra, headphones out: back to SPK, the speaker on %s' % (route(m, False),))
finally: m._restore()
# ---- left and right: a test switch, off on every card. With it /run/r36-headphones is 1 only with headphones on the chip's headphone output
m = keys(ULTRA)
try: ok(m.TWO_SIDES == '/etc/r36/headphones-two-sides' and not os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'overlay' + m.TWO_SIDES)), 'left and right: the switch is on no card we make')
finally: m._restore()
for on in (False, True):
  m = keys(ULTRA)
  try:
    told = []; m.amixer = lambda *a: subprocess.CompletedProcess(a, 0, '', ''); m.write = lambda p, t: told.append((p, t)); m.TWO_SIDES = os.path.abspath(__file__) if on else '/nowhere/two-sides'
    m.hp_route(True); ok(told[0] == ('/run/r36-headphones', '1' if on else '0'), 'headphones in, the switch %s: %s' % (('on', 'left and right') if on else ('off', 'one channel')))
  finally: m._restore()
for who, b, want in (('R36 Ultra', ULTRA, '1'), ('a clone with its own amplifier', dict(ULTRA, speaker='HP'), '1'), ('genuine R36S, its jack on the one-channel path', R36S, '0')):
    m = keys(b)
    try:
        order = []; m.TWO_SIDES = os.path.abspath(__file__); m.amixer = lambda *a: (order.append(a[1]), subprocess.CompletedProcess(a, 0, '', ''))[1]; m.write = lambda p, t: order.append((p, t))
        m.hp_route(True); ok(order[0] == ('/run/r36-headphones', want), '%s: headphones in, the runtime is told %s, before anything is switched' % (who, want))
        order.clear(); m.hp_route(False); ok(order[0] == ('/run/r36-headphones', '0'), '%s: headphones out: 0, before the speaker is switched on' % who)
    finally: m._restore()
m = keys({})
try: ok(route(m, False) == ('SPK', 'on') and route(m, True) == ('HP', 'off'), 'no board file yet (before setup): the Ultra routes, SPK and HP')
finally: m._restore()
# ---- 0.3.10: the path is never switched while it is loud
m = keys(ULTRA)
try:
    lvl = {'v': '180'}; seen = []
    def mix(*a):
        if a[0] == 'cget': return subprocess.CompletedProcess(a, 0, 'numid=1,iface=MIXER\n  : values=%s,%s\n' % (lvl['v'], lvl['v']), '')
        if a[0] == 'sset': lvl['v'] = 'player'
        elif 'Volume' in a[1]: lvl['v'] = a[2]
        seen.append((a[1].replace('name=', ''), a[2], lvl['v'])); return subprocess.CompletedProcess(a, 0, '', '')
    m.amixer = mix
    for inside in (True, False, True):
        seen.clear(); lvl['v'] = '180'; m.hp_route(inside); sp = [(i, v) for i, (n, v, _) in enumerate(seen) if 'Speakers' in n]; mx = [i for i, (n, _, _) in enumerate(seen) if 'Mux' in n]
        ok(len(mx) == 1 and seen[mx[0]][2] == '0' and [v for i, v in sp if i < mx[0]][-1:] == ['off'], 'headphones %s: the path is switched at level 0 with the speaker off' % ('in' if inside else 'out')); ok(lvl['v'] == '180', 'and the level is back where it was, whoever set it')
    seen.clear(); lvl['v'] = '255'; m.hp_route(False, start=True); ok([l for n, _, l in seen if 'Mux' in n] == ['0'] and lvl['v'] == '0', 'at a start, with the chip at its loudest: switched at level 0, and left there for vol()')
finally: m._restore()
# ---- 0.3.10: the power-on sound (r36-landing, test-landing-sound.sh) has set the route and the level before r36-keys is up, and may be playing: main() must not set the same again. Its real main(), up to its first wait
def start(marker, jack, volume=50):
    m = keys(dict(ULTRA)); m._restore(); seen = []; m.cfg['volume'] = volume
    m.amixer = lambda *a: (seen.append(' '.join(a[1:])), subprocess.CompletedProcess(a, 0, '', ''))[1]
    class Done(Exception): pass
    def stop(*a): raise Done
    wrote = {}; m.TWO_SIDES = os.path.abspath(__file__); m.rtext = lambda p: marker; m.write = lambda p, t: wrote.__setitem__(p, t); m.bl = m.restore = lambda *a, **k: None; m.signal = type('S', (), {'signal': staticmethod(lambda *a: None), 'SIGTERM': 15})
    r, w_ = os.pipe(); m.devs = lambda: {'/dev/null': 'headphone'}; m.fcntl = type('F', (), {'ioctl': staticmethod(lambda f, c, b: (4 if jack else 0).to_bytes(8, 'little'))}); m.select = type('L', (), {'select': staticmethod(stop)}); m.time = type('T', (), {'time': staticmethod(lambda: 1e9), 'sleep': staticmethod(lambda x: None)})
    try: m.main()
    except Done: pass
    return [x for x in seen if 'Mux' in x], [x for x in seen if x.startswith('Master ')], wrote
MK = '6.10 s since power-on landing route %s headphones %d volume %d\n'
mx, vl, wr = start(MK % ('SPK', 0, 50), 0); ok(mx == [] and vl == [], 'the sound has set the speaker and the level: r36-keys leaves both alone %s' % ((mx, vl),))
ok(json.loads(wr.get('/var/lib/r36/audio.json', '{}')) == {'speaker': 'SPK', 'headphones': 'HP', 'volume': 50}, 'and notes them for the next start')
ok(wr.get('/run/r36-headphones') == '0', 'and tells the runtime: the speaker'); mx, vl, wr = start(MK % ('HP', 1, 50), 1); ok(wr.get('/run/r36-headphones') == '1', 'with headphones in from the start the runtime is told so'); ok(mx == [] and vl == [], 'the same with headphones in')
OLD = MK.replace('headphones', 'jack'); mx, vl, _ = start(OLD % ('HP', 1, 50), 1); ok(mx == [] and vl == [], 'a marker from the player of the first 0.3.10 test cards (another word before the 0 or 1) is read the same')
ok((MK.split('landing')[1].replace('\n', '\\n')) in open(os.path.join(HERE, 'r36-landing.c')).read(), 'the player writes the marker this test gives r36-keys')
mx, vl, _ = start(MK % ('SPK', 0, 50), 1); ok(len(mx) == 1 and mx[0].endswith('HP'), 'headphones put in since: the way is changed, once')
mx, vl, _ = start(MK % ('SPK', 0, 50), 0, 70); ok(mx == [] and len(vl) == 1, 'another level wanted: only the level is set')
mx, vl, _ = start(MK % ('HP', 0, 50), 0); ok(len(mx) >= 1 and mx[0].endswith('SPK') and len(vl) == 1, 'the sound took another way than this board has: set right')
mx, vl, _ = start('', 0); ok(len(mx) >= 1 and len(vl) == 1, 'no word from the sound (muted, no card): all set here, as before')
K6 = os.path.join(HERE, 'kernel-patches/linux/0006-rk817-sound-wakes-quiet.patch'); t = open(K6).read() if os.path.exists(K6) else ''; ok(t.count('+\t{ RK817_CODEC_DDAC_VOLL, MASK_ALL, 0x60 }') == 2 and t.count('+\t{ RK817_CODEC_DDAC_VOLR, MASK_ALL, 0x60 }') == 2, 'kernel patch 0006: before any of our programs run, the chip wakes at -36 dB on both sides')
src = open(os.path.join(L, 'r36-keys.py')).read()
ok(re.search(r"hp_route\(False, start=True\); vol\(cfg\['volume'\], False\)", src) is not None, 'main(): the route first, at level 0, then the player\'s own level')
ok("if t == 5 and c == 2: sock.event(bool(v), time.time())" in src and "sock.tick(now)" in src and "or sock.want is not None else 1)" in src, 'A5: a headphone switch event (EV_SW, SW_HEADPHONE_INSERT) moves the route, a quarter of a second after it last changed')
# ---- 25 Dec 2026: a loose socket: the speaker is not switched on and off with it, and the changes are counted
m = keys(ULTRA); m._restore(); did = []; wrote = {}; m.hp_route = did.append; m.write = lambda p, t: wrote.__setitem__(p, t); m.rtext = lambda p: 'this start: 7 changes, 2 taken\nthe start before: none\n' if p == m.HPLOG else ''
s = m.Socket(); s.inside = False; t = 100.
for i in range(20): s.event(i % 2 == 0, t); s.tick(t); t += .05
s.tick(t + 1); ok(did == [] and s.seen == 20, 'twenty flickers in a second that end where they began: the speaker is left alone (%s)' % did)
s.event(True, 200.); s.tick(200.1); ok(did == [], 'put in: not before a quarter of a second'); s.tick(200.26); ok(did == [True], 'then once'); s.tick(200.9); s.event(False, 201.); s.tick(201.3); ok(did == [True, False], 'and out again')
ok(wrote == {}, 'nothing written to the card meanwhile'); s.tick(212.); ok(wrote == {m.HPLOG: 'this start: 22 changes, 2 taken\nthe start before: 7 changes, 2 taken\n'}, 'ten seconds later the counts are kept, with the start before: %s' % wrote); wrote.clear(); s.tick(300.); ok(wrote == {}, 'and written once')
ok("fcntl.ioctl(f, 0x8008451b, bytes(8)))[0] & 4" in src and "if k == 'headphone'" in src, 'A5: headphones already in at start are read (EVIOCGSW, bit SW_HEADPHONE_INSERT) before the menu plays')
# hardware.py hands r36-keys the route: speaker and headphones keys in /run/r36-board.json
H = open(os.path.join(L, 'hardware.py')).read()
ok("'speaker': dfl['speaker'], 'headphones': dfl.get('headphones', 'HP')" in H and "wjson('/run/r36-board.json', e)" in H, 'hardware.py setup writes the speaker and headphone routes r36-keys reads')
print('sound: all passed' if not fails else 'sound: FAILED'); sys.exit(1 if fails else 0)
