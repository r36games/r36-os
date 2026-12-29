#!/bin/bash
# Checked-against: build/patch-image.sh (mtools with -i on the BOOT part, MTOOLS_SKIP_CHECK=1, README.txt's first line, device.json to
# /etc/r36/device.json), build/r36s-image/assemble.sh (extlinux.conf, good.conf, factory.conf; labels a and b), overlay panel.py (use():
# the spare start files first; what it does with BOOT/r36-board.json), r36-panel.service (r36-panel-ok there: the first-start check never
# runs, so that file is written LAST), devices/kinds.json and docs/boards-kinds.md (format 1), build/r36s-image/mkimg.py (an MBR card). 28 Dec 2026.
#
# THE IMAGE FOR BOARD X, with no desktop app. It makes, in a card image, the same edits the app's board check makes on a card:
#   the board file's name on the FDT line of the three start files, BOOT/r36-board.json ("made for this board", sure), BOOT/r36-panel-ok.
# Nothing else on the card changes; the bootloader and the system parts are not touched. No root: mtools works inside the image file.
#
#   build/boards/board-card.sh IMAGE KIND_OR_BOARD_FILE [OUT]
#     IMAGE                a card image, unpacked (.img)
#     KIND_OR_BOARD_FILE   a kind's id from devices/kinds.json (r36s-clone-type2-amp), or a board file's name (rk3326-....dtb)
#     OUT                  the image to make; default IMAGE's name with -<kind or board> before .img. OUT the same file as IMAGE: that file
#                          itself is edited (give it a copy you made).
#   KINDS=file             another table of kinds (default devices/kinds.json of this repository)
#   DEVICE_JSON=file       the device file the image was built from. Default: /etc/r36/device.json read out of the image's system part
#                          (debugfs, when it is installed); else the folder under devices/ whose "name" is on the first line of the image's
#                          README.txt; else devices/r36s/device.json.
# It refuses: a kind that cannot run this system (another chip), a kind with no board file yet, a board file that is not in the image's
# BOOT/dtb or is cut short there, one that is in neither "panels" nor "more_boards" of the image's device (the console would not use it, and the build gave it
# no charging limit), an image whose BOOT has no extlinux/extlinux.conf, and an OUT that is there already.
# At the end it reads the image back and prints what the card now starts. Test: build/boards/test-board-card.sh
set -euo pipefail
R=$(cd "$(dirname "$0")/../.." && pwd)
if [ $# -lt 2 ] || [ $# -gt 3 ]; then sed -n '7,22p' "$0" | sed 's/^# \{0,1\}//'; exit 2; fi
for t in mcopy mdir mtype mdel python3; do command -v $t >/dev/null || { echo "board-card: $t is needed (mcopy, mdir, mtype and mdel come with mtools)"; exit 2; }; done
export MTOOLS_SKIP_CHECK=1
exec python3 - "$R" "$@" <<'PY'
import json, os, shutil, struct, subprocess, sys, tempfile
R, IMG, WHAT = sys.argv[1:4]; OUT = sys.argv[4] if len(sys.argv) > 4 else None
def stop(msg): print('board-card: ' + msg); sys.exit(1)
def run(*a): return subprocess.run(list(a), capture_output=True)

# ---- which board file
if not os.path.isfile(IMG): stop('no such image: ' + IMG)
with open(IMG, 'rb') as f: head = f.read(512)
if head[:6] == b'\xfd7zXZ\0' or head[:4] == b'\x28\xb5\x2f\xfd' or head[:2] == b'\x1f\x8b': stop(IMG + ' is packed: unpack it first (xz -dk, zstd -dk)')
KINDS = os.environ.get('KINDS') or R + '/devices/kinds.json'
try: kinds = json.load(open(KINDS, encoding='utf-8')).get('kinds') or []
except OSError: kinds = None
except ValueError as e: stop('the table of kinds cannot be read (%s): %s' % (KINDS, e))
if WHAT.endswith('.dtb'):
    dtb = WHAT; kind = next((k for k in kinds or [] if k.get('dtb') == dtb and k.get('runs') is not False), None)
else:
    if kinds is None: stop('no table of kinds at %s: give a board file name (rk3326-....dtb), or KINDS=<file>' % KINDS)
    kind = next((k for k in kinds if k.get('id') == WHAT), None)
    if not kind: stop('no kind "%s" in %s (%d kinds; ids look like %s)' % (WHAT, KINDS, len(kinds), ', '.join(str(k.get('id')) for k in kinds[:3])))
    if kind.get('runs') is False: stop('the kind "%s" cannot run this system: %s' % (WHAT, kind.get('why_not') or 'it has another main chip'))
    dtb = kind.get('dtb')
    if not dtb: stop('the kind "%s" has no board file yet (its "dtb" is empty in %s)' % (WHAT, KINDS))
if not isinstance(dtb, str) or not dtb.endswith('.dtb') or '/' in dtb or '\\' in dtb or ' ' in dtb: stop('not a board file name: %r' % (dtb,))
kid = kind.get('id') if kind else None

# ---- where BOOT is: the image's own partition table
if head[510:512] != b'\x55\xaa': stop(IMG + ' has no partition table')
parts = [(head[446 + 16 * i], head[446 + 16 * i + 4]) + struct.unpack('<II', head[446 + 16 * i + 8:446 + 16 * i + 16]) for i in range(4)]     # (bootable mark, type, first sector, sectors)
if any(t == 0xee for _, t, _, _ in parts): stop(IMG + ' has a GPT partition table; our cards have an MBR one')
fat = [p for p in parts if p[1] in (0x01, 0x04, 0x06, 0x0b, 0x0c, 0x0e) and p[3]]
boot = next((p for p in fat if p[0] == 0x80), fat[0] if fat else None)
if not boot: stop(IMG + ' has no FAT part to start from')
BOOT_AT = boot[2] * 512
linux = sorted((p for p in parts if p[1] == 0x83 and p[3]), key=lambda p: p[2])
T = tempfile.mkdtemp(prefix='board-card.'); made = []
def mt(tool, image, *a): return run(tool, '-i', '%s@@%d' % (image, BOOT_AT), *a)
def get(image, name):
    """one file of BOOT, as bytes, or None when it is not there"""
    r = mt('mtype', image, '::' + name); return r.stdout if r.returncode == 0 else None
def put(image, name, data):
    f = T + '/' + name.replace('/', '_'); made.append(f)
    with open(f, 'wb') as o: o.write(data)
    r = mt('mcopy', image, '-o', f, '::' + name)
    if r.returncode: stop('could not write %s into %s: %s' % (name, image, r.stderr.decode('utf-8', 'replace').strip()))
def done(code):
    for f in set(made):
        if os.path.exists(f): os.remove(f)
    os.rmdir(T); sys.exit(code)
def refuse(msg): print('board-card: ' + msg); done(1)

# ---- what the image holds
three = ('extlinux/factory.conf', 'extlinux/good.conf', 'extlinux/extlinux.conf')      # (the order panel.py use() writes them in: the spare ones first)
old = {n: get(IMG, n) for n in three}
if old['extlinux/extlinux.conf'] is None: refuse("%s: its BOOT part (at sector %d) has no extlinux/extlinux.conf: this is not one of our card images" % (IMG, boot[2]))
if mt('mdir', IMG, '-b', '::dtb/' + dtb).returncode:
    have = sorted(l.decode('latin1').strip().split('/')[-1] for l in mt('mdir', IMG, '-b', '::dtb/').stdout.split(b'\n') if l.strip().endswith(b'.dtb'))
    refuse('%s is not in this image\'s BOOT/dtb (%d board files there%s)' % (dtb, len(have), ': ' + ', '.join(have) if 0 < len(have) <= 12 else ''))
d = get(IMG, 'dtb/' + dtb) or b''
if len(d) < 9 or d[:4] != b'\xd0\x0d\xfe\xed' or struct.unpack('>I', d[4:8])[0] > len(d): refuse('%s is not whole in this image\'s BOOT/dtb (%d bytes): the console would not start with it' % (dtb, len(d)))
# the device's own lists: a name outside them is not used by the console (panel.py), and the build gave it no charging limit
dev = src = None
if os.environ.get('DEVICE_JSON'):
    src = os.environ['DEVICE_JSON']
    try: dev = json.load(open(src))
    except (OSError, ValueError) as e: refuse('DEVICE_JSON cannot be read: %s' % e)
if dev is None and linux and shutil.which('debugfs'):
    r = run('debugfs', '-R', 'cat /etc/r36/device.json', '%s?offset=%d' % (IMG, linux[0][2] * 512))
    try: dev = json.loads(r.stdout); src = '/etc/r36/device.json inside the image'
    except ValueError: dev = None
if dev is None:
    line = (get(IMG, 'README.txt') or b'').split(b'\n')[0].decode('utf-8', 'replace').strip(); name = line[len('R36 Games OS for '):].rsplit(',', 1)[0] if line.startswith('R36 Games OS for ') else None
    for d in sorted(os.listdir(R + '/devices')):
        try: j = json.load(open(R + '/devices/%s/device.json' % d))
        except (OSError, ValueError): continue
        if name and j.get('name') == name: dev = j; src = 'devices/%s/device.json of this repository (the image\'s README.txt says "%s")' % (d, name); break
if dev is None:
    src = 'devices/r36s/device.json of this repository (the image does not say which device it is)'
    try: dev = json.load(open(R + '/devices/r36s/device.json'))
    except (OSError, ValueError) as e: refuse('no device file to check the board file against: ' + str(e))
listed = [x for k in ('panels', 'more_boards') for x in (dev.get(k) if isinstance(dev.get(k), list) else [])]
if dtb not in listed: refuse('%s is in neither "panels" nor "more_boards" of the image\'s device (%s): the console would not use it, and the build gave it no charging limit' % (dtb, src))
if kind and kind.get('line') and dev.get('id') and kind['line'] != dev['id'] and kind['line'] != dev.get('base'): refuse('the kind "%s" uses the %s card; this image is the %s card' % (kid, kind['line'], dev['id']))

# ---- the edits: the replacement panel.py use() makes, on every plain FDT line (a trial label's own folder is not one)
def plain(l): w = l.split(); return len(w) == 2 and w[0] == b'FDT' and w[1].startswith(b'/dtb/') and b'/' not in w[1][5:]
def swap(data): return b'\n'.join(l[:l.rindex(b'/dtb/') + 5] + dtb.encode() + l[len(l.rstrip()):] if plain(l) else l for l in data.split(b'\n'))
new = {n: swap(d) for n, d in old.items() if d is not None}
if not any(plain(l) for l in old['extlinux/extlinux.conf'].split(b'\n')): refuse('extlinux/extlinux.conf has no "FDT /dtb/<file>" line to put the board file on')
board = (json.dumps({'format': 1, 'kind': kid, 'dtb': dtb, 'how': 'made for this board', 'sure': True, 'candidates': [dtb], 'by': 'build/boards/board-card.sh'}) + '\n').encode()
ok = (dtb + ' app\n').encode()

if OUT is None: OUT = (IMG[:-4] if IMG.endswith('.img') else IMG) + '-' + (kid or dtb[:-4]) + '.img'
if os.path.realpath(OUT) != os.path.realpath(IMG):
    if os.path.exists(OUT): refuse(OUT + ' is there already: name another, or remove it yourself')
    if run('cp', '--sparse=always', IMG, OUT).returncode: shutil.copyfile(IMG, OUT)
for n in three:
    if n in new and new[n] != old[n]: put(OUT, n, new[n])
put(OUT, 'r36-board.json', board)
for n in ('r36-panel-read', 'r36-panel-try', 'r36-board-result.json', 'r36-board-log.txt'): mt('mdel', OUT, '::' + n)      # (what an earlier first start left on a used card; not there on a new image)
put(OUT, 'r36-panel-ok', ok)      # last: with it there the console's first-start check never runs

# ---- read back
bad = []
for n in three:
    d = get(OUT, n)
    if n in new and d != new[n]: bad.append(n)
    if d is not None and [l.split()[1][5:].decode() for l in d.split(b'\n') if plain(l)].count(dtb) != sum(1 for l in d.split(b'\n') if plain(l)): bad.append(n + ' (an FDT line names another file)')
if get(OUT, 'r36-board.json') != board: bad.append('r36-board.json')
if get(OUT, 'r36-panel-ok') != ok: bad.append('r36-panel-ok')
if bad: print('board-card: NOT as written, read back from %s: %s' % (OUT, ', '.join(bad))); done(1)
print('board card: ' + OUT)
print('  starts with: %s%s' % (dtb, '   (kind %s)' % kid if kid else '   (no kind in the table names this file)'))
for n in three:
    d = get(OUT, n)
    print('  %-24s %s' % (n, 'not on this card' if d is None else ', '.join(l.decode().strip() for l in d.split(b'\n') if l.split()[:1] == [b'FDT'])))
print('  r36-board.json           ' + get(OUT, 'r36-board.json').decode().strip())
print('  r36-panel-ok             ' + get(OUT, 'r36-panel-ok').decode().strip())
print('  device lists from        ' + src)
done(0)
PY
