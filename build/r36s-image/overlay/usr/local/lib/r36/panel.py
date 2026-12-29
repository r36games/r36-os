#!/usr/bin/python3
# Screen check for consoles sold with different panels under one name (R36S clones).
# Until a button has been pressed once, each start waits 90 s for a press. No press: the next
# device tree in the board's list goes into extlinux.conf and the console powers off; the next
# press of power starts it with that panel. One button press locks the panel for good.
# THE BOARD NAMED ON THE COMPUTER (28 Dec 2026, docs/first-start.md "The board"): when the desktop app's checker or
# build/boards/board-card.sh left BOOT/r36-board.json, that file leads: a board it is sure of is locked at once; a list of
# candidates is tried in turn with no power press (60 s for any button, then the console starts again by itself with the next),
# every file twice, then a sign (three tones, the lights) and off. With no such file nothing here is different from before.
import json, os, select, struct, subprocess, sys, time
BOOT = os.environ.get('R36_BOOT') or '/boot/firmware'; OK = BOOT + '/r36-panel-ok'; TRY = BOOT + '/r36-panel-try'; EXT = BOOT + '/extlinux/extlinux.conf'
def use(old, new):
    """the screen's board file in every file the bootloader may start from: extlinux.conf, and good.conf and factory.conf, which it turns to after a start that failed (24 Dec 2026: they kept the first screen, so a V2
    Ultra had one start with a black screen after a frozen one). The spare ones first: a cut in between leaves extlinux.conf as it was, and this runs again at the next start"""
    for f in (BOOT + '/extlinux/factory.conf', BOOT + '/extlinux/good.conf', EXT):
        try: txt = open(f).read()
        except OSError:
            if f == EXT: raise
            continue
        if old is None: out = '\n'.join(l[:l.rindex('/dtb/') + 5] + new + l[len(l.rstrip()):] if plain(l) else l for l in txt.split('\n'))   # (the board mode: whatever name is there)
        else: out = '\n'.join(l.replace('/dtb/' + old, '/dtb/' + new) if l.strip().startswith('FDT') and l.strip().endswith('/dtb/' + old) else l for l in txt.split('\n'))
        if out == txt: continue
        with open(f + '.new', 'w') as o: o.write(out); o.flush(); os.fsync(o.fileno())
        os.replace(f + '.new', f)
    os.sync()
if os.path.exists(OK): sys.exit(0)
# ---- the board named on the computer. Nothing below this line and above "dev =" runs on a card with no BOOT/r36-board.json ----
BOARD, LOG, RES, READ = BOOT + '/r36-board.json', BOOT + '/r36-board-log.txt', BOOT + '/r36-board-result.json', BOOT + '/r36-panel-read'
def plain(l):
    """a start file's line that names a board file in BOOT/dtb (not a trial label's own folder)"""
    w = l.split(); return len(w) == 2 and w[0] == 'FDT' and w[1].startswith('/dtb/') and '/' not in w[1][5:]
def fdts(f): return [l.split()[1][5:] for l in open(f).read().split('\n') if plain(l)]
def there(n):
    """a board file that is on BOOT/dtb and whole (its own header says how long it is: one cut short would never start)"""
    if not (isinstance(n, str) and n.endswith('.dtb') and '/' not in n and '\\' not in n): return False
    try:
        with open(BOOT + '/dtb/' + n, 'rb') as f: h = f.read(8); return len(h) == 8 and h[:4] == b'\xd0\x0d\xfe\xed' and 8 < struct.unpack('>I', h[4:])[0] <= os.fstat(f.fileno()).st_size
    except (OSError, ValueError): return False
