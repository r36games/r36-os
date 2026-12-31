#!/usr/bin/env python3
# Checked-against: the cards people have (R36S 0.3.16, R36 Ultra 0.3.10, Raspberry Pi 4 0.3.16.1), a finished update tree (ready/<device>/tree: usr/local, opt/r36, etc), GNU tar 1.35 (for --zstd it starts the program zstd). 29 Dec 2026.
# EVERY PROGRAM OUR SYSTEM CALLS IS ON THAT DEVICE'S CARD, and so is every program those start by themselves. The calls are read out of our own files: nobody keeps a list of them.
# 28 Dec: the first 0.3.15.1 called resizepart, which no console has; its test passed, because the test's own server has it. 29 Dec: the Raspberry Pi's public card 0.3.16.1 had no zstd, and every update is unpacked with tar --zstd: no Pi
# made from it could ever take one. This check had one list for all consoles (what the two R36 ones have), no card build ran it, and it did not know that tar starts zstd.
#   python3 -I check-programs.py TREE [DEVICE]          an update as it goes out, against devices/<DEVICE>/programs.txt: what the cards people have hold. DEVICE: else etc/r36/device.json says it
#   python3 -I check-programs.py --card ROOT [DEVICE]   a card being made: its whole system drive as a folder. It must have every program the device's list names too, so that list never says more than the cards hold, and every package of
#                                                       the one list of what every card's system has (r36s-image/mkcard.sh): an upgrade had thrown gstreamer1.0-plugins-bad out of the Pi's card again, and with it the picture of a camera
#   python3 -I check-programs.py --image P2 [DEVICE]    the same, out of the finished drive (debugfs, no root)
#   ... --list     prints the system's programs on that card: the next programs.txt          ... --calls     prints every call that was read, and where
#   python3 -I check-programs.py --names DEVICE...      the names all of these have, one a line (for the tests that run with a console's programs only)
# Exit 1 and a line for each program that is missing. TWO WAYS TO SEE ONE: a word where a call stands, whatever the program; and any word of our code that is a program of another device's card and is not on this one, whatever the call looks like.
# A call that is looked for first in the same file (command -v X, [ -x X ], onPath, existsSync) is named, not counted.
import json, os, re, stat, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); DEVICES, RECIPE, STATUS = os.path.join(HERE, '..', 'devices'), os.path.join(HERE, 'r36s-image', 'mkcard.sh'), 'var/lib/dpkg/status'
SYSTEM, OURS = ('usr/bin', 'usr/sbin', 'opt/r36/node/bin'), ('usr/local/bin', 'usr/local/sbin')   # programs that come with a card, and no update brings them; programs an update brings
FOLDERS = ('usr/local', 'opt', 'etc/systemd', 'etc/udev', 'etc/r36', 'etc/dhcpcd.exit-hook', 'etc/dhcpcd.enter-hook')   # where our own files are
SKIP = {'node_modules', 'games', 'vendor', '__pycache__', 'fonts', 'splash'}
SHELL = set('''. : [ [[ ]] ]  alias bg bind break builtin caller case cd command compgen complete continue coproc declare dirs disown do done echo elif else enable esac eval exec exit export false fc fg fi for function getopts
hash help history if in jobs kill let local logout mapfile popd printf pushd pwd read readarray readonly return select set shift shopt source suspend test then time times trap true type typeset ulimit umask unalias unset until wait while { } ! ((
'''.split())
# a word that only starts another program: the word after its own options is a command too
BEFORE = {'exec', 'nohup', 'nice', 'ionice', 'timeout', 'setsid', 'env', 'command', 'sudo', 'xargs', 'time', 'chrt', 'taskset', 'stdbuf', 'chroot', 'flock', 'systemd-run', 'builtin', 'if', 'while', 'until', 'then', 'do', 'else', 'elif', '!', '{', '('}
# WHAT A PROGRAM STARTS BY ITSELF: a file that calls the first and has the second in it needs the third
STARTS = [('tar', r'--zstd\b|zstd', 'zstd'), ('tar', r'''--xz\b|['"\s]-?[ctx]\w*J''', 'xz'), ('tar', r'''--gzip\b|['"\s]-?[ctx]\w*z''', 'gzip'), ('tar', r'''--bzip2\b|['"\s]-?[ctx]\w*j''', 'bzip2'),
          ('mkfs', r'\bext4\b', 'mkfs.ext4'), ('mkfs', r'\bvfat\b', 'mkfs.vfat'), ('mkfs', r'\bexfat\b', 'mkfs.exfat'), ('fsck', r'\bvfat\b', 'fsck.vfat'), ('fsck', r'\bext4\b', 'fsck.ext4')]
