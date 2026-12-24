#!/usr/bin/env python3
"""Checked-against: r36s-image/ultra-splash.c (the R36V film format and the pill row: x0, y0, pill width and height from the screen size),
splash-fb-check.sh (calls this), ultra-run/kit/shell/brand/splash.mjs (draws the film). 18 Dec 2026.
THE ENTRY LOADER LOOK, RENDERED (; the film drew a
gold line under the word as it landed, where the pills sit, and the 0.3.7 gate only grepped the binary for strings).
  film_check.py scan FILM            every picture of the power-on film from the word landing on: no gold in the pill row (only the pill loader may draw there)
  film_check.py look RAW W H STRIDE YOFF BASE.png [--write]   the loader frame the binary drew equals the approved pill look picture
Exit 1 with the reason."""
import sys, struct, os
def lz4(src):
    o = bytearray(); i = 0; n = len(src)
    while i < n:
        t = src[i]; i += 1; l = t >> 4
        if l == 15:
            while True:
                v = src[i]; i += 1; l += v
                if v != 255: break
        o += src[i:i + l]; i += l
        if i >= n: break
        off = src[i] | src[i + 1] << 8; i += 2; m = t & 15
        if m == 15:
            while True:
                v = src[i]; i += 1; m += v
                if v != 255: break
        m += 4; s = len(o) - off
        if off >= m: o += o[s:s + m]
        else:
            for k in range(m): o.append(o[s + k])
    return bytes(o)
def row(w, h):
    bw, bh, gap = w * 36 // 640, max(6, h * 8 // 480), w * 10 // 640; return h * 408 // 480, bh
def gold(r, g, b): return r > 200 and 150 < g < 235 and b < 140 and r - b > 110
def scan(f):
    import numpy as np
    b = open(f, 'rb').read(); assert b[:4] == b'R36V', 'not a film'
    w, h, fps, n, la, lb, land = struct.unpack('<7H', b[4:18]); y0, bh = row(w, h); top, bot = max(0, y0 - 2 * bh), min(h, y0 + 3 * bh)   # (under the word's descenders, through the pill row)
    pic = np.zeros((h, w), np.uint32); p = 18; bad = []
    for k in range(n):
        x, y, bw, bhh, sz = struct.unpack('<4HI', b[p:p + 12]); p += 12; z = b[p:p + sz]; p += sz
        if bw: pic[y:y + bhh, x:x + bw] ^= np.frombuffer(lz4(z), np.uint32).reshape(bhh, bw)
        if k < land: continue   # (before the word lands the picture flies through this row: the sun, the handheld)
        band = pic[top:bot]; R, G, B = band >> 16 & 255, band >> 8 & 255, band & 255
        Ri = R.astype(int); hits = int(((Ri > 90) & (Ri - B > 60) & (G > Ri * .55)).sum())   # (gold, also faded over the ink)
        if hits > 20: bad.append('picture %d: %d gold pixels in the pill row (rows %d-%d)' % (k, hits, top, bot))
    return bad
def look(raw, w, h, st, oy, base, write):
    from PIL import Image, ImageChops
    d = open(raw, 'rb').read(); rows = b''.join(d[(oy + y) * st:(oy + y) * st + w * 4] for y in range(h))
    im = Image.frombytes('RGB', (w, h), rows, 'raw', 'BGRX')
    if write: im.save(base); return []
    if not os.path.exists(base): return ['no approved picture %s' % base]
    ref = Image.open(base).convert('RGB'); y0, bh = row(w, h)
    box = (0, max(0, y0 - 3 * bh), w, min(h, y0 + 4 * bh)); diff = ImageChops.difference(im.crop(box), ref.crop(box))
    worst = max(max(c) for c in diff.getdata()); off = sum(1 for c in diff.getdata() if max(c) > 12)
    return [] if off <= 8 else ['the loader row differs from the approved pill look %s: %d pixels off, worst %d' % (os.path.basename(base), off, worst)]
if __name__ == '__main__':
    a = sys.argv[1:]
    bad = scan(a[1]) if a[0] == 'scan' else look(a[1], int(a[2]), int(a[3]), int(a[4]), int(a[5]), a[6], '--write' in a)
    for x in bad[:6]: print(x)
    sys.exit(1 if bad else 0)