def pressed(wait):
    """True when a person pressed a button in `wait` seconds (R36_PANEL_WAIT instead, when set): any key but power (116), on any input device,
    that went down AND came up. A board file of another family listens on the wrong pins, and such a file must never lock itself: what is down
    already when the wait starts, or goes down and stays, is a wire and not a finger, and so is a key that goes down more than 12 times in the
    second after its first press (a loose line). The clock is one nobody sets (the first start sets the time) and it stands still in sleep"""
    import fcntl
    end = time.monotonic() + float(os.environ.get('R36_PANEL_WAIT') or wait); look = 0
    fds, held, down, times, due, wires = {}, set(), set(), {}, {}, set()
    while True:
        now = time.monotonic()
        if now >= look:      # (once a second: a pad whose driver comes late is heard too)
            look = now + 1
            try: names = [x for x in sorted(os.listdir('/dev/input')) if x.startswith('event') and x not in fds.values()]
            except OSError: names = []
            for x in names:
                try: fd = os.open('/dev/input/' + x, os.O_RDONLY | os.O_NONBLOCK)
                except OSError: continue
                fds[fd] = x
                try: bits = fcntl.ioctl(fd, 0x80604518, bytes(96))      # (EVIOCGKEY: every key that is down now)
                except OSError: bits = b''
                held |= {(x, c) for c in range(8 * len(bits)) if bits[c >> 3] >> (c & 7) & 1}
        r, _, _ = select.select(list(fds), [], [], 0.1 if due or down else max(0, min(1, end - now)))
        now = time.monotonic()
        for fd in r:
            try: data = os.read(fd, 24 * 64)
            except BlockingIOError: continue
            except OSError: os.close(fd); del fds[fd]; continue
            for i in range(0, len(data) - 23, 24):
                _, _, typ, code, val = struct.unpack('llHHi', data[i:i + 24]); k = (fds[fd], code)
                if typ != 1 or code == 116 or k in wires: continue
                if val == 1: down.add(k); times[k] = times.get(k, 0) + 1
                elif val == 0:
                    if k in down and k not in held: due.setdefault(k, (now + 1, times[k]))
                    down.discard(k); held.discard(k)
        for k, (t, n) in list(due.items()):
            if now < t: continue
            if times[k] - n <= 12: return True
            del due[k]; down.discard(k); wires.add(k); print('not a finger: key %d of %s' % (k[1], k[0]))
        if not due and now >= end + (3 if down else 0): return False      # (a button that is down when the time is up has 3 s to come up)
def up():
    try: return round(float(open('/proc/uptime').read().split()[0]), 1)
    except Exception: return 0
def put(f, txt):
    """one whole file the safe way, as use() writes a start file: beside it, synced, then moved over the old one"""
    try:
        with open(f + '.new', 'w') as o: o.write(txt); o.flush(); os.fsync(o.fileno())
        os.replace(f + '.new', f)
    except OSError:      # (a full BOOT: the half file does not stay and take room)
        try: os.remove(f + '.new')
        except OSError: pass
        raise
def log(dtb, how, button, nxt):
    """one line in BOOT/r36-board-log.txt, at most 40, the oldest dropped. Five parts with " | " between them:
    seconds since power on | the board file this start used | how it was chosen | waiting, press, no press or - | what comes next"""
    line = ' | '.join(str(x).replace('|', '/').replace('\n', ' ') for x in (up(), dtb, how, button, nxt)); print(line)
    try:
        try: old = open(LOG).read().split('\n')
        except OSError: old = []
        put(LOG, '\n'.join(([l for l in old if l] + [line])[-40:]) + '\n'); os.sync()
    except Exception as e: print('the line did not reach the card:', e)
