#!/usr/bin/env python3
# Checked-against: build/sign-update.sh (the only caller), ultra-run/ultra_update.mjs (partsPlan reads the list), zstd's frame format (RFC 8878: frames one behind the other are one file, a skippable frame is stepped over). 25 Dec 2026.
# THE SAME UPDATE, IN PIECES. The tar is cut where one file ends and the next begins, and each piece is a zstd frame of its own. One behind the other they are an ordinary .tar.zst: every console and `tar --zstd` read it as before.
# At the end, in a frame that zstd steps over, is the list of the pieces and of what is in each. A console from 0.3.13 on reads that list first, takes what it already has from its own drive and fetches the rest.
#   bundle-parts.py TAR OUT      prints {"at": , "size": , "sha256": } of the list, for the signed manifest: so the list is signed too, and a piece is used only when it is the one the list names
# A piece: {"at", "size", "sha256", "has": [[path, kind f|d|l|x, mode, mtime, size, sha256 or where a link points]]}. x: anything else, its piece is always fetched
import gzip, hashlib, json, struct, subprocess, sys, tarfile
src, out = sys.argv[1:3]; BIG = 128 * 1024; h = lambda b: hashlib.sha256(b).hexdigest()
raw = open(src, 'rb').read(); has, cuts = [], []
with tarfile.open(src, 'r:') as t: M = t.getmembers()
start, inside = 0, []
for i, m in enumerate(M):
    p = m.name[2:] if m.name.startswith('./') else m.name; k = 'f' if m.isreg() else 'd' if m.isdir() else 'l' if m.issym() else 'x'
    inside.append([p, k, m.mode & 0o7777, int(m.mtime), m.size if k == 'f' else 0, h(raw[m.offset_data:m.offset_data + m.size]) if k == 'f' else m.linkname if k == 'l' else ''])
    end = M[i + 1].offset if i + 1 < len(M) else len(raw)   # (the last piece has the tar's own end in it)
    if end - start >= BIG or i + 1 == len(M) or M[i + 1].size >= BIG: cuts.append((start, end, inside)); start, inside = end, []
assert cuts[0][0] == 0 and cuts[-1][1] == len(raw) and all(a[1] == b[0] for a, b in zip(cuts, cuts[1:]))
parts, at = [], 0
with open(out, 'wb') as o:
    for a, b, what in cuts:
        z = subprocess.run(['zstd', '-19', '-q', '-c'], input=raw[a:b], stdout=subprocess.PIPE, check=True).stdout; o.write(z); parts.append({'at': at, 'size': len(z), 'sha256': h(z), 'has': what}); at += len(z)
    l = gzip.compress(json.dumps({'parts': parts}, separators=(',', ':'), ensure_ascii=False).encode(), 9, mtime=0); o.write(struct.pack('<II', 0x184D2A50, len(l)) + l)
print(json.dumps({'at': at + 8, 'size': len(l), 'sha256': h(l)}, separators=(',', ':')))
