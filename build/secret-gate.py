#!/usr/bin/env python3
# Checked-against: image-gate.sh (its private() reads /opt /etc /home /usr/local of a public card for our names and addresses; this looks for keys and tokens, on every card and in more places), update-gate.sh and test-files.py (the test card's files), secret-known.txt. 29 Dec 2026.
"""NO PRIVATE KEY, TOKEN OR PASSWORD IN WHAT WE SHIP. A finding is a file's name and what kind of thing it is. NEVER the thing itself, not a part of it, not its line.
  python3 -I secret-gate.py DIR...              folders laid out as the card's /
  python3 -I secret-gate.py --ext4 PARTITION    a system drive read in place with debugfs (image-gate.sh)
  python3 -I secret-gate.py --fat PARTITION     BOOT or the games drive, read in place with mtools
Exit 1 on any finding that is not in secret-known.txt (path, reason). Only the public half of a key may be on a card; which half it is, is told by how the file is written (its header, the names of its fields)."""
import fnmatch, math, os, re, subprocess, sys

B64 = rb'[A-Za-z0-9+/=]'
KINDS = [
    ('a private key', re.compile(rb'-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:\\+[nr]|[\s"\'+,])*(?:[A-Za-z-]+: [^\n]*\s+)*' + B64 + rb'{30}')),
    ('a private key (by its field name)', re.compile(rb'["\']?\b(?:private|priv|secret|seed|private_?key|secret_?key|signing_?key)["\']?\s*[:=]\s*["\'][A-Za-z0-9+/=_-]{32,}["\']', re.I)),
    ('a private key (JWK)', re.compile(rb'"kty"\s*:[^{}]{0,400}"d"\s*:\s*"[A-Za-z0-9_-]{40,}"|"d"\s*:\s*"[A-Za-z0-9_-]{40,}"[^{}]{0,400}"kty"\s*:')),
    ('a token', re.compile(rb'\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40}|glpat-[A-Za-z0-9_-]{20}|npm_[A-Za-z0-9]{36}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{32}|[sr]k_live_[A-Za-z0-9]{20}|whsec_[A-Za-z0-9+/]{24}|sbp_[0-9a-f]{40}|sb_secret_[A-Za-z0-9_-]{20}'
                           rb'|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{35}|xox[abprs]-[A-Za-z0-9-]{20}|ya29\.[A-Za-z0-9_-]{30}|hf_[A-Za-z0-9]{34}|vc[pkai]_[A-Za-z0-9]{40}|tskey-[a-z]+-[A-Za-z0-9-]{20})')),
    ('a sign-in token (JWT)', re.compile(rb'\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}')),
    ('an address with a password in it', re.compile(rb'\b[a-z][a-z0-9+.-]{2,15}://[^\s/:@\'"`<>${}]{1,64}:[^\s/@\'"`<>${}]{6,128}@[a-z0-9.-]+\.[a-z]{2,}', re.I)),
]
# (29 Dec 2026) the names of your own machines and consoles, in your programs only: a sum or a picture can hold any four letters. Yours to change, as OURS in image-gate.sh
OURS = re.compile(rb'\bMY-PRIVATE-WORD\b|\bmy-build-computer\b', re.I); CODE = re.compile(r'\.(m?js|cjs|sh|py|service|socket|conf|rules)$')
GIVEN = re.compile(rb'\b(?:[a-z_]*(?:token|secret|passw(?:or)?d|api_?key|auth_?key|access_?key|bearer))["\']?\s*(?:[:=]|=>)\s*(?:bearer\s+)?["\']([A-Za-z0-9+/=_.-]{24,200})["\']', re.I)
WIFI = re.compile(rb'(?m)^\s*(?:psk|wpa_passphrase|sae_password)\s*=\s*"?[^\s"#$%{<][^\n]{7,}')
SKIP = re.compile(r'\.(png|jpe?g|webp|glb|bin|ogg|opus|wav|mp3|mp4|ttf|otf|woff2?|ko|so(\.[0-9.]+)?|node|zst|gz|xz|r36v|ktx2?|basis|wasm|dtb|img|bgra|raw|a|o|pyc|mo)$', re.I)


