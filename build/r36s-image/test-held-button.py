#!/usr/bin/env python3
# Checked-against: overlay r36-keys.py main() (the button held 2 s), overlay pack/launcher.mjs (the real launch line; it brings the menu when a game has gone), ultra_saves.mjs writer and read, ultra-run.mjs (SIGTERM is heard only by a game that still runs its loop). 24 Dec 2026
# THE WAY OUT OF A GAME BY THE HELD BUTTON, with the real launcher and the real key program: a normal game, one that has stopped answering, one with /run/ultra-playing missing, one in the middle of writing its save, and what must not be ended.
#   NODE=node R36_RT=<ultra-run folder> python3 build/r36s-image/test-held-button.py     exit 1 on any failure
import os, sys, json, time, struct, subprocess, tempfile, threading, importlib.util, socket, signal
H = os.path.dirname(os.path.abspath(__file__)); O = os.path.join(H, 'overlay'); N = os.environ.get('NODE', 'node'); RT = os.path.abspath(os.environ['R36_RT']); bad = 0
def ok(c, m):
    global bad; print('ok  ' if c else 'FAIL', m, flush=True); bad += not c
s = socket.socket(); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close(); os.environ['ULTRA_LAUNCHER_PORT'] = str(PORT)
sys.path.insert(0, O + '/usr/local/lib/r36'); sp = importlib.util.spec_from_file_location('keys', os.environ.get('KEYS_PY') or O + '/usr/local/lib/r36/r36-keys.py'); K = importlib.util.module_from_spec(sp); sp.loader.exec_module(K)
R = tempfile.mkdtemp(prefix='held-'); EV = R + '/ev.txt'; SAVE = R + '/save.json'; open(EV, 'w').close()
FAKE = """import {appendFileSync, writeFileSync, renameSync} from 'node:fs'; import {spawn} from 'node:child_process'; const id = process.argv[2], note = m => appendFileSync(process.env.EV, id + ' ' + m + ' ' + process.pid + '\\n');
if (id === '_home') { note('up'); process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000); }
else { const alive = () => { writeFileSync(process.env.ALIVE + '.new', process.pid + ' ' + (Number(process.hrtime.bigint() / 1000000n) / 1000).toFixed(3)); renameSync(process.env.ALIVE + '.new', process.env.ALIVE); }; alive(); setInterval(alive, 1000);
  const pid = +process.env.ULTRA_AFTER_PID || 0; const gone = () => { try { process.kill(pid, 0); return false; } catch { return true; } }; while (pid > 1 && !gone()) await new Promise(r => setTimeout(r, 5));
  const S = await import(process.env.RT + '/ultra_saves.mjs'); let n = 0; const d = {}; for (let i = 0; i < 40; i++) d['k' + i] = 'x'.repeat(100000); const w = S.writer(process.env.SAVE, () => { d.n = String(n++); d.end = d.n; return JSON.stringify(d); }, {ok: S.read(process.env.SAVE, {log() {}}).ok, log: m => note('error:' + m.replace(/ /g, '_'))});
  if (id === 'saving') { process.on('SIGTERM', () => { note('asked'); w.now(); for (;;) w.now(); }); setInterval(() => w.now(), 1); }   // (never stops writing: it is ended in the middle of one)
  else process.on('SIGTERM', () => { note('asked'); w.now(); note('saved'); process.exit(0); });
  const c = spawn('sleep', ['600'], {stdio: 'ignore'}); note('child:' + c.pid); note('up'); if (id === 'normal' || id === 'noflag') process.on('exit', () => c.kill()); setInterval(() => {}, 1000); if (id === 'stuck') setTimeout(() => { for (;;); }, 300); }
"""
os.mkdir(R + '/pack'); open(R + '/pack/launcher.mjs', 'w').write(open(O + '/opt/r36/pack/launcher.mjs', encoding='utf-8').read()); open(R + '/pack/catalogue.mjs', 'w').write('export const makeCatalogue = () => ({serve: () => ({close() {}})});\n'); open(R + '/ultra-run.mjs', 'w').write(FAKE)
os.mkdir(R + '/settings'); open(R + '/settings/profiles.mjs', 'w').write('export const shutFor = () => false, kidModeOn = () => false;\n')
for g in ('_home', 'normal', 'stuck', 'noflag', 'saving'): os.makedirs(R + '/games/' + g); open(R + '/games/' + g + '/ultra-game.json', 'w').write('{}')
env = {**os.environ, 'ALIVE': R + '/alive', 'EV': EV, 'SAVE': SAVE, 'RT': RT, 'R36_BG_RUN': R, 'R36_SEMI_MB': '16'}; env.pop('NODE_OPTIONS', None); L = subprocess.Popen([N, R + '/pack/launcher.mjs'], cwd=R, env=env)
# the key program itself, its hardware left out
fifo = R + '/pad'; os.mkfifo(fifo); K.devs = lambda: {fifo: 'keys'}
for n in ('hp_route', 'vol', 'bl', 'charge_tick', 'restore', 'save'): setattr(K, n, lambda *a, **k: None)
K.write = lambda f, x: open(f, 'w').write(x) if f == R + '/screen-off' else None; K.signal = type('S', (), {'signal': staticmethod(lambda *a: None), 'SIGTERM': signal.SIGTERM, 'SIGKILL': signal.SIGKILL}); real = os.path.exists
K.os = type('O', (), {'__getattr__': lambda self, k: getattr(os, k)})(); K.os.path = type('P', (), {'__getattr__': lambda self, k: getattr(os.path, k), 'exists': staticmethod(lambda p: False if p == '/run/ultra-playing' and not FLAG else True if p in ('/proc/asound/card0', '/run/ultra-playing', '/run/r36-audio-ready') else real(p))})(); FLAG = True
mine = K.game_pid; K.ALIVE = R + '/alive'; K.OFFMARK = R + '/screen-off'; K.BL = R; K.blmax = 100; open(R + '/brightness', 'w').write('60'); bri = lambda: open(R + '/brightness').read()
OFF = []; sub = K.subprocess; K.subprocess = type('B', (), {'__getattr__': lambda self, k: getattr(sub, k), 'run': staticmethod(lambda a, *b, **c: OFF.append(a) if a[:1] == ['systemctl'] else sub.run(a, *b, **c))})()
def only():   # (this computer may run other people's games: only a game of this test's launcher is looked at, through the program's own reading of its command line)
    d = R + '/proc'; os.makedirs(d, exist_ok=True)
    for x in os.listdir(d): os.remove(d + '/' + x + '/cmdline'); os.rmdir(d + '/' + x)
    for p in K_family(L.pid)[1:]:
        try: c = open('/proc/%d/cmdline' % p, 'rb').read()
        except OSError: continue
        os.mkdir('%s/%d' % (d, p)); open('%s/%d/cmdline' % (d, p), 'wb').write(c)
    return mine(d)