# read by a person, with the reason: (end of the file's path, program), and the device when it is so on that one only
KNOWN = {('kit/shell/install.sh', 'git'): 'a builder\'s tool, never run on a console', ('kit/shell/install.sh', 'node'): 'the same', ('kit/shader-check/index.mjs', 'python'): 'the same',
         ('ultra_wifiscan.mjs', 'nmcli'): 'only where ultra_settings.mjs found it (onPath)', ('after-reset.py', 'nmcli'): 'only with networks NetworkManager saved, and its failure is caught', ('ultra_video.mjs', 'swaymsg'): 'only on other systems, its failure is caught',
         ('usb-drive.sh', 'nft', 'r36s'): 'A REAL GAP, open since 18 Dec: an R36S gets no internet through an Ultra on the play cable, because the card images lack nftables', ('usb-drive.sh', 'nft', 'r36-ultra'): 'the same',
         ('mkcard.sh', 'nftables', 'r36s'): 'the same', ('mkcard.sh', 'nftables', 'r36-ultra'): 'the same'}
NAME = re.compile(r'^[A-Za-z][A-Za-z0-9._+-]*$')


def bare(s):
    """a shell script without comments, here-documents and quoted text; what stands in $( ) is kept, as commands of its own"""
    out, i, n, docs, quote = [], 0, len(s), [], []
    while i < n:
        c = s[i]
        if quote and quote[-1] == "'":
            if c == "'": quote.pop(); out.append('Q')
            i += 1; continue
        if c == '\\': out.append(' ' if s[i + 1:i + 2] == '\n' else 'Q'); i += 2; continue
        indq = bool(quote) and quote[-1] == '"'
        if s.startswith('$((', i) or (not indq and s.startswith('((', i)):
            j = i + 3 if c == '$' else i + 2; d = 2
            while j < n and d: d += (s[j] == '(') - (s[j] == ')'); j += 1
            out.append('Q'); i = j; continue
        if s.startswith('$(', i) or (not indq and c in '<>' and s.startswith('(', i + 1)): quote.append(')'); out.append('\x01'); i += 2; continue
        if s.startswith('${', i):
            d, j = 1, i + 2
            while j < n and d: d += (s[j] == '{') - (s[j] == '}'); j += 1
            i = j; out.append('Q'); continue
        if c == '`': out.append('\n'); i += 1; continue
        if indq:
            if c == '"': quote.pop(); out.append('Q')
            i += 1; continue
        if c in '"\'': quote.append(c); i += 1; continue
        if c == '(': quote.append(')'); out.append('\x01'); i += 1; continue
        if c == ')' and quote and quote[-1] == ')': quote.pop(); out.append('\x02'); i += 1; continue
        if c == '#' and (i == 0 or s[i - 1] in ' \t\n;({|&'):
            while i < n and s[i] != '\n': i += 1
            continue
        m = re.compile(r'<<(-?)\s*([\'"]?)(\w+)\2').match(s, i) if c == '<' and not s.startswith('<<<', i) else None
        if s.startswith('<<<', i): out.append(' '); i += 3; continue
        if m: docs.append((m.group(3), m.group(1))); out.append(' '); i = m.end(); continue
        if c == '\n' and docs:
            for w, dash in docs:
                e = re.compile(r'\n' + (r'\t*' if dash else '') + re.escape(w) + r'(?=\n|$)').search(s, i)
                i = e.end() if e else n
            docs = []; out.append('\n'); continue
        out.append(c); i += 1
    return ''.join(out)


def name(x):
    """a program by its name alone, with or without its path"""
    return os.path.basename(x) if re.match(r'^/(usr/)?(local/)?s?bin/[^/]+$', x) else x


