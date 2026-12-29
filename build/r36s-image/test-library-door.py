#!/usr/bin/env python3
"""Checked-against: overlay library.py (serve, purge, scan), r36-library.socket and .service, usb-drive.sh (/run/r36-usb-drive). 20 and 25 Dec 2026.   python3 build/r36s-image/test-library-door.py
The library behind a door that stays open: the first question waits for the first scan, it ends when idle, a question while it is gone starts it again with nothing lost, Remove and Undo work across
that, and the bin is emptied once for each start of the console. This test holds the door as systemd does (descriptor 3)."""
import json, os, socket, subprocess, sys, tempfile, time, urllib.request
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'overlay/usr/local/lib/r36/library.py'); T = tempfile.mkdtemp(prefix='door-'); bad = 0
for d in ('Movies', 'Music'): os.makedirs(f'{T}/g/{d}')
for i in range(300): open(f'{T}/g/Movies/m{i:03}.mp4', 'w').write('x' * i)
os.makedirs(T + '/g/.trash/old'); s = socket.socket(); s.bind(('127.0.0.1', 0)); s.listen(64); port = s.getsockname()[1]
env = {**os.environ, 'R36_DRIVE': T + '/g', 'R36_EXTERNAL': T + '/none', 'R36_EXTERNAL_STATE': T + '/ext', 'R36_LIBRARY': T + '/run', 'R36_LIBRARY_KEEP': T + '/keep/list.json', 'R36_LIBRARY_IDLE': '1.5', 'LISTEN_FDS': '1'}; env.pop('LISTEN_PID', None)
def start():
    fd = os.dup(s.fileno())
    def door(): os.dup2(fd, 3); os.set_inheritable(3, True)
    return subprocess.Popen([sys.executable, F], env=env, close_fds=False, preexec_fn=door, stderr=subprocess.DEVNULL)