K_family = K.family if hasattr(K, 'family') else lambda p: [p]; K.game_pid = only
threading.Thread(target=K.main, daemon=True).start(); pad = os.open(fifo, os.O_WRONLY)
key = lambda v, c=316: os.write(pad, struct.pack('qqHHi', 0, 0, 1, c, v)); lines = lambda: open(EV).read().split('\n')[:-1]
def until(f, s=20):
    t = time.time()
    while time.time() - t < s:
        if f(): return time.time() - t
        time.sleep(.02)
    return None
alive = lambda p: K.born(p) is not None
def go(g):
    until(lambda: K.game_pid() == 0 and lines() and lines()[-1].startswith('_home up')); n = len(lines()); subprocess.run(['curl', '-s', 'http://127.0.0.1:%d/start?game=%s' % (PORT, g)], capture_output=True)
    until(lambda: any(l.startswith(g + ' up') for l in lines()[n:])); pid = int([l for l in lines()[n:] if l.startswith(g + ' up')][0].split()[-1]); kid = int([l for l in lines()[n:] if l.startswith(g + ' child:')][0].split(':')[1].split()[0]); time.sleep(.6); return n, pid, kid
until(lambda: any(l.startswith('_home up') for l in lines())); time.sleep(.3); ok(K.game_pid() == 0, 'the menu is not a game')
key(1); time.sleep(2.6); key(0); time.sleep(.3); ok(len(lines()) == 1, 'held in the menu: nothing happens')
for g, w in (('normal', 'a normal game'), ('noflag', 'a game with /run/ultra-playing missing'), ('stuck', 'a game that has stopped answering'), ('saving', 'a game in the middle of writing its save')):
    FLAG = g != 'noflag'; n, pid, kid = go(g); line = open('/proc/%d/cmdline' % pid, 'rb').read().split(b'\0'); ok(line[1] == b'--max-semi-space-size=16' and K.game_pid() == pid, '%s: seen, started as %s' % (w, b' '.join(x.rsplit(b'/', 1)[-1] for x in line[:4]).decode()))
    if g == 'normal': key(1); time.sleep(1.2); key(0); time.sleep(.8); ok(alive(pid), 'a short press ends nothing'); key(1); key(1, 544); key(0, 544); time.sleep(2.6); key(0); ok(alive(pid), 'held with the D-pad for the brightness: ends nothing')
    key(1); t = until(lambda: not alive(pid)); key(0); m = until(lambda: lines()[-1].startswith('_home up')); ok(t is not None and m is not None, '%s: gone %.1f s after the press began, the menu %.1f s later' % (w, t or -1, m or -1)); until(lambda: not alive(kid), 2); ok(not alive(kid), '%s: what it had started is gone too' % w); after = [l.split()[1] for l in lines()[n:] if l.startswith(g)]
    if g in ('normal', 'noflag'): ok('saved' in after and t < 3 and not any(x.startswith('error:') for x in after) and len(json.load(open(SAVE))) == 42, '%s: it closed by itself and its save is in place' % w)
    if g == 'stuck': ok('asked' not in after and 4.5 < t < 6.5, '%s: given 3 seconds first' % w)
    if g == 'saving':
        good = 0; seen = subprocess.run([N, '-e', "import(process.argv[1]+'/ultra_saves.mjs').then(S=>{const r=S.read(process.argv[2],{log(){}});console.log(r.from,r.ok,Object.keys(r.data).length,r.data.n===r.data.end)})", RT, SAVE], capture_output=True, text=True).stdout.strip(); ok('asked' in after and seen.endswith('42 true'), '%s: the save read back is a whole one (%s), files: %s' % (w, seen, ', '.join(x for x in sorted(os.listdir(R)) if x.startswith('save'))))