def commands(s):
    """the words of a script where a command stands"""
    b = bare(s); lines = []
    # a $( ) becomes a word of the line it stands in, and a line of its own
    while True:
        m = re.search('\x01([^\x01\x02]*)\x02', b)
        if not m: break
        lines.append(m.group(1)); b = b[:m.start()] + 'Q' + b[m.end():]
    lines.append(b.replace('\x01', '\n').replace('\x02', '\n'))
    for part in lines:
        # the pattern of a case branch is no command: what stands behind its bracket is
        part = re.sub(r'(^|;;|\bin\b)(\s*)[^\s();|]+(\s*\|\s*[^\s();|]+)*\)', r'\1\2;', part, flags=re.M)
        for one in re.split(r'\n|;;|;|\|\||&&|\||(?<![<>&])&(?![>&])', part):
            w = one.split(); k = 0; after = False
            for a, b2 in zip(w, w[1:]):
                if a in ('-exec', '-execdir'): yield name(b2)   # (find)
            while k < len(w):
                x = name(w[k])
                if re.match(r'^[A-Za-z_][A-Za-z0-9_]*(\[[^]]*\])?\+?=', x): k += 1; continue
                if re.match(r'^\d*[<>]', x): k += 2 if re.match(r'^\d*[<>]+$', x) else 1; continue
                if after and x in ('-u', '-n', '-c') and k + 1 < len(w): k += 2; continue
                if x.startswith('/') and after != 'chroot' and after != 'flock': yield x; break
                if after and (x.startswith('-') or re.match(r'^[\d.]+[smhd]?$', x) or 'Q' in x or x.startswith(('$', '/'))): k += 1; continue
                if x in ('case', 'for', 'select', 'function') or x.endswith(')'): break
                if x in BEFORE:
                    if x not in SHELL: yield x
                    after = x if x not in ('if', 'while', 'until', 'then', 'do', 'else', 'elif', '!', '{', '(') else False; k += 1; continue
                yield x; break


TEXT = re.compile(r'''(['"`])((?:\\.|(?!\1)[^\\])*)\1''', re.S)
INSIDE = re.compile(r'''\b(?:(?:ba|da)?sh\s+-\w*c|trap|eval)\s+(['"])((?:\\.|(?!\1)[^\\])*)\1''', re.S)   # in a script: sh -c '...', trap '...', eval '...'
STRINGS = re.compile(r'''\b(?:exec|execSync|sh|shell|system|getoutput|popen)\(\s*(['"`])((?:\\.|(?!\1)[^\\])* (?:\\.|(?!\1)[^\\])*)\1''', re.S)
SHC = re.compile(r'''['"](?:/bin/)?(?:ba)?sh['"]\s*,\s*\[?\s*['"]-l?c['"]\s*,\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1''', re.S)
STARTER = {'js': r'\b(?:spawn|spawnSync|execFile|execFileSync|execFileP)', 'py': r'\b(?:run|Popen|call|check_call|check_output|execvp?e?|execlp?e?|create_subprocess_exec)'}


def first(s, i):
    """the first thing in the bracket that opens before i, to its comma or the end of the bracket; what stands in brackets of its own is left out. A list: its first thing"""
    while i < len(s) and s[i] in ' \t\n[': i += 1
    out, d, q = [], 0, ''
    for j in range(i, min(len(s), i + 600)):
        c = s[j]
        if q: q = '' if c == q and s[j - 1] != '\\' else q
        elif c in '\'"`': q = c
        elif c in '([{': d += 1
        elif c in ')]}': d -= 1
        elif c == ',' and not d: break
        if d < 0: break
        if not d: out.append(c)
    return re.sub(r'''[=!]==?\s*(['"]).*?\1''', '', ''.join(out))   # (a word it is only compared with is no program)


