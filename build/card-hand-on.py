# Checked-against: slot.sh (a side copied whole: tune2fs, fstab, extlinux labels), bring-over.sh PLACES (where the player's things lie), firstboot.sh, link.mjs (device.key, trusted.json), import-games.mjs (.from-my-drive.json), a card just written (TEST4's image: state, link and Wi-Fi folders are empty there). 25 Dec 2026
# A USED CARD MADE READY FOR SOMEBODY ELSE, in a computer's reader. The system, the kernel, the games and the console's own key stay; what its owner left goes, by the fixed list below and nothing else.
#   python3 -I card-hand-on.py DEVICE COPY_FOLDER look | go        as root. COPY_FOLDER: made by card-copy-first.sh from this very card; without it nothing is touched
# go: the side in use is cleaned, its free room is overwritten, then it is copied whole onto the other side, which held an older system. At the end every file that was to stay is compared by sum.
# First of all BOOT and the games drive are checked (a console switched off hard leaves faults in a FAT table, and Linux turns such a drive read-only in the middle of the work). look only says what is wrong; go repairs, says what that changed and checks again.
# Every end that is not PASSED is one STOP line that says how far it got. Before side b is opened for writing a second go carries on; after that it is refused, and card-put-back.sh is the way back.
# Names of networks and players are never shown, only how many; the full lists go into COPY_FOLDER, which only one account can read.
import hashlib, json, os, re, signal, subprocess, sys, time

DEV, COPY, MODE = sys.argv[1], sys.argv[2], sys.argv[3]
GAME = 'my-shatterlane-bench'
WANT = '0.3.12'
P = DEV + ('p' if DEV[-1].isdigit() else '')
ID = '52365301'
# on a system side: folders that are empty on a new card (what is in them goes, the folder stays)
EMPTY = ['opt/r36/state', 'opt/r36/state-trash', 'opt/r36-update', 'etc/NetworkManager/system-connections', 'var/lib/NetworkManager', 'var/lib/bluetooth', 'var/log/journal', 'var/lib/r36/test-runtimes', 'var/lib/r36/link/incoming', 'var/lib/r36/link/runtime-backup', 'var/lib/r36/saves-joined', 'games']
GONE = ['opt/r36/log.txt', 'opt/r36/log.txt.1', 'var/lib/r36/wpa.conf', 'var/lib/r36/link/trusted.json', 'var/lib/r36/setup-from-card.json', 'var/lib/r36/watched', 'etc/r36/test-key.pub', 'opt/r36/games/' + GAME]
# on BOOT and on the games drive
BOOT_GONE = ['r36-report.json', 'R36-REPORT.txt', 'r36-reports', 'r36-setup.json', 'r36-setup.done', 'r36-setup-reads.json', 'r36-wifi.json']
DRIVE_EMPTY = ['Saves', '.removed', '.r36']
DRIVE_GONE = ['r36-wifi.json']      # and the file my-shatterlane-bench came from, named by its own note

ZERO = int(os.environ.get('R36_HAND_ZERO_MB') or 1 << 20) << 20      # (only the emulator's test says less: its card lies in memory)

T0 = time.time()
M = {}
WORDS = []      # the Wi-Fi's name and password as this card holds them: looked for in everything that stays, never shown
PASS = []       # of these the passwords
MANY = {}       # (part, inode) -> the names of a file that has more than one
HELD = {}       # path -> it holds one of them


def say(*a): print('%4d s ' % (time.time() - T0), *a, flush=True)


AGAIN, BACK = 'go can be run again', 'go would be refused now, the way back is card-put-back.sh'
FAR = ['nothing was written in this run', 'BOOT and the games drive repaired at most, nothing removed: ' + AGAIN, 'BOOT is being cleaned, the games drive and both sides are as they were: ' + AGAIN, 'BOOT is clean, the games drive is being cleaned, both sides are as they were: ' + AGAIN,
       'BOOT and the games drive are clean, side b is being cleaned, side a is as it was: ' + BACK, 'side b is clean, side a is being written: ' + BACK, 'both sides are written, the comparison is not through: ' + BACK]
AT = 0


def stage(n):
    global AT
    AT = n
    if os.environ.get('R36_HAND_FAIL') == str(n): raise OSError(5, 'a fault made on purpose')      # (the test's)


def stop(why):
    say('STOP:', why, '| so far:', FAR[AT])
    for m in list(M): off(m)
    os._exit(1)