def looks_random(v):   # a word such as "not-a-real-token-here" is not one
    n = len(v); e = -sum(v.count(c) / n * math.log2(v.count(c) / n) for c in set(v)); return e > 3.7 and any(48 <= c <= 57 for c in v) and any(65 <= c <= 122 for c in v)


def kinds(path, b):
    if b'\0' in b[:4096]: return []
    out = [k for k, r in KINDS if r.search(b)]
    if not out and any(looks_random(m[1]) for m in GIVEN.finditer(b)): out.append('a password or token given to a name')
    if re.search(r'wpa|wifi|wi-fi|hostapd|\.nmconnection$', path, re.I) and WIFI.search(b): out.append('the password of a Wi-Fi')
    if CODE.search(path) and '/assets/' not in path and OURS.search(b): out.append('the name of a machine of ours')
    return out


def from_dirs(roots):
    for r in roots:
        for d, _, fs in os.walk(r):
            for f in fs:
                p = os.path.join(d, f)
                if not os.path.islink(p) and os.path.isfile(p) and os.path.getsize(p) < 8000000 and not SKIP.search(f): yield '/' + os.path.relpath(p, r).replace(os.sep, '/'), open(p, 'rb').read()


def from_ext4(img):
    run = lambda text: subprocess.run(['debugfs', '-f', '/dev/stdin', img], input=text.encode(), capture_output=True).stdout
    level, files = ['/opt', '/etc', '/home', '/root', '/usr/local', '/usr/lib/ultra-mesa', '/var', '/srv', '/boot'], []
    while level:
        nxt, d = [], ''
        for l in run(''.join(f'ls -p "{x}"\n' for x in level)).decode('utf-8', 'surrogateescape').split('\n'):
            if l.startswith('debugfs: ls -p '): d = l[15:].strip('"'); continue
            f = l.split('/')
            if len(f) < 7 or f[5] in ('.', '..', ''): continue
            p = d + '/' + f[5]; m = f[2].lstrip('0')
            if m.startswith('40'): nxt.append(p)
            elif m.startswith('100') and int(f[6] or 0) < 8000000 and not SKIP.search(p): files.append((p, int(f[6] or 0)))
        level = nxt
    for i in range(0, len(files), 400):   # (one run for many files; the sizes say where each ends, so what a file holds cannot pass for a line of debugfs)
        b = run(''.join(f'cat "{p}"\n' for p, _ in files[i:i + 400])); at = 0
        for p, n in files[i:i + 400]:
            h = f'debugfs: cat "{p}"\n'.encode('utf-8', 'surrogateescape'); at = b.find(h, at)
            if at < 0: sys.exit(f'secret gate: {p} could not be read: the card was not checked')
            at += len(h); yield p, b[at:at + n]; at += n


def from_fat(img):
    e = {**os.environ, 'MTOOLS_SKIP_CHECK': '1'}
    for p in subprocess.run(['mdir', '-i', img, '-/', '-b', '::'], capture_output=True, env=e).stdout.decode('utf-8', 'replace').splitlines():
        p = p.strip().replace('::', '', 1)
        if p and not p.endswith('/') and not SKIP.search(p): yield p, subprocess.run(['mtype', '-i', img, '::' + p], capture_output=True, env=e).stdout[:8000000]


def main(a):
    if not a: sys.exit(__doc__)
    known = [l.split(None, 1) for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'secret-known.txt'), encoding='utf-8') if l.strip() and l[0] != '#']
    src = from_ext4(a[1]) if a[0] == '--ext4' else from_fat(a[1]) if a[0] == '--fat' else from_dirs(a); n = bad = 0
    for p, b in src:
        n += 1; k = kinds(p, b)
        if not k: continue
        why = next((w[1].strip() for w in known if len(w) == 2 and fnmatch.fnmatchcase(p, w[0])), None)
        if why: print(f'secret gate: {p} looked at: {why}')
        else: bad += 1; print(f'SECRET: {p}: {", ".join(k)}')
    if not n and a[0] != '--fat': sys.exit('secret gate: nothing was read')
    if bad: print(f'secret gate: {bad} of {n} files hold what must never ship (what it is, is not printed)'); return 1
    print(f'secret gate: {n} files read, no private key, token or password'); return 0


sys.exit(main(sys.argv[1:]))