def started(s, kind, lent=()):
    """(what a program of ours starts, its functions that start what they are handed, what it looks for first): the word, or the words of a choice, a starter gets first, or what the name it gets stands for; the first word of a list that goes on with an option; and what such a function is handed"""
    got, takes, sure, free = set(), set(lent), set(), False
    for m in re.finditer(STARTER[kind] + r'\(', s):
        a = first(s, m.end()); got |= {w for _, w in TEXT.findall(a)}
        for v in set(re.findall(r'(?<![.\w])[A-Za-z_]\w*(?![\w(])', TEXT.sub('', a))) - {'process', 'null', 'if', 'else'}:
            free = True; mine = {name(w) for m2 in re.finditer(r'(?<![\w.])%s\s*=(?![=>])\s*' % v, s) for _, w in TEXT.findall(first(s, m2.end()))}; got |= mine
            if re.search(r'existsSync\(\s*%s\s*\)' % v, s): sure |= mine
            for how in (r'\bfunction\s+(\w+)\s*\(\s*%s\b', r'\bdef\s+(\w+)\(\s*(?:self\s*,\s*)?%s\b', r'\b(\w+)\s*=\s*(?:async\s*)?\(?\s*%s\b[^;{}\n]*?=>', r'\b(\w+)\(\s*%s\b[^()\n]*\)\s*\{'): takes |= set(re.findall(how % v, s))
    for f in takes - {'if', 'for', 'while', 'switch', 'catch', 'function'}:
        for m in re.finditer(r'(?<![\w.])' + re.escape(f) + r'\(', s): got |= {w for _, w in TEXT.findall(first(s, m.end()))}
    if free: got |= {w for _, w in re.findall(r'''\[\s*(['"])([A-Za-z][\w.+-]*|/[\w./+-]+)\1\s*,\s*['"]-''', s)}
    for c in (STRINGS, SHC):
        for m in c.finditer(s): got |= set(commands(re.sub(r'\$\{[^}]*\}', 'Q', m.group(2))))
    return got, takes, sure


def kind_of(path, head):
    line = head.split('\n', 1)[0]
    if re.match(r'#!.*\b(ba|da)?sh\b', line) or path.endswith('.sh'): return 'sh'
    if path.endswith('.py') or line.startswith('#!') and 'python' in line: return 'py'
    if path.endswith(('.mjs', '.cjs', '.js')) or line.startswith('#!') and 'node' in line: return 'js'
    return 'unit' if path.startswith('etc/systemd/') else 'udev' if '/rules.d/' in path else ''


def uncomment(s, kind):
    if kind == 'js': return re.sub(r'(?m)(^|[\s;,{}()])//.*$', r'\1', re.sub(r'(?s)/\*.*?\*/', ' ', s))
    return re.sub(r'(?m)(^|\s)#.*$', r'\1', s)


def from_folder(root):
    """(the programs that are there, our own files): a link counts when what it leads to is there"""
    progs, files = set(), {}
    for d in SYSTEM + OURS:
        for f in os.listdir(os.path.join(root, d)) if os.path.isdir(os.path.join(root, d)) else ():
            p = d + '/' + f
            for _ in range(12):
                q = os.path.join(root, p)
                if not os.path.islink(q): break
                p = re.sub(r'^(bin|sbin|lib)/', r'usr/\1/', os.path.normpath(os.path.join('/' + os.path.dirname(p), os.readlink(q))).replace('\\', '/').lstrip('/'))
            if os.path.isfile(q) and os.stat(q).st_mode & 0o111: progs.add(d + '/' + f)
    for top in FOLDERS:
        at = os.path.join(root, top)
        for r, dirs, names in os.walk(at) if os.path.isdir(at) else [(os.path.dirname(at), [], [os.path.basename(at)])]:
            dirs[:] = [d for d in dirs if d not in SKIP and os.path.relpath(os.path.join(r, d), root) != 'opt/r36/node']
            for f in names:
                p = os.path.join(r, f)
                if os.path.isfile(p) and not os.path.islink(p) and os.path.getsize(p) < 3e7: files[os.path.relpath(p, root).replace('\\', '/')] = open(p, 'rb').read()
    if os.path.isfile(os.path.join(root, STATUS)): files[STATUS] = open(os.path.join(root, STATUS), 'rb').read()
    return progs, files