def fault(t, e, tb):
    while tb.tb_next: tb = tb.tb_next
    # (only the folder of a file: a network's file bears its name)
    stop('an error in line %d: %s%s' % (tb.tb_lineno, e.strerror if isinstance(e, OSError) else t.__name__, ', in ' + os.path.dirname(str(e.filename)) if isinstance(e, OSError) and e.filename else ''))


sys.excepthook = fault
for q in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP): signal.signal(q, lambda *a: stop('ended from outside'))


def run(*a, ok=(0,)):
    r = subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if r.returncode not in ok: stop('%s: %s' % (' '.join(a[:3]), r.stdout.decode(errors='replace')[-300:]))
    return r.stdout.decode(errors='replace')


def on(n, ro):
    d = '/run/r36-hand-on-%d' % n; os.makedirs(d, exist_ok=True)
    run('mount', '-o', ('ro,noload' if n in (2, 4) else 'ro') if ro else 'rw', P + str(n), d); M[n] = d; return d


def off(n):
    d = M.pop(n)
    for i in range(15):
        if subprocess.run(['umount', d], stderr=subprocess.DEVNULL).returncode == 0: os.rmdir(d); return
        time.sleep(1)
    stop(d + ' would not close')


def files(root):
    """every file, folder and link under root: path -> what it is"""
    out = {}
    for d, dirs, fs in os.walk(root):
        for n in dirs + fs:
            p = os.path.join(d, n); r = os.path.relpath(p, root); s = os.lstat(p)
            if os.path.islink(p): out[r] = 'link ' + os.readlink(p)
            elif os.path.isdir(p): out[r] = 'dir %o %d %d' % (s.st_mode, s.st_uid, s.st_gid)
            elif os.path.isfile(p):
                h = hashlib.sha256(); tail = b''
                try:
                    with open(p, 'rb') as f:
                        while b := f.read(1 << 20):
                            h.update(b)
                            if any(w in tail + b for w in WORDS): HELD[root + '/' + r] = 1
                            tail = b[-80:]
                except OSError: out[r] = 'UNREADABLE'; continue
                if s.st_nlink > 1: MANY.setdefault((root, s.st_ino), []).append(r)
                out[r] = 'file %o %d %d %s' % (s.st_mode, s.st_uid, s.st_gid, h.hexdigest())
            else: out[r] = 'other %o' % s.st_mode
    return out


def listed(all_, empty, gone):
    """exactly what goes: everything inside the folders of one list, and the entries of the other with all that is in them"""
    return {p for p in all_ if any(p.startswith(e + '/') for e in empty) or any(p == g or p.startswith(g + '/') for g in gone)}


def show(all_, empty, gone):
    go = listed(all_, empty, gone)
    for e in empty + gone:
        n = sum(1 for p in go if p == e or p.startswith(e + '/')); say('   %-46s %s' % (e, '%d go' % n if n else 'nothing there'))
    return go


def take(root, go, over=()):
    # (a file that is only taken away stays readable in the free room: those in the folders of over are written over first. Never one with a second name: that one may stay, and it is the same file)
    for p in go:
        f = os.path.join(root, p)
        if p.startswith(tuple(over)) and os.path.isfile(f) and not os.path.islink(f) and os.lstat(f).st_nlink == 1:
            with open(f, 'r+b', buffering=0) as g: left = os.fstat(g.fileno()).st_size; [g.write(bytes(min(left - i, 1 << 20))) for i in range(0, left, 1 << 20)]; os.fsync(g.fileno())
    for p in sorted(go, key=lambda x: x.count('/'), reverse=True):
        f = os.path.join(root, p)
        if os.path.isdir(f) and not os.path.islink(f): os.rmdir(f)
        else: os.unlink(f)


