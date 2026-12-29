#!/usr/bin/env python3
# Checked-against: r36s-image/console-programs.txt (the programs both consoles have, read from the card images), a finished update tree (ready/<console>/tree: usr/local, opt/r36, etc). 28 Dec 2026.
# EVERY PROGRAM OUR SCRIPTS CALL IS ON THE CONSOLE. The first 0.3.15.1 called resizepart, which no console has: its test passed, because the test's own server has it.
#   python3 -I check-programs.py TREE       TREE: the finished system files, as they go into the update. Exit 1 and a line for each call that no console can answer
# Read: shell scripts (words where a command stands), and in .py, .mjs, .cjs, .js the programs handed to subprocess, spawn, exec and their like. A call that is looked for first (command -v X, [ -x X ]) in the same file is named, not counted.
import os, re, sys

tree = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
have = {l.strip() for l in open(os.path.join(here, 'r36s-image', 'console-programs.txt')) if l.strip() and l[0] != '#'}
for d in ('usr/bin', 'usr/sbin', 'usr/local/bin', 'usr/local/sbin', 'opt/r36/node/bin'):
    p = os.path.join(tree, d)
    if os.path.isdir(p): have |= set(os.listdir(p))
SHELL = set('''. : [ [[ ]] ]  alias bg bind break builtin caller case cd command compgen complete continue coproc declare dirs disown do done echo elif else enable esac eval exec exit export false fc fg fi for function getopts
hash help history if in jobs kill let local logout mapfile popd printf pushd pwd read readarray readonly return select set shift shopt source suspend test then time times trap true type typeset ulimit umask unalias unset until wait while { } ! ((
'''.split())
# a word that only starts another program: the word after its own options is a command too
BEFORE = {'exec', 'nohup', 'nice', 'ionice', 'timeout', 'setsid', 'env', 'command', 'sudo', 'xargs', 'time', 'chrt', 'taskset', 'stdbuf', 'chroot', 'flock', 'systemd-run', 'builtin', 'if', 'while', 'until', 'then', 'do', 'else', 'elif', '!', '{', '('}
# read by a person, with the reason: (end of the file's path, program)
KNOWN = {('kit/shell/install.sh', 'git'): 'a builder\'s tool, never run on a console', ('kit/shell/install.sh', 'node'): 'the same', ('kit/shader-check/index.mjs', 'python'): 'the same',
         ('ultra_settings.mjs', 'nmcli'): 'only where it is found (onPath)', ('ultra_video.mjs', 'swaymsg'): 'only on other systems, its failure is caught',
         ('usb-drive.sh', 'nft'): 'A REAL GAP, open since 18 Dec: an R36S gets no internet through an Ultra on the play cable, because the card images lack nftables'}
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
            while k < len(w):
                x = w[k]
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


CALLS = [re.compile(p) for p in (
    r'''\b(?:run|Popen|call|check_call|check_output|sh)\(\s*\[\s*['"]([^'"\s]+)['"]''',
    r'''\bsh\(\s*['"]([^'"\s]+)['"]\s*,''',
    r'''\b(?:spawn|spawnSync|execFile|execFileSync|execFileP)\(\s*['"]([^'"\s]+)['"]''')]
STRINGS = re.compile(r'''\b(?:exec|execSync|sh|shell|system|getoutput)\(\s*(['"`])((?:\\.|(?!\1).)* (?:\\.|(?!\1).)*)\1''', re.S)
SHC = re.compile(r'''['"](?:/bin/)?(?:ba)?sh['"]\s*,\s*\[?\s*['"]-l?c['"]\s*,\s*(['"`])((?:\\.|(?!\1).)*)\1''', re.S)

files, funcs = [], set()
for root, dirs, names in os.walk(tree):
    dirs[:] = [d for d in dirs if d not in ('node_modules', 'games', 'vendor')]
    for f in names:
        p = os.path.join(root, f); r = os.path.relpath(p, tree)
        if os.path.islink(p) or not os.path.isfile(p) or os.path.getsize(p) > 3e6: continue
        raw = open(p, 'rb').read()
        if b'\0' in raw[:4096]: continue
        s = raw.decode('utf-8', 'replace'); first = s.split('\n', 1)[0]
        kind = 'sh' if re.match(r'#!.*\b(ba|da)?sh\b', first) or f.endswith('.sh') else 'py' if f.endswith('.py') or 'python' in first else 'js' if f.endswith(('.mjs', '.cjs', '.js')) else 'unit' if f.endswith('.service') else ''
        if kind: files.append((r, kind, s))
        if kind == 'sh': funcs |= set(re.findall(r'(?:^|[\s;{(])(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*[{(]', s))
bad, soft, known, calls = {}, {}, {}, 0
for r, kind, s in files:
    if re.search(r'\.test\.|(^|/)test[-_]', r): continue
    got = set()
    if kind == 'sh': got = set(commands(s))
    elif kind == 'unit': got = {m for m in re.findall(r'^Exec\w*=[-+!@:]*(\S+)', s, re.M)}
    else:
        for c in CALLS: got |= set(c.findall(s))
        for c in (STRINGS, SHC):
            for m in c.finditer(s): got |= set(commands(re.sub(r'\$\{[^}]*\}', 'Q', m.group(2))))
    for x in sorted(got):
        x = os.path.basename(x) if x.startswith(('/usr/bin/', '/usr/sbin/', '/bin/', '/sbin/')) else x
        if not NAME.match(x) or 'Q' in x: continue
        calls += 1
        if x in have or x in SHELL or x in funcs: continue
        why = next((w for (p, q), w in KNOWN.items() if q == x and r.endswith(p)), None)
        if why: known.setdefault(x, why); continue
        asked = re.search(r'(command -v|which|type)\s+(-\w+\s+)?["\']?' + re.escape(x) + r'\b|-x\s+\S*/' + re.escape(x) + r'\b', s)
        (soft if asked else bad).setdefault(x, []).append(r)
for x in sorted(known): print(f'known: {x}: {known[x]}')
for x in sorted(soft): print(f'looked for first, may be missing: {x}   ({", ".join(soft[x][:3])})')
for x in sorted(bad): print(f'NOT ON THE CONSOLE: {x}   ({", ".join(bad[x][:4])})')
print(f'{len(files)} scripts, {calls} calls, {len(bad)} programs that no console has')
sys.exit(1 if bad else 0)