def from_image(p2):
    """the same, read out of the drive's file with debugfs"""
    def ask(lines):
        out, at, got = subprocess.run(['debugfs', '-f', '-', p2], input='\n'.join(lines).encode() + b'\n', capture_output=True).stdout, 0, []
        marks = []
        for l in lines: k = out.find(b'debugfs: ' + l.encode() + b'\n', at); marks.append(k); at = k + 1 if k >= 0 else at
        for i, k in enumerate(marks): e = next((x for x in marks[i + 1:] if x >= 0), len(out)); got.append(out[k + len(lines[i].encode()) + 10:e] if k >= 0 else b'')
        return got
    mode, goal, size = {}, {}, {}
    def ls(dirs):
        for d, out in zip(dirs, ask(['ls -p /' + d for d in dirs]) if dirs else ()):
            for l in out.decode('utf-8', 'replace').splitlines():
                c = l.split('/')
                if len(c) > 6 and c[5] not in ('', '.', '..'): p = d + '/' + c[5]; mode[p] = int(c[2], 8); size[p] = int(c[6] or 0)
    seen = list(SYSTEM + OURS); ls(seen)
    if not mode: sys.exit(f'{p2}: no programs could be read out of it')
    while True:
        new = [p for p, m in mode.items() if stat.S_ISLNK(m) and p not in goal and os.path.dirname(p) in seen]
        if not new: break
        for p, out in zip(new, ask(['stat /' + p for p in new])):
            t = re.search(rb'Fast link dest: "(.*)"', out); goal[p] = re.sub(r'^(bin|sbin|lib)/', r'usr/\1/', os.path.normpath(os.path.join('/' + os.path.dirname(p), t.group(1).decode())).replace('\\', '/').lstrip('/')) if t else ''
        more = sorted({os.path.dirname(goal[p]) for p in new if goal[p]} - set(seen)); seen += more; ls(more)
    def end(p):
        for _ in range(12):
            if p not in goal: break
            p = goal[p]
        return p
    progs = {p for p in mode if os.path.dirname(p) in SYSTEM + OURS and stat.S_ISREG(mode.get(end(p), 0)) and mode[end(p)] & 0o111}
    mode.clear(); want, todo = [], list(FOLDERS)
    while todo:
        ls(todo); todo = []
        for p, m in list(mode.items()):
            if stat.S_ISDIR(m) and os.path.basename(p) not in SKIP and p != 'opt/r36/node': todo.append(p)
            elif stat.S_ISREG(m) and size[p] < 3e7: want.append(p)
        mode.clear()
    want.append(STATUS); return progs, dict(zip(want, ask(['cat /' + p for p in want])))


def listed(dev):
    f = os.path.join(DEVICES, dev, 'programs.txt')
    if not os.path.isfile(f): sys.exit(f'no list of what the cards of {dev} hold: python3 -I check-programs.py --image P2 {dev} --list > devices/{dev}/programs.txt')
    return {l.strip() for l in open(f) if l.strip() and l[0] != '#'}