# (26 Dec 2026) a game that hangs hears no button: START and power do from outside what they do in a game that is well, and only then
FLAG = True; START, POWER = 315, 116
def hold(c, s): key(1, c); time.sleep(s); key(0, c)
n, pid, kid = go('normal'); time.sleep(1.2); hold(START, 2.2); hold(POWER, .2); hold(POWER, 1.3); time.sleep(4); ok(alive(pid) and not OFF and bri() == '60', 'a game that is well: START and power are left to it'); key(1); until(lambda: not alive(pid)); key(0)
n, pid, kid = go('stuck'); time.sleep(1.5); hold(START, 2); ok(alive(pid), 'silent for less than 5 s: nothing yet'); time.sleep(4); hold(POWER, .2); time.sleep(.3); ok(alive(pid) and bri() == '0' and not OFF, 'hung, power tapped: the screen is off (%s)' % bri()); hold(START, .2); time.sleep(.3); ok(alive(pid) and bri() == '60' and not os.path.exists(R + '/screen-off'), 'any button: the picture is back (%s)' % bri())
hold(POWER, .2); time.sleep(.3); d = bri(); hold(POWER, .2); time.sleep(.3); ok((d, bri()) == ('0', '60') and not OFF, 'power tapped twice: off and on'); time.sleep(.3)
key(1, START); t = until(lambda: not alive(pid)); key(0, START); m = until(lambda: lines()[-1].startswith('_home up')); ok(t is not None and m is not None and t < 6, 'hung, START held: gone %.1f s after the press began, the menu %.1f s later' % (t or -1, m or -1)); alive(pid) and os.kill(pid, 9)
n, pid, kid = go('stuck'); time.sleep(6); key(1, POWER); t = until(lambda: OFF, 5); key(0, POWER); ok(t is not None and .9 < t < 2 and OFF == [['systemctl', 'poweroff']] and not alive(pid) and not alive(kid), 'hung, power held: switched off %.1f s after the press began, the game ended first' % (t or -1)); OFF.clear(); alive(pid) and os.kill(pid, 9); until(lambda: lines()[-1].startswith('_home up'))
# a crash is a crash: what the menu is told
said = lambda: json.loads(subprocess.run(['curl', '-s', 'http://127.0.0.1:%d/running' % PORT], capture_output=True, text=True).stdout)
for sig, want in ((signal.SIGSEGV, 139), (signal.SIGABRT, 134), (signal.SIGBUS, 135), (signal.SIGTERM, 0)):
    n, pid, kid = go('normal'); os.kill(pid, sig); until(lambda: lines()[-1].startswith('_home up')); time.sleep(.3); a = said(); ok(a.get('left', {}).get('game') == 'normal' and a.get('code') == want, 'ended by %s: the menu is told %s' % (signal.Signals(sig).name, a.get('code')))
# ended at any moment of a write, many times over
whole = 0
for i in range(40):
    p = subprocess.Popen([N, '--input-type=module', '-e', "const S=await import(process.argv[1]+'/ultra_saves.mjs');const d={};for(let i=0;i<40;i++)d['k'+i]='x'.repeat(100000);let n=0;const w=S.writer(process.argv[2],()=>{d.n=String(n++);d.end=d.n;return JSON.stringify(d)},{ok:S.read(process.argv[2],{log(){}}).ok,log(m){console.error(m)}});w.now();console.log('go');for(;;)w.now()", RT, SAVE], stdout=subprocess.PIPE); p.stdout.readline(); time.sleep(.03 + i * .0037); p.kill(); p.wait()
    r = subprocess.run([N, '-e', "import(process.argv[1]+'/ultra_saves.mjs').then(S=>{const r=S.read(process.argv[2],{log(){}});console.log(r.data.n!==undefined&&r.data.n===r.data.end&&Object.keys(r.data).length===42)})", RT, SAVE], capture_output=True, text=True).stdout.strip(); whole += r == 'true'
ok(whole == 40, 'ended at 40 different moments of writing a 4 MB save: a whole save every time (%d)' % whole)
L.terminate(); L.wait(5); print('HELD-BUTTON', 'PASSED' if not bad else '%d FAILED' % bad); os._exit(1 if bad else 0)