def note(name, data):
    with open(os.open(os.path.join(COPY, name), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w', encoding='utf-8', errors='surrogateescape') as f: f.write('\n'.join(sorted(data)) + '\n')


# (said by the check of any drive that was not closed, or of a sound one: no fault)
QUIET = re.compile(r'^\s*$|^fsck\.fat |differences between boot sector|mostly harmless|^\s*65:|Not automatically fixing|Dirty bit is set|Automatically removing dirty|Leaving filesystem unchanged|[Ff]ree cluster summary|Auto-correcting|\d+ files, \d+/\d+ clusters|Filesystem was changed|Writing changes')


def fat(n):
    """the check of a FAT drive, reading only: (was it not closed, the lines that name a fault)"""
    r = subprocess.run(['fsck.vfat', '-n', P + str(n)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT); t = r.stdout.decode(errors='replace')
    if r.returncode not in (0, 1): stop('the check of part %d did not run: %s' % (n, t[-200:]))
    return 'Dirty bit is set' in t, [l.strip() for l in t.split('\n') if not QUIET.search(l)]


def other(x, y): return sorted(k for k in set(x) | set(y) if x.get(k) != y.get(k))


def head(dev, n=256 << 20):
    h = hashlib.sha256()
    with open(dev, 'rb') as f:
        while n and (b := f.read(min(n, 4 << 20))): h.update(b); n -= len(b)
    return h.hexdigest()


def head_zst(f, n=256 << 20):
    h = hashlib.sha256(); p = subprocess.Popen(['zstd', '-dcq', f], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    while n and (b := p.stdout.read(min(n, 4 << 20))): h.update(b); n -= len(b)
    p.stdout.close(); p.wait(); return h.hexdigest()


def whole(dev):
    subprocess.run(['blockdev', '--flushbufs', dev]); h = hashlib.sha256(); n = k = 0; tail = b''
    with open(dev, 'rb') as f:
        while b := f.read(4 << 20): h.update(b); n += sum(1 for w in WORDS if w not in PASS and w in tail + b); k += sum(1 for w in PASS if w in tail + b); tail = b[-80:]
    say('   %s, every byte of it: the Wi-Fi password in %d places, its name in %d' % (dev, k, n)); k and stop('the password can still be read on it'); return h.hexdigest()


if MODE not in ('look', 'go') or os.geteuid(): sys.exit('look or go, as root')
for n in (1, 2, 3, 4):
    if not os.path.exists(P + str(n)): stop('part %d is not there: not our kind of card' % n)
    if subprocess.run(['findmnt', '-n', P + str(n)], stdout=subprocess.DEVNULL).returncode == 0: stop(P + str(n) + ' is in use here')
if subprocess.run(['sha256sum', '-c', '--quiet', 'SUMS'], cwd=COPY).returncode: stop('the copy is not whole')
if head(P + '4') != head_zst(os.path.join(COPY, 'part4.zst')) or head(P + '2') != head_zst(os.path.join(COPY, 'part2.zst')): stop('the copy is not of this card as it is now (after a go that stopped: card-put-back.sh)')
say('the copy is whole and of this card')

# are the drives sound
LOOK = MODE == 'look'; mended = {1: [], 3: []}
for n, what in ((1, 'BOOT'), (3, 'the games drive')):
    dirty, bad = fat(n); say('%s: %s, %s' % (what, 'not closed last time' if dirty else 'closed properly', 'FAULTS:' if bad else 'no faults'))
    for l in bad[:30]: say('     ', l)
    if LOOK or not (dirty or bad): continue
    stage(1); x = files(on(n, True)) if bad else {}
    if bad: off(n)
    run('fsck.vfat', '-a', P + str(n), ok=(0, 1)); subprocess.run(['blockdev', '--flushbufs', P + str(n)])
    if bad: mended[n] = other(x, files(on(n, True))); off(n)
    say('   repaired. Files it changed, renamed, cut or took away: %d' % len(mended[n]), mended[n])
    if any(fat(n)): stop(what + ' is still not sound after the repair')
    say('   checked again: sound')
if 'needs_recovery' in run('dumpe2fs', '-h', P + '4'):
    say('side b: not closed last time' + ('' if LOOK else ', what was still waiting is written now'))
    if not LOOK: FAR[1:4] = [t.replace(AGAIN, BACK) for t in FAR[1:4]]; stage(1); on(4, False); off(4)

# the start: which side is in use, and that the two start lines differ only in their side
b = on(1, True); ext = open(b + '/extlinux/extlinux.conf', encoding='utf-8').read().replace('\r', ''); st = open(b + '/r36slot.txt', encoding='utf-8').read().replace('\r', '')
sides = {}
for block in re.split(r'(?m)^LABEL ', ext)[1:]:
    lab, body = block.split('\n', 1); sides[lab.strip()] = '\n'.join(l.strip() for l in body.split('\n') if l.strip())
plain = lambda t: re.sub(ID + '-0[24]', ID + '-0X', re.sub(r'r36slot=[ab]', 'r36slot=X', re.sub(r'(?m)^MENU LABEL.*$', '', t)))
say('starts:', re.findall(r'(?m)^DEFAULT .*', ext), '|', ' '.join(st.split()))
if 'a' not in sides or 'b' not in sides: stop('no two sides in the start file')
if re.findall(r'(?m)^DEFAULT (.*)', ext) != ['b']: stop('the side in use is not b')
if plain(sides['a']) != plain(sides['b']): stop('the two start lines differ in more than the side')
if ID + '-02' not in sides['a'] or ID + '-04' not in sides['b']: stop('the start lines name other parts than expected')
if 'trial' in sides['b']: stop('the start line of b is a test one')

# what is there, and what of it goes
s = on(4, True); v = open(s + '/etc/r36/version', encoding='utf-8').read().split()[-1]
if v != WANT: stop('side b is ' + v)
d = on(3, True); src = ''
try: src = json.load(open(s + '/opt/r36/games/' + GAME + '/.from-my-drive.json')).get('from') or ''
except OSError: pass
if src and ('/' in src or src.startswith('.') or not os.path.exists(os.path.join(d, src))): src = ''
c = s + '/etc/NetworkManager/system-connections'
for f in os.listdir(c) if os.path.isdir(c) else []:
    for k, w in re.findall(r'(?m)^(ssid|psk)=(.*)$', open(c + '/' + f, encoding='utf-8', errors='replace').read()): WORDS += [w.encode()] if len(w) >= 6 else []; PASS += [w.encode()] if k == 'psk' and len(w) >= 6 else []
WORDS = sorted(set(WORDS)); PASS = sorted(set(PASS)); say('looked for: %d names and %d passwords of a Wi-Fi' % (len(WORDS) - len(PASS), len(PASS)))
say('reading everything that is there'); was = {1: files(b), 3: files(d), 4: files(s)}
# (what a repair saves of a broken file, FSCK0000.REC and so on: a piece of somebody's file, it goes too)
rec = lambda n: sorted(k for k in was[n] if re.fullmatch(r'FSCK\d{4}\.REC', k))
say('BOOT:'); go1 = show(was[1], [], BOOT_GONE + rec(1))
say('games drive:'); go3 = show(was[3], DRIVE_EMPTY, DRIVE_GONE + ([src] if src else []) + rec(3))
say('side b, ' + v + ':'); go4 = show(was[4], EMPTY, GONE)
dead = [k for i in was for k in was[i] if was[i][k] == 'UNREADABLE']; say('files that cannot be read: %d' % len(dead), dead)
if dead and not LOOK: stop('%d files cannot be read' % len(dead))
cut = [k for i, g in ((1, go1), (3, go3)) for k in mended[i] if k not in g]
if cut: stop('the repair changed files that are not on the list: ' + ' | '.join(cut))
note('list-boot.txt', go1); note('list-drive.txt', go3); note('list-side-b.txt', go4)
# a file on the list that has a second name (a hard link): counted, and when the second name stays it must hold nothing of an owner
SECRET = ('etc/NetworkManager/', 'opt/r36/state/', 'var/lib/r36/saves-joined/', 'games/', 'var/lib/bluetooth/')
both = half = 0; owner = []
for (root, _), names in MANY.items():
    g = go4 if root == s else set(); a, z = [x for x in names if x in g], [x for x in names if x not in g]
    if not a: continue
    if z or os.lstat(root + '/' + a[0]).st_nlink > len(names): half += 1
    else: both += 1; continue
    if any(x.startswith(SECRET) or root + '/' + x in HELD for x in a): owner.append(a[0])
say('files on the list with a second name: %d with every name on the list, %d whose second name stays (these are taken off the list\'s place only, never written over)' % (both, half))
if owner: stop('%d files of an owner would stay under a second name, the first in %s' % (len(owner), os.path.dirname(owner[0])))
top = lambda all_, go, pre: ' | '.join(sorted(x[len(pre):] for x in all_ if x.startswith(pre) and '/' not in x[len(pre):] and x not in go))
say('stays on BOOT:', top(was[1], go1, '')); say('stays on the games drive:', top(was[3], go3, ''))
for q in ('var/lib/r36/', 'var/lib/r36/link/', 'etc/r36/', 'opt/', 'root/', 'root/.ssh/', 'root/.config/', 'root/.cache/', 'var/log/', 'home/', 'opt/r36/games/'): say('stays in ' + q + ':', top(was[4], go4, q))
left = [q for q in HELD if not any(q == M[n] + '/' + x for n, g in ((1, go1), (3, go3), (4, go4)) for x in g)]; say('of what stays, %d files hold the Wi-Fi name or password' % len(left), left)
say('name:', open(s + '/etc/hostname').read().strip(), '| its own key:', 'there' if 'var/lib/r36/link/device.key' in was[4] else 'NOT THERE')
if LOOK:
    a = on(2, True); key = '/var/lib/r36/link/device.key'; kb = lambda r: open(r + key, 'rb').read() if os.path.exists(r + key) else None; say('side a:', open(a + '/etc/r36/version').read().strip(), '| Wi-Fi names:', len(os.listdir(a + '/etc/NetworkManager/system-connections')), '| the same own key as side b:', kb(a) is not None and kb(a) == kb(s))
    for m in list(M): off(m)
    say('ONLY LOOKED, nothing was written'); sys.exit(0)

for m in list(M): off(m)
stage(2); take(on(1, False), go1, ['FSCK']); os.sync(); off(1)
stage(3); d = on(3, False); take(d, go3, ['Saves/', 'FSCK']); os.sync(); say('trimmed:', run('fstrim', '-v', d, ok=(0, 1, 32)).strip()[-120:]); off(3)
s = on(4, False); stage(4); take(s, go4, ['']); os.sync()
# (ext4 keeps a little room back even from root: given free for this, or it would stay as it was)
r = '/sys/fs/ext4/%s/reserved_clusters' % os.path.basename(os.path.realpath(P + '4')); kept = open(r).read(); open(r, 'w').write('0')
z = os.path.join(s, 'zero.fill'); n = 0
with open(z, 'wb', buffering=0) as f:
    try:
        while n < ZERO: n += f.write(bytes(4 << 20))
    except OSError: pass
    os.fsync(f.fileno())
os.unlink(z); os.sync(); open(r, 'w').write(kept); say('%d MB of free room on side b overwritten' % (n >> 20))
off(4); run('e2fsck', '-fy', P + '4', ok=(0, 1))

# the other side: the same system, whole
if run('blockdev', '--getsize64', P + '2') != run('blockdev', '--getsize64', P + '4'): stop('the two sides are not the same size')
stage(5); h = hashlib.sha256()
with open(P + '4', 'rb') as f, open(P + '2', 'r+b') as g:
    while x := f.read(4 << 20): h.update(x); g.write(x)
    g.flush(); os.fsync(g.fileno())
say('copied onto side a')
if whole(P + '2') != h.hexdigest(): stop('side a reads back different')
run('tune2fs', '-U', 'random', '-L', 'r36system-a', P + '2'); a = on(2, False); f = a + '/etc/fstab'; t = open(f).read(); t2 = re.sub(r'(?m)^PARTUUID=%s-04 / ' % ID, 'PARTUUID=%s-02 / ' % ID, t)
if t2 == t: stop('no line for / in the list of drives')
with open(f, 'w') as h: h.write(t2)
os.sync(); off(2); run('e2fsck', '-fn', P + '2'); run('e2fsck', '-fn', P + '4'); say('side a names itself')

# read again from the card: gone is the list and nothing but the list
for i in (1, 2, 3, 4): subprocess.run(['blockdev', '--flushbufs', P + str(i)])
stage(6); bad = 0; HELD.clear()
for i, go, what in ((1, go1, 'BOOT'), (3, go3, 'games drive'), (4, go4, 'side b')):      # (side a was compared to the byte with side b, and since then only its number, its name and one line changed)
    left = {k: w for k, w in was[i].items() if k not in go}; now = files(on(i, True))
    miss = [k for k in left if k not in now]; new = [k for k in now if k not in left]; diff = [k for k in left if k in now and left[k] != now[k]]
    say('%s: %d gone, %d stayed the same, %d missing, %d new, %d changed' % (what, len(go), len(left) - len(miss) - len(diff), len(miss), len(new), len(diff)), (miss + new + diff)[:4]); bad += len(miss) + len(new) + len(diff)
for m in list(M): off(m)
if HELD: stop('the Wi-Fi name or password is still in ' + ' '.join(HELD))
if bad: stop('something else than the list is different')
for n in (1, 3):
    if any(fat(n)): stop('part %d is not sound at the end' % n)
say('PASSED: the list and nothing but the list is gone, both sides are ' + WANT)