def sign(n):
    """a sign for a console whose screen is dark: n short tones through the default sound device (aplay is on every card) and every
    plain light under /sys/class/leds blinked n times and left as it was. Never an error: what cannot be done is said and left out"""
    p = None
    try:
        import math
        r = 16000; one = b''.join(struct.pack('<h', int(9000 * math.sin(6.2832 * 880 * i / r) * min(1, i / 160, (2400 - i) / 160))) for i in range(2400))
        pcm = b'\0' * 6400 + (one + b'\0' * 4800) * n
        wav = b'RIFF' + struct.pack('<I', 36 + len(pcm)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, r, 2 * r, 2, 16) + b'data' + struct.pack('<I', len(pcm)) + pcm
        p = subprocess.Popen([os.environ.get('R36_APLAY') or 'aplay', '-q', '-'], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        p.stdin.write(wav); p.stdin.close()
    except Exception as e: print('no tone:', e)
    try:
        root = os.environ.get('R36_LEDS') or '/sys/class/leds'; was = []
        for d in sorted(os.listdir(root)):
            d = root + '/' + d
            try:
                if os.path.exists(d + '/pulse'): continue      # (a light with colours of its own takes a brightness as a colour, and it cannot be read back: left alone)
                b, m = open(d + '/brightness').read().strip(), open(d + '/max_brightness').read().strip()
                try: t = open(d + '/trigger').read(); t = t[t.index('[') + 1:t.index(']')]
                except (OSError, ValueError): t = None
                was.append((d, b, m, t))
            except OSError: pass
        def w(f, v):
            try:
                with open(f, 'w') as o: o.write(v)
            except OSError: pass
        for i in range(2 * n):
            for d, b, m, t in was: w(d + '/brightness', (b if i % 2 else '0') if b != '0' else ('0' if i % 2 else m))
            time.sleep(float(os.environ.get('R36_BLINK') or 0.25))
        for d, b, m, t in was:      # (a light that follows something, as a card light does, follows it again; the others have their own value back already)
            if t and t != 'none': w(d + '/trigger', t)
        print('the sign: %d tone(s), %d light(s)' % (n, len(was)))
    except Exception as e: print('no lights:', e)
    try: p and p.wait(timeout=6)
    except Exception as e: print('the tone did not end:', e)
def board():
    """BOOT/r36-board.json leads this start. Returns only when the card must go on as if the file were not there"""
    try:
        b = json.load(open(BOARD))
        if not isinstance(b, dict): raise ValueError('it is not a record')
    except Exception as e: print('r36-board.json cannot be read, so this card goes on as if it were not there:', e); return
    # a name counts only when it is on BOOT/dtb AND the card was made for it: the device's "panels" or "more_boards" (the build
    # puts the charging limit into those files and no others)
    try: d = json.load(open(os.environ.get('R36_DEVICE') or '/etc/r36/device.json')); made = [x for k in ('panels', 'more_boards') for x in (d.get(k) if isinstance(d.get(k), list) else [])]
    except Exception as e: made = []; print('the device\'s own list cannot be read:', e)
    dtb = b.get('dtb'); want = b.get('candidates') if isinstance(b.get('candidates'), list) else []; C, gone = [], []
    for n in ([dtb] if dtb is not None and dtb not in want else []) + want:
        if n not in C and n not in gone: (C if there(n) and n in made else gone).append(n)
    def names(f):
        try: return fdts(f)
        except (OSError, ValueError): return []
    cur = (names(EXT) or [None])[0]
    if cur is None:      # (a write cut by the power: the bootloader started from a spare one, which is put back in its place, as try-init.sh does)
        for f in (BOOT + '/extlinux/good.conf', BOOT + '/extlinux/factory.conf'):
            if names(f):
                try: put(EXT, open(f).read()); os.sync(); cur = names(EXT)[0]; print('extlinux.conf put back from', f)
                except (OSError, IndexError) as e: print('extlinux.conf cannot be put back:', e)
                break
    if cur is None: log('-', 'r36-board.json', '-', 'no start file names a board file: the card goes on with its own list'); return
    if gone: log(cur, 'r36-board.json', '-', 'not whole on this card, or not one it was made for, left out: ' + ', '.join(str(n).encode('ascii', 'replace').decode() for n in gone))
    def res(result, now, starts, tried, waiting=False): put(RES, json.dumps({'format': 1, 'result': result, 'dtb': now, 'kind': b.get('kind'), 'how': b.get('how'), 'candidates': C, 'tried': tried, 'starts': starts, 'waiting': waiting, 'at': up()}) + '\n'); os.sync()
    def again(): os.sync(); subprocess.run(['systemctl', 'reboot']); sys.exit(0)
    def off(): os.sync(); subprocess.run(['systemctl', 'poweroff']); sys.exit(0)
    heard = []      # (what the wait of this start said, once there was one)
    def choose():
        # 1. the app is sure: its board file in the three start files, locked, and one restart if this start used another
        if b.get('sure') is True and dtb in C:
            right = {n for f in (BOOT + '/extlinux/factory.conf', BOOT + '/extlinux/good.conf', EXT) for n in names(f)} == {dtb}
            if right: heard.append(True)      # (nothing to start again: this console stays on, also when the lock cannot be written)
            else: use(None, dtb)
            put(OK, dtb + ' app\n'); res('named', dtb, 0, [])
            if right: log(dtb, 'named by the app', '-', 'locked: this board file stays'); sys.exit(0)
            log(cur, 'named by the app: ' + dtb, '-', 'the start files are put right; starts again once with ' + dtb); again()
        # 2. a list: each file in turn, no power press, every one twice
        if not C: log(cur, 'r36-board.json', '-', 'none of its board files can be used on this card: the card goes on with its own list'); return
        try: r = json.load(open(RES)); r = r if isinstance(r, dict) and r.get('candidates') == C else {}     # (what was tried so far counts only for this same list)
        except (OSError, ValueError): r = {}
        good = type(r.get('starts')) is int and r['starts'] >= 0 and r.get('result') in ('trying', 'no picture seen')
        starts = r['starts'] if good else 0; tried = [n for n in r['tried'] if n in C] if good and isinstance(r.get('tried'), list) else []
        used_up = good and r['result'] == 'no picture seen'
        def turn(n):
            """board file n had its turn and nobody pressed; True when that was the last turn of all"""
            nonlocal starts
            starts += 1; n in tried or tried.append(n); return starts >= 2 * len(C)
        def go_on(how, why=''):
            """the next file, and the console starts again by itself; or the end"""
            if turn(cur):      # (the first of the list for whoever switches it on again: it starts that one and waits, and never begins the round again by itself)
                use(None, C[0]); res('no picture seen', C[0], starts, tried); log(cur, how, 'no press', why + 'every file tried twice: the sign, then off; the card goes back to the computer'); sign(3); off()
            nxt = C[(C.index(cur) + 1) % len(C)]
            use(None, nxt); res('trying', nxt, starts, tried); log(cur, how, 'no press', why + 'starts again by itself with ' + nxt); sign(1); again()
        if cur not in C: use(None, C[0]); log(cur, 'not on the list of %d' % len(C), '-', 'starts again with ' + C[0]); again()
        place = lambda: 'list used up, its first file again' if used_up else 'list %d of %d, start %d of %d' % (C.index(cur) + 1, len(C), starts + 1, 2 * len(C))
        # the start before this one ended inside its wait: somebody switched a dark console off. That was its turn: the same dark file is not shown
        # again and again. (Another file in the start files by now: the wait was over, and only its count had not reached the card)
        if good and not used_up and r.get('waiting') is True and r.get('dtb') in C:
            if r['dtb'] == cur: go_on(place(), 'switched off while it waited: ')
            if turn(r['dtb']): used_up = True; res('no picture seen', cur, starts, tried)
        if not os.path.exists(READ) and not used_up:      # (first, as without a list: the console's own system may say which screen this is)
            put(READ, 'read\n'); os.sync()
            try:
                sys.path.insert(0, os.path.dirname(os.path.realpath(__file__))); import panel_match
                m = panel_match.match(C, BOOT + '/dtb')
            except Exception as e: m = None; print('panel read failed:', e)
            if m:
                use(None, m[0]); put(OK, m[0] + ' read\n'); res('read', m[0], starts, tried)
                log(cur, 'list of %d' % len(C), '-', "read from the console's own system: %s, %d of %d commands; %s" % (m + ('locked: this board file stays' if m[0] == cur else 'starts again once with it',)))
                if m[0] != cur: again()
                sys.exit(0)
        how = place(); log(cur, how, 'waiting', 'waits %g s for any button' % float(os.environ.get('R36_PANEL_WAIT') or 60))
        if not used_up: res('trying', cur, starts, tried, waiting=True)
        heard.append(pressed(60))
        if heard[0]:
            use(None, cur); put(OK, cur + ' pressed\n'); res('pressed', cur, starts + (not used_up), tried + [cur] * (cur not in tried))
            log(cur, how, 'press', 'locked: this board file stays'); sys.exit(0)
        if used_up: log(cur, how, 'no press', 'nothing more is tried: the sign, then off; the card goes back to the computer'); sign(3); off()
        go_on(how)
    try: return choose()
    except Exception as e: print('the card does not take what this start has to write (BOOT full, or the card itself):', type(e).__name__, e)
    # nothing can be kept, so nothing is started again: that would go round for ever. A console somebody uses stays on; a dark one says so and goes off
    for f in ('factory', 'good', 'extlinux'):
        try: os.remove(BOOT + '/extlinux/%s.conf.new' % f)
        except OSError: pass
    if not heard: heard.append(pressed(60))
    if heard[0]: sys.exit(0)
    sign(3); off()
if os.path.exists(BOARD): board()
# ---- from here on: as before 28 Dec 2026, a card nobody named ----
dev = json.load(open(os.environ.get('R36_DEVICE') or '/etc/r36/device.json')); panels = dev.get('panels', [])
if len(panels) < 2: open(OK, 'w').write('single\n'); sys.exit(0)
cur = [l.split('/')[-1].strip() for l in open(EXT) if l.strip().startswith('FDT')][0]
# first: read which screen this is from the console's own system (panel_match.py); a sure answer needs no button press
TRIED = BOOT + '/r36-panel-read'
if not os.path.exists(TRIED):
    open(TRIED, 'w').write('read\n'); os.sync()
    try:
        sys.path.insert(0, os.path.dirname(os.path.realpath(__file__))); import panel_match
        m = panel_match.match(panels, BOOT + '/dtb')
    except Exception as e: m = None; print('panel read failed:', e)
    if m:
        print('screen read from the console: %s, %d of %d commands' % m)
        open(OK, 'w').write(m[0] + ' read\n')
        if m[0] != cur:
            use(cur, m[0])
            subprocess.run(['systemctl', 'poweroff'])   # (the right screen from the next power on; one press of power)
        sys.exit(0)
fds = []
for n in sorted(os.listdir('/dev/input')):
    if n.startswith('event'):
        try: fds.append(os.open('/dev/input/' + n, os.O_RDONLY | os.O_NONBLOCK))
        except OSError: pass
end = time.time() + float(os.environ.get('R36_PANEL_WAIT') or 90)
while time.time() < end:
    r, _, _ = select.select(fds, [], [], 1)
    for fd in r:
        try: data = os.read(fd, 24 * 64)
        except OSError: continue
        for i in range(0, len(data) - 23, 24):
            _, _, typ, code, val = struct.unpack('llHHi', data[i:i + 24])
            if typ == 1 and val == 1 and code != 116:  # any button except power
                open(OK, 'w').write(cur + '\n'); os.sync(); sys.exit(0)
tries = int(open(TRY).read() or 0) if os.path.exists(TRY) else 0
if tries >= 2 * len(panels): sys.exit(0)  # every panel tried twice: keep the last one
nxt = panels[(panels.index(cur) + 1) % len(panels)] if cur in panels else panels[0]
use(cur, nxt); open(TRY, 'w').write(str(tries + 1)); os.sync()
subprocess.run(['systemctl', 'poweroff'])