def main():
    a = [x for x in sys.argv[1:] if x not in ('--list', '--calls')]; mode = a.pop(0) if a and a[0].startswith('--') else ''
    if not a or mode not in ('', '--card', '--image', '--names'): sys.exit('usage: see the head of this file')
    if mode == '--names': print('\n'.join(sorted(set.intersection(*[{os.path.basename(p) for p in listed(d)} for d in a])))); return 0
    here, raw = from_image(a[0]) if mode == '--image' else from_folder(a[0]); dev = a[1] if len(a) > 1 else ''
    if '--list' in sys.argv: print('\n'.join(sorted(p for p in here if os.path.dirname(p) in SYSTEM))); return 0
    if not dev:
        try: dev = json.loads(raw['etc/r36/device.json'])['id']
        except Exception: sys.exit('for which device? it is not said, and there is no etc/r36/device.json')
    mine = listed(dev); paths = here if mode else here | mine; have = {os.path.basename(p) for p in paths}
    others = {os.path.basename(p) for d in os.listdir(DEVICES) if d != dev and os.path.isfile(os.path.join(DEVICES, d, 'programs.txt')) for p in listed(d)} - have
    files, elf, funcs, lent = [], [], set(), {}
    for p, b in sorted(raw.items()):
        if re.search(r'\.test\.|(^|/)test[-_]|\.min\.m?js$', p): continue
        if b[:4] == b'\x7fELF': elf.append((p, {name(m.decode()) for m in re.findall(rb'/(?:usr/)?(?:local/)?s?bin/[A-Za-z][\w.+-]*', b)})); continue
        if b'\0' in b[:4096] or len(b) > 3e6: continue
        s = b.decode('utf-8', 'replace'); k = kind_of(p, s[:300])
        if not k: continue
        t = uncomment(s, k); files.append((p, k, s, t))
        if k == 'sh': funcs |= set(re.findall(r'(?:^|[\s;{(])(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*[{(]', s))
        # a function that starts what it is handed and is lent to other files (export function run(cmd, args)): its name counts in every file that takes it
        if k == 'js': lent[os.path.basename(p)] = {f for f in started(t, k)[1] if re.search(r'\bexport\s+(?:async\s+)?(?:function|const|let)\s+' + re.escape(f) + r'\b', t)}
    bad, soft, known, read, calls = {}, {}, {}, {}, 0
    for p, k, s, t in files + [(p, 'elf', '', got) for p, got in elf]:
        sure = set()
        if k == 'elf': got = t; t = ''
        elif k == 'sh': got = set(commands(s)) | {x for m in INSIDE.finditer(t) for x in commands(re.sub(r'\$\{[^}]*\}', 'Q', m.group(2)))}
        elif k == 'unit': got = {x for l in re.findall(r'^Exec\w*=[-+!@:|]*(.+)', re.sub(r'\\\n', ' ', s), re.M) for x in [*commands(l), *(y for m in INSIDE.finditer(l) for y in commands(m.group(2)))]}
        elif k == 'udev': got = {x for m in re.findall(r'\b(?:RUN|PROGRAM|IMPORT)(?:\{program\})?\s*[+:]?=+\s*"([^"]+)"', t) for x in commands(m)}
        else: got, _, sure = started(t, k, {f for m in re.finditer(r'import\s*\{([^}]*)\}\s*from\s*[\'"]([^\'"]+)', t) for f in lent.get(os.path.basename(m.group(2)), ()) if re.search(r'\b' + re.escape(f) + r'\b', m.group(1))})
        got = {name(x) for x in got}; got |= {need for who, how, need in STARTS if who in got and re.search(how, t)}
        # the second way: every word of a script, every word in a text of a program
        said = ' '.join(x for _, x in TEXT.findall(t)) if k in ('js', 'py') else t
        got |= {w for w in re.findall(r'(?<![\w.$-])[A-Za-z][\w+-]*(?:\.\w+)*(?![\w-])', said) if w in others}
        for x in sorted(got):
            if not NAME.match(x) or 'Q' in x: continue
            calls += 1; read.setdefault(x, []).append(p)
            if x in have or x in SHELL or x in funcs: continue
            why = next((w for q, w in KNOWN.items() if q[1] == x and p.endswith(q[0]) and (len(q) < 3 or q[2] == dev)), None)
            if why: known.setdefault(x, why); continue
            asked = re.search(r'(command -v|which|type)\s+(-\w+\s+)?["\']?@@\b|-x\s+\S*/@@\b|onPath\(["\']@@["\']|existsSync\([^()]*@@["\']\)|\[[^\]\n]*/@@["\'][^\]\n]*\]\.find\(existsSync\)'.replace('@@', re.escape(x)), s)
            (soft if asked or x in sure else bad).setdefault(x, []).append(p)
    if '--calls' in sys.argv: print('\n'.join(f'{x}: {", ".join(read[x])}' for x in sorted(read)))
    gone = sorted(mine - here) if mode else []
    if mode:   # the packages: what the one list names, and the card's own dpkg does not call installed
        on = {x.split('\n', 1)[0][9:].strip() for x in raw.get(STATUS, b'').decode('utf-8', 'replace').split('\n\n') if re.search(r'(?m)^Status: \S+ ok installed$', x)}; every = {x for l in re.findall(r'(?m)^P=(?:\$P,)?(\S+)$', open(RECIPE).read()) for x in l.split(',')}
        if not on or len(every) < 40: sys.exit('the card\'s packages, or the one list of them, could not be read')
        for x in sorted(every - on):
            why = KNOWN.get(('mkcard.sh', x, dev))
            if why: known.setdefault(x, why)
            else: bad.setdefault(x + ', a package every card has', []).append('build/r36s-image/mkcard.sh')
    for x in sorted(known): print(f'known: {x}: {known[x]}')
    for x in sorted(soft): print(f'looked for first, may be missing: {x}   ({", ".join(soft[x][:3])})')
    for x in sorted(bad): print(f'NOT ON THE CARD ({dev}): {x}   ({", ".join(bad[x][:4])})')
    if gone: print(f'NOT ON THIS CARD, and devices/{dev}/programs.txt says every card has it: {" ".join(gone[:40])}{" ..." if len(gone) > 40 else ""}')
    print(f'{dev}: {len(files)} files and {len(elf)} compiled programs of ours read, {calls} calls, {len(bad)} programs missing' + (f', {len(gone)} of the list missing' if mode else ''))
    return 1 if bad or gone else 0


sys.exit(main())
