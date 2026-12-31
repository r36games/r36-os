#!/usr/bin/env python3
"""Checked-against: overlay after-reset.py (run as a program, R36_OS_ROOT and R36_NOW set). 25 Dec 2026.
  python3 build/test-after-reset.py      exit 1 on any failure. Everything in a temporary folder of its own"""
import json, os, subprocess, sys, tempfile, time
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'r36s-image/overlay/usr/local/lib/r36/after-reset.py'); D = 86400; NOW = 1798200000; fails = 0
def ok(c, m):
    global fails; print(('ok   ' if c else 'FAIL ') + m); fails += not c
def put(r, f, s, at=None):
    p = r + f; os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(s)
    if at: os.utime(os.path.dirname(p), (at, at))
def go(r, what, now=NOW): return subprocess.run([sys.executable, '-B', P, what], env=dict(os.environ, R36_OS_ROOT=r, R36_NOW=str(now), R36_DRIVE='/games'), capture_output=True, text=True)
has = lambda r, f: os.path.lexists(r + f); js = lambda r, f: json.load(open(r + f))
T, S, TR = '/opt/r36/state-trash/factory-20261225-152100', '/games/Saves-old-20261225-152100', '/var/lib/r36/link/trusted.json'
with tempfile.TemporaryDirectory() as top:
    # the moment of the reset
    r = top + '/a'; put(r, '/opt/r36/state/.forget-all', ''); put(r, '/var/lib/r36/wpa.conf', 'network={\n ssid="old"\n psk="word"\n}\n'); put(r, '/etc/wpa_supplicant/wpa_supplicant-r36.conf', 'update_config=1\ncountry=AU\n')
    put(r, '/etc/NetworkManager/system-connections/home.nmconnection', '[connection]\nid=home\ntype=wifi\n'); put(r, '/etc/NetworkManager/system-connections/cable.nmconnection', '[connection]\nid=cable\ntype=ethernet\n'); put(r, TR, json.dumps([{'pub': 'k1', 'at': 1}]))
    put(r, '/var/lib/r36/wifi-log.txt', '1798560000.000000: wlan0: CTRL-EVENT-CONNECTED - Connection to 02:00:00:00:00:01 completed [id=0 id_str=]\n')   # (30 Dec 2026: the Wi-Fi log names the networks of whoever had the console before)
    put(r, '/var/lib/r36/setup-from-card.json', '{}'); x = go(r, 'forget'); ok(not has(r, '/var/lib/r36/setup-from-card.json'), 'a card the app had set up asks again'); ok(has(r, '/var/lib/r36/wifi-log.txt') and open(r + '/var/lib/r36/wifi-log.txt').read() == '', 'the Wi-Fi log is emptied and still there for the program that writes it'); ok(x.returncode == 0, 'forget runs ' + x.stderr[-200:]); ok(open(r + '/var/lib/r36/wpa.conf').read() == 'update_config=1\ncountry=AU\n', 'the saved network is gone, the country stays'); ok(not has(r, '/etc/NetworkManager/system-connections/home.nmconnection') and has(r, '/etc/NetworkManager/system-connections/cable.nmconnection'), 'the other way of keeping networks too, and only Wi-Fi')
    ok(js(r, TR) == [], 'no computer is paired'); ok(not has(r, '/opt/r36/state/.forget-all'), 'and the note is gone'); put(r, '/var/lib/r36/wpa.conf', 'new owner'); put(r, '/var/lib/r36/wifi-log.txt', 'the new owner\'s own\n'); go(r, 'forget'); ok(open(r + '/var/lib/r36/wpa.conf').read() == 'new owner' and open(r + '/var/lib/r36/wifi-log.txt').read() == 'the new owner\'s own\n', 'without the note nothing is forgotten')
    # what was moved aside: a reset of 0.3.13 or before, two computers paired before it, one after
    r = top + '/b'; R0 = NOW - 3600; put(r, T + '/profiles.json', 'x', R0); put(r, S + '/main/a/s.json', 'x'); put(r, '/games/Saves/main/b/s.json', 'mine'); put(r, '/opt/r36/state-trash/duskwing-20261225-101010/s.json', 'one deleted save'); put(r, '/opt/r36/state-trash/factory-mine/x', 'x')
    put(r, TR, json.dumps([{'pub': 'old1', 'name': 'a', 'at': (R0 - 9000) * 1000}, {'pub': 'old2', 'name': 'b', 'at': (R0 - 60) * 1000}, {'pub': 'new', 'name': 'c', 'at': (R0 + 60) * 1000}])); put(r, '/var/lib/r36/wpa.conf', 'theirs')
    x = go(r, 'old'); ok(x.returncode == 0, 'old runs ' + x.stderr[-200:]); ok([t['pub'] for t in js(r, TR)] == ['new'], 'computers from before the reset go, the one paired after it stays'); ok(open(r + '/var/lib/r36/wpa.conf').read() == 'theirs', 'the network of today stays'); ok(has(r, T) and has(r, S), 'nothing goes on the first day')
    put(r, TR, json.dumps([{'pub': 'later', 'at': 5}])); go(r, 'old', NOW + 6 * D); ok(has(r, T) and has(r, S), '6 days: still there'); ok(len(js(r, TR)) == 1, 'computers are looked at once only')
    go(r, 'old', NOW - 300 * D); ok(has(r, T), 'a clock that jumped back takes nothing'); go(r, 'old', NOW - 294 * D); ok(has(r, T), 'and counts from there'); go(r, 'old', NOW - 292 * D); ok(not has(r, T) and not has(r, S), '8 days: gone, on both drives')
    ok(open(r + '/games/Saves/main/b/s.json').read() == 'mine' and has(r, '/opt/r36/state-trash/duskwing-20261225-101010/s.json') and has(r, '/opt/r36/state-trash/factory-mine/x'), 'the saves of today, one deleted save and any other name stay'); ok(js(r, '/var/lib/r36/reset-seen.json') == {}, 'and nothing is noted any more')
    # links, a computer's time that cannot be right, no reset at all, the games drive away
    r = top + '/c'; put(r, '/games/Films/film.mp4', 'film'); put(r, T + '/x', 'x', NOW - 60); put(r, TR, json.dumps([{'pub': 'k', 'at': (NOW + 9 * D) * 1000}])); link = True
    try: os.symlink(r + '/games/Films', r + S)
    except OSError: link = False
    go(r, 'old'); go(r, 'old', NOW + 8 * D); ok(has(r, '/games/Films/film.mp4'), 'never through a link' + ('' if link else ' (no links here: not tried)')); ok(len(js(r, TR)) == 1, 'a time that cannot be right: no computer goes')
    r = top + '/d'; put(r, TR, json.dumps([{'pub': 'k', 'at': 1}])); x = go(r, 'old'); ok(x.returncode == 0 and len(js(r, TR)) == 1 and not has(r, '/var/lib/r36/reset-seen.json'), 'never reset: nothing changes')
print('FAILED' if fails else 'PASSED'); sys.exit(1 if fails else 0)