def ask(p, body=None): return json.load(urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{port}{p}', data=json.dumps(body).encode() if body is not None else None), timeout=25))
def ok(c, m):
    global bad; print(('ok   ' if c else 'FAIL ') + m); bad |= not c
t = time.monotonic(); p = start(); l = ask('/library?kind=movies'); first = time.monotonic() - t
ok(len(l) == 300, f'the first question, asked before it was up, gets the whole list ({len(l)} of 300, {first * 1000:.0f} ms from nothing)')
ok(not os.path.exists(T + '/g/.trash/old'), "the last start's bin is emptied"); ok(len(json.load(open(T + '/keep/list.json'))) == 300, 'the list is kept on the card')
r = ask('/remove', {'path': T + '/g/Movies/m007.mp4'}); ok(r['ok'] and len(ask('/library?kind=movies')) == 299, 'Remove: off the list at once')
t = time.monotonic(); p.wait(15); ok(p.returncode == 0 and 1 < time.monotonic() - t < 6, f'nobody asks: it ends by itself ({time.monotonic() - t:.1f} s, set to 1.5)')
c = socket.create_connection(('127.0.0.1', port)); c.sendall(b'GET /library?kind=movies HTTP/1.0\r\n\r\n'); p = start(); c.settimeout(25); b = b''
while True:
    x = c.recv(65536)
    if not x: break
    b += x
ok(len(json.loads(b.split(b'\r\n\r\n', 1)[1])) == 299, 'a question while it was gone waited at the door and was answered')
u = ask('/restore', {'token': r['token']}); ok(u.get('ok') and len(ask('/library?kind=movies')) == 300, 'Undo still works after it came back: the bin was not emptied again')
r = ask('/remove', {'path': T + '/g/Movies/m008.mp4'})
try: ask('/gone', {'token': '../../Movies'})
except urllib.error.HTTPError: pass
ok(len(ask('/library?kind=movies')) == 299 and os.path.isdir(T + '/g/.trash/' + r['token']), 'gone with a wrong token deletes nothing')
ok(ask('/gone', {'token': r['token']})['ok'] and not os.path.exists(T + '/g/.trash/' + r['token']) and os.path.isdir(T + '/g/.trash'), 'Undo is over: out of the bin, so its room is free'); open(T + '/g/Movies/m008.mp4', 'w').write('x' * 8)
for _ in range(6): ask('/library?kind=music'); time.sleep(.5)
ok(p.poll() is None, 'asked again and again it stays'); p.wait(15); m = os.stat(T + '/keep/list.json').st_mtime_ns; p = start(); ask('/library'); ok(os.stat(T + '/keep/list.json').st_mtime_ns == m, 'the same list is not written to the card again'); p.terminate(); p.wait(15)
os.makedirs(T + '/g/.trash/next'); subprocess.run([sys.executable, F, 'tidy'], env=env, timeout=15); ok(os.path.exists(T + '/g/.trash/next'), 'tidy a second time in one start: leaves the bin')
os.remove(T + '/run/tidied'); subprocess.run([sys.executable, F, 'tidy'], env=env, timeout=15); ok(not os.path.exists(T + '/g/.trash'), 'a new start: tidy empties it')
# 25 Dec 2026: a computer has the games drive, /games is an empty folder meanwhile. Nothing good is written over, in any kind, and the first answer after it is the whole list
env['R36_DRIVE_AWAY'] = T + '/away'; open(T + '/g/Music/s.mp3', 'w').write('x'); p = start(); ask('/library'); K = lambda: [len(json.load(open(f))) for f in (T + '/run/index.json', T + '/keep/list.json')]; ok(K() == [301, 301], 'films and a song are kept')
os.rename(T + '/g', T + '/pc'); os.makedirs(T + '/g'); open(T + '/away', 'w').close(); l = [len(ask('/library?kind=' + k)) for k in ('movies', 'music')]; ok(l == [300, 1] and K() == [301, 301], f'a computer has the drive: films {l[0]}, songs {l[1]}, both kept lists as they were {K()}')
p.wait(15); p = start(); l = len(ask('/library?kind=movies')); ok(l == 300 and K() == [301, 301], f'started again while it is away: still {l}')
os.rmdir(T + '/g'); os.rename(T + '/pc', T + '/g'); open(T + '/g/Movies/new.mp4', 'w').write('x'); os.remove(T + '/away'); l = len(ask('/library?kind=movies')); ok(l == 301, f'back with one more film: the first answer has it ({l})')
os.remove(T + '/g/Movies/new.mp4'); l = len(ask('/library?kind=movies')); ok(l == 300, f'a film really gone is gone at the next question ({l})')
open(T + '/fstab', 'w').write(f'PARTUUID=x-03 {T}/g vfat defaults 0 0\n'); p.wait(15); env['R36_FSTAB'] = T + '/fstab'; os.rename(T + '/g', T + '/pc'); os.makedirs(T + '/g'); p = start(); l = len(ask('/library?kind=movies')); ok(l == 300 and K() == [301, 301], f'not mounted and nobody said so: still {l}'); p.wait(15); del env['R36_FSTAB']; os.rmdir(T + '/g'); os.rename(T + '/pc', T + '/g')
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'overlay/etc/systemd/system'); rd = lambda n: open(f'{D}/{n}').read()
ok('ListenStream=127.0.0.1:8738' in rd('r36-library.socket') and '[Install]' not in rd('r36-library.service') and 'Requires=r36-library.socket' in rd('r36-library.service'), 'the door is enabled, the library itself is not')
B = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); P = open(B + '/patch-image.sh').read().split('\n'); i = next((n for n, l in enumerate(P) if 'multi-user.target.wants/r36-library.service"; echo "mkdir' in l), None)
out = subprocess.run(['bash', '-c', '\n'.join(P[i:i + 2])], env={**os.environ, 'O': os.path.join(B, 'r36s-image/overlay')}, capture_output=True, text=True).stdout if i is not None else ''
ok('symlink /etc/systemd/system/sockets.target.wants/r36-library.socket /etc/systemd/system/r36-library.socket' in out and 'rm /etc/systemd/system/multi-user.target.wants/r36-library.service' in out, 'the card build switches the door on and the old start off (its own two lines, run)')
ok(not any('r36-usb-drive r36-library' in l for l in P), 'and no list switches the library on by itself'); ok('sockets.target.wants' in open(B + '/sign-update.sh').read() and 'sockets.target' in open(B + '/r36s-image/assemble.sh').read(), 'an update and a new base do the same')
print('library door: ' + ('FAILED' if bad else 'all passed')); sys.exit(bad)
