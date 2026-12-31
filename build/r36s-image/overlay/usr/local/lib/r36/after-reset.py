#!/usr/bin/env python3
# Checked-against: ultra_settings.mjs factoryReset() (what it moves aside, and the note .forget-all it leaves), link.mjs (trusted.json: [{pub, name, at in ms}], read again at every call), r36-wifi@.service (wpa.conf),
# home.sh (forget), clock.sh (old). 25 Dec 2026, 0.3.14.
# AFTER "START AGAIN LIKE NEW" (Settings, About). One rule for every console:
#   forget  before the menu comes back: the saved Wi-Fi networks and the paired computers go. The note goes last, so a power cut in the middle only means once more
#   old     once a start, when the network has set the clock: what a reset moved aside (state-trash/factory-<time>, Saves-old-<time>) goes 7 days after the first start that saw it with the right time. These consoles
#           lose the time when they are off, so the folder's own time proves nothing. Computers paired before a reset of 0.3.13 or older go; one paired after it stays
# Only those names, only real folders in those two places, never through a link. What cannot be read or removed stays for the next start. The spare system side is left alone: the next update writes over it.
import json, os, re, shutil, stat, subprocess, sys, time
R = os.environ.get('R36_OS_ROOT', ''); WEEK = 7 * 86400; NAME = re.compile(r'^(factory|Saves-old)-\d{8}-\d{4,6}$')
ST, TRASH, GAMES, V = R + '/opt/r36/state', R + '/opt/r36/state-trash', R + (os.environ.get('R36_DRIVE') or '/games'), R + '/var/lib/r36'
NOTE, SEEN, TRUST, WPA = ST + '/.forget-all', V + '/reset-seen.json', V + '/link/trusted.json', V + '/wpa.conf'
def read(f, d):
    try:
        with open(f, encoding='utf-8') as h: return json.load(h)
    except (OSError, ValueError): return d
def write(f, text, mode=0o600):
    fd = os.open(f + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, 'w', encoding='utf-8') as h: h.write(text); h.flush(); os.fsync(h.fileno())
    os.replace(f + '.new', f)
def run(*a):
    if R: return
    try: subprocess.run(a, timeout=15, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError): pass

def forget():
    if not os.path.lexists(NOTE): return
    if os.path.exists(WPA):
        try:
            with open(R + '/etc/wpa_supplicant/wpa_supplicant-r36.conf', encoding='utf-8') as h: first = h.read()
        except OSError: first = 'ctrl_interface=DIR=/run/wpa_supplicant GROUP=root\nupdate_config=1\n'
        write(WPA, first)
        for i in (os.listdir('/sys/class/net') if not R else []):
            if os.path.exists('/sys/class/net/' + i + '/wireless'): run('wpa_cli', '-i', i, 'reconfigure')
    N = R + '/etc/NetworkManager/system-connections'; gone = 0
    for n in (os.listdir(N) if os.path.isdir(N) else []):
        f = N + '/' + n
        try:
            with open(f, encoding='utf-8', errors='replace') as h: wifi = re.search(r'(?m)^type=(wifi|802-11-wireless)\s*$', h.read())
            if wifi: os.unlink(f); gone += 1
        except OSError: pass
    if gone: run('nmcli', 'connection', 'reload')
    if os.path.exists(TRUST): write(TRUST, '[]'); run('systemctl', 'try-restart', '--no-block', 'r36-link')
    try: os.unlink(V + '/setup-from-card.json')      # (27 Dec 2026: a card made with the desktop app: its answers went with the settings, so the first start asks again)
    except OSError: pass
    # (30 Dec 2026) THE WI-FI LOG AND THE JOURNAL GO TOO. The log names every network this console joined, with the time (wifi-keep.sh, r36-wifi@.service); the journal is kept on the card since the same day and holds the starts of whoever had the
    # console before. The log is emptied, not removed: wpa_supplicant may have it open and goes on writing into the same file. Of the journal everything but the lines of this very start goes (journalctl: rotate, then vacuum)
    for f in (V + '/wifi-log.txt', V + '/wifi-log.txt.new'):
        try:
            if os.path.isfile(f) and not os.path.islink(f): open(f, 'w').close()
        except OSError: pass
    run('journalctl', '--rotate'); run('journalctl', '--vacuum-time=1s')
    os.unlink(NOTE); print('started again like new: networks and computers forgotten')

def old(now):
    seen = read(SEEN, {}); seen = seen if isinstance(seen, dict) else {}; keep = {}; resets = []
    for d in (TRASH, GAMES):
        for n in (os.listdir(d) if os.path.isdir(d) else []):
            f = d + '/' + n
            if not NAME.match(n) or (n[0] == 'f') != (d == TRASH): continue
            s = os.lstat(f)
            if not stat.S_ISDIR(s.st_mode): continue
            e = seen.get(n)
            if not isinstance(e, dict) or not isinstance(e.get('first'), (int, float)):
                e = {'first': now}
                if d == TRASH: resets.append(s.st_mtime)
            if e['first'] > now: e = {'first': now}      # (a clock that was ahead once: count again)
            keep[n] = e
    if resets:
        t = read(TRUST, None); last = max(resets)
        if isinstance(t, list) and last <= now and all(isinstance(x, dict) and isinstance(x.get('at'), (int, float)) and x['at'] / 1000 <= now for x in t):
            left = [x for x in t if x['at'] / 1000 > last]
            if len(left) != len(t): write(TRUST, json.dumps(left)); print('computers paired before the reset forgotten:', len(t) - len(left)); run('systemctl', 'try-restart', '--no-block', 'r36-link')
    if keep != seen: write(SEEN, json.dumps(keep))
    for n, e in list(keep.items()):
        if now - e['first'] < WEEK: continue
        f = (TRASH if n[0] == 'f' else GAMES) + '/' + n; shutil.rmtree(f, ignore_errors=True)
        if not os.path.lexists(f): del keep[n]; print('gone after 7 days:', n)
        write(SEEN, json.dumps(keep))

if __name__ == '__main__':
    if sys.argv[1:] == ['forget']: forget()
    elif sys.argv[1:] == ['old']: old(float(os.environ.get('R36_NOW') or time.time()))
    else: sys.exit('after-reset.py forget | old')
